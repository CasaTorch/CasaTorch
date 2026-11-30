/* ======================================================================
 * Team pages and the AP Top 25 (the Scores drawer, 13s-sports.js).
 *   /api/w/teampage?league&id   any team in a league CasaTorch knows: who it is (record, standing, where it plays),
 *                               its whole season (results, and what's next with the time and channel), its headlines
 *   /api/w/rankings?league      college football and men's college basketball: the AP Top 25
 * The same scores service as the Scores tile (ESPN's public JSON, the request rules in 06-util.js: config.sports.
 * espnCompat), cached here: a team 20 minutes, its headlines 15, the poll 30. The league is one of LEAGUES and the
 * team an id of digits, so nothing typed becomes a host or a path. Only the fields shown are passed on, as plain text
 * and numbers; headlines are a title, a date and a link to the article on espn.com (no article text, no pictures);
 * team logos only when the household turned them on (withLogo).
 * ====================================================================== */
const SPORTS_TEAM_TTL = 20 * 60_000, SPORTS_NEWS_TTL = 15 * 60_000, SPORTS_POLL_TTL = 30 * 60_000;
const RANKED_LEAGUES = new Set(['ncaaf', 'ncaab']);
/** Plain text from ESPN: no markup or entities, no control characters, one line, at most n characters. Pure. */
function spText(v, n = 120) {
  if (v == null || (typeof v !== 'string' && typeof v !== 'number')) return null;
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
  let s = String(v).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? (() => { const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; })() : ENT[e.toLowerCase()] ?? m))
    .replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > n) s = `${s.slice(0, n - 1).trimEnd()}…`;
  return s || null;
}
const spNum = (v) => { const n = Number(v && typeof v === 'object' ? v.value ?? v.displayValue : v); return Number.isFinite(n) ? n : null; };
const spColor = (c) => (/^[0-9a-f]{6}$/i.test(String(c || '')) ? `#${String(c).toLowerCase()}` : null);
/** A link to an article: https on espn.com only (anything else is dropped). */
function spLink(u) {
  let x; try { x = new URL(String(u || '').trim()); } catch { return null; }
  if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443')) return null;
  return /(^|\.)espn\.com$/i.test(x.hostname) ? x.toString() : null;
}
const spLogo = (t) => { const l = (Array.isArray(t?.logos) ? t.logos : []).find((x) => !(x?.rel || []).includes('dark')) || t?.logos?.[0]; const u = l?.href || t?.logo; return typeof u === 'string' && /^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(u) ? u : null; };

/** /teams/{id} -> who the team is. Pure. */
function teamInfoView(j) {
  const t = j?.team; if (!t || typeof t !== 'object') return null;
  const recs = (Array.isArray(t.record?.items) ? t.record.items : []).slice(0, 4).map((r) => ({ type: spText(r?.type, 20), label: spText(r?.description, 40), summary: spText(r?.summary, 20) })).filter((r) => r.summary);
  const v = t.franchise?.venue || t.venue || null, ad = v?.address || {};
  return { id: spText(t.id, 12), name: spText(t.displayName, 80), short: spText(t.shortDisplayName, 40), abbr: spText(t.abbreviation, 8), location: spText(t.location, 60), nickname: spText(t.name, 60),
    color: spColor(t.color), logo: spLogo(t), record: recs.find((r) => r.type === 'total')?.summary || recs[0]?.summary || null, records: recs, standing: spText(t.standingSummary, 80),
    rank: (() => { const r = spNum(t.rank); return r >= 1 && r <= 25 ? r : null; })(),
    venue: v ? { name: spText(v.fullName, 80), city: [spText(ad.city, 40), spText(ad.state, 20)].filter(Boolean).join(', ') || null, indoor: typeof v.indoor === 'boolean' ? v.indoor : null } : null };
}
/** /teams/{id}/schedule -> the whole season from this team's side, oldest first, with W/L/T once played. Pure. */
function teamSeasonView(j, league, teamId) {
  const id = String(teamId || ''), games = [];
  for (const ev of Array.isArray(j?.events) ? j.events : []) {
    const g = gameView(ev, league); if (!g || !Number.isFinite(Date.parse(g.start))) continue;
    const c = ev.competitions?.[0] || {}, side = teamSide(g, id); if (!side.mine) continue;
    const st = c.status?.type || ev.status?.type || {};
    games.push({ id: g.id, league, start: g.start, state: g.state, detail: spText(g.detail, 40), mine: side.mine, opp: { ...side.opp, id: g[side.mine === 'home' ? 'away' : 'home'].id },
      us: g.state === 'pre' ? null : g[side.mine].score ?? null, them: g.state === 'pre' ? null : g[side.mine === 'home' ? 'away' : 'home'].score ?? null, result: side.result,
      tbd: c.timeValid === false || ev.timeValid === false, canceled: /cancel|postpon/i.test(String(st.name || st.description || '')), tv: spText(g.broadcast, 24), venue: spText(g.venue, 80),
      week: spText(ev.week?.text, 30), neutral: c.neutralSite === true });
  }
  games.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const tally = { W: 0, L: 0, T: 0 }; for (const g of games) if (g.result) tally[g.result]++;
  return { season: spNum(j?.season?.year) || spNum(j?.requestedSeason?.year), seasonType: spText(j?.requestedSeason?.type?.name || j?.season?.name, 30), games: games.slice(0, 120), tally };
}
/** /news?team={id} -> headlines: a title, a date and a link to espn.com - never the article. Pure. */
function teamNewsView(j, max = 10) {
  const out = [];
  for (const a of Array.isArray(j?.articles) ? j.articles : []) {
    const title = spText(a?.headline || a?.title, 160), link = spLink(a?.links?.web?.href) || spLink(a?.links?.mobile?.href);
    if (!title || !link) continue;
    const at = Date.parse(a.published || a.lastModified);
    out.push({ title, link, published: Number.isFinite(at) ? new Date(at).toISOString() : null, video: /media|video/i.test(String(a.type || '')) });
    if (out.length >= max) break;
  }
  return out;
}
/** /rankings -> the AP Top 25 (ESPN lists several polls; the AP one is picked by its type or name). Pure. */
function apPollView(j) {
  const polls = Array.isArray(j?.rankings) ? j.rankings : [];
  const ap = polls.find((p) => String(p?.type || '').toLowerCase() === 'ap') || polls.find((p) => /\bAP\b/.test(`${p?.name || ''} ${p?.shortName || ''}`));
  if (!ap) return { poll: null, polls: polls.map((p) => spText(p?.name, 40)).filter(Boolean) };
  const ranks = [];
  for (const r of Array.isArray(ap.ranks) ? ap.ranks : []) {
    const cur = spNum(r?.current); if (!cur || cur < 1 || cur > 25) continue;
    const prev = spNum(r?.previous), t = r.team || {}, was = prev >= 1 && prev <= 25 ? prev : null;
    ranks.push({ rank: cur, prev: was, move: was ? was - cur : null, points: spNum(r.points), firstVotes: spNum(r.firstPlaceVotes) || 0, record: spText(r.recordSummary, 16),
      team: { id: spText(t.id, 12), name: spText(t.location || t.nickname || t.name, 60), nickname: spText(t.name, 40), abbr: spText(t.abbreviation, 8), color: spColor(t.color), logo: spLogo(t) } });
  }
  ranks.sort((a, b) => a.rank - b.rank);
  const others = (Array.isArray(ap.others) ? ap.others : []).map((r) => ({ id: spText(r?.team?.id, 12), name: spText(r?.team?.location || r?.team?.nickname || r?.team?.name, 60), points: spNum(r?.points) })).filter((r) => r.name).slice(0, 30);
  const d = Date.parse(ap.date);
  return { poll: { name: spText(ap.name, 40) || 'AP Top 25', week: spText(ap.occurrence?.displayValue, 30), date: Number.isFinite(d) ? new Date(d).toISOString() : null, ranks: ranks.slice(0, 25), others }, polls: polls.map((p) => spText(p?.name, 40)).filter(Boolean) };
}

async function sportsTeamPage(league, id) {
  const L = Object.hasOwn(LEAGUES, league) ? LEAGUES[league] : null; if (!L) throw new Error('unknown league');
  const base = `${ESPN}/${L.path}/teams/${id}`;
  const [info, sch, news] = await Promise.allSettled([
    cached(`tinfo:${league}:${id}`, SPORTS_TEAM_TTL, async () => (await getJSON(base).catch((err) => { throw sportsErr(err); }))),
    cached(`sched:${league}:${id}`, 3 * 3600_000, async () => (await getJSON(`${base}/schedule`).catch((err) => { throw sportsErr(err); }))),
    cached(`tnews:${league}:${id}`, SPORTS_NEWS_TTL, async () => (await getJSON(`${ESPN}/${L.path}/news?team=${id}&limit=12`).catch((err) => { throw sportsErr(err); }))),
  ]);
  const team = info.status === 'fulfilled' ? teamInfoView(info.value) : null;
  const season = sch.status === 'fulfilled' ? teamSeasonView(sch.value, league, id) : null;
  if (!team && !season) return { error: SPORTS_DOWN };
  return { league, leagueName: L.name, ranked: RANKED_LEAGUES.has(league), team: team ? withLogo(team) : { id, name: spText(sch.value?.team?.displayName, 80) }, season,
    news: news.status === 'fulfilled' ? teamNewsView(news.value) : null, newsError: news.status === 'fulfilled' ? null : SPORTS_DOWN, credit: 'Scores: ESPN · public source, personal use', at: new Date().toISOString() };
}
async function sportsRankings(league) {
  const L = LEAGUES[league]; if (!L || !RANKED_LEAGUES.has(league)) throw new Error('no poll for this league');
  const r = await cached(`poll:${league}`, SPORTS_POLL_TTL, async () => apPollView(await getJSON(`${ESPN}/${L.path}/rankings`).catch((err) => { throw sportsErr(err); })));
  if (!r.poll) return { error: 'No AP poll this week.' };
  return { league, leagueName: L.name, ...r, poll: { ...r.poll, ranks: r.poll.ranks.map((x) => ({ ...x, team: withLogo(x.team) })) }, credit: 'Scores: ESPN · public source, personal use', at: new Date().toISOString() };
}

/* ---- the demo: made-up pages and a made-up poll ---- */
function demoTeamPage(league, id) {
  const m = demoTeamMore(league);
  const all = [...(m.last || []).slice().reverse(), ...(m.live ? [m.live] : []), ...(m.next || [])];
  const me = m.team || {}, mine = String(me.id) === String(id);
  const st = m.standings?.groups?.flatMap((g) => g.rows).find((r) => r.id === String(id));
  const team = mine ? me : st ? { id: st.id, name: st.name, short: st.name, abbr: st.abbr, color: st.color, record: `${st.cells[0]}-${st.cells[1]}`, standing: null } : { id, name: 'Team', abbr: 'TM' };
  /* another team's page: the same made-up games seen from the other side - against the demo's own team */
  const flip = { W: 'L', L: 'W', T: 'T' }, other = (g) => (g.mine === 'home' ? 'away' : 'home');
  const games = all.map((g) => (mine
    ? { id: g.id, league, start: g.start, state: g.state, detail: g.detail || '', mine: g.mine, opp: { ...g.opp, id: null }, us: g.state === 'pre' ? null : g[g.mine]?.score ?? null, them: g.state === 'pre' ? null : g[other(g)]?.score ?? null, result: g.result }
    : { id: g.id, league, start: g.start, state: g.state, detail: g.detail || '', mine: other(g), opp: { name: me.name, abbr: me.abbr, color: me.color, id: me.id }, us: g.state === 'pre' ? null : g[other(g)]?.score ?? null, them: g.state === 'pre' ? null : g[g.mine]?.score ?? null, result: g.result ? flip[g.result] : null }))
    .map((g) => ({ ...g, tv: null, venue: null, week: null, neutral: false, tbd: false, canceled: false }));
  return { league, leagueName: LEAGUES[league]?.name, ranked: RANKED_LEAGUES.has(league), demo: true, credit: 'Sample scores in the demo', at: new Date().toISOString(),
    team: { ...team, location: null, venue: { name: 'Home Stadium', city: 'Springfield', indoor: false }, records: team.record ? [{ type: 'total', label: 'Overall', summary: team.record }, { type: 'home', label: 'Home', summary: '3-0' }, { type: 'road', label: 'Road', summary: '2-1' }] : [] },
    season: { season: new Date().getFullYear(), seasonType: 'Regular Season', games, tally: { W: games.filter((g) => g.result === 'W').length, L: games.filter((g) => g.result === 'L').length, T: 0 } },
    news: [{ title: 'Sample headline: a big win at home', link: 'https://www.espn.com/', published: new Date(Date.now() - 3600_000).toISOString(), video: false }, { title: 'Sample headline: injury report before the weekend', link: 'https://www.espn.com/', published: new Date(Date.now() - 86400_000).toISOString(), video: false }], newsError: null };
}
const DEMO_POLL = ['Ohio State', 'Texas', 'Georgia', 'Oregon', 'Penn State', 'Notre Dame', 'Miami', 'Alabama', 'Ole Miss', 'Tennessee', 'LSU', 'Texas A&M', 'Michigan', 'Indiana', 'BYU', 'Clemson', 'Missouri', 'Utah', 'USC', 'Iowa State', 'Kansas State', 'Louisville', 'Boise State', 'Florida State', 'SMU'];
function demoRankings(league) {
  const ranks = DEMO_POLL.map((name, i) => ({ rank: i + 1, prev: i === 4 ? 7 : i === 6 ? 5 : i === 24 ? null : i + 1, move: i === 4 ? 2 : i === 6 ? -2 : i === 24 ? null : 0, points: Math.round(1550 - i * 58), firstVotes: i === 0 ? 48 : i === 1 ? 11 : i === 2 ? 3 : 0,
    record: `${9 - Math.floor(i / 6)}-${Math.floor(i / 6)}`, team: { id: String(1000 + i), name, nickname: null, abbr: name.replace(/[^A-Z]/g, '').slice(0, 4) || name.slice(0, 3).toUpperCase(), color: null } }));
  return { league, leagueName: LEAGUES[league]?.name, demo: true, poll: { name: 'AP Top 25', week: 'Week 14', date: new Date().toISOString(), ranks, others: [{ id: '1100', name: 'Arizona State', points: 112 }, { id: '1101', name: 'Army', points: 64 }] }, polls: ['AP Top 25'], credit: 'Sample scores in the demo', at: new Date().toISOString() };
}

app.get('/api/w/teampage', async (req, res) => {
  const league = String(req.query.league || ''), id = String(req.query.id || '');
  if (!Object.hasOwn(LEAGUES, league) || !/^\d{1,8}$/.test(id)) return res.status(400).json({ error: 'Pick a league and a team.' });   // (own keys only: never "constructor")
  if (isDemo()) return res.json(DEMO_SPORTS[league] ? demoTeamPage(league, id) : { error: SPORTS_DOWN });
  if (W_LIMIT(req, 30)) return res.status(429).json({ error: 'Slow down - try again in a minute.' });   // each new team is three requests to the scores service
  try { res.json(await sportsTeamPage(league, id)); } catch (err) { res.status(502).json({ error: String(err.message) }); }
});
app.get('/api/w/rankings', async (req, res) => {
  const league = String(req.query.league || '');
  if (!RANKED_LEAGUES.has(league)) return res.status(400).json({ error: 'The AP poll is for college football and basketball.' });
  if (isDemo()) return res.json(demoRankings(league));
  if (W_LIMIT(req, 30)) return res.status(429).json({ error: 'Slow down - try again in a minute.' });
  try { res.json(await sportsRankings(league)); } catch (err) { res.status(502).json({ error: String(err.message) }); }
});
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchSportsTeams = { spText, spLink, teamInfoView, teamSeasonView, teamNewsView, apPollView, sportsTeamPage, sportsRankings, demoTeamPage, demoRankings, RANKED_LEAGUES };
