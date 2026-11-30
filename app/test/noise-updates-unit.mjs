/* Unit tests for the alert-noise gaps filled from the private dashboard's policy (low-battery hysteresis, network gear that
   waits a few minutes) and for nightly automatic updates being on where the install supports them (64-updates.js and
   deploy/packaging/linux). Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function noiseUpdatesTests(t) {
  const N = globalThis.__casatorchAlertNoise, A = globalThis.__casatorchAlertTypes, U = globalThis.__casatorchUpdates;

  t('alert noise: a low battery is one alert - low at the chosen level, clear only 5 points above it', () => {
    assert.equal(N.BATTERY_BAND, 5);
    assert.equal(N.batteryLow(16, 15, false), false); assert.equal(N.batteryLow(15, 15, false), true, 'low at the level');
    assert.equal(N.batteryLow(18, 15, true), true, 'wavering just above: still the same alert'); assert.equal(N.batteryLow(20, 15, true), true);
    assert.equal(N.batteryLow(21, 15, true), false, 'clear once it is over the level + 5');
    assert.equal(N.batteryLow(20, 20, false), true); assert.equal(N.batteryLow(25, 20, true), true); assert.equal(N.batteryLow(26, 20, true), false, 'low at 20%, clear above 25%');
    assert.equal(N.batteryLow('n/a', 15, true), false); assert.equal(N.batteryLow(null, 15, false), false);
    const src = fs.readFileSync(new URL('../src/server/40-alerts.js', import.meta.url), 'utf8');
    assert.match(src, /batteryLow\(d\.battery, cfg\('battery'\)\.pct, !!\(alerts\.open\[`battery:\$\{d\.id\}`\] \|\| alerts\.pending\?\.\[`battery:\$\{d\.id\}`\]\)\)/, 'the open alert holds it low');
  });

  t('alert noise: network gear waits 5 minutes before it is news (a reboot); safety still never waits', () => {
    assert.equal(A.alertTypeCfg('netgear', {}).min, 5);
    assert.equal(A.alertHoldMin('netdev:m1:Office switch', {}), 5);
    assert.equal(A.alertHoldMin('leak:ha:x', {}), 0); assert.equal(A.alertHoldMin('smoke:ha:x', {}), 0);
  });

  t('updates: nightly automatic updates are on by default where the install can do them safely, off nowhere by surprise', () => {
    assert.deepEqual(U.updatePrefs('deb', undefined), { check: true, auto: true });
    assert.deepEqual(U.updatePrefs('pi-image', {}), { check: true, auto: true });
    assert.deepEqual(U.updatePrefs('deb', { auto: false }), { check: true, auto: false }, 'Settings › Updates turns it off');
    for (const i of ['docker', 'ha-addon', 'windows', 'macos', 'manual']) assert.equal(U.updatePrefs(i, {}).auto, false, `${i}: updated the platform's own way`);
    assert.ok(U.HOW_TO_UPDATE.docker && U.HOW_TO_UPDATE['ha-addon']);
  });

  t('updates: the nightly updater runs every night, checks the signed release, waits for health and rolls back', () => {
    const dir = new URL('../../deploy/packaging/linux/', import.meta.url);
    const up = fs.readFileSync(new URL('casatorch-update', dir), 'utf8'), timer = fs.readFileSync(new URL('casatorch-update.timer', dir), 'utf8'), post = fs.readFileSync(new URL('postinst', dir), 'utf8');
    assert.match(timer, /OnCalendar=\*-\*-\* 03:00/); assert.match(timer, /Persistent=true/);
    assert.match(post, /systemctl enable casatorch\.service casatorch-update\.timer/, 'the timer is switched on at install');
    assert.match(up, /c\.updates&&c\.updates\.auto===false\?'off':'on'/, 'on unless turned off');
    assert.match(up, /crypto'\),f=require\('fs'\);process\.exit\(c\.verify\(null/, 'the release\'s signature is checked');
    assert.match(up, /\/api\/health/, 'the new version must answer');
    assert.match(up, /rolled-back/, 'and the old one comes back if it doesn\'t');
    assert.match(up, /dpkg --compare-versions "\$pkgver" gt "\$cur"/, 'never a downgrade');
  });
}
