import { parseDuration, parseChannelRef } from './lib.js';

const BASE = 'https://www.googleapis.com/youtube/v3/';
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem('tp_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tp_' + k, JSON.stringify(v)); } catch {} },
};

export class ApiError extends Error {
  constructor(msg, code) { super(msg); this.code = code; }
}

async function yt(endpoint, params) {
  const key = store.get('apiKey');
  if (!key) throw new ApiError('حط YouTube API Key الأول من الإعدادات', 'nokey');
  const u = new URL(BASE + endpoint);
  for (const [k, v] of Object.entries({ ...params, key })) if (v !== undefined && v !== '') u.searchParams.set(k, v);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const reason = j?.error?.errors?.[0]?.reason || '';
    if (reason === 'quotaExceeded') throw new ApiError('الكوتا اليومية للـ API خلصت. جرّب بكرة أو استخدم مفتاح تاني.', 'quota');
    if (reason === 'keyInvalid' || r.status === 400) throw new ApiError('الـ API Key غلط أو مش مفعّل لـ YouTube Data API v3.', 'key');
    throw new ApiError(j?.error?.message || `خطأ ${r.status}`, 'http');
  }
  return j;
}

const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export function mapVideo(it) {
  const s = it.snippet || {}, st = it.statistics || {}, cd = it.contentDetails || {};
  return {
    id: it.id,
    title: s.title || '',
    description: s.description || '',
    tags: s.tags || [],
    channelId: s.channelId,
    channelTitle: s.channelTitle,
    publishedAt: s.publishedAt,
    thumb: s.thumbnails?.medium?.url || s.thumbnails?.default?.url || '',
    categoryId: s.categoryId,
    duration: parseDuration(cd.duration),
    views: Number(st.viewCount || 0),
    likes: Number(st.likeCount || 0),
    comments: Number(st.commentCount || 0),
    lang: s.defaultAudioLanguage || s.defaultLanguage || '',
  };
}
export function mapChannel(it) {
  const s = it.snippet || {}, st = it.statistics || {};
  return {
    id: it.id,
    title: s.title,
    handle: s.customUrl,
    description: s.description || '',
    thumb: s.thumbnails?.medium?.url || s.thumbnails?.default?.url || '',
    country: s.country || '',
    createdAt: s.publishedAt,
    subs: st.hiddenSubscriberCount ? null : Number(st.subscriberCount || 0),
    views: Number(st.viewCount || 0),
    videoCount: Number(st.videoCount || 0),
    uploads: it.contentDetails?.relatedPlaylists?.uploads,
  };
}

export async function getVideos(ids) {
  const out = [];
  for (const c of chunk([...new Set(ids)], 50)) {
    const j = await yt('videos', { part: 'snippet,statistics,contentDetails', id: c.join(','), maxResults: 50 });
    out.push(...(j.items || []).map(mapVideo));
  }
  return out;
}
export async function getChannels(ids) {
  const out = [];
  for (const c of chunk([...new Set(ids)], 50)) {
    const j = await yt('channels', { part: 'snippet,statistics,contentDetails', id: c.join(','), maxResults: 50 });
    out.push(...(j.items || []).map(mapChannel));
  }
  return out;
}
export async function resolveChannel(input) {
  const ref = parseChannelRef(input);
  if (!ref) throw new ApiError('اكتب رابط القناة أو @handle', 'input');
  if (ref.id) return (await getChannels([ref.id]))[0];
  if (ref.handle) {
    const j = await yt('channels', { part: 'snippet,statistics,contentDetails', forHandle: ref.handle });
    if (j.items?.[0]) return mapChannel(j.items[0]);
  }
  const q = ref.query || ref.handle;
  const s = await yt('search', { part: 'snippet', type: 'channel', q, maxResults: 1 });
  const id = s.items?.[0]?.snippet?.channelId || s.items?.[0]?.id?.channelId;
  if (!id) throw new ApiError('القناة مش موجودة', 'notfound');
  return (await getChannels([id]))[0];
}
export async function channelVideos(ch, max = 50) {
  if (!ch.uploads) return [];
  const j = await yt('playlistItems', { part: 'contentDetails', playlistId: ch.uploads, maxResults: Math.min(max, 50) });
  const ids = (j.items || []).map((i) => i.contentDetails.videoId);
  return getVideos(ids);
}
export async function searchVideos(q, { max = 25, order = 'relevance', publishedAfter, regionCode, relevanceLanguage, type = 'video' } = {}) {
  const j = await yt('search', { part: 'snippet', type, q, maxResults: max, order, publishedAfter, regionCode, relevanceLanguage });
  const ids = (j.items || []).map((i) => i.id.videoId).filter(Boolean);
  const videos = await getVideos(ids);
  const byId = new Map(videos.map((v) => [v.id, v]));
  return { total: j.pageInfo?.totalResults || 0, videos: ids.map((i) => byId.get(i)).filter(Boolean) };
}
export async function trending({ regionCode = 'EG', categoryId, max = 50 } = {}) {
  const j = await yt('videos', { part: 'snippet,statistics,contentDetails', chart: 'mostPopular', regionCode, videoCategoryId: categoryId, maxResults: max });
  return (j.items || []).map(mapVideo);
}
export async function categories(regionCode = 'EG') {
  const j = await yt('videoCategories', { part: 'snippet', regionCode, hl: 'ar' });
  return (j.items || []).filter((c) => c.snippet.assignable).map((c) => ({ id: c.id, title: c.snippet.title }));
}

// Autocomplete via JSONP (no CORS on this endpoint)
export function suggest(q, { hl = 'ar', gl = 'EG' } = {}) {
  return new Promise((resolve) => {
    if (!q) return resolve([]);
    const cb = 'tp_cb_' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = (v) => { delete window[cb]; s.remove(); resolve(v); };
    window[cb] = (d) => done((d?.[1] || []).map((x) => (Array.isArray(x) ? x[0] : x)));
    s.onerror = () => done([]);
    s.src = `https://suggestqueries.google.com/complete/search?client=youtube&ds=yt&hl=${hl}&gl=${gl}&q=${encodeURIComponent(q)}&jsonp=${cb}`;
    document.head.appendChild(s);
    setTimeout(() => window[cb] && done([]), 6000);
  });
}
