#!/usr/bin/env node
/*
 * Re-render churn and payloads: the demo CasaTorch in Chromium, each page left open for MUT_SECS (30) seconds while a
 * MutationObserver counts what changes in the page (nodes added and removed, attributes, text) and the network log
 * adds up what was fetched. A page that is just sitting there should change only what really changed (a clock, a
 * reading) - a page that rebuilds itself on every poll shows up here as thousands of nodes a minute.
 *
 *   cd app && node build.mjs && node ../tools/mutations.mjs        (MUT_SECS=30, MUT_PAGES=home,cameras,..., MUT_JSON=<file>)
 * Not part of `npm test`; prints a table. Exits 1 only if a page fails to load.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('./test-e2e-lib.cjs');
const SECS = Number(process.env.MUT_SECS) || 30;
const PAGES = (process.env.MUT_PAGES || 'home,alerts,controls,cameras,security,calendar,energy,network,reminders,family,household,settings').split(',');

const port = await L.freePort(), data = L.tmpDir('mut-data');
const srv = spawn(process.execPath, ['server.js'], { cwd: L.APP, env: { ...process.env, CASATORCH_DATA_DIR: data, PORT: String(port), CASATORCH_DEMO: '1', NODE_ENV: 'test' }, stdio: 'ignore' });
process.on('exit', () => { try { srv.kill('SIGTERM'); } catch { /* gone */ } });
const B = `http://127.0.0.1:${port}`;
await L.waitFor(`${B}/api/health`, 60000, srv);
const browser = await L.launchBrowser();
const rows = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, locale: 'en-US', reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { try { localStorage.setItem('casatorch-tour', 'done'); } catch { /* none */ } });
  const page = await ctx.newPage();
  const net = [];
  page.on('response', async (r) => { try { const u = new URL(r.url()); if (!u.pathname.startsWith('/api/')) return; const b = await r.body().catch(() => null); net.push({ path: u.pathname, bytes: b ? b.length : 0, at: Date.now() }); } catch { /* gone */ } });
  for (const p of PAGES) {
    await page.goto(`${B}/#${p}`, { waitUntil: 'load' });
    await page.waitForTimeout(5000);   // settled: first answers in, skeletons gone
    await page.evaluate(() => {
      window.__mut = { added: 0, removed: 0, attrs: 0, text: 0 };
      window.__mo?.disconnect();
      window.__mo = new MutationObserver((list) => { for (const m of list) { if (m.type === 'childList') { window.__mut.added += m.addedNodes.length; window.__mut.removed += m.removedNodes.length; } else if (m.type === 'attributes') window.__mut.attrs += 1; else window.__mut.text += 1; } });
      window.__mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    });
    const n0 = net.length, t0 = Date.now();
    await page.waitForTimeout(SECS * 1000);
    const m = await page.evaluate(() => ({ ...window.__mut, nodes: document.getElementsByTagName('*').length }));
    const got = net.slice(n0).filter((x) => x.at >= t0), by = {};
    for (const x of got) { by[x.path] ||= { n: 0, bytes: 0 }; by[x.path].n += 1; by[x.path].bytes += x.bytes; }
    const top = Object.entries(by).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 3).map(([k, v]) => `${k} ${v.n}x ${Math.round(v.bytes / 1024)}KB`).join(', ');
    rows.push({ page: p, ...m, requests: got.length, kb: Math.round(got.reduce((a, x) => a + x.bytes, 0) / 1024), top });
    console.log(`  ${p.padEnd(10)} +${String(m.added).padStart(5)} -${String(m.removed).padStart(5)} attrs ${String(m.attrs).padStart(5)} text ${String(m.text).padStart(4)} · nodes ${m.nodes} · ${got.length} requests, ${rows.at(-1).kb} KB · ${top}`);
  }
} finally { await browser.close(); srv.kill('SIGTERM'); }
if (process.env.MUT_JSON) fs.writeFileSync(path.resolve(process.env.MUT_JSON), JSON.stringify(rows, null, 1));
await L.stopAll?.();
process.exit(0);
