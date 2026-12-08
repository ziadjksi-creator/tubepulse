/*
 * TubePulse — Google Trends proxy (Cloudflare Worker)
 * ينفّذ تدفّق Trends (explore → multiline + relatedsearches) على السيرفر،
 * ويرجّع JSON بسيط مع هيدرز CORS عشان التطبيق يستخدمه.
 *
 * النشر: Cloudflare ← Workers ← Create ← الصق الكود ده ← Deploy ← انسخ الرابط.
 * الاستخدام: GET https://<worker>.workers.dev/?kw=كلمة&geo=EG&hl=ar
 * الرد: { value: 0..100, points, related:[{query,value}], rising:[{query,value}] }
 */
const TR = 'https://trends.google.com';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const strip = (t) => t.replace(/^\)\]\}'?,?\s*/, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

async function trends(path, cookie) {
  const r = await fetch(TR + path, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar,en;q=0.8', ...(cookie ? { Cookie: cookie } : {}) } });
  const setc = r.headers.get('set-cookie');
  return { status: r.status, text: await r.text(), cookie: setc ? setc.split(',').map((c) => c.split(';')[0]).join('; ') : cookie };
}

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    const kw = url.searchParams.get('kw');
    const geo = url.searchParams.get('geo') || 'EG';
    const hl = url.searchParams.get('hl') || 'ar';
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=21600', ...CORS } });
    if (!kw) return json({ error: 'missing kw' }, 400);

    const cache = caches.default;
    const ck = new Request(url.toString(), req);
    const hit = await cache.match(ck);
    if (hit) return hit;

    try {
      // 1) explore → tokens
      const exReq = { comparisonItem: [{ keyword: kw, geo, time: 'today 12-m' }], category: 0, property: 'youtube' };
      let ex = await trends(`/trends/api/explore?hl=${hl}&tz=-180&req=${encodeURIComponent(JSON.stringify(exReq))}`, '');
      if (ex.status === 429) { await new Promise((r) => setTimeout(r, 1200)); ex = await trends(`/trends/api/explore?hl=${hl}&tz=-180&req=${encodeURIComponent(JSON.stringify(exReq))}`, ex.cookie); }
      if (ex.status !== 200) return json({ error: 'explore_' + ex.status }, 502);
      const widgets = JSON.parse(strip(ex.text)).widgets;
      const ts = widgets.find((w) => w.id === 'TIMESERIES');
      const rel = widgets.find((w) => w.id && w.id.startsWith('RELATED_QUERIES'));

      // 2) multiline → timeseries average
      let value = null, points = 0;
      if (ts) {
        await new Promise((r) => setTimeout(r, 600));
        let m = await trends(`/trends/api/widgetdata/multiline?hl=${hl}&tz=-180&req=${encodeURIComponent(JSON.stringify(ts.request))}&token=${ts.token}`, ex.cookie);
        if (m.status === 429) { await new Promise((r) => setTimeout(r, 1500)); m = await trends(`/trends/api/widgetdata/multiline?hl=${hl}&tz=-180&req=${encodeURIComponent(JSON.stringify(ts.request))}&token=${ts.token}`, ex.cookie); }
        if (m.status === 200) {
          const vals = JSON.parse(strip(m.text)).default.timelineData.map((d) => d.value[0]).filter((n) => Number.isFinite(n));
          points = vals.length;
          value = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
        }
      }
      if (value == null) return json({ error: 'no_timeseries_maybe_ratelimited' }, 429);

      // 3) related + rising
      let related = [], rising = [];
      if (rel) {
        await new Promise((r) => setTimeout(r, 600));
        const rr = await trends(`/trends/api/widgetdata/relatedsearches?hl=${hl}&tz=-180&req=${encodeURIComponent(JSON.stringify(rel.request))}&token=${rel.token}`, ex.cookie);
        if (rr.status === 200) {
          const lists = JSON.parse(strip(rr.text)).default.rankedList || [];
          related = (lists[0]?.rankedKeyword || []).slice(0, 12).map((k) => ({ query: k.query, value: k.value }));
          rising = (lists[1]?.rankedKeyword || []).slice(0, 12).map((k) => ({ query: k.query, value: k.value }));
        }
      }
      const res = json({ keyword: kw, geo, value, points, related, rising });
      await cache.put(ck, res.clone());
      return res;
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500);
    }
  },
};
