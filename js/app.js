import * as L from './lib.js';
import * as A from './api.js';
const { store } = A;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
let APP_VERSION = '';

const TABS = [
  ['keywords', '🔑 الكلمات'], ['video', '🎬 تحليل فيديو'], ['channel', '📺 تحليل قناة'],
  ['trending', '🔥 الترند'], ['outliers', '🚀 Outliers'], ['ideas', '💡 أفكار'], ['titles', '✍️ العناوين'],
  ['tags', '🏷️ التاجات'], ['competitors', '⚔️ المنافسين'], ['saved', '⭐ المحفوظات'],
  ['earnings', '💰 الأرباح'], ['settings', '⚙️ الإعدادات'],
];

function toast(msg, ms = 3000) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms); }
const loading = (msg = 'بيحمّل…') => `<div class="card"><span class="spin"></span> ${esc(msg)}</div>`;
const errBox = (e) => `<div class="err">⚠️ ${esc(e.message || e)}${e.code === 'nokey' || e.code === 'key' ? ' — <a href="#settings" style="color:#fff">افتح الإعدادات</a>' : ''}</div>`;
const scoreCircle = (n, label) => { const s = L.scoreLabel(n); return `<div><div class="score ${s.cls}">${n}</div><div class="lbl">${esc(label)} · ${s.text}</div></div>`; };
const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`;
const vlink = (v) => `<div class="vt"><img loading="lazy" src="${esc(v.thumb)}" alt=""><div><a href="https://youtu.be/${v.id}" target="_blank" rel="noopener">${esc(v.title)}</a><div class="muted" style="font-size:12px">${esc(v.channelTitle)} · ${new Date(v.publishedAt).toLocaleDateString('ar-EG')}</div></div></div>`;
function bars(vals) { const m = Math.max(...vals, 1); return `<div class="bars">${vals.map((v) => `<div title="${L.fmtNum(v)}" style="height:${Math.max(2, (v / m) * 100)}%"></div>`).join('')}</div>`; }
const region = () => store.get('region', 'EG');
const lang = () => store.get('lang', 'ar');

// ---------- Saved items ----------
const saved = { list: () => store.get('saved', []), add(item) { const l = saved.list(); if (!l.find((x) => x.type === item.type && x.key === item.key)) { l.unshift({ ...item, at: Date.now() }); store.set('saved', l); } toast('اتحفظ ⭐'); }, remove(type, key) { store.set('saved', saved.list().filter((x) => !(x.type === type && x.key === key))); } };

function videoTable(videos, { extra } = {}) {
  return `<div class="scroll"><table><tr><th>الفيديو</th><th>مشاهدات</th><th>مشاهدة/ساعة</th><th>تفاعل</th><th>المدة</th>${extra ? `<th>${extra.h}</th>` : ''}<th></th></tr>
  ${videos.map((v) => `<tr><td>${vlink(v)}</td><td>${L.fmtNum(v.views)}</td><td>${L.fmtNum(L.viewsPerHour(v))}</td><td>${L.engagementRate(v).toFixed(1)}%</td><td>${L.fmtDuration(v.duration)}</td>${extra ? `<td>${extra.f(v)}</td>` : ''}<td><button class="ghost" data-act="analyze" data-id="${v.id}">تحليل</button></td></tr>`).join('')}</table></div>`;
}

// ---------- Views ----------
const V = {};

V.keywords = (q = '') => {
  view.innerHTML = `<div class="card"><h2>🔑 بحث الكلمات المفتاحية</h2>
  <form class="row" id="f"><input class="grow" id="q" placeholder="اكتب كلمة… مثلاً: قصص رعب" value="${esc(q)}" autocomplete="off"><button class="btn">ابحث</button></form>
  <div id="live"></div></div><div id="out"></div>`;
  const qi = $('#q'); let t;
  qi.oninput = () => { clearTimeout(t); t = setTimeout(async () => { const s = await A.suggest(qi.value, { hl: lang(), gl: region() }); $('#live').innerHTML = s.slice(0, 8).map((x) => `<span class="chip" data-kw="${esc(x)}">${esc(x)}</span>`).join(''); }, 250); };
  $('#f').onsubmit = (e) => { e.preventDefault(); location.hash = 'keywords/' + encodeURIComponent(qi.value.trim()); };
  if (q) runKeyword(q);
};

async function runKeyword(q) {
  const out = $('#out'); out.innerHTML = loading('بنحلل الكلمة…');
  try {
    const opts = { hl: lang(), gl: region() };
    // Keyless signals first (work with no API key)
    const [exp, trends] = await Promise.all([
      A.expandSuggest(q, opts),
      A.trendsVolume(q, { geo: region(), hl: lang() }),
    ]);
    // Search enrichment needs a key — optional
    let search = null, keyMsg = '';
    try { search = await A.searchVideos(q, { max: 25, regionCode: region(), relevanceLanguage: lang() }); }
    catch (e) { if (['nokey', 'key', 'quota', 'http'].includes(e.code)) keyMsg = e.message; else throw e; }
    const hasSearch = !!search;
    const vids = hasSearch ? search.videos : [];
    let subsBy = new Map();
    if (hasSearch) { const chans = await A.getChannels(vids.map((v) => v.channelId)); subsBy = new Map(chans.map((c) => [c.id, c.subs || 0])); }
    const vol = L.volumeScoreV2({ positions: exp.positions, childCount: exp.childCount, googleChildCount: exp.googleChildCount, trends: trends?.value ?? null });
    const volume = vol.score; const volReal = vol.source === 'trends';
    const competition = hasSearch ? L.competitionScore({
      medianViews: L.median(vids.map((v) => v.views)),
      medianSubs: L.median(vids.map((v) => subsBy.get(v.channelId) || 0)),
      exactTitleShare: vids.length ? vids.filter((v) => v.title.toLowerCase().includes(q.toLowerCase())).length / vids.length : 0,
      totalResults: search.total,
    }) : null;
    const overall = hasSearch ? L.overallScore(volume, competition) : volume;
    const tags = hasSearch ? L.topTags(vids, 25) : [];
    const recent = vids.filter((v) => L.hoursSince(v.publishedAt) < 24 * 30).length;
    const allRel = exp.related.slice(0, 30);
    const rising = (trends?.rising || []).slice(0, 12);
    out.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2>«${esc(q)}»</h2><button class="ghost" data-act="save" data-type="keyword" data-key="${esc(q)}" data-meta="${overall}">⭐ احفظ</button></div>
      <div class="grid">${scoreCircle(overall, hasSearch ? 'السكور العام' : 'السكور (حجم فقط)')}${scoreCircle(volume, volReal ? 'حجم البحث (Trends)' : 'حجم البحث (تقدير)')}${hasSearch ? scoreCircle(100 - competition, 'سهولة المنافسة') : ''}</div>
      <div class="muted" style="font-size:12px;margin-top:8px">${volReal ? '✔ حجم البحث مبني على بيانات Google Trends حقيقية (متوسط آخر 12 شهر على يوتيوب).' : 'ℹ️ حجم البحث تقدير من اتساع وعمق اقتراحات يوتيوب وجوجل (' + exp.childCount + '+' + exp.googleChildCount + ' كلمة طويلة).'}</div>
      ${hasSearch ? `<div class="grid" style="margin-top:12px">${stat(L.fmtNum(search.total), 'نتايج')}${stat(L.fmtNum(L.median(vids.map((v) => v.views))), 'متوسط مشاهدات أول 25')}${stat(L.fmtNum(L.median(vids.map((v) => subsBy.get(v.channelId) || 0))), 'متوسط مشتركين القنوات')}${stat(recent, 'فيديوهات آخر 30 يوم')}</div>` : `<div class="err" style="margin-top:12px">ℹ️ المنافسة وأعلى الفيديوهات محتاجة مفتاح YouTube API (ضيفه بعدين من <a href="#settings" style="color:#fff">الإعدادات</a>). باقي التحليل تحت شغّال بدون مفتاح.</div>`}</div>
      <div class="card"><h3>كلمات مرتبطة (${allRel.length})</h3>${allRel.map((x) => `<span class="chip" data-kw="${esc(x)}">${esc(x)}</span>`).join('') || '<span class="muted">مفيش</span>'}</div>
      ${rising.length ? `<div class="card"><h3>🔺 كلمات صاعدة (Trends)</h3>${rising.map((r) => `<span class="chip" data-kw="${esc(r.query || r)}">${esc(r.query || r)}${r.value ? ` <span class="pos">+${esc(r.value)}</span>` : ''}</span>`).join('')}</div>` : ''}
      <div class="card"><a class="btn" href="#ideas/${encodeURIComponent(q)}">💡 هات أفكار فيديوهات من الكلمة دي</a></div>
      ${tags.length ? `<div class="card"><h3>أكتر التاجات استخدامًا عند المنافسين</h3>${tags.map((t) => `<span class="tag">${esc(t.tag)} <span class="muted">×${t.n}</span></span>`).join('')}<div style="margin-top:8px"><button class="ghost" data-act="copy" data-text="${esc(tags.map((t) => t.tag).join(', '))}">📋 انسخ التاجات</button></div></div>` : ''}
      ${hasSearch ? `<div class="card"><h3>أعلى الفيديوهات</h3>${videoTable(vids, { extra: { h: 'مشتركين', f: (v) => L.fmtNum(subsBy.get(v.channelId)) } })}</div>` : ''}`;
  } catch (e) { out.innerHTML = errBox(e); }
}

V.video = (id = '') => {
  view.innerHTML = `<div class="card"><h2>🎬 تحليل فيديو</h2><form class="row" id="f"><input class="grow" id="q" placeholder="رابط الفيديو أو الـ ID" value="${esc(id)}"><input id="kw" placeholder="الكلمة المفتاحية (اختياري)"><button class="btn">حلّل</button></form></div><div id="out"></div>`;
  $('#f').onsubmit = (e) => { e.preventDefault(); const vid = L.parseVideoId($('#q').value); if (!vid) return toast('الرابط مش صحيح'); location.hash = 'video/' + vid + ($('#kw').value ? '/' + encodeURIComponent($('#kw').value) : ''); };
  if (id) runVideo(id, decodeURIComponent(location.hash.split('/')[2] || ''));
};
async function runVideo(id, kw) {
  const out = $('#out'); out.innerHTML = loading();
  try {
    const [v] = await A.getVideos([id]);
    if (!v) throw new Error('الفيديو مش موجود');
    const [ch] = await A.getChannels([v.channelId]);
    const seo = L.videoSeo(v, kw);
    const ts = L.scoreTitle(v.title, kw || v.tags[0] || '');
    const chapters = L.extractChapters(v.description);
    const earn = L.estimateEarnings(v.views);
    out.innerHTML = `<div class="card">${vlink(v)}<div class="row" style="margin-top:10px"><button class="ghost" data-act="save" data-type="video" data-key="${v.id}" data-meta="${esc(v.title)}">⭐ احفظ</button><a class="ghost" href="#channel/${v.channelId}">📺 القناة</a></div></div>
      <div class="card"><div class="grid">${scoreCircle(seo.score, 'سكور SEO')}${scoreCircle(ts.score, 'سكور العنوان')}</div>
      <div class="grid" style="margin-top:12px">${stat(L.fmtNum(v.views), 'مشاهدات')}${stat(L.fmtNum(L.viewsPerHour(v)), 'مشاهدة/ساعة')}${stat(L.fmtNum(v.likes), 'لايكات')}${stat(L.fmtNum(v.comments), 'تعليقات')}${stat(L.engagementRate(v).toFixed(2) + '%', 'نسبة التفاعل')}${stat(L.fmtDuration(v.duration), 'المدة')}${stat(ch?.subs ? (v.views / ch.subs).toFixed(2) + 'x' : '—', 'مشاهدات ÷ مشتركين')}${stat('$' + L.fmtNum(earn.low) + '–' + L.fmtNum(earn.high), 'أرباح تقديرية')}</div></div>
      <div class="card"><h3>فحص الـ SEO</h3>${seo.checks.map((c) => `<div class="chk"><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✔' : '✘'}</span> ${esc(c.label)}</div>`).join('')}
      <h3>فحص العنوان</h3>${ts.checks.map((c) => `<div class="chk"><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✔' : '✘'}</span> ${esc(c.msg)}</div>`).join('')}</div>
      <div class="card"><h3>التاجات (${v.tags.length})</h3>${v.tags.map((t) => `<span class="chip" data-kw="${esc(t)}">${esc(t)}</span>`).join('') || '<span class="muted">الفيديو مفيهوش تاجات</span>'}
      ${v.tags.length ? `<div style="margin-top:8px"><button class="ghost" data-act="copy" data-text="${esc(v.tags.join(', '))}">📋 انسخ التاجات</button></div>` : ''}</div>
      ${chapters.length ? `<div class="card"><h3>الـ Chapters</h3>${chapters.map((c) => `<div class="chk"><b>${esc(c.t)}</b> ${esc(c.title)}</div>`).join('')}</div>` : ''}
      <div class="card"><h3>الوصف</h3><div style="white-space:pre-wrap;font-size:13px" class="muted">${esc(v.description) || '—'}</div></div>`;
  } catch (e) { out.innerHTML = errBox(e); }
}

V.channel = (ref = '') => {
  view.innerHTML = `<div class="card"><h2>📺 تحليل قناة</h2><form class="row" id="f"><input class="grow" id="q" placeholder="@handle أو رابط القناة" value="${esc(decodeURIComponent(ref))}"><button class="btn">حلّل</button></form></div><div id="out"></div>`;
  $('#f').onsubmit = (e) => { e.preventDefault(); location.hash = 'channel/' + encodeURIComponent($('#q').value.trim()); };
  if (ref) runChannel(decodeURIComponent(ref));
};
async function runChannel(ref) {
  const out = $('#out'); out.innerHTML = loading();
  try {
    const ch = await A.resolveChannel(ref);
    if (!ch) throw new Error('القناة مش موجودة');
    const vids = await A.channelVideos(ch, 50);
    const views = vids.map((v) => v.views);
    const med = L.median(views);
    const best = [...vids].sort((a, b) => b.views - a.views).slice(0, 10);
    const tags = L.topTags(vids, 20);
    const shorts = vids.filter((v) => v.duration <= 60).length;
    const days = Array(7).fill(0); vids.forEach((v) => days[new Date(v.publishedAt).getDay()]++);
    const dn = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
    const earn = L.estimateEarnings(views.reduce((a, b) => a + b, 0));
    out.innerHTML = `<div class="card"><div class="row"><img src="${esc(ch.thumb)}" style="width:64px;height:64px;border-radius:50%"><div class="grow" style="flex:1"><h2 style="margin:0">${esc(ch.title)}</h2><div class="muted">${esc(ch.handle || '')} ${ch.country ? '· ' + esc(ch.country) : ''} · من ${new Date(ch.createdAt).getFullYear()}</div></div>
      <button class="ghost" data-act="compete" data-id="${ch.id}">⚔️ ضيف منافس</button><button class="ghost" data-act="save" data-type="channel" data-key="${ch.id}" data-meta="${esc(ch.title)}">⭐</button></div></div>
      <div class="card"><div class="grid">${stat(ch.subs == null ? 'مخفي' : L.fmtNum(ch.subs), 'مشتركين')}${stat(L.fmtNum(ch.views), 'إجمالي المشاهدات')}${stat(L.fmtNum(ch.videoCount), 'فيديوهات')}${stat(L.fmtNum(med), 'متوسط مشاهدات آخر 50')}${stat(L.uploadsPerWeek(vids).toFixed(1), 'فيديو/أسبوع')}${stat(L.avg(vids.map(L.engagementRate)).toFixed(2) + '%', 'متوسط التفاعل')}${stat(ch.subs ? (med / ch.subs * 100).toFixed(1) + '%' : '—', 'مشاهدات ÷ مشتركين')}${stat(shorts + '/' + vids.length, 'شورتس')}${stat('$' + L.fmtNum(earn.low) + '–' + L.fmtNum(earn.high), 'أرباح آخر 50 (تقدير)')}</div></div>
      <div class="card"><h3>مشاهدات آخر ${vids.length} فيديو (من الأقدم للأحدث)</h3>${bars([...views].reverse())}</div>
      <div class="card"><h3>أيام النشر</h3>${days.map((n, i) => `<span class="tag">${dn[i]}: ${n}</span>`).join('')}</div>
      <div class="card"><h3>أكتر التاجات</h3>${tags.map((t) => `<span class="chip" data-kw="${esc(t.tag)}">${esc(t.tag)} ×${t.n}</span>`).join('') || '<span class="muted">مفيش</span>'}</div>
      <div class="card"><h3>أفضل 10 فيديوهات</h3>${videoTable(best, { extra: { h: 'مقارنة بالمتوسط', f: (v) => `<span class="${v.views >= med ? 'pos' : 'neg'}">${med ? (v.views / med).toFixed(1) : 0}x</span>` } })}</div>
      <div class="card"><h3>كل الفيديوهات الأخيرة</h3>${videoTable(vids)}</div>`;
  } catch (e) { out.innerHTML = errBox(e); }
}

V.trending = async () => {
  view.innerHTML = `<div class="card"><h2>🔥 الترند</h2><div class="row"><select id="rg">${REGIONS.map(([c, n]) => `<option value="${c}" ${c === region() ? 'selected' : ''}>${n}</option>`).join('')}</select><select id="cat"><option value="">كل الأقسام</option></select><button class="btn" id="go">اعرض</button></div></div><div id="out"></div>`;
  const load = async () => { $('#out').innerHTML = loading(); try { const v = await A.trending({ regionCode: $('#rg').value, categoryId: $('#cat').value }); $('#out').innerHTML = `<div class="card">${videoTable(v)}</div>`; } catch (e) { $('#out').innerHTML = errBox(e); } };
  $('#go').onclick = load;
  $('#rg').onchange = async () => { try { const c = await A.categories($('#rg').value); $('#cat').innerHTML = '<option value="">كل الأقسام</option>' + c.map((x) => `<option value="${x.id}">${esc(x.title)}</option>`).join(''); } catch {} };
  $('#rg').onchange(); load();
};

V.outliers = (q = '') => {
  view.innerHTML = `<div class="card"><h2>🚀 Outliers — الفيديوهات اللي كسرت حجم قناتها</h2><form class="row" id="f"><input class="grow" id="q" placeholder="النيش… مثلاً: قصص رعب" value="${esc(decodeURIComponent(q))}"><select id="per"><option value="30">آخر 30 يوم</option><option value="90" selected>آخر 90 يوم</option><option value="365">آخر سنة</option></select><button class="btn">ابحث</button></form></div><div id="out"></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const out = $('#out'); out.innerHTML = loading();
    try {
      const after = new Date(Date.now() - $('#per').value * 864e5).toISOString();
      const { videos } = await A.searchVideos($('#q').value, { max: 50, order: 'viewCount', publishedAfter: after, regionCode: region(), relevanceLanguage: lang() });
      const chans = await A.getChannels(videos.map((v) => v.channelId)); const sb = new Map(chans.map((c) => [c.id, c.subs || 0]));
      const rows = videos.map((v) => ({ ...v, ratio: v.views / Math.max(sb.get(v.channelId) || 1, 1) })).sort((a, b) => b.ratio - a.ratio);
      out.innerHTML = `<div class="card">${videoTable(rows, { extra: { h: 'مضاعف المشتركين', f: (v) => `<b class="${v.ratio >= 3 ? 'pos' : ''}">${v.ratio.toFixed(1)}x</b> <span class="muted">(${L.fmtNum(sb.get(v.channelId))})</span>` } })}</div>`;
    } catch (e) { out.innerHTML = errBox(e); }
  };
  if (q) $('#f').requestSubmit();
};

V.ideas = (q = '') => {
  view.innerHTML = `<div class="card"><h2>💡 أفكار فيديوهات</h2><form class="row" id="f"><input class="grow" id="q" placeholder="النيش أو الموضوع… مثلاً: قصص رعب" value="${esc(decodeURIComponent(q))}"><button class="btn">هات أفكار</button></form><p class="muted" style="font-size:12px">أفكار حقيقية مبنية على أسئلة الجمهور في بحث يوتيوب وجوجل.</p></div><div id="out"></div>`;
  $('#f').onsubmit = (e) => { e.preventDefault(); location.hash = 'ideas/' + encodeURIComponent($('#q').value.trim()); };
  if (q) runIdeas(decodeURIComponent(q));
};
async function runIdeas(q) {
  const out = $('#out'); out.innerHTML = loading('بنجمع الأفكار…');
  try {
    const [idea, trends] = await Promise.all([
      A.videoIdeas(q, { hl: lang(), gl: region() }),
      A.trendsVolume(q, { geo: region(), hl: lang() }),
    ]);
    const rising = (trends?.rising || []).slice(0, 12);
    const list = (title, arr) => `<div class="card"><div class="row" style="justify-content:space-between"><h3>${title} (${arr.length})</h3>${arr.length ? `<button class="ghost" data-act="copy" data-text="${esc(arr.join('\n'))}">📋 انسخ</button>` : ''}</div>${arr.map((x) => `<div class="chk row" style="justify-content:space-between"><span>${esc(x)}</span><span><b class="muted">${L.scoreTitle(x, q).score}</b> <button class="ghost" data-kw="${esc(x)}">حلّل</button></span></div>`).join('') || '<span class="muted">مفيش</span>'}</div>`;
    out.innerHTML = list('❓ أسئلة الجمهور', idea.questions) + list('📋 قوائم ومقارنات', idea.lists) +
      (rising.length ? `<div class="card"><h3>🔺 صاعدة الآن (Trends)</h3>${rising.map((r) => `<span class="chip" data-kw="${esc(r.query || r)}">${esc(r.query || r)}${r.value ? ` <span class="pos">+${esc(r.value)}</span>` : ''}</span>`).join('')}</div>` : '');
  } catch (e) { out.innerHTML = errBox(e); }
}
V.titles = () => {
  view.innerHTML = `<div class="card"><h2>✍️ مقيّم ومولّد العناوين</h2><input id="kw" placeholder="الكلمة المفتاحية" style="width:100%;margin-bottom:8px"><textarea id="t" placeholder="اكتب العنوان هنا…"></textarea><div id="res"></div></div>
  <div class="card"><h3>أفكار عناوين للكلمة دي</h3><div id="ideas" class="muted">اكتب كلمة مفتاحية</div></div>`;
  const upd = () => {
    const t = $('#t').value, k = $('#kw').value;
    if (t) { const r = L.scoreTitle(t, k); $('#res').innerHTML = `<div style="margin:12px 0">${scoreCircle(r.score, 'سكور العنوان')}</div>${r.checks.map((c) => `<div class="chk"><span class="${c.ok ? 'ok' : 'no'}">${c.ok ? '✔' : '✘'}</span> ${esc(c.msg)}</div>`).join('')}`; } else $('#res').innerHTML = '';
    const ideas = L.generateTitles(k, lang());
    $('#ideas').innerHTML = ideas.length ? ideas.map((x) => `<div class="chk row" style="justify-content:space-between"><span>${esc(x)}</span><span><b>${L.scoreTitle(x, k).score}</b> <button class="ghost" data-act="usetitle" data-text="${esc(x)}">استخدم</button></span></div>`).join('') : 'اكتب كلمة مفتاحية';
  };
  $('#t').oninput = upd; $('#kw').oninput = upd;
  $('#ideas').onclick = (e) => { const b = e.target.closest('[data-act=usetitle]'); if (b) { $('#t').value = b.dataset.text; upd(); } };
};

V.tags = () => {
  view.innerHTML = `<div class="card"><h2>🏷️ مولّد التاجات</h2><form class="row" id="f"><input class="grow" id="q" placeholder="موضوع الفيديو"><button class="btn">ولّد</button></form></div><div id="out"></div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const q = $('#q').value.trim(); if (!q) return; const out = $('#out'); out.innerHTML = loading();
    try {
      const opts = { hl: lang(), gl: region() };
      const sugs = [...new Set((await Promise.all([q, q + ' ', ...'ابتثجحخدرس'.slice(0, 3).split('').map((c) => q + ' ' + c)].map((x) => A.suggest(x, opts)))).flat())];
      let comp = [];
      try { const { videos } = await A.searchVideos(q, { max: 15 }); comp = L.topTags(videos, 25).map((t) => t.tag); } catch (er) { if (er.code !== 'nokey') throw er; }
      const all = [...new Set([q.toLowerCase(), ...sugs.map((s) => s.toLowerCase()), ...comp])];
      let total = 0; const picked = all.filter((t) => (total += t.length + 1) <= 500);
      out.innerHTML = `<div class="card"><h3>${picked.length} تاج (${picked.join(',').length}/500 حرف)</h3>${picked.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}<div style="margin-top:10px"><button class="btn" data-act="copy" data-text="${esc(picked.join(', '))}">📋 انسخ الكل</button></div>${comp.length ? '' : '<p class="muted">ضيف API Key عشان تجيب تاجات المنافسين كمان.</p>'}</div>`;
    } catch (er) { out.innerHTML = errBox(er); }
  };
};

V.competitors = async () => {
  const ids = store.get('competitors', []);
  view.innerHTML = `<div class="card"><h2>⚔️ المنافسين</h2><form class="row" id="f"><input class="grow" id="q" placeholder="@handle أو رابط قناة منافسة"><button class="btn">ضيف</button></form></div><div id="out">${ids.length ? loading() : '<div class="card muted">مفيش منافسين لسه.</div>'}</div>`;
  $('#f').onsubmit = async (e) => { e.preventDefault(); try { const ch = await A.resolveChannel($('#q').value); addCompetitor(ch.id); } catch (er) { toast(er.message); } };
  if (!ids.length) return;
  try {
    const chans = await A.getChannels(ids);
    const snaps = store.get('snaps', {}); const today = new Date().toISOString().slice(0, 10);
    const rows = chans.map((c) => { const hist = snaps[c.id] || []; const prev = hist.filter((h) => h.d !== today).slice(-1)[0]; if (!hist.find((h) => h.d === today)) { hist.push({ d: today, s: c.subs, v: c.views }); snaps[c.id] = hist.slice(-60); } return { c, prev }; });
    store.set('snaps', snaps);
    rows.sort((a, b) => (b.c.subs || 0) - (a.c.subs || 0));
    const delta = (n, p) => (p == null ? '' : ` <span class="${n - p >= 0 ? 'pos' : 'neg'}">(${n - p >= 0 ? '+' : ''}${L.fmtNum(n - p)})</span>`);
    $('#out').innerHTML = `<div class="card scroll"><table><tr><th>القناة</th><th>مشتركين</th><th>مشاهدات</th><th>فيديوهات</th><th>مشاهدة/فيديو</th><th></th></tr>${rows.map(({ c, prev }) => `<tr><td><a href="#channel/${c.id}" class="vt" style="color:inherit"><img src="${esc(c.thumb)}" style="width:40px;height:40px;border-radius:50%">${esc(c.title)}</a></td><td>${L.fmtNum(c.subs)}${delta(c.subs, prev?.s)}</td><td>${L.fmtNum(c.views)}${delta(c.views, prev?.v)}</td><td>${L.fmtNum(c.videoCount)}</td><td>${L.fmtNum(c.views / Math.max(c.videoCount, 1))}</td><td><button class="ghost" data-act="uncompete" data-id="${c.id}">✕</button></td></tr>`).join('')}</table><p class="muted" style="font-size:12px">الأرقام بين القوسين = التغيير من آخر مرة فتحت الصفحة.</p></div>`;
  } catch (er) { $('#out').innerHTML = errBox(er); }
};
function addCompetitor(id) { const l = store.get('competitors', []); if (!l.includes(id)) { l.push(id); store.set('competitors', l); } toast('اتضاف للمنافسين'); if (location.hash === '#competitors') V.competitors(); }

V.saved = () => {
  const l = saved.list();
  const link = (x) => x.type === 'keyword' ? `#keywords/${encodeURIComponent(x.key)}` : x.type === 'video' ? `#video/${x.key}` : `#channel/${x.key}`;
  const ic = { keyword: '🔑', video: '🎬', channel: '📺' };
  view.innerHTML = `<div class="card"><h2>⭐ المحفوظات</h2>${l.length ? l.map((x) => `<div class="chk row" style="justify-content:space-between"><a href="${link(x)}" style="color:var(--tx)">${ic[x.type]} ${esc(x.type === 'keyword' ? x.key : x.meta)}${x.type === 'keyword' && x.meta ? ` <span class="muted">(سكور ${esc(x.meta)})</span>` : ''}</a><button class="ghost" data-act="unsave" data-type="${x.type}" data-key="${esc(x.key)}">✕</button></div>`).join('') : '<p class="muted">مفيش حاجة محفوظة.</p>'}</div>`;
};

V.earnings = () => {
  view.innerHTML = `<div class="card"><h2>💰 حاسبة الأرباح</h2><div class="row"><label>مشاهدات يومية <input id="v" type="number" value="10000"></label><label>RPM من <input id="lo" type="number" step="0.1" value="0.5"></label><label>إلى <input id="hi" type="number" step="0.1" value="4"></label></div><div id="r" class="grid" style="margin-top:12px"></div><p class="muted" style="font-size:12px">RPM = أرباحك لكل 1000 مشاهدة بعد نصيب يوتيوب. الدول العربية غالبًا 0.5–3$، والخليج أعلى.</p></div>`;
  const upd = () => { const v = +$('#v').value || 0, lo = +$('#lo').value || 0, hi = +$('#hi').value || 0; const f = (m) => { const e = L.estimateEarnings(v * m, lo, hi); return '$' + L.fmtNum(e.low) + ' – $' + L.fmtNum(e.high); }; $('#r').innerHTML = stat(f(1), 'يوميًا') + stat(f(30), 'شهريًا') + stat(f(365), 'سنويًا'); };
  view.querySelectorAll('input').forEach((i) => (i.oninput = upd)); upd();
};

const REGIONS = [['EG', 'مصر'], ['SA', 'السعودية'], ['AE', 'الإمارات'], ['KW', 'الكويت'], ['MA', 'المغرب'], ['DZ', 'الجزائر'], ['IQ', 'العراق'], ['JO', 'الأردن'], ['US', 'أمريكا'], ['GB', 'بريطانيا'], ['IN', 'الهند']];
V.settings = () => {
  view.innerHTML = `<div class="card"><h2>⚙️ الإعدادات</h2>
  <h3>YouTube Data API Key</h3><div class="row"><input class="grow" id="key" type="password" placeholder="AIza…" value="${esc(store.get('apiKey', ''))}"><button class="btn" id="sv">احفظ واختبر</button></div><div id="kr"></div>
  <details style="margin-top:8px"><summary class="muted">ازاي أجيب مفتاح مجاني؟</summary><ol class="muted" style="font-size:13px;line-height:1.8"><li>افتح console.cloud.google.com واعمل مشروع جديد.</li><li>من APIs & Services ← Library فعّل «YouTube Data API v3».</li><li>من Credentials ← Create credentials ← API key، وانسخه هنا.</li><li>الحد المجاني 10,000 وحدة يوميًا (بحث الكلمة الواحدة ≈ 102 وحدة).</li></ol></details>
  <h3>Google Trends (حجم بحث حقيقي)</h3><div class="row"><input class="grow" id="px" placeholder="رابط البروكسي ..workers.dev" value="${esc(store.get('proxyUrl', ''))}"><button class="btn" id="svpx">احفظ واختبر</button></div><div id="pxr"></div>
  <details style="margin-top:8px"><summary class="muted">ازاي أفعّله؟ (مرة واحدة)</summary><ol class="muted" style="font-size:13px;line-height:1.8"><li>اعمل حساب مجاني على Cloudflare ← Workers.</li><li>اعمل Worker جديد والصق فيه كود <b>worker.js</b> الموجود في مستودع المشروع.</li><li>انشره وانسخ رابطه (بينتهي بـ workers.dev) وحطه هنا.</li><li>بعدها حجم البحث هيبقى من Google Trends الحقيقي بدل التقدير. البيانات نسبية (٠-١٠٠) وبتتكاش ١٢ ساعة.</li></ol></details>
  <h3>الدولة واللغة</h3><div class="row"><select id="rg">${REGIONS.map(([c, n]) => `<option value="${c}" ${c === region() ? 'selected' : ''}>${n}</option>`).join('')}</select><select id="lg"><option value="ar" ${lang() === 'ar' ? 'selected' : ''}>عربي</option><option value="en" ${lang() === 'en' ? 'selected' : ''}>English</option></select></div>
  <h3>بياناتك</h3><div class="row"><button class="ghost" id="exp">⬇️ تصدير</button><label class="ghost">⬆️ استيراد <input type="file" id="imp" accept=".json" hidden></label></div>
  <h3>الإصدار</h3><p>الإصدار الحالي: <b>${esc(APP_VERSION)}</b> — التطبيق بيتحدث لوحده أول ما ينزل إصدار جديد.</p></div>`;
  $('#rg').onchange = () => store.set('region', $('#rg').value);
  $('#lg').onchange = () => store.set('lang', $('#lg').value);
  $('#svpx').onclick = async () => { store.set('proxyUrl', $('#px').value.trim()); $('#pxr').innerHTML = loading('بنختبر Trends…'); const d = await A.trendsVolume('youtube', { geo: region(), hl: lang() }); $('#pxr').innerHTML = d && typeof d.value === 'number' ? `<p class="ok">✔ شغال — قيمة تجريبية: ${d.value}/100</p>` : '<div class="err">مرجعش رقم. اتأكد من الرابط وإن الـ Worker منشور.</div>'; };
  $('#sv').onclick = async () => { store.set('apiKey', $('#key').value.trim()); $('#kr').innerHTML = loading('بنختبر…'); try { await A.trending({ max: 1, regionCode: region() }); $('#kr').innerHTML = '<p class="ok">✔ المفتاح شغال</p>'; } catch (e) { $('#kr').innerHTML = errBox(e); } };
  $('#exp').onclick = () => { const d = {}; for (const k of ['saved', 'competitors', 'snaps', 'region', 'lang']) d[k] = store.get(k); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })); a.download = 'tubepulse-data.json'; a.click(); };
  $('#imp').onchange = async (e) => { try { const d = JSON.parse(await e.target.files[0].text()); for (const [k, v] of Object.entries(d)) if (v != null) store.set(k, v); toast('اتستورد ✔'); } catch { toast('الملف مش صحيح'); } };
};

// ---------- Global actions ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-kw]'); if (!el) return;
  if (el.dataset.kw) { location.hash = 'keywords/' + encodeURIComponent(el.dataset.kw); return; }
  const d = el.dataset;
  switch (d.act) {
    case 'analyze': location.hash = 'video/' + d.id; break;
    case 'save': saved.add({ type: d.type, key: d.key, meta: d.meta }); break;
    case 'unsave': saved.remove(d.type, d.key); V.saved(); break;
    case 'copy': try { await navigator.clipboard.writeText(d.text); toast('اتنسخ 📋'); } catch { toast('مقدرتش أنسخ'); } break;
    case 'compete': addCompetitor(d.id); break;
    case 'uncompete': store.set('competitors', store.get('competitors', []).filter((x) => x !== d.id)); V.competitors(); break;
  }
});

// ---------- Router ----------
function route() {
  const [name, ...rest] = (location.hash.slice(1) || 'keywords').split('/');
  const tab = V[name] ? name : 'keywords';
  $('#tabs').innerHTML = TABS.map(([k, t]) => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  window.scrollTo(0, 0);
  V[tab](rest.join('/') ? decodeURIComponent(rest[0]) : '');
}
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) location.hash = b.dataset.tab; });
window.addEventListener('hashchange', route);

// ---------- Auto update ----------
async function fetchVersion() { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); return (await r.json()).version; }
async function checkUpdate(manual) {
  try {
    const v = await fetchVersion();
    if (APP_VERSION && v !== APP_VERSION) { toast(`في تحديث جديد ${v} — بيتحدث دلوقتي…`); const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); setTimeout(() => location.reload(), 900); }
    else if (manual) toast(`إنت على آخر إصدار (${APP_VERSION})`);
  } catch { if (manual) toast('مفيش اتصال'); }
}
(async () => {
  try { APP_VERSION = await fetchVersion(); } catch { APP_VERSION = store.get('ver', '?'); }
  store.set('ver', APP_VERSION);
  $('#ver').textContent = 'v' + APP_VERSION;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setInterval(checkUpdate, 60000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkUpdate());
  $('#btnUpdate').onclick = () => checkUpdate(true);
  if (!location.hash) location.hash = 'keywords';
  if (!store.get('apiKey')) toast('شغّال بدون مفتاح — الكلمات والأفكار والعناوين والتاجات والإضافة كلها تمام. ضيف مفتاح من الإعدادات لفتح المنافسة والترند والقنوات.', 7000);
  route();
})();
