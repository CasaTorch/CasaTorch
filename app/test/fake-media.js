/* A pretend camera, MediaSource and <video> for the live-camera soak (camera-soak.cjs). Loaded with
 * addInitScript AFTER page.clock.install(), so every timer here runs on the fake clock and hours pass in a minute or
 * two, the same way every run. Nothing here talks to a real camera.
 *
 *   - /api/camlive/<camera>/plan answers one way, MSE over the WebSocket, for the stream asked for (?s=sub|main);
 *   - the WebSocket to /api/camlive/<camera>/mse answers go2rtc's way: the MIME type, then one "fragment" (4 s of
 *     video, described in its first 16 bytes) every 4 s of fake time. Any other WebSocket is the real one;
 *   - MediaSource / SourceBuffer keep buffered ranges and refuse appends past QUOTA seconds, as a browser does;
 *     with window.__fakeManaged set, the same class is also ManagedMediaSource (srcObject, like an iPad);
 *   - a <video> given one of these plays by the clock: currentTime moves at playbackRate up to the end of what is
 *     buffered, and requestVideoFrameCallback fires for each new frame;
 *   - window.__soak counts object URLs, timers, sockets and faults, and injects faults into what a tile plays now:
 *     stall (frames stop, bytes keep coming), silent (bytes stop), decoder (a decode error), slow (half speed).
 */
(() => {
  const QUOTA = 60, CHUNK = 4;
  const S = window.__soak = { urlsMade: 0, urlsRevoked: 0, liveUrls: new Set(), msUrlsMade: 0, msUrlsLive: new Set(), timers: new Map(), intervals: new Set(), plans: [], streams: [], quotaThrows: 0, maxBuffered: 0, injected: [], playedBy: {}, wake: { requests: 0, releases: 0, held: 0 } };

  /* ---- timers, counted (wrapping whatever setTimeout is now: the fake clock's) ---- */
  const sT = window.setTimeout.bind(window), cT = window.clearTimeout.bind(window), sI = window.setInterval.bind(window), cI = window.clearInterval.bind(window);
  window.setTimeout = (fn, ms, ...a) => { const id = sT((...x) => { S.timers.delete(id); if (typeof fn === 'function') fn(...x); }, ms, ...a); S.timers.set(id, true); return id; };
  window.clearTimeout = (id) => { S.timers.delete(id); cT(id); };
  window.setInterval = (fn, ms, ...a) => { const id = sI(fn, ms, ...a); S.intervals.add(id); return id; };
  window.clearInterval = (id) => { S.intervals.delete(id); cI(id); };
  S.liveTimers = () => S.timers.size + S.intervals.size;

  /* A computer (or a tablet) with a few cores, whatever this test machine has: up to four live tiles (10-widgets.js). */
  try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { configurable: true, get: () => 8 }); } catch { /* fine */ }
  /* ---- the screen wake lock: held or not ---- */
  const wl = { request: async (kind) => {
    S.wake.requests += 1; S.wake.held += 1;
    const t = new EventTarget(); let done = false;
    t.release = async () => { if (done) return; done = true; S.wake.releases += 1; S.wake.held -= 1; t.dispatchEvent(new Event('release')); };
    t.type = kind; return t;
  } };
  try { Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => wl }); } catch { /* fine */ }

  /* ---- object URLs ---- */
  const mk = URL.createObjectURL.bind(URL), rv = URL.revokeObjectURL.bind(URL), fakeUrls = new Map();
  URL.createObjectURL = (o) => {
    S.urlsMade += 1;
    const u = o instanceof FakeMediaSource ? `blob:fake-ms-${S.urlsMade}` : mk(o);
    if (o instanceof FakeMediaSource) { fakeUrls.set(u, o); S.msUrlsMade += 1; S.msUrlsLive.add(u); }
    S.liveUrls.add(u); return u;
  };
  URL.revokeObjectURL = (u) => { S.msUrlsLive.delete(u); if (S.liveUrls.delete(u)) S.urlsRevoked += 1; if (fakeUrls.has(u)) fakeUrls.delete(u); else rv(u); };

  /* ---- MediaSource ---- */
  class FakeTimeRanges {
    constructor(r) { this.r = r; }
    get length() { return this.r.length; }
    start(i) { if (i >= this.r.length) throw new DOMException('index', 'IndexSizeError'); return this.r[i][0]; }
    end(i) { if (i >= this.r.length) throw new DOMException('index', 'IndexSizeError'); return this.r[i][1]; }
  }
  const merge = (r) => { r.sort((a, b) => a[0] - b[0]); const out = []; for (const x of r) { const l = out[out.length - 1]; if (l && x[0] <= l[1] + 0.05) l[1] = Math.max(l[1], x[1]); else out.push([...x]); } return out; };
  class FakeSourceBuffer extends EventTarget {
    constructor(ms) { super(); this.ms = ms; this.updating = false; this.ranges = []; this.mode = 'segments'; }
    get buffered() { return new FakeTimeRanges(this.ranges.map((x) => [...x])); }
    total() { return this.ranges.reduce((n, [a, b]) => n + b - a, 0); }
    appendBuffer(data) {
      if (this.updating) throw new DOMException('still updating', 'InvalidStateError');
      const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), add = [];
      for (let o = 0; o + 16 <= u8.byteLength; o += 4096) { const dv = new DataView(u8.buffer, u8.byteOffset + o, 16); add.push([dv.getFloat64(0), dv.getFloat64(0) + dv.getFloat64(8)]); }   // fragments joined into one append
      const d = add.reduce((n, [a, b]) => n + b - a, 0);
      if (this.total() + d > QUOTA) { S.quotaThrows += 1; throw new DOMException('The SourceBuffer is full', 'QuotaExceededError'); }
      this.updating = true;
      queueMicrotask(() => {
        this.ranges = merge([...this.ranges, ...add]);
        S.maxBuffered = Math.max(S.maxBuffered, this.total());
        this.updating = false;
        this.dispatchEvent(new Event('updateend'));
        this.ms.video?.__fake?.kick();
      });
    }
    remove(a, b) {
      if (this.updating) throw new DOMException('still updating', 'InvalidStateError');
      this.updating = true;
      queueMicrotask(() => {
        const out = [];
        for (const [x, y] of this.ranges) { if (y <= a || x >= b) out.push([x, y]); else { if (x < a) out.push([x, a]); if (y > b) out.push([b, y]); } }
        this.ranges = out; this.updating = false; this.dispatchEvent(new Event('updateend'));
      });
    }
  }
  class FakeMediaSource extends EventTarget {
    constructor() { super(); this.readyState = 'closed'; this.sb = null; this.video = null; }
    static isTypeSupported(t) { return /^video\/mp4/.test(t); }
    addSourceBuffer() { this.sb = new FakeSourceBuffer(this); return this.sb; }
  }
  window.MediaSource = FakeMediaSource;
  if (window.__fakeManaged) window.ManagedMediaSource = FakeMediaSource; else { try { delete window.ManagedMediaSource; } catch { /* none */ } }

  /* ---- <video> ---- */
  const P = HTMLMediaElement.prototype, V = HTMLVideoElement.prototype, desc = (o, k) => Object.getOwnPropertyDescriptor(o, k);
  const nat = { src: desc(P, 'src'), srcObject: desc(P, 'srcObject'), currentTime: desc(P, 'currentTime'), buffered: desc(P, 'buffered'), paused: desc(P, 'paused'), playbackRate: desc(P, 'playbackRate'), error: desc(P, 'error'), readyState: desc(P, 'readyState'),
    play: P.play, pause: P.pause, load: P.load, vw: desc(V, 'videoWidth'), vh: desc(V, 'videoHeight') };
  class FakePlayback {
    constructor(video, ms) {
      this.video = video; this.ms = ms; ms.video = video;
      this.cur = 0; this.lastFrameAt = -1; this.cbSeq = 0; this.paused = true; this.rate = 1; this.at = Date.now(); this.played = 0; this.fired = false;
      this.stalled = false; this.slow = 1; this.err = null; this.id = video.closest('.cam')?.__cam?.d?.id || video.closest('[data-cam]')?.dataset.cam || '?';
      this.frameCbs = new Map();
      setTimeout(() => { if (video.__fake === this) { ms.readyState = 'open'; ms.dispatchEvent(new Event('sourceopen')); } }, 0);
    }
    ranges() { return this.ms.sb ? this.ms.sb.ranges : []; }
    advance() {
      const now = Date.now(), dt = (now - this.at) / 1000;
      this.at = now;
      if (this.paused || this.stalled || this.err) return;
      const r = this.ranges().find(([a, b]) => this.cur >= a - 0.05 && this.cur < b);
      if (!r) return;
      const next = Math.min(r[1], this.cur + dt * this.rate * this.slow);
      this.played += next - this.cur; S.playedBy[this.id] = (S.playedBy[this.id] || 0) + (next - this.cur);
      this.cur = next;
      if (next > this.lastFrameAt + 1 / 15 && this.frameCbs.size) {
        this.lastFrameAt = next;
        const cbs = [...this.frameCbs.values()]; this.frameCbs.clear();
        queueMicrotask(() => { for (const cb of cbs) cb(performance.now(), { mediaTime: next }); });
      }
    }
    kick() {
      this.advance();
      if (!this.fired && !this.paused && !this.err && this.ranges().some(([a, b]) => this.cur >= a - 0.05 && this.cur < b)) { this.fired = true; this.video.dispatchEvent(new Event('playing')); }
    }
    detach() { if (this.video.__fake === this) this.video.__fake = null; this.ms.readyState = 'closed'; this.ms.video = null; this.ms.dispatchEvent(new Event('sourceclose')); }
  }
  const fakeOf = (v) => v.__fake || null;
  Object.defineProperty(P, 'src', { configurable: true,
    get() { return fakeOf(this) && this.__fakeSrc ? this.__fakeSrc : nat.src.get.call(this); },
    set(u) { const ms = fakeUrls.get(u); if (ms) { this.__fakeSrc = u; this.__fake = new FakePlayback(this, ms); return; } nat.src.set.call(this, u); } });
  Object.defineProperty(P, 'srcObject', { configurable: true,
    get() { return this.__fakeObj || nat.srcObject.get.call(this); },
    set(o) {
      if (o instanceof FakeMediaSource) { this.__fakeObj = o; this.__fake = new FakePlayback(this, o); return; }
      if (this.__fakeObj) { const f = fakeOf(this); this.__fakeObj = null; f?.detach(); }
      nat.srcObject.set.call(this, o);
    } });
  const removeAttr = Element.prototype.removeAttribute;
  P.removeAttribute = function removeAttribute(n) { if (n === 'src' && this.__fakeSrc) { this.__fakeSrc = null; } return removeAttr.call(this, n); };
  Object.defineProperty(P, 'currentTime', { configurable: true,
    get() { const f = fakeOf(this); if (!f) return nat.currentTime.get.call(this); f.advance(); return f.cur; },
    set(t) { const f = fakeOf(this); if (!f) { nat.currentTime.set.call(this, t); return; } f.advance(); f.cur = t; f.kick(); } });
  Object.defineProperty(P, 'buffered', { configurable: true, get() { const f = fakeOf(this); return f ? new FakeTimeRanges(f.ranges().map((x) => [...x])) : nat.buffered.get.call(this); } });
  Object.defineProperty(P, 'paused', { configurable: true, get() { const f = fakeOf(this); return f ? f.paused : nat.paused.get.call(this); } });
  Object.defineProperty(P, 'error', { configurable: true, get() { const f = fakeOf(this); return f ? f.err : nat.error.get.call(this); } });
  Object.defineProperty(P, 'readyState', { configurable: true, get() { const f = fakeOf(this); return f ? (f.fired ? 4 : 0) : nat.readyState.get.call(this); } });
  Object.defineProperty(P, 'playbackRate', { configurable: true,
    get() { const f = fakeOf(this); return f ? f.rate : nat.playbackRate.get.call(this); },
    set(r) { const f = fakeOf(this); if (!f) { nat.playbackRate.set.call(this, r); return; } f.advance(); f.rate = r; } });
  Object.defineProperty(V, 'videoWidth', { configurable: true, get() { const f = fakeOf(this); return f ? (f.fired ? 1920 : 0) : nat.vw.get.call(this); } });
  Object.defineProperty(V, 'videoHeight', { configurable: true, get() { const f = fakeOf(this); return f ? (f.fired ? 1080 : 0) : nat.vh.get.call(this); } });
  P.play = function play() { const f = fakeOf(this); if (!f) return nat.play.call(this).catch(() => {}); f.advance(); f.paused = false; f.kick(); return Promise.resolve(); };
  P.pause = function pause() { const f = fakeOf(this); if (!f) return nat.pause.call(this); f.advance(); f.paused = true; return undefined; };
  P.load = function load() {
    const f = fakeOf(this);
    if (f && !this.__fakeSrc && !this.__fakeObj) { f.detach(); return undefined; }
    if (f) return undefined;
    return nat.load.call(this);
  };
  V.getVideoPlaybackQuality = function q() { const f = fakeOf(this); if (f) f.advance(); return { totalVideoFrames: f ? Math.floor(f.played * 15) : 0, droppedVideoFrames: 0 }; };
  V.requestVideoFrameCallback = function rvfc(cb) { const f = fakeOf(this); if (!f) return 0; f.cbSeq += 1; f.frameCbs.set(f.cbSeq, cb); return f.cbSeq; };
  V.cancelVideoFrameCallback = function cancel(id) { const f = fakeOf(this); if (f) f.frameCbs.delete(id); };

  /* ---- the plan and the camera streams ---- */
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = String(typeof input === 'string' ? input : input.url), m = /\/api\/camlive\/([^/?]+)\/plan\?(.*)$/.exec(url);
    if (!m) return realFetch(input, init);
    const q = new URLSearchParams(m[2]), s = q.get('s') || (q.get('for') === 'tile' ? 'sub' : 'main');
    S.plans.push({ dev: decodeURIComponent(m[1]), role: q.get('for'), s });
    return Promise.resolve(new Response(JSON.stringify({ ways: [{ kind: 'mse', url: `/api/camlive/${m[1]}/mse?s=${s}` }], why: null, via: 'frigate' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  };
  const RealWS = window.WebSocket;
  class FakeWS extends EventTarget {
    constructor(url) {
      super();
      const m = /\/api\/camlive\/([^/?]+)\/mse\?s=(\w+)/.exec(String(url));
      this.st = { id: decodeURIComponent(m[1]), s: m[2], sent: 0, silent: false, closed: false, timer: null };
      S.streams.push(this.st);
      this.readyState = 0; this.binaryType = 'blob';
      setTimeout(() => { if (this.st.closed) return; this.readyState = 1; this.onopen?.({}); }, 20);
    }
    send(text) {
      let m = null; try { m = JSON.parse(text); } catch { return; }
      if (m?.type !== 'mse' || this.st.timer) return;
      const st = this.st;
      setTimeout(() => {
        if (st.closed) return;
        this.onmessage?.({ data: JSON.stringify({ type: 'mse', value: 'video/mp4; codecs="avc1.42E01E"' }) });
        let t = 0;
        const send = () => {
          st.timer = null;
          if (st.closed) return;
          if (!st.silent) {
            const b = new ArrayBuffer(4096), dv = new DataView(b);
            dv.setFloat64(0, t); dv.setFloat64(8, CHUNK); t += CHUNK; st.sent += 1;
            this.onmessage?.({ data: b });
          }
          st.timer = setTimeout(send, CHUNK * 1000);
        };
        st.timer = setTimeout(send, 30);
      }, 20);
    }
    close() { if (this.st.closed) return; this.st.closed = true; this.readyState = 3; if (this.st.timer) clearTimeout(this.st.timer); }
  }
  window.WebSocket = function WS(url, p) { return /\/api\/camlive\//.test(String(url)) ? new FakeWS(url) : new RealWS(url, p); };
  window.WebSocket.prototype = RealWS.prototype;

  /* ---- faults, into whatever a camera plays now ---- */
  S.inject = (id, kind) => {
    const v = [...document.querySelectorAll('video')].find((x) => x.__fake && x.__fake.id === id);
    const st = [...S.streams].reverse().find((x) => x.id === id && !x.closed);
    S.injected.push({ id, kind, at: Date.now(), ok: Boolean(v || st) });
    if (kind === 'stall' && v) v.__fake.stalled = true;
    else if (kind === 'slow' && v) v.__fake.slow = 0.5;
    else if (kind === 'silent' && st) st.silent = true;
    else if (kind === 'decoder' && v) { v.__fake.err = { code: 3, message: 'decode error' }; v.dispatchEvent(new Event('error')); }
    return Boolean(v || st);
  };
  S.played = () => { for (const v of document.querySelectorAll('video')) if (v.__fake) v.__fake.advance(); return { ...S.playedBy }; };
  /* What is on screen: per live tile, its stream, its buffer and how far behind it is - read from the DOM. */
  S.tiles = () => [...document.querySelectorAll('.cam')].filter((b) => b.offsetParent && b.__cam).map((b) => {
    const v = b.querySelector('video'), f = v && v.__fake, c = b.__cam;
    let buffered = 0, lag = null;
    if (f) { f.advance(); const r = f.ranges(); if (r.length) { buffered = r[r.length - 1][1] - r[0][0]; lag = r[r.length - 1][1] - f.cur; } }
    const st = [...S.streams].reverse().find((x) => x.id === c.d.id && !x.closed);
    return { id: c.d.id, live: b.classList.contains('cam-live'), mode: c.playing || null, s: st?.s || null, buffered, lag, width: b.getBoundingClientRect().width, airplayOff: !!v?.disableRemotePlayback };
  });
})();
