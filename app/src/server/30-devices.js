/* ======================================================================
 * Devices without Home Assistant. Every provider turns its gear into the
 * same small shape, so the dashboard, alerts and the 3D floor plan treat a
 * Hue bulb, a Shelly plug and a Home Assistant light alike:
 *
 *   { id: 'shelly:192.168.1.40:0', provider, kind: light|switch|plug|sensor|camera|media|climate|lock,
 *     name, on?, powerW?, tempC?, humidity?, water?, open?, motion?, battery?, playing?, title?, online }
 *
 * Providers here: Shelly (local), Philips Hue (local), cameras (Frigate,
 * Reolink, any snapshot/RTSP camera), YoLink (official cloud API), and
 * Home Assistant when it is connected (32-ha.js). Ring is direct, in Basic (31-ring.js).
 * ====================================================================== */
const PROVIDERS = {};   // name -> { list(): Promise<device[]>, act?(device, action, value) }
/* ---- Integrations: one call, and a brand shows up everywhere ----
   integration({
     id: 'acme',                       // also the device id prefix: 'acme:<id>'
     label: 'Acme cameras', group: 'cameras' | 'controls' | 'sensors' | 'network' | 'energy' | 'day',
     desc: 'What it brings in', how: 'direct' | 'pro' | 'ha',
     href: '#network',                 // where in CasaTorch it's connected (or step/add for the setup wizard)
     replaces: ['old-catalog-key'],    // catalog cards this one stands in for on the Connect page
     connected: () => boolean,
     list: async () => devices,        // as any provider; cameras add camDevice('acme', id, {...})
     act: async (device, action, value) => ...,
     camera: { every: 3000, idle: 60000, snapshot: async (id) => ({ buf, type }), live: async (id) => ({ url, headers }) },
   })
   The Connect page lists it with its status, its devices join Home, Controls, Cameras, 3D, alerts and Ask,
   and cameras get pictures (cached, conditional, at the integration's own pace) and live video for free. */
const INTEGRATIONS = new Map();
function integration(def) {
  INTEGRATIONS.set(def.id, def);
  if (def.list) PROVIDERS[def.id] = { list: def.list, ...(def.act ? { act: def.act } : {}) };
  return def;
}
/** The standard camera fields for an integration's camera. */
const camDevice = (integ, id, extra = {}) => {
  const def = INTEGRATIONS.get(integ), enc = encodeURIComponent(id);
  return { id: `${integ}:${id}`, provider: integ, kind: 'camera', online: true, ...extra, snapshot: `/api/cam/${integ}/${enc}/snapshot`, every: def?.camera?.every || 3000, ...(def?.camera?.live ? { stream: `/api/cam/${integ}/${enc}/live` } : {}) };
};
app.get('/api/cam/:integ/:id/snapshot', async (req, res) => {
  const def = INTEGRATIONS.get(req.params.integ), id = String(req.params.id);
  if (!def?.camera?.snapshot || (def.pro && !proStatus().pro)) return res.status(404).end();
  if (def.camera.known && !(await def.camera.known(id))) return res.status(404).end();
  return sendSnap(req, res, `${def.id}:${id}`, () => def.camera.snapshot(id), { every: def.camera.every, idle: def.camera.idle });
});
app.get('/api/cam/:integ/:id/live', async (req, res) => {
  const def = INTEGRATIONS.get(req.params.integ), id = String(req.params.id);
  if (!def?.camera?.live || (def.pro && !proStatus().pro)) return res.status(404).end();
  if (def.camera.known && !(await def.camera.known(id))) return res.status(404).end();
  try { const up = await def.camera.live(id); if (!up?.url) return res.status(404).end(); return mjpegPass(req, res, `${def.id}:${id}`, up.url, up.headers); }
  catch { return res.status(502).end(); }
});
/* What's registered, and whether each is connected - the Connect page shows these next to the catalog. */
app.get('/api/integrations', async (_req, res) => {
  const counts = {}; for (const d of (await houseDevices().catch(() => ({ devices: [] }))).devices) counts[d.provider] = (counts[d.provider] || 0) + 1;
  res.json({ integrations: [...INTEGRATIONS.values()].filter((d) => d.label).map((d) => ({ id: d.id, label: d.label, group: d.group || 'controls', desc: d.desc || '', how: d.how || 'direct', href: d.href || null, step: d.step || null, add: d.add || null, replaces: d.replaces || [], connected: (() => { try { return !!d.connected?.(); } catch { return false; } })(), devices: counts[d.id] || 0 })) });
});
async function allDevices() {
  const out = [], errors = [];
  // Providers in parallel, each capped at 6 s, so one dead bridge never stalls the screen.
  const cap = (pr) => { let t; return Promise.race([pr, new Promise((_, no) => { t = setTimeout(() => no(new Error('did not answer in 6 s')), 6000); })]).finally(() => clearTimeout(t)); };   // no 6 s timer left behind per request
  await Promise.all(Object.entries(PROVIDERS).map(async ([name, p]) => {
    try { for (const d of await cap(cached(`dev:${name}`, 5_000, async () => ({ list: await p.list() }))).then((x) => x.list || [])) out.push(d); }
    catch (err) { errors.push({ provider: name, error: String(err.message) }); }
  }));
  return { devices: out, errors };
}
/** Every device, demo or real, with the names the household gave them (Settings > Names). */
async function houseDevices() {
  const r = isDemo() ? { devices: JSON.parse(fs.readFileSync(path.join(APP_DIR, '..', 'demo', 'floorplan', 'devices.json'), 'utf8')), errors: [] } : await allDevices();
  // The demo "without Home Assistant" (CASATORCH_DEMO_NOHA=1): only the brands CasaTorch reaches by itself - for honest side-by-side pictures.
  if (isDemo() && process.env.CASATORCH_DEMO_NOHA === '1') r.devices = r.devices.filter((d) => d.provider !== 'ha');
  const names = uiPrefs().deviceNames || {};
  /* Copies: the providers' lists are kept for a few seconds (allDevices) and shared, so naming them here would make the
     household's name the "original" one the next time - and the safety rule reads the original name. */
  r.devices = r.devices.map((d) => { const c = { ...d, originalName: d.originalName ?? d.name }; if (names[d.id]) c.name = names[d.id]; return c; });
  // Cameras you removed, and the same camera reached twice (through Home Assistant and directly): only one shows.
  const { show, hidden } = cameraSort(r.devices);
  r.devices = r.devices.filter((d) => d.kind !== 'camera' || show.has(d.id));
  r.hiddenCameras = hidden;
  if (typeof holdsMark === 'function') r.devices = holdsMark(r.devices);   // "On hold" - taken offline on purpose (40h-holds.js)
  return r;
}
/* Which cameras show: each physical camera once. The same camera often arrives several ways - Frigate directly, Frigate
   again through Home Assistant, a Reolink or Meraki camera that Home Assistant also has, Ring. Cameras from different
   connections are the same camera when they share a name (spelling, accents and "camera"/"cam" ignored), a Frigate
   camera name (Home Assistant's Frigate entities are named after it), or the address they are reached at.
   The best way in stays: Frigate (live video) first, then other direct cameras, then cloud ones, Home Assistant last.
   You can remove any camera, and add any back ("Detected cameras" on the Cameras and Security pages).
   Ring arrives in Home Assistant up to three ways for one camera - the Ring integration (camera.<name>_live_view),
   ring-mqtt (camera.<name>_snapshot) and Frigate (<name>) - so the endings _live_view, _snapshot, _live and _h264
   don't count either (CAM_TAIL, camBaseName: 29h-camauto.js). */
const camKey = (d) => { const s = String(d.originalName || d.name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, ''), cut = s.replace(CAM_TAIL, ''); return (cut.trim() ? cut : s).replace(/\b(camera|cam|doorbell cam|ipcam)\b/g, '').replace(/[^a-z0-9]+/g, ''); };
const camSlug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The ways two cameras can be recognized as one: name, Frigate camera name, address. */
function camKeys(d) {
  const k = [], n = camKey(d);
  if (n.length >= 3) k.push(`n:${n}`);
  if (d.frigateCam) { k.push(`f:${camSlug(d.frigateCam)}`); const b = camBaseName(d.frigateCam); if (b.length >= 3 && b !== camSlug(d.frigateCam)) k.push(`f:${b}`); }
  if (d.provider === 'ha' && /^ha:camera\./.test(d.id)) {
    const e = camSlug(d.id.slice(10)), b = camBaseName(d.id.slice(10));
    if (e.length >= 3) k.push(`f:${e}`);
    if (b.length >= 3) { if (b !== e) k.push(`f:${b}`); k.push(`r:${b}`); }   // r: the same camera through two Home Assistant integrations (Ring and ring-mqtt)
  }
  if (d.camHost) k.push(`h:${String(d.camHost).toLowerCase()}`);
  if (d.mac) k.push(`m:${String(d.mac).toLowerCase().replace(/[^0-9a-f]/g, '')}`);
  return k;
}
/** Lower is better: Frigate, other cameras on your network, integrations (Meraki, Reolink...), Ring, Home Assistant. */
const camRank = (d) => (d.provider === 'camera' ? (d.source === 'frigate' ? 0 : 1) : d.provider === 'ring' ? 3 : d.provider === 'ha' ? (d.liveVia === 'frigate' ? 3.5 : /_snapshot$/.test(d.id) ? 4.5 : 4) : 2);   // in Home Assistant: live through Frigate, then live view, then snapshots
/** Pure: which cameras show and which are hidden (removed by you, the same camera as one shown, or new and waiting
    for you to add it - prefs.pending, when Settings › Cameras › Show new cameras automatically is off). */
function camDedupe(cams, prefs = {}) {
  const removed = new Set(prefs.hidden || []), kept = new Set(prefs.shown || []), pending = new Set(prefs.pending || []);
  const up = cams.map((_, i) => i), find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
  const byKey = new Map();
  cams.forEach((d, i) => { for (const k of camKeys(d)) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); } });
  for (const [k, list] of byKey) for (const j of list.slice(1)) {
    const a = cams[list[0]], b = cams[j];
    if (a.provider !== b.provider || /^[hmr]:/.test(k)) up[find(j)] = find(list[0]);   // one connection doesn't list a camera twice by name - but the same address twice is one camera
  }
  const groups = new Map();
  cams.forEach((d, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(d); });
  const show = new Set(), hidden = [];
  for (const g of groups.values()) {
    const best = [...g].sort((a, b) => camRank(a) - camRank(b) || String(a.id).localeCompare(String(b.id)))[0];
    for (const d of g) {
      const source = d.source || d.provider;
      if (removed.has(d.id)) hidden.push({ id: d.id, name: d.name, source, why: 'removed' });
      else if (pending.has(d.id) && !kept.has(d.id)) hidden.push({ id: d.id, name: d.name, source, why: 'new' });
      else if (d !== best && !kept.has(d.id) && !removed.has(best.id)) hidden.push({ id: d.id, name: d.name, source, why: 'duplicate', of: best.name, ofId: best.id });
      else show.add(d.id);
    }
  }
  return { show, hidden };
}
function cameraSort(devices) {   // the address stays here: it is matched on, never sent to the page
  const hosts = new Map((config.cameras || []).map((c) => [`camera:${c.id}`, camHostOf(c)]));
  return camDedupe(devices.filter((d) => d.kind === 'camera').map((d) => (hosts.get(d.id) ? { ...d, camHost: hosts.get(d.id) } : d)), { ...(config.cameraHide || {}), pending: camAutoPending() });
}
app.put('/api/cameras/:id/visible', requireRole('admin'), express.json({ limit: '1kb' }), (req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  const id = String(req.params.id).slice(0, 200), on = req.body?.visible === true, p = config.cameraHide || {};
  const hidden = new Set(p.hidden || []), shown = new Set(p.shown || []);
  if (on) { hidden.delete(id); shown.add(id); } else { hidden.add(id); shown.delete(id); }
  saveConfig({ ...config, cameraHide: { hidden: [...hidden].slice(-300), shown: [...shown].slice(-300) } });
  if (on) camAutoAccept(id);   // a new camera waiting in Detected cameras: added now (29h-camauto.js)
  res.json({ ok: true });
});
/* ---- What the whole house is using right now, without counting anything twice. ----
   1. A meter you picked (Settings > Energy), or one that is clearly the whole house ("house power",
      "grid consumption", "mains"...): that is the answer.
   2. Otherwise add up plugs and power sensors - skipping a plug's own power sensor (counted on the plug)
      and a second sensor reporting the same big load (a car charger seen by both the car and the charger). */
const WHOLE_HOUSE = /\b(house|home|whole|total|grid|mains?|main_?panel|consumption|import)\b|_house_|_home_|_grid_|_total_/i;
function housePower(devices) {
  const withW = devices.filter((d) => Number.isFinite(d.powerW));
  const pick = config.energy?.meter && withW.find((d) => d.id === config.energy.meter);
  if (pick) return { watts: Math.round(pick.powerW), from: pick.name, parts: [{ id: pick.id, name: pick.name, w: Math.round(pick.powerW), meter: true }] };
  const meters = withW.filter((d) => d.kind === 'sensor' && !d.pairedTo && WHOLE_HOUSE.test(`${d.id} ${d.name}`) && !/charg|car|ev_|solar|battery|pv/i.test(`${d.id} ${d.name}`));
  if (meters.length) { const m = meters.sort((a, b) => b.powerW - a.powerW)[0]; return { watts: Math.round(m.powerW), from: m.name, parts: [{ id: m.id, name: m.name, w: Math.round(m.powerW), meter: true }] }; }
  let sum = 0; const seen = [], parts = [];
  for (const d of withW) {
    if (d.pairedTo || d.powerW <= 0 || d.powerW > 100_000 || /solar|pv_|production|generation/i.test(`${d.id} ${d.name}`)) continue;
    if (d.powerW >= 50 && seen.some((w) => Math.abs(w - d.powerW) <= Math.max(5, d.powerW * 0.02))) continue;   // the same reading twice (a plug and its own power sensor)
    seen.push(d.powerW); sum += d.powerW; parts.push({ id: d.id, name: d.name, w: Math.round(d.powerW) });
  }
  return { watts: Math.round(sum), from: null, parts: parts.sort((a, b) => b.w - a.w) };   // parts: exactly what adds up to the number shown
}
/* Where the power comes from, for the 3D Home's energy card: solar, a home battery and the grid, from
   whatever sensors the house has (Home Assistant's own names: solar/pv/inverter, battery/powerwall, grid).
   Anything not found stays null and isn't shown - nothing is made up. */
const SOLAR = /solar|\bpv\b|pv_|_pv|photovoltaic|inverter|production|generation/i, NOT_NOW = /forecast|today|daily|total|energy|yield|kwh/i;
function energyFlows(devices, useW) {
  const withW = devices.filter((d) => Number.isFinite(d.powerW) && !d.pairedTo), words = (d) => `${d.id} ${d.name}`;
  const solar = withW.filter((d) => SOLAR.test(words(d)) && !NOT_NOW.test(words(d)) && !/battery/i.test(words(d)));
  const solarW = solar.length ? Math.max(0, Math.round(solar.reduce((a, d) => a + d.powerW, 0))) : null;
  const batt = devices.find((d) => d.battery != null && /powerwall|home.?battery|battery.?storage|storage.?battery|\bess\b|encharge|sonnen|enphase.?battery/i.test(words(d)));
  const battW = withW.find((d) => /powerwall|battery.?(power|charg|discharg)|storage.?power/i.test(words(d)));
  const grid = withW.find((d) => /\bgrid\b|_grid|grid_|net.?(power|meter)|mains|utility/i.test(words(d)) && !SOLAR.test(words(d)));
  return { useW, solarW, gridW: grid ? Math.round(grid.powerW) : null, battery: batt || battW ? { pct: batt ? Math.round(batt.battery) : null, w: battW ? Math.round(battW.powerW) : null } : null,
    selfPct: solarW != null && useW > 0 ? Math.min(100, Math.round((solarW / useW) * 100)) : null };
}
/* ---- The safety rule: CasaTorch never unlocks, opens a garage door or gate, or disarms an alarm. ----
   Home Assistant doesn't always label things, so this also looks at what a device is called:
   a relay named "garage", a "gate" button, an "unlock" script or a "disarm" scene is treated the same way.
   Covers can always be closed and stopped; opening is only for blinds, shades, curtains and the like.
   An owner can allow a specific device in Settings › Safety if the name caught it by mistake. */
const SAFE_COVERS = new Set(['blind', 'shade', 'curtain', 'shutter', 'awning', 'window', 'damper', 'water']);   // 'water': a water valve
const RISKY_NAME = /garage|\bgates?\b|gate_|door(?!bell|_?sensor|_?contact)|\block|unlock|disarm|\balarm|opener|deadbolt|\b(puerta|port[oó]n|garaje|cerradura|alarma|verja|cerrojo|tor|t[üu]r|tuer|torantrieb|schloss|riegel|porte|portail|serrure|alarme|verrou|port[ãa]o|porta|garagem|fechadura|cancello|portone|serratura|allarme|poort|deur|hek|slot|alarm)\b|^shelly(plus|pro)?(1|2|uni|i3|i4)\b|^shelly(plus|pro)?1(pm|l)?[-_]/i;   // every language CasaTorch speaks; Shelly relay models keep their default name and often drive garage doors
const SAFETY_WHY = {
  sure: 'This scene, script or group can unlock a door, open a garage door or gate, or disarm an alarm, so CasaTorch won\'t run it. Use Home Assistant for it.',
  name: 'This scene, script or group switches something that looks like a door, gate, lock or alarm control, so CasaTorch won\'t run it. An owner can allow it in Settings › Safety.',
  unknown: 'CasaTorch couldn\'t check what this scene, script or group does, so it won\'t run it. An owner can allow it in Settings › Safety.',
};
function riskOf(d) {
  if (!d) return null;
  if (d.safety === 'sure') return { only: d.kind === 'cover' ? ['close', 'stop'] : [], why: SAFETY_WHY.sure };   // what it acts on (32-ha.js haSafetyLevels): no exception
  // The owner's "allow anyway" is for names caught by mistake - never for a real lock, alarm, or a cover that says it's a garage door, gate or door.
  const sure = d.kind === 'lock' || d.kind === 'alarm' || (d.kind === 'cover' && (d.risky || RISKY_COVERS.has(d.haClass)));
  if (!sure && (config.safety?.allow || []).includes(d.id)) return null;
  const words = `${d.id} ${d.originalName || d.name || ''}`;
  if (d.kind === 'lock') return { only: ['lock'], why: 'unlocking isn\'t available from CasaTorch - use your lock\'s own app' };
  if (d.kind === 'alarm') return { only: ['arm_home', 'arm_away', 'arm_night'], why: 'disarming isn\'t available from CasaTorch - use the alarm\'s own app or keypad' };
  if (d.kind === 'cover' && (d.risky || !SAFE_COVERS.has(d.haClass) || RISKY_NAME.test(words))) return { only: ['close', 'stop'], why: 'opening garage doors, gates and doors stays in their own app or Home Assistant' };
  if (d.domain === 'siren' || /siren/.test(d.id)) return { only: ['on'], why: 'sirens can be set off from CasaTorch, but only turned off where they were set' };
  if (['switch', 'plug', 'action', 'fan'].includes(d.kind) && RISKY_NAME.test(words)) return { only: [], why: `"${d.name}" looks like a door, gate, lock or alarm control, so CasaTorch won't switch it. An owner can allow it in Settings › Safety.` };
  if (d.safety === 'name' || d.safety === 'unknown') return { only: d.kind === 'cover' ? ['close', 'stop'] : [], why: SAFETY_WHY[d.safety] };
  return null;
}
const blocked = (d, action) => { const r = riskOf(d); return r && !r.only.includes(action) ? r.why : null; };
app.get('/api/devices', async (_req, res) => { const r = await houseDevices(); for (const d of r.devices) if (riskOf(d)) d.guarded = riskOf(d).only; res.json({ ...r, power: housePower(r.devices) }); });
/* Owner: the devices the safety rule is holding back, and the ones allowed anyway. */
app.get('/api/safety', requireRole('admin'), async (_req, res) => {
  const { devices } = await houseDevices(), allow = new Set(config.safety?.allow || []);
  res.json({ held: devices.filter((d) => ['switch', 'plug', 'action', 'fan', 'cover'].includes(d.kind) && (allow.has(d.id) || riskOf(d))).map((d) => ({ id: d.id, name: d.name, kind: d.kind, allowed: allow.has(d.id) && d.safety !== 'sure', ...(d.safety === 'sure' ? { fixed: true } : {}) })) });   // fixed: it can unlock, open or disarm - no exception
});
app.put('/api/safety/:id', express.json({ limit: '2kb' }), (req, res) => {
  if (signInOn() && req.user?.role !== 'owner') return res.status(403).json({ error: 'Only an owner can change this.' });
  const id = String(req.params.id).slice(0, 200), allow = new Set(config.safety?.allow || []);
  if (req.body?.allow === true) allow.add(id); else allow.delete(id);
  config.safety = { ...(config.safety || {}), allow: [...allow].slice(0, 200) }; saveConfig(config);
  if (typeof audit === 'function') audit(req, req.body?.allow ? 'safety-allow' : 'safety-hold', { id });
  res.json({ ok: true });
});
app.post('/api/devices/:id/:action', express.json(), async (req, res) => {
  if (isDemo()) { const d = (await houseDevices()).devices.find((x) => x.id === req.params.id); const why = blocked(d, req.params.action); if (why) return res.status(403).json({ error: why }); return res.json({ ok: true, demo: true }); }
  const id = String(req.params.id), prov = PROVIDERS[id.split(':')[0]];
  if (!prov?.act) return res.status(404).json({ error: 'that device cannot be controlled from here' });
  const { devices } = await allDevices(); const d = devices.find((x) => x.id === id);
  if (!d) return res.status(404).json({ error: 'device not found' });
  const why = blocked(d, String(req.params.action)); if (why) return res.status(403).json({ error: why });
  try { await prov.act(d, req.params.action, req.body?.value); CACHE.delete(`dev:${id.split(':')[0]}`); res.json({ ok: true }); }
  catch (err) { res.status(err?.status === 403 ? 403 : 502).json({ error: String(err.message) }); }
});

/* ---- Shelly: config.shelly = [{ host, name? }]. Gen1 (/status) and Gen2+ (/rpc). ---- */
PROVIDERS.shelly = {
  async list() {
    const out = [];
    await Promise.all((config.shelly || []).map(async (s) => {
      const base = `http://${s.host}`, tag = s.tag || s.host;   // a Shelly that moved keeps the ids it was added with (79m-moved.js)
      try {
        const info = await getJSON(`${base}/shelly`, { timeout: 4000 });
        if (info.gen >= 2) {
          const st = await getJSON(`${base}/rpc/Shelly.GetStatus`, { timeout: 4000 });
          for (const [k, v] of Object.entries(st)) {
            const [type, ch] = k.split(':');
            const id = `shelly:${tag}:${type}${ch ?? ''}`, name = s.name || info.name || info.id || s.host;
            if (type === 'switch') out.push({ id, provider: 'shelly', kind: 'plug', name, on: !!v.output, powerW: v.apower ?? null, online: true });
            if (type === 'temperature') out.push({ id, provider: 'shelly', kind: 'sensor', name, tempC: v.tC ?? null, online: true });
            if (type === 'humidity') out.push({ id, provider: 'shelly', kind: 'sensor', name, humidity: v.rh ?? null, online: true });
            if (type === 'flood') out.push({ id, provider: 'shelly', kind: 'sensor', name, water: !!v.alarm, online: true });
            if (type === 'devicepower') out.push({ id, provider: 'shelly', kind: 'sensor', name, battery: v.battery?.percent ?? null, online: true });
          }
        } else {
          const st = await getJSON(`${base}/status`, { timeout: 4000 });
          (st.relays || []).forEach((r, i) => out.push({ id: `shelly:${tag}:switch${i}`, provider: 'shelly', kind: 'plug', name: s.name || s.host, on: !!r.ison, powerW: st.meters?.[i]?.power ?? null, online: true }));
          if (st.tmp) out.push({ id: `shelly:${tag}:temperature`, provider: 'shelly', kind: 'sensor', name: s.name || s.host, tempC: st.tmp.tC ?? null, humidity: st.hum?.value ?? null, battery: st.bat?.value ?? null, online: true });
          if ('flood' in st) out.push({ id: `shelly:${tag}:flood`, provider: 'shelly', kind: 'sensor', name: s.name || s.host, water: !!st.flood, online: true });
        }
      } catch { out.push({ id: `shelly:${tag}:offline`, provider: 'shelly', kind: 'plug', name: s.name || s.host, online: false }); }
    }));
    return out;
  },
  async act(d, action) {
    const [, tag, part] = d.id.split(':'); const host = (config.shelly || []).find((s) => (s.tag || s.host) === tag)?.host || tag; const ch = Number(String(part).replace(/\D/g, '')) || 0;
    const on = action === 'on' ? true : action === 'off' ? false : !d.on;
    const info = await getJSON(`http://${host}/shelly`, { timeout: 4000 });
    if (info.gen >= 2) await getJSON(`http://${host}/rpc/Switch.Set?id=${ch}&on=${on}`);
    else await getJSON(`http://${host}/relay/${ch}?turn=${on ? 'on' : 'off'}`);
  },
};

/* ---- Philips Hue: config.hue = { host, username } (from pressing the bridge button, below). ---- */
PROVIDERS.hue = {
  async list() {
    const h = config.hue; if (!h?.host || !h?.username) return [];
    const lights = await getJSON(`http://${h.host}/api/${h.username}/lights`, { timeout: 5000 });
    if (Array.isArray(lights) && lights[0]?.error) throw new Error(lights[0].error.description);
    return Object.entries(lights || {}).map(([id, l]) => ({ id: `hue:${id}`, provider: 'hue', kind: 'light', name: l.name, on: !!l.state?.on, brightness: l.state?.bri != null ? Math.round(l.state.bri / 2.54) : null, online: l.state?.reachable !== false }));
  },
  async act(d, action, value) {
    const h = config.hue, id = d.id.split(':')[1];
    const body = action === 'brightness' ? { on: true, bri: Math.max(1, Math.min(254, Math.round(Number(value) * 2.54))) } : { on: action === 'on' ? true : action === 'off' ? false : !d.on };
    const r = await fetch(`http://${h.host}/api/${h.username}/lights/${id}/state`, { method: 'PUT', body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`Hue answered HTTP ${r.status}`);
  },
};
/** Pairing: the user presses the bridge's button, then this asks for a username. */
async function huePair(host) {
  const r = await fetch(`http://${host}/api`, { method: 'POST', body: JSON.stringify({ devicetype: 'casatorch#panel' }), signal: AbortSignal.timeout(6000) });
  const j = await r.json();
  if (j?.[0]?.success?.username) return { ok: true, username: j[0].success.username };
  if (j?.[0]?.error?.type === 101) return { ok: false, button: true, error: 'Press the round button on the Hue bridge, then try again within 30 seconds.' };
  return { ok: false, error: j?.[0]?.error?.description || 'the bridge did not answer as expected' };
}
/** Pair in one tap: ask, and while the bridge says "press my button", keep asking for up to 30 seconds - so the
    button can be pressed after tapping Pair (the bridge accepts new apps for 30 seconds after it's pressed). */
async function huePairWait(host, { ms = 30_000, every = 1500, pair = huePair, wait = sleep } = {}) {
  const end = Date.now() + ms;
  for (;;) {
    const r = await pair(host);
    if (r.ok || !r.button) return r;
    if (Date.now() + every > end) return { ok: false, button: true, timeout: true, error: 'The button on the Hue bridge wasn\'t pressed in time. Try again, and press it within 30 seconds.' };
    await wait(every);
  }
}
/** The bridge's own id once paired (to find it again if its address changes, 79m-moved.js). null when it doesn't say. */
const hueBridgeId = async (host, username) => movedId((await getJSON(`http://${host}/api/${username}/config`, { timeout: 5000 }).catch(() => null))?.bridgeid);

/* ---- Cameras: config.cameras = [{ id, name, type: frigate|reolink|snapshot, ... }] ---- */
function digestHeader(method, uri, user, pass, chal) {
  const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
  const p = Object.fromEntries([...chal.matchAll(/(\w+)="?([^",]+)"?/g)].map((m) => [m[1], m[2]]));
  const nc = '00000001', cnonce = crypto.randomBytes(8).toString('hex');
  const ha1 = md5(`${user}:${p.realm}:${pass}`), ha2 = md5(`${method}:${uri}`);
  const response = p.qop ? md5(`${ha1}:${p.nonce}:${nc}:${cnonce}:auth:${ha2}`) : md5(`${ha1}:${p.nonce}:${ha2}`);
  return `Digest username="${user}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${response}"${p.qop ? `, qop=auth, nc=${nc}, cnonce="${cnonce}"` : ''}${p.opaque ? `, opaque="${p.opaque}"` : ''}`;
}
/** GET an image with no auth, Basic, or Digest (Hikvision/Dahua/Amcrest use Digest). */
async function fetchImage(url, user, pass) {
  const u = new URL(url);
  const basic = user ? { Authorization: `Basic ${Buffer.from(`${user}:${pass || ''}`).toString('base64')}` } : {};
  let r = await fetch(u, { headers: basic, signal: AbortSignal.timeout(10000) });
  const chal = r.headers.get('www-authenticate');
  if (r.status === 401 && user && /digest/i.test(chal || '')) r = await fetch(u, { headers: { Authorization: digestHeader('GET', u.pathname + u.search, user, pass || '', chal) }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw Object.assign(new Error(`camera answered HTTP ${r.status}`), { status: r.status });
  // A picture, not an endless stream: an address that points at a video feed would otherwise fill the memory.
  const max = 20 * 1024 * 1024, chunks = []; let n = 0;
  if (Number(r.headers.get('content-length') || 0) > max) { r.body?.cancel?.().catch?.(() => {}); throw new Error('the camera sent something too big for a picture'); }
  for await (const c of r.body || []) { n += c.length; if (n > max) throw new Error('the camera sent something too big for a picture'); chunks.push(c); }
  return { type: r.headers.get('content-type') || 'image/jpeg', buf: Buffer.concat(chunks) };
}
/* Reolink: the password goes to the camera once, in the body of its sign-in (cmd=Login), never in an address; pictures
   are then asked for with the short-lived token it gives back (kept sealed in memory until it runs out). Only a camera
   whose firmware has no sign-in command gets the older way (the login in the address), on the home network. */
const REOLINK_TOKENS = new Map();   // host#user -> { t: sealed token, exp }
async function reolinkToken(c, fresh) {
  const id = `${c.host}#${c.username || 'admin'}`, hit = REOLINK_TOKENS.get(id);
  if (!fresh && hit && hit.exp > Date.now()) return unseal(hit.t);
  const r = await fetch(`http://${c.host}/cgi-bin/api.cgi?cmd=Login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ cmd: 'Login', action: 0, param: { User: { userName: c.username || 'admin', password: c.password || '' } } }]), signal: AbortSignal.timeout(10000) });
  let j = null; try { j = await r.json(); } catch { /* not this API */ }
  const tok = j?.[0]?.value?.Token;
  if (!tok?.name) { if (!r.ok || !Array.isArray(j)) return null; throw Object.assign(new Error('the camera refused that user name or password'), { status: 401 }); }
  REOLINK_TOKENS.set(id, { t: seal(tok.name), exp: Date.now() + Math.max(60, Math.min(3600, Number(tok.leaseTime) || 3600) - 60) * 1000 });
  if (REOLINK_TOKENS.size > 50) REOLINK_TOKENS.delete(REOLINK_TOKENS.keys().next().value);
  return tok.name;
}
async function reolinkSnap(c) {
  const snap = (auth) => fetchImage(`http://${c.host}/cgi-bin/api.cgi?cmd=Snap&channel=${c.channel || 0}&rs=casatorch${Date.now()}&${auth}`);
  const tok = await reolinkToken(c);
  if (tok === null) return snap(`user=${encodeURIComponent(c.username)}&password=${encodeURIComponent(c.password)}`);   // older firmware without cmd=Login
  try { return await snap(`token=${encodeURIComponent(tok)}`); }
  catch { return snap(`token=${encodeURIComponent(await reolinkToken(c, true))}`); }   // the token ran out early (the camera restarted)
}
const SNAP_SIZES = [240, 360, 480, 720, 1080, 1440];
/** The picture height to make for a requested one: the next size up (so it is never blurry), 720 when none is asked. */
const snapSize = (h) => { const n = Number(h); return Number.isFinite(n) && n > 0 ? SNAP_SIZES.find((s) => s >= n) || 1440 : 720; };
const CAMERA_SNAPSHOT = {
  frigate: (c) => frigateSnapshot(c),
  reolink: (c) => reolinkSnap(c),
  snapshot: (c) => fetchImage(c.snapshotUrl, c.username, c.password),
};
/* Where a camera on your network is reached (host, plus the channel on a recorder): two entries with the same one are one camera. */
const camHostOf = (c) => { try { if (c.type === 'reolink' && c.host) return `${c.host}#${c.channel || 0}`; if (c.type === 'snapshot' && c.snapshotUrl) { const u = new URL(c.snapshotUrl); return `${u.host}${u.pathname}${u.search}`; } } catch { /* not an address */ } return null; };
PROVIDERS.camera = {
  async list() { return (config.cameras || []).map((c) => ({ id: `camera:${c.id}`, provider: 'camera', kind: 'camera', name: c.name, source: c.type, live: c.type === 'frigate', ...(c.type === 'frigate' && c.camera ? { frigateCam: c.camera } : {}), stream: c.type === 'frigate' ? `/api/cameras/${encodeURIComponent(c.id)}/live` : undefined, snapshot: `/api/cameras/${encodeURIComponent(c.id)}/snapshot`, every: 2000, online: true })); },
};
/* Ready pictures for every camera soon after start-up, so the first look is never blank. */
setTimeout(() => { if (!isDemo()) for (const c of config.cameras || []) if (CAMERA_SNAPSHOT[c.type]) snapRefresh(snapEntry(`camera:${c.id}`, () => CAMERA_SNAPSHOT[c.type](c), 'local')); }, 2000).unref?.();
/* Live video for Frigate cameras: Frigate's own MJPEG stream, passed through (mjpegPass in 29-camcache.js). */
app.get('/api/cameras/:id/live', async (req, res) => {
  const c = (config.cameras || []).find((x) => x.id === req.params.id);
  if (!c || c.type !== 'frigate') return res.status(404).end();
  // the grid asks for a small, gentle stream; the full-screen view for the full one
  const h = Math.min(1080, Math.max(180, Number(req.query.h) || 720)), fps = Math.min(15, Math.max(1, Number(req.query.fps) || 10));
  return mjpegPass(req, res, `camera:${c.id}:${h}`, (signal) => frigateStream(c, signal, { h, fps }));
});
app.get('/api/cameras/:id/snapshot', async (req, res) => {
  if (isDemo()) {   // a drawn stand-in so the demo has pictures
    const name = String(req.params.id).replace(/[^\w -]/g, ''), t = new Date().toLocaleTimeString('en-US');
    res.setHeader('Content-Type', 'image/svg+xml'); res.setHeader('Cache-Control', 'no-store');
    return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e3a5f"/><stop offset="1" stop-color="#0b1220"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><rect y="250" width="640" height="110" fill="#14301f"/><rect x="250" y="120" width="140" height="140" fill="#3b2f2a"/><polygon points="240,125 320,70 400,125" fill="#5b3b30"/><rect x="300" y="190" width="40" height="70" fill="#1f160f"/><text x="16" y="30" fill="#fff" font-family="monospace" font-size="18">${name.toUpperCase()}  DEMO</text><text x="624" y="30" text-anchor="end" fill="#fff" font-family="monospace" font-size="16">${t}</text></svg>`);
  }
  const c = (config.cameras || []).find((x) => x.id === req.params.id);
  if (!c || !CAMERA_SNAPSHOT[c.type]) return res.status(404).end();
  // Frigate makes the picture at the size asked for (?h= the tile's height in real pixels): a few sizes, each kept ready
  const h = c.type === 'frigate' ? snapSize(req.query.h) : 720;
  if (h !== 720) return sendSnap(req, res, `camera:${c.id}@${h}`, () => frigateSnapshot(c, h), 'local');
  return sendSnap(req, res, `camera:${c.id}`, () => CAMERA_SNAPSHOT[c.type](c), 'local');
});

/* ---- YoLink: official cloud API. config.yolink = { uaid, secret } (YoLink app > Settings > Account > Advanced > User Access Credentials). ---- */
const yolink = { token: null, exp: 0 };
async function yolinkCall(body) {
  const c = config.yolink;
  if (!yolink.token || Date.now() > yolink.exp) {
    const r = await fetch('https://api.yosmart.com/open/yolink/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.uaid, client_secret: c.secret }), signal: AbortSignal.timeout(10000) });
    const j = await r.json(); if (!j.access_token) throw new Error('YoLink refused the credentials');
    yolink.token = seal(j.access_token); yolink.exp = Date.now() + ((j.expires_in || 3600) - 120) * 1000;
  }
  const r = await fetch('https://api.yosmart.com/open/yolink/v2/api', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unseal(yolink.token) || ''}` }, body: JSON.stringify({ time: Date.now(), ...body }), signal: AbortSignal.timeout(10000) });
  const j = await r.json(); if (j.code !== '000000') throw new Error(j.desc || `YoLink error ${j.code}`);
  return j.data;
}
PROVIDERS.yolink = {
  async list() {
    if (!config.yolink?.uaid) return [];
    return cached('yolink:list', 60_000, async () => {
      const { devices = [] } = await yolinkCall({ method: 'Home.getDeviceList' });
      const out = [];
      for (const d of devices.filter((x) => ['LeakSensor', 'DoorSensor', 'THSensor', 'MotionSensor', 'VibrationSensor'].includes(x.type))) {
        try {
          const s = (await yolinkCall({ method: `${d.type}.getState`, targetDevice: d.deviceId, token: d.token }))?.state || {};
          out.push({ id: `yolink:${d.deviceId}`, provider: 'yolink', kind: 'sensor', name: d.name, water: d.type === 'LeakSensor' ? s.state === 'alert' : undefined, open: d.type === 'DoorSensor' ? s.state === 'open' : undefined,
            motion: d.type === 'MotionSensor' ? s.state === 'alert' : undefined, tempC: s.temperature ?? undefined, humidity: s.humidity ?? undefined, battery: s.battery != null ? s.battery * 25 : undefined, online: s.online !== false });
        } catch { out.push({ id: `yolink:${d.deviceId}`, provider: 'yolink', kind: 'sensor', name: d.name, online: false }); }
      }
      return { list: out };
    }).then((x) => x.list);
  },
};
