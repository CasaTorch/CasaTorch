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

/* Live video as MJPEG, passed straight through to a plain <img> (Frigate, Home Assistant, any integration
   that offers it). At most 3 viewers per camera, and the upstream connection closes the moment the viewer
   leaves, so a forgotten tab never keeps a camera streaming. */
const LIVE_VIEWERS = new Map();
async function mjpegPass(req, res, key, url, headers = {}) {
  const n = LIVE_VIEWERS.get(key) || 0;
  if (n >= 3) return res.status(429).json({ error: 'three screens are already watching this camera live' });
  const ac = new AbortController(); LIVE_VIEWERS.set(key, n + 1);
  let left = false; const done = () => { if (left) return; left = true; ac.abort(); LIVE_VIEWERS.set(key, Math.max(0, (LIVE_VIEWERS.get(key) || 1) - 1)); };
  res.on('close', done);   // the viewer left (req 'close' fires as soon as a GET's empty body is read)
  try {
    const up = typeof url === 'function' ? await url(ac.signal) : await fetch(url, { headers, signal: ac.signal });   // a function: the source opens its own stream (Frigate's pinned https)
    const type = up.headers.get('content-type') || '';
    if (!up.ok || !up.body || !/^multipart\/x-mixed-replace/i.test(type)) { res.status(502).end(); return; }
    res.setHeader('Content-Type', /^multipart\/x-mixed-replace(;\s*boundary=[\w'()+,./:=?-]{1,70})?$/i.test(type) ? type : 'multipart/x-mixed-replace');
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Accel-Buffering', 'no');
    // A slow screen: wait for it to catch up - or for it to leave (then 'drain' never comes).
    for await (const chunk of up.body) { if (left) break; if (!res.write(chunk)) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); }); }
    res.end();
  } catch { if (!res.headersSent) res.status(502).end(); else res.end(); }
  finally { done(); }
}
