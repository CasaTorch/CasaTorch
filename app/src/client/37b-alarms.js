/* ======================================================================
 * Big alerts, the leak alarm, Away mode and bin night (78a-alarms.js, 78h-household.js).
 *  - A big alert (a reminder set to "Big alert"): full screen on every screen with its moving picture - a pet bowl
 *    filling, an egg in a pan, a pill and a glass of water, a swinging bell - and its chime, for 2 minutes or until
 *    someone taps it (that clears it on every screen). A screen that opens meanwhile shows it too and plays only the
 *    chimes still to come.
 *  - The leak alarm: "Water detected" on every screen until someone taps Dismiss, with its own sound. Above
 *    everything else; a tap elsewhere never clears it.
 *  - Home: Away mode's switch, and the bin night banner on the right evening ("Bins are out" for every screen).
 * Sound: the server's own WAV files (the same the speakers play), through the page's sound (37-nudges.js). Browsers
 * play sound only after the page has been touched once: until then a small "Tap to enable sound" shows while an alarm
 * is up (a wall screen's kiosk browser can be told to allow sound from the start).
 * Everything here comes from /api/nudges/active, which every screen already asks (at once when something changes).
 * ====================================================================== */
const ALM = { buf: {}, loading: {}, srcs: [], timers: [], hint: null, big: null, leak: null, awayOpen: false, skew: 0 };
/** Now on the box's clock (the alarms' times are the box's): a tablet whose own clock is minutes off still shows a big
    alert for its 2 minutes and chimes on time on every screen. */
const almNow = () => Date.now() + ALM.skew;

/* ---- sound ---- */
async function almCtx() {
  const ac = typeof chimeAudio === 'function' ? chimeAudio() : null;
  if (!ac) return null;
  if (ac.state !== 'running') { try { await Promise.race([ac.resume(), new Promise((ok) => setTimeout(ok, 400))]); } catch { /* blocked until a tap */ } }
  return ac.state === 'running' ? ac : null;
}
function almBuffer(ac, name) {
  if (ALM.buf[name]) return Promise.resolve(ALM.buf[name]);
  ALM.loading[name] ||= fetch(`/api/alarm-sound/${name}.wav`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('no sound'))))
    .then((b) => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).then((b) => { ALM.buf[name] = b; return b; })
    .catch(() => { ALM.loading[name] = null; return null; });
  return ALM.loading[name];
}
/** One play of an alarm sound ('pet', 'leak' or a reminder chime), from `offset` seconds in (a screen that joined late). */
async function almPlay(name, offset = 0) {
  const ac = await almCtx();
  if (!ac) { almHint(); return false; }
  if (name !== 'pet' && name !== 'leak') return chimePlay(name, 2);
  const b = await almBuffer(ac, name);
  if (!b) return chimePlay(name === 'leak' ? 'alarm' : 'pet', name === 'leak' ? 8 : 3);   // no file (offline): made here
  if (offset >= b.duration) return false;
  const src = ac.createBufferSource();
  src.buffer = b; src.connect(ac.destination); src.start(ac.currentTime + 0.02, Math.max(0, offset));
  src.onended = () => { ALM.srcs = ALM.srcs.filter((x) => x !== src); };
  ALM.srcs.push(src);
  return true;
}
function almSilence() { for (const s of ALM.srcs) { try { s.stop(); } catch { /* over */ } } ALM.srcs = []; }
/* "Tap to enable sound": while an alarm is up on a screen that can't play sound yet. */
function almHint() {
  if (ALM.hint?.isConnected) return;
  const b = el('button', { type: 'button', class: 'alm-soundhint', onclick: (e) => { e.stopPropagation(); almUnlock(); } }, icon('play', 16), T('Tap to enable sound'));
  document.body.append(b); ALM.hint = b;
}
async function almUnlock() {
  const ac = await almCtx(); if (!ac) return;
  ALM.hint?.remove(); ALM.hint = null;
  almBuffer(ac, 'pet'); almBuffer(ac, 'leak');
  const now = almNow();   // the play going on right now, from where it is
  if (ALM.leak && !ALM.leak.quiet) { const t0 = Date.parse(ALM.leak.startedAt); for (const s of ALM.leak.chimeAt || []) { const off = (now - t0) / 1000 - s; if (off >= 0 && off < (ALM.leak.playFor || 30)) almPlay('leak', off); } }
}
['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, (e) => { if (!e.target?.closest?.('.alm-soundhint') && (ALM.big || ALM.leak)) almUnlock(); }, { passive: true, capture: true }));

/* ---- the pictures (drawn here, moved by app.css; each one our own) ---- */
function almArt(kind) {
  const svg = svgEl('svg', { viewBox: '0 0 240 200', class: `alm-art alm-art-${kind}`, 'aria-hidden': 'true' });
  const add = (tag, a, parent = svg) => { const n = svgEl(tag, a); parent.append(n); return n; };
  add('ellipse', { cx: 120, cy: 186, rx: 84, ry: 8, class: 'a-shadow' });
  if (kind === 'bowl') {
    for (const [x, d] of [[98, 0], [124, 1], [146, 2], [110, 3], [134, 4]]) add('rect', { x: x - 6, y: 20, width: 12, height: 10, rx: 4, class: `a-kibble k${d}` });
    const g = add('g', { class: 'a-bowl' });
    add('path', { d: 'M34 116h172l-20 62H54z', class: 'a-bowl-body' }, g);
    add('ellipse', { cx: 120, cy: 116, rx: 88, ry: 16, class: 'a-bowl-rim' }, g);
    add('ellipse', { cx: 120, cy: 114, rx: 72, ry: 10, class: 'a-bowl-food' }, g);
    for (const [x, y] of [[90, 108], [106, 105], [122, 107], [138, 104], [154, 109]]) add('rect', { x: x - 5, y: y - 4, width: 10, height: 8, rx: 3, class: 'a-bit' }, g);
    const paw = add('g', { class: 'a-paw' }, g);
    add('ellipse', { cx: 120, cy: 152, rx: 10, ry: 8 }, paw);
    for (const [x, y] of [[106, 139], [115, 134], [125, 134], [134, 139]]) add('circle', { cx: x, cy: y, r: 4 }, paw);
  } else if (kind === 'egg') {
    add('rect', { x: 192, y: 118, width: 44, height: 12, rx: 6, class: 'a-handle' });
    add('ellipse', { cx: 112, cy: 126, rx: 88, ry: 52, class: 'a-pan' });
    add('ellipse', { cx: 112, cy: 121, rx: 76, ry: 42, class: 'a-pan-in' });
    const egg = add('g', { class: 'a-egg' });
    add('path', { d: 'M66 120c-4-20 14-34 34-30 10-12 34-12 44 2 20 0 30 16 24 32 6 16-10 30-30 26-12 10-40 10-52 0-20 2-30-14-20-30z', class: 'a-white' }, egg);
    const yolk = add('g', { class: 'a-yolk' }, egg);
    add('circle', { cx: 114, cy: 118, r: 22 }, yolk);
    add('ellipse', { cx: 106, cy: 109, rx: 7, ry: 4, class: 'a-shine' }, yolk);
    for (const [x, d] of [[80, 0], [114, 1], [148, 2]]) add('path', { d: `M${x} 62c-7-8 7-12 0-20s7-12 0-20`, class: `a-steam s${d}` });
  } else if (kind === 'pill') {
    const gl = add('g', { class: 'a-glass' });
    add('path', { d: 'M140 70h56l-8 108h-40z', class: 'a-glass-body' }, gl);
    add('path', { d: 'M144 104h48l-5 72h-38z', class: 'a-water' }, gl);
    add('path', { d: 'M150 112c10-4 26 4 36 0', class: 'a-ripl' }, gl);
    const cap = add('g', { class: 'a-capsule' });
    add('path', { d: 'M40 120a20 20 0 0 1 20-20h28v40H60a20 20 0 0 1-20-20z', class: 'a-cap-a' }, cap);
    add('path', { d: 'M88 100h28a20 20 0 0 1 0 40H88z', class: 'a-cap-b' }, cap);
    add('path', { d: 'M54 110h22', class: 'a-cap-shine' }, cap);
    for (const [x, y, d] of [[44, 70, 0], [118, 62, 1], [96, 168, 2]]) add('path', { d: `M${x} ${y - 7}v14M${x - 7} ${y}h14`, class: `a-spark s${d}` });
  } else if (kind === 'leak') {
    for (const d of [0, 1, 2]) add('ellipse', { cx: 120, cy: 170, rx: 86, ry: 16, class: `a-ripple r${d}` });
    add('ellipse', { cx: 120, cy: 170, rx: 58, ry: 10, class: 'a-puddle' });
    const drop = add('g', { class: 'a-drop' });
    add('path', { d: 'M120 22s40 46 40 74a40 40 0 0 1-80 0c0-28 40-74 40-74z', class: 'a-drop-body' }, drop);
    add('path', { d: 'M100 92c0-12 8-24 14-32', class: 'a-drop-shine' }, drop);
    for (const [x, d] of [[66, 0], [174, 1]]) add('path', { d: `M${x} 64s8 9 8 15a8 8 0 0 1-16 0c0-6 8-15 8-15z`, class: `a-drip d${d}` });
  } else {
    for (const d of [0, 1]) { add('path', { d: `M${62 - d * 16} ${70 - d * 10}a${70 + d * 22} ${70 + d * 22} 0 0 0 0 ${60 + d * 20}`, class: `a-wave l w${d}` }); add('path', { d: `M${178 + d * 16} ${70 - d * 10}a${70 + d * 22} ${70 + d * 22} 0 0 1 0 ${60 + d * 20}`, class: `a-wave r w${d}` }); }
    const bell = add('g', { class: 'a-bell' });
    add('circle', { cx: 120, cy: 34, r: 8, class: 'a-bell-top' }, bell);
    add('path', { d: 'M120 40c-30 0-44 24-44 54v30l-14 20h116l-14-20V94c0-30-14-54-44-54z', class: 'a-bell-body' }, bell);
    add('path', { d: 'M92 72c4-10 12-16 22-18', class: 'a-bell-shine' }, bell);
    add('circle', { cx: 120, cy: 156, r: 11, class: 'a-clapper' }, bell);
  }
  return svg;
}
const ALM_ART_NAMES = { bowl: 'Pet bowl', egg: 'Egg in a pan', pill: 'Pill and water', bell: 'Bell' };

/* ---- a big alert on the screen ---- */
function almClear() { for (const t of ALM.timers) { clearTimeout(t); clearInterval(t); } ALM.timers = []; }
function almCloseBig() {
  almClear(); almSilence();
  document.getElementById('almflash')?.remove(); ALM.big = null;
  if (!ALM.leak) { ALM.hint?.remove(); ALM.hint = null; }
}
async function almDismiss(kind) {
  const a = kind === 'leak' ? ALM.leak : ALM.big; if (!a) return;
  if (kind === 'leak') almCloseLeak(); else almCloseBig();
  try { await post('/api/alarms/dismiss', { key: a.key }); } catch (e) { if (e.status !== 403) toast(e.message); }   // a screen that can only look closes it for itself
}
function almShowBig(a) {
  if (ALM.big?.key === a.key && document.getElementById('almflash')) return;
  almCloseBig();
  const until = Date.parse(a.until), t0 = Date.parse(a.startedAt);
  if (!(until > almNow())) return;
  ALM.big = a;
  const left = el('span', { class: 'alm-left num' }), bar = el('div', { class: 'alm-timer', style: `animation-duration:${Math.max(1, (until - almNow()) / 1000)}s` });
  const btn = el('button', { type: 'button', class: 'btn primary alm-dismiss', onclick: (e) => { e.stopPropagation(); almDismiss('big'); } }, icon('check'), T('Dismiss'));
  const ov = el('div', { id: 'almflash', class: `alm-ov art-${a.art}`, role: 'alertdialog', 'aria-modal': 'true', 'aria-label': a.title, onclick: () => almDismiss('big') },
    el('div', { class: 'alm-card' }, el('div', { class: 'alm-pic' }, almArt(a.art)),
      el('div', { class: 'alm-kick' }, [a.test ? T('Try it') : T('Reminder'), a.time ? hm(a.time) : null].filter(Boolean).join(' · ')),
      el('h2', { class: 'alm-title' }, a.title), btn,
      el('div', { class: 'alm-foot' }, el('span', {}, T('A tap anywhere clears it on every screen')), left), bar));
  const tick = () => { const s = Math.max(0, Math.round((until - almNow()) / 1000)); left.textContent = T('closes in {t}', { t: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }); };
  tick(); ALM.timers.push(setInterval(tick, 1000));
  document.body.append(ov);
  try { btn.focus({ preventScroll: true }); } catch { /* fine */ }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* fine */ }
  for (const s of a.chimeAt || []) {   // only the chimes still to come
    const wait = t0 + s * 1000 - almNow();
    if (wait > -3000) ALM.timers.push(setTimeout(() => { if (ALM.big?.key === a.key && !ALM.leak) almPlay(a.sound); }, Math.max(0, wait)));
  }
  ALM.timers.push(setTimeout(almCloseBig, until - almNow()));
}

/* ---- the leak alarm on the screen ---- */
const ALM_LEAK = { timers: [], startedAt: null };
function almCloseLeak() {
  for (const t of ALM_LEAK.timers) clearTimeout(t);
  ALM_LEAK.timers = []; almSilence();
  document.getElementById('leakflash')?.remove(); ALM.leak = null; ALM_LEAK.startedAt = null;
  if (!ALM.big) { ALM.hint?.remove(); ALM.hint = null; }
}
const almLeakUp = () => !!ALM.leak;
function almLeakWhere(a) {
  return (a.sensors || []).map((s) => el('div', { class: 'leak-sensor' }, icon('drop', 16), el('b', {}, s.name), s.since ? el('span', { class: 'small' }, T('since {t}', { t: fmtTime(s.since) })) : null));
}
function almLeakSound(a) {
  for (const t of ALM_LEAK.timers) clearTimeout(t);
  ALM_LEAK.timers = []; almSilence();
  const t0 = Date.parse(a.startedAt), len = a.playFor || 30;
  for (const s of a.chimeAt || []) {
    const from = t0 + s * 1000, wait = from - almNow();
    if (wait <= -len * 1000) continue;   // that play is over
    ALM_LEAK.timers.push(setTimeout(() => { if (ALM.leak?.key === a.key) almPlay('leak', Math.max(0, (almNow() - from) / 1000)); }, Math.max(0, wait)));
  }
}
function almShowLeak(a) {
  const node = document.getElementById('leakflash');
  if (ALM.leak?.key === a.key && node) {   // the same alarm: another sensor got wet - the words change and the sound starts over
    node.querySelector('.leak-where')?.replaceChildren(...almLeakWhere(a));
    if (a.startedAt !== ALM_LEAK.startedAt) { ALM_LEAK.startedAt = a.startedAt; ALM.leak = a; almLeakSound(a); }
    return;
  }
  almCloseLeak();
  ALM.leak = a; ALM_LEAK.startedAt = a.startedAt;
  if (ALM.big) { almClear(); almSilence(); }   // a reminder's chime gives way
  const btn = el('button', { type: 'button', class: 'btn alm-dismiss leak-dismiss', onclick: (e) => { e.stopPropagation(); almDismiss('leak'); } }, icon('check'), T('Dismiss'));
  const ov = el('div', { id: 'leakflash', class: 'alm-ov leak-ov', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': T('Water detected') },
    el('div', { class: 'alm-card leak-card' }, el('div', { class: 'alm-pic' }, almArt('leak')),
      el('div', { class: 'alm-kick' }, a.test ? T('Try it') : T('Leak sensor')),
      el('h2', { class: 'alm-title' }, T('Water detected')),
      el('div', { class: 'leak-where' }, almLeakWhere(a)), btn,
      el('div', { class: 'alm-foot' }, el('span', {}, [a.quiet ? T('Quiet hours: no sound') : null, T('Stays up until someone taps Dismiss, which clears it on every screen')].filter(Boolean).join(' · ')))));
  document.body.append(ov);
  try { btn.focus({ preventScroll: true }); } catch { /* fine */ }
  try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch { /* fine */ }
  almLeakSound(a);
}
/** From nudgeCheck (37-nudges.js): what /api/nudges/active says is up right now. */
function almSync(r) {
  if (!r) return;
  const box = Date.parse(r.now); if (Number.isFinite(box)) ALM.skew = Math.abs(box - Date.now()) > 2000 ? box - Date.now() : 0;   // (a second or two is the trip itself)
  if (r.leak) almShowLeak(r.leak); else if (ALM.leak) almCloseLeak();
  if (r.big) almShowBig(r.big); else if (ALM.big) almCloseBig();
  ALM.away = r.away || null;
}

/* ---- Home: Away mode ---- */
async function almAway(body) {
  try { await post('/api/alarms/away', body); ALM.awayOpen = false; WCACHE?.delete?.('/api/nudges/active'); runRefresh(); setTimeout(nudgeCheck, 300); }
  catch (e) { toast(e.message); }
}
function almAwayCard(a) {
  const names = (a.quiets || []).map((x) => x.title);
  const sub = a.on
    ? [names.length ? T('Keeping quiet: {list}', { list: names.join(', ') }) : null,
      a.until === 'time' && a.offAt ? T('off at {t}', { t: fmtTime(a.offAt) }) : a.until === 'home' ? T('off when someone comes home') : T('until you turn it off')].filter(Boolean).join(' · ')
    : names.length ? T('Turn on when nobody\'s home: {list} stay quiet', { list: names.join(', ') }) : T('Off');
  const sw = el('button', { type: 'button', role: 'switch', 'aria-checked': String(!!a.on), class: 'away-switch', onclick: () => almAway(a.on ? { on: false } : { on: true, until: a.presence ? 'home' : 'never' }) },
    el('span', { class: 'away-knob', 'aria-hidden': 'true' }, el('i')),
    el('span', { class: 'away-text' }, el('b', {}, T('Away mode'), a.on ? el('span', { class: 'pill away-on' }, T('On')) : null), el('small', {}, sub)));
  const card = el('div', { class: `away-card${a.on ? ' on' : ''}` }, sw);
  if (!a.on) card.append(el('button', { type: 'button', class: `btn small ghost away-more${ALM.awayOpen ? ' open' : ''}`, 'aria-expanded': String(ALM.awayOpen), onclick: () => { ALM.awayOpen = !ALM.awayOpen; card.replaceWith(almAwayCard(a)); } }, T('Turn off by itself…')));
  if (!a.on && ALM.awayOpen) {
    const v = { until: a.presence ? 'home' : 'time', at: '17:00' };
    const time = el('input', { type: 'time', value: v.at, 'aria-label': T('Turn off at'), hidden: v.until !== 'time' ? true : null, onchange: (e) => { v.at = e.target.value; } });
    const choices = [...(a.presence ? [['home', T('When someone comes home')]] : []), ['time', T('At a time')], ['never', T('When I turn it off')]];
    const pick = el('div', { class: 'row wrap', style: 'gap:6px', role: 'radiogroup', 'aria-label': T('Turn off') }, choices.map(([k, l]) => el('button', { type: 'button', role: 'radio', class: `chipbtn${v.until === k ? ' on' : ''}`, 'aria-checked': String(v.until === k),
      onclick: (e) => { v.until = k; for (const x of pick.children) { x.classList.toggle('on', x === e.currentTarget); x.setAttribute('aria-checked', String(x === e.currentTarget)); } time.hidden = k !== 'time'; } }, l)));
    card.append(el('div', { class: 'away-opts' }, pick, time, el('div', { class: 'row', style: 'gap:8px' }, el('button', { type: 'button', class: 'btn small primary', onclick: () => almAway({ on: true, until: v.until, at: v.at }) }, T('Turn on')),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => { ALM.awayOpen = false; card.replaceWith(almAwayCard(a)); } }, T('Cancel')))));
  }
  return card;
}

/* ---- Home: bin night ---- */
function almBinSvg(color, i) {
  const s = svgEl('svg', { viewBox: '0 0 48 64', class: `bin-svg b${i}`, 'aria-hidden': 'true' });
  const c = safeColor(color, '#6b7280');
  s.append(svgEl('rect', { x: 5, y: 9, width: 38, height: 7, rx: 3, class: 'bin-lid', fill: c }), svgEl('path', { d: 'M8 16h32l-3 38H11z', class: 'bin-body', fill: c }),
    svgEl('path', { d: 'M17 24v22M24 24v22M31 24v22', class: 'bin-ribs' }), svgEl('circle', { cx: 14, cy: 57, r: 5, class: 'bin-wheel' }), svgEl('circle', { cx: 34, cy: 57, r: 5, class: 'bin-wheel' }));
  return s;
}
async function almBinsOut(ids, out = true) {
  try { for (const id of ids) await post(`/api/household/bins/${encodeURIComponent(id)}/out`, { out }); WCACHE?.delete?.('/api/household'); toast(out ? T('Thanks - bins are out') : T('Undone')); runRefresh(); setTimeout(nudgeCheck, 300); }
  catch (e) { toast(e.message); }
}
/** The evening before pickup (and the morning of it): the bins going out, until someone taps "Bins are out". */
function almBinBanner(hh) {
  const due = (hh?.bins || []).filter((b) => b.state === 'tonight' || b.state === 'today');
  if (!due.length) return null;
  const left = due.filter((b) => !b.out);
  const names = (list) => list.map((b) => b.name).join(', ');
  if (!left.length) return el('button', { type: 'button', class: 'bin-done', onclick: () => almBinsOut(due.map((b) => b.id), false), title: T('Undo') }, icon('check', 16), el('span', {}, T('Bins are out: {list}', { list: names(due) })), el('small', {}, T('Undo')));
  const today = left.every((b) => b.state === 'today');
  return el('div', { class: 'bin-banner', role: 'status' },
    el('div', { class: 'bin-art' }, left.slice(0, 3).map((b, i) => almBinSvg(b.color, i))),
    el('div', { class: 'bin-text' }, el('span', { class: 'bin-kick' }, today ? T('Pickup today') : T('Tonight · pickup tomorrow')), el('div', { class: 'bin-title' }, T('Bin night')), el('div', { class: 'bin-sub' }, T('Take out: {list}', { list: names(left) }))),
    el('button', { type: 'button', class: 'btn primary bin-btn', onclick: (e) => { e.currentTarget.disabled = true; almBinsOut(left.map((b) => b.id)); } }, icon('check', 16), T('Bins are out')));
}
/** Home's banners (above the tiles): Away mode when there's a big alert it can keep quiet, and bin night. */
function almHomeBanners(box, d) {
  const a = d?.alarmsNow?.away, parts = [];
  if (a && (a.on || a.quiets?.length)) parts.push(almAwayCard(a));
  const bins = almBinBanner(d?.household);
  if (bins) parts.push(bins);
  const key = JSON.stringify([a, (d?.household?.bins || []).map((b) => [b.id, b.state, b.out]), ALM.awayOpen]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.className = parts.length ? 'home-banners' : '';
  box.replaceChildren(...parts);
}

/* ---- Reminders: big alerts, Away mode, the speakers and the leak alarm ---- */
pageTile({ id: 'rem-alarms', page: 'reminders', auto: true, title: 'Big alerts & leaks', icon: 'bell', blurb: 'Speakers, Away mode and the water leak alarm', size: [12, 1],
  async render(b) {
    const d = await api('/api/alarms').catch(() => null);
    if (!d) return b.replaceChildren(el('p', { class: 'small muted', style: 'margin:0' }, T('This isn\'t loading right now.')));
    const v = structuredClone(d.cfg), edit = d.canEdit && !d.demo;
    const msg = el('p', { class: 'small', style: 'min-height:1.2em;margin:8px 0 0' });
    const spk = !d.ha ? el('p', { class: 'small muted', style: 'margin:0' }, T('Connect Home Assistant to play big alerts and the leak alarm on smart speakers.'))
      : !d.players.length ? el('p', { class: 'small muted', style: 'margin:0' }, T('Home Assistant has no speakers yet.'))
        : el('div', { class: 'alm-spk' }, d.players.map((p) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: v.speakers.includes(p.id) ? true : null, disabled: edit ? null : true,
          onchange: (e) => { v.speakers = e.target.checked ? [...new Set([...v.speakers, p.id])] : v.speakers.filter((x) => x !== p.id); } }), el('span', {}, p.name))));
    const volOut = el('span', { class: 'num small' }, `${Math.round(v.volume * 100)}%`);
    const vol = el('input', { type: 'range', min: 5, max: 100, step: 5, value: Math.round(v.volume * 100), disabled: edit ? null : true, 'aria-label': T('Speaker volume'), oninput: (e) => { v.volume = Number(e.target.value) / 100; volOut.textContent = `${e.target.value}%`; } });
    const q = v.leakQuiet;
    const qFrom = el('input', { type: 'time', value: q.from, disabled: edit ? null : true, 'aria-label': T('From|time'), onchange: (e) => { q.from = e.target.value; } });
    const qTo = el('input', { type: 'time', value: q.to, disabled: edit ? null : true, 'aria-label': T('To|time'), onchange: (e) => { q.to = e.target.value; } });
    const qOn = el('input', { type: 'checkbox', checked: q.on ? true : null, disabled: edit ? null : true, onchange: (e) => { q.on = e.target.checked; } });
    const save = edit ? el('button', { class: 'btn primary small', onclick: async () => { save.disabled = true; msg.textContent = ''; try { await post('/api/alarms', v, 'PUT'); toast(T('Saved')); } catch (e) { msg.textContent = e.message; msg.style.color = 'var(--bad)'; } save.disabled = false; } }, T('Save')) : null;
    const tryLeak = edit ? el('button', { class: 'btn small', onclick: async () => { try { await post('/api/alarms/leak/test', {}); setTimeout(nudgeCheck, 300); } catch (e) { toast(e.message); } } }, icon('drop', 14), T('Try the leak alarm')) : null;
    const a = d.away || {};
    b.replaceChildren(el('div', { class: 'alm-set' },
      el('section', {}, el('h4', {}, T('Smart speakers')), el('p', { class: 'small muted', style: 'margin:0 0 8px' }, T('Big alerts and the leak alarm play here too. Each speaker goes back to its own volume afterwards.')), spk,
        d.ha && d.players.length ? el('div', { class: 'row', style: 'gap:10px;margin-top:8px' }, el('span', { class: 'small' }, T('Volume')), vol, volOut) : null),
      el('section', {}, el('h4', {}, T('Away mode')), el('p', { class: 'small muted', style: 'margin:0 0 8px' }, T('A switch on Home. While it\'s on, big alerts marked "Keep quiet in Away mode" don\'t show, chime or reach phones. It never quiets a leak.')),
        el('div', { class: 'small' }, a.on ? T('On now') : T('Off'), ' · ', (a.quiets || []).length ? T('Keeps quiet: {list}', { list: a.quiets.map((x) => x.title).join(', ') }) : T('No big alert is set to keep quiet yet.'))),
      el('section', {}, el('h4', {}, T('Water leak alarm')), el('p', { class: 'small muted', style: 'margin:0 0 8px' }, T('When any leak sensor finds water, every screen shows it until someone taps Dismiss, with its own sound (30 seconds, 10 quiet, 30 more), on the speakers too. Phones get the leak alert as always. Away mode never quiets it.')),
        el('label', { class: 'check' }, qOn, el('span', {}, el('b', {}, T('Quiet hours for its sound')), el('span', { class: 'small muted', style: 'display:block' }, T('It still shows on every screen and reaches phones - only the sound stays off.')))),
        el('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, el('span', { class: 'small' }, T('From|time')), qFrom, el('span', { class: 'small' }, T('To|time')), qTo))),
    edit ? el('div', { class: 'row wrap', style: 'gap:8px;margin-top:12px' }, save, tryLeak) : el('p', { class: 'small muted', style: 'margin:10px 0 0' }, d.demo ? T('This is the demo, so you can look at these but not change them.') : T('Only an admin can change these.')), msg);
  } });
