#!/usr/bin/env node
/*
 * The Cameras tab left open for hours, in Chromium, on a fake clock: four cameras through a real CasaTorch, their
 * streams and the browser's MediaSource replaced by test/fake-media.js, so simulated hours pass in a minute or two and
 * every run is the same. Along the way one camera's picture stops while its bytes keep coming, one goes silent, one
 * reports a decode error, one decodes at half speed, the device sleeps for five minutes, and the tab is left and
 * come back to. Checks:
 *   - every tile ends on live video and was started again after each fault (within two minutes);
 *   - no buffer grew past the cap, and the browser never refused an append;
 *   - object URLs are let go; timers, event listeners, DOM nodes and memory stay flat;
 *   - long-running streams get a fresh connection (about every 45 minutes);
 *   - the screen is kept on while the Cameras tab is showing, and let go on another tab.
 * Then an iPad Pro 11 (its screen, user agent and ManagedMediaSource): six cameras, every live tile on MediaSource and
 * the small stream (by its real pixels), AirPlay off, the full view on the main stream, the frame held during a
 * restart drawn at the tile's real pixel width, the wake lock held on the Cameras tab, and the small streams in
 * landscape too.
 *
 *   cd app && node build.mjs && node test/camera-soak.cjs [hours=3] [--dir=<another CasaTorch app folder>] [--json=<file>] [--keep-going]
 * --dir= runs it against another checkout (to compare before and after; with --keep-going to see every number).
 * About 10 minutes for 3 simulated hours. Exits 1 on a problem.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const L = require('../../tools/test-e2e-lib.cjs');
const R = L.runner('camera soak (fake clock) and iPad'), failed = [];
/* --keep-going: note a failed check and carry on (to measure an older version, which fails some by design). */
const KEEP = process.argv.includes('--keep-going');
const check = (name, cond, detail = '') => { if (cond || !KEEP) return R.check(name, cond, detail); failed.push(name); console.log(`  FAIL ${name}${detail ? ` - ${String(detail).slice(0, 300)}` : ''}`); };
const finish = (e) => R.finish(e || (failed.length ? new Error(`${failed.length} checks failed`) : undefined));

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const HOURS = Number(process.argv.slice(2).find((a) => /^\d+(\.\d+)?$/.test(a)) || process.env.CAM_SOAK_HOURS || 3);
const DIR = path.resolve(arg('dir', L.APP));
const FAKE = path.join(__dirname, 'fake-media.js');

async function server(cams) {
  const port = await L.freePort(), data = L.tmpDir('camsoak-data'), dead = await L.freePort();   // a port nobody listens on: the cameras' pictures fail fast, the video is the fake one
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ house: { name: 'Test' }, cameras: Array.from({ length: cams }, (_, i) => ({ id: `cam${i}`, name: `Camera ${i}`, type: 'frigate', url: `http://127.0.0.1:${dead}`, camera: `cam${i}` })) }));
  const child = spawn(process.execPath, ['server.js'], { cwd: DIR, env: { ...process.env, CASATORCH_DATA_DIR: data, PORT: String(port), CASATORCH_DEMO: '', NODE_ENV: 'test' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  await L.waitFor(`http://127.0.0.1:${port}/api/health`, 45000, child);
  return { base: `http://127.0.0.1:${port}`, stop: () => { try { child.kill('SIGTERM'); } catch { /* gone */ } }, log: () => log };   // (its data folder goes with the others at the end: test-e2e-lib.cjs)
}

(async () => {
  const out = { hours: HOURS, dir: DIR, samples: [], faults: [] };
  const browser = await L.launchBrowser();
  let srv = null;
  try {
    /* ================= the soak ================= */
    srv = await server(4);
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'en-US' });
    await ctx.addInitScript(() => { try { localStorage.setItem('casatorch-tour', 'done'); } catch { /* none */ } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install({ time: new Date('2026-12-01T08:00:00Z') });
    await page.addInitScript({ path: FAKE });
    const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
    await page.goto(`${srv.base}/#cameras`, { waitUntil: 'load' });
    const ev = (fn, a) => page.evaluate(fn, a);
    const minutes = async (n) => { for (let i = 0; i < n; i++) { await page.clock.runFor(60_000); await page.waitForTimeout(15); } };
    for (let i = 0; i < 90; i++) {
      await page.clock.runFor(1000); await page.waitForTimeout(80);
      const t = await ev(() => window.__soak.tiles());
      if (t.length >= 4 && t.every((x) => x.live)) break;
    }
    const tiles0 = await ev(() => window.__soak.tiles());
    console.log(`  ${tiles0.length} tiles: ${tiles0.map((t) => `${t.id}=${t.mode}${t.live ? '' : '(not live)'}/${t.s}`).join(', ')}`);
    check('four camera tiles come up live on MediaSource', tiles0.length === 4 && tiles0.every((t) => t.live && t.mode === 'mse'), JSON.stringify(tiles0));

    let offScreen = 0, awayAt = 0;
    const sample = async (label) => {
      const m = {};
      for (let k = 0; k < 3; k++) {   // the least of three readings a moment apart: a redraw in flight is not a leak
        if (k) { await page.clock.runFor(1500); await page.waitForTimeout(20); }
        await cdp.send('HeapProfiler.collectGarbage');
        for (const x of (await cdp.send('Performance.getMetrics')).metrics) m[x.name] = Math.min(m[x.name] ?? Infinity, x.value);
      }
      const s = await ev(() => {
        const S = window.__soak, per = {};
        for (const x of S.streams) per[x.id] = (per[x.id] || 0) + 1;
        return { timers: S.liveTimers(), urlsMade: S.msUrlsMade, urlsLive: S.msUrlsLive.size, otherUrls: S.liveUrls.size - S.msUrlsLive.size, quotaThrows: S.quotaThrows, maxBuffered: S.maxBuffered, openStreams: S.streams.filter((x) => !x.closed).length,
          streamsPerCamera: per, tiles: S.tiles(), played: S.played(), now: Date.now(), wakeHeld: S.wake.held, dbg: typeof camLiveDebug === 'function' ? camLiveDebug() : null };
      });
      const prev = out.samples[out.samples.length - 1];
      s.lost = {};
      if (prev) for (const tl of s.tiles) s.lost[tl.id] = Math.max(0, Math.round((s.now - prev.now) / 1000 - offScreen - ((s.played[tl.id] || 0) - (prev.played[tl.id] || 0))));
      offScreen = 0;
      const row = { at: label, listeners: m.JSEventListeners, nodes: m.Nodes, heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), ...s };
      out.samples.push(row);
      const lost = Object.values(row.lost).reduce((a, b) => a + b, 0);
      console.log(`  ${label.padEnd(6)} picture lost ${String(lost).padStart(5)} s · heap ${String(row.heapMB).padStart(5)} MB · listeners ${row.listeners} · nodes ${row.nodes} · timers ${row.timers} · object URLs live ${row.urlsLive} (${row.urlsMade} made) · streams ${row.openStreams} · buffer max ${row.maxBuffered.toFixed(0)} s · refused appends ${row.quotaThrows} · wake ${row.wakeHeld}`);
      return row;
    };
    const fault = async (id, kind) => {
      const before = await ev((i) => window.__soak.streams.filter((x) => x.id === i).length, id);
      const ok = await ev(([i, k]) => window.__soak.inject(i, k), [id, kind]);
      out.faults.push({ id, kind, ok, before });
      check(`fault "${kind}" put into ${id}`, ok);
    };
    const plan = [
      [30, () => fault('camera:cam1', 'stall')],
      [60, () => fault('camera:cam2', 'silent')],
      [90, () => fault('camera:cam3', 'decoder')],
      [120, () => fault('camera:cam1', 'slow')],
      [150, async () => {   // asleep for five minutes: no timer runs, then the clock is five minutes on
        const before = await ev(() => window.__soak.streams.length);
        await page.clock.fastForward(5 * 60_000); offScreen += 300;
        await minutes(1);
        const after = await ev(() => window.__soak.streams.length), tl = await ev(() => window.__soak.tiles());
        out.sleep = { fresh: after - before, live: tl.filter((x) => x.live && x.mode === 'mse').length };
        console.log(`  after a 5-minute sleep: ${out.sleep.fresh} fresh connections, ${out.sleep.live}/${tl.length} tiles live`);
        check('after the device slept, every tile started afresh', after - before >= tl.length, JSON.stringify(out.sleep));
      }],
      [200, async () => {
        await ev(() => { location.hash = '#home'; }); awayAt = await ev(() => Date.now());
        await minutes(1);
        out.away = await ev(() => ({ streams: window.__soak.streams.filter((x) => !x.closed).length, wake: window.__soak.wake.held }));
        console.log(`  on Home: ${out.away.streams} camera streams open, wake lock held ${out.away.wake}`);
        check('on another tab no camera stream stays open and the screen is let go', out.away.streams === 0 && out.away.wake === 0, JSON.stringify(out.away));
      }],
      [210, async () => { offScreen += Math.round((await ev(() => Date.now()) - awayAt) / 1000); await ev(() => { location.hash = '#cameras'; }); }],
    ];
    await sample('start');
    check('the screen is kept on while the Cameras tab shows', out.samples[0].wakeHeld === 1, String(out.samples[0].wakeHeld));
    let t = 0;
    const end = Math.round(HOURS * 60);
    while (t < end) {
      const next = Math.min(end, ...plan.filter(([at]) => at > t).map(([at]) => at), (Math.floor(t / 60) + 1) * 60);
      await minutes(next - t); t = next;
      const due = plan.filter(([at]) => at === t);
      for (const [, fn] of due) await fn();
      if (t % 60 === 0) await sample(`${t / 60} h`);
      const f = out.faults[out.faults.length - 1];
      if (due.length && f && !f.checked) {
        await minutes(2); t += 2;
        f.checked = true;
        const after = await ev((i) => window.__soak.streams.filter((x) => x.id === i).length, f.id);
        const tile = (await ev(() => window.__soak.tiles())).find((x) => x.id === f.id);
        f.restarted = after > f.before; f.liveAgain = Boolean(tile?.live && tile?.mode === 'mse' && tile.lag != null && tile.lag < 8);
        console.log(`  fault ${f.kind} on ${f.id}: ${f.restarted ? 'started again' : 'NOT started again'}, ${f.liveAgain ? 'live video again' : `now ${JSON.stringify(tile)}`}`);
        check(`"${f.kind}" on ${f.id}: started again within two minutes`, f.restarted);
        check(`"${f.kind}" on ${f.id}: back on live video`, f.liveAgain, JSON.stringify(tile));
      }
    }
    const last = await sample('end'), first = out.samples.find((s) => s.at === '1 h') || out.samples[0];
    const lostBy = {}; for (const sm of out.samples) for (const [id, v] of Object.entries(sm.lost || {})) lostBy[id] = (lostBy[id] || 0) + v;
    out.lostBy = lostBy;
    console.log(`  picture lost per camera (s): ${Object.entries(lostBy).map(([k, v]) => `${k.replace('camera:', '')} ${v}`).join(', ')}`);
    console.log(`  restarts: ${JSON.stringify(last.dbg?.restarts || {})} · refreshes ${last.dbg?.refreshes} · jumps ${last.dbg?.jumps} · trims ${last.dbg?.trims} · connections per camera ${JSON.stringify(last.streamsPerCamera)}`);
    for (const [id, v] of Object.entries(lostBy)) check(`${id} lost under 5 minutes of picture over ${HOURS} h (asleep and away not counted)`, v < 300, `${v} s`);
    check('every tile ends on live video near "now"', last.tiles.every((x) => x.live && x.mode === 'mse' && x.lag != null && x.lag < 8), JSON.stringify(last.tiles));
    check('no buffer ever held more than 31 s', out.samples.every((s) => s.tiles.every((x) => x.buffered <= 31)) && last.maxBuffered <= 34, `peak ${last.maxBuffered}`);
    check('the browser never refused an append (buffer full)', last.quotaThrows === 0, String(last.quotaThrows));
    check('MediaSource object URLs are let go once open', last.urlsLive <= 1, `${last.urlsLive} live of ${last.urlsMade}`);
    check('other object URLs (pictures) stay flat', last.otherUrls <= first.otherUrls + 4, `${first.otherUrls} -> ${last.otherUrls}`);
    check('one camera stream open per live tile', last.openStreams <= last.tiles.length, `${last.openStreams} for ${last.tiles.length}`);
    check('timers stay flat', last.timers <= first.timers + 4, `${first.timers} -> ${last.timers}`);
    check('event listeners stay flat', last.listeners <= first.listeners * 1.1 + 40, `${first.listeners} -> ${last.listeners}`);
    check('DOM nodes stay flat', last.nodes <= first.nodes * 1.1 + 200, `${first.nodes} -> ${last.nodes}`);
    check('memory stays flat', last.heapMB <= first.heapMB * 1.25 + 2, `${first.heapMB} -> ${last.heapMB} MB`);
    const healthy = last.streamsPerCamera['camera:cam0'] || 0;
    if (HOURS >= 2) check('a long-running stream gets a fresh connection about every 45 minutes', healthy >= Math.floor(HOURS * 60 / 60), `${healthy} connections in ${HOURS} h`);
    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    out.result = { lostBy, streamsPerCamera: last.streamsPerCamera, peakBuffer: last.maxBuffered, quotaThrows: last.quotaThrows, heap: [first.heapMB, last.heapMB], timers: [first.timers, last.timers] };
    await ctx.close(); srv.stop(); srv = null;

    /* ================= an iPad Pro 11 ================= */
    if (process.env.CAM_SOAK_NO_IPAD !== '1') {
      srv = await server(6);
      const { devices } = L.findPlaywright();
      const ipad = async (landscape) => {
        const d = devices[landscape ? 'iPad Pro 11 landscape' : 'iPad Pro 11'];
        const c = await browser.newContext({ ...d, locale: 'en-US', reducedMotion: 'reduce' });
        await c.addInitScript(() => { window.__fakeManaged = true; try { localStorage.setItem('casatorch-tour', 'done'); } catch { /* none */ } });
        const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
        await p.clock.install({ time: new Date('2026-12-01T08:00:00Z') });
        await p.addInitScript({ path: FAKE });
        await p.goto(`${srv.base}/#cameras`, { waitUntil: 'load' });
        for (let i = 0; i < 90; i++) { await p.clock.runFor(1000); await p.waitForTimeout(80); const tl = await p.evaluate(() => window.__soak.tiles().filter((x) => x.live)); if (tl.length >= 4) break; }
        await p.clock.runFor(15_000); await p.waitForTimeout(50);   // past the 10 s a tile waits before changing stream
        return { c, p, errs };
      };
      const { c, p, errs } = await ipad(false);
      const tl = await p.evaluate(() => window.__soak.tiles()), live = tl.filter((x) => x.live);
      console.log(`  iPad: ${tl.length} tiles, ${live.length} live: ${live.map((x) => `${x.id.replace('camera:', '')} ${Math.round(x.width)}px ${x.s}`).join(', ')}`);
      check('iPad: the tiles play live on (Managed)MediaSource, not stills or MJPEG', live.length >= 4 && live.every((x) => x.mode === 'mse'), JSON.stringify(tl));
      check('iPad: small tiles ask for the small stream (their real pixels are under 720)', live.every((x) => x.width * 2 >= 720 || x.s === 'sub') && live.some((x) => x.s === 'sub'), JSON.stringify(live));
      check('iPad: AirPlay is off on tile videos (ManagedMediaSource needs it)', live.every((x) => x.airplayOff));
      check('iPad: the screen is kept on on the Cameras tab', await p.evaluate(() => window.__soak.wake.held === 1));
      // the frame held during a restart: drawn at the tile's real pixel width
      const held = await p.evaluate(async () => {
        const b = [...document.querySelectorAll('.cam.cam-live')][0], id = b.__cam.d.id, v = b.querySelector('video');
        window.__held = null;   // the first frame held, caught the moment it is put up (it goes once the new picture is in)
        new MutationObserver((_, o) => { if (v.poster && !window.__held) { window.__held = v.poster; o.disconnect(); } }).observe(v, { attributes: true, attributeFilter: ['poster'] });
        window.__soak.inject(id, 'stall');
        return { id, w: b.querySelector('video').getBoundingClientRect().width };
      });
      await p.clock.runFor(12_000); await p.waitForTimeout(30);
      const poster = await p.evaluate(async () => { if (!window.__held) return null; const i = new Image(); i.src = window.__held; await i.decode(); return i.naturalWidth; });
      check('iPad: a restart holds the last frame at the tile\'s real pixel width (sharp on Retina)', poster != null && Math.abs(poster - Math.round(held.w * 2)) <= 2, `poster ${poster} px for a ${held.w} px tile`);
      // the full view: the main stream
      await p.evaluate(() => { window.__soak.plans.length = 0; document.querySelector('.cam').click(); });
      for (let i = 0; i < 20; i++) { await p.clock.runFor(500); await p.waitForTimeout(50); }
      const plans = await p.evaluate(() => window.__soak.plans);
      check('iPad: the full view asks for the main stream', plans.some((x) => x.role === 'full' && x.s === 'main'), JSON.stringify(plans));
      await p.evaluate(() => { location.hash = '#home'; }); await p.clock.runFor(3000); await p.waitForTimeout(50);
      check('iPad: on another tab the screen is let go', await p.evaluate(() => window.__soak.wake.held === 0));
      check('iPad: no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
      await c.close();
      const L2 = await ipad(true), tl2 = (await L2.p.evaluate(() => window.__soak.tiles())).filter((x) => x.live);
      console.log(`  iPad landscape: ${tl2.map((x) => `${Math.round(x.width)}px ${x.s}`).join(', ')}`);
      check('iPad landscape: small tiles still on the small stream', tl2.length >= 4 && tl2.every((x) => x.width * 2 >= 720 || x.s === 'sub'), JSON.stringify(tl2));
      await L2.c.close();
    }
  } catch (e) { if (srv) console.log(srv.log().slice(-1500)); throw e; }
  finally { await browser.close().catch(() => {}); srv?.stop(); }
  const j = arg('json', ''); if (j) fs.writeFileSync(j, JSON.stringify(out, null, 1));
  finish();
})().catch((e) => finish(e));
