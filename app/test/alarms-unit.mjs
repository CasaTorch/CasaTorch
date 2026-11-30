/* Unit tests for big alerts, Away mode and the leak alarm (src/server/78a-alarms.js, its parts in 78-nudges.js and
   40-alerts.js, and the screens' src/client/37b-alarms.js). Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function alarmsTests(t) {
  const A = globalThis.__casatorchAlarms, H = globalThis.__casatorch;
  const MIN = 60_000, t0 = Date.parse('2026-11-29T17:00:00Z');

  t('big alerts: the settings - speakers are media players (10 at most), volume 5-100%, leak quiet hours off unless set', () => {
    const d = A.bgaCleanCfg({});
    assert.deepEqual(d.speakers, []); assert.equal(d.volume, 0.5); assert.equal(d.leakQuiet.on, false, 'quiet hours are off out of the box');
    assert.deepEqual(A.bgaCleanCfg({ speakers: ['media_player.kitchen', 'media_player.kitchen'] }).speakers, ['media_player.kitchen']);
    for (const bad of [['lock.front_door'], ['cover.garage'], ['alarm_control_panel.home'], ['media_player.x; rm']]) assert.throws(() => A.bgaCleanCfg({ speakers: bad }), /media player/, bad[0]);
    assert.throws(() => A.bgaCleanCfg({ speakers: Array.from({ length: 11 }, (_, i) => `media_player.s${i}`) }), /10/);
    assert.throws(() => A.bgaCleanCfg({ volume: 2 }), /volume/); assert.throws(() => A.bgaCleanCfg({ volume: 0 }), /volume/);
    assert.throws(() => A.bgaCleanCfg({ leakQuiet: { on: true, from: '25:00', to: '08:00' } }), /quiet hours/);
    assert.deepEqual(A.bgaCleanCfg({ leakQuiet: { on: true } }, d).leakQuiet, { on: true, from: '21:00', to: '08:00' });
  });

  t('big alerts: the picture fits the reminder; the pet chime plays 5 s, pauses 5 s, plays 5 s; up for 2 minutes', () => {
    assert.equal(A.bgaArtFor({ icon: 'paw' }), 'bowl'); assert.equal(A.bgaArtFor({ icon: 'pill' }), 'pill'); assert.equal(A.bgaArtFor({ icon: 'cake' }), 'bell');
    assert.equal(A.bgaArtFor({ icon: 'paw', art: 'egg' }), 'egg'); assert.equal(A.bgaArtFor({ art: '<svg>' }), 'bell');
    const a = A.bgaStart({ id: 'n1', title: 'Feed the dog', icon: 'paw', sound: 'pet', time: '17:00' }, t0, 'aaaaaaaaaaaa');
    assert.deepEqual(a.chimeAt, [0, 10], 'chime at 0 and 10 s: 5 on, 5 off, 5 on');
    assert.equal(Date.parse(a.until) - t0, A.BGA_HOLD_SEC * 1000); assert.equal(A.BGA_HOLD_SEC, 120);
    assert.equal(a.art, 'bowl');
    assert.ok(A.bgaLive(a, t0 + 119_000)); assert.equal(A.bgaLive(a, t0 + 120_000), null, 'gone after 2 minutes');
    assert.equal(A.bgaLive({ ...a, dismissedAt: new Date(t0).toISOString() }, t0 + 1000), null, 'gone once dismissed');
    assert.deepEqual(A.bgaStart({ id: 'n2', title: 'x', sound: 'bell' }, t0, 'k').chimeAt, [0], 'another chime plays once');
    assert.deepEqual(A.bgaStart({ id: 'n3', title: 'x', sound: 'none' }, t0, 'k').chimeAt, [], 'no sound: none');
  });

  t('big alerts: the sounds are real WAV files - the pet chime 5 s, the leak sound 30 s with rests, never clipping', () => {
    const pet = A.bgaPetSamples(), leak = A.bgaLeakSamples();
    assert.equal(pet.length, 5 * 16000); assert.equal(leak.length, 30 * 16000);
    const peak = (s) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak(pet) <= 0.81 && peak(pet) > 0.7); assert.ok(peak(leak) <= 0.71 && peak(leak) > 0.6);
    const rms = (s, a, b) => Math.sqrt(s.slice(a * 16000, b * 16000).reduce((x, v) => x + v * v, 0) / ((b - a) * 16000));
    assert.ok(rms(leak, 0, 1.6) > 0.05, 'the drip-drops'); assert.ok(rms(leak, 1.95, 2.35) < 0.02, 'then a rest');
    const w = A.bgaWavOf('pet');
    assert.equal(w.toString('ascii', 0, 4), 'RIFF'); assert.equal(w.toString('ascii', 8, 12), 'WAVE'); assert.equal(w.readUInt32LE(24), 16000); assert.equal(w.length, 44 + pet.length * 2);
  });

  t('big alerts: only media players are ever called in Home Assistant - never a lock, a cover or an alarm', () => {
    for (const ok of ['media_player/volume_set', 'media_player/play_media', 'media_player/media_stop']) assert.ok(A.bgaHaAllowed(ok), ok);
    for (const bad of ['lock/unlock', 'cover/open_cover', 'alarm_control_panel/alarm_disarm', 'script/turn_on', 'homeassistant/turn_on', 'switch/turn_on', 'media_player/../lock/unlock']) assert.ok(!A.bgaHaAllowed(bad), bad);
    const src = fs.readFileSync(new URL('../src/server/78a-alarms.js', import.meta.url), 'utf8');
    assert.ok(!/services\/(lock|cover|alarm_control_panel|script|switch)/.test(src), 'no other service named anywhere');
  });

  t('Away mode: on until a time, until someone comes home, or until turned off; a first look is never an arrival', () => {
    const tz = 'America/Los_Angeles', now = Date.parse('2026-11-29T20:00:00Z');   // 12:00 in the house
    const off = A.bgaAwaySet({ on: true, until: 'time', at: '17:00' }, now, tz);
    assert.equal(off.offAt, '2026-11-30T01:00:00.000Z', '5 PM house time today');
    assert.equal(A.bgaAwaySet({ on: true, until: 'time', at: '09:00' }, now, tz).offAt, '2026-11-30T17:00:00.000Z', 'a time already past: tomorrow');
    assert.throws(() => A.bgaAwaySet({ on: true, until: 'time', at: 'soon' }, now, tz), /time/);
    assert.deepEqual(A.bgaAwaySet({ on: false }, now, tz), { on: false });
    assert.equal(A.bgaAwayEnds(off, now), null); assert.equal(A.bgaAwayEnds(off, Date.parse(off.offAt)), 'time');
    const home = A.bgaAwaySet({ on: true, until: 'home' }, now, tz);
    assert.deepEqual(A.bgaArrivals(null, { 'person.a': 'home' }), [], 'the first look is how things are');
    assert.deepEqual(A.bgaArrivals({ 'person.a': 'not_home', 'person.b': 'home' }, { 'person.a': 'home', 'person.b': 'home' }), ['person.a']);
    assert.equal(A.bgaAwayEnds(home, now, ['person.a']), 'home'); assert.equal(A.bgaAwayEnds(A.bgaAwaySet({ on: true, until: 'never' }, now, tz), now + 86400_000, ['person.a']), null);
    assert.equal(A.bgaNextAt('02:30', Date.parse('2026-03-08T09:00:00Z'), tz) !== null, true, 'a time that falls in the spring-forward gap still gives a moment');
  });

  t('Away mode keeps quiet only the big alerts that say so - never a leak, never a normal reminder', () => {
    const away = { on: true };
    assert.equal(A.bgaSilenced({ big: true }, away), true, 'big alerts keep quiet by default');
    assert.equal(A.bgaSilenced({ big: true, awayQuiet: false }, away), false, 'unless told not to');
    assert.equal(A.bgaSilenced({ big: false }, away), false, 'a normal reminder card is not a chimed alert');
    assert.equal(A.bgaSilenced({ big: true }, { on: false }), false);
    const src = fs.readFileSync(new URL('../src/server/78a-alarms.js', import.meta.url), 'utf8');
    const leak = src.slice(src.indexOf('function leakCheck'), src.indexOf('function leakDismiss'));
    assert.ok(!/away/i.test(leak), 'the leak alarm never looks at Away mode');
  });

  t('leak alarm: a sensor newly wet raises it; another joins it and the sound starts over; a dismissed one stays dismissed until it dries', () => {
    const w = (id, name) => ({ id, name });
    let r = A.leakStep({ active: null, seen: {} }, [w('leak:ha:binary_sensor.sink', 'Kitchen sink')], t0, { key: 'aaaaaaaaaaaa' });
    assert.ok(r.raised); assert.deepEqual(r.st.active.chimeAt, [0, 40], '30 s on, 10 s off, 30 s on'); assert.equal(r.st.active.playFor, 30);
    assert.deepEqual(A.LEAK_AT, [0, 40]); assert.equal(A.LEAK_PLAY, 30);
    r = A.leakStep(r.st, [w('leak:ha:binary_sensor.sink', 'Kitchen sink')], t0 + MIN, { key: 'bbbbbbbbbbbb' });
    assert.ok(!r.raised, 'still wet: no second alarm'); assert.equal(r.st.active.key, 'aaaaaaaaaaaa');
    r = A.leakStep(r.st, [w('leak:ha:binary_sensor.sink', 'Kitchen sink'), w('leak:yolink:abc', 'Water heater')], t0 + 2 * MIN, { key: 'cccccccccccc' });
    assert.ok(r.raised); assert.equal(r.st.active.key, 'aaaaaaaaaaaa', 'the same alarm'); assert.equal(r.st.active.sensors.length, 2);
    assert.equal(r.st.active.startedAt, new Date(t0 + 2 * MIN).toISOString(), 'its sound starts over');
    const dismissed = { ...r.st, active: { ...r.st.active, dismissedAt: new Date(t0 + 3 * MIN).toISOString() } };
    r = A.leakStep(dismissed, [w('leak:ha:binary_sensor.sink', 'Kitchen sink'), w('leak:yolink:abc', 'Water heater')], t0 + 4 * MIN, { key: 'dddddddddddd' });
    assert.ok(!r.raised, 'dismissed and still wet: quiet');
    r = A.leakStep(r.st, [w('leak:yolink:abc', 'Water heater')], t0 + 5 * MIN, { key: 'eeeeeeeeeeee' });
    assert.ok(!r.raised); assert.equal(r.st.seen['leak:ha:binary_sensor.sink'], undefined, 'the sink dried');
    r = A.leakStep(r.st, [w('leak:ha:binary_sensor.sink', 'Kitchen sink'), w('leak:yolink:abc', 'Water heater')], t0 + 6 * MIN, { key: 'ffffffffffff' });
    assert.ok(r.raised, 'wet again after drying: a new alarm'); assert.equal(r.st.active.key, 'ffffffffffff'); assert.deepEqual(r.st.active.sensors.map((s) => s.name), ['Kitchen sink']);
    const q = A.leakStep({ active: null, seen: {} }, [w('leak:a', 'A')], t0, { key: 'aaaaaaaaaaaa', quiet: true });
    assert.deepEqual(q.st.active.chimeAt, [], 'quiet hours: the picture, no sound'); assert.equal(q.st.active.quiet, true);
    assert.equal(A.leakNameOf({ title: 'Water detected: Laundry floor' }), 'Laundry floor');
  });

  t('leak alarm: quiet hours wrap past midnight, on the house clock; off unless set', () => {
    const tz = 'America/Los_Angeles', at = (h) => Date.UTC(2026, 10, 30, h + 8);   // the house is UTC-8 in November
    const q = { on: true, from: '21:00', to: '08:00' };
    assert.equal(A.leakQuietNow(at(23), tz, q), true); assert.equal(A.leakQuietNow(at(3), tz, q), true); assert.equal(A.leakQuietNow(at(12), tz, q), false);
    assert.equal(A.leakQuietNow(at(23), tz, { ...q, on: false }), false); assert.equal(A.leakQuietNow(at(23), tz, undefined), false);
  });

  await t('leak alarm: rides on the leak alert (one alert, one push), every leak source counts, and Dismiss is "Got it" for it', async () => {
    const E = H.alerts, keepO = E.open, keepLeak = A.bga.leak, keepSeen = A.bga.leakSeen;
    try {
      E.open = { 'leak:shelly:abc:flood': { id: 'leak:shelly:abc:flood', title: 'Water detected: Basement', severity: 'critical', since: new Date().toISOString() }, 'offline:ha:light.x': { id: 'offline:ha:light.x', title: 'Lamp is not responding' } };
      A.bga.leak = null; A.bga.leakSeen = {};
      A.leakCheck(Object.values(E.open));
      const v = A.bgaView().leak;
      assert.ok(v, 'up on every screen'); assert.deepEqual(v.sensors.map((s) => s.name), ['Basement']); assert.deepEqual(v.chimeAt, [0, 40]);
      assert.ok(A.leakDismiss(v.key, 'Sam')); assert.equal(A.bgaView().leak, null, 'gone from every screen');
      assert.equal(E.open['leak:shelly:abc:flood'].acked.by, 'Sam', 'Got it: no more repeats for that leak');
      assert.equal(E.open['offline:ha:light.x'].acked, undefined, 'nothing else touched');
      const alertsSrc = fs.readFileSync(new URL('../src/server/40-alerts.js', import.meta.url), 'utf8'), alarmSrc = fs.readFileSync(new URL('../src/server/78a-alarms.js', import.meta.url), 'utf8');
      assert.match(alertsSrc, /leakCheck\(Object\.values\(found\)\)/, 'from the same leak alerts');
      assert.ok(!/notify\(|alertSendReminder|alertRaise\(/.test(alarmSrc.slice(alarmSrc.indexOf('function leakCheck'), alarmSrc.indexOf('/* ---- what the screens get'))), 'the leak alarm sends no push of its own');
      const devSrc = fs.readFileSync(new URL('../src/server/30-devices.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/server/76-meraki-mv-mt.js', import.meta.url), 'utf8');
      for (const re of [/type === 'flood'[^\n]*water:/, /LeakSensor/, /metric === 'water'[^\n]*d\.water/]) assert.match(devSrc, re, `leak source: ${re}`);
      assert.equal(H.haDevice({ entity_id: 'binary_sensor.leak', state: 'on', attributes: { device_class: 'moisture' } }).water, true, 'Home Assistant moisture sensors');
    } finally { E.open = keepO; A.bga.leak = keepLeak; A.bga.leakSeen = keepSeen; }
  });

  t('big alerts: a big reminder goes up on the screens, Away mode keeps it quiet, Try it always shows', () => {
    const keepBig = A.bga.big, keepAway = A.bga.away;
    try {
      const n = { id: 'n-dog', title: 'Feed the dog', icon: 'paw', sound: 'pet', time: '17:00', big: true, speak: false };
      A.bga.away = { on: false };
      assert.ok(A.bgaFire(n).shown); assert.equal(A.bgaView().big.title, 'Feed the dog'); assert.deepEqual(A.bgaView().big.chimeAt, [0, 10]);
      assert.ok(A.bgaEnd('dismissed', A.bga.big.key)); assert.equal(A.bgaView().big, null);
      A.bga.away = { on: true };
      assert.deepEqual(A.bgaFire(n), { silenced: true }); assert.equal(A.bgaView().big, null);
      assert.ok(A.bgaFire(n, { test: true }).shown, 'Try it shows even in Away mode');
      assert.ok(A.bgaFire({ ...n, awayQuiet: false }).shown, 'a big alert not marked for Away mode still sounds');
    } finally { A.bga.big = keepBig; A.bga.away = keepAway; }
  });

  t('big alerts: reminders keep the big-alert fields, checked', () => {
    const src = fs.readFileSync(new URL('../src/server/78-nudges.js', import.meta.url), 'utf8');
    assert.match(src, /const NUDGE_SOUNDS = \[[^\]]*'pet'\]/, 'the pet chime is a reminder sound');
    assert.match(src, /if \(n\.big && typeof bgaFire === 'function'\)/, 'a big reminder fires as a big alert');
    assert.match(src, /bgaFire\(n\)\.silenced\) continue;/, 'Away mode: no push either');
  });

  const srv = H.app.listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  const B = `http://127.0.0.1:${srv.address().port}`;
  try {
    await t('alarm sounds: the speakers\' address is signed with this box\'s key; a wrong signature or another file is refused', async () => {
      const url = A.bgaSoundUrl('pet'), sig = A.bgaSig('pet');
      assert.match(url, new RegExp(`/api/alarm-sound/pet-${sig}\\.wav$`)); assert.equal(sig.length, 22); assert.notEqual(sig, A.bgaSig('leak'));
      const r = await fetch(`${B}/api/alarm-sound/pet-${sig}.wav`); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'audio/wav');
      assert.equal((await fetch(`${B}/api/alarm-sound/pet-${'A'.repeat(22)}.wav`)).status, 404);
      assert.equal((await fetch(`${B}/api/alarm-sound/..%2Fconfig.json`)).status, 404);
      assert.equal((await fetch(`${B}/api/alarm-sound/doorbell.wav`)).status, 404);
      // the signature is an HMAC over the exact path, with a key derived for this alone; the other sound's signature, a
      // different case or a trailing slash serve nothing, and every refusal looks the same (no hint which part was wrong)
      const asrc = fs.readFileSync(new URL('../src/server/78a-alarms.js', import.meta.url), 'utf8');
      assert.match(asrc, /createHmac\('sha256', bgaSigKey\)\.update\(bgaSoundPath\(name\)\)/); assert.match(asrc, /timingSafeEqual/);
      assert.equal(A.bgaSoundPath('leak'), '/api/alarm-sound/leak.wav');
      assert.ok(A.bgaSigOk('pet', sig) && !A.bgaSigOk('leak', sig) && !A.bgaSigOk('doorbell', sig) && !A.bgaSigOk('pet', sig.slice(1)) && !A.bgaSigOk('pet', null));
      const no = [`/api/alarm-sound/leak-${sig}.wav`, `/API/alarm-sound/pet-${sig}.wav`, `/api/alarm-sound/pet-${sig}.wav/`, `/api/alarm-sound/pet-${sig.toLowerCase()}.wav`];
      for (const u of no) { const x = await fetch(B + u); assert.equal(x.status, 404, u); assert.equal(await x.text(), '', u); }
      const gate = fs.readFileSync(new URL('../src/server/08-signin.js', import.meta.url), 'utf8');
      assert.match(gate, /\/\^\\\/api\\\/alarm-sound\\\/\(pet\|leak\)-\[A-Za-z0-9_-\]\{22\}\\\.wav\$\//, 'only the signed form is open without signing in');
    });
    t('alarms: a damaged alarms.json loses only what is damaged - Away mode with a broken end time is off, not on for good', () => {
      const x = A.bgaCleanState({ cfg: { volume: 7 }, away: { on: true, until: 'time', offAt: 'soon' }, leak: { key: 'abc', sensors: {} }, leakSeen: ['x'] });
      assert.deepEqual(x.away, { on: false }); assert.equal(x.leak, null); assert.deepEqual(x.leakSeen, {}); assert.equal(x.cfg.volume, 0.5, 'bad settings: the defaults');
      const ok = A.bgaCleanState({ away: { on: true, until: 'home', since: '2026-12-01T08:00:00.000Z' }, leak: { key: '0123456789ab', startedAt: '2026-12-01T08:00:00.000Z', sensors: [{ id: 'leak:ha:x', name: 'Sink', since: 'x' }, { id: 7 }], chimeAt: [0, 40, 'x', -1] }, leakSeen: { 'leak:ha:x': '2026-12-01T08:00:00.000Z', bad: 'never' } });
      assert.equal(ok.away.on, true); assert.equal(ok.away.until, 'home');
      assert.deepEqual(ok.leak.sensors, [{ id: 'leak:ha:x', name: 'Sink', since: null }]); assert.deepEqual(ok.leak.chimeAt, [0, 40]);
      assert.deepEqual(Object.keys(ok.leakSeen), ['leak:ha:x']);
    });
    await t('alarms: every screen gets the box\'s clock, so a tablet whose own clock is off still shows a big alert on time', async () => {
      const j = await (await fetch(`${B}/api/nudges/active`)).json();
      assert.ok(Math.abs(Date.parse(j.now) - Date.now()) < 5000);
      const cl = fs.readFileSync(new URL('../src/client/37b-alarms.js', import.meta.url), 'utf8');
      assert.ok(!/Date\.now\(\)/.test(cl.replace(/const almNow = [^\n]+/, '').replace(/const box = [^\n]+/, '')), 'the alarms on screen use almNow(), never the tablet\'s own clock');
    });
    await t('alarms: the screens hear about a big alert, a leak and Away mode with the reminders they already ask for', async () => {
      const keepBig = A.bga.big; A.bga.big = null;
      try {
        A.bgaFire({ id: 'n-meds', title: 'Morning meds', icon: 'pill', sound: 'pet', big: true, speak: false });
        const j = await (await fetch(`${B}/api/nudges/active`)).json();
        assert.equal(j.big.title, 'Morning meds'); assert.equal(j.big.art, 'pill'); assert.ok('away' in j && 'leak' in j);
        assert.equal(A.bgaEnd('dismissed', 'ffffffffffff'), false, 'another key ends nothing');
        assert.equal(A.bgaEnd('dismissed', j.big.key), true); assert.equal((await (await fetch(`${B}/api/nudges/active`)).json()).big, null, 'dismissed on every screen');
        const src = fs.readFileSync(new URL('../src/server/78a-alarms.js', import.meta.url), 'utf8');
        assert.match(src, /app\.post\('\/api\/alarms\/dismiss', requireRole\('member'\)[\s\S]{0,200}if \(!\/\^\[0-9a-f\]\{12\}\$\/\.test\(key\)\) return res\.status\(400\)/, 'a key is 12 hex characters');
        assert.match(src, /app\.put\('\/api\/alarms', requireRole\('admin'\)/, 'the speakers are an admin\'s choice'); assert.match(src, /app\.post\('\/api\/alarms\/leak\/test', requireRole\('admin'\)/);
      } finally { A.bga.big = keepBig; }
    });
  } finally { srv.close(); }

  t('alarms: the screens\' parts - the dismiss is shared, the leak alarm sits above everything, sound waits for a tap', () => {
    const c = fs.readFileSync(new URL('../src/client/37b-alarms.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
    assert.match(c, /post\('\/api\/alarms\/dismiss', \{ key: a\.key \}\)/);
    assert.match(c, /onclick: \(\) => almDismiss\('big'\)/, 'a tap anywhere clears a big alert');
    assert.ok(!/leak-ov[^\n]*onclick: \(\) => almDismiss/.test(c), 'only the leak alarm\'s own button clears it');
    assert.match(css, /\.leak-ov \{ z-index: 9200;/); assert.match(css, /\.alm-ov \{ position: fixed; inset: 0; z-index: 9100;/);
    assert.match(c, /Tap to enable sound/);
  });

  t('alarms: every word on the screens is translated in all 13 languages (tools/i18n-strings.tsv)', () => {
    const rows = new Map(fs.readFileSync(new URL('../../tools/i18n-strings.tsv', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => { const c = l.split('\t'); return [c[0], c]; }));
    const texts = new Set(['Pet bowl', 'Egg in a pan', 'Pill and water', 'Bell']);
    for (const f of ['37b-alarms.js', '37-nudges.js']) for (const m of fs.readFileSync(new URL(`../src/client/${f}`, import.meta.url), 'utf8').matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) texts.add(m[1].replace(/\\'/g, "'"));
    for (const x of texts) { const r = rows.get(x); assert.ok(r, `not in i18n-strings.tsv: ${x}`); assert.equal(r.length, 14, x); assert.ok(r.every(Boolean), x); }
  });
}
