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
