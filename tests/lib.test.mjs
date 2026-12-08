import * as L from '../js/lib.js';
import assert from 'node:assert/strict';
const t = (n, f) => { try { f(); console.log('✔', n); } catch (e) { console.log('✘', n, e.message); process.exitCode = 1; } };
t('videoId', () => {
  assert.equal(L.parseVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), 'dQw4w9WgXcQ');
  assert.equal(L.parseVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(L.parseVideoId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(L.parseVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(L.parseVideoId('hello'), null);
});
t('channelRef', () => {
  assert.deepEqual(L.parseChannelRef('@MrBeast'), { handle: '@MrBeast' });
  assert.deepEqual(L.parseChannelRef('https://www.youtube.com/@قصص'), { handle: '@قصص' });
  assert.deepEqual(L.parseChannelRef('https://youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA'), { id: 'UCX6OQ3DkcsbYNE6H8uQQuVA' });
});
t('duration', () => { assert.equal(L.parseDuration('PT1H2M3S'), 3723); assert.equal(L.parseDuration('PT45S'), 45); assert.equal(L.fmtDuration(3723), '1:02:03'); });
t('fmtNum', () => { assert.equal(L.fmtNum(1500), '1.5K'); assert.equal(L.fmtNum(2000000), '2M'); assert.equal(L.fmtNum(12), '12'); });
t('median', () => { assert.equal(L.median([3, 1, 2]), 2); assert.equal(L.median([1, 2, 3, 4]), 2.5); assert.equal(L.median([]), 0); });
t('scores range', () => {
  const v = L.volumeScore([0, 1, -1]); assert.ok(v >= 0 && v <= 100);
  const c = L.competitionScore({ medianViews: 1e5, medianSubs: 1e5, exactTitleShare: .5, totalResults: 1e6 }); assert.ok(c > 0 && c < 100);
  assert.equal(L.overallScore(100, 0), 100);
  assert.ok(L.competitionScore({ medianViews: 1e7, medianSubs: 1e7, exactTitleShare: 1, totalResults: 1e7 }) > L.competitionScore({ medianViews: 100, medianSubs: 100, exactTitleShare: 0, totalResults: 100 }));
});
t('titleScore', () => {
  const good = L.scoreTitle('ازاي تكتب قصة رعب: 5 أسرار مجربة للمبتدئين (2026)', 'قصة رعب');
  const bad = L.scoreTitle('WOW!!!!', 'قصة رعب');
  assert.ok(good.score > 70, 'good=' + good.score); assert.ok(bad.score < 40, 'bad=' + bad.score);
});
t('generateTitles', () => { assert.equal(L.generateTitles('قصص رعب').length, 8); assert.equal(L.generateTitles('').length, 0); assert.match(L.generateTitles('horror', 'en')[0], /horror/); });
t('seo', () => {
  const r = L.videoSeo({ title: 'قصص رعب حقيقية حصلت في مصر - الجزء الأول', description: 'قصص رعب ' + 'x'.repeat(300) + '\n0:00 مقدمة\n1:20 القصة\n5:00 النهاية\nhttps://a.com #رعب', tags: ['قصص رعب', 'a', 'b', 'c', 'd'] }, 'قصص رعب');
  assert.equal(r.score, 100);
});
t('chapters', () => assert.equal(L.extractChapters('0:00 a\n1:02:03 b\nno').length, 2));
t('engagement/vph', () => { assert.equal(L.engagementRate({ views: 1000, likes: 40, comments: 10 }), 5); assert.ok(L.viewsPerHour({ views: 100, publishedAt: new Date(Date.now() - 36e5 * 10).toISOString() }) - 10 < 0.1); });
t('topTags', () => assert.deepEqual(L.topTags([{ tags: ['A', 'b'] }, { tags: ['a'] }])[0], { tag: 'a', n: 2 }));
t('uploadsPerWeek', () => { const d = (n) => new Date(Date.now() - n * 864e5).toISOString(); assert.equal(Math.round(L.uploadsPerWeek([{ publishedAt: d(0) }, { publishedAt: d(7) }, { publishedAt: d(14) }])), 1); });
t('breadthScore', () => { assert.equal(L.breadthScore(0), 0); assert.ok(L.breadthScore(160) >= 99); assert.ok(L.breadthScore(20) > 0 && L.breadthScore(20) < L.breadthScore(100)); });
t('volumeScoreV2', () => {
  const est = L.volumeScoreV2({ positions: [0, 1], childCount: 120, googleChildCount: 80 });
  assert.equal(est.source, 'estimate'); assert.ok(est.score > 60);
  const real = L.volumeScoreV2({ positions: [0, 1], childCount: 120, googleChildCount: 80, trends: 20 });
  assert.equal(real.source, 'trends'); assert.ok(real.score < est.score, 'trends should pull score toward real value');
  assert.equal(L.volumeScoreV2({ positions: [-1], childCount: 0, googleChildCount: 0 }).score, 0);
});
