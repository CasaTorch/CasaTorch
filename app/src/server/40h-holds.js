/* ======================================================================
 * Holds: "Hold - I took it offline".
 * A camera, a device or a piece of network gear switched off on purpose isn't a problem. While it's on hold it raises
 * no "not responding" / "Camera offline" / "Network gear offline" alert - so nothing in the app, the inbox and its
 * count, the phones or a "3 cameras are not responding" group - and it isn't counted as down (the status bar, the
 * Security page); it shows "On hold" instead. The hold ends by itself on the first good reading after the device was
 * seen down (it's back), when its "for N days" runs out, or when an admin releases it.
 * Never safety: a hold never quiets a leak, smoke, gas or CO, a temperature, a door or a lock alert, and leak and smoke
 * sensors, locks and alarm panels can't be put on hold at all (their silence is the problem). Admins only.
 * Kept in DATA_DIR/device-holds.json.
 * ====================================================================== */
const HOLDS_FILE = path.join(DATA_DIR, 'device-holds.json');
const HOLDS_MAX = 200;
let holds = [];
/** device-holds.json as read from disk, every field checked: a damaged hold is dropped (one with an unreadable end date
    used to never end), never trusted. Pure. */
function holdsClean(list) {
  const iso = (v) => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
  return (Array.isArray(list) ? list : []).filter((h) => h && typeof h.key === 'string' && h.key.length <= 200 && (h.until == null || iso(h.until)))
    .map((h) => ({ key: h.key, kind: ['camera', 'device', 'netgear'].includes(h.kind) ? h.kind : 'device', name: String(typeof h.name === 'string' && h.name ? h.name : h.key).slice(0, 80),
      at: iso(h.at) ? h.at : new Date().toISOString(), until: h.until || null, by: typeof h.by === 'string' ? h.by.slice(0, 40) : null, sawDown: h.sawDown === true }))
    .slice(0, HOLDS_MAX);
}
try { holds = holdsClean(JSON.parse(fs.readFileSync(HOLDS_FILE, 'utf8'))?.holds); } catch { /* none yet */ }
const holdsSave = () => { try { fs.mkdirSync(DATA_DIR, { recursive: true }); writeFileSafe(HOLDS_FILE, JSON.stringify({ holds }), 0o600); } catch (e) { console.warn('holds: could not save', e.message); } };

/* ---- the rules (pure; test/holds-unit.mjs) ---- */
/** The only alerts a hold can quiet: a device not responding, a camera offline, network gear offline. */
const HOLD_ALERT = /^(offline|camoff):(.+)$/, HOLD_NET = /^netdev:/;
/** A device whose silence is itself the danger: never on hold. */
const holdSafetyDevice = (d) => !!d && (d.water != null || d.smoke != null || d.kind === 'lock' || d.kind === 'alarm' || d.armed != null || /^(lock|alarm_control_panel)\./.test(String(d.id || '').replace(/^ha:/, '')));
/** The hold key an alert id stands for: offline:ha:camera.porch -> ha:camera.porch, netdev:src:Name -> itself. */
function holdKeyOf(alertId) {
  const id = typeof alertBaseId === 'function' ? alertBaseId(alertId) : String(alertId || '');
  if (HOLD_NET.test(id)) return id;
  const m = HOLD_ALERT.exec(id); return m && m[2] !== 'more' ? m[2] : null;
}
/**
 * What a "Hold" on `ref` would hold: an alert id, or { device } (a device id). -> { key, kind, name } or { error, safety? }.
 * devices: the house's devices; net: network gear ids that exist ({ 'netdev:src:Name': name }).
 */
function holdResolve(ref, { devices = [], net = {} } = {}) {
  const raw = typeof ref === 'string' ? ref : ref?.device ? String(ref.device) : '';
  if (!raw || raw.length > 200) return { error: 'Which device?' };
  if (/^(leak|smoke|temp|dooropen|fridge|battery):/.test(raw)) return { error: 'Safety alerts can never be put on hold.', safety: true };
  const key = HOLD_ALERT.test(raw) || HOLD_NET.test(raw) ? holdKeyOf(raw) : raw;
  if (!key) return { error: 'Only a device, a camera or network gear that went offline can be put on hold.' };
  if (HOLD_NET.test(key)) return Object.hasOwn(net, key) ? { key, kind: 'netgear', name: String(net[key] || key.split(':').slice(2).join(':')).slice(0, 80) } : { error: 'That network device isn\'t known right now.' };
  const d = devices.find((x) => x.id === key);
  if (!d) return { error: 'That device isn\'t known right now.' };
  if (holdSafetyDevice(d)) return { error: `${d.name} is a safety device - leak and smoke sensors, locks and alarms can never be put on hold.`, safety: true };
  return { key, kind: d.kind === 'camera' ? 'camera' : 'device', name: String(d.name || key).slice(0, 80) };
}
/** A new hold. days: 1-365, or none for "until it's back". */
function holdMake(r, { days = null, by = null, down = false } = {}, now = Date.now()) {
  const n = Number(days), until = Number.isFinite(n) && n > 0 ? new Date(now + Math.min(365, n) * 86400_000).toISOString() : null;
  return { key: r.key, kind: r.kind, name: r.name, at: new Date(now).toISOString(), until, by: by ? String(by).slice(0, 40) : null, sawDown: !!down };
}
/**
 * The holds, checked against how each device is doing now. state(key) -> 'up' | 'down' | 'unknown'.
 * A hold whose device is back (its first good reading after it was seen down) or whose time ran out ends; a hold put
 * on a device that's still up waits for it to go down first. -> { keep, ended: [{ hold, why: 'back' | 'expired' }], changed }
 */
function holdCheck(list, state, now = Date.now()) {
  const keep = [], ended = []; let changed = false;
  for (const h0 of list) {
    const h = { ...h0 };
    if (h.until && Date.parse(h.until) <= now) { ended.push({ hold: h, why: 'expired' }); changed = true; continue; }
    const r = state(h.key);
    if (r === 'down' && !h.sawDown) { h.sawDown = true; changed = true; }
    if (r === 'up' && h.sawDown) { ended.push({ hold: h, why: 'back' }); changed = true; continue; }
    keep.push(h);
  }
  return { keep, ended, changed };
}
/** Is this alert quieted by a hold? Never a safety alert. */
function holdQuiets(alertId, list = holds) {
  if (!list.length || (typeof isSafetyAlert === 'function' && isSafetyAlert(alertId))) return false;
  const k = holdKeyOf(alertId);
  return !!k && list.some((h) => h.key === k);
}
const holdOf = (key) => holds.find((h) => h.key === key) || null;

/* ---- applied: devices marked "On hold", alerts left out, and holds ending by themselves ---- */
function holdsMark(devices) { if (!holds.length) return devices; return devices.map((d) => (holdOf(d.id) ? { ...d, onHold: true } : d)); }
/** From 40-alerts.js each minute: devices and network gear as they are now -> holds end when they're back. */
function holdsTick(devices, netRaw) {
  if (!holds.length) return;
  const byId = new Map(devices.map((d) => [d.id, d])), netDown = new Set(netRaw.filter((a) => HOLD_NET.test(a.id)).map((a) => a.id));
  const netUnknown = new Set(netRaw.filter((a) => /^netsrc:/.test(a.id)).map((a) => a.id.slice(7)));   // its source isn't answering: can't tell
  const state = (key) => {
    if (HOLD_NET.test(key)) return netUnknown.has(key.split(':')[1]) ? 'unknown' : netDown.has(key) ? 'down' : 'up';
    const d = byId.get(key); return !d ? 'unknown' : d.online === false ? 'down' : 'up';
  };
  const r = holdCheck(holds, state);
  if (!r.changed) return;
  holds = r.keep; holdsSave();
  for (const { hold: h, why } of r.ended) {
    console.log(`holds: ${h.name} - ${why === 'back' ? 'back, hold ended' : 'its time ran out'}`);
    if (typeof alerts === 'object' && Array.isArray(alerts.events)) {   // on the history only - an ending hold is good news, not a push
      alerts.events.unshift({ at: nowIso(), id: `hold-end:${h.key}:${nowIso()}`, severity: 'info', title: why === 'back' ? `${h.name} is back - hold ended` : `${h.name}: hold ended`, msg: why === 'back' ? '{name} is back - hold ended' : '{name}: hold ended', vars: { name: h.name }, source: 'casatorch' });
      alerts.events = alerts.events.slice(0, 300); if (typeof saveAlerts === 'function') saveAlerts();
    }
  }
}
const holdsView = () => holds.map((h) => ({ key: h.key, kind: h.kind, name: h.name, at: h.at, until: h.until, by: h.by, waiting: !h.sawDown }));

/* ---- routes: everyone signed in sees the holds; only admins hold and release ---- */
async function holdsNet() {
  const out = {};
  if (typeof netSources === 'function' && typeof netState === 'object') for (const s of netSources()) for (const d of netState[s.id]?.devices || []) if (d?.name) out[`netdev:${s.id}:${d.name}`] = d.name;
  return out;
}
app.get('/api/holds', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ holds: holdsView() }); });
app.post('/api/holds', requireRole('admin'), express.json({ limit: '2kb' }), async (req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const ref = typeof b.alert === 'string' ? b.alert.slice(0, 200) : typeof b.device === 'string' ? { device: b.device.slice(0, 200) } : null;
  const { devices } = await houseDevices().catch(() => ({ devices: [] }));
  const r = holdResolve(ref, { devices, net: await holdsNet() });
  if (r.error) return res.status(r.safety ? 403 : 400).json({ error: r.error, safety: !!r.safety });
  const days = b.days == null || b.days === '' ? null : Number(b.days);
  if (days != null && !(Number.isInteger(days) && days >= 1 && days <= 365)) return res.status(400).json({ error: 'For 1 to 365 days, or until it\'s back.' });
  const d = devices.find((x) => x.id === r.key), down = r.kind === 'netgear' ? true : d?.online === false;
  const was = holdOf(r.key);
  if (was) was.until = holdMake(r, { days }).until;
  else { if (holds.length >= HOLDS_MAX) return res.status(400).json({ error: 'Too many holds - release some first.' }); holds.push(holdMake(r, { days, by: req.user?.name || req.user?.username || null, down })); }
  holdsSave();
  // its open "not responding" alert closes now (and won't come back while it's held)
  if (typeof alerts === 'object') { for (const id of Object.keys(alerts.open || {})) if (holdQuiets(id)) delete alerts.open[id]; if (typeof saveAlerts === 'function') saveAlerts(); }
  if (typeof audit === 'function' && req.user) audit(req, 'device-hold', { device: r.name, days: days || 'until back' });
  if (typeof liveNudge === 'function') liveNudge();
  res.json({ ok: true, hold: holdsView().find((h) => h.key === r.key), holds: holdsView() });
});
app.post('/api/holds/release', requireRole('admin'), express.json({ limit: '1kb' }), (req, res) => {
  const key = String(req.body?.key || '').slice(0, 200), h = holdOf(key);
  if (!h) return res.status(404).json({ error: 'That hold has already ended.' });
  holds = holds.filter((x) => x !== h); holdsSave();
  if (typeof audit === 'function' && req.user) audit(req, 'device-hold-released', { device: h.name });
  if (typeof liveNudge === 'function') liveNudge();
  res.json({ ok: true, holds: holdsView() });
});
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchHolds = { holdsClean, holdKeyOf, holdResolve, holdMake, holdCheck, holdQuiets, holdSafetyDevice, holdsMark, holdsTick, holdsView, get list() { return holds; }, set list(v) { holds = v; } };
