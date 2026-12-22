'use strict';
// Splitting a YouTube video title into artist and song.

const NOISE = /\s*[([](?:official|officiel|оф+ициальн\S*|music|lyrics?|lyric|audio|video|visuali[sz]er|клип|аудио|видео|hd|hq|4k|\s|-|\/)+[)\]]/gi;

// Music uploads overwhelmingly follow "Artist - Title"; fall back to the channel name.
function splitTitle(rawTitle, channel) {
  const raw = String(rawTitle || '').trim();
  const isTopic = /\s-\sTopic$/i.test(channel || '');
  let artist = String(channel || '').replace(/\s-\sTopic$/i, '').replace(/VEVO$/, '').trim();
  let title = raw;
  const m = /^(.{1,70}?)\s[-–—]\s(.+)$/.exec(raw);
  if (m && !isTopic) { artist = m[1].trim(); title = m[2].trim(); }
  title = title.replace(NOISE, '').trim() || title;
  return { artist: artist || 'YouTube', title };
}

module.exports = { splitTitle };
