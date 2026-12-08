// MAIN world: reads YouTube's own page data and relays it to the isolated content script.
(function () {
  function send() {
    const r = window.ytInitialPlayerResponse;
    if (!r || !r.videoDetails) return false;
    const vd = r.videoDetails, mf = (r.microformat && r.microformat.playerMicroformatRenderer) || {};
    window.postMessage({ __tubepulse: 'video', data: {
      id: vd.videoId, title: vd.title || '', keywords: vd.keywords || [], views: +vd.viewCount || 0,
      len: +vd.lengthSeconds || 0, channel: vd.author || '', channelId: vd.channelId || '',
      cat: mf.category || '', pub: mf.publishDate || '', desc: vd.shortDescription || ''
    } }, '*');
    return true;
  }
  if (!send()) { let n = 0; const iv = setInterval(() => { if (send() || ++n > 30) clearInterval(iv); }, 400); }
  window.addEventListener('yt-navigate-finish', () => { let n = 0; const iv = setInterval(() => { if (send() || ++n > 20) clearInterval(iv); }, 400); });
})();
