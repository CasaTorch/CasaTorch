/* Unit tests for live camera health (src/client/10b-camhealth.js: the watchdog's rules, catching up, trimming, the
   stream that fits a tile, restarts and refreshes) and the server's live-video relays (src/server/29-camcache.js:
   limits per house, per screen and per camera, a stuck screen and a quiet camera let go). Run from test/unit.mjs. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(HERE, '..', 'src', 'client', '10b-camhealth.js'), 'utf8');
const H = new Function(`${src.slice(src.indexOf('/* @camhealth:start */'), src.indexOf('/* @camhealth:end */'))}; return { CAM_HEALTH, camQuality, camLagAction, camTrimRange, camRestartDelay, camRefreshAfter, camHealthVerdict, camStillPx };`)();

export default async function camHealthTests(t) {
  const { CAM_HEALTH: C } = H;
  const base = (o = {}) => ({ startedAt: 0, lastTick: 99_000, lastFrameAt: 99_000, playing: true, nudged: false, behindSince: 0, lag: 0, error: false, refreshAt: 45 * 60_000, q: 'sub', wantQ: 'sub', wantSince: 0, ...o });

  t('cam health: a picture that keeps moving is left alone', () => assert.equal(H.camHealthVerdict(base(), 100_000), null));
  t('cam health: no new frame for 5 s - a paused video is asked to play; 10 s - started again', () => {
    assert.equal(H.camHealthVerdict(base({ lastFrameAt: 94_000 }), 100_000), 'nudge');
    assert.equal(H.camHealthVerdict(base({ lastFrameAt: 94_000, nudged: true }), 100_000), null);
    assert.equal(H.camHealthVerdict(base({ lastFrameAt: 90_000, nudged: true }), 100_000), 'stalled');
  });
  t('cam health: a device that slept (a long gap between looks) starts afresh, before anything else', () => assert.equal(H.camHealthVerdict(base({ lastTick: 80_000, error: true }), 100_000), 'slept'));
  t('cam health: a decoder error is a restart', () => assert.equal(H.camHealthVerdict(base({ error: true }), 100_000), 'decoder'));
  t('cam health: never a first frame in 30 s - started again; before that, wait', () => {
    assert.equal(H.camHealthVerdict(base({ playing: false, startedAt: 75_000 }), 100_000), null);
    assert.equal(H.camHealthVerdict(base({ playing: false, startedAt: 60_000 }), 100_000), 'no-picture');
  });
  t('cam health: far behind live and a jump didn\'t cure it - started again', () => assert.equal(H.camHealthVerdict(base({ lag: 20, behindSince: 80_000 }), 100_000), 'behind'));
  t('cam health: a planned fresh connection about every 45 minutes, never all tiles at once', () => {
    assert.equal(H.camHealthVerdict(base({ startedAt: 0, refreshAt: 99_000 }), 100_000), 'refresh');
    const a = H.camRefreshAfter(0), b = H.camRefreshAfter(1), m = H.camRefreshAfter(0.5);
    assert.equal(m, 45 * 60_000); assert.ok(a >= 38 * 60_000 && b <= 52 * 60_000 && a < b);
  });
  t('cam health: a tile that changed size gets the stream that fits it after 10 s, not at once', () => {
    assert.equal(H.camHealthVerdict(base({ wantQ: 'main', wantSince: 95_000 }), 100_000), null);
    assert.equal(H.camHealthVerdict(base({ wantQ: 'main', wantSince: 85_000 }), 100_000), 'quality');
  });
  t('cam health: restarts back off - at once, then 2, 4, 8 s ... never more than a minute', () => assert.deepEqual([1, 2, 3, 4, 5, 9, 20].map(H.camRestartDelay), [0, 2000, 4000, 8000, 16000, 60000, 60000]));
  t('cam health: catching up - 5% faster at 2 s behind, a jump at 6 s or after 8 s behind, lands 0.5 s from the newest frame', () => {
    assert.deepEqual(H.camLagAction({ lag: 0.4, end: 10 }), { rate: 1, jump: null });
    assert.deepEqual(H.camLagAction({ lag: 1.5, end: 10 }), { rate: null, jump: null });
    assert.deepEqual(H.camLagAction({ lag: 3, end: 10 }), { rate: 1.05, jump: null });
    assert.deepEqual(H.camLagAction({ lag: 3, end: 10, behindFor: 9000 }), { rate: 1, jump: 9.5 });
    assert.deepEqual(H.camLagAction({ lag: 7, end: 50 }), { rate: 1, jump: 49.5 });
    assert.deepEqual(H.camLagAction({ lag: NaN, end: 50 }), { rate: 1, jump: null });
  });
  t('cam health: the buffer is trimmed from the play head AND capped from the newest frame (a stopped play head still trims)', () => {
    assert.equal(H.camTrimRange({ start: 0, end: 12, current: 11 }), null);
    assert.deepEqual(H.camTrimRange({ start: 0, end: 20, current: 19 }), [0, 11]);
    assert.deepEqual(H.camTrimRange({ start: 0, end: 60, current: 2 }), [0, 30], 'a play head stuck at 2 s: still only 30 s kept');
    assert.equal(H.camTrimRange({ start: 10, end: 40, current: 10.5 }), null, 'nothing under a second to cut');
  });
  t('cam health: the stream that fits a tile, by its real (device) pixels', () => {
    assert.equal(H.camQuality({ cssWidth: 354, dpr: 2 }), 'sub', '708 px on a Retina iPad: the small stream');
    assert.equal(H.camQuality({ cssWidth: 400, dpr: 2 }), 'main', '800 px: the main one');
    assert.equal(H.camQuality({ cssWidth: 600, dpr: 2, tiles: 6, apple: true }), 'sub', 'a busy iPad: small under 1280 px');
    assert.equal(H.camQuality({ cssWidth: 600, dpr: 2, tiles: 3, apple: true }), 'main');
    assert.equal(H.camQuality({ cssWidth: 1200, dpr: 1 }), 'main', 'a big tile on a TV: never the small stream stretched');
    assert.equal(H.camQuality({ cssWidth: 200, dpr: 1, full: true }), 'main', 'the full view: always the main stream');
    assert.equal(H.camQuality({ cssWidth: 0 }), 'sub', 'not laid out yet');
  });
  t('cam health: a still is asked for at the size its box needs on a Retina screen, width included', () => {
    assert.equal(H.camStillPx(400, 225, 2), 480);
    assert.equal(H.camStillPx(1000, 200, 2), 1440, 'a wide, short tile: cover crops a 16:9 picture, so it needs 562 px x 2');
    assert.equal(H.camStillPx(300, 170, 1), 240);
    assert.equal(H.camStillPx(4000, 3000, 3), 1440, 'never more than the biggest size');
  });

  /* ---- the server's relays ---- */
  const R = globalThis.__casatorchRelays;
  t('relays: per house, per screen and per camera - with room for a 4x4 wall from one screen', () => {
    const conf = { max: 48, perScreen: 16, perCamera: 12, stuckMs: 20000, quietMs: 30000 }, list = new Map();
    for (let i = 0; i < 16; i++) assert.equal(R.relayRefusal('ipad', `cam${i}`, conf, list), null), list.set(i, { screen: 'ipad', cam: `cam${i}` });
    assert.match(R.relayRefusal('ipad', 'cam99', conf, list), /this screen/);
    assert.equal(R.relayRefusal('kitchen', 'cam1', conf, list), null, 'another screen still gets its own');
    for (let i = 0; i < 12; i++) list.set(100 + i, { screen: `s${i}`, cam: 'door' });
    assert.match(R.relayRefusal('kitchen', 'door', conf, list), /this camera/);
    for (let i = 0; i < 20; i++) list.set(200 + i, { screen: `x${i}`, cam: `c${i}` });
    assert.match(R.relayRefusal('new', 'cX', conf, list), /in the house/);
  });
  t('relays: config.liveVideo is read within bounds', () => {
    const c = R.camRelayConf();
    assert.deepEqual([c.max, c.perScreen, c.perCamera, c.stuckMs, c.quietMs], [48, 16, 12, 20000, 30000]);
  });
  t('relays: a screen that stopped reading and a camera that stopped sending are let go; a healthy one stays', () => {
    const ended = [];
    const mk = (name) => { const req = { socket: { remoteAddress: name }, headers: {} }; return R.relayOpen(req, null, `cam:${name}`, 'mse', (why) => ended.push([name, why])); };
    const a = mk('10.0.0.1'), b = mk('10.0.0.2'), c = mk('10.0.0.3');
    const now = Date.now();
    a.blocked(true); R.RELAYS.get(a.id).blockedSince = now - 25_000;      // stuck 25 s
    R.RELAYS.get(b.id).lastIn = now - 35_000;                              // nothing from the camera for 35 s
    c.in();
    const out = R.relaySweep(now);
    assert.deepEqual(out.map(([, w]) => w).sort(), ['quiet', 'stuck']);
    assert.deepEqual(ended.sort(), [['10.0.0.1', 'stuck'], ['10.0.0.2', 'quiet']]);
    assert.ok(R.RELAYS.has(c.id) && !R.RELAYS.has(a.id) && !R.RELAYS.has(b.id));
    c.close(); a.close(); b.close();
    assert.equal([...R.RELAYS.values()].filter((r) => /^cam:10\.0\.0\./.test(r.cam)).length, 0);
  });
  await t('relays: waiting on a slow screen gives up in time and leaves no listener behind', async () => {
    const res = new EventEmitter();
    assert.equal(await R.waitDrain(res, 30), false);
    assert.equal(res.listenerCount('drain') + res.listenerCount('close'), 0);
    const p = R.waitDrain(res, 5000); res.emit('drain');
    assert.equal(await p, true);
    assert.equal(res.listenerCount('drain') + res.listenerCount('close'), 0);
  });
  await t('camlive: the plan follows the stream the page asks for (a big tile the main one, a small full view the sub one)', async () => {
    const C2 = globalThis.__casatorchCamLive, cfg = C2.cfg();
    const old = cfg.cameras; cfg.cameras = [{ id: 'q1', name: 'Q', type: 'frigate', url: 'http://127.0.0.1:9', camera: 'q1' }];
    try {
      const tile = await C2.camPlan('camera:q1', 'tile'), big = await C2.camPlan('camera:q1', 'tile', 'main');
      assert.match(tile.ways.find((w) => w.kind === 'mjpeg').url, /h=480/);
      assert.match(big.ways.find((w) => w.kind === 'mjpeg').url, /h=1080/);
    } finally { cfg.cameras = old; }
  });
}
