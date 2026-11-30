/* ======================================================================
 * Live camera video in the page (the server side is 29g-camlive.js; the health rules are 10b-camhealth.js).
 *
 * The server says which ways a camera can play, best first ("the plan"); this tries them in order and keeps
 * the first that really plays (the picture has to move, not just connect):
 *   mse   - fragmented MP4 over a WebSocket (go2rtc in Frigate), into MediaSource - or ManagedMediaSource on
 *           iPhone / iPad (iOS 17.1+) and Safari. About half a second behind.
 *   hls   - native <video> on iPhone and Safari; elsewhere the fragmented-MP4 playlist is fed to MediaSource here.
 *   mjpeg - a moving picture in an <img>, for cameras that have nothing better.
 * A way that doesn't start in time moves on to the next; the caller is told why, so the page can say it in plain
 * words. Everything stays inline and muted on a phone (no full-screen player taking over).
 *
 * Once a way has played, it looks after itself (screens are left on the Cameras tab for days):
 *   - a watchdog counts new FRAMES (requestVideoFrameCallback, the decoded-frame count, the play position - but
 *     never a jump this player made itself), so a picture that froze while its bytes kept coming is noticed;
 *   - a problem (a frozen picture, a decoder error, a device that slept, a closed connection) starts the same way
 *     again, cleanly, behind the last frame (held at the tile's real pixel size), at once, then 2, 4, 8 ... s apart;
 *     only four restarts without a healthy minute move on to the next way;
 *   - the picture is kept near "now": 5% faster when it is 2 s behind, a jump to the newest frame at 6 s (or after
 *     8 s of being behind), and three jumps in 30 s is a picture that isn't really playing: started again;
 *   - the buffer is trimmed from the play head AND capped at 30 s from the newest frame; a full buffer is trimmed
 *     and the same bytes appended again (never dropped);
 *   - every stream gets a fresh connection about every 45 minutes, and a tile that changed size gets the stream
 *     that fits it, both behind the last frame.
 * camLiveDebug() in the browser's console shows what each player is doing.
 * ====================================================================== */
Object.assign(ICONS, {
  vol: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
});
const CL_MS = window.ManagedMediaSource || window.MediaSource || null;
const CL_CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'avc1.4D401F', 'avc1.42E01E', 'hvc1.1.6.L153.B0', 'mp4a.40.2', 'mp4a.40.5', 'flac', 'opus'];
const clSupported = (c) => { try { return !!CL_MS?.isTypeSupported(`video/mp4; codecs="${c}"`); } catch { return false; } };
const clNativeHls = (() => { try { return !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl'); } catch { return false; } })();
/** Which of the plan's ways this browser can play, in the plan's order. Pure, so it can be tested. */
function camWays(plan, env = { ms: !!CL_MS, ws: typeof WebSocket === 'function', nativeHls: clNativeHls }) {
  return (plan?.ways || []).filter((w) => (w.kind === 'mse' ? env.ms && env.ws : w.kind === 'hls' ? env.nativeHls || env.ms : w.kind === 'mjpeg'));
}
const CL_PLANS = new Map();
/** The plan for a camera. q: 'sub' | 'main' - which of its streams (the server falls back to the main one). */
async function camPlanOf(d, role, q = null) {
  const k = `${d.id}|${role}|${q || ''}`, hit = CL_PLANS.get(k);
  if (hit && Date.now() - hit.at < 30_000) return hit.plan;
  let plan;
  try { const r = await fetch(`/api/camlive/${encodeURIComponent(d.id)}/plan?for=${role}${q ? `&s=${q}` : ''}`, { cache: 'no-store' }); plan = r.ok ? await r.json() : null; } catch { plan = null; }
  if (!plan) plan = { ways: d.stream && role !== 'tile' && d.liveVia !== 'frigate' ? [{ kind: 'mjpeg', url: d.stream }] : [], why: 'error' };   // an older CasaTorch, or no answer: the old way (never Home Assistant's slower video for a camera Frigate's go2rtc has)
  if (CL_PLANS.size > 200) CL_PLANS.clear();
  CL_PLANS.set(k, { at: Date.now(), plan });
  return plan;
}
const clWsUrl = (u) => { const x = new URL(u, location.href); x.protocol = x.protocol === 'https:' ? 'wss:' : 'ws:'; return x.href; };
/* What the players have done, for camLiveDebug() and the soak test (nothing in it that isn't on the page). */
const CL_STATS = { starts: {}, restarts: {}, refreshes: 0, nexts: 0, jumps: 0, trims: 0, quota: 0, urlsMade: 0, urlsRevoked: 0 };
const clStat = (k, sub) => { if (sub) CL_STATS[k][sub] = (CL_STATS[k][sub] || 0) + 1; else CL_STATS[k] += 1; };
const CL_PLAYERS = new Set();
/** The newest buffered second, the oldest, and how far behind the play head is. */
const clBuffered = (video) => { try { const b = video.buffered; return b.length ? { start: b.start(0), end: b.end(b.length - 1) } : null; } catch { return null; } };
/** Trim a SourceBuffer by camTrimRange (10b-camhealth.js). */
function clTrim(video, sb, ms) {
  if (!sb || sb.updating || ms.readyState !== 'open') return false;
  const b = clBuffered(video) || (() => { try { return sb.buffered.length ? { start: sb.buffered.start(0), end: sb.buffered.end(sb.buffered.length - 1) } : null; } catch { return null; } })();
  const cut = b && camTrimRange({ start: b.start, end: b.end, current: video.currentTime });
  if (!cut) return false;
  try { sb.remove(cut[0], cut[1]); clStat('trims'); return true; } catch { return false; }
}
/** Attach a MediaSource to the video: ManagedMediaSource needs AirPlay off and srcObject; MediaSource an object URL,
    let go as soon as it has opened (or when the player stops first) - never left pinned for the life of the page. */
function clAttach(video, ms) {
  const managed = !!window.ManagedMediaSource && ms instanceof window.ManagedMediaSource;
  if (managed) { video.disableRemotePlayback = true; video.srcObject = ms; return () => {}; }
  let url = URL.createObjectURL(ms); clStat('urlsMade');
  const revoke = () => { if (!url) return; URL.revokeObjectURL(url); url = null; clStat('urlsRevoked'); };
  ms.addEventListener('sourceopen', revoke, { once: true });
  video.src = url;
  return revoke;
}

/* MSE over a WebSocket, go2rtc's way: ask for the codecs this browser plays, get the MIME type back, then MP4 fragments. */
function clMse(video, url, info) {
  const ms = new CL_MS();
  let ws = null, sb = null, queue = [], queued = 0, closed = false, quota = 0;
  info.trim = () => clTrim(video, sb, ms);
  const pump = () => {
    if (closed || !sb || sb.updating || ms.readyState !== 'open') return;
    if (!queue.length) { info.trim(); return; }
    let buf;
    if (queue.length === 1) buf = new Uint8Array(queue[0]);
    else { buf = new Uint8Array(queued); let o = 0; for (const b of queue) { buf.set(new Uint8Array(b.buffer || b, b.byteOffset || 0, b.byteLength), o); o += b.byteLength; } }
    queue = []; queued = 0;
    try { sb.appendBuffer(buf); quota = 0; } catch (e) {
      /* Full: make room (everything but the last few seconds) and append the SAME bytes again once that is done -
         dropping them used to leave a hole the decoder never got past. */
      const b = clBuffered(video);
      if (e?.name === 'QuotaExceededError' && quota < 2 && b && b.end - 3 > b.start) {
        quota += 1; clStat('quota'); queue = [buf]; queued = buf.byteLength;
        try { if (video.currentTime < b.end - 3) { video.currentTime = b.end - 0.5; info.seeked?.(); } sb.remove(b.start, b.end - 3); return; } catch { /* below */ }
      }
      info.fail(e?.name === 'QuotaExceededError' ? 'full' : 'append');
    }
  };
  ms.addEventListener('sourceopen', () => {
    if (closed) return;
    try { ws = new WebSocket(clWsUrl(url)); } catch { info.fail('ws'); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ type: 'mse', value: CL_CODECS.filter(clSupported).join(',') }));
    ws.onmessage = (ev) => {
      if (closed) return;
      if (typeof ev.data !== 'string') {
        queue.push(ev.data); queued += ev.data.byteLength;
        if (queued > 16 * 1024 * 1024) { info.fail('behind'); return; }   // the browser isn't taking it as fast as it comes: start again from a keyframe
        pump(); return;
      }
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'mse' && !sb) {
        try { sb = ms.addSourceBuffer(m.value); sb.mode = 'segments'; sb.addEventListener('updateend', pump); sb.addEventListener('error', () => { if (!closed) info.fail('decoder'); }); info.audio = /mp4a|opus|flac|alaw|mulaw|pcm/i.test(m.value); pump(); }
        catch { info.fail('codec'); }
      } else if (m.type === 'error') info.fail('source');
    };
    ws.onclose = () => { if (!closed) info.fail('closed'); };
  }, { once: true });
  /* The browser closed the MediaSource under it (Safari, short of memory): start again. */
  ms.addEventListener('sourceclose', () => { if (!closed) info.fail('closed'); });
  const detach = clAttach(video, ms);
  return () => { closed = true; queue = []; try { ws?.close(); } catch { /* closed */ } detach(); };
}

/* HLS for browsers that don't play it natively: the fragmented-MP4 playlist, fed to MediaSource here (go2rtc's and Home Assistant's are both fMP4). */
function clHlsMse(video, url, info) {
  const ms = new CL_MS();
  let closed = false, sb = null, last = -1, timer = null;
  info.trim = () => clTrim(video, sb, ms);
  const get = async (u, bin) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status)); return bin ? r.arrayBuffer() : r.text(); };
  const append1 = (buf) => new Promise((ok, no) => { if (closed) return ok(); const done = () => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', no); ok(); }; sb.addEventListener('updateend', done); sb.addEventListener('error', no); try { sb.appendBuffer(buf); } catch (e) { sb.removeEventListener('updateend', done); sb.removeEventListener('error', no); no(e); } });
  const remove1 = (a, b) => new Promise((ok) => { const done = () => { sb.removeEventListener('updateend', done); ok(); }; sb.addEventListener('updateend', done); try { sb.remove(a, b); } catch { sb.removeEventListener('updateend', done); ok(); } });
  const append = async (buf) => {
    try { await append1(buf); } catch (e) {
      const b = clBuffered(video);   // full: make room, then the same bytes again
      if (e?.name !== 'QuotaExceededError' || !b || b.end - 3 <= b.start) throw e;
      clStat('quota'); await remove1(b.start, b.end - 3); await append1(buf);
    }
  };
  const run = async () => {
    try {
      let pl = new URL(url, location.href), text = await get(pl), codecs = null;
      if (/#EXT-X-STREAM-INF/.test(text)) {
        codecs = /CODECS="([^"]+)"/.exec(text)?.[1] || null;
        const line = text.split('\n').map((x) => x.trim()).find((x) => x && !x.startsWith('#'));
        pl = new URL(line, pl); text = await get(pl);
      }
      for (;;) {
        if (closed) return;
        const map = /#EXT-X-MAP:URI="([^"]+)"/.exec(text)?.[1];
        if (!map) { info.fail('format'); return; }
        const seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)?.[1] || 0), target = Number(/#EXT-X-TARGETDURATION:(\d+)/.exec(text)?.[1] || 2);
        const segs = []; const lines = text.split('\n').map((x) => x.trim());
        for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('#EXTINF')) { const u = lines.slice(i + 1).find((x) => x && !x.startsWith('#')); if (u) segs.push(u); }
        if (!sb) {
          const mime = `video/mp4; codecs="${codecs || 'avc1.640029'}"`;
          if (!CL_MS.isTypeSupported(mime)) { info.fail('codec'); return; }
          sb = ms.addSourceBuffer(mime); info.audio = /mp4a|opus|flac/i.test(codecs || '');
          await append(await get(new URL(map, pl), true));
          last = seq + Math.max(0, segs.length - 2) - 1;   // start near the live edge
        }
        for (let i = 0; i < segs.length; i++) { const n = seq + i; if (n <= last) continue; await append(await get(new URL(segs[i], pl), true)); last = n; }
        info.trim();
        if (/#EXT-X-ENDLIST/.test(text)) return;
        await new Promise((ok) => { timer = setTimeout(ok, Math.max(500, target * 500)); });
        text = await get(pl);
      }
    } catch { if (!closed) info.fail('hls'); }
  };
  ms.addEventListener('sourceopen', run, { once: true });
  ms.addEventListener('sourceclose', () => { if (!closed) info.fail('closed'); });
  const detach = clAttach(video, ms);
  return () => { closed = true; clearTimeout(timer); detach(); };
}

/* One small canvas for every MJPEG picture's "is it still moving?" look (8 x 6 pixels is plenty to tell). */
let clProbe = null;
function clImgPrint(img) {
  try {
    if (!img.naturalWidth) return null;
    clProbe ||= Object.assign(document.createElement('canvas'), { width: 8, height: 6 });
    const g = clProbe.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 8, 6);
    return Array.from(g.getImageData(0, 0, 8, 6).data).join(',');
  } catch { return null; }
}

/**
 * Play a camera: camPlay(d, { role: 'tile'|'full', video, img, onState, q, keepTrying }) -> { stop() }.
 * onState({ state: 'trying'|'playing'|'none', kind, why, audio, latency, restart }) is called as it goes. `img` shows
 * MJPEG. q: 'sub' | 'main', or a function giving the stream the box should have now (a tile, by its real pixels).
 * keepTrying: when no way plays, try again from the start every minute (the full view; a tile goes back to pictures).
 */
function camPlay(d, { role = 'full', video, img, onState = () => {}, q = null, keepTrying = false }) {
  let stopped = false, undo = null, ways = [], idx = -1, why = null, run = null, wait = null, unhold = null;
  const st = { audio: false }, hc = { restarts: 0 };   // restarts in a row of the way playing now, without a healthy minute
  const wantQ = () => { try { const v = typeof q === 'function' ? q() : q; return v === 'sub' || v === 'main' ? v : null; } catch { return null; } };
  let curQ = wantQ() || (role === 'tile' ? 'sub' : 'main');
  for (const [k, v] of [['muted', ''], ['playsinline', ''], ['webkit-playsinline', ''], ['autoplay', ''], ['disablepictureinpicture', ''], ['disableremoteplayback', '']]) video.setAttribute(k, v);
  video.muted = true; video.playsInline = true; video.controls = false; try { video.disableRemotePlayback = true; } catch { /* older browser */ }
  const kick = () => { const p = video.play?.(); if (p?.catch) p.catch(() => {}); };
  /* The last frame, at the box's real pixel size, shown (as the video's poster) while the next connection comes up:
     no black flash, no soft picture on a Retina screen. */
  const holdFrame = () => {
    try {
      if (!video.videoWidth || video.readyState < 2) return false;
      const w = video.getBoundingClientRect().width || 640, want = Math.max(320, Math.round(w * Math.min(3, window.devicePixelRatio || 1)));
      const scale = Math.min(1, want / video.videoWidth), c = document.createElement('canvas');
      c.width = Math.round(video.videoWidth * scale); c.height = Math.round(video.videoHeight * scale);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      video.poster = c.toDataURL('image/jpeg', 0.85);
      c.width = 0; c.height = 0;   // let the bitmap go now (iPad memory)
      return true;
    } catch { return false; }
  };
  const letGo = () => { clearTimeout(unhold); unhold = setTimeout(() => { if (run?.started) video.removeAttribute('poster'); }, 400); };
  const clear = (hold = false) => {
    run?.stop(); run = null;
    clearTimeout(wait); wait = null;
    if (hold) holdFrame(); else video.removeAttribute('poster');
    try { undo?.(); } catch { /* gone */ } undo = null;
    try { video.pause(); } catch { /* gone */ }
    video.removeAttribute('src'); video.srcObject = null; try { video.load(); } catch { /* gone */ }
    try { video.playbackRate = 1; } catch { /* fine */ }
    if (img) { img.onload = img.onerror = null; if (!hold) img.removeAttribute('src'); }
  };
  /* Something went wrong with the way playing now. Before its first picture: the next way (as always). After it (or
     when it was a restart of a way that had worked): start the same way again, behind the last frame, a little later
     each time - and only after several restarts with no healthy minute between them, the next way. */
  const problem = (r, reason) => {
    if (stopped || r !== run) return;
    if (!r.started && !r.restart && reason !== 'slept') { why = why || reason; clear(); startWay(idx + 1); return; }
    hc.restarts += 1; clStat('restarts', reason);
    if (hc.restarts > CAM_HEALTH.restartsBeforeNext) { hc.restarts = 0; clStat('nexts'); why = why || reason; clear(true); startWay(idx + 1, { restart: true }); return; }
    const kind = r.w.kind, i = idx;
    clear(true);
    onState({ state: 'trying', kind, restart: true });
    wait = setTimeout(() => { wait = null; startWay(i, { restart: true }); }, camRestartDelay(hc.restarts));
  };
  /* A planned fresh connection (the 45-minute one), or the stream that fits the box now: no counting, no waiting. */
  const refresh = (r, reason) => {
    if (stopped || r !== run) return;
    clStat('refreshes');
    const kind = r.w.kind;
    clear(true);
    onState({ state: 'trying', kind, restart: true });
    if (reason !== 'quality') { startWay(idx, { restart: true }); return; }
    curQ = wantQ() || curQ;
    begin(kind);
  };
  const startWay = (i, { restart = false } = {}) => {
    if (stopped) return;
    idx = i;
    const w = ways[i];
    if (!w) {
      onState({ state: 'none', why: why || 'none' });
      if (keepTrying) wait = setTimeout(() => { wait = null; why = null; hc.restarts = 0; begin(); }, 60_000);
      return;
    }
    if (!restart) onState({ state: 'trying', kind: w.kind });
    clStat('starts', w.kind);
    const r = { w, restart, started: false, timers: [], stop() { this.dead = true; for (const t of this.timers) clearInterval(t); this.cleanup?.(); } };
    run = r;
    const info = { fail: (reason) => { if (info.done || r.dead) return; info.done = true; problem(r, reason); } };
    const t0 = Date.now(), limit = w.kind === 'hls' ? 15000 : 8000;   // Home Assistant can take a while to start a stream
    if (w.kind === 'mjpeg') {
      let refreshAt = camRefreshAfter(), since = t0, print = null, sameFor = 0, lastLook = 0;
      const go = () => { img.src = `${w.url}${w.url.includes('?') ? '&' : '?'}t=${Date.now()}`; };
      img.onerror = () => info.fail('mjpeg');
      go();
      r.timers.push(setInterval(() => {
        if (info.done || r.dead) return;
        const now = Date.now();
        if (img.naturalWidth > 0 && !r.started) { r.started = true; video.removeAttribute('poster'); onState({ state: 'playing', kind: 'mjpeg', audio: false }); }
        if (!r.started) { if (now - t0 > limit) info.fail('timeout'); return; }
        /* A moving picture in an <img> has no frame events: every 10 s a tiny copy is compared, and a picture that
           hasn't changed for a minute (its stream ended or froze) - or one that has run 45 minutes - gets a new
           connection. The old picture stays up until the new one is in. */
        if (now - since >= refreshAt) { clStat('refreshes'); since = now; refreshAt = camRefreshAfter(); sameFor = 0; go(); return; }
        if (now - lastLook >= 10000) {
          lastLook = now; const p = clImgPrint(img);
          sameFor = p && p === print ? sameFor + 10000 : 0; print = p;
          if (sameFor >= 60000) { clStat('restarts', 'stalled'); sameFor = 0; since = now; go(); }
        }
      }, 500));
      return;
    }
    try {
      if (w.kind === 'mse') undo = clMse(video, w.url, Object.assign(info, st));
      else if (clNativeHls) { video.src = w.url; undo = null; }
      else undo = clHlsMse(video, w.url, Object.assign(info, st));
    } catch { info.fail('start'); return; }
    video.onerror = () => info.fail('decoder');
    video.addEventListener('loadeddata', kick, { once: true }); kick();
    /* The watchdog. s is what camHealthVerdict (10b-camhealth.js) looks at. */
    const now0 = Date.now(), ownBuffer = w.kind !== 'hls' || !clNativeHls;   // a native HLS player keeps itself near live
    const s = { startedAt: now0, lastTick: now0, lastFrameAt: now0, playing: false, nudged: false, behindSince: 0, lag: 0, error: false, refreshAt: camRefreshAfter(), q: curQ, wantQ: curQ, wantSince: 0 };
    let frames = 0, rvfc = null, moves = 0, jumps = [], okSince = 0;
    const decoded = () => { try { return video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality().totalVideoFrames : -1; } catch { return -1; } };
    const onFrame = () => { frames += 1; if (!r.dead && video.requestVideoFrameCallback) rvfc = video.requestVideoFrameCallback(onFrame); };
    if (typeof video.requestVideoFrameCallback === 'function') rvfc = video.requestVideoFrameCallback(onFrame);
    let seen = { t: video.currentTime, f: 0, q: decoded() };
    info.seeked = () => { seen.t = video.currentTime; };   // a jump this player made is not a new frame
    r.cleanup = () => { if (rvfc != null && video.cancelVideoFrameCallback) { try { video.cancelVideoFrameCallback(rvfc); } catch { /* gone */ } } video.onerror = null; video.removeEventListener('loadeddata', kick); };
    r.timers.push(setInterval(() => {
      if (info.done || r.dead) return;
      const now = Date.now(), b = clBuffered(video);
      if (b && video.currentTime < b.start - 0.05 && !video.seeking) { video.currentTime = b.start + 0.05; seen.t = video.currentTime; }   // the first fragment doesn't start at zero
      const cur = { t: video.currentTime, f: frames, q: decoded() };
      if (cur.t > seen.t + 0.01 || cur.f !== seen.f || (cur.q !== seen.q && cur.q > 0)) { s.lastFrameAt = now; s.nudged = false; moves += 1; }
      if (!s.playing && moves >= 3) {
        s.playing = true; r.started = true; okSince = now; s.lastFrameAt = now; letGo();
        st.audio = info.audio || !!(video.audioTracks?.length) || !!video.mozHasAudio || (video.webkitAudioDecodedByteCount || 0) > 0;
      }
      if (ownBuffer && b) {
        const lag = b.end - video.currentTime;
        if (lag > CAM_HEALTH.lagSoft) s.behindSince ||= now; else s.behindSince = 0;
        const act = camLagAction({ lag, end: b.end, behindFor: s.behindSince ? now - s.behindSince : 0 });
        if (act.jump != null && !video.seeking) {
          clStat('jumps');
          jumps = jumps.filter((x) => now - x < CAM_HEALTH.jumpWindowMs); jumps.push(now);
          if (s.playing && jumps.length >= CAM_HEALTH.jumpsBeforeRestart) { info.fail('behind'); return; }
          try { video.currentTime = act.jump; } catch { /* next time */ }
          s.behindSince = 0;
        }
        if (act.rate != null && video.playbackRate !== act.rate) { try { video.playbackRate = act.rate; } catch { /* fine */ } }
        info.trim?.();
      }
      seen = { t: video.currentTime, f: frames, q: cur.q };   // measured again: a jump moved the play head without a frame
      if (video.paused && b && b.end > video.currentTime) kick();
      const after = clBuffered(video);
      s.lag = after ? after.end - video.currentTime : 0;
      s.error = !!video.error;
      if (s.playing) {
        const want = wantQ();
        if (want && want !== s.wantQ) { s.wantQ = want; s.wantSince = now; }
        if (okSince && now - okSince >= CAM_HEALTH.healthyMs && now - s.lastFrameAt < CAM_HEALTH.nudgeMs) { hc.restarts = 0; okSince = now; }
      }
      /* A hidden page: an interval running late there is not a device that slept. */
      const verdict = document.hidden ? null : (!s.playing && now - t0 > limit && !r.restart ? 'timeout' : camHealthVerdict(s, now));
      s.lastTick = now;
      if (!verdict) {
        if (s.playing) {
          const lat = w.kind === 'hls' && clNativeHls && video.seekable?.length ? video.seekable.end(video.seekable.length - 1) - video.currentTime : s.lag;
          onState({ state: 'playing', kind: w.kind, audio: st.audio, latency: Number.isFinite(lat) && lat >= 0 ? lat : null });
        }
        return;
      }
      if (verdict === 'nudge') { s.nudged = true; kick(); return; }
      if (verdict === 'refresh' || verdict === 'quality') { refresh(r, verdict); return; }
      if (verdict === 'timeout' && !r.restart) { info.fail('timeout'); return; }
      info.fail(verdict);
    }, 500));
  };
  /* The plan (for the stream that fits now), then the first way - or, after a change of stream, the same kind of way. */
  const begin = (kind = null) => {
    camPlanOf(d, role, curQ).then((plan) => {
      if (stopped) return;
      ways = camWays(plan); why = why || plan.why || null;
      const i = kind ? Math.max(0, ways.findIndex((x) => x.kind === kind)) : 0;
      startWay(i, { restart: !!kind });
    });
  };
  const me = {
    stop() { stopped = true; clearTimeout(unhold); clear(); video.removeAttribute('poster'); CL_PLAYERS.delete(me); },
    video, get audio() { return st.audio; },
    /** Start afresh now (back from Safari's page cache). */
    again() { if (stopped || !run) return; const r = run; r.started = true; problem(r, 'woke'); },
    debug: () => { const b = clBuffered(video); return { id: d.id, role, kind: ways[idx]?.kind || null, q: curQ, playing: !!run?.started, restarts: hc.restarts, buffered: b ? +(b.end - b.start).toFixed(1) : 0, lag: b ? +(b.end - video.currentTime).toFixed(1) : null }; },
  };
  CL_PLAYERS.add(me);
  begin();
  return me;
}
/* Back from Safari's page cache (the iPad's back button, a tab restored from memory): every player in it was frozen
   mid-stream - start each one afresh. */
window.addEventListener('pageshow', (ev) => { if (ev.persisted) for (const p of [...CL_PLAYERS]) p.again(); });
/** What every live picture is doing, for a look from the browser's console. */
window.camLiveDebug = () => ({ ...CL_STATS, starts: { ...CL_STATS.starts }, restarts: { ...CL_STATS.restarts }, players: [...CL_PLAYERS].map((p) => p.debug()), wake: typeof camWake === 'object' ? camWake.state : null });
/** What to tell someone when there's no live video, in plain words. */
const camWhyText = (why) => ({
  nogo2rtc: T('Frigate isn\'t sharing a live stream for this camera.'),
  nostream: T('Home Assistant doesn\'t offer a live stream for this camera.'),
  pictures: T('This camera sends pictures, not video.'),
  demo: T('The demo has pictures only.'),
}[why] || T('The live stream didn\'t start.'));
if (window.__casatorchTest) window.__casatorchTest.camWays = camWays;
