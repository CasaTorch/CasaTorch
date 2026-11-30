/* ======================================================================
 * Real time. Home Assistant tells CasaTorch the moment anything changes
 * (one websocket, signed in with the same token CasaTorch already has),
 * and CasaTorch tells every open screen at once (/api/live/events, a
 * server-sent event), which then fetches only what it shows. A light
 * switched at the wall, a door opening, a plug's power jumping: on the
 * dashboard and the 3D home within about a second, not at the next poll.
 *
 * Switches, lights, doors, locks, motion and the like are passed on within
 * a quarter of a second; readings that change constantly (power, energy,
 * temperature) at most every 3 seconds, so a wall tablet isn't redrawing
 * all day. With the websocket down, CasaTorch asks Home Assistant every 8
 * seconds as before, and screens keep their own slower refresh.
 * ====================================================================== */
const LIVE = { ws: null, url: '', token: '', states: null, ok: false, retry: 2000, clients: new Set(), fast: null, slow: null, slowAt: 0 };
const LIVE_FAST = /^(light|switch|fan|cover|lock|alarm_control_panel|binary_sensor|media_player|climate|vacuum|valve|siren|input_boolean|person|device_tracker|camera|event|button|scene)\./;
/* Which token the live link signed in with: a keyed hash only, so no copy of the token is kept here. */
const liveTokenTag = (t) => crypto.createHmac('sha256', keyOf()).update(`live:${t || ''}`).digest('base64url');
function haLiveStart() {
  const h = config.homeAssistant;
  if (!h?.url || !h.token || isDemo() || typeof WebSocket !== 'function' || LIVE.ws) return;
  let ws; try { ws = new WebSocket(`${h.url.replace(/^http/i, 'ws')}/api/websocket`); } catch { return haLiveLater(); }
  LIVE.ws = ws; LIVE.url = h.url; LIVE.token = liveTokenTag(h.token); LIVE.heard = Date.now(); LIVE.pingId = 10;
  ws.addEventListener('message', (m) => {
    LIVE.heard = Date.now();
    let msg; try { msg = JSON.parse(String(m.data)); } catch { return; }
    if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: h.token }));
    else if (msg.type === 'auth_ok') { ws.send(JSON.stringify({ id: 1, type: 'get_states' })); ws.send(JSON.stringify({ id: 2, type: 'subscribe_events', event_type: 'state_changed' })); }
    else if (msg.type === 'auth_invalid') { try { ws.close(); } catch { /* closing anyway */ } }
    else if (msg.type === 'result' && msg.id === 1 && msg.success && Array.isArray(msg.result)) { LIVE.states = new Map(msg.result.map((s) => [s.entity_id, s])); LIVE.ok = true; LIVE.retry = 2000; liveChanged('light.'); camAutoSoon(); }
    else if (msg.type === 'event' && msg.event?.event_type === 'state_changed' && LIVE.states) {
      const d = msg.event.data || {}; if (!d.entity_id) return;
      if (d.new_state) LIVE.states.set(d.entity_id, d.new_state); else LIVE.states.delete(d.entity_id);
      liveChanged(d.entity_id);
      if (d.new_state?.attributes?.device_class === 'moisture' && d.new_state.state !== d.old_state?.state && typeof alertConditionsSoon === 'function') alertConditionsSoon();   // a leak: the alarm within seconds (78a-alarms.js)
      if (d.new_state && d.old_state && typeof tlFromHa === 'function') try { tlFromHa(d.old_state, d.new_state); } catch { /* the timeline never stops the live link */ }   // 72t-timeline.js
      if (d.new_state && !d.old_state && d.entity_id.startsWith('camera.')) camAutoSoon(d.entity_id);   // a camera Home Assistant just got: it shows up here too (29h-camauto.js)
    }
  });
  const down = () => { if (LIVE.ws !== ws) return; LIVE.ws = null; LIVE.ok = false; LIVE.states = null; haLiveLater(); };
  LIVE.down = down;
  ws.addEventListener('close', down);
  ws.addEventListener('error', () => { try { ws.close(); } catch { down(); } });
}
function haLiveLater() { const d = LIVE.retry; LIVE.retry = Math.min(60_000, LIVE.retry * 2); setTimeout(haLiveStart, d).unref?.(); }
/* Home Assistant's states as they are this second, when the websocket is up (32-ha.js asks here first). */
const haLiveStates = () => (LIVE.ok && LIVE.states ? [...LIVE.states.values()] : null);
function liveChanged(entityId) {
  CACHE.delete('ha:states'); CACHE.delete('dev:ha');   // the next question gets today's answer
  if (LIVE_FAST.test(entityId)) { clearTimeout(LIVE.fast); LIVE.fast = setTimeout(liveTell, 250); return; }
  if (LIVE.slow) return;
  LIVE.slow = setTimeout(() => { LIVE.slow = null; liveTell(); }, Math.max(250, 3000 - (Date.now() - LIVE.slowAt)));
}
/* A screen that stopped reading (a tablet whose Wi-Fi froze, a laptop gone to sleep with the tab open) must not make
   CasaTorch keep every tick for it in memory: ticks only say "something changed", so a screen that is behind skips
   them (the next one it reads says the same), and one that is far behind for a minute is closed - it opens a new
   stream when it wakes (00-core.js), and catches up then. */
const LIVE_BEHIND = 16 * 1024, LIVE_STUCK = 256 * 1024, LIVE_STUCK_MS = 60_000;
/** Send one line to every screen, skipping those that are behind and closing those that are stuck. Pure apart from
    the writes (clients: a Set of responses; unit-tested in test/longrun-unit.mjs). */
function liveSend(clients, line, now = Date.now()) {
  let sent = 0;
  for (const res of clients) {
    const behind = res.writableLength || 0;
    if (behind > LIVE_BEHIND) {
      res.liveBehindAt ||= now;
      if (behind > LIVE_STUCK || now - res.liveBehindAt > LIVE_STUCK_MS) { clients.delete(res); try { res.destroy(); } catch { /* gone */ } }
      continue;
    }
    res.liveBehindAt = 0;
    try { res.write(line); sent++; } catch { clients.delete(res); }
  }
  return sent;
}
function liveTell() {
  LIVE.slowAt = Date.now();
  if (!LIVE.clients.size) return;   // nobody is looking: nothing to say
  liveSend(LIVE.clients, `data: ${JSON.stringify({ type: 'tick', at: LIVE.slowAt })}\n\n`, LIVE.slowAt);
}
/* A change CasaTorch made itself (a switch from the dashboard): tell the other screens too. */
const liveNudge = () => { clearTimeout(LIVE.fast); LIVE.fast = setTimeout(liveTell, 250); };
app.get('/api/live/events', (req, res) => {
  if (LIVE.clients.size >= 100) return res.status(503).json({ error: 'too many screens open' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(`retry: 5000\ndata: ${JSON.stringify({ type: 'hello', live: LIVE.ok })}\n\n`);
  LIVE.clients.add(res);
  // Signed out elsewhere (or removed): the open stream ends too, at the next beat. The beat is a real message (not a
  // comment, which pages can't see): a page that hears nothing for 50 seconds knows its connection died (a phone
  // that moved from Wi-Fi to mobile data) and opens a new one. It also keeps tunnels and proxies from closing it.
  res.liveSession = req.session?.key || null;
  req.socket?.setNoDelay?.(true); req.socket?.setKeepAlive?.(true, 20_000);
  res.on('close', () => { LIVE.clients.delete(res); });
});
/* One beat for every screen (not a timer per screen): every 20 seconds. */
setInterval(() => {
  if (!LIVE.clients.size) return;
  for (const res of LIVE.clients) if (res.liveSession && signInOn() && !sessions[res.liveSession]) { LIVE.clients.delete(res); try { res.end(); } catch { /* gone */ } }
  liveSend(LIVE.clients, `data: {"type":"beat","at":${Date.now()}}\n\n`);
}, 20_000).unref?.();
/* A connection that went quiet is a dead one: Home Assistant's machine lost power, Wi-Fi dropped, a router forgot
   the connection. Nothing says "closed" then, and the screens would show the last states as current forever. So
   after 25 quiet seconds CasaTorch pings, and with no answer at all for 75 (or no sign-in within 30) it drops the
   connection: screens fall back to asking every few seconds, and the websocket is tried again. */
const LIVE_QUIET = (Number(process.env.CASATORCH_HA_QUIET_SECONDS) || 75) * 1000;   // tests make it shorter
setInterval(() => {
  const ws = LIVE.ws; if (!ws) return;
  const quiet = Date.now() - (LIVE.heard || 0);
  if (quiet > LIVE_QUIET || (!LIVE.ok && quiet > LIVE_QUIET * 0.4)) { const d = LIVE.down; try { ws.close(); } catch { /* gone */ } d?.(); }
  else if (quiet > LIVE_QUIET / 3 && LIVE.ok && ws.readyState === 1) { try { ws.send(JSON.stringify({ id: ++LIVE.pingId, type: 'ping' })); } catch { /* the next look drops it */ } }
}, Math.min(15_000, LIVE_QUIET / 5)).unref?.();
/* Start, and follow Home Assistant being added, changed or removed in setup. */
setTimeout(haLiveStart, 2000).unref?.();
setInterval(() => {
  const h = config.homeAssistant;
  if (LIVE.ws && (!h?.url || h.url !== LIVE.url || liveTokenTag(h.token) !== LIVE.token)) { const ws = LIVE.ws; LIVE.ws = null; LIVE.ok = false; LIVE.states = null; try { ws.close(); } catch { /* gone */ } }
  if (!LIVE.ws) haLiveStart();
}, 30_000).unref?.();
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchLive = { liveSend, LIVE, LIVE_BEHIND, LIVE_STUCK, LIVE_STUCK_MS };
