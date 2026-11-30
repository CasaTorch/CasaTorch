#!/usr/bin/env node
/*
 * Everything in one go (what `npm test` in app/ runs, and what CI runs):
 *   build -> syntax check -> unit tests -> security checks (own temp server) -> penetration checks -> setup wizard end-to-end
 *   (with mock Home Assistant) -> setup wizard end-to-end without Home Assistant -> ... -> squeezed-text layout check.
 *
 *   node tools/test-all.mjs                 everything
 *   node tools/test-all.mjs --no-e2e        skip the browser tests (or SKIP_E2E=1)
 *   node tools/test-all.mjs --only=unit,security
 * Each test starts its own servers on free ports and cleans up. Screenshots: $SHOTS (default <temp>/casatorch-test-results).
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const args = process.argv.slice(2);
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const noE2e = args.includes('--no-e2e') || process.env.SKIP_E2E === '1';

const STEPS = [
  ['build', APP, ['build.mjs']],
  ['syntax', APP, ['-e', "for (const f of ['server.js','public/app.js',...require('node:fs').readdirSync('public').filter((x) => /^app-[a-z]+\\.js$/.test(x)).map((x) => `public/${x}`),'public/setup.js','public/floorplan.js','public/login.js']) require('node:child_process').execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' })"]],
  ['unit', APP, ['test/unit.mjs']],
  ['security', ROOT, ['tools/test-security.mjs']],
  ['pentest', ROOT, ['tools/test-pentest.mjs']],
  ['chaos', ROOT, ['tools/test-chaos.mjs']],   // Home Assistant down/silent/slow/flapping, damaged files, a full disk (about 80 s)   // attack checks against a fresh server (its browser part is skipped with --no-e2e)
  ['e2e-wizard', ROOT, ['tools/test-setup-wizard.cjs'], true],
  ['e2e-noha', ROOT, ['tools/test-setup-noha.cjs'], true],
  ['secrets', ROOT, ['tools/test-secrets.mjs'], true],   // passwords and keys entered in setup, sign-in and Settings: searched for in every file, log, API answer, the support file, browser storage and what was sent (about 15 s)
  ['camlive', APP, ['test/camlive-browser.cjs'], true],   // live camera video plays: MSE, HLS and MJPEG against a stand-in Frigate (needs ffmpeg)
  ['camsoak', APP, ['test/camera-soak.cjs'], true, 1_200_000],   // the Cameras tab left open 3 simulated hours on a fake clock (stalls, silence, decoder errors, a sleep), then an iPad Pro 11: every tile back on live video, buffers capped, nothing leaks (about 10 min)
  ['3d-compat', APP, ['test/floorplan-compat-browser.cjs'], true],   // the 3D home on older browsers (about 1 min on a software GPU)
  ['3d-perf', APP, ['test/floorplan-perf-budget.cjs'], true],       // the 3D home's draw-call/triangle budget (1-3 min)
  ['remote-sim', ROOT, ['tools/test-remote-sim.mjs'], true],   // over a slow (150 ms), flaky link: never a blank page, tab switches within 1 s from the last answers, reconnects (about 30 s)
  ['layout', APP, ['test/layout-text-check.cjs'], true, 1_500_000],   // no text squeezed into a narrow column (or cut to a few letters) on any page, Settings section or main sheet, 6 sizes (iPad landscape and portrait among them) x dark/light, with screenshots; switching pages lands at the top (about 11 min)
];

const run = (name, cwd, argv, limitMs) => new Promise((ok) => {
  const t0 = Date.now();
  const child = spawn(process.execPath, argv, { cwd, stdio: 'inherit', env: { ...process.env, ...(noE2e ? { SKIP_E2E: '1' } : {}) } });
  const timer = setTimeout(() => { console.error(`\n${name}: timed out after ${limitMs / 1000}s`); child.kill('SIGTERM'); }, limitMs);
  child.on('exit', (code, sig) => { clearTimeout(timer); ok({ name, ok: code === 0, code: code ?? sig, secs: (Date.now() - t0) / 1000 }); });
});

const results = [];
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));   // children get the same signal from the terminal
for (const [name, cwd, argv, e2e, limit] of STEPS) {
  if (only.length && !only.includes(name)) continue;
  if (e2e && noE2e) { results.push({ name, ok: true, skipped: true, secs: 0 }); continue; }
  console.log(`\n=== ${name} ===`);
  const r = await run(name, cwd, argv, Number(process.env.TEST_STEP_TIMEOUT) || limit || 240_000);
  results.push(r);
  if (!r.ok && name === 'build') break;   // nothing else can run without a build
}
console.log('\n=== summary ===');
for (const r of results) console.log(`${r.skipped ? 'skip' : r.ok ? ' ok ' : 'FAIL'}  ${r.name.padEnd(11)} ${r.skipped ? '' : `${r.secs.toFixed(1)}s`}${r.ok ? '' : `  (exit ${r.code})`}`);
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `\n${failed.length} failed: ${failed.map((r) => r.name).join(', ')}` : `\nall ${results.filter((r) => !r.skipped).length} passed`);
process.exit(failed.length ? 1 : 0);
