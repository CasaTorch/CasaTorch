/* ======================================================================
 * Cisco Meraki cameras (MV, Pro) and sensors (MT, also Basic: safety), through the Meraki
 * source connected in Network › Network devices (same API key).
 *
 * Cameras: a fresh picture asked of Meraki's cloud (generateSnapshot), at
 * most every 15 s while someone is looking. Sensors: the latest readings
 * (temperature, humidity, water, door, battery) once a minute - and they
 * feed the usual alerts (water, low battery, freezing or very hot).
 * ====================================================================== */
const merakiSrc = () => netSources().find((s) => s.kind === 'meraki');
const MERAKI_NO_FULL = new Set();   // cameras that refused a full-resolution picture (asked the usual way since)
/* Both go through the polite Meraki client (74m-meraki-api.js): the organization's rate, 429s waited out, answers cached. */
const merakiLane = (s) => { const org = netState[s.id]?.summary?.orgId; return org ? `org:${org}` : `key:${s.id}`; };
const merakiDevs = (type) => { const s = merakiSrc(); return (s && netState[s.id]?.devices || []).filter((d) => d.type === type && d.serial); };
async function merakiReadings(s) {
  const org = netState[s.id]?.summary?.orgId; if (!org) return [];
  return (await mkGet(s, secretOf(s.secret), `/organizations/${encodeURIComponent(org)}/sensor/readings/latest?perPage=100`, { ttl: 60_000, pages: 3, lane: `org:${org}`, optional: true }).catch(() => null)) || [];
}
function mtDevice(r, names) {
  const d = { id: `meraki:${r.serial}`, provider: 'meraki', kind: 'sensor', name: names.get(r.serial) || r.serial, online: true, source: 'Cisco Meraki' };
  for (const x of r.readings || []) {
    if (x.metric === 'temperature' && Number.isFinite(x.temperature?.celsius)) d.tempC = x.temperature.celsius;
    if (x.metric === 'humidity' && Number.isFinite(x.humidity?.relativePercentage)) d.humidity = x.humidity.relativePercentage;
    if (x.metric === 'water' && typeof x.water?.present === 'boolean') d.water = x.water.present;
    if (x.metric === 'door' && typeof x.door?.open === 'boolean') d.open = x.door.open;
    if (x.metric === 'battery' && Number.isFinite(x.battery?.percentage)) d.battery = x.battery.percentage;
  }
  return d;
}
integration({
  id: 'meraki', pro: true,
  async list() {
    /* Safety is never Pro: after Pro ends the sensors (water, temperature, battery) keep reading and alerting;
       only the cameras stop. */
    const s = merakiSrc(); if (!s) return [];
    const cams = !proStatus().pro ? [] : merakiDevs('camera').map((c) => camDevice('meraki', c.serial, { name: c.name, online: c.online, source: 'Cisco Meraki' }));
    const names = new Map(merakiDevs('sensor').map((d) => [d.serial, d.name]));
    const sensors = names.size ? (await merakiReadings(s)).filter((r) => r.serial).map((r) => mtDevice(r, names)) : [];
    return [...cams, ...sensors];
  },
  camera: {
    every: 15_000, idle: 5 * 60_000,   // Meraki makes each picture in its cloud: a few seconds each, and rate-limited
    known: (serial) => merakiDevs('camera').some((c) => c.serial === serial),
    async snapshot(serial) {
      const s = merakiSrc(); if (!s) throw new Error('Meraki is not connected');
      /* Full resolution: without fullframe Meraki sends a reduced picture, which a Retina tablet stretched to about
         twice its size - soft and blocky. A model that refuses fullframe is asked the old way, and remembered, so it
         costs one extra request once. */
      const path = `/devices/${encodeURIComponent(serial)}/camera/generateSnapshot`;
      let g = null;
      if (!MERAKI_NO_FULL.has(serial)) { try { g = await mkPost(s, secretOf(s.secret), path, { fullframe: true }, merakiLane(s)); } catch (e) { if (!/answered 400\b/.test(e.message)) throw e; MERAKI_NO_FULL.add(serial); } }
      if (!g) g = await mkPost(s, secretOf(s.secret), path, {}, merakiLane(s));
      if (!g?.url) throw new Error('Meraki did not return a picture');
      let at; try { at = new URL(g.url); } catch { throw new Error('Meraki did not return a picture'); }
      if (at.protocol !== 'https:' || blockedUrl(at.href)) throw new Error('Meraki returned an address CasaTorch will not fetch');   // only an https picture address (Meraki's cloud), never a metadata service
      for (let i = 0; i < 10; i++) {   // the picture takes a few seconds to appear at its address
        await new Promise((ok) => setTimeout(ok, i ? 1000 : 1500));
        const r = await fetch(at.href, { signal: AbortSignal.timeout(8000) }).catch(() => null);
        const type = r?.headers.get('content-type') || '';
        if (r?.ok && type.startsWith('image/')) return { buf: Buffer.from(await r.arrayBuffer()), type };
      }
      throw new Error('the Meraki picture was not ready in time');
    },
  },
});
