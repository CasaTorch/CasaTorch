/* ======================================================================
 * The weather pop-out's extras: other places, and (only when the owner turns it on) days 11-14.
 *
 * The forecast is MET Norway's (20-weather.js, CC BY 4.0, credited): about 10 days.
 *
 * Days 11-14 come from Open-Meteo's daily forecast - but Open-Meteo's free service is for non-commercial use only, and
 * CasaTorch is sold, so it is OFF unless the owner sets config.weather.longRange = true (their own household's use, or
 * their own Open-Meteo plan). Then only days MET has no answer for are added, each marked, and the credit names both.
 *
 * Other places: up to 8, the same on every screen, added by postcode or town name - "10001", "SW1A 1AA", "75008",
 * "Lyon". Looked up HERE, never in the browser: OpenStreetMap's Nominatim first (its usage policy: CasaTorch's own
 * User-Agent, one request a second per box, cached, credited - 61-widgets.js), then Zippopotam.us for a postcode (in
 * the house's country). Open-Meteo's geocoding only when the owner has turned Open-Meteo on (config.weather.longRange
 * or config.weather.openMeteo = true). What the person typed is checked first, and only a checked latitude and
 * longitude go into a forecast request. Lookups are kept 30 days, forecasts 30 minutes (/api/w/forecast). Admins add
 * and remove places; everyone signed in sees them.
 * Kept in DATA_DIR/weather-places.json.
 * ====================================================================== */
const WXP_FILE = path.join(DATA_DIR, 'weather-places.json');
const WXP_MAX = 8;
const WXP_TTL = 30 * 60_000;   // a place's forecast is fetched at most every 30 minutes (and only while someone looks)
let wxpList = [];
const wxpSave = (list) => { fs.mkdirSync(DATA_DIR, { recursive: true }); writeFileSafe(WXP_FILE, JSON.stringify({ places: list }), 0o600); wxpList = list; };

/* ---- checks (pure; test/weather-places-unit.mjs) ---- */
/** What someone typed: a postcode or a town name, 2-60 printable characters. -> { q, postal } or null. */
function wxpQuery(v) {
  const q = String(v ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>{}[\]\\|`^"]/g, '').replace(/\s+/g, ' ').trim();
  if (q.length < 2 || q.length > 60) return null;
  if (!/^[\p{L}\p{M}\d][\p{L}\p{M}\d .,'’()-]*$/u.test(q)) return null;
  return { q, postal: /\d/.test(q) && /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(q) };
}
const wxpFinite = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
const wxpCoordOk = (lat, lon) => { const a = wxpFinite(lat), o = wxpFinite(lon); return Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180 && !(a === 0 && o === 0); };
const wxpName = (v, n = 60) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const wxpR4 = (v) => Math.round(wxpFinite(v) * 10000) / 10000;
const wxpCc = (v) => (/^[A-Za-z]{2}$/.test(String(v || '')) ? String(v).toUpperCase() : null);
const wxpPostKey = (s) => String(s || '').toUpperCase().replace(/[\s-]/g, '');
/** The saved list as read from disk, every field checked again; at most 8. */
function wxpClean(list) {
  const out = [], seen = new Set();
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || typeof p !== 'object' || !/^p[0-9a-f]{8}$/.test(String(p.id)) || !wxpCoordOk(p.lat, p.lon)) continue;
    const name = wxpName(p.name); const k = `${wxpR4(p.lat)},${wxpR4(p.lon)}`;
    if (!name || seen.has(k)) continue;
    seen.add(k);
    out.push({ id: p.id, name, lat: wxpR4(p.lat), lon: wxpR4(p.lon), cc: wxpCc(p.cc), postcode: p.postcode ? wxpName(p.postcode, 12) : null });
    if (out.length >= WXP_MAX) break;
  }
  return out;
}
try { wxpList = wxpClean(JSON.parse(fs.readFileSync(WXP_FILE, 'utf8'))?.places); } catch { /* none yet */ }
/** A place's label: "Lyon, Auvergne-Rhone-Alpes, FR" - the town, its region, the country code. */
const wxpLabel = (town, region, cc) => [wxpName(town, 40), region && wxpName(region, 30) !== wxpName(town, 40) ? wxpName(region, 30) : null, wxpCc(cc)].filter(Boolean).join(', ');
/** Open-Meteo geocoding's answer -> the place, or null. A postcode must be listed by the result (or be its only result). */
function wxpFromOpenMeteo(j, query) {
  const rs = (Array.isArray(j?.results) ? j.results : []).filter((r) => r && typeof r === 'object' && wxpCoordOk(r.latitude, r.longitude) && wxpName(r.name));
  if (!rs.length) return null;
  let r = rs[0];
  if (query.postal) {
    const want = wxpPostKey(query.q);
    r = rs.find((x) => (Array.isArray(x.postcodes) ? x.postcodes : []).some((p) => wxpPostKey(p) === want)) || (rs.length === 1 ? rs[0] : null);
    if (!r) return null;
  }
  return { name: wxpLabel(r.name, r.admin1, r.country_code), lat: wxpR4(r.latitude), lon: wxpR4(r.longitude), cc: wxpCc(r.country_code), postcode: query.postal ? query.q.toUpperCase() : null };
}
/** Nominatim's answer (placeView'd, 61-widgets.js) -> the place, or null. A postcode keeps what was typed. */
function wxpFromNominatim(list, query) {
  const p = (Array.isArray(list) ? list : []).find((x) => x && wxpCoordOk(x.lat, x.lon) && wxpName(x.name));
  if (!p) return null;
  return { name: wxpName(query.postal ? `${query.q.toUpperCase()}, ${p.name}` : p.name), lat: wxpR4(p.lat), lon: wxpR4(p.lon), cc: wxpCc(p.cc), postcode: query.postal ? query.q.toUpperCase() : null };
}
/** Zippopotam.us's answer for a postcode -> the place, or null. */
function wxpFromZippo(j, query) {
  const p = Array.isArray(j?.places) ? j.places[0] : null;
  if (!p || !wxpCoordOk(p.latitude, p.longitude) || !wxpName(p['place name'])) return null;
  return { name: wxpLabel(p['place name'], p['state abbreviation'] || p.state, j['country abbreviation']), lat: wxpR4(p.latitude), lon: wxpR4(p.longitude), cc: wxpCc(j['country abbreviation']), postcode: query.q.toUpperCase() };
}
/** The lookup addresses: only the checked text, encoded. Zippopotam needs a country; Great Britain only knows the first half. */
function wxpUrls(query, cc) {
  const c = wxpCc(cc), q = encodeURIComponent(query.q);
  const zip = query.postal && c ? `https://api.zippopotam.us/${c.toLowerCase()}/${encodeURIComponent(c === 'GB' ? query.q.split(' ')[0] : query.q)}` : null;
  return { openMeteo: `https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=10&language=en&format=json${query.postal && c ? `&countryCode=${c}` : ''}`, zippo: zip };
}
/** The list with one more place, or a sentence for a person. */
function wxpAdd(list, place, id) {
  const cur = wxpClean(list);
  if (cur.length >= WXP_MAX) throw new Error(`Up to ${WXP_MAX} places - remove one first.`);
  if (cur.some((p) => Math.abs(p.lat - place.lat) < 0.01 && Math.abs(p.lon - place.lon) < 0.01)) throw new Error('That place is already there.');
  const next = wxpClean([...cur, { ...place, id }]);
  if (next.length !== cur.length + 1) throw new Error('That place could not be saved.');
  return next;
}

/* ---- 14 days: Open-Meteo's daily forecast after MET's last day ---- */
/** A WMO weather code (Open-Meteo) as MET's symbol name, so the same words and icons are used. */
function wxpSymbol(code) {
  const c = Number(code);
  if (!Number.isFinite(c)) return null;
  if (c === 0) return 'clearsky_day'; if (c === 1) return 'fair_day'; if (c === 2) return 'partlycloudy_day'; if (c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog'; if (c >= 51 && c <= 55) return 'lightrain'; if (c === 56 || c === 57 || c === 66 || c === 67) return 'sleet';
  if (c === 61) return 'lightrain'; if (c === 63) return 'rain'; if (c === 65) return 'heavyrain';
  if (c === 71 || c === 77) return 'lightsnow'; if (c === 73) return 'snow'; if (c === 75) return 'heavysnow';
  if (c === 80) return 'lightrainshowers_day'; if (c === 81) return 'rainshowers_day'; if (c === 82) return 'heavyrainshowers_day';
  if (c === 85 || c === 86) return 'snowshowers_day'; if (c >= 95) return 'rainandthunder';
  return null;
}
const wxpLongUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${wxpR4(lat)}&longitude=${wxpR4(lon)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max&wind_speed_unit=ms&timezone=auto&forecast_days=14`;
/** Open-Meteo's daily answer -> days in the drawer's shape (house units). */
function wxpLongDays(j) {
  const d = j?.daily || {}, n = (i, k) => (Array.isArray(d[k]) && typeof d[k][i] === 'number' && Number.isFinite(d[k][i]) ? d[k][i] : null);
  return (Array.isArray(d.time) ? d.time : []).map((date, i) => {
    const hi = n(i, 'temperature_2m_max'), lo = n(i, 'temperature_2m_min'), sym = wxpSymbol(n(i, 'weather_code'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || hi == null || lo == null) return null;
    return { date: String(date), hi: tempOut(hi), lo: tempOut(lo), rainMm: n(i, 'precipitation_sum') != null ? Math.round(n(i, 'precipitation_sum') * 10) / 10 : 0, pop: n(i, 'precipitation_probability_max'),
      wind: n(i, 'wind_speed_10m_max') != null ? speedOut(n(i, 'wind_speed_10m_max')) : null, uv: n(i, 'uv_index_max') != null ? Math.round(n(i, 'uv_index_max') * 10) / 10 : null, symbol: sym, words: symbolWord(sym), long: true };
  }).filter(Boolean);
}
/** MET's days, then Open-Meteo's for the dates after MET's last one - up to 14 in all. Pure. */
function wxpMergeDays(met = [], more = [], max = 14) {
  const last = met.length ? met[met.length - 1].date : '';
  return [...met, ...more.filter((x) => x.date > last)].slice(0, max);
}
/* Open-Meteo is used only when the owner turns it on: its free service is non-commercial only (THIRD_PARTY_NOTICES.md). */
const wxpLongOn = () => config.weather?.longRange === true;
const wxpOpenMeteoOn = () => wxpLongOn() || config.weather?.openMeteo === true;
/** The forecast with days 11-14 added when it can be (never fails: without them, the forecast as it was). */
async function wxpLonger(f, lat, lon) {
  if (!wxpLongOn() || !f?.days?.length || f.days.length >= 14) return f;
  try {
    const more = await cached(`wxlong:${wxpR4(lat)},${wxpR4(lon)}`, 3 * 3600_000, async () => ({ days: wxpLongDays(await getJSON(wxpLongUrl(lat, lon), { timeout: 10000 })) }));
    const days = wxpMergeDays(f.days, more.days || []);
    return days.length > f.days.length ? { ...f, days, credit: 'Weather: MET Norway, later days Open-Meteo' } : f;
  } catch { return f; }
}

/* ---- looking a place up ---- */
/** Which country a postcode is probably in: the house's (a US time zone), else the person's language region (en-GB). */
function wxpCountryHint(acceptLanguage, tz = houseTz()) {
  if (/^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Juneau|Indiana\/|Kentucky\/|North_Dakota\/)|Pacific\/Honolulu)/.test(String(tz))) return 'US';
  const m = /^[a-z]{2,3}-([A-Za-z]{2})\b/.exec(String(acceptLanguage || '').split(',')[0].trim());
  return m ? m[1].toUpperCase() : null;
}
/** The ways to look a place up, in order. Pure (test/weather-places-unit.mjs): Nominatim, then Zippopotam.us for a
    postcode, then Open-Meteo only when it is turned on. */
const wxpWays = (query, urls, openMeteo = wxpOpenMeteoOn()) => [query.postal ? 'nominatim-postal' : 'nominatim', ...(urls.zippo ? ['zippo'] : []), ...(openMeteo ? ['openmeteo'] : [])];
async function wxpGeocode(query, hint = null) {
  const cc = wxpCc(config.location?.cc || hint), urls = wxpUrls(query, cc);
  let failed = null;
  for (const way of wxpWays(query, urls)) {
    try {
      let hit = null;
      if (way === 'nominatim' && typeof placeSearch === 'function') hit = wxpFromNominatim(await placeSearch(query.q), query);
      else if (way === 'nominatim-postal' && typeof placeSearchPostal === 'function') hit = wxpFromNominatim(await placeSearchPostal(query.q, cc), query);
      else if (way === 'zippo') hit = wxpFromZippo(await cached(`geo:zp:${urls.zippo}`, 30 * 86400_000, () => getJSON(urls.zippo, { timeout: 10000 })), query);
      else if (way === 'openmeteo') hit = wxpFromOpenMeteo(await cached(`geo:om:${urls.openMeteo}`, 30 * 86400_000, () => getJSON(urls.openMeteo, { timeout: 10000 })), query);
      if (hit) return hit;
    } catch (e) { if (e.status !== 404) failed = e; }
  }
  if (failed) throw Object.assign(new Error('The place lookup isn\'t answering right now - try again in a minute.'), { status: failed.status === 429 ? 429 : 502 });
  return null;
}

/* ---- routes ---- */
const wxpCanEdit = (req) => !signInOn() || ['admin', 'owner'].includes(req.user?.role);
app.get('/api/weather/places', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const demo = isDemo() ? [{ id: 'p00000001', name: 'Lakeside, CA, US', lat: 38.9, lon: -120.0, cc: 'US' }, { id: 'p00000002', name: 'Lyon, FR', lat: 45.764, lon: 4.8357, cc: 'FR' }] : null;
  res.json({ places: (demo || wxpList).map(({ id, name, lat, lon }) => ({ id, name, lat, lon })), max: WXP_MAX, canEdit: wxpCanEdit(req) && !isDemo(), demo: isDemo() || undefined });
});
app.post('/api/weather/places', requireRole('admin'), express.json({ limit: '1kb' }), async (req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  if (overLimit(`wxp:${typeof clientIp === 'function' ? clientIp(req) : req.ip}`, 10, 60_000)) return res.status(429).json({ error: 'Slow down - try again in a minute.' });
  const query = wxpQuery(req.body?.q);
  if (!query) return res.status(400).json({ error: 'Type a postcode or a town, like 10001 or Lyon.' });
  if (wxpList.length >= WXP_MAX) return res.status(409).json({ error: `Up to ${WXP_MAX} places - remove one first.`, msg: 'Up to {n} places - remove one first.', vars: { n: WXP_MAX } });
  let hit;
  try { hit = await wxpGeocode(query, wxpCountryHint(req.headers['accept-language'])); } catch (e) { return res.status(e.status || 502).json({ error: e.message }); }
  if (!hit) return res.status(404).json({ error: `Nothing found for "${query.q}".`, msg: 'Nothing found for "{q}".', vars: { q: query.q } });
  let next;
  try { next = wxpAdd(wxpList, hit, `p${crypto.randomBytes(4).toString('hex')}`); } catch (e) { return res.status(409).json({ error: e.message }); }
  try { wxpSave(next); } catch (e) { return res.status(500).json({ error: String(e.message) }); }
  res.json({ ok: true, place: next[next.length - 1], places: next });
});
app.delete('/api/weather/places/:id', requireRole('admin'), (req, res) => {
  if (isDemo()) return res.status(400).json({ error: 'Not in the demo.' });
  const next = wxpList.filter((p) => p.id !== String(req.params.id));
  if (next.length === wxpList.length) return res.status(404).json({ error: 'That place is gone.' });
  try { wxpSave(next); } catch (e) { return res.status(500).json({ error: String(e.message) }); }
  res.json({ ok: true, places: next });
});
if (process.env.CASATORCH_TEST === '1') globalThis.__casatorchWxPlaces = { wxpQuery, wxpClean, wxpFromOpenMeteo, wxpFromZippo, wxpFromNominatim, wxpWays, wxpLongOn, wxpOpenMeteoOn, wxpUrls, wxpAdd, wxpSymbol, wxpLongDays, wxpMergeDays, wxpLonger, wxpLongUrl, wxpGeocode, wxpCountryHint, WXP_MAX };
