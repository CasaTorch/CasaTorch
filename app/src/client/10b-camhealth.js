/* ======================================================================
 * Live camera health: the rules, with no page in them (the player is 10c-camplayer.js).
 *
 * What wore live tiles down over hours, most of all on an iPad or a screen left on the Cameras tab:
 *   - the watchdog looked at the play position, and the jump back to "now" moves the play position - so a picture
 *     whose decoder had stopped (bytes still coming in) jumped forward every few seconds and passed for moving;
 *   - a problem moved straight on to a worse way to play (HLS, then MJPEG, then pictures), and nothing ever started
 *     a stream afresh, so a stream that had gone wrong stayed wrong until someone changed tab;
 *   - a full buffer dropped the bytes it refused, and the trim waited on a play head that might not move;
 *   - the stream for a tile was chosen by what the tile was ("tile" = small stream) rather than how many real
 *     pixels it has: a big tile on a 4K screen got the small stream, stretched.
 * These are the decisions, as plain functions so test/camhealth-unit.mjs can hold them in place.
 * ====================================================================== */
/* @camhealth:start */
const CAM_HEALTH = {
  tickMs: 1000,          // how often a live picture is looked at
  stallMs: 10000,        // no new frame this long while playing: start it again
  nudgeMs: 5000,         // ...but first, at this point, a paused <video> is asked to play
  firstFrameMs: 30000,   // started (bytes, a connection) but never a frame this long: start it again
  healthyMs: 60000,      // this long without trouble and the restart count starts over
  sleptMs: 15000,        // a gap this long between two looks: the device slept
  refreshMs: 45 * 60000, // a fresh connection this often, whatever else happens
  refreshJitter: 0.15,   // +- so a wall of tiles doesn't refresh all at once
  restartsBeforeNext: 4, // restarts in a row without a healthy minute: try the next way to play
  lagSoft: 2,            // seconds behind the newest buffered frame: play 5% fast
  lagSoftFor: 8000,      // still behind after this long at 5% fast: jump
  lagHard: 6,            // this far behind: jump straight away
  lagJumpTo: 0.5,        // a jump lands this far from the newest frame
  lagRestart: 15,        // this far behind and a jump didn't cure it: start again
  jumpsBeforeRestart: 3, // this many jumps in jumpWindowMs is a picture that isn't really playing
  jumpWindowMs: 30000,
  keepBehind: 8,         // seconds of played video kept behind the play head
  trimAt: 15,            // a buffer longer than this (seconds) is trimmed
  maxBuffered: 30,       // never more than this, wherever the play head is
  qualityAfterMs: 10000, // a tile that changed size this long ago gets the stream that fits it
  /* A tile narrower than this in real (device) pixels gets the camera's small stream - a sub stream is usually
     640-720 px wide, so it isn't stretched there. A big tile on a 4K screen gets the main one. */
  subBelowPx: 720,
  /* ...or than this on an iPad or iPhone with more than busyTiles live tiles: a dozen main streams at once is what
     wears a tablet down (heat, memory, a decoder dropping frames), and each picture is small anyway. */
  subBelowPxBusy: 1280,
  busyTiles: 4,
};
/** Which stream a tile should ask for: 'sub' (the camera's small stream; the server falls back to the main one when
    there is none) or 'main'. cssWidth: the tile's width in CSS pixels (0 = not laid out yet). */
function camQuality({ cssWidth = 0, dpr = 1, tiles = 1, apple = false, full = false } = {}) {
  if (full) return 'main';
  const w = Number(cssWidth) || 0;
  if (w <= 0) return 'sub';   // not laid out yet: the small one, looked at again once it is
  const px = w * Math.min(3, Math.max(1, Number(dpr) || 1));
  return px < (apple && tiles > CAM_HEALTH.busyTiles ? CAM_HEALTH.subBelowPxBusy : CAM_HEALTH.subBelowPx) ? 'sub' : 'main';
}
/** Keeping a MediaSource picture live. lag: seconds between the play head and the newest buffered frame; behindFor:
    ms it has been over lagSoft. -> { rate, jump }: the playbackRate to use (null: leave it), and where to jump (or null). */
function camLagAction({ lag, end, behindFor = 0 }) {
  if (!(lag >= 0) || !(end >= 0)) return { rate: 1, jump: null };
  if (lag > CAM_HEALTH.lagHard || (lag > CAM_HEALTH.lagSoft && behindFor >= CAM_HEALTH.lagSoftFor)) return { rate: 1, jump: Math.max(0, end - CAM_HEALTH.lagJumpTo) };
  if (lag > CAM_HEALTH.lagSoft) return { rate: 1.05, jump: null };
  if (lag < 1) return { rate: 1, jump: null };
  return { rate: null, jump: null };
}
/** What to cut from a SourceBuffer: [from, to] or null. Measured from the play head AND from the newest frame, so a play
    head that has stopped doesn't stop the trimming (that is what used to grow the buffer until the browser refused it). */
function camTrimRange({ start, end, current }) {
  if (!(end > start) || end - start <= CAM_HEALTH.trimAt) return null;
  const behind = Number.isFinite(current) ? current - CAM_HEALTH.keepBehind : -Infinity;
  const keepFrom = Math.max(behind, end - CAM_HEALTH.maxBuffered);
  return keepFrom - start < 1 ? null : [start, keepFrom];
}
/** The wait before restart number n (1-based): at once, then 2, 4, 8 ... s, up to a minute. */
const camRestartDelay = (n) => (n <= 1 ? 0 : Math.min(60000, 1000 * 2 ** (n - 1)));
/** When a stream is due a fresh connection: refreshMs after its start, give or take refreshJitter. */
const camRefreshAfter = (rand = Math.random()) => Math.round(CAM_HEALTH.refreshMs * (1 - CAM_HEALTH.refreshJitter + 2 * CAM_HEALTH.refreshJitter * rand));
/**
 * One look at a live picture. s: { startedAt, lastTick, lastFrameAt, playing, nudged, behindSince, lag, error, refreshAt,
 * q, wantQ, wantSince }. -> null (fine), 'nudge' (ask a paused video to play), or why to start it again: 'slept',
 * 'decoder', 'no-picture', 'stalled', 'behind', 'refresh' (planned) or 'quality' (the tile changed size).
 */
function camHealthVerdict(s, now) {
  if (s.lastTick && now - s.lastTick > CAM_HEALTH.sleptMs) return 'slept';
  if (s.error) return 'decoder';
  if (!s.playing) return now - s.startedAt > CAM_HEALTH.firstFrameMs ? 'no-picture' : null;
  const still = now - s.lastFrameAt;
  if (still >= CAM_HEALTH.stallMs) return 'stalled';
  if (still >= CAM_HEALTH.nudgeMs && !s.nudged) return 'nudge';
  if (s.lag > CAM_HEALTH.lagRestart && s.behindSince && now - s.behindSince > CAM_HEALTH.lagSoftFor * 2) return 'behind';
  if (s.refreshAt && now - s.startedAt >= s.refreshAt) return 'refresh';
  if (s.wantQ && s.q && s.wantQ !== s.q && s.wantSince && now - s.wantSince >= CAM_HEALTH.qualityAfterMs) return 'quality';
  return null;
}
/** The picture height a still needs, in real pixels, for a box shown with object-fit: cover - by its height AND its
    width (a wide, short tile crops a 16:9 picture top and bottom, so it needs more than its own height). */
const camStillPx = (w, h, dpr = 1, sizes = [240, 360, 480, 720, 1080, 1440]) => {
  const need = Math.max(120, Number(h) || 270, (Number(w) || 0) * 9 / 16) * Math.min(3, Math.max(1, Number(dpr) || 1));
  return sizes.find((s) => s >= need) || sizes[sizes.length - 1];
};
/* @camhealth:end */
/** iPad and iPhone (every browser there is Safari underneath; an iPad says it is a Mac, with touch). */
const camAppleTouch = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
