const sections = {
  wave:'/', search:'/search', library:'/library', likes:'/likes', history:'/history',
  settings:'/settings', files:'/files', profile:'/profile', leaders:'/leaders', premium:'/premium', uploads:'/uploads'
};
const handleFormat = /^[a-z0-9_][a-z0-9_.]{2,23}$/;
const reservedPaths = new Set([...Object.values(sections).map(path=>path.slice(1)),
  'wave','admin','api','assets','connect','login','privacy','terms','tracks','playlists','signout-with-chatgpt']);

export function playerRoute(path) {
  const clean=path.replace(/\/$/,'');
  if(!clean || clean==='/wave')return {name:'wave'};
  for(const [name,section] of Object.entries(sections)) {
    if(clean===section)return {name};
  }
  const setting=/^\/settings\/([a-z]+)$/.exec(clean);
  if(setting)return {name:'settings',id:setting[1]};
  const playlist=/^\/library\/playlist\/([^/]+)$/.exec(clean);
  if(playlist) {
    try {return {name:'playlist',id:decodeURIComponent(playlist[1])};}
    catch {return null;}
  }
  const community=/^\/(tracks|playlists)\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(clean);
  if(community)return {name:community[1]==='tracks'?'published-track':'published-playlist',id:community[2]};
  const group=/^\/library\/(artists|albums)\/([^/]+)$/.exec(clean);
  if(group) {
    try {return {name:'group',group:group[1],id:decodeURIComponent(group[2])};}
    catch {return null;}
  }
  if(clean==='/library/release')return {name:'release'};
  // Профиль: /user/ник. Прежние ссылки вида /ник и /@ник тоже работают.
  const profile=/^\/(user\/@?|@?)([a-z0-9_.~]+)$/i.exec(clean);
  if(!profile)return null;
  const id=profile[2].toLowerCase();
  if(profile[1] && /^~[a-f0-9]{16}$/.test(id))return {name:'user',id};
  if(!handleFormat.test(id) || id.endsWith('.') || (!profile[1] && reservedPaths.has(id)))return null;
  return {name:'user',id};
}

export function playerPath(name,id='') {
  if(name==='profile' && !id)return sections.profile;
  if(name==='settings' && /^[a-z]+$/.test(id))return '/settings/'+id;
  if(name==='playlist' && id)return '/library/playlist/'+encodeURIComponent(id);
  if(name==='published-track' || name==='published-playlist')return (name==='published-track'?'/tracks/':'/playlists/')+encodeURIComponent(id);
  if((name==='artists' || name==='albums') && id)return '/library/'+name+'/'+encodeURIComponent(id);
  if(name==='release' && id)return '/library/release?'+new URLSearchParams({url:id});
  if((name==='user' || name==='profile') && id) {
    return '/user/'+encodeURIComponent(id.toLowerCase());
  }
  return Object.hasOwn(sections,name)?sections[name]:null;
}

// Ник из адреса профиля, вставленного в поиск: /user/ник или полная ссылка на Seele.
export function profileAddress(value) {
  return /^(?:(?:https?:\/\/)?(?:www\.)?(?:seele-music\.cc|(?:seele|ongaku)\.vibe-code-project\.online))?\/user\/@?([a-z0-9_.~]+)\/?(?:[?#].*)?$/i.exec(String(value||'').trim())?.[1].toLowerCase()||'';
}

export function playerReturn(value) {
  if(!value?.startsWith('/') || value.startsWith('//') || value.includes('\\'))return null;
  const target=new URL(value,'https://seele.invalid');
  return target.origin==='https://seele.invalid' && !target.pathname.startsWith('//') && playerRoute(target.pathname)?
    target.pathname+target.search:null;
}
