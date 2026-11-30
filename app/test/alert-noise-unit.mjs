/* Unit tests for less alert noise (src/server/40g-alert-groups.js and how 40-alerts.js, 41-notify.js and the inbox use
   it): the gathering window (debounce), grouping several of a kind into one push, one alert from two sources, quiet
   hours held back and summed up afterwards, safety and critical alerts that always get through, and alerts that
   resolve themselves. Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';

export default async function alertNoiseTests(t) {
  const N = globalThis.__casatorchAlertNoise, R = globalThis.__casatorchAlertRules, I = globalThis.__casatorchInbox;
  const M = 60_000, t0 = Date.UTC(2026, 10, 29, 3, 0);
  const cam = (n, name) => ({ id: `camoff:ha:camera.${n}`, severity: 'warning', title: `${name} is not responding`, name, source: 'ha' });
  const open = (...as) => new Set(as.map((a) => a.id));

  t('alert noise: devices and cameras wait a moment for others of their kind (debounce); a blip says nothing', () => {
    const a = cam('porch', 'Porch');
    const s1 = N.alertGatherStep({}, [a], open(a), t0);
    assert.deepEqual(s1.raise, [], 'nothing goes out at once');
    assert.equal(s1.gather.camoff.items.length, 1);
    const s2 = N.alertGatherStep(s1.gather, [], open(a), t0 + M);
    assert.deepEqual(s2.raise, [], 'still gathering after a minute');
    const s3 = N.alertGatherStep(s2.gather, [], open(a), t0 + N.ALERT_GATHER_MS);
    assert.equal(s3.raise.length, 1); assert.equal(s3.raise[0].title, 'Porch is not responding');
    assert.match(s3.raise[0].id, /^camoff:ha:camera\.porch:2026-/, 'alone: the alert as it always was');
    assert.deepEqual(s3.gather, {});
    const blip = N.alertGatherStep(s1.gather, [], new Set(), t0 + N.ALERT_GATHER_MS);
    assert.deepEqual(blip.raise, [], 'it came back while we waited: nothing to say');
  });

  t('alert noise: several cameras offline together are one alert - "3 cameras are not responding"', () => {
    const a = cam('porch', 'Porch'), b = cam('garage', 'Garage'), c = cam('drive', 'Driveway');
    let s = N.alertGatherStep({}, [a, b], open(a, b, c), t0);
    s = N.alertGatherStep(s.gather, [c], open(a, b, c), t0 + M);   // the third a minute later joins the same group
    assert.deepEqual(s.raise, []);
    s = N.alertGatherStep(s.gather, [], open(a, b, c), t0 + N.ALERT_GATHER_MS);
    assert.equal(s.raise.length, 1);
    const g = s.raise[0];
    assert.equal(g.title, '3 cameras are not responding: Porch, Garage, Driveway');
    assert.equal(g.msg, '{n} cameras are not responding: {names}'); assert.deepEqual(g.vars, { n: 3, names: 'Porch, Garage, Driveway' });
    assert.deepEqual(g.group, [a.id, b.id, c.id]); assert.equal(g.severity, 'warning');
    assert.equal(R.alertKindOf(g), 'offline', 'it follows the rules for "Devices not responding"');
    assert.equal(R.alertDeviceOf(g), null, 'a group is no one device');
    assert.equal(globalThis.__casatorchAlertTypes.alertTypeOf(g), 'camoff', 'and "Camera offline" turned off turns it off');
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `offline:ha:light.l${i}`, severity: 'warning', title: `Lamp ${i} is not responding`, name: `Lamp ${i}` }));
    const gm = N.alertGroupMake('offline', many, '2026-11-29T03:00:00.000Z');
    assert.equal(gm.vars.names, 'Lamp 0, Lamp 1, Lamp 2, Lamp 3, …'); assert.equal(gm.vars.n, 7);
  });

  t('alert noise: each kind groups on its own; grouping off sends each one at once as before', () => {
    const a = cam('porch', 'Porch'), d = { id: 'offline:ha:lock.front', severity: 'warning', title: 'Front lock is not responding', name: 'Front lock' };
    const s = N.alertGatherStep({}, [a, d], open(a, d), t0);
    assert.deepEqual(Object.keys(s.gather).sort(), ['camoff', 'offline']);
    const off = N.alertGatherStep({}, [a, d], open(a, d), t0, { on: false });
    assert.equal(off.raise.length, 2); assert.deepEqual(off.gather, {});
    const flushed = N.alertGatherStep(s.gather, [], open(a, d), t0 + 1000, { on: false });
    assert.equal(flushed.raise.length, 2, 'turned off while gathering: what was waiting goes now');
  });

  t('alert noise: safety alerts and the internet never wait and never group (the urgent bypass)', () => {
    const leaks = ['sink', 'washer'].map((n) => ({ id: `leak:ha:binary_sensor.${n}`, severity: 'critical', title: `Water detected: ${n}` }));
    const net = { id: 'internet', severity: 'critical', title: 'The internet is down' };
    const s = N.alertGatherStep({}, [...leaks, net], open(...leaks, net), t0);
    assert.equal(s.raise.length, 3, 'all three go out this minute, each on its own');
    assert.deepEqual(s.gather, {});
    for (const id of ['leak:x', 'smoke:x', 'temp:x', 'internet', 'dooropen:x', 'apptest:x']) assert.equal(N.alertGroupKey(id), null, id);
    assert.equal(N.alertGroupKey('camoff:ha:camera.porch:2026-11-29T03:00:00.000Z'), 'camoff');
    assert.equal(N.alertGroupKey('offline:more'), null);
  });

  t('alert noise: the same alert from two sources is kept once; never for safety, never the same source twice', () => {
    const now = t0, iso = (ms) => new Date(ms).toISOString();
    const ev = [{ at: iso(now - 30_000), id: 'ring:cam:doorbell:1', title: 'Someone at the Front door', severity: 'notice', source: 'ring' }];
    assert.equal(N.alertDupOf(ev, { id: 'ha-bell:1', title: 'Someone at the front door', severity: 'notice', source: 'ha' }, now), ev[0]);
    assert.equal(N.alertDupOf(ev, { id: 'ring:cam:doorbell:2', title: 'Someone at the Front door', severity: 'notice', source: 'ring' }, now), null, 'a second press is its own');
    assert.equal(N.alertDupOf(ev, { id: 'ha-bell:1', title: 'Someone at the Front door', severity: 'notice', source: 'ha' }, now + 3 * M), null, 'minutes later: its own');
    const wet = [{ at: iso(now - 1000), id: 'leak:a:x', title: 'Water detected: Sensor', severity: 'critical', source: 'ha' }];
    assert.equal(N.alertDupOf(wet, { id: 'leak:b', title: 'Water detected: Sensor', severity: 'critical', source: 'yolink' }, now), null, 'two leak sensors with one name are two leaks');
  });

  t('alert noise: quiet hours hold back what isn\'t urgent; safety always and critical (unless told not to) break through', () => {
    const house = { kinds: {}, rooms: {}, devices: {}, quietHours: '22-7', quietBreak: true, legacy: { awayOnly: false, repeat: true } };
    const phone = { id: 'w:aaaaaa', level: 'all', user: 'u1' };
    const D = (a, rules = house, hour = 3) => R.alertDecide(a, { rules, user: {}, target: phone, hour, minute: 0, pro: true, now: 1e12, home: null });
    const batt = { id: 'battery:ha:sensor.door', severity: 'notice', title: 'Low battery' }, offl = cam('porch', 'Porch');
    for (const a of [batt, offl]) { const d = D(a); assert.equal(d.push, false); assert.ok(d.why.includes('quiet-hours')); assert.equal(D(a, house, 12).push, true, 'daytime: goes'); }
    const leak = { id: 'leak:ha:binary_sensor.sink', severity: 'critical', title: 'Water detected: Sink' }, smoke = { id: 'smoke:x', severity: 'critical', title: 'Smoke alarm: Hall' };
    const net = { id: 'internet', severity: 'critical', title: 'The internet is down' };
    for (const a of [leak, smoke]) { assert.equal(D(a).push, true); assert.equal(D(a, { ...house, quietBreak: false }).push, true, 'safety breaks through even when critical doesn\'t'); }
    assert.equal(D(net).push, true, 'critical breaks through by default');
    assert.equal(D(net, { ...house, quietBreak: false }).push, false, '...unless the household said no');
  });

  t('alert noise: what quiet hours held back arrives as one summary when they end', () => {
    const q = {};
    N.quietHold(q, 'w:a', { title: 'Porch is not responding', severity: 'warning' }, t0);
    N.quietHold(q, 'w:a', { title: 'Low battery (9%): Door', severity: 'notice' }, t0 + M);
    N.quietHold(q, 'w:b', { title: 'Lamp is not responding', severity: 'warning' }, t0);
    N.quietHold(q, 'w:gone', { title: 'x' }, t0);
    let r = N.quietFlush(q, () => true, (tid) => tid !== 'w:gone');
    assert.deepEqual(r.send, [], 'still quiet: nothing yet');
    assert.deepEqual(Object.keys(r.keep), ['w:a', 'w:b'], 'a phone that was removed is forgotten');
    r = N.quietFlush(r.keep, (tid) => tid === 'w:b');   // w:a's quiet hours ended, w:b's (its own) haven't
    assert.equal(r.send.length, 1); assert.equal(r.send[0].tid, 'w:a');
    assert.equal(r.send[0].msg.title, 'While quiet hours were on: 2 alerts');
    assert.equal(r.send[0].msg.body, 'Low battery (9%): Door · Porch is not responding', 'newest first');
    assert.deepEqual(Object.keys(r.keep), ['w:b']);
    for (let i = 0; i < 80; i++) N.quietHold(q, 'w:c', { title: `n${i}` }, t0);
    assert.equal(q['w:c'].length, 50, 'at most 50 kept per phone');
  });

  t('alert noise: a problem that cleared by itself isn\'t unread in the inbox; events still are', () => {
    const openNow = new Set(['offline:ha:lock.front']);
    assert.equal(N.alertResolved({ id: 'offline:ha:lock.front:2026-11-29T03:00:00.000Z', cond: true, severity: 'warning' }, openNow), false, 'still down');
    assert.equal(N.alertResolved({ id: 'camoff:ha:camera.porch:2026-11-29T03:00:00.000Z', cond: true, severity: 'warning' }, openNow), true, 'answering again');
    assert.equal(N.alertResolved({ id: 'camoff:group:2026-11-29T03:00:00.000Z', group: ['camoff:a', 'offline:ha:lock.front'] }, openNow), false, 'a group: until every one has cleared');
    assert.equal(N.alertResolved({ id: 'camoff:group:x', group: ['camoff:a', 'camoff:b'] }, openNow), true);
    assert.equal(N.alertResolved({ id: 'cleared:leak:x', severity: 'ok' }, openNow), true, '"Cleared" lines are good news, not a to-do');
    assert.equal(N.alertResolved({ id: 'ring:cam:doorbell:1700000000', severity: 'notice' }, openNow), false, 'a doorbell press stays unread until read');
    const events = [{ id: 'camoff:ha:camera.porch:2026-11-29T03:00:00.000Z', at: '2026-11-29T03:00:00.000Z', title: 'Porch is not responding', severity: 'warning', cond: true },
      { id: 'ring:cam:doorbell:1', at: '2026-11-29T02:00:00.000Z', title: 'Someone at the Front door', severity: 'notice' }];
    const v = I.inboxView(events, { read: [], cleared: [] }, { decide: () => ({ app: true, kind: 'offline', panel: 'show' }), open: openNow });
    assert.equal(v.unread, 1); assert.equal(v.items[0].resolved, true); assert.equal(v.items[0].read, true); assert.equal(v.items[1].read, false);
  });
}
