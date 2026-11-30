/* ======================================================================
 * Camera pictures, fast.
 *
 * Every camera's latest picture is kept here, ready to send. While anyone
 * is looking at a camera (it was asked for in the last minute) it is
 * refreshed in the background - local cameras every second, Ring every 4 s,
 * Home Assistant cameras every 2 s - and right away on a doorbell press or
 * motion. So a screen never waits on the camera or on Ring's servers: it
 * gets the newest picture we have in milliseconds, and asks again with
 * If-None-Match so an unchanged picture costs nothing to send.
 *
 * One fetch per camera at a time, however many screens are watching.
 * A failed fetch keeps the last good picture (with its age) instead of
 * blanking the tile. Every camera gets a picture once a minute even when
 * nobody is watching, so the first look is never empty.
 * ====================================================================== */
const SNAP = new Map();   // key -> { buf, type, at, etag, err, inflight, fetcher, every, wanted }
const SNAP_EVERY = { local: 1000, ring: 4000, ha: 2000 };   // a camera on your network answers in tens of milliseconds
const SNAP_IDLE = 60_000, SNAP_WATCH = 60_000;
/* `kind` is a known cadence ('local', 'ring', 'ha') or { every, idle } in ms - an integration's own beat
   (a battery doorbell is woken far less often than a wired camera, so it lasts). */
function snapEntry(key, fetcher, kind) {
  const beat = typeof kind === 'object' && kind ? kind : { every: SNAP_EVERY[kind] || 3000 };
  let e = SNAP.get(key);
  if (!e) {
    if (SNAP.size >= 300) { let old = null; for (const [k, x] of SNAP) if (!x.inflight && (!old || x.wanted < old[1].wanted)) old = [k, x]; if (old) SNAP.delete(old[0]); }   // never more than 300 cameras' pictures in memory
    e = { buf: null, type: 'image/jpeg', at: 0, etag: null, err: null, inflight: null, fetcher, wanted: 0 }; SNAP.set(key, e);
  }
  e.fetcher = fetcher;   // the camera's settings may have changed
  e.every = beat.every || 3000; e.idle = beat.idle || SNAP_IDLE;
  return e;
}
function snapRefresh(e) {
  if (e.inflight) return e.inflight;
  e.started = Date.now();
  e.inflight = (async () => {
    try {
      const img = await e.fetcher();
      if (img?.buf?.length) {
        const etag = `"${crypto.createHash('sha1').update(img.buf).digest('base64url').slice(0, 20)}"`;
        Object.assign(e, { buf: img.buf, type: img.type || 'image/jpeg', at: Date.now(), etag, err: null });
      }
    } catch (err) { e.err = String(err.message || err); e.errAt = Date.now(); }
    finally { e.inflight = null; }
  })();
  return e.inflight;
}
/** Answer a picture request from the cache; fetch only if we have nothing yet (or it is very old). */
async function sendSnap(req, res, key, fetcher, kind) {
  const e = snapEntry(key, fetcher, kind);
  e.wanted = snapAskedAt = Date.now();
  if (!e.buf || Date.now() - e.at > 5 * 60_000) await snapRefresh(e);
  else if (Date.now() - e.at > e.every) {
    // older than its beat: a fast (local) camera gets a moment to send the new one, so you see now, not two seconds ago
    const p = snapRefresh(e); if (e.every <= 2000) await Promise.race([p, new Promise((ok) => setTimeout(ok, 450))]);
  }
  if (!e.buf) return res.status(502).json({ error: e.err || 'the camera did not send a picture' });
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('ETag', e.etag);
  res.setHeader('X-Snapshot-Age', String(Math.round((Date.now() - e.at) / 1000)));
  if (req.headers['if-none-match'] === e.etag) return res.status(304).end();
  res.setHeader('Content-Type', /^image\/(jpeg|png|webp|gif|avif)$/.test(e.type) ? e.type : 'image/jpeg');   // a camera can't serve anything but a picture from this site
  res.end(e.buf);
}
/** Something happened at this camera (doorbell, motion): get a new picture now. */
const snapNow = (key) => { for (const [k, e] of SNAP) if (k === key || k.startsWith(`${key}@`)) snapRefresh(e); };   // every size kept of that camera
/* With no screen open at all (no live stream to any page, no picture asked for in 10 minutes), the cameras nobody
   watches are asked every 4 minutes instead of every minute: a camera's picture is still never more than 5 minutes
   old (the age sendSnap fetches a new one at), but a quiet house doesn't wake every camera 60 times an hour. */
const SNAP_QUIET_IDLE = 4 * 60_000, SNAP_QUIET_AFTER = 10 * 60_000;
let snapAskedAt = Date.now();
const snapQuiet = (now = Date.now(), screens = typeof LIVE === 'object' ? LIVE.clients.size : 0) => screens === 0 && now - snapAskedAt > SNAP_QUIET_AFTER;
/* Pictures kept in memory: at most SNAP_BYTES in all. Over that, the pictures nobody asked for longest go first (they
   are fetched again the next time someone looks). Pure apart from the Map it trims; returns how many it dropped. */
const SNAP_BYTES = 64 * 1024 * 1024;
function snapTrim(map = SNAP, budget = SNAP_BYTES) {
  let total = 0; for (const e of map.values()) total += e.buf?.length || 0;
  if (total <= budget) return 0;
  const old = [...map.entries()].filter(([, e]) => e.buf && !e.inflight).sort((a, b) => (a[1].wanted || 0) - (b[1].wanted || 0));
  let n = 0; for (const [k, e] of old) { if (total <= budget) break; total -= e.buf.length; map.delete(k); n++; }
  return n;
}
/* The background refresher: watched cameras on their own beat, the rest once a minute (every 4 with no screen open). */
let snapTrimAt = 0;
setInterval(() => {
  const now = Date.now(), quiet = snapQuiet(now);
  if (now - snapTrimAt > 30_000) { snapTrimAt = now; snapTrim(); }
  for (const [key, e] of SNAP) {
    // A camera removed from the settings, or one nobody has looked at for a day that keeps failing: stop fetching it.
    if ((key.startsWith('camera:') && !(config.cameras || []).some((c) => `camera:${c.id}` === key.replace(/@\d+$/, '')))
      || (e.err && now - Math.max(e.wanted, e.at) > 86400_000 && now - (e.at || 0) > 3600_000)) { if (!e.inflight) SNAP.delete(key); continue; }
    const watched = now - e.wanted < SNAP_WATCH;
    // timed start-to-start, so a slow camera (or Ring's servers) still gets a new picture on its beat
    const idle = Math.max(e.idle || SNAP_IDLE, quiet ? SNAP_QUIET_IDLE : 0);
    const due = now - (e.started || 0) >= (watched ? e.every : idle) && !(e.err && now - (e.errAt || 0) < 10_000);
    if (due) snapRefresh(e);
  }
}, 500).unref?.();

if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchSnap = { snapTrim, snapQuiet, SNAP_QUIET_IDLE, SNAP_QUIET_AFTER };

/* ---- Live video relays: how many, and when one is let go ----
   Every live picture (an MJPEG pass-through, an MSE socket, an HLS file) goes through this box. A relay is cheap - the
   camera, Frigate or go2rtc shares one connection among them - so the limits are about runaway screens, not cost:
   48 live videos in all, 16 for any one screen (a 4x4 camera wall), 12 screens on the same camera. Before, MJPEG
   allowed 3 viewers per camera for the whole house (two screens on the Cameras tab and a phone took them all).
   Two ways a relay used to live for ever: a screen that went to sleep or off the Wi-Fi without closing stops reading,
   and nothing timed it out - the relay kept its slot and the camera connection until the server restarted; and a
   camera that stopped sending kept the screen waiting on a connection that would never say anything again. A screen
   that hasn't read for stuckSeconds (20) and a camera that has sent nothing for quietSeconds (30) are now let go;
   the page's own watchdog (10c-camplayer.js) reconnects, cleanly, from a keyframe.
   config.liveVideo = { maxStreams, perScreen, perCamera, stuckSeconds, quietSeconds } to change them;
   /api/camlive/relays shows the counts (no addresses). */
function camRelayConf() {
  const r = config.liveVideo && typeof config.liveVideo === 'object' ? config.liveVideo : {};
  const n = (v, d, lo, hi) => (Number.isFinite(Number(v)) && Number(v) >= lo ? Math.min(hi, Math.round(Number(v))) : d);
  return { max: n(r.maxStreams, 48, 1, 256), perScreen: n(r.perScreen, 16, 1, 256), perCamera: n(r.perCamera, 12, 1, 64),
    stuckMs: n(r.stuckSeconds, 20, 5, 600) * 1000, quietMs: n(r.quietSeconds, 30, 5, 600) * 1000 };
}
const RELAYS = new Map();   // id -> { screen, cam, kind, lastIn, blockedSince, end }
const RELAY_STATS = { opened: 0, refused: 0, stuck: 0, quiet: 0 };
let relaySeq = 0;
/** The screen a request comes from (its address; through Secure Remote Access the visitor's own - 08-signin.js). */
const relayScreen = (req) => String((typeof clientIp === 'function' ? clientIp(req) : req.socket?.remoteAddress) || '?');
/** Why a new relay can't open now (a sentence), or null. Pure apart from the Map it reads. */
function relayRefusal(screen, cam, conf = camRelayConf(), list = RELAYS) {
  let all = 0, mine = 0, same = 0;
  for (const r of list.values()) { all += 1; if (r.screen === screen) mine += 1; if (r.cam === cam) same += 1; }
  if (all >= conf.max) return 'too many live videos are open in the house right now';
  if (mine >= conf.perScreen) return 'this screen has too many live videos open';
  if (same >= conf.perCamera) return 'too many screens are watching this camera live';
  return null;
}
/** Open a relay slot: { id, in(), blocked(on), close() } - or null with the refusal already sent (429). `end` is called
    when the relay is let go (stuck screen, quiet camera) and must close both sides. */
function relayOpen(req, res, cam, kind, end) {
  const screen = relayScreen(req), no = relayRefusal(screen, cam);
  if (no) { RELAY_STATS.refused += 1; if (res && !res.headersSent) res.status(429).json({ error: no }); return null; }
  const id = ++relaySeq, rec = { screen, cam, kind, lastIn: Date.now(), blockedSince: 0, end };
  RELAYS.set(id, rec); RELAY_STATS.opened += 1;
  relayTimer ||= setInterval(relaySweep, 2000); relayTimer.unref?.();
  return {
    id,
    in: () => { rec.lastIn = Date.now(); },
    blocked: (on) => { rec.blockedSince = on ? rec.blockedSince || Date.now() : 0; },
    close: () => { RELAYS.delete(id); if (!RELAYS.size && relayTimer) { clearInterval(relayTimer); relayTimer = null; } },
  };
}
let relayTimer = null;
/** One look at every open relay: a screen stuck (not reading) or a camera quiet for too long is let go. */
function relaySweep(now = Date.now(), conf = camRelayConf()) {
  const out = [];
  for (const [id, r] of RELAYS) {
    const why = r.blockedSince && now - r.blockedSince > conf.stuckMs ? 'stuck' : now - r.lastIn > conf.quietMs ? 'quiet' : null;
    if (!why) continue;
    RELAY_STATS[why] += 1; RELAYS.delete(id); out.push([id, why]);
    try { r.end(why); } catch { /* already gone */ }
  }
  return out;
}
/** Wait for a slow screen to catch up ('drain'), for it to leave ('close'), or give up after ms - never a listener left behind. */
const waitDrain = (res, ms) => new Promise((ok) => {
  const t = setTimeout(() => go(false), ms);
  const go = (v = true) => { clearTimeout(t); res.off('drain', go); res.off('close', go); ok(v); };
  res.on('drain', go); res.on('close', go);
});

/* Live video as MJPEG, passed straight through to a plain <img> (Frigate, Home Assistant, any integration
   that offers it). The upstream connection closes the moment the viewer leaves, so a forgotten tab never keeps a
   camera streaming; a viewer that stops reading, or a camera that stops sending, is let go (the relays above). */
async function mjpegPass(req, res, key, url, headers = {}) {
  const ac = new AbortController();
  let left = false;
  const slot = relayOpen(req, res, String(key).replace(/:\d+$/, ''), 'mjpeg', () => { left = true; ac.abort(); try { res.destroy(); } catch { /* gone */ } });
  if (!slot) return;
  const done = () => { if (left) { slot.close(); return; } left = true; ac.abort(); slot.close(); };
  res.on('close', done);   // the viewer left (req 'close' fires as soon as a GET's empty body is read)
  try { res.socket?.setNoDelay(true); res.socket?.setKeepAlive(true, 15000); } catch { /* not a TCP socket */ }
  try {
    const up = typeof url === 'function' ? await url(ac.signal) : await fetch(url, { headers, signal: ac.signal });   // a function: the source opens its own stream (Frigate's pinned https)
    const type = up.headers.get('content-type') || '';
    if (!up.ok || !up.body || !/^multipart\/x-mixed-replace/i.test(type)) { res.status(502).end(); return; }
    res.setHeader('Content-Type', /^multipart\/x-mixed-replace(;\s*boundary=[\w'()+,./:=?-]{1,70})?$/i.test(type) ? type : 'multipart/x-mixed-replace');
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Accel-Buffering', 'no');
    // A slow screen: wait for it to catch up - or for it to leave, or for the sweep to let it go.
    for await (const chunk of up.body) {
      if (left) break;
      slot.in();
      if (!res.write(chunk)) { slot.blocked(true); if (!(await waitDrain(res, 60_000)) || left) break; slot.blocked(false); }
    }
    res.end();
  } catch { if (!res.headersSent) res.status(502).end(); else res.end(); }
  finally { done(); }
}
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchRelays = { camRelayConf, relayRefusal, relayOpen, relaySweep, RELAYS, RELAY_STATS, waitDrain };
