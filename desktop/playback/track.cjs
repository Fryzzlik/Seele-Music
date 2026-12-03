function publicTrack(input) {
  if (!input || typeof input !== 'object') return null;
  const duration = Number(input.duration);
  const knownDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (input.source === 'youtube' && typeof input.video === 'string' && /^[\w-]{11}$/.test(input.video)) {
    return {source:'youtube', sid:input.video, id:'youtube:'+input.video, duration:knownDuration};
  }
  if (input.source !== 'soundcloud' || typeof input.url !== 'string' || input.url.length > 512) return null;
  try {
    const url = new URL(input.url);
    if (!['https://soundcloud.com','https://www.soundcloud.com','https://m.soundcloud.com'].includes(url.origin) ||
        url.username || url.password || url.searchParams.has('secret_token') ||
        !/^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname) || /\/(sets|tracks|likes)\/?$/.test(url.pathname)) return null;
    const canonical = 'https://soundcloud.com'+url.pathname.replace(/\/$/,'');
    return {source:'soundcloud', url:canonical, id:canonical, duration:knownDuration};
  } catch {return null;}
}

function trackUrl(track) {
  return track.source==='youtube' ? 'https://www.youtube.com/watch?v='+track.sid : track.url;
}

module.exports = {publicTrack, trackUrl};
