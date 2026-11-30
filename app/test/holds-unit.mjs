/* Unit tests for "Hold - I took it offline" (src/server/40h-holds.js, how 40-alerts.js, 30-devices.js and 63-ui.js use it,
   and the screens' src/client/37c-holds.js). Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function holdsTests(t) {
  const D = globalThis.__casatorchHolds, H = globalThis.__casatorch;
  const devices = [
    { id: 'ha:camera.driveway', name: 'Driveway', kind: 'camera', online: false },
    { id: 'shelly:plug1', name: 'Garage plug', kind: 'plug', online: false },
    { id: 'ha:binary_sensor.sink_leak', name: 'Sink leak', kind: 'sensor', water: false, online: false },
    { id: 'ha:lock.front', name: 'Front door', kind: 'lock', online: false },
    { id: 'ha:sensor.smoke', name: 'Hall smoke', kind: 'sensor', smoke: false, online: false },
  ];

  t('holds: what a hold can cover - a device, a camera or network gear that went offline; never a safety device or alert', () => {
    assert.equal(D.holdKeyOf('camoff:ha:camera.driveway'), 'ha:camera.driveway');
    assert.equal(D.holdKeyOf('offline:shelly:plug1:2026-11-29T03:00:00.000Z'), 'shelly:plug1', 'a grouped id names the same device');
    assert.equal(D.holdKeyOf('netdev:m1:Office switch'), 'netdev:m1:Office switch'); assert.equal(D.holdKeyOf('offline:more'), null); assert.equal(D.holdKeyOf('leak:x'), null);
    assert.deepEqual(D.holdResolve('camoff:ha:camera.driveway', { devices }), { key: 'ha:camera.driveway', kind: 'camera', name: 'Driveway' });
    assert.deepEqual(D.holdResolve({ device: 'shelly:plug1' }, { devices }), { key: 'shelly:plug1', kind: 'device', name: 'Garage plug' });
    for (const id of ['offline:ha:binary_sensor.sink_leak', 'offline:ha:lock.front', 'offline:ha:sensor.smoke']) assert.equal(D.holdResolve(id, { devices }).safety, true, id);
    for (const id of ['leak:ha:binary_sensor.sink_leak', 'smoke:ha:sensor.smoke', 'temp:ha:x', 'dooropen:ha:binary_sensor.door']) assert.equal(D.holdResolve(id, { devices }).safety, true, id);
    assert.ok(D.holdResolve('offline:ha:light.gone', { devices }).error, 'not a device CasaTorch knows');
    assert.equal(D.holdResolve('netdev:m1:Office switch', { devices, net: { 'netdev:m1:Office switch': 'Office switch' } }).kind, 'netgear');
    assert.ok(D.holdResolve('netdev:m1:Nope', { devices, net: {} }).error);
    assert.ok(D.holdResolve('x'.repeat(300), { devices }).error);
    assert.equal(D.holdSafetyDevice({ id: 'ha:alarm_control_panel.home', kind: 'alarm' }), true);
  });

  t('holds: a hold put on a device still online waits for it to go down; it ends on the first good reading after that, or when its days run out', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const h = D.holdMake({ key: 'ha:camera.driveway', kind: 'camera', name: 'Driveway' }, { days: null, down: false }, now);
    assert.equal(h.until, null); assert.equal(h.sawDown, false);
    let r = D.holdCheck([h], () => 'up', now + 1000);
    assert.equal(r.keep.length, 1, 'still up: waits'); assert.equal(r.changed, false);
    r = D.holdCheck(r.keep, () => 'down', now + 2000); assert.equal(r.keep[0].sawDown, true); assert.ok(r.changed);
    r = D.holdCheck(r.keep, () => 'unknown', now + 3000); assert.equal(r.keep.length, 1, 'can\'t tell: kept');
    r = D.holdCheck(r.keep, () => 'up', now + 4000); assert.deepEqual(r.ended.map((x) => x.why), ['back']); assert.equal(r.keep.length, 0);
    const week = D.holdMake({ key: 'k', kind: 'device', name: 'K' }, { days: 7, down: true }, now);
    assert.equal(Date.parse(week.until) - now, 7 * 86400_000);
    assert.deepEqual(D.holdCheck([week], () => 'down', now + 8 * 86400_000).ended.map((x) => x.why), ['expired']);
    assert.equal(Date.parse(D.holdMake({ key: 'k', kind: 'device', name: 'K' }, { days: 9999 }, now).until) - now, 365 * 86400_000, 'a year at most');
  });

  t('holds: a held device raises no down alert and isn\'t counted as down; safety alerts are never quieted', () => {
    const keep = D.list;
    try {
      D.list = [{ key: 'ha:camera.driveway', kind: 'camera', name: 'Driveway', sawDown: true }, { key: 'ha:binary_sensor.sink_leak', kind: 'device', name: 'Sink', sawDown: true }];
      assert.equal(D.holdQuiets('camoff:ha:camera.driveway'), true); assert.equal(D.holdQuiets('offline:ha:camera.driveway:2026-11-29T03:00:00.000Z'), true);
      assert.equal(D.holdQuiets('leak:ha:binary_sensor.sink_leak'), false, 'a leak is never quieted, even from a held device');
      assert.equal(D.holdQuiets('camoff:ha:camera.porch'), false);
      const marked = D.holdsMark(devices);
      assert.equal(marked.find((d) => d.id === 'ha:camera.driveway').onHold, true); assert.equal(marked.find((d) => d.id === 'shelly:plug1').onHold, undefined);
      assert.equal(devices[0].onHold, undefined, 'copies: the providers\' lists are not changed');
    } finally { D.list = keep; }
    const alertsSrc = fs.readFileSync(new URL('../src/server/40-alerts.js', import.meta.url), 'utf8'), ui = fs.readFileSync(new URL('../src/server/63-ui.js', import.meta.url), 'utf8');
    assert.match(alertsSrc, /if \(d\.online === false && d\.kind === 'camera'\) \{ if \(!onHold\) camsOff\.push\(d\); \}/, 'cameras on hold: no "Camera offline"');
    assert.match(alertsSrc, /else if \(d\.online === false && !onHold &&/, 'devices on hold: no "not responding"');
    assert.match(alertsSrc, /if \(d\.water && cfg\('leak'\)\.on\) add/, 'the leak alert itself is untouched');
    assert.match(alertsSrc, /for \(const m of netRaw\) if \(!\(typeof holdQuiets === 'function' && holdQuiets\(m\.id\)\)\) add\(m\.id, m\);/, 'network gear on hold');
    assert.match(ui, /d\.online === false && !\(typeof holdOf === 'function' && holdOf\(d\.id\)\)/, 'the status bar doesn\'t count it as down');
    assert.match(fs.readFileSync(new URL('../src/client/36-security.js', import.meta.url), 'utf8'), /off = cams\.filter\(\(d\) => d\.online === false && !d\.onHold\);/, 'nor the Security page');
  });

  t('holds: ending by itself - a device back online ends its hold, network gear whose source is down is left alone', () => {
    const keep = D.list;
    try {
      D.list = [{ key: 'shelly:plug1', kind: 'device', name: 'Garage plug', sawDown: true }, { key: 'netdev:m1:Office switch', kind: 'netgear', name: 'Office switch', sawDown: true }];
      D.holdsTick([{ id: 'shelly:plug1', online: true }], [{ id: 'netsrc:m1' }]);
      assert.deepEqual(D.list.map((h) => h.key), ['netdev:m1:Office switch'], 'the plug is back; the switch can\'t be read');
      D.holdsTick([], []);
      assert.deepEqual(D.list, [], 'the source answers and the switch isn\'t down: back');
      const ev = H.alerts.events.find((e) => e.id.startsWith('hold-end:shelly:plug1'));
      assert.ok(ev && ev.severity === 'info' && ev.msg === '{name} is back - hold ended', 'on the history as good news, not a push');
    } finally { D.list = keep; }
  });

  const srv = H.app.listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  const B = `http://127.0.0.1:${srv.address().port}`;
  try {
    await t('holds: the routes - safety refused with 403, everyone sees the list', async () => {
      const src = fs.readFileSync(new URL('../src/server/40h-holds.js', import.meta.url), 'utf8');
      assert.match(src, /if \(r\.error\) return res\.status\(r\.safety \? 403 : 400\)/);
      assert.match(src, /if \(days != null && !\(Number\.isInteger\(days\) && days >= 1 && days <= 365\)\)/, 'for 1 to 365 days');
      assert.ok(Array.isArray((await (await fetch(`${B}/api/holds`)).json()).holds));
      assert.ok(Array.isArray((await (await fetch(`${B}/api/alerts`)).json()).holds), 'the Alerts page lists them');
    });
  } finally { srv.close(); }

  t('holds: admins only on the server; the screens offer it only to admins and never on a safety device', () => {
    const s = fs.readFileSync(new URL('../src/server/40h-holds.js', import.meta.url), 'utf8'), c = fs.readFileSync(new URL('../src/client/37c-holds.js', import.meta.url), 'utf8'), dr = fs.readFileSync(new URL('../src/client/13-drawers.js', import.meta.url), 'utf8');
    assert.match(s, /app\.post\('\/api\/holds', requireRole\('admin'\)/); assert.match(s, /app\.post\('\/api\/holds\/release', requireRole\('admin'\)/);
    assert.match(c, /const holdCanEdit = \(\) => !S\.status\?\.demo && \(S\.me\?\.signIn === false \|\| \(\['admin', 'owner'\]\.includes\(S\.me\?\.user\?\.role\) && !S\.me\?\.user\?\.panel\)\);/);
    assert.match(dr, /holdCanEdit\(\) && dev\.online === false && !dev\.onHold && dev\.water == null && dev\.smoke == null && !\['lock', 'alarm'\]\.includes\(dev\.kind\)/);
    const rows = new Map(fs.readFileSync(new URL('../../tools/i18n-strings.tsv', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => { const x = l.split('\t'); return [x[0], x]; }));
    const texts = new Set(['{name} is back - hold ended', '{name}: hold ended', 'Safety alerts can never be put on hold.', 'That hold has already ended.']);
    for (const m of c.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) texts.add(m[1].replace(/\\'/g, "'"));
    for (const x of texts) { const r = rows.get(x); assert.ok(r, `not in i18n-strings.tsv: ${x}`); assert.equal(r.length, 14, x); assert.ok(r.every(Boolean), x); }
  });
  t('holds: a damaged device-holds.json is checked - a hold with an unreadable end date is dropped (it used to never end)', () => {
    const x = D.holdsClean([{ key: 'ha:light.a', until: 'never', name: 'A' }, { key: 'ha:light.b', name: { x: 1 }, kind: 'weird', until: null, sawDown: 'yes' }, null, { key: 5 }]);
    assert.equal(x.length, 1); assert.equal(x[0].key, 'ha:light.b'); assert.equal(x[0].name, 'ha:light.b'); assert.equal(x[0].kind, 'device'); assert.equal(x[0].sawDown, false);
    assert.deepEqual(D.holdsClean('junk'), []);
  });
}
