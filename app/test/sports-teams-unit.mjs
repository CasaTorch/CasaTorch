/* Unit tests for team pages and the AP Top 25 (src/server/22t-sports-teams.js, the Scores drawer in
   src/client/13s-sports.js). Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function sportsTeamsTests(t) {
  const P = globalThis.__casatorchSportsTeams;

  t('team pages: ESPN\'s words come through as plain text - no markup, entities decoded, no control characters, capped', () => {
    assert.equal(P.spText('<b>Big</b> win &amp; more&#39;s <script>alert(1)</script>'), 'Big win & more\'s');
    assert.equal(P.spText('&lt;img src=x onerror=1&gt;'), null, 'markup sent entity-encoded is still markup');
    assert.equal(P.spText('a‮b\u0000c'), 'a b c'); assert.equal(P.spText('x'.repeat(300), 20).length, 20); assert.equal(P.spText({}), null);
  });

  t('team pages: article links are https on espn.com only', () => {
    assert.equal(P.spLink('https://www.espn.com/nfl/story/_/id/1'), 'https://www.espn.com/nfl/story/_/id/1');
    for (const bad of ['http://www.espn.com/x', 'javascript:alert(1)', 'https://espn.com.evil.example/x', 'https://user:pw@espn.com/x', 'https://evil.example/?espn.com', 'data:text/html,x']) assert.equal(P.spLink(bad), null, bad);   // scrub-ok: a made-up sign-in in a link
  });

  t('team pages: who the team is, its season from its side (W/L, TV, what\'s next), headlines without the article', () => {
    const info = P.teamInfoView({ team: { id: '25', displayName: 'Bay City Bears', shortDisplayName: 'Bears', abbreviation: 'BCB', location: 'Bay City', color: 'AA0000', standingSummary: '1st in Division', rank: 7,
      record: { items: [{ type: 'total', description: 'Overall', summary: '9-2' }, { type: 'home', description: 'Home', summary: '5-0' }] }, franchise: { venue: { fullName: 'Lakeside Field', address: { city: 'Bay City', state: 'CA' }, indoor: false } } } });
    assert.equal(info.name, 'Bay City Bears'); assert.equal(info.record, '9-2'); assert.equal(info.color, '#aa0000'); assert.equal(info.rank, 7); assert.deepEqual(info.venue, { name: 'Lakeside Field', city: 'Bay City, CA', indoor: false });
    assert.equal(P.teamInfoView({}), null);
    const side = (id, ha, score, winner, name) => ({ homeAway: ha, score, winner, team: { id, shortDisplayName: name, abbreviation: name.slice(0, 3).toUpperCase() } });
    const ev = (id, date, state, comps, extra = {}) => ({ id, date, status: { type: { state, completed: state === 'post', shortDetail: state === 'post' ? 'Final' : '' } }, competitions: [{ competitors: comps, broadcasts: [{ names: ['FOX'] }], ...extra }] });
    const season = P.teamSeasonView({ season: { year: 2026 }, events: [
      ev('3', '2026-12-06T21:00Z', 'pre', [side('25', 'away', null, null, 'Bears'), side('9', 'home', null, null, 'Hawks')], { timeValid: false }),
      ev('1', '2026-11-22T21:00Z', 'post', [side('25', 'home', '24', true, 'Bears'), side('7', 'away', '17', false, 'Wolves')]),
      ev('2', '2026-11-29T21:00Z', 'post', [side('25', 'away', '10', false, 'Bears'), side('8', 'home', '13', true, 'Owls')]),
      ev('x', '2026-11-30T21:00Z', 'pre', [side('1', 'away', null, null, 'Other'), side('2', 'home', null, null, 'Team')]) ] }, 'nfl', '25');
    assert.deepEqual(season.games.map((g) => g.id), ['1', '2', '3'], 'oldest first; another team\'s game left out');
    assert.deepEqual(season.games.map((g) => g.result), ['W', 'L', null]); assert.deepEqual(season.tally, { W: 1, L: 0 + 1, T: 0 });
    assert.equal(season.games[0].us, '24'); assert.equal(season.games[0].them, '17'); assert.equal(season.games[2].us, null, 'no score before the game');
    assert.equal(season.games[2].mine, 'away'); assert.equal(season.games[2].tv, 'FOX'); assert.equal(season.games[2].tbd, true);
    const news = P.teamNewsView({ articles: [{ headline: '<em>Bears</em> win', description: 'The whole article text…', links: { web: { href: 'https://www.espn.com/a' } }, published: '2026-11-29T10:00:00Z' },
      { headline: 'Elsewhere', links: { web: { href: 'https://evil.example/a' } } }, { headline: '', links: { web: { href: 'https://www.espn.com/b' } } }] });
    assert.deepEqual(news, [{ title: 'Bears win', link: 'https://www.espn.com/a', published: '2026-11-29T10:00:00.000Z', video: false }], 'a title, a date and a link - never the article, never another site');
  });

  t('AP Top 25: the AP poll picked from ESPN\'s polls, ranked, with movement and "new"', () => {
    const team = (id, name) => ({ id, location: name, abbreviation: name.slice(0, 4).toUpperCase() });
    const j = { rankings: [{ name: 'Coaches Poll', type: 'usa', ranks: [{ current: 1, team: team('9', 'Wrong') }] }, { name: 'AP Top 25', type: 'ap', occurrence: { displayValue: 'Week 14' }, date: '2026-11-30T00:00Z',
      ranks: [{ current: 2, previous: 4, points: 1400, firstPlaceVotes: 3, recordSummary: '10-1', team: team('2', 'Second') }, { current: 1, previous: 1, points: 1550, firstPlaceVotes: 59, team: team('1', 'First') },
        { current: 25, previous: 0, points: 90, team: team('25', 'Newcomer') }, { current: 40, team: team('40', 'Not ranked') }], others: [{ team: team('30', 'Close'), points: 60 }] }] };
    const r = P.apPollView(j);
    assert.equal(r.poll.name, 'AP Top 25'); assert.equal(r.poll.week, 'Week 14');
    assert.deepEqual(r.poll.ranks.map((x) => x.team.name), ['First', 'Second', 'Newcomer']);
    assert.equal(r.poll.ranks[1].move, 2, 'up two'); assert.equal(r.poll.ranks[0].move, 0); assert.equal(r.poll.ranks[2].move, null, 'new this week');
    assert.equal(r.poll.ranks[0].firstVotes, 59); assert.deepEqual(r.poll.others, [{ id: '30', name: 'Close', points: 60 }]);
    assert.deepEqual(P.apPollView({ rankings: [{ name: 'Coaches Poll', type: 'usa', ranks: [] }] }), { poll: null, polls: ['Coaches Poll'] });
    assert.deepEqual([...P.RANKED_LEAGUES], ['ncaaf', 'ncaab'], 'college football and men\'s college basketball');
  });

  t('team pages: the demo has a page for every standings team and a made-up poll; logos only when the household turned them on', () => {
    const d = P.demoTeamPage('nfl', '25');
    assert.ok(d.season.games.length >= 5 && d.team.name && d.news.length); assert.ok(d.news.every((n) => n.link.startsWith('https://www.espn.com/')));
    assert.ok(P.demoTeamPage('nfl', '26').team.name, 'another team in the standings');
    const r = P.demoRankings('ncaaf'); assert.equal(r.poll.ranks.length, 25);
    const s = fs.readFileSync(new URL('../src/server/22t-sports-teams.js', import.meta.url), 'utf8');
    assert.match(s, /team: team \? withLogo\(team\)/); assert.match(s, /team: withLogo\(x\.team\)/);
    assert.match(s, /if \(!Object\.hasOwn\(LEAGUES, league\) \|\| !\/\^\\d\{1,8\}\$\/\.test\(id\)\)/, 'a team id is digits, a league one CasaTorch knows (its own keys: never "constructor")');
    assert.match(s, /W_LIMIT\(req, 30\)[^\n]*\n[\s\S]*W_LIMIT\(req, 30\)/, 'team pages and the poll are rate limited');
    assert.ok(!/User-Agent/.test(s), 'the scores service is asked the way the tiles ask it (06-util.js, config.sports.espnCompat)');
  });

  t('team pages: every word translated in all 13 languages', () => {
    const rows = new Map(fs.readFileSync(new URL('../../tools/i18n-strings.tsv', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => { const c = l.split('\t'); return [c[0], c]; }));
    const c = fs.readFileSync(new URL('../src/client/13s-sports.js', import.meta.url), 'utf8');
    for (const m of c.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) { const x = m[1].replace(/\\'/g, "'"), r = rows.get(x); assert.ok(r, `not in i18n-strings.tsv: ${x}`); assert.equal(r.length, 14, x); assert.ok(r.every(Boolean), x); }
  });
}
