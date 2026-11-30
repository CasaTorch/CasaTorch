/* ======================================================================
 * Big alerts, Away mode and the leak alarm.
 *
 * Big alerts: any reminder (78-nudges.js) can be a big one - "Feed the dog" at 5 PM, "Morning meds". At its time
 * every CasaTorch screen shows it full screen with a friendly moving picture (a pet bowl, an egg in a pan, a pill,
 * a bell) for 2 minutes, or until someone taps Dismiss (that clears it on every screen). Its chime plays on the
 * screens and, when chosen, on smart speakers through Home Assistant (each speaker's volume is set for the chime and
 * put back after). With the pet chime - three soft rising notes - it plays 5 seconds, pauses 5 and plays 5 again.
 * Phones get it when the reminder says so (as any reminder, 78-nudges.js).
 *
 * Away mode: one switch on Home that keeps the chosen big alerts quiet (no picture, no chime, no speakers, no push)
 * while nobody is there to hear them - until a time, until someone comes home (Home Assistant's people), or until
 * it's turned off. It never silences anything else, and never a leak.
 *
 * The leak alarm: when any leak sensor CasaTorch knows (Home Assistant moisture sensors, Meraki MT, Shelly Flood,
 * YoLink) finds water, the "Water leak" safety alert (40-alerts.js) also takes over every screen until someone taps
 * Dismiss, with its own sound - 30 seconds, 10 quiet, 30 more - on the screens and the speakers. It is the same
 * alert: the phones get its one push from 40-alerts.js (no second one), and Dismiss is "Got it" for it, which stops
 * the repeats. Away mode never silences it; optional quiet hours (off unless you set them) keep only its sound off.
 *
 * Only these Home Assistant services are ever called here: media_player.volume_set, media_player.play_media and
 * media_player.media_stop (bgaHaAllowed). Never a lock, a cover, an alarm panel - alerts only notify.
 * Kept in DATA_DIR/alarms.json.
 * ====================================================================== */
const BGA_FILE = path.join(DATA_DIR, 'alarms.json');
const BGA_ART = ['bowl', 'egg', 'pill', 'bell'];
const BGA_HOLD_SEC = 120;                 // a big alert stays up 2 minutes unless dismissed
const BGA_PET_AT = [0, 10];               // the pet chime (5 s long): at 0 and 10 s - 5 on, 5 off, 5 on
const BGA_ONCE_AT = [0];                  // any other chime: once
const LEAK_PLAY = 30, LEAK_PAUSE = 10;    // the leak sound: 30 s on, 10 s off, 30 s on
const LEAK_AT = [0, LEAK_PLAY + LEAK_PAUSE];
const BGA_HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const bgaDefaults = () => ({ speakers: [], volume: 0.5, leakQuiet: { on: false, from: '21:00', to: '08:00' } });
const bga = { cfg: bgaDefaults(), away: { on: false }, big: null, leak: null, leakSeen: {}, demoAway: null };
(function bgaLoad() {
  let d; try { d = JSON.parse(fs.readFileSync(BGA_FILE, 'utf8')); } catch { return; /* first run, or unreadable: the defaults */ }
  /* Each part checked on its own: a damaged file loses only what is damaged (an Away mode with a broken end time
     used to stay on for good, keeping big alerts quiet; a leak alarm with broken sensors stopped the leak check). */
  const s = bgaCleanState(d);
  bga.cfg = s.cfg; bga.away = s.away; bga.leak = s.leak; bga.leakSeen = s.leakSeen;   // a leak alarm still up survives a restart
})();
const bgaSave = () => { try { fs.mkdirSync(DATA_DIR, { recursive: true }); writeFileSafe(BGA_FILE, JSON.stringify({ cfg: bga.cfg, away: bga.away, leak: bga.leak, leakSeen: bga.leakSeen }), 0o600); } catch (e) { console.warn('alarms: could not save', e.message); } };
const bgaKey = () => crypto.randomBytes(6).toString('hex');
const bgaIso = (ms) => new Date(ms).toISOString();
const bgaChanged = () => { if (typeof liveNudge === 'function') liveNudge(); };   // every screen looks again within a second

/* ---- the rules (pure; test/alarms-unit.mjs) ---- */
const bgaIsoOk = (v) => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
/** alarms.json as read from disk -> { cfg, away, leak, leakSeen }, every field checked; anything damaged is dropped. */
function bgaCleanState(d) {
  const x = d && typeof d === 'object' ? d : {};
  let cfg; try { cfg = bgaCleanCfg(x.cfg || {}, bgaDefaults()); } catch { cfg = bgaDefaults(); }
  const a = x.away && typeof x.away === 'object' ? x.away : {};
  let away = { on: false };
  if (a.on === true && ['home', 'time', 'never'].includes(a.until) && (a.until !== 'time' || bgaIsoOk(a.offAt))) {
    away = { on: true, since: bgaIsoOk(a.since) ? a.since : null, until: a.until, offAt: a.until === 'time' ? a.offAt : null, by: typeof a.by === 'string' ? a.by.slice(0, 40) : null };
  }
  const l = x.leak && typeof x.leak === 'object' ? x.leak : null;
  const sensors = Array.isArray(l?.sensors) ? l.sensors.filter((z) => z && typeof z.id === 'string' && z.id.length <= 200).slice(0, 10)
    .map((z) => ({ id: z.id, name: String(typeof z.name === 'string' ? z.name : 'Leak sensor').slice(0, 60), since: bgaIsoOk(z.since) ? z.since : null })) : [];
  const leak = l && /^[0-9a-f]{12}$/.test(String(l.key)) && sensors.length && bgaIsoOk(l.startedAt)
    ? { key: l.key, sensors, startedAt: l.startedAt, chimeAt: Array.isArray(l.chimeAt) ? l.chimeAt.filter((n) => Number.isFinite(n) && n >= 0 && n <= 600).slice(0, 4) : [], playFor: LEAK_PLAY,
      quiet: l.quiet === true, test: l.test === true, dismissedAt: bgaIsoOk(l.dismissedAt) ? l.dismissedAt : null, by: typeof l.by === 'string' ? l.by.slice(0, 40) : null }
    : null;
  const leakSeen = {};
  if (x.leakSeen && typeof x.leakSeen === 'object' && !Array.isArray(x.leakSeen)) for (const [k, v] of Object.entries(x.leakSeen).slice(0, 200)) if (k.length <= 200 && bgaIsoOk(v)) leakSeen[k] = v;
  return { cfg, away, leak, leakSeen };
}
/** The settings from a request body over the old ones. Throws a sentence for a person. */
function bgaCleanCfg(b, old = bgaDefaults()) {
  const x = b && typeof b === 'object' ? b : {};
  const speakers = Array.isArray(x.speakers) ? [...new Set(x.speakers.map(String))] : old.speakers;
  if (speakers.length > 10) throw new Error('Up to 10 speakers.');
  if (speakers.some((s) => !/^media_player\.[a-z0-9_]{1,80}$/.test(s))) throw new Error('A speaker is a Home Assistant media player.');
  const vol = x.volume == null ? old.volume : Number(x.volume);
  if (!Number.isFinite(vol) || vol < 0.05 || vol > 1) throw new Error('Speaker volume is between 5% and 100%.');
  const q = x.leakQuiet && typeof x.leakQuiet === 'object' ? x.leakQuiet : {}, oq = old.leakQuiet || bgaDefaults().leakQuiet;
  const from = String(q.from ?? oq.from), to = String(q.to ?? oq.to);
  if (!BGA_HM.test(from) || !BGA_HM.test(to)) throw new Error('Pick the quiet hours\' times.');
  return { speakers, volume: Math.round(vol * 100) / 100, leakQuiet: { on: 'on' in q ? q.on === true : oq.on === true, from, to } };
}
/** The picture a big alert shows: its own, or one that fits its icon (pets: a bowl, medicine: a pill). */
const bgaArtFor = (n) => (BGA_ART.includes(n?.art) ? n.art : n?.icon === 'paw' ? 'bowl' : n?.icon === 'pill' ? 'pill' : 'bell');
/** A big alert going up now: what every screen is sent. */
function bgaStart(n, nowMs, key, { test = false } = {}) {
  const sound = NUDGE_SOUNDS.includes(n.sound) && n.sound !== 'none' ? n.sound : n.sound === 'none' ? 'none' : 'pet';
  return { key, id: n.id, title: String(n.title || '').slice(0, 60), art: bgaArtFor(n), sound, time: n.time || null,
    startedAt: bgaIso(nowMs), until: bgaIso(nowMs + BGA_HOLD_SEC * 1000), chimeAt: sound === 'none' ? [] : sound === 'pet' ? BGA_PET_AT.slice() : BGA_ONCE_AT.slice(), test, dismissedAt: null };
}
/** The big alert still up at nowMs, or null (ran its 2 minutes, or dismissed). */
const bgaLive = (a, nowMs = Date.now()) => (a && !a.dismissedAt && Date.parse(a.until) > nowMs ? a : null);
/** Does Away mode keep this reminder quiet right now? */
const bgaSilenced = (n, away) => !!away?.on && !!n?.big && n.awayQuiet !== false;
/** The next HH:MM on the house's clock after nowMs (today if still ahead, else tomorrow), as ms - or null. */
function bgaNextAt(hhmm, nowMs, tz) {
  if (!BGA_HM.test(String(hhmm))) return null;
  let p;
  try { p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(nowMs)).map((x) => [x.type, x.value])); } catch { return null; }
  let day = Date.UTC(+p.year, +p.month - 1, +p.day);
  for (let i = 0; i < 3; i++, day += 86400_000) {
    const d = new Date(day), t = zonedToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), +hhmm.slice(0, 2), +hhmm.slice(3, 5), 0, tz);
    if (t > nowMs) return t;
  }
  return null;
}
/** Away mode from a request body: { on, until: 'home' | 'time' | 'never', at: 'HH:MM' }. Throws a sentence. */
function bgaAwaySet(b, nowMs, tz, by = null) {
  const x = b && typeof b === 'object' ? b : {};
  if (!x.on) return { on: false };
  const until = ['home', 'time', 'never'].includes(x.until) ? x.until : 'never';
  const offAt = until === 'time' ? bgaNextAt(x.at, nowMs, tz) : null;
  if (until === 'time' && offAt == null) throw new Error('Pick a time to turn it off.');
  return { on: true, since: bgaIso(nowMs), until, offAt: offAt ? bgaIso(offAt) : null, by: by ? String(by).slice(0, 40) : null };
}
/** person.* states before and now -> who just came home (was out, is home). A first look is not an arrival. */
const bgaArrivals = (prev, cur) => (prev ? Object.keys(cur).filter((id) => cur[id] === 'home' && prev[id] != null && prev[id] !== 'home') : []);
/** Should Away mode end now? -> 'time' | 'home' | null. */
function bgaAwayEnds(away, nowMs, arrived = []) {
  if (!away?.on) return null;
  if (away.until === 'time' && away.offAt && Date.parse(away.offAt) <= nowMs) return 'time';
  if (away.until === 'home' && arrived.length) return 'home';
  return null;
}
/** Quiet hours for the leak sound ("HH:MM" to "HH:MM", past midnight wraps), on the house's clock. Off unless set. */
function leakQuietNow(nowMs, tz, q) {
  if (!q?.on || !BGA_HM.test(String(q.from)) || !BGA_HM.test(String(q.to)) || q.from === q.to) return false;
  let p;
  try { p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs)).map((x) => [x.type, x.value])); } catch { return false; }
  const m = (+p.hour % 24) * 60 + +p.minute, a = +q.from.slice(0, 2) * 60 + +q.from.slice(3), z = +q.to.slice(0, 2) * 60 + +q.to.slice(3);
  return a < z ? m >= a && m < z : m >= a || m < z;
}
/**
 * One look at the leak sensors. st: { active, seen }; wet: [{ id, name }] - the leak alerts open right now.
 * A sensor that is newly wet (or wet again after it dried) raises the alarm, or joins the one already up (its sound
 * starts over); one already alerted stays quiet until it dries. A dismissed alarm stays dismissed until then.
 * -> { st, raised } (pure)
 */
function leakStep(st, wet, nowMs, { key, quiet = false } = {}) {
  const seen = { ...(st?.seen || {}) }, ids = new Set(wet.map((w) => w.id));
  for (const id of Object.keys(seen)) if (!ids.has(id)) delete seen[id];   // dry again: the next time is news
  const fresh = wet.filter((w) => !seen[w.id]);
  for (const w of fresh) seen[w.id] = bgaIso(nowMs);
  if (!fresh.length) return { st: { active: st?.active || null, seen }, raised: false };
  const up = st?.active && !st.active.dismissedAt ? st.active : null, have = new Set((up?.sensors || []).map((s) => s.id));
  const sensors = [...(up?.sensors || []), ...fresh.filter((w) => !have.has(w.id)).map((w) => ({ id: w.id, name: String(w.name || '').slice(0, 60), since: bgaIso(nowMs) }))].slice(0, 10);
  const active = { key: up?.key || key, sensors, startedAt: bgaIso(nowMs), chimeAt: quiet ? [] : LEAK_AT.slice(), playFor: LEAK_PLAY, quiet: !!quiet, test: false, dismissedAt: null };
  return { st: { active, seen }, raised: true };
}
const leakLive = (a) => (a && !a.dismissedAt ? a : null);
/** The leak alarm's sensor name, from its alert ("Water detected: Kitchen sink" -> "Kitchen sink"). */
const leakNameOf = (a) => String(a?.name || a?.title || '').replace(/^Water detected:\s*/, '').slice(0, 60) || 'Leak sensor';

/* ---- the sounds: made here as WAV files, the same file on the screens and the speakers ---- */
const BGA_RATE = 16000;
/** The pet chime: three soft rising bell notes (C6 E6 G6) - "ding, ding, DING" - four times, 5 seconds. Gentle
    enough for a kitchen, bright enough (1-1.6 kHz, where a dog hears keenly) to learn as "food's coming". */
function bgaPetSamples(rate = BGA_RATE) {
  const out = new Float64Array(Math.round(5 * rate)), notes = [1046.5, 1318.51, 1567.98];
  for (let r = 0; r < 4; r++) notes.forEach((f, i) => {
    const last = i === notes.length - 1, t0 = r * 1.25 + i * 0.18, dur = last ? 0.85 : 0.4, tau = last ? 0.26 : 0.11;
    const s0 = Math.round(t0 * rate), n = Math.round(dur * rate);
    for (let k = 0; k < n && s0 + k < out.length; k++) {
      const t = k / rate, env = (t < 0.005 ? t / 0.005 : Math.exp(-(t - 0.005) / tau)) * (k > n - 160 ? (n - k) / 160 : 1);
      out[s0 + k] += (Math.sin(2 * Math.PI * f * t) + 0.12 * Math.sin(4 * Math.PI * f * t) + 0.04 * Math.sin(6 * Math.PI * f * t)) * env * (last ? 1 : 0.85);
    }
  });
  return bgaNormal(out, 0.8);
}
/** The leak sound: its own, used for nothing else - a falling two-tone "drip-drop" (B-flat 5 to E-flat 5, each note
    sliding down a little), three times and a rest, for 30 seconds. Urgent, not shrill: everything under 1 kHz. */
function bgaLeakSamples(rate = BGA_RATE) {
  const out = new Float64Array(Math.round(LEAK_PLAY * rate)), notes = [932.33, 622.25];
  for (let k = 0; k * 0.6 < LEAK_PLAY; k++) {
    if (k % 4 === 3) continue;   // three drip-drops, then a rest
    notes.forEach((f0, i) => {
      const t0 = k * 0.6 + i * 0.19, dur = i ? 0.3 : 0.17, tau = i ? 0.09 : 0.05, s0 = Math.round(t0 * rate), n = Math.round(dur * rate);
      let ph = 0;
      for (let j = 0; j < n && s0 + j < out.length; j++) {
        const t = j / rate, f = f0 * (1 - 0.07 * Math.min(1, t / dur));
        ph += 2 * Math.PI * f / rate;
        const env = (t < 0.003 ? t / 0.003 : Math.exp(-(t - 0.003) / tau)) * (j > n - 100 ? (n - j) / 100 : 1);
        out[s0 + j] += (Math.sin(ph) + 0.22 * Math.sin(3 * ph) + 0.07 * Math.sin(5 * ph)) * env;
      }
    });
  }
  return bgaNormal(out, 0.7);
}
function bgaNormal(s, peak) { let m = 0; for (const v of s) m = Math.max(m, Math.abs(v)); const g = peak / (m || 1); for (let i = 0; i < s.length; i++) s[i] *= g; return s; }
/** Samples (-1..1) as a 16-bit mono PCM WAV file. */
function bgaWav(s, rate = BGA_RATE) {
  const buf = Buffer.alloc(44 + s.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + s.length * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(s.length * 2, 40);
  for (let i = 0; i < s.length; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s[i] * 32767))), 44 + i * 2);
  return buf;
}
const BGA_WAV = { pet: null, leak: null };
const bgaWavOf = (name) => (BGA_WAV[name] ||= bgaWav(name === 'leak' ? bgaLeakSamples() : bgaPetSamples()));   // made on first use
/* The speakers fetch the sound themselves, without signing in: the address carries a signature instead - an HMAC
   (SHA-256, with a key of its own derived from this box's key) over the exact path of the file, /api/alarm-sound/
   <name>.wav, 132 bits of it. It is checked in constant time; only the two sounds can be fetched that way (the sign-in
   gate, 08-signin.js, opens nothing else), and the files are the same on every box, so they say nothing about the
   house. */
let bgaSigKey = null;
const bgaSoundPath = (name) => `/api/alarm-sound/${name}.wav`;
const bgaSig = (name) => {
  bgaSigKey ||= crypto.createHmac('sha256', keyOf()).update('casatorch alarm-sound signing key v2').digest();
  return crypto.createHmac('sha256', bgaSigKey).update(bgaSoundPath(name)).digest('base64url').slice(0, 22);
};
/** Does this file name carry the right signature? Constant time; the name must be one of the two sounds. */
const bgaSigOk = (name, sig) => /^(pet|leak)$/.test(String(name)) && typeof sig === 'string' && sig.length === 22 && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(bgaSig(name)));
function bgaSoundUrl(name) {
  const base = String(config.alarms?.soundBase || '').replace(/\/+$/, '');
  const ip = typeof lanAddress === 'function' ? lanAddress() : null;
  return `${/^https?:\/\/[\w.:[\]-]{1,200}$/.test(base) ? base : `http://${ip || '127.0.0.1'}:${PORT}`}/api/alarm-sound/${name}-${bgaSig(name)}.wav`;
}

/* ---- Home Assistant: the speakers and the people ---- */
const BGA_HA_OK = new Set(['media_player/volume_set', 'media_player/play_media', 'media_player/media_stop']);
const bgaHaAllowed = (svc) => BGA_HA_OK.has(String(svc));
const bgaHaOn = () => !!(config.homeAssistant?.url && config.homeAssistant?.token) && !isDemo();
async function bgaHa(svc, body) {
  if (!bgaHaAllowed(svc)) throw new Error(`not a service alarms may call: ${svc}`);
  const h = config.homeAssistant;
  return getJSON(`${h.url}/api/services/${svc}`, { method: 'POST', headers: { Authorization: `Bearer ${h.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeout: 10000 });
}
const bgaSpk = { big: { timers: [], restore: null, playing: [] }, leak: { timers: [], restore: null, playing: [] } };
function bgaSpeakersStop(kind, { stop = false } = {}) {
  const s = bgaSpk[kind];
  for (const t of s.timers) clearTimeout(t);
  s.timers = [];
  const ids = s.playing, r = s.restore; s.playing = []; s.restore = null;
  (async () => {
    if (stop && ids.length) await Promise.allSettled(ids.map((id) => bgaHa('media_player/media_stop', { entity_id: id })));   // dismissed mid-play
    if (r) await r();
  })().catch(() => {});
}
async function bgaSpeakerPlay(id, url) {
  try { await bgaHa('media_player/play_media', { entity_id: id, media_content_id: url, media_content_type: 'music', announce: true }); return; } catch { /* not every speaker takes "announce" */ }
  try { await bgaHa('media_player/play_media', { entity_id: id, media_content_id: url, media_content_type: 'music' }); } catch (e) { console.warn(`alarms: ${id} could not play the sound: ${e.message}`); }
}
/** Plays an alarm's sound on the chosen speakers at its times, at the chosen volume, then puts each volume back. */
async function bgaSpeakers(kind, a, isLive) {
  bgaSpeakersStop(kind);
  const ids = bga.cfg.speakers;
  if (!ids.length || !bgaHaOn() || !a.chimeAt?.length) return;
  const h = config.homeAssistant, before = {};
  await Promise.allSettled(ids.map(async (id) => { const s = await getJSON(`${h.url}/api/states/${id}`, { headers: { Authorization: `Bearer ${h.token}` }, timeout: 8000 }); const v = Number(s?.attributes?.volume_level); if (Number.isFinite(v)) before[id] = v; }));
  if (!isLive()) return;   // dismissed meanwhile
  await Promise.allSettled(ids.map((id) => bgaHa('media_player/volume_set', { entity_id: id, volume_level: bga.cfg.volume })));
  const slot = bgaSpk[kind];
  slot.restore = () => Promise.allSettled(Object.entries(before).map(([id, v]) => bgaHa('media_player/volume_set', { entity_id: id, volume_level: v })));
  const t0 = Date.parse(a.startedAt), url = bgaSoundUrl(kind === 'leak' ? 'leak' : 'pet'), len = kind === 'leak' ? LEAK_PLAY : 5;
  for (const at of a.chimeAt) slot.timers.push(setTimeout(() => { if (!isLive()) return; slot.playing = ids.slice(); for (const id of ids) bgaSpeakerPlay(id, url); }, Math.max(0, t0 + at * 1000 - Date.now())));
  slot.timers.push(setTimeout(() => { slot.playing = []; bgaSpeakersStop(kind); }, Math.max(0, t0 + (Math.max(...a.chimeAt) + len + 4) * 1000 - Date.now())));
}
/* Home Assistant's speakers and people, read at most every 10 minutes (the settings list them). */
const bgaHaList = { at: 0, players: [], persons: 0, prev: null, presAt: 0 };
async function bgaLists(force = false) {
  if (!bgaHaOn() || (!force && Date.now() - bgaHaList.at < 10 * 60_000)) return;
  bgaHaList.at = Date.now();
  try {
    const all = await haStates();
    bgaHaList.players = all.filter((s) => /^media_player\.[a-z0-9_]{1,80}$/.test(s.entity_id)).map((s) => ({ id: s.entity_id, name: String(s.attributes?.friendly_name || s.entity_id).slice(0, 60) }))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 80);
    bgaHaList.persons = all.filter((s) => /^person\./.test(s.entity_id)).length;
  } catch { /* the next look */ }
}

/* ---- big alerts ---- */
/** A big reminder is due (or tried): up on every screen, the speakers, and the phones when the reminder says so. */
function bgaFire(n, { test = false } = {}) {
  if (!test && bgaSilenced(n, bga.away)) { console.log(`alarms: "${n.title}" kept quiet - Away mode is on`); return { silenced: true }; }
  if (bgaLive(bga.big)) bgaEnd('replaced');
  const a = bgaStart(n, Date.now(), bgaKey(), { test });
  bga.big = a; bgaChanged();
  if (n.speak !== false && !leakLive(bga.leak)) bgaSpeakers('big', a, () => bgaLive(bga.big)?.key === a.key && !leakLive(bga.leak)).catch(() => {});
  return { shown: true, key: a.key };
}
function bgaEnd(why, key = null) {
  const a = bga.big;
  if (!a || (key && a.key !== key)) return false;
  bgaSpeakersStop('big', { stop: why === 'dismissed' });
  bga.big = why === 'dismissed' ? { ...a, dismissedAt: nowIso() } : null;
  bgaChanged();
  return true;
}
/* ---- Away mode ---- */
function bgaAwayChange(next, why) {
  bga.away = next; bgaHaList.prev = null; bgaSave();
  console.log(`alarms: Away mode ${next.on ? 'on' : `off${why ? ` (${why})` : ''}`}`);
  const up = bgaLive(bga.big), n = up && ng.list.find((x) => x.id === up.id);
  if (next.on && up && !up.test && n && bgaSilenced(n, next)) bgaEnd('silenced');   // turned on while one of its alerts is up
  bgaChanged();
}
async function bgaAwayTick() {
  const a = bga.away; if (!a?.on) return;
  let arrived = [];
  if (a.until === 'home' && bgaHaOn() && Date.now() - bgaHaList.presAt > 20_000) {
    bgaHaList.presAt = Date.now();
    try {
      const cur = Object.fromEntries((await haStates()).filter((s) => /^person\./.test(s.entity_id)).map((s) => [s.entity_id, s.state]));
      arrived = bgaArrivals(bgaHaList.prev, cur); bgaHaList.prev = cur;
    } catch { /* the next look */ }
  }
  const why = bgaAwayEnds(a, Date.now(), arrived);
  if (why) bgaAwayChange({ on: false }, why === 'home' ? 'someone came home' : 'its time');
}
/* ---- the leak alarm ---- */
/** From 40-alerts.js each minute: the leak alerts open right now (water, from any sensor). */
function leakCheck(open) {
  if (isDemo()) return;
  const wet = (open || []).filter((a) => /^leak:/.test(a.id)).map((a) => ({ id: a.id, name: leakNameOf(a) }));
  const quiet = leakQuietNow(Date.now(), houseTz(), bga.cfg.leakQuiet);
  const r = leakStep({ active: bga.leak, seen: bga.leakSeen }, wet, Date.now(), { key: bgaKey(), quiet });
  const changed = r.raised || JSON.stringify(r.st.seen) !== JSON.stringify(bga.leakSeen);
  bga.leak = r.st.active; bga.leakSeen = r.st.seen;
  if (changed) bgaSave();
  if (r.raised) leakRaised(bga.leak);
}
function leakRaised(a) {
  console.log(`alarms: water detected - ${a.sensors.map((s) => s.name).join(', ')}${a.quiet ? ' (quiet hours: no sound)' : ''}${a.test ? ' (a try)' : ''}`);
  if (bgaLive(bga.big)) bgaSpeakersStop('big');   // the leak's sound, not a reminder's
  bgaChanged();
  bgaSpeakers('leak', a, () => leakLive(bga.leak)?.key === a.key && bga.leak.startedAt === a.startedAt).catch(() => {});
}
/** Dismiss: gone from every screen, the speakers stop, and it is "Got it" for those leak alerts (no more repeats). */
function leakDismiss(key, by) {
  const a = leakLive(bga.leak);
  if (!a || a.key !== key) return false;
  bga.leak = { ...a, dismissedAt: nowIso(), by: by || null }; bgaSave();
  bgaSpeakersStop('leak', { stop: true });
  if (typeof alerts === 'object' && alerts?.open) {
    let acked = false;
    for (const s of a.sensors) { const o = Object.hasOwn(alerts.open, s.id) ? alerts.open[s.id] : null; if (o && !o.acked) { o.acked = { by: by || 'someone', at: nowIso() }; acked = true; } }
    if (acked && typeof saveAlerts === 'function') saveAlerts();
  }
  bgaChanged();
  return true;
}

/* ---- what the screens get (with /api/nudges/active, which every screen already asks) ---- */
function bgaView() {
  const b = bgaLive(bga.big), l = leakLive(bga.leak);
  return {
    big: b ? { key: b.key, title: b.title, art: b.art, sound: b.sound, time: b.time, startedAt: b.startedAt, until: b.until, chimeAt: b.chimeAt, test: b.test } : null,
    leak: l ? { key: l.key, sensors: l.sensors, startedAt: l.startedAt, chimeAt: l.chimeAt, playFor: l.playFor, quiet: l.quiet, test: l.test } : null,
    away: bgaAwayView(),
    now: nowIso(),   // the box's clock: a screen whose own clock is off still shows and chimes on time (37b-alarms.js)
  };
}
function bgaAwayView() {
  const a = isDemo() ? bga.demoAway || { on: false } : bga.away;
  const bigs = (isDemo() ? nudgeDemo().list : ng.list).filter((n) => n.big && n.on !== false);
  return { on: !!a.on, since: a.since || null, until: a.until || null, offAt: a.offAt || null, quiets: bigs.filter((n) => n.awayQuiet !== false).map((n) => ({ id: n.id, title: n.title, time: n.time, art: bgaArtFor(n) })),
    bigCount: bigs.length, presence: isDemo() ? true : bgaHaList.persons > 0 };
}
setInterval(() => {
  if (bga.big && !bga.big.dismissedAt && !bgaLive(bga.big)) bgaEnd('time');
  if (bga.big?.dismissedAt && Date.now() - Date.parse(bga.big.dismissedAt) > 10 * 60_000) bga.big = null;
  bgaAwayTick().catch(() => {});
}, 10_000).unref?.();
setTimeout(() => { bgaLists(true).catch(() => {}); }, 8000).unref?.();

/* ---- routes ---- */
app.get('/api/alarm-sound/:file', (req, res) => {
  const m = /^(pet|leak)(?:-([A-Za-z0-9_-]{22}))?\.wav$/.exec(String(req.params.file));
  if (!m || req.path !== `/api/alarm-sound/${req.params.file}`) return res.status(404).end();   // exactly this path (Express also matches /API/... and a trailing /)
  if (m[2] && !bgaSigOk(m[1], m[2])) return res.status(404).end();   // the same answer as a name that doesn't exist
  res.setHeader('Cache-Control', m[2] ? 'public, max-age=86400' : 'private, max-age=86400');
  res.type('audio/wav').send(bgaWavOf(m[1]));
});
app.get('/api/alarms', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  await bgaLists().catch(() => {});
  const canEdit = !signInOn() || ['admin', 'owner'].includes(req.user?.role);
  res.json({ cfg: bga.cfg, ...bgaView(), ha: bgaHaOn() || isDemo(), players: isDemo() ? [{ id: 'media_player.kitchen', name: 'Kitchen speaker' }, { id: 'media_player.living_room', name: 'Living room speaker' }] : bgaHaList.players,
    canEdit, demo: isDemo() || undefined });
});
app.put('/api/alarms', requireRole('admin'), express.json({ limit: '4kb' }), (req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  try { bga.cfg = bgaCleanCfg(req.body || {}, bga.cfg); } catch (e) { return res.status(400).json({ error: e.message }); }
  bgaSave(); if (typeof audit === 'function' && req.user) audit(req, 'alarm-settings', { speakers: bga.cfg.speakers.length });
  res.json({ ok: true, cfg: bga.cfg });
});
app.post('/api/alarms/away', requireRole('member'), express.json({ limit: '1kb' }), (req, res) => {
  let next;
  try { next = bgaAwaySet(req.body || {}, Date.now(), houseTz(), req.user?.name || req.user?.username || null); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (isDemo()) { bga.demoAway = next; bgaChanged(); return res.json({ ok: true, away: bgaAwayView() }); }
  bgaAwayChange(next, next.on ? null : 'by hand');
  if (typeof audit === 'function' && req.user) audit(req, next.on ? 'away-mode-on' : 'away-mode-off', {});
  res.json({ ok: true, away: bgaAwayView() });
});
app.post('/api/alarms/dismiss', requireRole('member'), express.json({ limit: '1kb' }), (req, res) => {
  const key = String(req.body?.key || '');
  if (!/^[0-9a-f]{12}$/.test(key)) return res.status(400).json({ error: 'Which alert?' });
  const by = req.user?.name || req.user?.username || null;
  res.json({ ok: true, ended: bga.big?.key === key ? bgaEnd('dismissed', key) : leakDismiss(key, by) });
});
/* Try the leak alarm: the whole thing, on every screen and the speakers, for a sensor called "Test" (no phones). */
app.post('/api/alarms/leak/test', requireRole('admin'), (_req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  const up = leakLive(bga.leak);
  const a = { key: up?.key || bgaKey(), sensors: [...(up?.sensors || []).filter((s) => s.id !== 'test'), { id: 'test', name: 'Test sensor', since: nowIso() }].slice(0, 10), startedAt: nowIso(), chimeAt: LEAK_AT.slice(), playFor: LEAK_PLAY, quiet: false, test: !up, dismissedAt: null };
  bga.leak = a; bgaSave(); leakRaised(a);
  res.json({ ok: true, key: a.key });
});
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchAlarms = { bga, bgaCleanCfg, bgaCleanState, bgaSigOk, bgaSoundPath, bgaArtFor, bgaStart, bgaLive, bgaSilenced, bgaNextAt, bgaAwaySet, bgaArrivals, bgaAwayEnds, leakQuietNow, leakStep, leakNameOf,
  bgaPetSamples, bgaLeakSamples, bgaWav, bgaWavOf, bgaSig, bgaSoundUrl, bgaHaAllowed, bgaFire, bgaEnd, bgaView, leakCheck, leakDismiss, BGA_HOLD_SEC, BGA_PET_AT, LEAK_AT, LEAK_PLAY };
