const avatarPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const avatarLink=key=>key?'/api/profile/avatar/'+key:null;
const avatarLimit=60000;
const bannerLimit=420000;
const bannerLink=key=>key?'/api/profile/banner/'+key:null;
const handlePattern=/^[a-z0-9_][a-z0-9_.]{2,23}$/;
const reservedHandles=new Set(['admin','owner','ongaku','support','root','api','login','settings','profile','people','moderator']);
function pinnedTracks(json) {
  try {return (JSON.parse(json||'[]')||[]).map(storedTrack).filter(Boolean).slice(0,12);} catch {return [];}
}
// Visible accounts: the owner and active members.
const visibleProfile='(p.account_id=? OR EXISTS (SELECT 1 FROM volna_members m WHERE m.id=p.account_id AND m.disabled_at IS NULL))';
const listenerView=db=>db.withSession?db.withSession('first-primary'):db;

// Список всех видимых людей запоминается в памяти Worker на минуту. Раньше каждый поиск («Везде» ищет и людей)
// и каждое место в рейтинге читали всю таблицу — тысячи строк базы на один запрос.
const peopleTtl=60000;
let peopleCache=null;
async function everyone(db,ownerId) {
  const now=Date.now();
  // Кэш только на настоящей базе Cloudflare (у неё есть withSession); локальная копия и тесты читают базу всегда.
  const ttl=db.withSession?peopleTtl:0;
  if(peopleCache && peopleCache.owner===(ownerId||'') && now-peopleCache.at<ttl)return peopleCache.pending;
  const entry={owner:ownerId||'',at:now,refs:null};
  entry.pending=Promise.resolve().then(()=>listenerView(db).prepare(
    'SELECT a.id AS account_id,p.handle,coalesce(p.nickname,a.name,?) AS nickname,p.avatar_key,p.bio,p.style_json,'+
    'coalesce(p.listening_ms,0) AS listening_ms FROM (SELECT id,name FROM volna_members WHERE disabled_at IS NULL '+
    'UNION SELECT ?,NULL WHERE NOT EXISTS (SELECT 1 FROM volna_members WHERE id=?)) a '+
    'LEFT JOIN volna_listener_profiles p ON p.account_id=a.id ORDER BY listening_ms DESC LIMIT 20000'
  ).bind('Владелец',ownerId||'',ownerId||'').all()).then(result=>result.results||[]);
  entry.pending.catch(()=>{if(peopleCache===entry)peopleCache=null;});
  peopleCache=entry;
  return entry.pending;
}
// Place in the listening ranking (same rules as the leaderboard); null until something was listened to.
// ms — свежее время прослушивания этого человека; остальных берём из списка (он отстаёт максимум на минуту).
async function listenerRank(db,accountId,ownerId,ms) {
  const [people,hidden]=await Promise.all([everyone(db,ownerId),hiddenFromLeaders(db)]);
  ms=ms||0;
  let ahead=0,total=ms>0?1:0;
  for(const person of people) {
    if(person.account_id===accountId || !(person.listening_ms>0) || hidden.has(person.account_id))continue;
    total++;
    if(person.listening_ms>ms || (person.listening_ms===ms && person.account_id<accountId))ahead++;
  }
  // Кто убрал себя из таблицы лидеров, у того места нет.
  if(hidden.has(accountId))return {rank:null,ranked:ms>0?total-1:total,rankHidden:true};
  return ms>0?{rank:ahead+1,ranked:total}:{rank:null,ranked:total};
}
async function listenerSnapshot(db,account,ownerId,includeRank=true) {
  const row=await listenerView(db).prepare(
    'SELECT nickname,avatar_key,listening_ms,handle,bio,banner_key,pinned_json,style_json FROM volna_listener_profiles WHERE account_id=?'
  ).bind(account.id).first();
  const [premium,ranking,popular,followers,releases]=await Promise.all([
    premiumState(db,account.id),
    includeRank?listenerRank(db,account.id,ownerId,row?.listening_ms||0).catch(()=>({rank:null,ranked:0})):null,
    popularCreators(db,[account.id]),
    includeRank?listenerFollowState(db,account.id,account.id,ownerId):null,
    includeRank?releasedTracks(db,account.id,account):null
  ]);
  return accessReply({
    accountId:account.id,
    admin:account.admin,
    seeleFounder:account.id===ownerId,
    nickname:row?.nickname || account.name?.slice(0,40) || 'Владелец',
    avatar:avatarLink(row?.avatar_key),
    listeningMs:row?.listening_ms || 0,
    handle:row?.handle || '',
    bio:row?.bio || '',
    banner:bannerLink(row?.banner_key),
    pinned:pinnedTracks(row?.pinned_json),
    ...(releases?{releases}:{}),
    ...ranking,
    ...(followers?{followerCount:followers.followerCount}:{}),
    premium:premium.active,
    ...creatorBadgeState(popular,account.id),
    premiumUntil:premium.until,
    style:parseStyle(row?.style_json),
    serverTime:Date.now()
  });
}
function validAvatar(encoded) {
  if(typeof encoded!=='string' || encoded.length<12 || encoded.length>avatarLimit || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return false;
  try {
    const bytes=atob(encoded);
    return bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9');
  } catch {return false;}
}
// Premium profile look: two theme colours, profile effect, avatar ring and name style.
const styleEffects=new Set(['none','sparkles','snow','hearts','stars','aurora','sakura','neon']);
const styleRings=new Set(['none','glow','rainbow','fire','ice','gold','neon','flowers','diamonds','hearts','stars','crown','lightning','orbit','cat','halo','horns','sakura']);
const styleNames=new Set(['plain','gradient','glow','rainbow']);
function cleanStyle(value) {
  if(!value || typeof value!=='object')return null;
  const color=hex=>typeof hex==='string' && /^#[0-9a-f]{6}$/i.test(hex)?hex.toLowerCase():null;
  const colors=Array.isArray(value.colors)?value.colors.slice(0,2).map(color):[];
  return {
    colors:colors.length===2 && colors.every(Boolean)?colors:['#5865f2','#eb459e'],
    effect:styleEffects.has(value.effect) && value.effect!=='neon'?value.effect:'none',
    ring:styleRings.has(value.ring)?value.ring:'none',
    name:styleNames.has(value.name)?value.name:'plain',
    // neon outline works together with any effect (older looks stored it as the effect)
    neon:value.neon===true || value.effect==='neon',
    // own colours for the avatar frame (null = the frame's own colours)
    ringColors:Array.isArray(value.ringColors) && value.ringColors.length===2 && value.ringColors.every(hex=>color(hex))?value.ringColors.map(color):null
  };
}
const parseStyle=json=>{try {return cleanStyle(JSON.parse(json||'null'));} catch {return null;}};
function validJpeg(encoded,limit) {
  if(typeof encoded!=='string' || encoded.length<12 || encoded.length>limit || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return false;
  try {
    const bytes=atob(encoded);
    return bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9');
  } catch {return false;}
}
async function listenerProfile(request,url,db,account,ownerId) {
  if(request.method==='GET')return listenerSnapshot(db,account,ownerId,url.searchParams.get('summary')!=='1');
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url,avatarLimit+bannerLimit+40000);
  if(!input)return accessReply({error:'invalid_request'},400);
  if(input.accountId!==account.id)return accessReply({error:'account_changed'},409);
  const name=typeof input.nickname==='string'?input.nickname.trim().normalize('NFC'):'';
  if(!name || name.length>40 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    return accessReply({error:'invalid_nickname'},400);
  }
  if(input.avatar!==undefined && input.avatar!==null && !validAvatar(input.avatar)) {
    return accessReply({error:'invalid_avatar'},400);
  }
  const extras=[];
  if(input.handle!==undefined) {
    const handle=typeof input.handle==='string'?input.handle.trim().toLowerCase().replace(/^@/,''):'';
    if(!handle)return accessReply({error:'handle_required'},400);
    if(handle && (!handlePattern.test(handle) || reservedHandles.has(handle) || handle.endsWith('.')))return accessReply({error:'invalid_handle'},400);
    const taken=handle?await listenerView(db).prepare('SELECT account_id FROM volna_listener_profiles WHERE handle=? AND account_id<>?').bind(handle,account.id).first():null;
    if(taken)return accessReply({error:'handle_taken'},422);
    extras.push(['handle',handle||null]);
  }
  if(input.bio!==undefined) {
    const bio=typeof input.bio==='string'?input.bio.trim().normalize('NFC'):'';
    if(bio.length>160 || /[\u202a-\u202e\u2066-\u2069]/u.test(bio))return accessReply({error:'invalid_bio'},400);
    extras.push(['bio',bio.replace(/[\p{Cc}]/gu,' ')||null]);
  }
  if(input.banner!==undefined) {
    if(input.banner!==null && !validJpeg(input.banner,bannerLimit))return accessReply({error:'invalid_banner'},400);
    extras.push(['banner_key',input.banner?crypto.randomUUID():null],['banner_jpeg',input.banner||null]);
  }
  if(input.style!==undefined) {
    if(input.style!==null && !(await premiumState(db,account.id)).active)return accessReply({error:'premium_required'},403);
    const style=input.style===null?null:cleanStyle(input.style);
    if(input.style!==null && !style)return accessReply({error:'invalid_style'},400);
    extras.push(['style_json',style?JSON.stringify(style):null]);
  }
  if(input.pinned!==undefined) {
    if(!Array.isArray(input.pinned) || input.pinned.length>12)return accessReply({error:'invalid_pinned'},400);
    extras.push(['pinned_json',JSON.stringify(input.pinned.map(storedTrack).filter(Boolean))]);
  }
  if(input.avatar===undefined) {
    await db.prepare(
      'INSERT INTO volna_listener_profiles(account_id,nickname) VALUES (?,?) '+
      'ON CONFLICT(account_id) DO UPDATE SET nickname=excluded.nickname'
    ).bind(account.id,name).run();
  } else {
    // Прежняя ссылка остаётся рабочей и ведёт на текущую аватарку: её ещё помнят чаты, комнаты и открытые страницы.
    await db.prepare(
      'INSERT INTO seele_avatar_keys(old_key,account_id) SELECT avatar_key,account_id FROM volna_listener_profiles '+
      'WHERE account_id=? AND avatar_key IS NOT NULL ON CONFLICT DO NOTHING'
    ).bind(account.id).run();
    await db.prepare(
      'INSERT INTO volna_listener_profiles(account_id,nickname,avatar_key,avatar_jpeg) VALUES (?,?,?,?) '+
      'ON CONFLICT(account_id) DO UPDATE SET nickname=excluded.nickname,avatar_key=excluded.avatar_key,avatar_jpeg=excluded.avatar_jpeg'
    ).bind(account.id,name,input.avatar?crypto.randomUUID():null,input.avatar).run();
  }
  if(extras.length) {
    try {
      await db.prepare('UPDATE volna_listener_profiles SET '+extras.map(([column])=>column+'=?').join(',')+' WHERE account_id=?')
        .bind(...extras.map(([,value])=>value),account.id).run();
    } catch(error) {
      if(/UNIQUE/i.test(String(error?.message||error)))return accessReply({error:'handle_taken'},422);
      throw error;
    }
  }
  peopleCache=null; // новый ник или имя сразу находятся в поиске
  return listenerSnapshot(db,account,ownerId);
}
async function listenerAvatar(request,url,db,ownerId,viewerId='') {
  if(!['GET','HEAD'].includes(request.method))return accessReply({error:'method_not_allowed'},405);
  const key=url.pathname.split('/').at(-1);
  const find=match=>listenerView(db).prepare(
    'SELECT p.avatar_jpeg FROM volna_listener_profiles p LEFT JOIN volna_members m ON m.id=p.account_id '+
    'WHERE '+match+' AND (p.account_id=? OR (m.id IS NOT NULL AND m.disabled_at IS NULL)) '+
    // Человек скрыл аватарку от этого зрителя или заблокировал его: картинки нет нигде — ни в чате, ни в рейтинге.
    'AND NOT EXISTS (SELECT 1 FROM seele_avatar_hidden h WHERE h.account_id=p.account_id AND h.viewer=?) '+
    'AND NOT EXISTS (SELECT 1 FROM seele_blocks b WHERE b.blocker=p.account_id AND b.blocked=?)'
  ).bind(key,ownerId||'',viewerId,viewerId).first();
  const row=avatarPattern.test(key)?await find('p.avatar_key=?')||
    await find('p.account_id=(SELECT account_id FROM seele_avatar_keys WHERE old_key=?)'):null;
  if(!row?.avatar_jpeg)return new Response(null,{status:404,headers:accountHeaders});
  const body=request.method==='HEAD'?null:Uint8Array.from(atob(row.avatar_jpeg),char=>char.charCodeAt(0));
  return new Response(body,{headers:{...accountHeaders,'Content-Type':'image/jpeg','Cross-Origin-Resource-Policy':'same-origin'}});
}
// Сдвиг часового пояса человека в минутах: его «сегодня» начинается в его полночь.
const zoneOffset=value=>{const minutes=Number(value);return Number.isInteger(minutes) && Math.abs(minutes)<=840?minutes:0;};
const localDay=(time,offset)=>Math.floor((time+offset*60000)/86400000);
// Сколько человек слушал сегодня, на этой неделе (с понедельника), в этом месяце и в этом году. Видит только он сам.
// Часы без точного дня (подаренные и накопленные до подсчёта по дням) лежат в строке «минус год»: они идут только в год.
async function listeningPeriods(url,db,account) {
  const today=localDay(Date.now(),zoneOffset(url.searchParams.get('offset')));
  const date=new Date(today*86400000), first=(year,month)=>Date.UTC(year,month,1)/86400000, thisYear=date.getUTCFullYear();
  const week=today-(today+3)%7, month=first(thisYear,date.getUTCMonth()), year=first(thisYear,0);
  const since='coalesce(sum(CASE WHEN day>=? THEN listening_ms END),0)';
  const row=await db.prepare('SELECT '+since+' AS day,'+since+' AS week,'+since+' AS month,'+
    'max(0,coalesce(sum(CASE WHEN day>=? OR day=? THEN listening_ms END),0)) AS year '+
    'FROM volna_listening_days WHERE account_id=? AND (day>=? OR day=?)').bind(today,week,month,year,-thisYear,account.id,Math.min(week,year),-thisYear).first();
  return accessReply({day:row.day,week:row.week,month:row.month,year:row.year});
}
async function recordListening(request,url,db,account) {
  if(request.method==='GET')return listeningPeriods(url,db,account);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input)return accessReply({error:'invalid_request'},400);
  if(input.accountId!==account.id)return accessReply({error:'account_changed'},409);
  const {endedAt,milliseconds}=input, now=Date.now();
  if(!Number.isSafeInteger(endedAt) || !Number.isSafeInteger(milliseconds) || milliseconds<100 ||
    milliseconds>185000 || endedAt>now+2500 || endedAt<now-45000) {
    return accessReply({error:'invalid_progress'},400);
  }
  const end=Math.min(endedAt,now), start=endedAt-milliseconds;
  if(end<=start)return accessReply({ok:true});
  // Take only the portion after the last accepted interval for this account.
  // Сначала счётчики за неделю и за день (они читают старое last_listened_at), потом общий — в одной транзакции.
  const last='coalesce((SELECT last_listened_at FROM volna_listener_profiles WHERE account_id=?),0)';
  await db.batch([
    db.prepare(
      'INSERT INTO volna_listening_weeks(account_id,week,listening_ms) SELECT ?,?,?-max('+last+',?) WHERE ?>'+last+' '+
      'ON CONFLICT(account_id,week) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms'
    ).bind(account.id,listeningWeek(end),end,account.id,start,end,account.id),
    db.prepare(
      'INSERT INTO volna_listening_days(account_id,day,listening_ms) SELECT ?,?,?-max('+last+',?) WHERE ?>'+last+' '+
      'ON CONFLICT(account_id,day) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms'
    ).bind(account.id,localDay(end,zoneOffset(input.offset)),end,account.id,start,end,account.id),
    db.prepare(
      'INSERT INTO volna_listener_profiles(account_id,listening_ms,last_listened_at) VALUES (?,?,?) '+
      'ON CONFLICT(account_id) DO UPDATE SET '+
      'listening_ms=listening_ms+excluded.last_listened_at-max(last_listened_at,excluded.last_listened_at-excluded.listening_ms), '+
      'last_listened_at=excluded.last_listened_at WHERE excluded.last_listened_at>last_listened_at'
    ).bind(account.id,end-start,end)
  ]);
  return accessReply({ok:true});
}
// Номер недели (понедельник 00:00 UTC — начало недели).
const listeningWeek=time=>Math.floor((Math.floor(time/86400000)+3)/7);
async function listenerRanking(request,url,db,account,ownerId) {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const weekly=url.searchParams.get('period')==='week';
  const source=weekly
    ?'(SELECT p.account_id,p.handle,p.nickname,p.avatar_key,w.listening_ms,p.style_json FROM volna_listening_weeks w '+
      'JOIN volna_listener_profiles p ON p.account_id=w.account_id WHERE w.week='+listeningWeek(Date.now())+')'
    :'volna_listener_profiles';
  const rows=await listenerView(db).prepare(
    'WITH ranked AS (SELECT p.account_id,p.handle,coalesce(p.nickname,m.name,?) AS nickname,p.avatar_key,p.listening_ms,p.style_json,'+
    'row_number() OVER (ORDER BY p.listening_ms DESC,p.account_id) AS position '+
    'FROM '+source+' p LEFT JOIN volna_members m ON m.id=p.account_id '+
    'WHERE p.listening_ms>0 AND NOT EXISTS (SELECT 1 FROM seele_privacy s WHERE s.account_id=p.account_id AND s.leaderboard=0) AND (p.account_id=? OR (m.id IS NOT NULL AND m.disabled_at IS NULL))) '+
    'SELECT * FROM ranked WHERE position<=50 OR account_id=? ORDER BY position'
  ).bind('Владелец',ownerId||'',account.id).all();
  const ids=rows.results.map(row=>row.account_id);
  const [premium,popular]=await Promise.all([premiumSet(db,ids),popularCreators(db,ids)]);
  const map=async row=>({position:row.position,nickname:row.nickname,avatar:avatarLink(row.avatar_key),
    seeleFounder:row.account_id===ownerId,
    listeningMs:row.listening_ms,self:row.account_id===account.id,key:await personKey(row),premium:premium.has(row.account_id),
    ...creatorBadgeState(popular,row.account_id),style:premium.has(row.account_id)?parseStyle(row.style_json):null});
  return accessReply({
    leaders:await Promise.all(rows.results.filter(row=>row.position<=50).map(map)),
    own:rows.results.find(row=>row.account_id===account.id)?.position||null,
    hidden:!(await privacyOf(db,account.id)).leaderboard
  });
}

async function listenerBanner(request,url,db,ownerId) {
  if(!['GET','HEAD'].includes(request.method))return accessReply({error:'method_not_allowed'},405);
  const key=url.pathname.split('/').at(-1);
  const row=avatarPattern.test(key)?await listenerView(db).prepare(
    'SELECT p.banner_jpeg FROM volna_listener_profiles p WHERE p.banner_key=? AND '+visibleProfile
  ).bind(key,ownerId||'').first():null;
  if(!row?.banner_jpeg)return new Response(null,{status:404,headers:accountHeaders});
  const body=request.method==='HEAD'?null:Uint8Array.from(atob(row.banner_jpeg),char=>char.charCodeAt(0));
  return new Response(body,{headers:{...accountHeaders,'Cache-Control':'private, max-age=86400','Content-Type':'image/jpeg','Cross-Origin-Resource-Policy':'same-origin'}});
}
// People without an @nickname are opened by an opaque reference (never the account id itself).
async function personRef(accountId) {
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ongaku-person:'+accountId)));
  return '~'+[...digest.slice(0,8)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
// Свежие имя, аватарка и адрес профиля для чата и комнат (там хранятся копии, и они устаревают).
async function currentFaces(db,ids) {
  const faces=new Map();
  for(let start=0;start<ids.length;start+=90) {
    const part=ids.slice(start,start+90);
    const rows=await listenerView(db).prepare(
      'SELECT p.account_id AS id,coalesce(p.nickname,m.name) AS name,p.avatar_key,p.handle FROM volna_listener_profiles p '+
      'LEFT JOIN volna_members m ON m.id=p.account_id WHERE p.account_id IN ('+part.map(()=>'?').join(',')+')'
    ).bind(...part).all();
    for(const row of rows.results||[])faces.set(row.id,{name:cleanRoomText(row.name,40),avatar:avatarLink(row.avatar_key),key:row.handle||null});
  }
  return faces;
}
// Накладывает свежие данные на сохранённую копию; чего нет в профиле, остаётся как было.
const withFace=(person,face)=>face?{...person,name:face.name||person.name,avatar:face.avatar,key:face.key||person.key}:person;
const personKey=async row=>row.handle||await personRef(row.account_id);
// Premium badge and look; the look is only shown while Premium is active.
async function premiumLook(db,accountId,admin=false) {
  const state=await premiumState(db,accountId);
  if(!state.active)return {premium:false,style:null};
  const row=await Promise.resolve().then(()=>db.prepare('SELECT style_json FROM volna_listener_profiles WHERE account_id=?').bind(accountId).first()).catch(()=>null);
  return {premium:true,style:parseStyle(row?.style_json),...(admin?{premiumUntil:state.until,paying:state.manageable && state.renews}:{})};
}
const personCard=async row=>({key:await personKey(row),handle:row.handle||'',nickname:row.nickname||row.handle||'Без имени',
  avatar:avatarLink(row.avatar_key),bio:row.bio||''});
// Everyone visible: active members (with or without a profile) and the owner.
const everyoneSql='SELECT a.id AS account_id,p.handle,coalesce(p.nickname,a.name,?) AS nickname,p.avatar_key,p.bio,p.banner_key,p.pinned_json,p.style_json,'+
  'coalesce(p.listening_ms,0) AS listening_ms FROM (SELECT id,name FROM volna_members WHERE disabled_at IS NULL UNION SELECT ?,NULL WHERE NOT EXISTS (SELECT 1 FROM volna_members WHERE id=?)) a '+
  'LEFT JOIN volna_listener_profiles p ON p.account_id=a.id';
const folded=value=>String(value||'').toLowerCase().normalize('NFKC').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
// People search by @nickname (prefix) or display name.
async function peopleCards(db,rows) {
  const ids=rows.map(row=>row.account_id);
  if(!ids.length)return [];
  const [premium,popular]=await Promise.all([premiumSet(db,ids),popularCreators(db,ids)]);
  return Promise.all(rows.map(async row=>({...await personCard(row),premium:premium.has(row.account_id),
    ...creatorBadgeState(popular,row.account_id),style:premium.has(row.account_id)?parseStyle(row.style_json):null})));
}
async function searchPeople(request,url,db,ownerId,viewerId='') {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const query=(url.searchParams.get('q')||'').trim().toLowerCase().replace(/^@/,'').slice(0,40);
  if(!query)return accessReply({people:[]});
  // Фильтруем в JS (кириллица без проблем с регистром) по списку из памяти — база не читается на каждый поиск.
  const [list,hidden]=await Promise.all([everyone(db,ownerId),hiddenFromSearch(db,viewerId)]);
  const rows={results:hidden.size?list.filter(row=>!hidden.has(row.account_id)):list};
  const name=folded(query);
  const rank=row=>{
    const handle=row.handle||'', nick=folded(row.nickname);
    if(handle===query)return 0;
    if(handle && handle.startsWith(query))return 1;
    if(nick===name)return 2;
    if(nick.startsWith(name) || nick.split(' ').some(word=>word.startsWith(name)))return 3;
    if(handle.includes(query) || nick.includes(name))return 4;
    return 9;
  };
  const found=(rows.results||[]).map(row=>[rank(row),row]).filter(([score])=>score<9).sort((x,y)=>x[0]-y[0]).slice(0,20);
  return accessReply({people:await peopleCards(db,found.map(([,row])=>row))});
}
async function listenerFollowState(db,accountId,viewerId,ownerId) {
  const state=await listenerView(db).prepare(
    'SELECT count(*) AS followerCount, max(f.follower_id=?) AS following FROM seele_listener_follows f '+
    'LEFT JOIN volna_members m ON m.id=f.follower_id WHERE f.followed_id=? AND m.disabled_at IS NULL '+
    'AND (m.id IS NOT NULL OR f.follower_id=?)'
  ).bind(viewerId,accountId,ownerId||'').first();
  return {followerCount:state.followerCount,following:state.following===1};
}
// Аккаунт по @нику или ссылке ~xxxx.
async function personAccount(db,key,ownerId) {
  if(/^~[0-9a-f]{16}$/.test(key)) {
    // Ссылки ~xxxx считаем один раз на весь список, а не на каждый запрос.
    const people=await everyone(db,ownerId), entry=peopleCache;
    let refs=entry?.rows===people?entry.refs:null;
    if(!refs) {
      refs=new Map(await Promise.all(people.map(async person=>[await personRef(person.account_id),person.account_id])));
      if(entry) {entry.rows=people;entry.refs=refs;}
    }
    return refs.get(key)||null;
  }
  // По @нику — сразу через индекс, без перебора всех людей.
  if(handlePattern.test(key))return (await listenerView(db).prepare('SELECT account_id FROM volna_listener_profiles WHERE handle=?').bind(key).first())?.account_id||null;
  return null;
}
async function personProfile(request,url,db,account,ownerId) {
  if(request.method!=='GET' && request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const update=request.method==='POST'?await accessInput(request,url):null;
  if(request.method==='POST' && !['following','blocked','avatarHidden'].some(field=>typeof update?.[field]==='boolean'))return accessReply({error:'invalid_request'},400);
  const key=decodeURIComponent(url.pathname.split('/').at(-1)||'').toLowerCase().replace(/^@/,'');
  let row=null;
  const accountId=await personAccount(db,key,ownerId);
  // Полная строка одного человека (с теми же правилами видимости, что и раньше).
  if(accountId)row=await listenerView(db).prepare(
    'SELECT a.id AS account_id,p.handle,coalesce(p.nickname,a.name,?) AS nickname,p.avatar_key,p.bio,p.banner_key,p.pinned_json,p.style_json,'+
    'coalesce(p.listening_ms,0) AS listening_ms FROM (SELECT id,name FROM volna_members WHERE id=? AND disabled_at IS NULL '+
    'UNION SELECT ?,NULL WHERE ?=? AND NOT EXISTS (SELECT 1 FROM volna_members WHERE id=?)) a '+
    'LEFT JOIN volna_listener_profiles p ON p.account_id=a.id'
  ).bind('Владелец',accountId,accountId,accountId,ownerId||'',accountId).first();
  // Снять свою блокировку или вернуть аватарку можно, даже если тот человек отключён.
  if(!row && !(accountId && (update?.blocked===false || update?.avatarHidden===false)))return accessReply({error:'not_found'},404);
  const target=row?.account_id||accountId;
  if(update) {
    if(target===account.id)return accessReply({error:'cannot_follow_self'},400);
    if(typeof update.blocked==='boolean' || typeof update.avatarHidden==='boolean') {
      if(typeof update.blocked==='boolean')await setBlocked(db,account.id,target,update.blocked);
      if(typeof update.avatarHidden==='boolean')await setAvatarHidden(db,account.id,target,update.avatarHidden);
      const {blocked,avatarHidden}=await relationOf(db,account.id,target);
      return accessReply({...await listenerFollowState(db,target,account.id,ownerId),blocked,avatarHidden});
    }
    if(update.following) {
      const relation=await relationOf(db,account.id,target);
      if(relation.blocked || relation.blockedMe)return accessReply({error:'blocked'},403);
    }
    await db.prepare(update.following?
      'INSERT INTO seele_listener_follows (followed_id,follower_id) VALUES (?,?) ON CONFLICT DO NOTHING':
      'DELETE FROM seele_listener_follows WHERE followed_id=? AND follower_id=?'
    ).bind(row.account_id,account.id).run();
    return accessReply(await listenerFollowState(db,row.account_id,account.id,ownerId));
  }
  const [privacy,relation]=await Promise.all([privacyOf(db,row.account_id),relationOf(db,account.id,row.account_id)]);
  // Кто тебя заблокировал, того профиль не открывается. Владельцу сайта он нужен для управления.
  if(relation.blockedMe && !account.admin)return accessReply({error:'not_found'},404);
  const [popular,followers,rank,look,releases]=await Promise.all([
    popularCreators(db,[row.account_id]),listenerFollowState(db,row.account_id,account.id,ownerId),
    listenerRank(db,row.account_id,ownerId,row.listening_ms||0),premiumLook(db,row.account_id,!!account.admin),
    releasedTracks(db,row.account_id,account)
  ]);
  return accessReply({...await personCard(row),banner:bannerLink(row.banner_key),pinned:pinnedTracks(row.pinned_json),releases,
    seeleFounder:row.account_id===ownerId,
    listeningMs:row.listening_ms||0,self:row.account_id===account.id,...rank,...followers,
    blocked:relation.blocked,avatarHidden:relation.avatarHidden,
    followersVisible:row.account_id===account.id || (privacy.followers==='all' && !relation.blockedMe),
    ...creatorBadgeState(popular,row.account_id),...look});
}
