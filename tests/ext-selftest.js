(function(){
// Pure helpers (no DOM, no network) — unit-tested in tests/
function parseVideoId(input = '') {
  input = String(input).trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  try {
    const u = new URL(input);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1, 12);
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const m = u.pathname.match(/\/(shorts|embed|live|v)\/([\w-]{11})/);
    if (m) return m[2];
  } catch {}
  return null;
}

function parseChannelRef(input = '') {
  input = String(input).trim();
  if (/^UC[\w-]{22}$/.test(input)) return { id: input };
  if (input.startsWith('@')) return { handle: input };
  try {
    const u = new URL(input);
    const p = u.pathname;
    let m;
    if ((m = p.match(/\/channel\/(UC[\w-]{22})/))) return { id: m[1] };
    if ((m = p.match(/\/(@[^/]+)/))) return { handle: decodeURIComponent(m[1]) };
    if ((m = p.match(/\/(?:user|c)\/([^/]+)/))) return { query: m[1] };
  } catch {}
  return input ? { query: input } : null;
}

function parseDuration(iso = '') {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

function fmtDuration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

function fmtNum(n) {
  n = Number(n) || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

const median = (arr) => {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));

function hoursSince(iso, now = Date.now()) {
  return Math.max(1, (now - new Date(iso).getTime()) / 36e5);
}
function viewsPerHour(v, now) {
  return Number(v.views) / hoursSince(v.publishedAt, now);
}
function engagementRate(v) {
  const views = Number(v.views) || 0;
  if (!views) return 0;
  return ((Number(v.likes) || 0) + (Number(v.comments) || 0)) / views * 100;
}

function extractChapters(desc = '') {
  const out = [];
  for (const line of desc.split('\n')) {
    const m = line.match(/^\s*(\d{1,2}:)?(\d{1,2}):(\d{2})\s+(.+)$/);
    if (m) out.push({ t: line.trim().split(/\s+/)[0], title: m[4].trim() });
  }
  return out;
}

// ---- Keyword scoring ----------------------------------------------------
// volume: how early the keyword shows in autocomplete of its own prefixes.
function volumeScore(positions) {
  // positions: array of rank (0-based) of the keyword within suggestions for prefixes, -1 if absent
  if (!positions.length) return 0;
  const pts = positions.map((p) => (p < 0 ? 0 : 100 - p * 12));
  const hit = positions.filter((p) => p >= 0).length / positions.length;
  return Math.round(clamp(avg(pts) * 0.6 + hit * 100 * 0.4));
}

// competition: higher = harder
function competitionScore({ medianViews, medianSubs, exactTitleShare, totalResults }) {
  const v = clamp((Math.log10(Math.max(medianViews, 1)) / 7) * 100);
  const s = clamp((Math.log10(Math.max(medianSubs, 1)) / 7) * 100);
  const t = clamp(exactTitleShare * 100);
  const r = clamp((Math.log10(Math.max(totalResults, 1)) / 7) * 100);
  return Math.round(v * 0.35 + s * 0.3 + t * 0.2 + r * 0.15);
}
// ---- Volume v2: breadth (autocomplete long-tail) + depth + optional real Trends ----
function breadthScore(childCount, cap = 160) {
  if (!childCount) return 0;
  return Math.round(Math.min(100, (Math.log10(childCount + 1) / Math.log10(cap)) * 100));
}
// positions: self-rank of the keyword in autocomplete of its own prefixes (depth)
// childCount / googleChildCount: # of long-tail suggestions branching off the keyword
// trends: real Google Trends 12-mo average 0..100 on the YouTube property, or null
function volumeScoreV2({ positions = [], childCount = 0, googleChildCount = 0, trends = null }) {
  const depth = volumeScore(positions);
  const breadth = Math.round(breadthScore(childCount) * 0.6 + breadthScore(googleChildCount) * 0.4);
  const base = Math.round(breadth * 0.55 + depth * 0.45);
  if (trends != null && trends >= 0) return { score: Math.round(trends * 0.5 + base * 0.5), source: 'trends', base, trends, breadth, depth };
  return { score: base, source: 'estimate', base, breadth, depth };
}

function overallScore(volume, competition) {
  return Math.round(clamp(volume * 0.5 + (100 - competition) * 0.5));
}
function scoreLabel(n) {
  if (n >= 70) return { text: 'ممتاز', cls: 'good' };
  if (n >= 50) return { text: 'كويس', cls: 'ok' };
  if (n >= 30) return { text: 'متوسط', cls: 'mid' };
  return { text: 'ضعيف', cls: 'bad' };
}

// ---- Title scoring --------------------------------------------------------
const POWER_EN = ['how', 'why', 'best', 'secret', 'easy', 'fast', 'free', 'ultimate', 'proven', 'mistake', 'mistakes', 'never', 'stop', 'new', 'tips', 'guide', 'vs', 'truth', 'worst', 'top'];
const POWER_AR = ['كيف', 'ازاي', 'إزاي', 'لماذا', 'ليه', 'أفضل', 'افضل', 'سر', 'أسرار', 'اسرار', 'سهل', 'مجاني', 'مجانا', 'حصري', 'اخطاء', 'أخطاء', 'ابدا', 'أبدا', 'الحقيقة', 'اسوأ', 'أسوأ', 'طريقة', 'نصائح', 'دليل', 'جديد', 'اهم', 'أهم'];
function scoreTitle(title = '', keyword = '') {
  title = title.trim();
  const checks = [];
  const add = (ok, pts, good, bad) => checks.push({ ok, pts: ok ? pts : 0, max: pts, msg: ok ? good : bad });
  const len = [...title].length;
  add(len >= 40 && len <= 70, 25, `الطول ${len} حرف (مثالي)`, `الطول ${len} حرف — الأفضل بين 40 و70`);
  const low = title.toLowerCase();
  if (keyword) {
    const k = keyword.toLowerCase();
    const idx = low.indexOf(k);
    add(idx >= 0, 20, 'الكلمة المفتاحية موجودة في العنوان', 'الكلمة المفتاحية مش في العنوان');
    add(idx >= 0 && idx <= 25, 10, 'الكلمة المفتاحية في أول العنوان', 'حط الكلمة المفتاحية في أول العنوان');
  }
  add(/\d/.test(title), 10, 'فيه رقم (بيزوّد النقر)', 'جرّب تضيف رقم');
  add(/[\[\](){}|]/.test(title), 5, 'فيه أقواس/فاصل', 'جرّب أقواس لإضافة سياق');
  const words = low.split(/[\s،,:\-–|]+/);
  const hasPower = words.some((w) => POWER_EN.includes(w) || POWER_AR.includes(w));
  add(hasPower, 15, 'فيه كلمة قوية', 'ضيف كلمة قوية (كيف/أفضل/سر/…)');
  const letters = title.replace(/[^A-Za-z]/g, '');
  const upperRatio = letters ? letters.replace(/[^A-Z]/g, '').length / letters.length : 0;
  add(upperRatio < 0.5, 10, 'مفيش كابيتال زيادة', 'كابيتال كتير — بيبان سبام');
  add(!/(.)\1{3,}|[!?]{3,}/.test(title), 5, 'مفيش تكرار مزعج', 'تكرار حروف/علامات كتير');
  const max = checks.reduce((a, c) => a + c.max, 0);
  const got = checks.reduce((a, c) => a + c.pts, 0);
  return { score: Math.round((got / max) * 100), checks };
}

function generateTitles(keyword, lang = 'ar') {
  const k = keyword.trim();
  if (!k) return [];
  const ar = [
    `${k}: الدليل الكامل للمبتدئين (${new Date().getFullYear()})`,
    `5 أخطاء قاتلة في ${k} لازم تتجنبها`,
    `ازاي تتقن ${k} في 30 يوم | خطوة بخطوة`,
    `الحقيقة اللي محدش بيقولها عن ${k}`,
    `أفضل 7 نصائح في ${k} [مجرّبة]`,
    `${k} بدون تعقيد — شرح سهل وسريع`,
    `لماذا يفشل أغلب الناس في ${k}؟`,
    `جربت ${k} لمدة 30 يوم… ده اللي حصل`,
  ];
  const en = [
    `${k}: The Complete Beginner's Guide (${new Date().getFullYear()})`,
    `5 ${k} Mistakes You Must Avoid`,
    `How to Master ${k} in 30 Days | Step by Step`,
    `The Truth About ${k} Nobody Tells You`,
    `Top 7 ${k} Tips [Proven]`,
    `${k} Made Easy — Fast & Simple`,
    `Why Most People Fail at ${k}`,
    `I Tried ${k} for 30 Days — Here's What Happened`,
  ];
  return /[؀-ۿ]/.test(k) || lang === 'ar' ? ar : en;
}

// ---- Video SEO -----------------------------------------------------------
function videoSeo(v, keyword = '') {
  const kw = (keyword || (v.tags && v.tags[0]) || '').toLowerCase();
  const checks = [];
  const add = (ok, pts, label) => checks.push({ ok, pts: ok ? pts : 0, max: pts, label });
  const tl = [...(v.title || '')].length;
  add(tl >= 30 && tl <= 70, 15, `طول العنوان (${tl})`);
  add((v.description || '').length >= 250, 15, `طول الوصف (${(v.description || '').length})`);
  add((v.tags || []).length >= 5, 15, `عدد التاجات (${(v.tags || []).length})`);
  if (kw) {
    add((v.title || '').toLowerCase().includes(kw), 15, 'الكلمة المفتاحية في العنوان');
    add((v.description || '').toLowerCase().slice(0, 300).includes(kw), 10, 'الكلمة المفتاحية في أول الوصف');
    add((v.tags || []).some((t) => t.toLowerCase().includes(kw)), 10, 'الكلمة المفتاحية في التاجات');
  }
  add(extractChapters(v.description).length >= 3, 10, 'فيه Chapters');
  add(/https?:\/\//.test(v.description || ''), 5, 'فيه روابط في الوصف');
  add((v.description || '').match(/#[\p{L}\p{N}_]+/gu)?.length >= 1, 5, 'فيه هاشتاجات');
  const max = checks.reduce((a, c) => a + c.max, 0);
  const got = checks.reduce((a, c) => a + c.pts, 0);
  return { score: Math.round((got / max) * 100), checks };
}

// ---- Earnings -------------------------------------------------------------
function estimateEarnings(views, rpmLow = 0.5, rpmHigh = 4) {
  return { low: (views / 1000) * rpmLow, high: (views / 1000) * rpmHigh };
}

// ---- Tags ---------------------------------------------------------------
function topTags(videos, limit = 30) {
  const c = new Map();
  for (const v of videos) for (const t of v.tags || []) {
    const k = t.toLowerCase().trim();
    if (k) c.set(k, (c.get(k) || 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([tag, n]) => ({ tag, n }));
}

function uploadsPerWeek(videos) {
  if (videos.length < 2) return 0;
  const ts = videos.map((v) => new Date(v.publishedAt).getTime()).sort((a, b) => a - b);
  const weeks = Math.max((ts[ts.length - 1] - ts[0]) / (7 * 864e5), 1 / 7);
  return (videos.length - 1) / weeks;
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
// Isolated world: builds the TubePulse overlay from the page data (uses helpers from lib-ext.js).
const TP_APP = 'https://ziadjksi-creator.github.io/tubepulse';
const tpEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let tpLast = null;

function tpRender(d) {
  tpLast = d;
  const v = { title: d.title, description: d.desc, tags: d.keywords, publishedAt: d.pub, views: d.views, duration: d.len };
  const seo = videoSeo(v, (d.keywords || [])[0] || '');
  const ts = scoreTitle(d.title, (d.keywords || [])[0] || '');
  const chapters = extractChapters(d.desc);
  const ageH = d.pub ? hoursSince(d.pub) : 0;
  const vph = ageH ? Math.round(d.views / ageH) : 0;
  const earn = estimateEarnings(d.views);
  const sc = (n) => n >= 70 ? '#2ecc8f' : n >= 50 ? '#7bd36b' : n >= 30 ? '#f5b942' : '#ff6b6b';
  const row = (a, b) => `<div class="tp-row"><span>${a}</span><b>${b}</b></div>`;
  let host = document.getElementById('tp-panel');
  if (!host) { host = document.createElement('div'); host.id = 'tp-panel'; document.body.appendChild(host); }
  host.innerHTML = `
    <div class="tp-head"><span class="tp-logo">▶</span> TubePulse <button id="tp-min" title="طي">—</button></div>
    <div class="tp-body">
      <div class="tp-scores">
        <div class="tp-score" style="border-color:${sc(seo.score)}">${seo.score}<small>SEO</small></div>
        <div class="tp-score" style="border-color:${sc(ts.score)}">${ts.score}<small>العنوان</small></div>
      </div>
      ${row('مشاهدات', fmtNum(d.views))}
      ${row('مشاهدة/ساعة', fmtNum(vph))}
      ${row('المدة', fmtDuration(d.len))}
      ${row('العمر', ageH ? Math.round(ageH / 24) + ' يوم' : '—')}
      ${row('القسم', tpEsc(d.cat) || '—')}
      ${row('أرباح تقديرية', '$' + fmtNum(earn.low) + '–' + fmtNum(earn.high))}
      <div class="tp-sec">التاجات (${(d.keywords || []).length})</div>
      <div class="tp-tags">${(d.keywords || []).map((t) => `<span>${tpEsc(t)}</span>`).join('') || '<i class="tp-muted">مفيش تاجات</i>'}</div>
      ${(d.keywords || []).length ? `<button class="tp-btn" id="tp-copy">📋 انسخ التاجات</button>` : ''}
      ${chapters.length ? `<div class="tp-sec">Chapters (${chapters.length})</div>` + chapters.slice(0, 8).map((c) => `<div class="tp-row"><span>${tpEsc(c.t)}</span><span class="tp-muted">${tpEsc(c.title)}</span></div>`).join('') : ''}
      <a class="tp-btn tp-open" href="${TP_APP}/#video/${d.id}" target="_blank">افتح التحليل الكامل ↗</a>
    </div>`;
  const copy = host.querySelector('#tp-copy');
  if (copy) copy.onclick = () => { navigator.clipboard.writeText((d.keywords || []).join(', ')); copy.textContent = '✔ اتنسخ'; setTimeout(() => (copy.textContent = '📋 انسخ التاجات'), 1500); };
  host.querySelector('#tp-min').onclick = () => host.classList.toggle('tp-collapsed');
}

window.addEventListener('message', (e) => {
  if (e.source === window && e.data && e.data.__tubepulse === 'video' && e.data.data && e.data.data.id) {
    if (!tpLast || tpLast.id !== e.data.data.id || tpLast.title !== e.data.data.title) tpRender(e.data.data);
  }
});
// expose for testing
window.__tpRender = tpRender;
(function(){try{const r=window.ytInitialPlayerResponse;if(!r||!r.videoDetails)return;const vd=r.videoDetails,mf=(r.microformat&&r.microformat.playerMicroformatRenderer)||{};window.__tpRender({id:vd.videoId,title:vd.title,keywords:vd.keywords||[],views:+vd.viewCount||0,len:+vd.lengthSeconds||0,channel:vd.author,channelId:vd.channelId,cat:mf.category||'',pub:mf.publishDate||'',desc:vd.shortDescription||''});}catch(e){console.error('tp-selftest',e);}})();
})();
