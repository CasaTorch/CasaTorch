/* ---- Settings ---- */
const PRO_FEATURES = [   // [name, what, ships now?] - keep in step with docs/EDITIONS.md and casatorch.com/pro (the code's requirePro checks are the truth)
  ['3D Home', 'Your home as a live, tappable 3D plan - from a LiDAR scan, or drawn in the app.', true], ['Home AI Agent', 'Your Home AI Agent: ask questions about your home; it lines up switches for you to confirm with a tap.', true],
  ['Network monitoring', 'UniFi and Cisco Meraki: every device online or offline and how many are connected; Pi-hole and AdGuard Home: what they block. Alerts when something drops off.', true], ['Cisco Meraki cameras and sensors', 'MV camera pictures and MT sensor readings, through the Meraki connection in Network. MT water and temperature alerts keep working on Basic.', true], ['Server monitor', 'Your NAS, servers and self-hosted apps: up or down, response time and certificates, with an alert when one stops.', true], ['Weekly report', 'Every Monday: energy and what it cost, what stays on all night, alerts and the internet - with tips, written by your own AI if you connect one.', true], ['Smart alerts', 'Doorbell and motion only when nobody\'s home, and critical alerts that repeat until someone taps "Got it". Every alert still reaches you on Basic, and water and smoke alerts repeat there too.', true],
  ['Reminders on phones', 'Your reminders and Household reminders sent to everyone\'s phone, anywhere - Basic shows them on every screen at home.', true], ['App tests for your own websites', 'Test any address, up to 30 tests with alerts (Basic: the built-in apps, up to 8).', true],
  ['Energy history', '2 years of daily energy and cost instead of 7 days, what each metered device used, and this month\'s bill forecast.', true], ['Away from home', 'Secure remote access from your phone - no port forwarding.'], ['Multi-home, theme packs, cloud backup', ''],
];
const AI_PROVIDERS = [['none', 'Not connected'], ['anthropic', 'Claude (Anthropic)'], ['openai', 'OpenAI'], ['ollama', 'Ollama - runs on your own network'], ['compatible', 'Other OpenAI-compatible server (LM Studio, vLLM...)']];
function aiCard(s) {
  const ai = s.ai || {};
  const prov = el('select', {}, AI_PROVIDERS.map(([v, l]) => el('option', { value: v, selected: (ai.provider || 'none') === v }, T(l))));
  const key = el('input', { type: 'password', autocomplete: 'off', placeholder: ai.hasKey ? T('Saved - leave empty to keep it') : T('Paste your API key') });
  const url = el('input', { type: 'url', value: ai.url || '', placeholder: 'http://192.168.1.50:11434' });
  const model = el('select', {}, ai.model ? el('option', { value: ai.model }, ai.model) : el('option', { value: '' }, T('Press "Find models" first')));
  const keyF = el('label', { class: 'field' }, el('span', {}, T('API key')), key), urlF = el('label', { class: 'field' }, el('span', {}, T('Server address')), url);
  const help = el('p', { class: 'small muted' });
  const msg = el('div', { class: 'small' });
  const sync = () => {
    const p = prov.value; keyF.hidden = !['anthropic', 'openai', 'compatible'].includes(p); urlF.hidden = !['ollama', 'compatible'].includes(p);
    help.textContent = { anthropic: T('Get a key at console.anthropic.com > API keys. Anthropic bills you directly for what you use - typically a fraction of a cent per question. Not included in CasaTorch Pro.'), openai: T('Get a key at platform.openai.com > API keys. OpenAI bills you directly for what you use (a ChatGPT Plus subscription does not include API use). Not included in CasaTorch Pro.'), ollama: T('Free and private: install Ollama on a PC or Mac at home, run "ollama pull llama3.1", and enter its address. Nothing leaves your network.'), compatible: T('Any server that speaks the OpenAI API. Enter its base address (ending in /v1).'), none: T('Pick an AI to answer questions about your home.') }[p];
  };
  prov.onchange = () => { model.replaceChildren(el('option', { value: '' }, T('Press "Find models" first'))); sync(); }; sync();
  const find = el('button', { class: 'btn' }, T('Find models'));
  find.onclick = async () => { msg.textContent = T('Checking...'); try { const r = await post('/api/settings/ai/models', { provider: prov.value, apiKey: key.value, url: url.value }); model.replaceChildren(...r.models.map((m) => el('option', { value: m, selected: m === r.suggested }, m))); msg.textContent = T('Found {n} models.', { n: r.models.length }); msg.style.color = 'var(--good)'; } catch (err) { msg.textContent = err.message; msg.style.color = 'var(--bad)'; } };
  const save = el('button', { class: 'btn primary' }, T('Save'));
  save.onclick = async () => { try { await post('/api/settings/ai', { provider: prov.value, model: model.value, apiKey: key.value, url: url.value }, 'PUT'); S.settings = await api('/api/settings'); toast(T('Saved - try the Ask tab')); } catch (err) { msg.textContent = err.message; msg.style.color = 'var(--bad)'; } };
  return el('div', { class: 'card' }, el('h2', {}, icon('spark', 15), T('Home AI Agent'), el('span', { class: 'pill pro' }, 'PRO'), docLink('settings.ai', { icon: true, topic: T('Home AI Agent') })), el('label', { class: 'field' }, el('span', {}, 'AI'), prov), help, keyF, urlF,
    el('label', { class: 'field' }, el('span', {}, T('Model')), model), el('div', { class: 'row wrap' }, find, save), msg);
}

const SITE = 'https://casatorch.com';
function helpCard() {
  const link = (href, label, cls = 'btn') => el('a', { class: cls, href, target: '_blank', rel: 'noopener' }, label);
  const item = (title, text, price, action) => el('div', { style: 'padding:12px 0;border-top:1px solid var(--line)' }, el('div', { class: 'row between' }, el('b', {}, title), price ? el('span', { class: 'pill' }, price) : null), el('div', { class: 'small muted', style: 'margin:4px 0 8px' }, text), action);
  return el('div', { class: 'card' }, el('h2', {}, T('Help & services')),
    el('div', { class: 'row wrap', style: 'margin-bottom:6px' }, link('mailto:support@casatorch.com', T('E-mail support'), 'btn primary'), link(`${SITE}/docs`, T('Guides')), el('button', { class: 'btn', onclick: () => tour() }, icon('spark'), T('Take the tour')), el('button', { class: 'btn', onclick: () => whatsNew(true) }, icon('info'), T('What\'s new'))),   // scrub-ok: the public support address
    item(T('Help'), T('E-mail help from the CasaTorch team - for everyone. Or ask other CasaTorch owners on our Discord.'), T('Included'), link(SOCIALS.find((x) => x[0] === 'Discord')[1], T('Join the Discord'), 'btn small')),
    item(T('Home network design'), T('Wi-Fi, wiring, cameras and sensors planned around your home, from someone with home and business network design experience. A clear, fixed quote first.'), null, link('mailto:sales@casatorch.com?subject=Network%20project%20quote', T('Ask for a quote'), 'btn small')),   // scrub-ok: the public sales address
    item(T('CasaTorch Box'), T('A small box with CasaTorch already on it - for a second home, or a friend. Box Lite or Box, plug it in and go.'), null, link(`${SITE}/box`, T('Order a Box'), 'btn small')),
    item(T('About CasaTorch'), T('Free software under the GNU AGPL-3.0, with no warranty. What it is built on and connects to, and every license.'), null, el('div', { class: 'row wrap', style: 'gap:8px' }, link('/about/licenses', T('Open-source licenses'), 'btn small'), link(`${SITE}/terms`, T('Terms'), 'btn small ghost'), link(`${SITE}/privacy`, T('Privacy'), 'btn small ghost'))),
    item(T('Follow CasaTorch'), T('Videos, tips and news from the team.'), null, el('div', { class: 'socials' }, SOCIALS.map(([name, href, ic]) => el('a', { class: 'btn small ghost social', href, target: '_blank', rel: 'noopener noreferrer' }, ic ? icon(ic, 15) : null, name)))));
}
/* Where CasaTorch is on the web: simple glyphs of our own, never the services' logos. */
const SOCIALS = [['YouTube', 'https://www.youtube.com/channel/UCtc9Epbdrni4ILSavFesXog', 'video'], ['Reddit', 'https://www.reddit.com/user/CasaTorch/', 'chat'], ['X', 'https://x.com/CasaTorch', null],
  ['Discord', 'https://discord.gg/DU5sexJMzu', 'chats'], ['Instagram', 'https://www.instagram.com/casa.torch/', 'camera']];
/* The home's language: saved for everyone, and this screen switches straight away. */
function langPicker() {
  return el('select', { 'aria-label': T('Language'), style: 'max-width:240px', onchange: async (e) => {
    const l = e.target.value;
    if (!S.status?.demo) { try { await post('/api/settings', { lang: l }, 'PUT'); S.settings = { ...S.settings, house: { ...(S.settings?.house || {}), lang: l } }; } catch (err) { toast(err.message, 4000); e.target.value = CasaI18n.lang; return; } }
    await CasaI18n.use(l); drawNav(); drawBanner(); show(current);
  } }, ...Object.entries(CasaI18n.LANGS).map(([k, n]) => el('option', { value: k, selected: k === CasaI18n.lang ? true : null }, n)));
}
function lookCard() {
  const u = { ...S.ui };
  const seg = (key, opts) => { const box = el('div', { class: 'seg' }); const draw = () => box.replaceChildren(...opts.map(([v, l]) => el('button', { class: u[key] === v ? 'on' : null, 'aria-pressed': String(u[key] === v), onclick: async () => { u[key] = v; draw(); await saveUi({ [key]: v }); } }, l))); draw(); return box; };
  const row = (label, ctl, help) => el('div', { style: 'margin:14px 0' }, el('div', { class: 'small muted', style: 'margin-bottom:6px' }, label), ctl, help ? el('div', { class: 'tiny faint', style: 'margin-top:5px' }, help) : null);
  const askTog = el('input', { type: 'checkbox', checked: u.panelAsk !== false, style: 'width:auto', onchange: (e) => saveUi({ panelAsk: e.target.checked }) });
  return el('div', { class: 'card' }, el('h2', {}, T('Status bar and panel mode')),
    row(T('Status bar across the top'), seg('statusBar', [['panel', T('Panel mode')], ['always', T('Always')], ['off', T('Off')]]), T('Shows the time, weather, alerts and everything CasaTorch is connected to.')),
    el('label', { class: 'row small' }, askTog, T('Show the Home AI Agent bar in panel mode (Pro)')),
    el('div', { class: 'row wrap', style: 'margin-top:14px' }, el('button', { class: 'btn', onclick: () => setPanel(true) }, icon('expand'), T('Panel mode on this screen')), el('button', { class: 'btn ghost', onclick: async () => { await post('/api/ui', { reset: true }, 'PUT'); lookSetScreenBg(null); S.ui = await api('/api/ui'); applyUi(); drawNav(); show('settings/appearance'); } }, icon('reset'), T('Reset look'))),
    el('p', { class: 'tiny faint' }, T('Tip: on a wall tablet, open CasaTorch and press "Panel mode on this screen" - the tablet remembers it.')));
}
/* The main bar: which buttons, in what order, what they're called, how big, and where. Saved for every screen; changes show at once. */
function barCard() {
  const tabs = JSON.parse(JSON.stringify(S.ui.tabs || {}));
  let order = navTabs().map((t) => t.id); for (const t of TABS) if (!order.includes(t.id) && t.nav !== false) order.push(t.id);
  let saveT = null;
  const commit = () => { order.forEach((id, i) => { tabs[id] = { ...(tabs[id] || {}), order: i }; }); S.ui = { ...S.ui, tabs }; drawNav(); clearTimeout(saveT); saveT = setTimeout(() => saveUi({ tabs }).catch((e) => toast(e.message)), 400); };
  const list = el('div', { class: 'bar-list', role: 'list' });
  const seg = (key, opts) => { const box = el('div', { class: 'seg' }); const draw = () => box.replaceChildren(...opts.map(([v, l]) => el('button', { class: (S.ui[key] ?? opts[0][0]) === v ? 'on' : null, onclick: async () => { S.ui = { ...S.ui, [key]: v }; applyUi(); drawNav(); draw(); await saveUi({ [key]: v }); } }, l))); draw(); return box; };
  const draw = () => list.replaceChildren(...order.map((id, i) => {
    const t = TABS.find((x) => x.id === id); if (!t) return null; const cur = tabs[id] || {};
    const row = el('div', { class: `mb-row${cur.hidden ? ' off' : ''}`, role: 'listitem', 'data-id': id },
      el('button', { class: 'bar-grip', title: T('Drag to reorder'), 'aria-label': T('Move {tabLabel}', { tabLabel: tabLabel(t) }) }, icon('grip', 16)), icon(t.icon),
      el('input', { value: cur.label || '', placeholder: T(t.label), maxlength: 24, 'aria-label': T('Name for {label}', { label: T(t.label) }), oninput: (e) => { tabs[id] = { ...(tabs[id] || {}), label: e.target.value.trim() || null }; commit(); } }),
      el('button', { class: 'btn small ghost', 'aria-label': T('Move up'), disabled: i === 0 || null, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; commit(); draw(); } }, '↑'),
      el('label', { class: 'switch-row', title: id === 'settings' ? T('Settings always stays in the bar') : T('Show in the bar') }, el('input', { type: 'checkbox', checked: !cur.hidden, disabled: id === 'settings' || null, onchange: (e) => { tabs[id] = { ...(tabs[id] || {}), hidden: !e.target.checked }; commit(); draw(); } }), el('span', { class: 'tiny muted' }, cur.hidden ? T('Hidden') : T('Shown'))));
    row.querySelector('.bar-grip').addEventListener('pointerdown', (e) => {
      e.preventDefault(); row.classList.add('dragging');
      const move = (ev) => { const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.mb-row'); if (!over || over === row || !list.contains(over)) return; const r = over.getBoundingClientRect(); if (ev.clientY > r.top + r.height / 2) over.after(row); else over.before(row); };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); row.classList.remove('dragging'); order = [...list.children].map((n) => n.dataset.id).filter(Boolean); commit(); draw(); };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
    return row;
  }).filter(Boolean));
  draw();
  const rowOf = (label, ctl, help) => el('div', { style: 'margin:12px 0' }, el('div', { class: 'small muted', style: 'margin-bottom:6px' }, label), ctl, help ? el('div', { class: 'tiny faint', style: 'margin-top:5px' }, help) : null);
  return el('div', { class: 'card' }, el('h2', {}, icon('grid', 15), T('Main bar')),
    el('p', { class: 'small muted', style: 'margin-top:0' }, T('Pick, order and rename the main bar\'s buttons. Every screen in the house gets the same bar.')),
    rowOf(T('Size'), seg('navSize', [['s', T('Compact')], ['m', T('Standard')], ['l', T('Large')]])),
    rowOf(T('Labels'), seg('navLabels', [[true, T('Icons and names')], [false, T('Icons only')]])),
    rowOf(T('Where'), seg('nav', [['left', T('Left')], ['right', T('Right')], ['top', T('Top')], ['bottom', T('Bottom')]]), T('On a phone a side bar moves to the bottom, with the first four buttons and More.')),
    list,
    el('div', { class: 'row wrap', style: 'margin-top:12px' }, el('button', { class: 'btn ghost', onclick: async () => { const t2 = {}; for (const [k, v] of Object.entries(tabs)) if (v.label) t2[k] = { label: v.label }; Object.keys(tabs).forEach((k) => delete tabs[k]); Object.assign(tabs, t2); order = TABS.map((t) => t.id); S.ui = { ...S.ui, tabs, navSize: 'm', navLabels: true }; await saveUi({ tabs, navSize: 'm', navLabels: true }); applyUi(); drawNav(); show('settings/appearance'); } }, icon('reset'), T('Default order and size'))));
}
function langCard(s) {
  return el('div', { class: 'card' }, el('h2', {}, T('Language & region')),
    el('label', { class: 'field' }, el('span', {}, T('Language')), langPicker()),
    el('p', { class: 'tiny faint' }, [T('The language CasaTorch uses in this home. Everyone here sees it.'), CasaI18n.lang !== 'en' ? ` ${T('Some screens are still in English.')}` : ''].join('')),
    ...regionRows(s));   // time zone, °F/°C and currency (39d-docs-links.js)
}
/* "America/Los_Angeles" reads as "Los Angeles (America)". */
function tzPretty(z) {
  if (!z) return '-';
  const parts = String(z).split('/').map((x) => x.replace(/_/g, ' '));
  return parts.length > 1 ? `${parts[parts.length - 1]} (${parts[0]})` : parts[0];
}
/* ---- Advanced (admins): how it's running, its log, diagnostics, maintenance ---- */
const bytes = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
const dur = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} d ${h} h` : h ? T('{h} h {m} min', { h, m }) : `${m} min`; };
async function systemCard() {
  const i = await api('/api/system/info').catch(() => null); if (!i) return null;
  const INSTALLS = { 'ha-addon': T('Home Assistant add-on'), docker: 'Docker', deb: T('Linux package'), 'pi-image': T('Raspberry Pi / CasaTorch Box'), windows: 'Windows', macos: 'Mac', script: T('Linux (installer)'), manual: T('From source') };
  const memPct = i.memory.hostTotalMB ? Math.round((1 - i.memory.hostFreeMB / i.memory.hostTotalMB) * 100) : null;
  const diskPct = i.disk?.totalBytes ? Math.round((1 - i.disk.freeBytes / i.disk.totalBytes) * 100) : null;
  const meter = (label, pct, text) => el('div', { class: 'bar-row', style: 'grid-template-columns:110px 1fr auto' }, el('span', { class: 'small' }, label), el('div', { class: 'track' }, el('div', { class: 'fill', style: `width:${Math.max(2, pct ?? 0)}%;${pct > 90 ? 'background:var(--bad)' : pct > 75 ? 'background:var(--warn)' : ''}` })), el('span', { class: 'small muted num' }, text));
  return el('div', { class: 'card' }, el('h2', {}, icon('info', 15), T('This CasaTorch is running')),
    el('dl', { class: 'kv' }, el('dt', {}, T('Version')), el('dd', {}, i.version), el('dt', {}, T('Installed as')), el('dd', {}, INSTALLS[i.install] || i.install), el('dt', {}, T('Running for')), el('dd', {}, dur(i.uptimeSec)), el('dt', {}, T('System')), el('dd', {}, T('{platform} · {cpus} cores · Node {node}', { platform: i.platform, cpus: i.cpus, node: i.node })),
      el('dt', {}, T('Screens open')), el('dd', {}, i.screensOpen ?? '-'), el('dt', {}, T('Live updates')), el('dd', {}, i.liveHomeAssistant ? T('On - Home Assistant sends changes instantly') : T('Every few seconds'))),
    el('div', { class: 'bars', style: 'margin-top:12px' }, meter('CasaTorch', Math.min(100, Math.round(i.memory.rssMB / Math.max(1, i.memory.hostTotalMB) * 100)), `${i.memory.rssMB} MB`), memPct != null ? meter(T('Memory'), memPct, T('{memPct}% of {bytes}', { memPct, bytes: bytes(i.memory.hostTotalMB) })) : null, diskPct != null ? meter(T('Storage'), diskPct, T('{diskPct}% used · data {bytes}', { diskPct, bytes: bytes(i.dataMB) })) : null));
}
async function logCard() {
  const box = el('div', { class: 'logbox', role: 'log', 'aria-live': 'polite' });
  let level = 'all', q = '', timer = null;
  const load = async () => { try { const { lines } = await api(`/api/system/log?level=${level}&q=${encodeURIComponent(q)}`); const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30; box.replaceChildren(...(lines.length ? lines.map((l) => el('div', { class: `logline ${l.level}` }, el('span', { class: 'when' }, fmt(l.at, { hour: 'numeric', minute: '2-digit', second: '2-digit' })), el('span', { class: 'lvl' }, l.level === 'info' ? '' : l.level), el('span', {}, l.text))) : [el('div', { class: 'small muted' }, T('Nothing here.'))])); if (atEnd) box.scrollTop = box.scrollHeight; } catch (e) { box.replaceChildren(el('div', { class: 'small muted' }, e.message)); } };
  const lv = el('div', { class: 'seg seg-mini' }, ...[['all', 'Everything'], ['problems', 'Problems'], ['error', 'Errors']].map(([v, l]) => el('button', { class: v === level ? 'on' : null, onclick: (e) => { level = v; [...lv.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget)); load(); } }, T(l))));
  const search = el('input', { type: 'search', placeholder: T('Search the log'), style: 'max-width:240px', oninput: (e) => { q = e.target.value; clearTimeout(timer); timer = setTimeout(load, 250); } });
  const card = el('div', { class: 'card wide' }, el('h2', {}, icon('log', 15), T('Log')), el('p', { class: 'small muted', style: 'margin-top:0' }, T('The last 600 lines, newest at the bottom. Passwords, keys and tokens are masked.')),
    el('div', { class: 'row wrap', style: 'gap:8px;margin-bottom:8px' }, lv, search, el('button', { class: 'btn small', onclick: load }, icon('reset', 14), T('Refresh')), el('a', { class: 'btn small', href: '/api/system/diagnostics', download: '' }, icon('download', 14), T('Diagnostics file'))), box,
    el('p', { class: 'tiny faint' }, T('The diagnostics file has the version, how it\'s installed, memory, which kinds of things are set up (not their settings) and the log - safe to send to support@casatorch.com.')));   // scrub-ok: the public support address
  load(); const live = setInterval(() => { if (!card.isConnected) return clearInterval(live); if (!document.hidden) load(); }, 5000);
  return card;
}
function maintCard(s, me) {
  const pw = el('input', { type: 'password', placeholder: T('Your CasaTorch password'), autocomplete: 'current-password' });
  const rerun = el('button', { class: 'btn' }, icon('reset', 14), T('Run setup again'));
  rerun.onclick = async () => { try { const r = await post('/api/settings/rerun-setup', { password: pw.value }); location.href = sameOrigin(r.url, '/setup.html'); } catch (err) { toast(err.message); } };
  const restart = el('button', { class: 'btn' }, T('Restart CasaTorch'));
  restart.onclick = async () => { restart.disabled = true; try { const r = await post('/api/system/restart', {}); toast(r.demo ? T('The demo doesn\'t restart.') : T('Restarting - this page reconnects in a few seconds.'), 5000); } catch (e) { toast(e.message, 5000); restart.disabled = false; } };
  return el('div', { class: 'card' }, el('h2', {}, icon('gear', 15), T('Maintenance')),
    el('p', { class: 'small muted', style: 'margin-top:0' }, T('Run setup again to change your town, time zone, devices, calendars, teams or news. Everything else is kept.')),
    s.demo ? null : el('label', { class: 'field' }, el('span', {}, T('Your password')), pw), el('div', { class: 'row wrap' }, rerun, restart),
    el('div', { class: 'row wrap', style: 'margin-top:10px' },
      el('button', { class: 'btn ghost', onclick: async () => { await post('/api/layout', { reset: true }, 'PUT'); toast(T('Home screen reset to the default')); } }, T('Reset the Home screen')),
      el('button', { class: 'btn ghost', onclick: async () => { await post('/api/ui', { reset: true }, 'PUT'); S.ui = await api('/api/ui'); applyUi(); drawNav(); toast(T('Look and main bar reset')); } }, T('Reset look & main bar'))));
}
tab({ id: 'settings', label: 'Settings', icon: 'gear', async render(main, sub) {
  const [s, me] = await Promise.all([api('/api/settings'), api('/api/auth/me').catch(() => null)]); S.settings = s;
  const admin = !me || me.signIn === false || ['admin', 'owner'].includes(me.user?.role);
  const p = s.pro || {};
  const status = p.plan === 'trial' ? T(p.trialDaysLeft === 1 ? 'Pro trial - {n} day left' : 'Pro trial - {n} days left', { n: p.trialDaysLeft })
    : p.pro ? `Pro (${p.plan})${p.email ? ` - ${p.email}` : ''}${p.expires ? T(p.cancelled || p.grace ? ', ends {date}' : ', renews {date}', { date: fmt(p.endsOn || p.expires, { dateStyle: 'medium' }) }) : ''}`
      : p.endedOn ? `Basic - ${T('Pro ended on {date}', { date: fmt(p.endedOn, { dateStyle: 'medium' }) })}` : 'Basic';
  // a fresh word from casatorch.com about the key (a refund or a renewal shows here and in the banner at once)
  if (admin && !s.demo && (p.endedOn || (p.pro && !['trial', 'developer'].includes(p.plan)))) post('/api/license/check', {}).then((r) => { if (r?.pro && (r.pro.pro !== p.pro || r.pro.endedOn !== p.endedOn)) { loadStatus(); if (location.hash.startsWith('#settings')) show('settings'); } }).catch(() => {});
  const key = el('textarea', { rows: 3, placeholder: T('Paste your CasaTorch license key'), spellcheck: 'false', autocomplete: 'off' });
  const saveKey = el('button', { class: 'btn primary' }, T('Save key'));
  saveKey.onclick = async () => { try { await post('/api/license', { key: key.value }); toast(T('Pro is on. Thank you!')); await loadStatus(); show('settings'); } catch (err) { toast(err.message, 4000); } };
  const pro = el('div', { class: 'card', style: 'grid-column:1/-1' }, el('h2', {}, T('CasaTorch Pro')), el('div', { class: 'row between wrap' }, el('b', { style: 'font-size:18px' }, status), el('a', { href: 'https://casatorch.com/pro', target: '_blank', rel: 'noopener' }, p.endedOn ? T('Renew - $5/mo or $49/yr') : T('$5/mo or $49/yr'))),
    el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:4px 18px;margin:12px 0' }, PRO_FEATURES.map(([t, d, now]) => el('div', { style: 'padding:8px 0;border-top:1px solid var(--line)' }, el('b', {}, T(t)), now ? el('span', { class: 'pill good', style: 'margin-left:6px' }, T('ready')) : el('span', { class: 'pill', style: 'margin-left:6px' }, T('coming')), d ? el('div', { class: 'small muted' }, T(d)) : null))),
    el('label', { class: 'field' }, el('span', {}, T('License key')), key), el('div', { class: 'row wrap' }, saveKey, el('span', { class: 'small muted' }, T('or')), el('button', { class: 'btn', onclick: () => claimKey(async () => { await loadStatus(); show('settings'); }) }, T('Get my key by e-mail'))),
    el('p', { class: 'small muted' }, T('Bought Pro? "Get my key by e-mail" sends a code to the address you bought with - no copying keys around.')));

  const hname = el('input', { type: 'text', maxlength: '60', value: s.house?.name || '' });
  const rate = el('input', { type: 'number', step: '0.01', min: '0', value: s.energy?.ratePerKwh ?? '', placeholder: '0.17' });
  const note = el('input', { type: 'text', maxlength: '280', value: s.note || '', placeholder: T('e.g. Plumber coming Thursday 10-12') });
  const saveV = el('button', { class: 'btn' }, T('Save'));
  saveV.onclick = async () => { try { await post('/api/settings', { houseName: hname.value, ratePerKwh: rate.value === '' ? 0 : Number(rate.value), note: note.value }, 'PUT'); toast(T('Saved')); } catch (err) { toast(err.message); } };
  const curSymbol = (c) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: c || 'USD' }).formatToParts(0).find((x) => x.type === 'currency')?.value || '$'; } catch { return '$'; } };
  const everyday = el('div', { class: 'card' }, el('h2', {}, T('Your home')), el('label', { class: 'field' }, el('span', {}, T('Name of your home')), hname), el('label', { class: 'field' }, el('span', {}, T('Electricity price ({cur} per kWh)', { cur: curSymbol(s.energy?.currency) })), rate), el('label', { class: 'field' }, el('span', {}, T('Note on the Home screen')), note), saveV);

  /* Scores and quotes: public sources for personal use; team logos only when the household turns them on (22-sports.js). */
  const logoTog = el('input', { type: 'checkbox', checked: s.sports?.showLogos === true, style: 'width:auto;margin-top:3px' });
  logoTog.onchange = async () => { try { await post('/api/settings', { showLogos: logoTog.checked }, 'PUT'); toast(T('Saved')); } catch (err) { logoTog.checked = !logoTog.checked; toast(err.message); } };
  const espnTog = el('input', { type: 'checkbox', checked: s.sports?.espnCompat !== false, style: 'width:auto;margin-top:3px' });
  espnTog.onchange = async () => { try { await post('/api/settings', { espnCompat: espnTog.checked }, 'PUT'); toast(T('Saved')); } catch (err) { espnTog.checked = !espnTog.checked; toast(err.message); } };
  const scoresCard = el('div', { class: 'card' }, el('h2', {}, T('Scores & stock quotes')),
    el('label', { class: 'row', style: 'gap:10px;align-items:flex-start' }, espnTog, el('span', {}, el('b', {}, T('Use ESPN\'s public scoreboard')), el('div', { class: 'small muted' }, T('ESPN only answers requests that look like a web browser, so CasaTorch asks it that way. Off: no scores.')))),
    el('label', { class: 'row', style: 'gap:10px;align-items:flex-start' }, logoTog, el('span', {}, el('b', {}, T('Show team logos from the scores service')), el('div', { class: 'small muted' }, T('Off: each team shows as its abbreviation in its team colors.')))),
    el('p', { class: 'small muted' }, T('Sports scores and stock quotes come from public sources for personal use and may be delayed. Team names and logos belong to their teams and leagues.')));
  const homeCard = el('div', { class: 'card' }, el('h2', {}, T('Home screen')), el('p', { class: 'small muted', style: 'margin-top:0' }, T('Add, move and resize widgets on the Home screen (Edit layout). Every screen in the house gets the same layout.')),
    el('div', { class: 'row wrap' }, el('a', { class: 'btn primary', href: '#home', onclick: () => setTimeout(() => $('.top .btn.primary')?.click(), 400) }, icon('plus'), T('Add a widget')), el('button', { class: 'btn', onclick: async () => { await post('/api/layout', { reset: true }, 'PUT'); toast(T('Home screen reset')); } }, icon('reset'), T('Reset layout')), el('a', { class: 'btn', href: '#photos' }, T('Manage photos')), el('a', { class: 'btn', href: '#calendar' }, T('Calendar'))));

  /* a list as small chips that wrap whole (a narrow card never breaks "49ers (NFL)" across lines) */
  const kvChips = (list) => el('dd', { class: 'kv-chips' }, ...(list?.length ? list.map((x) => el('span', { class: 'kv-chip' }, x)) : ['-']));
  const c = s.connected || {}, yes = (v) => (v ? (typeof v === 'number' ? `${v}` : T('Connected')) : '-');
  const conn = el('div', { class: 'card' }, el('h2', {}, T('Connected')), el('dl', { class: 'kv' },
    [['Home Assistant', c.homeAssistant], ['Philips Hue', c.hue], ['Shelly devices', c.shelly], ['Cameras', c.cameras], ['YoLink', c.yolink], ['Ring', c.ring]].flatMap(([k, v]) => [el('dt', {}, T(k)), el('dd', {}, yes(v))]),
    el('dt', {}, T('Weather for')), el('dd', {}, s.location?.name || '-'), el('dt', {}, T('Calendars')), kvChips([...(s.calendars || []), 'CasaTorch calendar']), el('dt', {}, T('Teams')), kvChips(s.teams), el('dt', {}, T('News')), kvChips(s.feeds)));

  const pw = el('input', { type: 'password', placeholder: T('Your CasaTorch password'), autocomplete: 'current-password' });
  const rerun = el('button', { class: 'btn' }, T('Run setup again'));
  rerun.onclick = async () => { try { const r = await post('/api/settings/rerun-setup', { password: pw.value }); location.href = sameOrigin(r.url, '/setup.html'); } catch (err) { toast(err.message); } };
  const out = el('button', { class: 'btn ghost' }, T('Sign out'));
  out.onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login.html'; };
  const acct = el('div', { class: 'card' }, el('h2', {}, T('This CasaTorch')), el('dl', { class: 'kv' }, el('dt', {}, T('Version')), el('dd', {}, s.version)),
    el('div', { class: 'row wrap' }, el('a', { class: 'btn', href: '#settings/advanced' }, T('Run setup again…')), out),
    el('p', { class: 'small muted' }, T('CasaTorch {version} · open-source core (AGPL-3.0) · ', { version: s.version }), el('a', { href: 'https://casatorch.com', target: '_blank', rel: 'noopener' }, 'casatorch.com')));
  conn.append(el('div', { class: 'row wrap', style: 'margin-top:12px' }, el('a', { class: 'btn primary', href: '#connect' }, icon('plus', 14), T('Connect more')), el('a', { class: 'btn', href: '#connect' }, T('Manage connections'))));
  /* Sections, like a phone's Settings: a list on the left (the whole page on a phone), one section at a time, and search.
     In five groups (SET_GROUP); the keys never change, so every #settings/<key> link keeps working. */
  const SECTIONS = [
    // Home
    ['general', T('General'), 'home', T('Name, language, energy price'), async () => [await changeSetupCard(s, me), everyday, langCard(s), scoresCard, await famOutsideCard(), acct]],   // changeSetupCard: 39d-docs-links.js   // famOutsideCard: 38-family.js
    ['appearance', T('Look & main bar'), 'palette', T('Themes, colors, main bar'), async () => [setGroup(T('Look')), lookThemesCard(), lookCard(), setGroup(T('Main bar')), barCard(), await famChipsCard(), setGroup(T('Home screen')), homeCard]],   // famChipsCard: 38-family.js
    ['household', T('Household'), 'household', T('Bins, the mail, plants and laundry'), async () => householdCards()],   // 37h-household.js
    ['family', T('Family board'), 'star', T('Chores, stars, lists, meals'), async () => familyCards()],   // 38-family.js
    // Alerts
    ['alerts', T('Alerts'), 'bell', T('Which alerts, how they reach you, quiet hours'), async () => alertRulesCards()],   // 37a-alert-rules.js
    ['phones', T('Phones & alerts'), 'phone', T('The app and alerts on your phones'), async () => [...(await appCards()), await phoneCard()]],
    // Devices
    ['connections', T('Connections & AI'), 'link', T('Home Assistant, brands, AI, remote access'), async () => [setGroup(T('Connections')), conn, setGroup(T('Home AI Agent')), aiCard(s), aiPrivacyCard(s), setGroup(T('Secure access')), await remoteCard(), await localHttpsCard()]],
    ['cameras', T('Cameras'), 'camera', T('New cameras, live video and Frigate'), async () => camerasSettingsCards(me)],   // 24w-camwalls.js
    ['voice', T('Voice assistants'), 'mic', T('Alexa, Google Home, Apple Home and Siri'), async () => voiceCards(), admin],   // 39v-voice.js
    // Security
    ['people', T('People & sign-in'), 'user', T('Accounts, two-step sign-in, activity'), async () => [...await securityCards(), await activityCard()]],   // activityCard: 39s-support.js
    ['devices', T('Devices & sessions'), 'lock', T('Phones and browsers signed in'), async () => devicesCards()],   // 31d-devices.js
    ['safety', T('Safety'), 'shield', T('What CasaTorch never switches'), async () => [await safetyCard()], admin],
    // System
    ['health', T('Health|settings'), 'checkc', T('Checks, fixes and saved copies'), async () => [...await healthCards(s, me), await keyCard(me), await supportHelpCard(s)], admin],   // keyCard: 31k-keys.js; supportHelpCard: 39s-support.js
    ['updates', T('Updates & backup'), 'download', T('Versions, backup, removing CasaTorch'), async () => [await updatesCard(), await updateStatusCard(), await backupCard(s), await removeCard(s)]],   // updateStatusCard: 39s-support.js; removeCard: 30r-remove.js
    ['pro', T('CasaTorch Pro'), 'spark', p.pro ? T('Your plan and license key') : `Basic · ${T('See what Pro adds')}`, async () => [pro]],
    ['help', T('Help'), 'help', T('Guides, the tour, getting help'), async () => [helpCard(), await supportStartAgainCard()]],
    ['advanced', T('Advanced'), 'log', T('Log, diagnostics, maintenance'), async () => [await systemCard(), await logCard(), maintCard(s, me)], admin],
  ].filter((x) => x[5] !== false);
  const built = new Map();
  const isHead = (c) => c?.classList?.contains('set-group');
  /* a heading with no cards under it (one that isn't shown here, like backups in the demo) goes too */
  const cardsOf = async (k) => { if (!built.has(k)) { const l = (await SECTIONS.find((x) => x[0] === k)[4]()).flat().filter(Boolean); built.set(k, l.filter((c, i) => !isHead(c) || (l[i + 1] && !isHead(l[i + 1])))); } return built.get(k); };
  const cur = SECTIONS.some((x) => x[0] === sub) ? sub : null, phone = window.innerWidth <= 900;
  const pick = cur || (phone ? null : 'general');
  const search = el('input', { type: 'search', placeholder: T('Search settings'), 'aria-label': T('Search settings') });
  const nav = el('nav', { class: 'set-nav', 'aria-label': T('Settings sections') }, search, ...SECTIONS.flatMap(([k, label, ic, blurb], i) => [SET_GROUP[k] !== SET_GROUP[SECTIONS[i - 1]?.[0]] ? el('div', { class: 'set-ghead' }, T(SET_GROUP[k])) : null, el('a', { href: `#settings/${k}`, class: `set-link${k === pick ? ' on' : ''}` }, el('span', { class: 'set-ic' }, icon(ic, 18)), el('span', { class: 'grow', style: 'min-width:0' }, el('b', {}, label, newTag(k)), el('small', { class: 'ellipsis' }, blurb)), phone ? icon('chevr', 16) : null)]).filter(Boolean));
  const pane = el('div', { class: 'set-pane' });
  const showSection = async (k) => {
    const [, label, , blurb] = SECTIONS.find((x) => x[0] === k);
    pane.replaceChildren(el('div', { class: 'set-head' }, phone ? el('a', { class: 'btn ghost small', href: '#settings' }, icon('chevl', 14), T('Settings')) : null, el('h2', {}, label, docLink(`settings.${k}`, { icon: true, topic: label })), el('p', { class: 'small muted' }, blurb)), el('div', { class: 'cards' }, el('div', { class: 'card skeleton' })));
    const cards = await cardsOf(k); if (!pane.isConnected) return;
    pane.lastChild.replaceChildren(...cards);
  };
  let st = null;
  search.oninput = () => { clearTimeout(st); st = setTimeout(async () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { if (pick) showSection(pick); else pane.replaceChildren(); main.classList.toggle('set-searching', false); return; }
    main.classList.add('set-searching');
    const hits = [];
    for (const [k, label] of SECTIONS) for (const c of await cardsOf(k)) if (!c.classList.contains('set-group') && c.textContent.toLowerCase().includes(q)) hits.push([label, c]);
    pane.replaceChildren(el('div', { class: 'set-head' }, el('h2', {}, T('Results for "{q}"', { q: search.value.trim() }))), hits.length ? el('div', { class: 'cards' }, ...hits.map(([l, c]) => { c.dataset.section = l; return c; })) : el('p', { class: 'muted' }, T('No setting matches - try another word.')));
  }, 200); };
  main.replaceChildren(el('div', { class: `settings${phone ? (pick ? ' set-detail' : ' set-list') : ''}` }, nav, pane));
  if (pick) await showSection(pick);
  return null;
} });
/* The groups of the Settings list. */
const SET_GROUP = { general: 'Home', appearance: 'Home', household: 'Home', family: 'Home', alerts: 'Alerts', phones: 'Alerts', connections: 'Devices', cameras: 'Devices', voice: 'Devices',
  people: 'Security', devices: 'Security', safety: 'Security', health: 'System', updates: 'System', pro: 'System', help: 'System', advanced: 'System' };
/** A heading between the cards of a long Settings page. */
const setGroup = (text) => el('h3', { class: 'set-group' }, text);
/* Side-rail order */
const TAB_ORDER = ['home', 'alerts', 'controls', 'cameras', 'security', 'calendar', 'photos', 'energy', 'network', 'house3d', 'ask', 'connect', 'settings'];
TABS.sort((a, b) => TAB_ORDER.indexOf(a.id) - TAB_ORDER.indexOf(b.id));
{ const k = TABS.findIndex((t) => t.nav === false); if (k >= 0 && k < TABS.findIndex((t) => t.id === 'home')) TABS.push(...TABS.splice(k, 1)); }   // a page off the bar (the timeline) is never the first page

/* "Get my key by e-mail": the e-mail used to buy Pro gets a 6-digit code; the key is saved here. */
function claimKey(done) {
  const email = el('input', { type: 'email', placeholder: T('you@example.com'), autocomplete: 'email' });
  const code = el('input', { inputmode: 'numeric', maxlength: '6', placeholder: T('6-digit code'), autocomplete: 'one-time-code' });
  const msg = el('p', { class: 'small muted' }, T('Use the e-mail address you bought Pro with.'));
  const stepB = el('div', { hidden: true }, el('label', { class: 'field' }, el('span', {}, T('Code from the e-mail')), code));
  const send = el('button', { class: 'btn primary' }, T('Send me a code'));
  const m = modal(el('div', {}, el('label', { class: 'field' }, el('span', {}, T('E-mail address')), email), stepB, msg, el('div', { class: 'row', style: 'justify-content:flex-end' }, el('button', { class: 'btn ghost', onclick: () => m.remove() }, T('Cancel')), send)), { title: T('Get my Pro key') });
  let sent = false;
  send.onclick = async () => {
    send.disabled = true;
    try {
      if (!sent) { await post('/api/license/claim/start', { email: email.value }); sent = true; stepB.hidden = false; send.textContent = T('Get my key'); msg.textContent = T('If that address bought Pro, a code is on its way - check spam too. It works for 15 minutes.'); setTimeout(() => code.focus(), 50); }
      else { const r = await post('/api/license/claim/finish', { email: email.value, code: code.value }); m.remove(); toast(T('Pro is on ({plan}). Thank you!', { plan: r.plan }), 4000); done?.(r); }
    } catch (err) { msg.textContent = err.message; }
    send.disabled = false;
  };
  setTimeout(() => email.focus(), 50);
}
/* Backup and restore (owner): one encrypted file with everything; restore replaces it all and restarts. */
async function backupCard(s) {
  if (s.demo) return null;
  const me = await api('/api/auth/me').catch(() => null);
  if (me && me.signIn !== false && me.user?.role !== 'owner') return null;
  const pass = el('input', { type: 'password', autocomplete: 'new-password', placeholder: T('At least 10 characters') }), pass2 = el('input', { type: 'password', autocomplete: 'new-password', placeholder: T('Type it again') });
  const media = el('input', { type: 'checkbox', checked: true, style: 'width:auto' });
  const msg = el('p', { class: 'small', style: 'min-height:1.2em' });
  const make = el('button', { class: 'btn primary', onclick: async () => {
    msg.style.color = 'var(--bad)';
    if (pass.value.length < 10) { msg.textContent = T('Pick a passphrase of at least 10 characters.'); return; }
    if (pass.value !== pass2.value) { msg.textContent = T('The two passphrases don\'t match.'); return; }
    make.disabled = true; msg.style.color = ''; msg.textContent = T('Making your backup - this can take a minute with photos and 3D scans...');
    try {
      const r = await fetch('/api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passphrase: pass.value, media: media.checked }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The backup couldn\'t be made.');
      const blob = await r.blob(), a = el('a', { href: URL.createObjectURL(blob), download: (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'casatorch-backup.ctbk' });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      pass.value = pass2.value = ''; msg.style.color = 'var(--good)';
      msg.textContent = r.headers.get('X-CasaTorch-Backup-Checked') ? T('Backup saved and checked: it opens with your passphrase ({n} MB). Keep the passphrase somewhere safe - without it the file can\'t be opened.', { n: (blob.size / 1048576).toFixed(1) }) : T('Backup saved ({n} MB). Keep the passphrase somewhere safe - without it the file can\'t be opened.', { n: (blob.size / 1048576).toFixed(1) });
    } catch (e) { msg.style.color = 'var(--bad)'; msg.textContent = e.message; }
    make.disabled = false;
  } }, T('Download backup'));
  const restore = el('button', { class: 'btn', onclick: () => restoreModal('/api/restore') }, T('Restore from a backup'));
  const check = el('button', { class: 'btn', onclick: () => backupCheckModal() }, icon('shield', 14), T('Check a backup file'));
  return el('div', { class: 'card' }, el('h2', {}, T('Backup')),
    el('p', { class: 'small muted' }, T('One file with your settings and connections, sign-ins, calendar, floor plans, history and photos - to keep safe, or to move CasaTorch to new hardware. It\'s encrypted with a passphrase you pick; CasaTorch doesn\'t keep the passphrase.')),
    el('label', { class: 'field' }, el('span', {}, T('Passphrase')), pass), el('label', { class: 'field' }, el('span', {}, T('Passphrase again')), pass2),
    el('label', { class: 'row small', style: 'gap:8px;margin:6px 0 10px' }, media, T('Include photos and 3D scans (larger file)')),
    msg, el('div', { class: 'row wrap' }, make, restore, check));
}
/* Check a backup file: does it open with this passphrase, and is all of it there? Nothing on this CasaTorch changes. */
function backupCheckModal() {
  const file = el('input', { type: 'file', accept: '.ctbk,application/octet-stream' }), pass = el('input', { type: 'password', autocomplete: 'off' });
  const msg = el('p', { class: 'small', role: 'status', 'aria-live': 'polite', style: 'min-height:1.2em' }), out = el('div');
  const go = el('button', { class: 'btn primary', onclick: async () => {
    const f = file.files?.[0]; msg.style.color = 'var(--bad)'; out.replaceChildren();
    if (!f) { msg.textContent = T('Choose the backup file.'); return; }
    if (!pass.value) { msg.textContent = T('Enter the passphrase.'); return; }
    go.disabled = true; msg.style.color = ''; msg.textContent = T('Checking the backup...');
    try {
      const r = await fetch('/api/backup/verify', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Backup-Passphrase': encodeURIComponent(pass.value) }, body: f });
      const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.error || T('This backup can\'t be restored.'));
      msg.style.color = 'var(--good)'; msg.textContent = T('This backup is complete and opens with this passphrase.');
      const yes = (v) => (v ? T('Yes') : T('No'));
      const rows = [[T('Made'), j.madeAt ? new Date(j.madeAt).toLocaleString() : null], [T('Size'), T('{n} files, {mb} MB', { n: j.files, mb: (j.bytes / 1048576).toFixed(1) })],
        [T('Settings and connections'), yes(j.settings && j.key)], [T('Sign-ins'), yes(j.signIns)], [T('History'), yes(j.history)], [T('Photos'), String(j.photos)], [T('Floor plans and 3D scans'), String(j.plans)], [T('Secure address at home'), yes(j.secureAddress)]];
      out.replaceChildren(el('dl', { class: 'kv small' }, rows.filter(([, v]) => v != null).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])));
    } catch (e) { msg.style.color = 'var(--bad)'; msg.textContent = e.message; }
    go.disabled = false;
  } }, T('Check'));
  modal(el('div', {}, el('p', { class: 'small muted' }, T('Opens the backup with its passphrase to make sure it can be restored. Nothing changes here, and the file isn\'t kept.')),
    el('label', { class: 'field' }, el('span', {}, T('Backup file (.ctbk)')), file), el('label', { class: 'field' }, el('span', {}, T('Passphrase')), pass), msg, out,
    el('div', { class: 'row', style: 'justify-content:flex-end' }, go)), { title: T('Check a backup file') });
}
/* Used by Settings (owner) and by setup on a fresh install. */
function restoreModal(url) {
  const file = el('input', { type: 'file', accept: '.ctbk,application/octet-stream' }), pass = el('input', { type: 'password', autocomplete: 'off' });
  const msg = el('p', { class: 'small', style: 'min-height:1.2em' });
  const go = el('button', { class: 'btn primary', onclick: async () => {
    const f = file.files?.[0]; msg.style.color = 'var(--bad)';
    if (!f) { msg.textContent = T('Choose the backup file.'); return; }
    if (!pass.value) { msg.textContent = T('Enter the passphrase.'); return; }
    go.disabled = true; msg.style.color = ''; msg.textContent = T('Checking and restoring...');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Backup-Passphrase': encodeURIComponent(pass.value) }, body: f });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Couldn\'t restore.');
      m.querySelector('.box').replaceChildren(el('h3', {}, T('Restored')), el('p', {}, j.restart === 'manual' ? T('Start CasaTorch again, then sign in with the accounts from the backup.') : T('CasaTorch is restarting. This page reloads in a few seconds - sign in with the accounts from the backup.')));
      if (j.restart !== 'manual') setTimeout(() => { location.href = '/'; }, 8000);
    } catch (e) { msg.style.color = 'var(--bad)'; msg.textContent = e.message; go.disabled = false; }
  } }, T('Restore'));
  const m = modal(el('div', {}, el('p', { class: 'small' }, el('b', {}, T('This replaces everything on this CasaTorch')), T(' with what\'s in the backup. The current data is kept in a folder named ".before-restore" in case you need it.')),
    el('label', { class: 'field' }, el('span', {}, T('Backup file (.ctbk)')), file), el('label', { class: 'field' }, el('span', {}, T('Passphrase')), pass), msg,
    el('div', { class: 'row', style: 'justify-content:flex-end' }, go)), { title: T('Restore from a backup') });
}
/* Updates: the version, what's newest, and the two switches. */
async function updatesCard() {
  const [u, f] = await Promise.all([api('/api/updates').catch(() => null), api('/api/find').catch(() => null)]);
  if (!u) return el('div');
  const INSTALLS = { 'ha-addon': T('Home Assistant add-on'), docker: 'Docker', deb: T('Linux package'), 'pi-image': T('Raspberry Pi / CasaTorch Box'), windows: 'Windows', macos: 'Mac', script: T('Linux (installer)'), manual: T('From source') };
  const sw = (label, on, onchange, hint) => el('label', { class: 'field check', style: 'display:flex;gap:10px;align-items:flex-start' }, el('input', { type: 'checkbox', checked: on, onchange, style: 'width:auto;margin-top:4px' }), el('span', {}, label, hint ? el('span', { class: 'small muted', style: 'display:block' }, hint) : null));
  const save = async (body) => { try { await post('/api/updates', body); toast(T('Saved')); } catch (err) { toast(err.message); } };
  const checkBtn = el('button', { class: 'btn' }, T('Check now'));
  checkBtn.onclick = async () => { checkBtn.disabled = true; try { S.updates = await post('/api/updates', { checkNow: true }); drawBanner(); show('settings'); } catch (err) { toast(err.message); } checkBtn.disabled = false; };
  return el('div', { class: 'card' }, el('h2', {}, T('Updates')),
    el('dl', { class: 'kv' }, el('dt', {}, T('This version')), el('dd', {}, u.version), el('dt', {}, T('Installed as')), el('dd', {}, INSTALLS[u.install] || u.install), el('dt', {}, T('Newest')), el('dd', {}, u.latest ? `${u.latest}${u.available ? T(' - available') : T(' - you have it')}` : !u.check ? T('not checking') : u.error ? T('could not check right now') : u.checked ? '-' : T('checks within a few minutes of starting'))),
    u.available ? el('p', { class: 'small' }, T(u.how), ' ', el('a', { href: safeHref(u.download), target: '_blank', rel: 'noopener' }, T('Downloads'))) : null,
    sw(T('Check for updates once a day'), u.check, (e) => save({ check: e.target.checked }), T('Sends only the version number to casatorch.com.')),
    u.canAuto ? sw(T('Install updates automatically overnight'), u.auto, (e) => save({ auto: e.target.checked })) : null,
    f ? sw(T('Open this CasaTorch from casatorch.com/home'), f.announce, async (e) => { try { await post('/api/find', { announce: e.target.checked }); toast(T('Saved')); } catch (err) { toast(err.message); } }, T('Shares only its home-network address{x}, and only with browsers on your own internet connection.', { x: f.address ? ` (${f.address})` : '' })) : null,
    el('div', { class: 'row wrap' }, checkBtn));
}

/* ---- Health (admins): CasaTorch checks itself - green, amber or red, with a Fix it button where it can fix it (79-doctor.js) ---- */
const HEALTH_COLOR = { ok: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', off: 'var(--faint)' };
const HEALTH_WORD = { ok: 'OK', warn: 'Needs a look', bad: 'Not working', off: 'Not checked' };
const HEALTH_GROUPS = [['system', 'This device'], ['connections', 'Connections'], ['safety', 'Keeping safe']];
const SNAP_REASON = (r) => ({ start: 'When CasaTorch started', auto: 'Automatic copy', 'before-setup-change': 'Before a setup change', 'after-setup': 'Right after setup', 'saved-by-you': 'Saved by you', 'before-putting-back': 'Before an older copy was put back' }[r] || (/^before-\d/.test(r) ? T('Before version {version}', { version: r.slice(7).replace(/-/g, '.') }) : r.replace(/-/g, ' ')));
async function healthCards(s, me, fresh = false) {
  const wrap = el('div', { style: 'display:contents' });
  const draw = async (f) => {
    let d; try { d = await api(`/api/doctor${f ? '?fresh=1' : ''}`); } catch (e) { wrap.replaceChildren(el('div', { class: 'card' }, el('p', { class: 'muted' }, e.message))); return; }
    const owner = !me || me.signIn === false || me.user?.role === 'owner';
    const bad = d.checks.filter((c) => c.status === 'bad'), warn = d.checks.filter((c) => c.status === 'warn');
    const worst = bad.length ? 'bad' : warn.length ? 'warn' : 'ok';
    const again = el('button', { class: 'btn small', onclick: async () => { again.disabled = true; again.textContent = T('Checking…'); await draw(true); } }, icon('reset', 14), T('Check again'));
    const summary = el('div', { class: 'card', style: 'grid-column:1/-1' },
      el('div', { class: 'row between wrap', style: 'gap:12px' },
        el('div', { class: 'row', style: 'gap:12px' }, el('span', { 'aria-hidden': 'true', style: `width:14px;height:14px;border-radius:50%;flex:none;background:${HEALTH_COLOR[worst]};box-shadow:0 0 0 5px color-mix(in srgb, ${HEALTH_COLOR[worst]} 22%, transparent)` }),
          el('div', {}, el('b', { style: 'font-size:18px' }, worst === 'ok' ? T('Everything is working') : bad.length + warn.length === 1 ? T('1 thing needs a look') : T('{n} things need a look', { n: bad.length + warn.length })),
            el('div', { class: 'small muted' }, d.at ? T('Checked {when} · CasaTorch checks every 15 minutes and tells you if something breaks.', { when: ago(d.at) }) : '', ' ', docLink('health', { label: 'What each check means' })))),
        again));
    const fixBtn = (c) => {
      const f = c.fix; if (!f) return null;
      const b = el('button', { class: `btn small${c.status === 'bad' ? ' primary' : ''}` }, T(f.label));
      b.onclick = async () => {
        if (f.action === 'link') { location.hash = f.href; return; }
        if (f.action === 'history') { wrap.querySelector('#sethist')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); return; }
        if (f.action === 'reconnect') return reconnectModal(f.href, s);
        if (f.action === 'restore' && !confirm(T('Put back this saved copy of your settings? Your current settings are saved first, so you can switch back.'))) return;
        b.disabled = true; const label = b.textContent; b.textContent = T('Working…');
        try { const r = await post('/api/doctor/fix', { action: f.action, id: f.id }); toast(TM(r.message || 'Done', r.msg, r.vars), 4500); if (r.restarting) { setTimeout(() => location.reload(), 9000); return; } await draw(false); }
        catch (e) { toast(e.message, 5000); b.disabled = false; b.textContent = label; }
      };
      return b;
    };
    const row = (c) => el('div', { class: 'health-row', style: 'display:flex;gap:12px;align-items:flex-start;padding:11px 0;border-top:1px solid var(--line)' },
      el('span', { role: 'img', title: T(HEALTH_WORD[c.status]), 'aria-label': T(HEALTH_WORD[c.status]), style: `width:10px;height:10px;border-radius:50%;flex:none;margin-top:6px;background:${HEALTH_COLOR[c.status]}` }),
      el('div', { class: 'grow' }, el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, el('b', {}, T(c.title)), c.status !== 'ok' ? el('span', { class: `pill ${c.status === 'bad' ? 'bad' : c.status === 'warn' ? 'warn' : ''}` }, T(HEALTH_WORD[c.status])) : null),
        el('div', { class: 'small muted', style: 'margin-top:2px' }, TM(c.detail, c.msg, c.vars)),
        c.parts?.length ? el('div', { class: 'tiny muted', style: 'margin-top:4px' }, `${T('CasaTorch uses')}: ${c.parts.map((p) => `${T(p.label)} ${p.size}`).join(' · ')}`) : null, c.why && c.status !== 'ok' ? el('div', { class: 'small', style: 'margin-top:4px' }, c.whyMsg ? TM(c.why, c.whyMsg, c.whyVars) : T(c.why)) : null, ['warn', 'bad'].includes(c.status) ? el('div', { class: 'health-doc' }, docLink(`health.${c.id}`) || docLink('health.fix')) : null),
      c.status === 'ok' && c.fix?.action !== 'check-updates' ? null : fixBtn(c));
    const cards = HEALTH_GROUPS.map(([g, title]) => { const list = d.checks.filter((c) => c.group === g); return list.length ? el('div', { class: 'card' }, el('h2', {}, T(title)), ...list.map(row)) : null; });
    const healed = d.healed?.length ? el('div', { class: 'card' }, el('h2', {}, icon('checkc', 15), T('Fixed by itself')), el('p', { class: 'small muted', style: 'margin-top:0' }, T('What CasaTorch noticed and fixed on its own since it last started.')),
      ...d.healed.map((h) => el('div', { style: 'padding:9px 0;border-top:1px solid var(--line)' }, el('div', { class: 'small' }, T(h.detail)), el('div', { class: 'tiny faint' }, fmtWhen(h.at))))) : null;
    const save = el('button', { class: 'btn small' }, icon('plus', 14), T('Save a copy now'));
    save.onclick = async () => { save.disabled = true; try { const r = await post('/api/doctor/fix', { action: 'snapshot' }); toast(T(r.message)); await draw(false); } catch (e) { toast(e.message, 4000); save.disabled = false; } };
    const hist = el('div', { class: 'card', id: 'sethist' }, el('h2', {}, icon('reset', 15), T('Settings history')),
      el('p', { class: 'small muted', style: 'margin-top:0' }, T('CasaTorch saves a copy of your settings and sign-ins when they change, and before setup or updates. If something goes wrong, put one back.')),
      ...(d.history.length ? d.history.map((h, k) => el('div', { class: 'row between', style: 'padding:9px 0;border-top:1px solid var(--line);gap:10px' },
        el('div', { class: 'grow' }, el('div', { class: 'small' }, fmtWhen(h.at)), el('div', { class: 'tiny muted' }, T(SNAP_REASON(h.reason)), k === 0 ? ` · ${T('newest')}` : '')),
        owner && k > 0 && !d.demo ? fixBtn({ status: 'warn', fix: { action: 'restore', id: h.id, label: T('Put back') } }) : null)) : [el('p', { class: 'small muted' }, T('No copies yet.'))]),
      el('div', { class: 'row wrap', style: 'margin-top:10px' }, d.demo ? null : save));
    wrap.replaceChildren(...[summary, securityScoreCard(d.security), ...cards, healed, hist].filter(Boolean));   // 31k-keys.js
  };
  await draw(fresh);
  return [wrap];
}
/* "Sign in again" for a connection: the same password check as Run setup again, then setup opens at exactly that item. */
function reconnectModal(href, s) {
  const go = () => { location.href = sameOrigin(href, '/setup.html'); };
  if (s?.demo) { toast(T('The demo doesn\'t change anything.')); return; }
  const pw = el('input', { type: 'password', autocomplete: 'current-password', placeholder: T('Your CasaTorch password') });
  const msg = el('p', { class: 'small', style: 'min-height:1.2em;color:var(--bad)' });
  const okBtn = el('button', { class: 'btn primary' }, T('Continue'));
  okBtn.onclick = async () => { okBtn.disabled = true; try { await post('/api/settings/rerun-setup', { password: pw.value }); go(); } catch (e) { msg.textContent = e.message; okBtn.disabled = false; } };
  pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') okBtn.click(); });
  modal(el('div', {}, el('p', { class: 'small muted', style: 'margin-top:0' }, T('Type your CasaTorch password to change a connection. Only that step opens.')), el('label', { class: 'field' }, el('span', {}, T('Your password')), pw), msg, el('div', { class: 'row', style: 'justify-content:flex-end' }, okBtn)), { title: T('Sign in again') });
  setTimeout(() => pw.focus(), 50);
}
