/* Unit tests for the weather pop-out's extras (src/server/20w-weather-places.js): days 11-14 (only when turned on), and other places added by
   postcode or town - checked, looked up on the server (Open-Meteo, then Zippopotam.us, then OpenStreetMap), at most 8.
   Run from test/unit.mjs (which loads server.js first). */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function weatherPlacesTests(t) {
  const W = globalThis.__casatorchWxPlaces;

  t('weather places: what can be typed - a postcode or a town, 2-60 printable characters', () => {
    assert.deepEqual(W.wxpQuery(' 10001 '), { q: '10001', postal: true });
    assert.deepEqual(W.wxpQuery('SW1A 1AA'), { q: 'SW1A 1AA', postal: true });
    assert.deepEqual(W.wxpQuery('75008'), { q: '75008', postal: true });
    assert.deepEqual(W.wxpQuery('Lyon'), { q: 'Lyon', postal: false });
    assert.deepEqual(W.wxpQuery('São Paulo'), { q: 'São Paulo', postal: false });
    assert.deepEqual(W.wxpQuery('Saint-Étienne'), { q: 'Saint-Étienne', postal: false });
    assert.equal(W.wxpQuery('東京').postal, false);
    for (const bad of ['', 'a', 'x'.repeat(61), 'https://evil.example/x', '../../etc', '{{7*7}}', '\u0000x', 'a;b']) assert.equal(W.wxpQuery(bad), null, bad);
    assert.deepEqual(W.wxpQuery('<b>Lyon</b>'), null, 'markup never gets through whole');
    assert.equal(W.wxpQuery('<Lyon>').q, 'Lyon', 'angle brackets are dropped');
  });

  t('weather places: Open-Meteo\'s answer - a postcode must be listed by the result; a town takes the first; numbers checked', () => {
    const om = { results: [{ name: 'Paris', admin1: 'Île-de-France', country_code: 'FR', latitude: 48.8534, longitude: 2.3488, postcodes: ['75001', '75008'] }, { name: 'Paris', admin1: 'Texas', country_code: 'US', latitude: 33.66, longitude: -95.55, postcodes: ['75460'] }] };
    assert.deepEqual(W.wxpFromOpenMeteo(om, { q: '75008', postal: true }), { name: 'Paris, Île-de-France, FR', lat: 48.8534, lon: 2.3488, cc: 'FR', postcode: '75008' });
    assert.equal(W.wxpFromOpenMeteo(om, { q: '75460', postal: true }).cc, 'US');
    assert.equal(W.wxpFromOpenMeteo(om, { q: '99999', postal: true }), null, 'a postcode no result lists');
    assert.equal(W.wxpFromOpenMeteo(om, { q: 'Paris', postal: false }).name, 'Paris, Île-de-France, FR');
    assert.equal(W.wxpFromOpenMeteo({ results: [{ name: 'X', latitude: 999, longitude: 0 }] }, { q: 'X', postal: false }), null, 'impossible coordinates');
    assert.equal(W.wxpFromOpenMeteo({ results: [{ name: '<b>Evil</b>', latitude: 1, longitude: 1 }] }, { q: 'Evil', postal: false }).name.includes('<'), false);
    assert.equal(W.wxpFromOpenMeteo({}, { q: 'x', postal: false }), null);
  });

  t('weather places: Zippopotam.us for a postcode, in the house\'s country; Great Britain by its first half; only checked text in the address', () => {
    const z = { 'post code': '10001', country: 'United States', 'country abbreviation': 'US', places: [{ 'place name': 'New York City', 'state abbreviation': 'NY', latitude: '40.7484', longitude: '-73.9967' }] };
    assert.deepEqual(W.wxpFromZippo(z, { q: '10001', postal: true }), { name: 'New York City, NY, US', lat: 40.7484, lon: -73.9967, cc: 'US', postcode: '10001' });
    assert.equal(W.wxpFromZippo({ places: [] }, { q: '1', postal: true }), null);
    assert.equal(W.wxpUrls({ q: 'SW1A 1AA', postal: true }, 'GB').zippo, 'https://api.zippopotam.us/gb/SW1A');
    assert.equal(W.wxpUrls({ q: '10001', postal: true }, 'US').zippo, 'https://api.zippopotam.us/us/10001');
    assert.equal(W.wxpUrls({ q: 'Lyon', postal: false }, 'FR').zippo, null, 'a town: no postcode lookup');
    assert.equal(W.wxpUrls({ q: '10001', postal: true }, null).zippo, null, 'no country known: no guess');
    assert.match(W.wxpUrls({ q: 'São Paulo', postal: false }, null).openMeteo, /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?name=S%C3%A3o%20Paulo&count=10/);
    assert.equal(W.wxpCountryHint('en-GB,en;q=0.9', 'Europe/London'), 'GB'); assert.equal(W.wxpCountryHint('en', 'America/Chicago'), 'US'); assert.equal(W.wxpCountryHint('', 'Europe/Paris'), null);
  });

  t('weather places: at most 8, no place twice, the saved file checked again when read', () => {
    let list = [];
    for (let i = 0; i < 8; i++) list = W.wxpAdd(list, { name: `Place ${i}`, lat: 10 + i, lon: 20 + i }, `p0000000${i}`);
    assert.equal(list.length, 8); assert.equal(W.WXP_MAX, 8);
    assert.throws(() => W.wxpAdd(list, { name: 'Ninth', lat: 50, lon: 50 }, 'p00000009'), /Up to 8/);
    assert.throws(() => W.wxpAdd(list.slice(0, 2), { name: 'Again', lat: 10.001, lon: 20.002 }, 'p0000000a'), /already/);
    const tampered = W.wxpClean([{ id: '../x', name: 'A', lat: 1, lon: 1 }, { id: 'p0000000b', name: '<img src=x onerror=1>', lat: 1, lon: 1 }, { id: 'p0000000c', name: 'B', lat: 'NaN', lon: 1 }, { id: 'p0000000d', name: 'C', lat: 0, lon: 0 }]);
    assert.deepEqual(tampered.map((p) => p.name), ['img src=x onerror=1'], 'bad ids, markup, impossible numbers dropped');
  });

  t('weather: 14 days - MET Norway\'s days, then Open-Meteo\'s for the dates after, each marked; WMO codes read as the same words', () => {
    const met = Array.from({ length: 10 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, hi: 50, lo: 40 }));
    const om = { daily: { time: Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`), weather_code: Array(14).fill(63), temperature_2m_max: Array(14).fill(10), temperature_2m_min: Array(14).fill(2),
      precipitation_sum: Array(14).fill(4.26), precipitation_probability_max: Array(14).fill(80), wind_speed_10m_max: Array(14).fill(5), uv_index_max: Array(14).fill(1.23) } };
    const long = W.wxpLongDays(om);
    assert.equal(long.length, 14); assert.equal(long[0].symbol, 'rain'); assert.equal(long[0].words, 'Rain'); assert.equal(long[0].rainMm, 4.3); assert.equal(long[0].long, true);
    const days = W.wxpMergeDays(met, long);
    assert.equal(days.length, 14); assert.deepEqual(days.slice(0, 10), met, 'MET\'s days stay as they were');
    assert.deepEqual(days.slice(10).map((d) => d.date), ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    assert.equal(W.wxpSymbol(0), 'clearsky_day'); assert.equal(W.wxpSymbol(95), 'rainandthunder'); assert.equal(W.wxpSymbol(73), 'snow'); assert.equal(W.wxpSymbol('x'), null);
    assert.match(W.wxpLongUrl(48.85341234, 2.3488), /latitude=48\.8534&longitude=2\.3488&daily=/, 'only numbers go into the request');
  });

  await t('weather: lookups go through the server - OpenStreetMap first, then Zippopotam.us; never Open-Meteo unless the owner turns it on', async () => {
    const real = globalThis.fetch, asked = [];
    globalThis.fetch = async (u, o) => {
      const url = String(u); asked.push({ url, ua: o?.headers?.['User-Agent'] });
      if (url.startsWith('https://nominatim.openstreetmap.org/')) return new Response(JSON.stringify([]), { status: 200 });
      if (url.startsWith('https://geocoding-api.open-meteo.com/')) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      if (url.startsWith('https://api.zippopotam.us/us/94110')) return new Response(JSON.stringify({ 'post code': '94110', 'country abbreviation': 'US', places: [{ 'place name': 'San Francisco', 'state abbreviation': 'CA', latitude: '37.7485', longitude: '-122.4184' }] }), { status: 200 });
      if (url.startsWith('https://api.open-meteo.com/')) return new Response('busy', { status: 503 });
      return real(u, o);
    };
    try {
      assert.equal(W.wxpLongOn(), false, 'days 11-14 are off unless turned on'); assert.equal(W.wxpOpenMeteoOn(), false);
      const hit = await W.wxpGeocode({ q: '94110', postal: true }, 'US');
      assert.equal(hit.name, 'San Francisco, CA, US');
      assert.deepEqual(asked.map((a) => new URL(a.url).hostname), ['nominatim.openstreetmap.org', 'api.zippopotam.us']);
      assert.match(asked[0].url, /postalcode=94110&countrycodes=us/);
      assert.ok(asked.every((a) => /^CasaTorch\//.test(a.ua)), 'CasaTorch says who it is');
      const f = { days: [{ date: '2026-12-01', hi: 1, lo: 0 }], credit: 'Weather: MET Norway' };
      assert.equal(await W.wxpLonger(f, 37.75, -122.42), f, 'off: the forecast as it was, Open-Meteo never asked');
      assert.ok(!asked.some((a) => /open-meteo/.test(a.url)), 'Open-Meteo is never asked by default');
      assert.deepEqual(W.wxpWays({ q: 'Lyon', postal: false }, { zippo: null }, false), ['nominatim']);
      assert.deepEqual(W.wxpWays({ q: '94110', postal: true }, { zippo: 'x' }, true), ['nominatim-postal', 'zippo', 'openmeteo'], 'turned on: Open-Meteo last');
      assert.deepEqual(W.wxpFromNominatim([{ name: 'Lyon, Auvergne-Rhone-Alpes, FR', cc: 'FR', lat: 45.7578, lon: 4.832 }], { q: 'Lyon', postal: false }), { name: 'Lyon, Auvergne-Rhone-Alpes, FR', lat: 45.7578, lon: 4.832, cc: 'FR', postcode: null });
      assert.equal(W.wxpFromNominatim([{ name: 'x', lat: 0, lon: 0 }], { q: 'Lyon', postal: false }), null, 'no made-up 0,0');
    } finally { globalThis.fetch = real; }
  });

  t('weather: admins add and remove places; every word translated', () => {
    const s = fs.readFileSync(new URL('../src/server/20w-weather-places.js', import.meta.url), 'utf8');
    assert.match(s, /app\.post\('\/api\/weather\/places', requireRole\('admin'\)/); assert.match(s, /app\.delete\('\/api\/weather\/places\/:id', requireRole\('admin'\)/);
    assert.match(s, /overLimit\(`wxp:/, 'adding is rate limited');
    const rows = new Map(fs.readFileSync(new URL('../../tools/i18n-strings.tsv', import.meta.url), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => { const c = l.split('\t'); return [c[0], c]; }));
    for (const x of ['Weather: MET Norway, later days Open-Meteo', 'Up to {n} places - remove one first.', 'Nothing found for "{q}".', 'Type a postcode or a town, like 10001 or Lyon.', 'Tap for 48 hours and {n} days', 'Weather in other places', 'Postcode or town, like 10001 or Lyon']) {
      const r = rows.get(x); assert.ok(r, `not in i18n-strings.tsv: ${x}`); assert.equal(r.length, 14, x); assert.ok(r.every(Boolean), x);
    }
  });
}
