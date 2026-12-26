const origins = {
  youtube: 'https://www.youtube.com',
  soundcloud: 'https://soundcloud.com',
  spotify: 'https://open.spotify.com'
};
const idPattern = /^[\w-]{11}$/;
const spotifyPattern = /^[a-zA-Z0-9]{10,35}$/;
const htmlHeaders = { 'Accept-Language': 'en-US,en;q=0.8', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36' };
const decode = s => String(s || '').replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, entity => {
  const known = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
  const value = entity.toLowerCase();
  const code = value.startsWith('&#x') ? parseInt(value.slice(3),16) : parseInt(value.slice(2),10);
  return known[value] || (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity);
});
const clean = s => decode(s).replace(/\s+/g,' ').trim();
const https = s => typeof s === 'string' && /^https:\/\//i.test(s) ? s : '';
const normalize = value => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const queryWords = value => [...new Set(normalize(value).split(' ').filter(word => word.length > 1))];
function overlap(query, text) {
  const words = queryWords(query);
  if (!words.length) return 0;
  const candidate = new Set(queryWords(text));
  return words.filter(word => candidate.has(word)).length / words.length;
}

async function getHtml(endpoint, timeout=7200) {
  const response = await fetch(endpoint, {headers: htmlHeaders, signal: AbortSignal.timeout(timeout)});
  if (!response.ok) throw new Error('Upstream ' + response.status);
  return response.text();
}
function parseScript(html, pattern) {
  try { return JSON.parse(html.match(pattern)?.[1] || 'null'); } catch { return null; }
}
const renderedText = field => field?.simpleText || field?.runs?.map(run => run.text).join('') || '';
const youtubeFilters={tracks:'EgIQAQ==',artists:'EgIQAg==',playlists:'EgIQAw=='};
const typesForSearch=['tracks','artists','playlists','albums'];
const resultGroups=()=>({tracks:[],artists:[],playlists:[],albums:[]});
const youtubeId=/^[\w-]{10,100}$/;
function thumbnail(value) {
  const src=value?.thumbnails?.at(-1)?.url || value?.sources?.at(-1)?.url;
  return https(src) || (typeof src==='string' && src.startsWith('//') ? 'https:'+src : '');
}
const durationText = value => /^\d+(?::\d\d)+$/.test(value) ? value.split(':').reduce((n,s)=>n*60+Number(s),0) : 0;
function youtubeResults(html) {
  const data = parseScript(html, /(?:var\s+ytInitialData\s*=\s*)(\{[\s\S]+?\});\s*<\/script>/);
  if(!data)throw new Error('YouTube results unavailable');
  const items=resultGroups();
  const seen=new Set();
  const add=(kind,id,entry)=>{
    if(!id || !entry.title || seen.has(kind+id) || items[kind].length>=45)return;
    seen.add(kind+id);
    items[kind].push({id:'youtube:'+id,platform:'youtube',...entry});
  };
  const addVideo=(id,title,artist,duration,cover)=>{
    if(!idPattern.test(id||''))return;
    add('tracks',id,{title,artist,duration,video:id,cover:cover || 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',url:origins.youtube+'/watch?v='+id});
  };
  const addArtist=(id,title,cover,verified=false)=>{if(/^UC[\w-]{15,40}$/.test(id||''))add('artists',id,{title,cover,verified,type:'artist',url:origins.youtube+'/channel/'+id});};
  const addPlaylist=(id,title,artist,cover)=>{if(youtubeId.test(id||''))add('playlists',id,{title,artist,cover,type:'playlist',url:origins.youtube+'/playlist?list='+id});};
  const stack=data.contents?[data.contents]:[];
  while(stack.length) {
    const node=stack.pop();
    if(!node||typeof node!=='object')continue;
    const video=node.videoRenderer || node.gridVideoRenderer;
    const channel=node.channelRenderer || node.gridChannelRenderer;
    const list=node.playlistRenderer || node.gridPlaylistRenderer;
    const lock=node.lockupViewModel;
    if(video) {
      const title=renderedText(video.title);
      const uploader=renderedText(video.ownerText)||renderedText(video.shortBylineText)||renderedText(video.longBylineText);
      const live=video.badges?.some(b=>b.metadataBadgeRenderer?.style?.includes('LIVE_NOW'));
      if(!live)addVideo(video.videoId,title,uploader,durationText(renderedText(video.lengthText)),thumbnail(video.thumbnail));
    } else if(channel) addArtist(channel.channelId,renderedText(channel.title),thumbnail(channel.thumbnail),
      channel.ownerBadges?.some(b=>String(b.metadataBadgeRenderer?.style).includes('VERIFIED')));
    else if(list) addPlaylist(list.playlistId,renderedText(list.title),renderedText(list.shortBylineText),
      thumbnail(list.thumbnail || list.thumbnails?.[0] || list.thumbnailRenderer?.playlistVideoThumbnailRenderer?.thumbnail));
    else if(lock) {
      const info=lock.metadata?.lockupMetadataViewModel;
      const title=info?.title?.content;
      const artist=info?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || '';
      const image=lock.contentImage?.thumbnailViewModel || lock.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel;
      const cover=thumbnail(image?.image);
      const stamps=image?.overlays?.flatMap(o=>o.thumbnailBottomOverlayViewModel?.badges || []) || [];
      const duration=stamps.map(b=>durationText(b.thumbnailBadgeViewModel?.text)).find(Boolean)||0;
      if(lock.contentType==='LOCKUP_CONTENT_TYPE_VIDEO')addVideo(lock.contentId,title,artist,duration,cover);
      else if(lock.contentType==='LOCKUP_CONTENT_TYPE_PLAYLIST')addPlaylist(lock.contentId,title,artist,cover);
      else if(lock.contentType==='LOCKUP_CONTENT_TYPE_CHANNEL')addArtist(lock.contentId,title,cover);
    } else {
      stack.push(...Object.values(node).reverse());
    }
  }
  return items;
}
function scHydration(html) {
  return parseScript(html, /window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);?\s*<\/script>/) || [];
}
function soundCloudTrack(item) {
  const url = https(item?.permalink_url);
  if (!url.startsWith(origins.soundcloud + '/') || !item?.title || item.kind !== 'track') return null;
  return {id:'soundcloud:' + url, title:clean(item.title), artist:clean(item.user?.username),
    duration:(item.duration || 0) / 1000, cover:https(item.artwork_url || item.user?.avatar_url).replace('-large.','-t500x500.'),
    genre:clean(item.genre), tags:clean(item.tag_list), bpm:Number(item.bpm)||0,
    popularity:Math.max(0,Number(item.playback_count)||0), platform:'soundcloud', url};
}
async function soundCloudPlaylist(html) {
  const hydration = scHydration(html);
  const playlist = hydration.find(item=>item.hydratable==='playlist')?.data;
  if (!Array.isArray(playlist?.tracks)) return null;
  const listed = playlist.tracks;
  const clientId = hydration.find(item=>item.hydratable==='apiClient')?.data?.id;
  const metadata = new Map(listed.map(track=>[track.id,track]));
  const missing = [...new Set(listed.filter(track=>!track.title && /^\d{1,16}$/.test(String(track.id))).map(track=>track.id))];
  if (/^[a-zA-Z0-9]{20,60}$/.test(clientId || '')) {
    const batches = [];
    for (let i=0;i<missing.length;i+=50) batches.push(missing.slice(i,i+50));
    for (let i=0;i<batches.length;i+=5) {
      await Promise.allSettled(batches.slice(i,i+5).map(async ids=>{
        const url = new URL('https://api-v2.soundcloud.com/tracks');
        url.search = new URLSearchParams({ids:ids.join(','),client_id:clientId});
        const response = await fetch(url,{signal:AbortSignal.timeout(5500)});
        if (!response.ok) throw new Error('SoundCloud '+response.status);
        const data = await response.json();
        if (Array.isArray(data)) data.forEach(track=>metadata.set(track.id,track));
      }));
    }
  }
  const tracks = listed.map(track=>soundCloudTrack(metadata.get(track.id))).filter(Boolean);
  return {name:clean(playlist.title),tracks,partial:tracks.length < Math.max(listed.length,playlist.track_count||0)};
}
function scTracks(html, query = '', owner = '', limit = 30) {
  const hydration = scHydration(html);
  const byUrl = new Map();
  const add = item => {
    const track = soundCloudTrack(item);
    if (track) byUrl.set(track.url,track);
  };
  for (const section of hydration) {
    if (section.hydratable === 'sound') add(section.data);
    for (const item of section.data?.tracks || []) add(item);
    for (const item of section.data?.collection || []) add(item.track || item);
  }
  for (const match of html.matchAll(/<h2[^>]*>\s*<a[^>]+href="(\/[\w.-]+\/[\w.-]+)"[^>]*>([^<]+)<\/a>/gi)) {
    const [, path, title] = match;
    const user = path.split('/')[1];
    if (['discover','search','pages','you','charts','platform'].includes(user) || (owner && owner !== user)) continue;
    const url = origins.soundcloud + path;
    if (!byUrl.has(url)) byUrl.set(url, {id:'soundcloud:' + url, title:clean(title), artist:user.replace(/-/g,' '), platform:'soundcloud',url});
  }
  const items = [...byUrl.values()];
  if (query) items.sort((a,b) => overlap(query,b.artist+' '+b.title) - overlap(query,a.artist+' '+a.title));
  return items.slice(0, limit);
}
function spotifyEntity(html) {
  const data = parseScript(html, /<script\s+id="__NEXT_DATA__"[^>]*>([\s\S]+?)<\/script>/);
  return data?.props?.pageProps?.state?.data?.entity;
}
// В embed одного трека обложка лежит в visualIdentity.image (несколько размеров) — берём самую большую.
const largestImage = list => Array.isArray(list) ? [...list].sort((a,b) => (b?.maxWidth||0)-(a?.maxWidth||0))[0]?.url || '' : '';
function spotifyTracks(entity, html='') {
  const meta = key => {
    const pattern = new RegExp('<meta[^>]+(?:property|name)="' + key + '"[^>]+content="([^"]+)"','i');
    return clean(html.match(pattern)?.[1]);
  };
  return (entity?.trackList?.length ? entity.trackList : entity?.type === 'track' ? [entity] : []).flatMap(item => {
    const id = item.uri?.split(':').at(-1);
    if (!spotifyPattern.test(id || '') || !item.title || !item.uri.startsWith('spotify:track:')) return [];
    const url = origins.spotify + '/track/' + id;
    return [{id:'spotify:' + id, title:clean(item.title), artist:clean(item.subtitle || entity.subtitle || entity.artists?.map(artist => artist.name).join(', ')), duration:(item.duration || 0)/1000,
      cover:https(item.coverArt?.sources?.at(0)?.url || entity.coverArt?.sources?.at(0)?.url || largestImage(item.visualIdentity?.image) ||
        largestImage(entity.visualIdentity?.image) || meta('og:image')),
      platform:'spotify',url}];
  }).slice(0,150);
}
const spotifyTypes={tracks:'track',artists:'artist',albums:'album',playlists:'playlist'};
const spotifyCatalogue='https://spotify.xwolf.space/api/search';
const spotifySearchCache=new Map();

function spotifyCatalogueItem(row,type) {
  if(!row || typeof row.id!=='string' || !/^[a-zA-Z0-9]{22}$/.test(row.id))return null;
  const title=clean(row.title || row.name).slice(0,240);
  if(!title)return null;
  const artist=clean(row.artist || row.owner).slice(0,240);
  const item={
    id:'spotify:'+row.id,title,artist,type,platform:'spotify',
    url:origins.spotify+'/'+type+'/'+row.id,cover:https(row.thumbnail)
  };
  if(type==='track'){
    item.album=clean(row.album).slice(0,240);
    item.duration=Number.isFinite(row.duration_ms) && row.duration_ms>0?row.duration_ms/1000:durationText(row.duration);
  }
  return item;
}

async function spotifyCatalogueSearch(query,type,limit,signal) {
  const key=type+'|'+query.toLowerCase();
  const cached=spotifySearchCache.get(key);
  if(cached?.until>Date.now() && cached.limit>=limit)return cached.items.slice(0,limit);

  const endpoint=new URL(spotifyCatalogue);
  endpoint.search=new URLSearchParams({q:query,type,limit:String(limit)});
  const timeout=AbortSignal.timeout(2600);
  const response=await fetch(endpoint,{
    headers:{Accept:'application/json'},
    signal:signal?AbortSignal.any([signal,timeout]):timeout
  });
  if(!response.ok)throw new Error('Spotify catalogue unavailable');
  const payload=await response.json();
  if(payload.success!==true || !Array.isArray(payload.results))throw new Error('Invalid Spotify catalogue response');
  const seen=new Set();
  const items=payload.results.slice(0,limit).flatMap(row=>{
    const item=spotifyCatalogueItem(row,type);
    if(!item || seen.has(item.id))return [];
    seen.add(item.id);
    return [item];
  });
  if(payload.results.length && !items.length)throw new Error('No usable Spotify catalogue items');
  if(spotifySearchCache.size>=160)spotifySearchCache.delete(spotifySearchCache.keys().next().value);
  spotifySearchCache.set(key,{items,limit,until:Date.now()+(items.length?180000:30000)});
  return items;
}

async function searchSpotify(query,kind,signal) {
  const groups=resultGroups();
  const keys=kind==='all'?Object.keys(spotifyTypes):[kind];
  const results=await Promise.allSettled(keys.map(key=>spotifyCatalogueSearch(query,spotifyTypes[key],kind==='all'?10:36,signal)));
  if(signal?.aborted)return groups;
  if(results.every(result=>result.status==='rejected'))return fallbackSpotifySearch(query,kind);
  results.forEach((result,index)=>{
    if(result.status==='fulfilled')groups[keys[index]]=result.value;
  });
  if(!Object.values(groups).some(list=>list.length))return fallbackSpotifySearch(query,kind);
  return groups;
}
const spotifyKinds={track:'tracks',artist:'artists',playlist:'playlists',album:'albums'};
const spotifySearchSites=[
  'https://opnxng.com/search',
  'https://lite.duckduckgo.com/lite/',
  'https://www.bing.com/search'
];
const spotifyResultsCache=new Map();
const spotifyMetadataCache=new Map();
const spotifyLinksCache=new Map();
function cacheSpotify(cache,key,value,limit,ttl) {
  if(cache.size>=limit)cache.delete(cache.keys().next().value);
  cache.set(key,{value,until:Date.now()+ttl});
  return value;
}
function spotifyIndexLinks(html,type) {
  // Search engines include both direct links and percent-encoded redirect targets.
  const urls=html.replace(/%(?:25)?(?:2f|3a)/gi,part=>part.toLowerCase().endsWith('2f')?'/':':').replaceAll('\\/','/');
  const ids=new Set(), candidates=[], counts={};
  for(const [,kind,id] of urls.matchAll(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:user\/[a-zA-Z0-9_-]+\/|embed\/)?(track|artist|album|playlist)\/([a-zA-Z0-9]{22})(?![a-zA-Z0-9])/g)) {
    const key=kind+':'+id;
    if((type && kind!==type) || ids.has(key) || (counts[kind]||0)>=(type?10:5))continue;
    ids.add(key);
    counts[kind]=(counts[kind]||0)+1;
    candidates.push({kind,id});
    if(candidates.length>=12)break;
  }
  return candidates;
}
async function spotifyIndex(query,type) {
  const term='site:open.spotify.com'+(type && type!=='playlist'?'/'+type:'')+' '+query+(type==='playlist'?' playlist':'');
  return Promise.any(spotifySearchSites.map(async site=>{
    const url=new URL(site);
    url.searchParams.set('q',term);
    const links=spotifyIndexLinks(await getHtml(url.href,4300),type);
    if(!links.length)throw new Error('No Spotify links');
    return links;
  })).catch(()=>[]);
}
async function spotifySearchItem({kind,id}) {
  const key=kind+':'+id;
  const cached=spotifyMetadataCache.get(key);
  if(cached?.until>Date.now())return cached.value;
  const url=origins.spotify+'/'+kind+'/'+id;
  const page=await getHtml(origins.spotify+'/embed/'+kind+'/'+id,4600);
  const entity=spotifyEntity(page);
  const item=kind==='track' ? spotifyTracks(entity,page)[0] : entity?.title && {
    id:'spotify:'+id,title:clean(entity.title),artist:clean(entity.subtitle),
    cover:thumbnail(entity.coverArt),type:kind,url,platform:'spotify'
  };
  return item?.title?cacheSpotify(spotifyMetadataCache,key,item,220,20*60000):null;
}
async function wikiSpotifyArtist(name) {
  const key='wiki:'+normalize(name);
  const cached=spotifyLinksCache.get(key);
  if(cached?.until>Date.now())return cached.value;
  const request=async params=>{
    const url='https://www.wikidata.org/w/api.php?'+new URLSearchParams({...params,format:'json'});
    const response=await fetch(url,{headers:{'User-Agent':'VolnaFM/1.0 (https://ongaku.vibe-code-project.online/)'},signal:AbortSignal.timeout(2400)});
    if(!response.ok)throw new Error('Wikidata unavailable');
    return response.json();
  };
  const {search}=await request({action:'wbsearchentities',search:name,language:/[а-яё]/i.test(name)?'ru':'en',limit:'7'});
  const ids=(search||[]).filter(entity=>normalize(entity.label)===normalize(name) || normalize(entity.match?.text)===normalize(name)).map(entity=>entity.id);
  if(!ids.length)return null;
  const {entities}=await request({action:'wbgetentities',ids:ids.join('|'),props:'claims'});
  for(const id of ids) {
    const value=entities?.[id]?.claims?.P1902?.[0]?.mainsnak?.datavalue?.value;
    if(/^[a-zA-Z0-9]{22}$/.test(value||''))return cacheSpotify(spotifyLinksCache,key,{kind:'artist',id:value},180,30*60000);
  }
  return cacheSpotify(spotifyLinksCache,key,null,180,2*60000);
}
async function fallbackSpotifySearch(query,kind) {
  const items=resultGroups();
  const wanted=Object.keys(spotifyKinds).find(type=>spotifyKinds[type]===kind);
  const normalized=normalize(query);
  const cacheKey=kind+'|'+normalized;
  const cached=spotifyResultsCache.get(cacheKey);
  if(cached?.until>Date.now())return cached.value;
  const candidates=await spotifyIndex(query,wanted);
  const results=await Promise.allSettled(candidates.map(spotifySearchItem));
  results.forEach((result,index)=>{
    if(result.status!=='fulfilled' || !result.value)return;
    const item=result.value, text=item.title+' '+item.artist;
    if(overlap(query,text)>=.5 || normalize(text).includes(normalized))items[spotifyKinds[candidates[index].kind]].push(item);
  });
  if((!wanted || wanted==='artist') && !Object.values(items).some(list=>list.length)) {
    const artist=await wikiSpotifyArtist(query).then(item=>item?spotifySearchItem(item):null).catch(()=>null);
    if(artist)items.artists.push(artist);
  }
  return Object.values(items).some(list=>list.length) ? cacheSpotify(spotifyResultsCache,cacheKey,items,80,4*60000) : items;
}
let scClient, scClientUntil=0;
async function soundCloudClient() {
  if(scClient && Date.now()<scClientUntil)return scClient;
  const html=await getHtml(origins.soundcloud+'/search');
  const token=scHydration(html).find(item=>item.hydratable==='apiClient')?.data?.id;
  if(!/^[a-zA-Z0-9]{20,60}$/.test(token||''))throw new Error('SoundCloud search unavailable');
  scClient=token;scClientUntil=Date.now()+20*60*1000;
  return token;
}
async function soundCloudJson(path,params) {
  const id=await soundCloudClient();
  const url=new URL(path,'https://api-v2.soundcloud.com');
  url.search=new URLSearchParams({...params,client_id:id});
  const response=await fetch(url,{signal:AbortSignal.timeout(5600)});
  if([401,403].includes(response.status))scClientUntil=0;
  if(!response.ok)throw new Error('SoundCloud '+response.status);
  return response.json();
}
function scEntity(item) {
  const url=https(item?.permalink_url);
  if(!url.startsWith(origins.soundcloud+'/'))return null;
  if(item.kind==='playlist'&&item.title) return {id:'soundcloud:'+url,title:clean(item.title),artist:clean(item.user?.username),
    cover:https(item.artwork_url || item.tracks?.find(t=>t.artwork_url)?.artwork_url || item.user?.avatar_url).replace('-large.','-t500x500.'),
    count:item.track_count,url,platform:'soundcloud',type:'playlist'};
  if(item.kind==='user'&&item.username) return {id:'soundcloud:'+url,title:clean(item.username),
    cover:https(item.avatar_url).replace('-large.','-t500x500.'),count:item.track_count,followers:item.followers_count,verified:!!item.verified,
    type:'artist',url,platform:'soundcloud'};
  return null;
}
function addSoundCloud(data,items) {
  for(const item of data.collection||[]) {
    const result=item.kind==='track' ? soundCloudTrack(item) : scEntity(item);
    if(!result)continue;
    const category=item.kind==='track'?'tracks':item.kind==='user'?'artists':item.is_album?'albums':'playlists';
    if(category==='albums')result.type='album';
    items[category].push(result);
  }
}
async function soundCloudSearch(query,kind) {
  const items=resultGroups();
  const apiKind={tracks:'/search/tracks',artists:'/search/users',playlists:'/search/playlists'}[kind] || '/search';
  const params={q:query,limit:'52',linked_partitioning:'1'};
  try {
    const response=await soundCloudJson(apiKind,params);
    addSoundCloud(response,items);
    if(kind==='playlists' && items.albums.length){items.playlists.push(...items.albums);items.albums=[];}
    return items;
  } catch {
    const suffix={artists:'/people',playlists:'/sets',tracks:'/sounds'}[kind] || '';
    const url=new URL('/search'+suffix,origins.soundcloud);
    url.searchParams.set('q',query);
    const html=await getHtml(url.href);
    items.tracks=kind==='tracks'||kind==='all' ? scTracks(html,query,'',40):[];
    for(const match of html.matchAll(/<h2[^>]*>\s*<a[^>]+href="(\/[\w.-]+(?:\/sets\/[\w.-]+)?)"[^>]*>([^<]+)<\/a>/gi)) {
      const [,path,title]=match;
      if(/^\/(?:search|discover|you|charts|pages|terms-of-use|privacy)(?:\/|$)/.test(path))continue;
      const type=path.includes('/sets/')?'playlist':'artist';
      if(kind==='tracks'||kind==='artists'&&type!=='artist'||kind==='playlists'&&type!=='playlist')continue;
      const url=origins.soundcloud+path;
      items[type==='playlist'?'playlists':'artists'].push({id:'soundcloud:'+url,title:clean(title),type,platform:'soundcloud',url});
    }
    return items;
  }
}
async function search(platform,q,kind,signal) {
  if(platform==='youtube') {
    const url=new URL('/results',origins.youtube);
    url.searchParams.set('search_query',q);
    if(youtubeFilters[kind]&&kind!=='tracks')url.searchParams.set('sp',youtubeFilters[kind]);
    const items=youtubeResults(await getHtml(url.href));
    if(kind==='tracks'&&!items.tracks.length) {
      url.searchParams.set('sp',youtubeFilters.tracks);
      return youtubeResults(await getHtml(url.href));
    }
    return items;
  }
  if(platform==='soundcloud')return soundCloudSearch(q,kind);
  if(platform==='spotify')return searchSpotify(q,kind,signal);
  return resultGroups();
}
const youtubePlaylistId = /^[\w-]{10,100}$/;
function readYoutubePlaylist(data) {
  const tracks = [];
  const stack = data ? [data] : [];
  let continuation = '';
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    const lockup = node.lockupViewModel;
    if (lockup?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
      const id = lockup.contentId;
      const metadata = lockup.metadata?.lockupMetadataViewModel;
      const title = metadata?.title?.content;
      const artist = metadata?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || '';
      if (!idPattern.test(id || '') || !title) continue;
      const badges = lockup.contentImage?.thumbnailViewModel?.overlays?.flatMap(o=>o.thumbnailBottomOverlayViewModel?.badges || []) || [];
      const stamp = badges.map(b=>b.thumbnailBadgeViewModel?.text).find(text=>/^\d+(?::\d\d)+$/.test(text || ''));
      const duration = stamp ? stamp.split(':').reduce((time,part)=>time*60+Number(part),0) : 0;
      tracks.push({id:'youtube:'+id,title,artist,duration,platform:'youtube',video:id,
        cover:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',url:origins.youtube+'/watch?v='+id});
      continue;
    }
    const v = node.playlistVideoRenderer;
    if (v) {
      const id = v.videoId;
      const title = renderedText(v.title);
      if (!idPattern.test(id || '') || !title || v.isPlayable === false || /^(?:\[?(?:Private|Deleted) video\]?|Видео удалено)$/i.test(title)) continue;
      tracks.push({
        id:'youtube:'+id,title,artist:renderedText(v.shortBylineText),
        duration:Number(v.lengthSeconds)||0,platform:'youtube',video:id,
        cover:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',url:origins.youtube+'/watch?v='+id
      });
      continue;
    }
    const token = node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token || node.continuationCommand?.token;
    if (typeof token === 'string' && token.length < 5000) continuation ||= token;
    stack.push(...Object.values(node).reverse());
  }
  return {tracks,continuation};
}
async function youtubeCollection(id) {
  const html = await getHtml(origins.youtube+'/playlist?list='+id);
  const page = parseScript(html, /(?:var\s+ytInitialData\s*=\s*)(\{[\s\S]+?\});\s*<\/script>/);
  const first = readYoutubePlaylist(page?.contents);
  const title = clean(page?.metadata?.playlistMetadataRenderer?.title);
  const stats = page?.sidebar?.playlistSidebarRenderer?.items?.[0]?.playlistSidebarPrimaryInfoRenderer?.stats;
  const total = Number(renderedText(stats?.[0]).match(/[\d.,\s]+/)?.[0].replace(/[^\d]/g,'') || 0);
  const key = html.match(/"INNERTUBE_API_KEY":"([\w-]+)"/)?.[1];
  const version = html.match(/"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/)?.[1];
  let cursor = first.continuation;
  const visited = new Set();
  const tracks = first.tracks;
  const started = Date.now();
  while (cursor && key && version && !visited.has(cursor) && tracks.length < (total || 1000) && Date.now()-started < 19000) {
    visited.add(cursor);
    try {
      const response = await fetch(origins.youtube+'/youtubei/v1/browse?key='+key,{
        method:'POST',headers:{...htmlHeaders,'Content-Type':'application/json'},signal:AbortSignal.timeout(3800),
        body:JSON.stringify({context:{client:{clientName:'WEB',clientVersion:version,hl:'en',gl:'US'}},continuation:cursor})
      });
      if (!response.ok) break;
      const next = readYoutubePlaylist(await response.json());
      if (!next.tracks.length) break;
      tracks.push(...next.tracks);
      cursor = next.continuation;
    } catch { break; }
  }
  return {name:title,tracks:[...new Map(tracks.map(track=>[track.id,track])).values()],partial:total ? tracks.length < total : !!cursor};
}

const shortHosts = {soundcloud:['on.soundcloud.com','snd.sc'],spotify:['spotify.link','spoti.fi']};
async function resolveShort(provider,url) {
  const allowed = shortHosts[provider] || [];
  for (let depth=0;depth<4 && allowed.includes(url.hostname);depth++) {
    const response = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(4000),headers:htmlHeaders});
    const next = response.headers.get('Location');
    if (!next) return url;
    url = new URL(next,url);
    if (url.protocol!=='https:') return null;
  }
  return url;
}
// Все страницы списка SoundCloud (лайки или треки профиля): до 5000 треков и не дольше 20 секунд.
async function soundCloudAll(path,limit=5000) {
  const byUrl=new Map(), started=Date.now();
  let page=await soundCloudJson(path,{limit:'200',linked_partitioning:'1'});
  let next='';
  for(;;) {
    for(const item of page.collection||[]) {
      const track=soundCloudTrack(item?.track||item);
      if(track && !byUrl.has(track.url))byUrl.set(track.url,track);
    }
    next=typeof page.next_href==='string'?page.next_href:'';
    if(!next || byUrl.size>=limit || Date.now()-started>20000)break;
    let link;
    try {link=new URL(next);} catch {break;}
    if(link.protocol!=='https:' || link.hostname!=='api-v2.soundcloud.com')break;
    const params=Object.fromEntries(link.searchParams);
    delete params.client_id;
    page=await soundCloudJson(link.pathname,params);
  }
  return {tracks:[...byUrl.values()].slice(0,limit),partial:!!next};
}
// Перенос из Spotify: треки по ссылкам (Ctrl+A, Ctrl+C в приложении Spotify), до 40 за один запрос.
async function spotifyTrackBatch(raw) {
  const ids=[...new Set(String(raw||'').split(',').map(id=>id.trim()).filter(id=>spotifyPattern.test(id)))].slice(0,40);
  const tracks=[];
  for(let i=0;i<ids.length;i+=10) {
    const found=await Promise.allSettled(ids.slice(i,i+10).map(async id=>{
      const html=await getHtml(origins.spotify+'/embed/track/'+id);
      return spotifyTracks(spotifyEntity(html),html)[0]||null;
    }));
    for(const result of found)if(result.status==='fulfilled' && result.value)tracks.push(result.value);
  }
  return tracks;
}
async function collection(provider, raw) {
  let url;
  try { url = new URL(raw); } catch { return []; }
  if (url.protocol !== 'https:') return [];
  url = await resolveShort(provider,url);
  if (!url) return [];
  const parts = url.pathname.split('/').filter(Boolean).filter(part => !/^intl-[a-z]+$/i.test(part));
  if(provider==='youtube' && url.hostname==='www.youtube.com') {
    if(url.pathname==='/playlist'){
      const id=url.searchParams.get('list');
      return youtubePlaylistId.test(id||'') ? youtubeCollection(id) : [];
    }
    const first=parts[0];
    const validPart=value=>/^[\p{L}\p{N}_.@-]{1,100}$/u.test(value||'');
    const handle=first?.startsWith('@') && validPart(decodeURIComponent(first));
    const channel=['channel','user','c'].includes(first) && validPart(decodeURIComponent(parts[1]||''));
    if(handle || channel) {
      const base=parts.slice(0,handle?1:2).join('/');
      const html=await getHtml(origins.youtube+'/'+base+'/videos');
      const items=youtubeResults(html);
      const data=parseScript(html,/(?:var\s+ytInitialData\s*=\s*)(\{[\s\S]+?\});\s*<\/script>/);
      const channelCard=data?.metadata?.channelMetadataRenderer;
      return {name:clean(channelCard?.title),tracks:items.tracks,...artistCard(thumbnail(channelCard?.avatar),channelCard?.description),
        partial:items.tracks.length>=30};
    }
  }
  if (provider === 'spotify' && url.hostname === 'open.spotify.com') {
    const [type, id] = parts;
    if (!['playlist','album','track','artist','user'].includes(type) || !spotifyPattern.test(id || '')) return [];
    const endpoint = origins.spotify + '/embed/' + type + '/' + id;
    if (type === 'user') {
      const html = await getHtml(origins.spotify + '/user/' + id);
      const ids = [...new Set([...html.matchAll(/(?:spotify:playlist:|open\.spotify\.com\/playlist\/)([a-zA-Z0-9]{22})/g)].map(m => m[1]))].slice(0,4);
      const lists = await Promise.allSettled(ids.map(async list => spotifyTracks(spotifyEntity(await getHtml(origins.spotify + '/embed/playlist/' + list)))));
      return lists.flatMap(result => result.status === 'fulfilled' ? result.value : []);
    }
    const html = await getHtml(endpoint);
    const entity = spotifyEntity(html);
    const tracks = spotifyTracks(entity,html);
    return {name:clean(entity?.title),tracks,...(type==='artist'?artistCard(thumbnail(entity?.coverArt)||entity?.visualIdentity?.image?.at?.(-1)?.url,''):{}),partial:(type==='playlist' || type==='artist') && tracks.length>=100};
  }
  if (provider === 'soundcloud' && ['soundcloud.com','www.soundcloud.com','m.soundcloud.com'].includes(url.hostname)) {
    if (!parts.length || parts.length > 3 || parts.some(part => !/^[\w.-]+$/.test(part))) return [];
    const profile = parts.length === 1 || ['tracks','likes'].includes(parts[1]);
    const path = profile && parts.length === 1 ? [...parts,'tracks'] : parts;
    const html = await getHtml(origins.soundcloud + '/' + path.join('/'));
    if (parts[1] === 'sets') {
      const playlist = await soundCloudPlaylist(html);
      if (playlist) return playlist;
    }
    const tracks=scTracks(html,'',profile&&parts[1]!=='likes'?parts[0]:'',1000);
    const person=profile ? scHydration(html).find(entry=>entry.hydratable==='user')?.data : null;
    const card=person && parts[1]!=='likes'?artistCard(String(person.avatar_url||'').replace('-large.','-t300x300.'),person.description,
      {followers:Number(person.followers_count)||0,verified:person.verified===true}):{};
    if(profile && /^\d{1,16}$/.test(String(person?.id))) {
      // Перенос из SoundCloud: все лайки (или все треки профиля) постранично, а не только первая страница.
      try {
        const found=await soundCloudAll('/users/'+person.id+(parts[1]==='likes'?'/track_likes':'/tracks'));
        if(found.tracks.length)return {name:clean(person.username),...card,...found};
      } catch {}
    }
    const name=clean(person?.username || html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1]);
    return {name,tracks,...card,partial:profile && tracks.length>=10};
  }
  return [];
}
const waveArtistCache=new Map();
let lastMusicBrainzSearch=0;
async function waveJSON(url,signal) {
  const response=await fetch(url,{signal,headers:{
    Accept:'application/json','User-Agent':'Ongaku/1.0 (https://ongaku.vibe-code-project.online/)'
  }});
  if(!response.ok)throw new Error('Catalog unavailable');
  return response.json();
}
async function listenBrainzTracks(artist,popular) {
  const name=normalize(artist), key=name+'|'+popular;
  const cached=waveArtistCache.get(key);
  if(cached && cached.expires>Date.now())return cached.tracks;
  // MusicBrainz allows approximately one search per second for a client.
  if(Date.now()-lastMusicBrainzSearch<1100)return [];
  lastMusicBrainzSearch=Date.now();
  const signal=AbortSignal.timeout(5800);
  const lookup=new URL('https://musicbrainz.org/ws/2/artist/');
  lookup.search=new URLSearchParams({query:'artist:"'+artist.replace(/["\\]/g,' ')+'"',fmt:'json',limit:'5'});
  const {artists}=await waveJSON(lookup,signal);
  const match=artists?.find(item=>[item.name,item['sort-name'],...(item.aliases||[]).map(alias=>alias.name)]
    .some(alias=>normalize(alias)===name));
  if(!/^[\da-f-]{36}$/i.test(match?.id||''))return [];
  const radio=new URL('https://api.listenbrainz.org/1/lb-radio/artist/'+match.id);
  radio.search=new URLSearchParams({mode:popular?'easy':'medium',max_similar_artists:'7',
    max_recordings_per_artist:'9',pop_begin:popular?'60':'0',pop_end:'100'});
  const rows=Object.values(await waveJSON(radio,signal)).flat().filter(row=>/^[\da-f-]{36}$/i.test(row.recording_mbid||''));
  if(!rows.length)return [];
  const picks=[...new Map(rows.map(row=>[row.recording_mbid,row])).values()].slice(0,72);
  const meta=new URL('https://api.listenbrainz.org/1/metadata/recording/');
  meta.search=new URLSearchParams({recording_mbids:picks.map(row=>row.recording_mbid).join(','),inc:'artist tag'});
  const metadata=await waveJSON(meta,signal);
  const tracks=picks.flatMap(row=>{
    const item=metadata[row.recording_mbid];
    const recording=item?.recording;
    const title=clean(recording?.name), artist=clean(item?.artist?.name||row.similar_artist_name);
    if(!title || !artist)return [];
    const tags=(item.tag?.recording||[]).filter(tag=>tag.count>0 && !tag.tag.startsWith('_'))
      .sort((a,b)=>b.count-a.count).slice(0,12).map(tag=>tag.tag);
    const genres=(item.tag?.artist||[]).filter(tag=>tag.genre_mbid && tag.count>0)
      .sort((a,b)=>b.count-a.count).slice(0,4).map(tag=>tag.tag);
    return [{id:'mb:'+row.recording_mbid,title,artist,genre:genres.join(', '),tags:tags.join(' '),
      duration:(Number(recording.length)||0)/1000,popularity:Math.max(0,Number(row.total_listen_count)||0),related:true}];
  });
  if(waveArtistCache.size>=96)waveArtistCache.delete(waveArtistCache.keys().next().value);
  waveArtistCache.set(key,{tracks,expires:Date.now()+3600000});
  return tracks;
}
// Prefer segmented SoundCloud audio and keep a progressive stream as a fallback.
async function soundCloudStream(link,allowHls) {
  const page=https(link);
  if(!page.startsWith(origins.soundcloud+'/'))return [];
  const track=await soundCloudJson('/resolve',{url:page});
  if(track?.kind!=='track')return [];
  const transcodings=track.media?.transcodings||[];
  // BLOCK (закрыт для региона) и SNIP (платный Go+) — полного звука нет, окно SoundCloud дало бы тишину или 30 секунд.
  if(track.policy==='BLOCK' || track.policy==='SNIP' || track.streamable===false ||
    (track.duration && track.full_duration && track.duration<track.full_duration-5000) ||
    (transcodings.length && transcodings.every(item=>item.snipped)))return {snipped:true,streams:[]};
  const widget=track.policy==='ALLOW' && track.sharing!=='private' && track.embeddable_by!=='none' &&
    track.embeddable_by!=='me' && Number(track.full_duration||track.duration)>0;
  const options=transcodings.filter(item=>!item.snipped && https(item.url)
    && !/opus|ogg/i.test(item.format?.mime_type||''));
  const progressive=options.filter(item=>item.format?.protocol==='progressive');
  const hls=allowHls?options.filter(item=>item.format?.protocol==='hls'):[];
  const hlsRank=item=>/aac_160k/i.test(item.preset||'')?2:/mp4|aac/i.test(item.format?.mime_type||'')?1:0;
  hls.sort((a,b)=>hlsRank(b)-hlsRank(a));
  const ordered=[hls[0],progressive[0],...hls.slice(1),...progressive.slice(1)].filter(Boolean);
  const id=await soundCloudClient();
  const streams=await Promise.all(ordered.slice(0,3).map(async item=>{
    try {
      const target=new URL(item.url);
      target.searchParams.set('client_id',id);
      if(track.track_authorization)target.searchParams.set('track_authorization',track.track_authorization);
      const response=await fetch(target,{signal:AbortSignal.timeout(5000)});
      if(!response.ok)return null;
      const found=https((await response.json())?.url);
      return found?{url:found,hls:item.format?.protocol==='hls'}:null;
    } catch {}
    return null;
  }));
  return {streams:streams.filter(Boolean).slice(0,2),widget};
}
// ---------- "Моя волна" on Deezer's public catalogue (similar artists, artist radio, charts) ----------
const deezerCache=new Map();
async function deezer(path,params={},ttl=30*60000) {
  const url=new URL(path,'https://api.deezer.com');
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const cached=deezerCache.get(url.href);
  if(cached && cached.until>Date.now())return cached.data;
  const response=await fetch(url,{signal:AbortSignal.timeout(5500),headers:{Accept:'application/json'}});
  if(!response.ok)throw new Error('Deezer '+response.status);
  const data=await response.json();
  if(data?.error)throw new Error('Deezer '+(data.error.code||'error'));
  if(deezerCache.size>600)deezerCache.delete(deezerCache.keys().next().value);
  deezerCache.set(url.href,{data,until:Date.now()+ttl});
  return data;
}
async function deezerArtist(name) {
  const wanted=normalize(name);
  if(!wanted)return null;
  const found=(await deezer('/search/artist',{q:name,limit:8},6*3600000)).data||[];
  return found.find(item=>normalize(item.name)===wanted) ||
    found.find(item=>overlap(name,item.name)>=.75 && overlap(item.name,name)>=.75) || null;
}
function deezerTrack(item,via) {
  if(!item?.id || !item.title || !item.artist?.name || item.readable===false)return null;
  return {id:'deezer:'+item.id,title:clean(item.title),artist:clean(item.artist.name),album:clean(item.album?.title),
    duration:Number(item.duration)||0,cover:https(item.album?.cover_xl||item.album?.cover_big||item.album?.cover_medium),
    preview:https(item.preview),popularity:Math.max(0,Number(item.rank)||0),bpm:Number(item.bpm)||0,
    explicit:item.explicit_lyrics===true,
    platform:'deezer',deezer:'https://www.deezer.com/track/'+item.id,related:true,via};
}
// Плейлисты Deezer под настроение и темп — в них треки уже подобраны людьми под «грустное», «медленное» и т. п.
const wavePlaylistQueries={
  sad:{ru:['грустные песни','грустный рэп','песни про любовь грустные'],all:['sad songs','sad hits','heartbreak']},
  chill:{ru:['спокойная музыка','чилл','вечерний вайб'],all:['chill vibes','chill hits','late night vibes']},
  up:{ru:['хорошее настроение','танцевальные хиты','русские хиты'],all:['happy hits','feel good','good vibes']},
  phonk:{ru:['фонк'],all:['phonk']},
  slow:{ru:['медленные песни','спокойные песни'],all:['slow songs','acoustic chill']},
  fast:{ru:['энергичная музыка','для тренировки'],all:['workout','energy booster']}
};
async function moodPlaylistTracks(query,offset) {
  const found=((await deezer('/search/playlist',{q:query,limit:6},24*3600000)).data||[]).filter(item=>item.nb_tracks>=15);
  const list=found[offset%Math.max(1,found.length)];
  if(!list)return {data:[]};
  const tracks=((await deezer('/playlist/'+list.id+'/tracks',{limit:100},12*3600000)).data||[]);
  // Берём разные куски плейлиста на разных подборках, чтобы волна не повторялась.
  const start=(offset*17)%Math.max(1,tracks.length);
  return {data:[...tracks.slice(start),...tracks.slice(0,start)].slice(0,25)};
}
// Подробности трека (темп, громкость, мат) — без них «медленное» и «грустное» угадывались плохо.
// У Deezer строгий лимит запросов (а все люди ходят к нему с общих адресов Cloudflare), поэтому:
// каждый трек проверяем один раз и запоминаем в базе (seele_track_features), а за один подбор спрашиваем
// у Deezer не больше 30 новых треков. Чем больше слушают — тем больше треков уже проверено.
async function enrichWaveTracks(tracks,db,limit=40) {
  const ids=[...new Set(tracks.map(item=>Number(item.id.slice(7))).filter(Number.isSafeInteger))];
  const known=new Map();
  if(db && ids.length) {
    try {
      // В одном запросе к базе Cloudflare — не больше 100 значений, поэтому читаем частями по 90.
      for(let i=0;i<ids.length;i+=90) {
        const part=ids.slice(i,i+90);
        const rows=(await db.prepare('SELECT id,bpm,gain,explicit FROM seele_track_features WHERE id IN ('+part.map(()=>'?').join(',')+')')
          .bind(...part).all()).results||[];
        for(const row of rows)known.set(Number(row.id),row);
      }
    } catch {}
  }
  const apply=(item,row)=>{
    item.bpm=Number(row.bpm)||item.bpm||0;
    item.gain=row.gain===null||row.gain===undefined?null:Number(row.gain);
    if(row.explicit!==null&&row.explicit!==undefined)item.explicit=!!row.explicit;
  };
  const missing=[];
  for(const item of tracks) {
    const row=known.get(Number(item.id.slice(7)));
    if(row)apply(item,row);else missing.push(item);
  }
  // Новые треки — поровну из каждого источника; первыми — плейлисты под настроение и темп: они чаще попадают в волну.
  const groups=new Map();
  const first=item=>item.via==='mood'||item.via==='tempo'?0:1;
  for(const item of [...missing].sort((x,y)=>first(x)-first(y))){if(!groups.has(item.via))groups.set(item.via,[]);groups.get(item.via).push(item);}
  const queue=[];
  for(let i=0;queue.length<limit && [...groups.values()].some(list=>i<list.length);i++)
    for(const list of groups.values())if(list[i] && queue.length<limit)queue.push(list[i]);
  const started=Date.now(), learned=[];
  const lookup=async item=>{
    for(let attempt=0;attempt<2;attempt++) {
      try {return await deezer('/track/'+item.id.slice(7),{},24*3600000);}
      catch(error) {
        // Код 4 — «превышен лимит»: немного ждём и пробуем ещё раз, но не дольше 5 секунд на всё.
        if(String(error?.message)!=='Deezer 4' || Date.now()-started>5000)return null;
        await new Promise(resolve=>setTimeout(resolve,1200));
      }
    }
    return null;
  };
  const work=async()=>{
    for(let item;(item=queue.shift());) {
      const data=await lookup(item);
      if(!data)continue;
      const row={id:Number(item.id.slice(7)),bpm:Number(data.bpm)||0,
        gain:Number.isFinite(Number(data.gain))?Number(data.gain):null,
        explicit:typeof data.explicit_lyrics==='boolean'?+data.explicit_lyrics:null};
      apply(item,row);
      learned.push(row);
    }
  };
  await Promise.all(Array.from({length:3},work));
  if(db && learned.length) {
    try {
      await db.batch(learned.map(row=>db.prepare(
        'INSERT OR REPLACE INTO seele_track_features (id,bpm,gain,explicit,at) VALUES (?,?,?,?,?)'
      ).bind(row.id,row.bpm,row.gain,row.explicit,Date.now())));
    } catch {}
  }
}
const waveColdStart={
  ru:['Макс Корж','Zivert','Скриптонит','Miyagi & Andy Panda','Баста','Три дня дождя','MACAN','Земфира'],
  all:['The Weeknd','Tame Impala','M83','Daft Punk','ODESZA','Arctic Monkeys','Lana Del Rey','Kendrick Lamar']
};
async function waveMix(url,env) {
  const get=name=>(url.searchParams.get(name)||'').slice(0,200);
  const mode=['personal','discovery','artists','track'].includes(get('mode'))?get('mode'):'personal';
  const taste=['fresh','liked','popular'].includes(get('taste'))?get('taste'):'fresh';
  const mood=get('mood'), tempo=get('tempo'), lang=get('lang')==='ru'?'ru':'all';
  const offset=Math.max(0,Math.min(1000,Number(get('offset'))||0));
  let seeds=get('artists').split('|').map(clean).filter(Boolean).slice(0,6);
  const seedArtist=clean(get('seedArtist')), seedTitle=clean(get('seedTitle'));
  if(mode==='track' && seedArtist)seeds=[seedArtist,...seeds.filter(name=>normalize(name)!==normalize(seedArtist))];
  const cold=!seeds.length;
  if(cold) {
    const pool=waveColdStart[lang];
    seeds=Array.from({length:4},(_,i)=>pool[(offset*2+i)%pool.length]);
  }
  const rotate=(list,step)=>list.length?[...list.slice(step%list.length),...list.slice(0,step%list.length)]:list;
  const ordered=mode==='track'?seeds:rotate(seeds,offset);
  const artists=(await Promise.all(ordered.slice(0,4).map(name=>deezerArtist(name).catch(()=>null)))).filter(Boolean);
  const seedIds=new Set(artists.map(item=>item.id));
  const jobs=[];
  const add=(promise,via)=>jobs.push(promise.then(data=>(data.data||[]).map(item=>deezerTrack(item,via)).filter(Boolean)).catch(()=>[]));
  const relatedOf=async(artist,count,perArtist)=>{
    const related=((await deezer('/artist/'+artist.id+'/related',{limit:30},6*3600000)).data||[]).filter(item=>!seedIds.has(item.id));
    const picks=rotate(related,offset*count).slice(0,count);
    const lists=await Promise.all(picks.map(item=>deezer('/artist/'+item.id+'/top',{limit:perArtist}).then(data=>(data.data||[])).catch(()=>[])));
    return {data:lists.flat()};
  };
  const [first,second]=artists;
  if(mode==='discovery') {
    for(const artist of artists.slice(0,3))add(relatedOf(artist,4,3),'related');
  } else if(mode==='artists') {
    for(const artist of artists.slice(0,3))add(deezer('/artist/'+artist.id+'/top',{limit:12}),'artist');
    if(first)add(deezer('/artist/'+first.id+'/radio',{limit:25}),'radio');
  } else {
    if(first)add(deezer('/artist/'+first.id+'/radio',{limit:30}),'radio');
    if(second)add(deezer('/artist/'+second.id+'/radio',{limit:20}),'radio');
    if(first)add(relatedOf(first,3,3),'related');
    if(mode==='track' && first)add(deezer('/artist/'+first.id+'/top',{limit:5}),'artist');
  }
  if(taste==='popular' || cold)add(deezer('/chart/0/tracks',{limit:40}),'chart');
  if(mood==='phonk')add(deezer('/search',{q:'phonk',limit:30}),'mood');
  // Подборки под настроение и темп (плейлисты, собранные людьми) — на случай, если у любимых артистов мало подходящего.
  const playlistLang=lang==='ru'?'ru':'all';
  for(const key of [mood,tempo]) {
    const queries=wavePlaylistQueries[key]?.[playlistLang];
    // «Чилл» и «Средне» — по умолчанию у всех: туда общие плейлисты не подмешиваем, волна остаётся своей.
    if(!queries || (key===tempo && tempo==='medium') || (key===mood && mood==='chill' && tempo==='medium'))continue;
    add(moodPlaylistTracks(queries[offset%queries.length],Math.floor(offset/queries.length)),key===mood?'mood':'tempo');
  }
  const seen=new Set(), tracks=[];
  const skip=normalize(seedTitle)+'|'+normalize(seedArtist);
  for(const item of (await Promise.all(jobs)).flat()) {
    const key=normalize(item.title)+'|'+normalize(item.artist);
    if(seen.has(key) || key===skip || /\b(?:karaoke|instrumental|sped up|slowed|nightcore)\b/i.test(item.title))continue;
    seen.add(key);
    tracks.push(item);
  }
  // Темп и громкость есть только в карточке трека — узнаём их для всех кандидатов (раньше только для первых 36,
  // и остальные проходили в волну без проверки).
  if(['slow','fast'].includes(tempo) || ['up','chill','sad'].includes(mood))await enrichWaveTracks(tracks,env?.DB);
  return {tracks,seeds:artists.map(item=>item.name),cold};
}
// Что артист сам написал о себе на площадке, и его фото: для страницы артиста.
const artistCard=(cover,about,extra={})=>({...extra,...(https(cover)?{cover:https(cover)}:{}),about:String(about||'').replace(/\r/g,'').trim().slice(0,3000)});
export async function api(request, url, env) {
  try {
    const provider = url.searchParams.get('platform');
    if (url.pathname === '/api/cover') return await coverProxy(url);
    if (url.pathname === '/api/lrclib') return await lrclibProxy(url);
    if (url.pathname === '/api/soundcloud/stream') {
      const found=await soundCloudStream(url.searchParams.get('url')||'',url.searchParams.get('hls')==='1');
      return Response.json(Array.isArray(found)?{streams:found}:found,{headers:{'Cache-Control':'no-store'}});
    }
    if (url.pathname === '/api/soundcloud/download') {
      if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET'}});
      const audio=await soundCloudAudio(url.searchParams.get('url')||'',request.signal).catch(()=>null);
      if(!audio?.bytes.length)return new Response(null,{status:404});
      return new Response(audio.bytes,{headers:{'Content-Type':audio.type,'X-Seele-Audio-Duration':String(audio.duration||0),'Cache-Control':'private, no-store'}});
    }
    if (url.pathname === '/api/wave/mix') {
      return Response.json(await waveMix(url,env),{headers:{'Cache-Control':'no-store'}});
    }
    if (url.pathname === '/api/wave/related') {
      const artist=(url.searchParams.get('artist')||'').trim().slice(0,100);
      const tracks=artist ? await listenBrainzTracks(artist,url.searchParams.get('taste')==='popular') : [];
      return Response.json({tracks});
    }
    if (url.pathname === '/api/search' && Object.hasOwn(origins, provider)) {
      const q = (url.searchParams.get('q') || '').trim().slice(0,160);
      const requested = url.searchParams.get('type');
      const kind = requested==='all'||typesForSearch.includes(requested) ? requested : 'tracks';
      const items = q ? await search(provider,q,kind,request.signal) : resultGroups();
      return Response.json(items,{headers:{'Cache-Control':Object.values(items).some(list=>list.length) ? 'public, max-age=240' : 'no-store'}});
    }
    if (url.pathname === '/api/spotify/tracks') {
      return Response.json({tracks:await spotifyTrackBatch(url.searchParams.get('ids'))},{headers:{'Cache-Control':'no-store'}});
    }
    if (url.pathname === '/api/collection' && ['soundcloud','spotify','youtube'].includes(provider)) {
      const result = await collection(provider,url.searchParams.get('url') || '');
      return Response.json(Array.isArray(result) ? {tracks:result} : result,{headers:{'Cache-Control':'no-store'}});
    }
    return Response.json({error:'unknown_endpoint'}, {status:404});
  } catch {
    return Response.json({error:'upstream_unavailable',tracks:[]}, {status:502});
  }
}


// ---------- AI lyrics: Whisper on Cloudflare Workers AI, fed with the SoundCloud audio of the song ----------
const toBase64=bytes=>globalThis.Buffer?globalThis.Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).toString('base64'):(()=>{
  let text='';
  for(let i=0;i<bytes.length;i+=0x8000)text+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(text);
})();
async function readLimited(response,limit) {
  const reader=response.body.getReader(), parts=[];
  let size=0;
  for(;;) {
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>limit){reader.cancel();throw new Error('too_large');}
    parts.push(value);
  }
  const out=new Uint8Array(size);
  let at=0;
  for(const part of parts){out.set(part,at);at+=part.length;}
  return out;
}
async function soundCloudAudio(link,downloadSignal) {
  const page=https(link);
  if(!page.startsWith(origins.soundcloud+'/'))return null;
  const track=await soundCloudJson('/resolve',{url:page});
  if(track?.kind!=='track' || track.policy==='BLOCK' || track.policy==='SNIP')return null;
  if(downloadSignal && (track.secret_token || track.sharing==='private' || track.streamable===false ||
    track.duration && track.full_duration && track.duration<track.full_duration-5000))return null;
  const options=(track.media?.transcodings||[]).filter(item=>!item.snipped &&
    (downloadSignal?/mpeg|mp4|aac/i:/mpeg/i).test(item.format?.mime_type||''));
  const picks=['progressive','hls'].flatMap(protocol=>options.filter(item=>item.format?.protocol===protocol));
  if(!picks.length)return null;
  const id=await soundCloudClient();
  if(!downloadSignal)return fetchFormat(picks[0]);
  for(const pick of picks.slice(0,4)) {
    if(downloadSignal.aborted)return null;
    const audio=await fetchFormat(pick).catch(()=>null);
    if(audio?.bytes.length)return audio;
  }
  return null;

  async function fetchFormat(pick) {
    const target=new URL(pick.url);
    if(downloadSignal && target.origin!=='https://api-v2.soundcloud.com')return null;
    target.searchParams.set('client_id',id);
    if(track.track_authorization)target.searchParams.set('track_authorization',track.track_authorization);
    const fetchAudio=async(input,timeout)=>{
      let url=new URL(input);
      const options={signal:AbortSignal.timeout(timeout)};
      if(downloadSignal) {
        options.signal=AbortSignal.any([options.signal,downloadSignal]);
        options.redirect='manual';
        for(let hop=0;hop<4;hop++) {
          const trustedHost=url.hostname==='api-v2.soundcloud.com' ||
            url.hostname==='playback.media-streaming.soundcloud.cloud' || /(^|\.)sndcdn\.com$/.test(url.hostname);
          if(url.protocol!=='https:' || url.username || url.password || url.port || !trustedHost)throw new Error('invalid_audio_host');
          const response=await fetch(url.href,options);
          if(![301,302,303,307,308].includes(response.status))return response;
          await response.body?.cancel();
          const location=response.headers.get('Location');
          if(!location)throw new Error('invalid_audio_redirect');
          url=new URL(location,url);
        }
        throw new Error('too_many_audio_redirects');
      }
      return fetch(url.href,options);
    };
    const located=https((await (await fetchAudio(target,6000)).json())?.url);
    if(!located)return null;
    const type=/mpeg/i.test(pick.format.mime_type)?'audio/mpeg':'audio/mp4';
    const limit=24*1024*1024;
    if(pick.format.protocol==='progressive') {
      const response=await fetchAudio(located,25000);
      if(downloadSignal && (response.status!==200 || !/^(?:audio\/(?:mpeg|mp3|mp4|aac)\b|application\/octet-stream\b)/i.test(response.headers.get('Content-Type')||''))) {
        await response.body?.cancel();
        return null;
      }
      return response.ok?{bytes:await readLimited(response,limit),duration:(track.full_duration||track.duration||0)/1000,type}:null;
    }
    // HLS with MP3 segments: the segments concatenate into one valid MP3 file.
    const playlistResponse=await fetchAudio(located,6000);
    if(!playlistResponse.ok)return null;
    const playlist=downloadSignal?new TextDecoder().decode(await readLimited(playlistResponse,128*1024)):await playlistResponse.text();
    const maps=downloadSignal?[...playlist.matchAll(/^#EXT-X-MAP:URI="([^"\r\n]+)"\s*$/gm)]:[];
    if(downloadSignal && (!/^#EXTM3U\b/.test(playlist) || !/^#EXT-X-ENDLIST\s*$/m.test(playlist) ||
      /^#EXT-X-(KEY|BYTERANGE|STREAM-INF):/m.test(playlist) ||
      (type==='audio/mp4'?maps.length!==1:/^#EXT-X-MAP:/m.test(playlist))))return null;
    const parts=playlist.split(/\r?\n/).map(line=>line.trim()).filter(line=>line && !line.startsWith('#'));
    const base=playlistResponse.url||located;
    const segments=[...maps.map(match=>match[1]),...parts].map(line=>new URL(line,base).href);
    const playlistDuration=[...playlist.matchAll(/^#EXTINF:([\d.]+),/gm)].reduce((sum,match)=>sum+Number(match[1]),0);
    const trackDuration=(track.full_duration||track.duration||0)/1000;
    if(downloadSignal && (!Number.isFinite(playlistDuration) || playlistDuration<=0 || playlistDuration<trackDuration-8))return null;
    if(downloadSignal && (!segments.length || segments.length>120))return null;
    const chunks=[];
    let downloaded=0;
    for(let i=0;i<segments.length;i+=8) {
      const batch=await Promise.all(segments.slice(i,i+8).map(async url=>{
        const response=await fetchAudio(url,15000);
        if(!response.ok)throw new Error('segment');
        return downloadSignal?await readLimited(response,Math.min(limit-downloaded,4*1024*1024)):new Uint8Array(await response.arrayBuffer());
      }));
      downloaded+=batch.reduce((size,chunk)=>size+chunk.length,0);
      if(downloaded>limit)return null;
      chunks.push(...batch);
    }
    const bytes=new Uint8Array(downloaded);
    let at=0;
    for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}
    return {bytes,duration:downloadSignal?playlistDuration:trackDuration,type};
  }
}
function whisperLines(result) {
  const segments=Array.isArray(result?.segments)?result.segments:[];
  const lines=[];
  for(const segment of segments) {
    const text=clean(segment.text);
    if(!text || /^[\p{P}\s♪]*$/u.test(text) || /^(?:thank you\.?|субтитры.*|продолжение следует.*)$/i.test(text))continue;
    if(lines.at(-1)?.text===text && Number(segment.start)-lines.at(-1).time<4)continue;
    const short=text.slice(0,200), words=(Array.isArray(segment.words)?segment.words:[]).map(word=>Number(word?.start));
    const exact=words.length===short.split(/\s+/).length && words.every(Number.isFinite);
    lines.push({time:Math.max(0,Math.round(Number(segment.start)*100)/100),text:short,
      ...(exact?{words:words.map(time=>Math.max(0,Math.round(time*100)/100))}:{})});
  }
  return lines;
}
async function aiLyrics(request,url,env) {
  if(!env.AI)return Response.json({error:'ai_unavailable',lines:[]},{status:503});
  const title=clean(url.searchParams.get('title')).slice(0,160), artist=clean(url.searchParams.get('artist')).slice(0,160);
  const duration=Number(url.searchParams.get('duration'))||0;
  if(!title)return Response.json({lines:[]});
  const key=normalize(title)+'|'+normalize(artist);
  const cached=await env.DB.prepare('SELECT lines,duration FROM volna_ai_lyrics WHERE lyrics_key=?').bind(key).first();
  if(cached)return Response.json({lines:JSON.parse(cached.lines),duration:cached.duration,source:'ai',cached:true});
  let link=https(url.searchParams.get('soundcloud'));
  if(!link.startsWith(origins.soundcloud+'/')) {
    const found=(await search('soundcloud',(artist+' '+title).trim(),'tracks',request.signal).catch(()=>({tracks:[]}))).tracks||[];
    const best=found.map(item=>({item,score:overlap(title,item.title)*.7+(artist?overlap(artist,item.artist+' '+item.title)*.3:.3)-
      (duration && item.duration && Math.abs(item.duration-duration)>20?.4:0)})).sort((a,b)=>b.score-a.score)[0];
    if(!best || best.score<.6)return Response.json({lines:[],reason:'no_audio'});
    link=best.item.url;
  }
  const audio=await soundCloudAudio(link).catch(()=>null);
  if(!audio)return Response.json({lines:[],reason:'no_audio'});
  const result=await env.AI.run('@cf/openai/whisper-large-v3-turbo',{audio:toBase64(audio.bytes),task:'transcribe',vad_filter:true});
  const lines=whisperLines(result);
  if(lines.length>=3)await env.DB.prepare('INSERT OR REPLACE INTO volna_ai_lyrics (lyrics_key,lines,duration,created_at) VALUES (?,?,?,?)')
    .bind(key,JSON.stringify(lines),audio.duration||null,Date.now()).run();
  return Response.json({lines,duration:audio.duration,source:'ai'});
}

// ---------- Состояние сервера для страницы status.seele-music.cc ----------
// Проверяем то, без чего плеер не работает: базу, поиск на YouTube/SoundCloud/Spotify и подбор волны (Deezer).
// Результат помним минуту, чтобы частые заходы на страницу статуса не нагружали сервисы.
let healthCache=null;
async function healthCheck(run) {
  const started=Date.now();
  try {
    const ok=await Promise.race([run(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('timeout')),7000))]);
    return {ok:ok!==false,ms:Date.now()-started};
  } catch(error) {
    return {ok:false,ms:Date.now()-started,error:String(error?.message||error).slice(0,80)};
  }
}
async function healthReport(env) {
  if(healthCache && Date.now()-healthCache.at<60000)return healthCache.pending;
  const entry={at:Date.now()};
  entry.pending=(async()=>{
    const [database,youtube,soundcloud,spotify,wave]=await Promise.all([
      healthCheck(async()=>(await env.DB.prepare('SELECT ? AS ok').bind(1).first())?.ok===1),
      healthCheck(async()=>(await search('youtube','lofi music','tracks')).tracks.length>0),
      healthCheck(async()=>{await soundCloudClient();return (await soundCloudSearch('lofi','tracks')).tracks.length>0;}),
      healthCheck(async()=>(await searchSpotify('lofi','tracks')).tracks.length>0),
      healthCheck(async()=>((await deezer('/chart/0/tracks',{limit:3},60000))?.data||[]).length>0)
    ]);
    return {checks:{database,youtube,soundcloud,spotify,wave},time:Date.now()};
  })();
  healthCache=entry;
  return entry.pending;
}

// ---------- Обложки и тексты через сервер Seele ----------
// У части людей провайдер блокирует или душит YouTube, Spotify, SoundCloud и lrclib.net — тогда обложки и тексты
// песен не грузились, хотя сам Seele открывается. Клиент берёт их отсюда, если напрямую не получилось.
const coverHosts=['ytimg.com','ggpht.com','googleusercontent.com','scdn.co','spotifycdn.com','sndcdn.com','dzcdn.net','deezer.com',
  'mzstatic.com','audius.co','coverartarchive.org','archive.org','userapi.com','vk.com','vk.me','yandex.net'];
async function coverProxy(url) {
  let target;
  try {target=new URL(url.searchParams.get('u')||'');} catch {return new Response(null,{status:400});}
  const host=target.hostname.toLowerCase();
  if(target.protocol!=='https:' || !coverHosts.some(item=>host===item || host.endsWith('.'+item)))return new Response(null,{status:403});
  const response=await fetch(target.href,{headers:{Accept:'image/*'},signal:AbortSignal.timeout(8000),
    cf:{cacheEverything:true,cacheTtl:7*86400}}).catch(()=>null);
  const type=response?.headers.get('Content-Type')||'';
  const size=Number(response?.headers.get('Content-Length')||0);
  if(!response?.ok || !type.toLowerCase().startsWith('image/') || size>4000000)return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return new Response(response.body,{headers:{'Content-Type':type,'Cache-Control':'private, max-age=604800','X-Content-Type-Options':'nosniff'}});
}
async function lrclibProxy(url) {
  const path=url.searchParams.get('path');
  if(!['get','get-cached','search'].includes(path))return Response.json({error:'bad_path'},{status:400});
  const target=new URL('https://lrclib.net/api/'+path);
  for(const key of ['track_name','artist_name','album_name','duration','q']) {
    const value=url.searchParams.get(key);
    if(value)target.searchParams.set(key,value.slice(0,300));
  }
  const response=await fetch(target.href,{headers:{Accept:'application/json','User-Agent':'Seele (https://seele-music.cc)'},
    signal:AbortSignal.timeout(9000),cf:{cacheEverything:true,cacheTtl:86400}}).catch(()=>null);
  if(!response)return Response.json({error:'unavailable'},{status:502});
  return new Response(response.body,{status:response.status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, max-age=3600'}});
}
