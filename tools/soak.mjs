#!/usr/bin/env node
/*
 * Soak: a CasaTorch with a busy pretend Home Assistant (tools/mock-ha-live.mjs: 300 entities, a change every second),
 * many open screens (live event streams, some of them stalled - a tablet whose Wi-Fi froze), pages polling devices,
 * alerts and the inbox, and camera pictures asked for every second. Samples the server's heap and memory as it runs
 * and says whether they stayed flat. Not part of `npm test` (it takes minutes); run it before a release or after a
 * change to anything that runs on a timer:
 *
 *   cd app && node build.mjs && node ../tools/soak.mjs            (SOAK_MIN=10, SOAK_SCREENS=20, SOAK_JSON=<file>)
 *
 * Its own temp data folder and free ports; nothing real is touched. Exit code 1 if the heap grew more than
 * SOAK_MAX_GROWTH_MB (default 25) from the first to the second half of the run (the lowest sample of each).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('./test-e2e-lib.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = Number(process.env.SOAK_MIN) || 10, SCREENS = Number(process.env.SOAK_SCREENS) || 20, MAX_GROWTH = Number(process.env.SOAK_MAX_GROWTH_MB) || 25;
const TOK = L.HA_TOKEN;

const haPort = await L.freePort();
const ha = spawn(process.execPath, [path.join(L.ROOT, 'tools', 'mock-ha-live.mjs'), String(haPort), '300'], { env: { ...process.env, MOCK_HA_TOKEN: TOK }, stdio: 'ignore' });
const HA = `http://127.0.0.1:${haPort}`;
for (let i = 0; i < 100; i++) { try { await fetch(`${HA}/mock/stats`); break; } catch { await sleep(100); } }
const data = L.tmpDir('soak-data'), port = await L.freePort(), B = `http://127.0.0.1:${port}`;
const srv = spawn(process.execPath, ['server.js'], { cwd: L.APP, env: { ...process.env, CASATORCH_DATA_DIR: data, PORT: String(port), CASATORCH_DEMO: '', NODE_ENV: 'test' }, stdio: 'ignore' });
const stop = () => { for (const c of [srv, ha]) { try { c.kill('SIGTERM'); } catch { /* gone */ } } };
process.on('exit', stop);
await L.waitFor(`${B}/api/health`, 60000, Object.assign(srv, { label: 'CasaTorch' }));

let cookie = '';
const req = async (m, p, body) => {
  try {
    const r = await fetch(B + p, { method: m, headers: { Origin: B, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
    if (r.headers.get('set-cookie')?.startsWith('casatorch_session=')) cookie = r.headers.get('set-cookie').split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { s: r.status, j: ct.includes('json') ? await r.json().catch(() => null) : (await r.arrayBuffer(), null) };
  } catch (e) { return { s: 0, err: e.name }; }
};
await req('POST', '/api/setup/test/homeassistant', { url: HA, token: TOK });
const f = await req('POST', '/api/setup/finish', { answers: { house: { name: 'Soak House', timezone: 'America/Los_Angeles' }, homeassistant: { uses: 'yes' }, account: { username: 'owner1', password: 'Correct-horse-9', terms: true } } });
const li = await req('POST', '/api/auth/login', { username: 'owner1', password: 'Correct-horse-9' });
if (f.s !== 200 || li.s !== 200) { console.error('set-up failed', f.s, li.s); process.exit(1); }

/* screens: live event streams; every fourth one stalls (reads nothing) */
const streams = [];
let ticks = 0;
for (let i = 0; i < SCREENS; i++) {
  const stalled = i % 4 === 3;
  const r = http.get(`${B}/api/live/events`, { headers: { Cookie: cookie, Origin: B } }, (res) => { if (stalled) res.pause(); else res.on('data', () => { ticks++; }); });
  r.on('error', () => {}); streams.push(r);
}
let stopLoad = false, calls = 0;
const devs = (await req('GET', '/api/devices')).j?.devices || [];
const cams = devs.filter((d) => d.kind === 'camera' && d.snapshot).slice(0, 6);
const loop = async (fn, every) => { while (!stopLoad) { await fn().catch(() => {}); calls++; await sleep(every); } };
loop(() => req('GET', '/api/devices'), 2000);
loop(() => req('GET', '/api/alerts'), 5000);
loop(() => req('GET', '/api/inbox'), 10000);
loop(() => req('GET', '/api/status'), 5000);
for (const c of cams) loop(() => req('GET', `${c.snapshot}?w=480`), 1000);

const samples = [], t0 = Date.now(), end = t0 + MIN * 60_000;
console.log(`soak: ${MIN} min, ${SCREENS} screens (${Math.floor(SCREENS / 4)} stalled), ${cams.length} cameras, 300 entities`);
while (Date.now() < end) {
  await sleep(15_000);
  const info = (await req('GET', '/api/system/info')).j;
  if (!info) continue;
  const s = { t: Math.round((Date.now() - t0) / 1000), heapMB: info.memory.heapMB, rssMB: info.memory.rssMB, screens: info.screensOpen, live: info.liveHomeAssistant };
  samples.push(s); console.log(`  ${String(s.t).padStart(4)} s  heap ${s.heapMB} MB  rss ${s.rssMB} MB  screens ${s.screens}  live ${s.live}`);
}
stopLoad = true;
for (const r of streams) r.destroy();
const q = Math.max(1, Math.floor(samples.length / 2));   // halves: the lowest sample in each is right after a garbage collection
const minOf = (xs, k) => Math.min(...xs.map((x) => x[k]));
const first = samples.slice(0, q), last = samples.slice(-q);
const growth = minOf(last, 'heapMB') - minOf(first, 'heapMB'), rssGrowth = minOf(last, 'rssMB') - minOf(first, 'rssMB');
const result = { minutes: MIN, screens: SCREENS, cameras: cams.length, requests: calls, ticksRead: ticks, heapFirstMB: minOf(first, 'heapMB'), heapLastMB: minOf(last, 'heapMB'), heapGrowthMB: growth, rssGrowthMB: rssGrowth, samples };
if (process.env.SOAK_JSON) fs.writeFileSync(process.env.SOAK_JSON, JSON.stringify(result, null, 1));
console.log(`\nheap (lowest of first vs second half): ${result.heapFirstMB} -> ${result.heapLastMB} MB (${growth >= 0 ? '+' : ''}${growth} MB); rss ${rssGrowth >= 0 ? '+' : ''}${rssGrowth} MB; ${calls} requests`);
stop();
try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* best effort */ }
process.exit(growth > MAX_GROWTH ? 1 : 0);
