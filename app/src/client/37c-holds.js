/* ---- Holds: "Hold - I took it offline" (40h-holds.js). Admins put a device, camera or network gear that's off on purpose
   on hold - no offline alerts or counts for it - from its alert, its device sheet, or here; it ends by itself when the
   device is back. Never for safety: leak and smoke sensors, locks and alarms can't be held. ---- */
const holdCanEdit = () => !S.status?.demo && (S.me?.signIn === false || (['admin', 'owner'].includes(S.me?.user?.role) && !S.me?.user?.panel));
/** ref: { alert } or { device }, plus name. */
function holdDialog(ref, done) {
  let days = '';
  const msg = el('p', { class: 'small', style: 'min-height:1.2em;margin:6px 0 0' });
  const pick = el('div', { class: 'row wrap', style: 'gap:6px', role: 'radiogroup', 'aria-label': T('For how long') }, [['', T('Until it\'s back')], ['1', T('1 day')], ['7', T('A week')], ['30', T('A month')]].map(([v, l]) => el('button', { type: 'button', role: 'radio', class: `chipbtn${v === days ? ' on' : ''}`, 'aria-checked': String(v === days),
    onclick: (e) => { days = v; for (const b of pick.children) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); } } }, l)));
  const go = el('button', { class: 'btn primary', onclick: async () => {
    go.disabled = true;
    try { await post('/api/holds', { ...(ref.alert ? { alert: ref.alert } : { device: ref.device }), days: days ? Number(days) : null }); m.remove(); toast(T('{name} is on hold', { name: ref.name || T('It') })); WCACHE?.delete?.('/api/alerts'); done?.(); }
    catch (e) { msg.textContent = e.message; msg.style.color = 'var(--bad)'; go.disabled = false; }
  } }, icon('pause', 14), T('Put on hold'));
  const m = modal(el('div', {}, el('p', { style: 'margin-top:0' }, T('Switched off on purpose? While it\'s on hold, CasaTorch won\'t raise offline alerts for it or count it as down, and shows "On hold" instead. The hold ends by itself the first time it\'s back.')),
    el('div', { class: 'field' }, el('span', { class: 'small muted' }, T('For how long')), pick),
    el('p', { class: 'small muted' }, T('Safety alerts - water, smoke, gas, temperature, doors and locks - are never held.')), msg,
    el('div', { class: 'row', style: 'gap:8px;justify-content:flex-end;margin-top:8px' }, el('button', { class: 'btn ghost', onclick: () => m.remove() }, T('Cancel')), go)), { title: T('Hold {name}', { name: ref.name || '' }) });
}
async function holdRelease(h, done) {
  try { await post('/api/holds/release', { key: h.key }); toast(T('Hold ended - {name} counts again', { name: h.name })); WCACHE?.delete?.('/api/alerts'); done?.(); } catch (e) { toast(e.message); }
}
/** The holds as a list (the Alerts page's "Right now"): each with since when, until when, and Release for admins. */
function holdList(list, done) {
  if (!list?.length) return null;
  return el('div', { class: 'hold-list' }, el('div', { class: 'tiny muted hold-h' }, icon('pause', 13), T('On hold - taken offline on purpose')),
    list.map((h) => el('div', { class: 'hold-row' }, el('span', { class: 'hold-ic', 'aria-hidden': 'true' }, icon(h.kind === 'camera' ? 'camera' : h.kind === 'netgear' ? 'wifi' : 'plug', 15)),
      el('div', { class: 'grow', style: 'min-width:0' }, el('b', { class: 'ellipsis', style: 'display:block' }, h.name),
        el('span', { class: 'tiny muted' }, [T('since {when}', { when: fmtWhen(h.at) }), h.until ? T('until {when}', { when: fmtWhen(h.until) }) : T('until it\'s back'), h.waiting ? T('still online') : null].filter(Boolean).join(' · '))),
      holdCanEdit() ? el('button', { class: 'btn small ghost', onclick: () => holdRelease(h, done) }, T('Release')) : null)));
}
