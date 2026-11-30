/* ======================================================================
 * Less alert noise: grouping, one alert from many sources, quiet-hours
 * summaries, and alerts that resolve themselves.
 *
 *  - Grouping. Several cameras or devices that stop answering at about the
 *    same time (a power cut, a switch that rebooted) are one event, not five:
 *    each shows on the Alerts tab at once, but phones get one push - "3
 *    cameras are not responding: Porch, Garage, Driveway" - after a short
 *    gathering window (2 minutes). Only devices, cameras, low batteries,
 *    network gear and servers group; safety alerts (water, smoke, freezing)
 *    and the internet never wait and never group.
 *  - One alert, not two. The same alert from two sources (Ring and Home
 *    Assistant both reporting the same doorbell) within 2 minutes is kept
 *    once. Safety alerts are never merged.
 *  - Quiet hours. What quiet hours held back from a phone isn't lost: when
 *    that phone's quiet hours end, it gets one summary ("While quiet hours were
 *    on: 4 alerts"). Safety alerts were never held back to begin with.
 *  - Resolved by itself. A condition that has cleared (the device answers
 *    again, the battery was changed) doesn't count as unread in the inbox.
 *
 * All of it can be turned off in Settings › Alerts (rules.group,
 * rules.quietSummary; both on by default). Pure functions here, unit tested in
 * test/alert-noise-unit.mjs; 40-alerts.js and 41-notify.js call them.
 * Nothing here switches a device: alerts only notify.
 * ====================================================================== */
const ALERT_GATHER_MS = 2 * 60_000, ALERT_DUP_MS = 2 * 60_000;
/* What groups, and how a group says itself (msg is translated in the browser; title is the English the phones get). */
const ALERT_GROUP_DEFS = Object.freeze({
  camoff: { msg: '{n} cameras are not responding: {names}', en: 'cameras are not responding' },
  offline: { msg: '{n} devices are not responding: {names}', en: 'devices are not responding' },
  battery: { msg: '{n} batteries are low: {names}', en: 'batteries are low' },
  netdev: { msg: '{n} network devices are offline: {names}', en: 'network devices are offline' },
  server: { msg: '{n} servers are not responding: {names}', en: 'servers are not responding' },
});
/** The group an alert belongs to (its id's first part), or null when it never groups. Pure. */
function alertGroupKey(id) {
  const base = alertBaseId(String(id || '')), k = base.split(':')[0];
  return Object.hasOwn(ALERT_GROUP_DEFS, k) && base !== 'offline:more' && !isSafetyAlert(base) ? k : null;
}
const SEV_RANK = { critical: 0, warning: 1, event: 2, notice: 3, info: 4, ok: 5 };
/** One alert for several of a kind. Pure. */
function alertGroupMake(key, items, nowIso) {
  const D = ALERT_GROUP_DEFS[key], names = items.map((a) => String(a.name || a.title || '').slice(0, 60)).filter(Boolean);
  const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ', …' : '');
  const severity = items.map((a) => a.severity || 'info').sort((a, b) => (SEV_RANK[a] ?? 9) - (SEV_RANK[b] ?? 9))[0];
  return { id: `${key}:group:${nowIso}`, severity, title: `${items.length} ${D.en}: ${shown}`, msg: D.msg, vars: { n: items.length, names: shown },
    source: 'casatorch', url: '/#alerts', group: items.map((a) => alertBaseId(a.id)), cond: true };
}
/**
 * One minute's new alerts (ready to go out) through the gathering window. Pure.
 * gather: { <key>: { since: ms, items: [alert] } } (kept in alerts.json); ready: alerts that just opened;
 * open: ids open right now; on: grouping on (Settings › Alerts). Returns the next gather and what to raise now.
 */
function alertGatherStep(gather, ready, open, now, { on = true, wait = ALERT_GATHER_MS } = {}) {
  const next = {}, raise = [], iso = new Date(now).toISOString();
  for (const [k, g] of Object.entries(gather || {})) if (g && Array.isArray(g.items)) next[k] = { since: g.since, items: g.items.slice() };
  for (const a of ready) {
    const k = on ? alertGroupKey(a.id) : null;
    if (!k) { raise.push({ ...a, id: `${a.id}:${iso}` }); continue; }
    const g = (next[k] ||= { since: now, items: [] });
    if (!g.items.some((x) => x.id === a.id)) g.items.push(a);
  }
  for (const [k, g] of Object.entries(next)) {
    if (now - g.since < wait && on) continue;
    delete next[k];
    const still = g.items.filter((a) => open.has(a.id));   // it cleared while we waited: nothing to say
    if (still.length === 1) raise.push({ ...still[0], id: `${still[0].id}:${iso}` });
    else if (still.length > 1) raise.push(alertGroupMake(k, still, iso));
  }
  return { gather: next, raise };
}
/** The same alert already raised from another source within the window, or null. Never for safety or "Cleared". Pure. */
function alertDupOf(events, a, now, win = ALERT_DUP_MS) {
  if (!a?.title || a.severity === 'ok' || isSafetyAlert(alertBaseId(a.id))) return null;
  const t = String(a.title).trim().toLowerCase();
  for (const e of events || []) {
    const at = Date.parse(e.at); if (!(now - at < win)) break;   // newest first
    if (e.severity !== 'ok' && String(e.title || '').trim().toLowerCase() === t && (e.source || '') !== (a.source || '')) return e;
  }
  return null;
}
/** Has this history entry resolved by itself (its condition cleared)? "Cleared" lines count as resolved. Pure. */
function alertResolved(a, open) {
  if (!a) return false;
  if (a.severity === 'ok') return true;
  if (Array.isArray(a.group)) return !a.group.some((id) => open.has(id));
  if (a.cond || a.since) return !open.has(alertBaseId(a.id));
  return false;
}
/* ---- quiet hours: what was held back, as one summary when they end ---- */
/** Note an alert quiet hours held back from this phone. Pure on the queue it's given. */
function quietHold(q, targetId, a, now = Date.now()) {
  const list = (q[targetId] ||= []);
  list.push({ at: new Date(now).toISOString(), title: String(a.title || '').slice(0, 120), sev: a.severity || 'info' });
  if (list.length > 50) list.splice(0, list.length - 50);
  return q;
}
/** The summaries due now: for each phone with something held whose quiet hours are over. Pure: quietFor(targetId) says
    whether that phone is in quiet hours now; known(targetId) whether it still exists. */
function quietFlush(q, quietFor, known = () => true) {
  const send = [], keep = {};
  for (const [tid, list] of Object.entries(q || {})) {
    if (!list?.length || !known(tid)) continue;
    if (quietFor(tid)) { keep[tid] = list; continue; }
    const n = list.length;
    send.push({ tid, msg: { title: n === 1 ? 'While quiet hours were on: 1 alert' : `While quiet hours were on: ${n} alerts`, body: list.slice(-3).reverse().map((x) => x.title).join(' · ').slice(0, 200), tag: 'quiet-summary', url: '/#alerts', sev: 'info' } });
  }
  return { send, keep };
}
async function quietTick() {
  if (!isConfigured() || isDemo() || !alerts.quietQ || !Object.keys(alerts.quietQ).length) return;
  const all = alertTargets(), { hour, minute } = houseHM(), house = alertRulesHouse();
  const quietFor = (tid) => { const t = all.find((x) => x.id === tid), U = t?.user ? alertRulesUser(t.user) : {}; const spec = U.quietHours && U.quietHours !== 'house' ? U.quietHours : house.quietHours; return quietIn(spec, hour, minute); };
  const { send, keep } = quietFlush(alerts.quietQ, quietFor, (tid) => all.some((x) => x.id === tid));
  if (!send.length && Object.keys(keep).length === Object.keys(alerts.quietQ).length) return;
  alerts.quietQ = keep; saveAlerts();
  await Promise.allSettled(send.map(({ tid, msg }) => alertSendTo([all.find((x) => x.id === tid)], msg)));
}
setInterval(() => { quietTick().catch(() => {}); }, 60_000).unref?.();
const alertGroupOn = () => config.alerts?.rules?.group !== false;
const alertQuietSummaryOn = () => config.alerts?.rules?.quietSummary !== false;

/* A low battery without the repeats: low at the chosen level (15% unless Settings › Alerts says otherwise), and it stays
   low until it's back over that level + 5 - a battery wavering 14-16% is one alert, not one each time it ticks over the
   line. `was`: the alert is open (or waiting its minute) already. Pure. */
const BATTERY_BAND = 5;
const batteryLow = (pct, low, was = false) => { const n = pct == null || pct === '' ? NaN : Number(pct); return Number.isFinite(n) && n <= (was ? low + BATTERY_BAND : low); };
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchAlertNoise = { ALERT_GROUP_DEFS, ALERT_GATHER_MS, alertGroupKey, alertGroupMake, alertGatherStep, alertDupOf, alertResolved, quietHold, quietFlush, batteryLow, BATTERY_BAND };
