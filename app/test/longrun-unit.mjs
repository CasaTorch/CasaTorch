/* Unit tests for long-running installs: what CasaTorch keeps in memory stays bounded however long it runs, a screen
   that stops reading can't make it hold ticks forever, a quiet house doesn't wake its cameras every minute, and the
   periodic jobs run thousands of times without the heap growing. Run from test/unit.mjs.
   The full soak (a real server, a busy Home Assistant, many screens) is tools/soak.mjs. */
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';

v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const heapMB = () => { gc(); gc(); return process.memoryUsage().heapUsed / 1048576; };

/* A pretend screen: a response whose buffer we control. */
function screen(behind = 0) {
  const r = new EventEmitter(); r.writableLength = behind; r.lines = 0; r.destroyed = false;
  r.write = () => { r.lines++; return true; }; r.destroy = () => { r.destroyed = true; }; r.end = () => {};
  return r;
}

export default async function longrunTests(t) {
  const LV = globalThis.__casatorchLive, SN = globalThis.__casatorchSnap, P = globalThis.__casatorchPages, U = globalThis.__casatorchUtil, H = globalThis.__casatorch;
  const AR = globalThis.__casatorchAlertRules, TLm = globalThis.__casatorchTimeline;

  t('long run: a screen that stops reading skips ticks, and is closed once it is stuck', () => {
    const ok = screen(0), slow = screen(LV.LIVE_BEHIND + 1), stuck = screen(LV.LIVE_STUCK + 1), set = new Set([ok, slow, stuck]);
    assert.equal(LV.liveSend(set, 'data: x\n\n', 1000), 1);
    assert.equal(ok.lines, 1); assert.equal(slow.lines, 0); assert.ok(stuck.destroyed); assert.ok(!set.has(stuck));
    assert.ok(set.has(slow), 'behind for a moment: kept');
    LV.liveSend(set, 'data: x\n\n', 1000 + LV.LIVE_STUCK_MS + 1);
    assert.ok(!set.has(slow) && slow.destroyed, 'behind for over a minute: closed (it opens a new stream when it wakes)');
    const back = screen(LV.LIVE_BEHIND + 1), s2 = new Set([back]);
    LV.liveSend(s2, 'x', 0); back.writableLength = 0; LV.liveSend(s2, 'x', LV.LIVE_STUCK_MS * 2);
    assert.equal(back.lines, 1, 'caught up again: gets ticks again, and the clock starts over');
  });

  t('long run: camera pictures in memory stay under their budget, the least wanted go first', () => {
    const m = new Map(), buf = Buffer.alloc(1000);
    for (let i = 0; i < 10; i++) m.set(`c${i}`, { buf, wanted: i, inflight: null });
    m.set('busy', { buf, wanted: -1, inflight: Promise.resolve() });
    assert.equal(SN.snapTrim(m, 20_000), 0, 'under budget: nothing goes');
    const n = SN.snapTrim(m, 5000);
    assert.equal(n, 6); assert.ok(m.has('busy'), 'a picture being fetched stays');
    assert.deepEqual([...m.keys()].filter((k) => k !== 'busy'), ['c6', 'c7', 'c8', 'c9']);
  });

  t('long run: with no screen open, cameras nobody watches are asked every 4 minutes, not every minute', () => {
    const now = Date.now() + SN.SNAP_QUIET_AFTER + 1000;
    assert.equal(SN.snapQuiet(now, 0), true);
    assert.equal(SN.snapQuiet(now, 1), false, 'a screen is open: as before');
    assert.equal(SN.snapQuiet(Date.now(), 0), false, 'a picture was just asked for: as before');
    assert.ok(SN.SNAP_QUIET_IDLE < 5 * 60_000, 'still newer than the age a look fetches a new picture at');
  });

  t('long run: sensor history forgets a device with no reading for a day, freeing its place', () => {
    const st = {}, t0 = Date.UTC(2026, 10, 1, 12);
    P.shRecord(st, [{ id: 'old', kind: 'sensor', tempC: 20 }, { id: 'here', kind: 'sensor', tempC: 21 }], t0);
    P.shRecord(st, [{ id: 'here', kind: 'sensor', tempC: 21 }], t0 + 23 * 3600_000);
    assert.ok(st.old, 'gone for 23 hours: still shown');
    P.shRecord(st, [{ id: 'here', kind: 'sensor', tempC: 21 }], t0 + 24 * 3600_000 + 60_000);
    assert.ok(!st.old && st.here);
  });

  await t('long run: the answer cache never grows past twice its size between sweeps', async () => {
    const before = H.CACHE.size;
    for (let i = 0; i < 1500; i++) await U.cached(`longrun:${i}`, 60_000, async () => ({ i }));
    assert.ok(H.CACHE.size <= 1000, `${H.CACHE.size} answers kept`);
    for (const k of [...H.CACHE.keys()]) if (k.startsWith('longrun:')) H.CACHE.delete(k);
    assert.ok(H.CACHE.size <= before);
  });

  await t('long run: the periodic work, thousands of times over, leaves the heap flat', async () => {
    const screens = new Set(Array.from({ length: 50 }, (_, i) => screen(i % 10 === 0 ? LV.LIVE_BEHIND + 1 : 0)));
    const rules = { kinds: {}, rooms: {}, devices: {}, quietHours: '22-7', legacy: {} };
    const round = async (k) => {
      for (let i = 0; i < 2000; i++) {
        LV.liveSend(screens, `data: {"type":"tick","at":${i}}\n\n`, i);
        AR.alertDecide({ id: `offline:ha:light.x${i % 300}`, severity: 'warning', title: 'x' }, { rules, user: {}, target: { id: 'w:1', level: 'important', user: 'u' }, hour: i % 24, now: i });
        AR.flapStep({ lastClear: i }, i % 2 ? 'raise' : 'clear', i + 1000);
      }
      for (let i = 0; i < 400; i++) TLm.tlRecord({ type: 'motion', at: new Date(Date.now() - i * 1000).toISOString(), source: 'ha', device: `binary_sensor.m${k}_${i}`, name: 'Hall motion' }, { within: 0 });
      P.shRecord({}, Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, kind: 'sensor', tempC: 20 + (i % 5) })), Date.now());
      for (const s of screens) if (s.destroyed) { screens.delete(s); screens.add(screen(0)); }
    };
    for (let k = 0; k < 3; k++) await round(k);   // warm up: caches and the timeline reach their working size
    const a = heapMB();
    for (let k = 3; k < 15; k++) await round(k);
    const b = heapMB();
    assert.ok(TLm.TL.list.length <= 5000, 'the timeline keeps at most 5,000 events');
    assert.ok(b - a < 4, `heap grew ${(b - a).toFixed(1)} MB over 12 more rounds`);
    TLm.TL.list.length = 0; TLm.TL.last.clear();
  });
}
