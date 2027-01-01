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
    'max(0,coalesce(p.listening_ms-p.repeat_ms,0)) AS listening_ms FROM (SELECT id,name FROM volna_members WHERE disabled_at IS NULL '+
    'UNION SELECT ?,NULL WHERE NOT EXISTS (SELECT 1 FROM volna_members WHERE id=?)) a '+
    'LEFT JOIN volna_listener_profiles p ON p.account_id=a.id ORDER BY listening_ms DESC LIMIT 20000'
  ).bind('Владелец',ownerId||'',ownerId||'').all()).then(result=>result.results||[]);
  entry.pending.catch(()=>{if(peopleCache===entry)peopleCache=null;});
  peopleCache=entry;
  return entry.pending;
}
// Place in the listening ranking (same rules as the leaderboard); null until something was listened to.
// Повторы одной песни сверх часа в день в рейтинг не идут (repeat_ms), поэтому здесь время без них.
// ms — свежее время прослушивания этого человека; остальных берём из списка (он отстаёт максимум на минуту).
const rankedTime=row=>Math.max(0,(row?.listening_ms||0)-(row?.repeat_ms||0));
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
// Значок «Создатель Seele»: владелец сайта и те, кому он его дал. Это только значок, прав он не даёт.
async function founderSet(db,ids,ownerId) {
  const {results}=await db.prepare('SELECT account_id FROM seele_founders WHERE account_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all();
  return new Set([ownerId,...results.map(row=>row.account_id)].filter(Boolean));
}
// Значок друга: владелец выдаёт его кнопкой в профиле человека. Тоже только значок.
async function friendSet(db,ids) {
  const {results}=await db.prepare('SELECT account_id FROM seele_friends WHERE account_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all();
  return new Set(results.map(row=>row.account_id));
}
// Значки «Итоги года» для списков людей: id → годы по порядку.
async function reviewYears(db,ids) {
  const {results}=await db.prepare('SELECT account_id,year FROM seele_review_badges WHERE account_id IN (SELECT value FROM json_each(?)) ORDER BY year').bind(JSON.stringify(ids)).all();
  return results.reduce((map,row)=>map.set(row.account_id,[...(map.get(row.account_id)||[]),row.year]),new Map());
}
// Настройки значков из «Конфиденциальности»: какие человек скрыл (их не видит никто) и в каком порядке они стоят.
const badgeKinds=['premium','support','wave','friend','founder','review'];
async function badgePrefs(db,ids) {
  const {results}=await db.prepare("SELECT account_id,hidden_badges,badge_order FROM seele_privacy WHERE (hidden_badges<>'' OR badge_order<>'') AND account_id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  return new Map(results.map(row=>[row.account_id,{hidden:row.hidden_badges.split(',').filter(Boolean),order:row.badge_order.split(',').filter(Boolean)}]));
}
// premium — действует ли подписка (от неё зависит оформление), premiumHidden — скрыт только её значок.
// premiumHidden и badgeOrder есть в ответе всегда: приложение дополняет старый профиль новым и иначе помнило бы прежнее.
function withBadgePrefs(state,{hidden=[],order=[]}={}) {
  const shown={...state,premiumHidden:hidden.includes('premium'),badgeOrder:order};
  if(hidden.includes('wave'))Object.assign(shown,{popularCreator:false,manualCreatorBadge:false});
  if(hidden.includes('founder'))shown.seeleFounder=false;
  if(hidden.includes('friend'))shown.seeleFriend=false;
  if(hidden.includes('support'))shown.supporter=false;
  if(hidden.includes('review'))Object.assign(shown,{reviewBadge:0,reviewOpen:false,reviews:[]});
  return shown;
}
// Сначала в порядке человека, потом те, которым он место не выбирал.
const inOrder=(kinds,order=[])=>[...order.filter(kind=>kinds.includes(kind)),...kinds.filter(kind=>!order.includes(kind))];
// Все значки людей сразу: возвращает функцию «id → значки».
async function badgesOf(db,ids,ownerId) {
  const [premium,popular,founders,friends,reviews,hidden,extras]=await Promise.all([premiumSet(db,ids),popularCreators(db,ids),founderSet(db,ids,ownerId),friendSet(db,ids),reviewYears(db,ids),badgePrefs(db,ids),shopExtras(db,ids)]);
  return id=>withBadgePrefs({premium:premium.has(id),...creatorBadgeState(popular,id),seeleFounder:founders.has(id),seeleFriend:friends.has(id),
    supporter:extras(id).support,supporterColor:extras(id).color,season:extras(id).season,reviews:(reviews.get(id)||[]).map(year=>({year}))},hidden.get(id));
}
// Значки одного человека для профиля. granted — что выдано на самом деле, это нужно кнопкам владельца.
async function profileBadges(db,id,ownerId,admin,self=false) {
  const [popular,founders,friends,review,hidden,extras]=await Promise.all([popularCreators(db,[id]),founderSet(db,[id],ownerId),friendSet(db,[id]),reviewBadge(db,id),badgePrefs(db,[id]),shopExtras(db,[id])]);
  const {support,color,sets,season}=extras(id);
  const state={...creatorBadgeState(popular,id),seeleFounder:founders.has(id),seeleFriend:friends.has(id),supporter:support,supporterColor:color,season,reviewBadge:review.year,reviewOpen:review.open,reviews:review.all};
  return {...withBadgePrefs(state,hidden.get(id)),...(self?{sets}:{}),...(admin?{granted:{wave:state.manualCreatorBadge,friend:state.seeleFriend,support,sets}}:{})};
}
// Для настроек: какие значки у человека есть и какие из них скрыты.
async function ownBadges(db,id,ownerId) {
  const [premium,popular,founders,friends,review,hidden,extras]=await Promise.all([premiumSet(db,[id]),popularCreators(db,[id]),founderSet(db,[id],ownerId),friendSet(db,[id]),reviewBadge(db,id),badgePrefs(db,[id]),shopExtras(db,[id])]);
  const {color}=extras(id), has={premium:premium.has(id),support:extras(id).support,wave:popular.has(id),founder:founders.has(id),friend:friends.has(id),review:review.year>0};
  return inOrder(badgeKinds.filter(kind=>has[kind]),hidden.get(id)?.order).map(kind=>({kind,shown:!hidden.get(id)?.hidden.includes(kind),...(kind==='review'?{year:review.year}:kind==='support'?{color}:{})}));
}
// То же коротким списком для чата и комнат.
async function marksOf(db,ids,ownerId) {
  const badges=await badgesOf(db,ids,ownerId).catch(()=>()=>({}));
  return id=>{
    const state=badges(id);
    return inOrder([state.premium&&!state.premiumHidden&&'premium',state.supporter&&'support',state.popularCreator&&'wave',state.seeleFriend&&'friend',state.seeleFounder&&'founder'].filter(Boolean),state.badgeOrder).map(kind=>kind==='support'?kind+state.supporterColor:kind);
  };
}
// Значок «Итоги 2027» получает тот, кто открыл свои итоги года. По нему открываются итоги: свои — всегда,
// чужие — когда человек их досмотрел и не выключил показ. За каждый год — свой значок.
async function reviewBadge(db,id) {
  const {results}=await db.prepare('SELECT year,finished,shown FROM seele_review_badges WHERE account_id=? ORDER BY year').bind(id).all();
  const all=results.map(row=>({year:row.year,open:row.finished===1 && row.shown===1})), last=all.at(-1);
  return {year:last?.year||0,open:!!last?.open,all};
}
const reviewRow=(db,id,year)=>db.prepare('SELECT year,finished,shown,token FROM seele_review_badges WHERE account_id=? AND year=?').bind(id,year).first();
const reviewState=row=>({seen:!!row,shown:row?row.shown===1:true,link:row?.token?'/recap/'+row.token:''});
// Действия со своими итогами: open — открыл (появляется значок), finish — досмотрел, shown — видят ли их другие, share — ссылка.
async function changeReview(input,db,account) {
  const action=input.review;
  if(action==='open') {
    const today=localDay(Date.now(),zoneOffset(input.offset)), year=Number.isSafeInteger(input.year) && reviewAllowed(input.year,today)?input.year:reviewYear(today);
    if(!year || !(await reviewData(db,account.id,year)).ready)return accessReply({error:'review_closed'},403);
    await db.prepare('INSERT INTO seele_review_badges (account_id,year) VALUES (?,?) ON CONFLICT DO NOTHING').bind(account.id,year).run();
    return accessReply({reviewBadge:year,...reviewState(await reviewRow(db,account.id,year))});
  }
  const year=Number.isSafeInteger(input.year)?input.year:0, row=await reviewRow(db,account.id,year);
  if(!['finish','shown','share'].includes(action) || (action==='shown' && typeof input.shown!=='boolean'))return accessReply({error:'invalid_request'},400);
  if(!row || (action==='share' && !row.finished))return accessReply({error:'review_closed'},403);
  if(action==='finish')await db.prepare('UPDATE seele_review_badges SET finished=1 WHERE account_id=? AND year=?').bind(account.id,year).run();
  // Выключил показ — старая ссылка тоже перестаёт работать.
  else if(action==='shown')await db.prepare('UPDATE seele_review_badges SET shown=?1,token=CASE WHEN ?1=1 THEN token END WHERE account_id=?2 AND year=?3').bind(input.shown?1:0,account.id,year).run();
  else {
    const token=hexAccess(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare('UPDATE seele_review_badges SET shown=1,token=coalesce(token,?) WHERE account_id=? AND year=?').bind(token,account.id,year).run();
  }
  return accessReply({reviewBadge:year,...reviewState(await reviewRow(db,account.id,year))});
}
// Имя человека, если его аккаунт не отключён.
async function reviewOwner(db,id,ownerId) {
  const row=await listenerView(db).prepare('SELECT coalesce(p.nickname,m.name) AS name,m.disabled_at,m.id AS member FROM (SELECT ? AS id) a '+
    'LEFT JOIN volna_members m ON m.id=a.id LEFT JOIN volna_listener_profiles p ON p.account_id=a.id').bind(id).first();
  return row.disabled_at || (!row.member && id!==ownerId)?null:{name:row.name||'Seele'};
}
// Итоги человека по значку в его профиле.
async function personReview(request,url,db,account,ownerId) {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const id=await personAccount(db,decodeURIComponent(url.pathname.split('/').at(-2)||'').toLowerCase().replace(/^@/,''),ownerId);
  const year=Number(url.searchParams.get('year'))||0, closed=()=>accessReply({error:'not_found'},404);
  if(!id)return closed();
  const [row,owner,relation,hidden]=await Promise.all([reviewRow(db,id,year),reviewOwner(db,id,ownerId),relationOf(db,account.id,id),badgePrefs(db,[id])]);
  if(!row || !owner)return closed();
  if(id!==account.id && (!row.finished || !row.shown || relation.blockedMe || hidden.get(id)?.hidden.includes('review')))return closed();
  return accessReply({...await reviewData(db,id,year),...(id===account.id?reviewState(row):{owner:owner.name})});
}
// Итоги по ссылке: открываются без входа, пока человек не выключил показ.
async function sharedReview(db,token,ownerId) {
  if(!/^[a-f0-9]{32}$/.test(token))return null;
  const row=await db.prepare('SELECT account_id,year FROM seele_review_badges WHERE token=? AND shown=1 AND finished=1').bind(token).first();
  const owner=row && await reviewOwner(db,row.account_id,ownerId);
  return owner?{...await reviewData(db,row.account_id,row.year),owner:owner.name}:null;
}
// Когда человек зарегистрировался. У владельца без записи участника берём дату создания его аккаунта.
async function joinedAt(db,accountId) {
  const row=await Promise.resolve().then(()=>db.prepare('SELECT coalesce((SELECT created_at FROM volna_members WHERE id=?),(SELECT created_at FROM volna_profiles WHERE account_id=?)) AS at')
    .bind(accountId,accountId).first()).catch(()=>null);
  return row?.at||0;
}
async function listenerSnapshot(db,account,ownerId,includeRank=true) {
  const row=await listenerView(db).prepare(
    'SELECT nickname,avatar_key,listening_ms,repeat_ms,hours_notice,gift_notice,handle,bio,banner_key,pinned_json,style_json FROM volna_listener_profiles WHERE account_id=?'
  ).bind(account.id).first();
  const [premium,ranking,badges,followers,releases,joined]=await Promise.all([
    premiumState(db,account.id),
    includeRank?listenerRank(db,account.id,ownerId,rankedTime(row)).catch(()=>({rank:null,ranked:0})):null,
    profileBadges(db,account.id,ownerId,account.admin,true),
    includeRank?listenerFollowState(db,account.id,account.id,ownerId):null,
    includeRank?releasedTracks(db,account.id,account):null,
    includeRank?joinedAt(db,account.id):null
  ]);
  return accessReply({
    accountId:account.id,
    admin:account.admin,
    ...badges,
    nickname:row?.nickname || account.name?.slice(0,40) || 'Владелец',
    avatar:avatarLink(row?.avatar_key),
    listeningMs:row?.listening_ms || 0,
    hoursNotice:JSON.parse(row?.hours_notice||'[]'),
    giftNotice:JSON.parse(row?.gift_notice||'[]'),
    handle:row?.handle || '',
    bio:row?.bio || '',
    banner:bannerLink(row?.banner_key),
    pinned:pinnedTracks(row?.pinned_json),
    ...(releases?{releases}:{}),
    ...(includeRank?{joinedAt:joined}:{}),
    ...ranking,
    ...(followers?{followerCount:followers.followerCount}:{}),
    premium:premium.active,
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
  // Купленные сезонные рамка и эффект: они не зависят от Premium.
  if(input.season!==undefined) {
    if(!input.season || typeof input.season!=='object')return accessReply({error:'invalid_style'},400);
    await wearSeason(db,account.id,input.season).run();
  }
  if(input.supporterColor!==undefined) {
    if(!supportColor(input.supporterColor))return accessReply({error:'invalid_style'},400);
    await paintSupport(db,account.id,input.supporterColor).run();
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
// Месяц числом (202701 — январь 2027): по месяцам собираются итоги года.
const listeningMonth=day=>{const date=new Date(day*86400000);return date.getUTCFullYear()*100+date.getUTCMonth()+1;};
// Время по трекам: что именно играло за присланный отрезок. Сумма не больше самого отрезка.
function listenedTracks(list,milliseconds) {
  if(!Array.isArray(list))return [];
  const text=(value,size)=>typeof value==='string'?value.trim().slice(0,size):'';
  let left=milliseconds;
  const tracks=[];
  for(const item of list.slice(0,20)) {
    const key=text(item?.key,200), title=text(item?.title,120), ms=Math.min(left,Number.isSafeInteger(item?.ms)?item.ms:0);
    if(!key || !title || ms<1)continue;
    left-=ms;
    const cover=typeof item.cover==='string' && item.cover.length<=400 && /^(?:https:\/\/|\/api\/community\/)/.test(item.cover)?item.cover:'';
    tracks.push({key,title,artist:text(item.artist,100),genre:text(item.genre,40),cover,ms,
      plays:Number.isSafeInteger(item.plays)?Math.min(5,Math.max(0,item.plays)):0});
  }
  return tracks;
}
const genreNames=[
  [/^(?:hip ?hop|rap|hip ?hop rap|rap hip ?hop|рэп|хип ?хоп|русский рэп|рэп и хип ?хоп|russian rap|rap ru)$/,'Hip-hop'],
  [/^(?:drum (?:and|n) bass|drum bass|dnb|d n b)$/,'Drum and bass'],
  [/^(?:r b|rnb|r b soul|r and b)$/,'R&B'],
  [/^(?:electronic|electronica|электроника|электронная музыка)$/,'Electronic'],
  [/^(?:dance edm|edm|dance)$/,'EDM'],
  [/^(?:фонк|phonk)$/,'Phonk'],[/^(?:рок|rock)$/,'Rock'],[/^(?:поп|pop|поп музыка)$/,'Pop']
];
function genreName(value) {
  const key=value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  if(!key || /^(?:music|музыка|other|другое|unknown|none|all|genre|песня|song)$/.test(key))return '';
  return genreNames.find(([pattern])=>pattern.test(key))?.[1] || value[0].toUpperCase()+value.slice(1);
}
// Один и тот же ник складываем вместе; различаются только большие и маленькие буквы и лишние пробелы.
const sameName=value=>value.trim().toLowerCase().replace(/\s+/g,' ');
// Кого, какой жанр и какие треки человек слушал дольше всего. Видит только он сам.
async function listeningTop(db,account,from=0,to=999999,limit=50) {
  const [groups,tracks]=await db.batch([
    db.prepare("SELECT artist,genre,sum(listening_ms) AS ms,max(CASE WHEN cover<>'' THEN listening_ms ELSE 0 END) AS best,cover "+
      'FROM seele_listening_tracks WHERE account_id=? AND month BETWEEN ? AND ? GROUP BY artist,genre ORDER BY ms DESC LIMIT 5000').bind(account.id,from,to),
    db.prepare('SELECT max(title) AS title,max(artist) AS artist,max(cover) AS cover,sum(listening_ms) AS ms,sum(plays) AS plays FROM seele_listening_tracks '+
      'WHERE account_id=? AND month BETWEEN ? AND ? GROUP BY track_key HAVING ms>=1000 ORDER BY ms DESC,track_key LIMIT ?').bind(account.id,from,to,limit)
  ]);
  return {...topNames(groups,1000,limit),tracks:tracks.results};
}
// Складывает строки «артист + жанр + сколько» в списки главных исполнителей и жанров.
function topNames(groups,least,limit) {
  const names=new Set(groups.results.map(row=>sameName(row.artist)));
  // Совместный трек идёт каждому: «MIGAS, 5mewmet» — и MIGAS, и 5mewmet. Имя с запятой (Tyler, The Creator)
  // делим, только если кто-то из частей встречается и отдельно.
  const credits=artist=>[...new Map(artist.split(/\s+\(?(?:feat\.?|ft\.?|featuring)\s+/i).flatMap(part=>{
    const parts=part.split(/\s*,\s*|\s+&\s+/).filter(Boolean);
    return parts.length>1 && parts.some(name=>names.has(sameName(name)))?parts:[part.trim()];
  }).filter(Boolean).map(name=>[sameName(name),name])).values()];
  const add=(map,label,ms,cover='',best=0)=>{
    const key=sameName(label), item=map.get(key)||{name:label,ms:0,cover:'',best:0};
    item.ms+=ms;
    if(cover && best>item.best)Object.assign(item,{cover,best});
    map.set(key,item);
  };
  const artists=new Map(), genres=new Map(), known=new Map();
  const rows=groups.results.map(row=>({...row,genre:genreName(row.genre),people:credits(row.artist)}));
  for(const row of rows)for(const name of row.people) {
    add(artists,name,row.ms,row.cover,row.best);
    // Самый частый жанр артиста подходит и его трекам без жанра (YouTube и Spotify жанр не сообщают).
    if(row.genre && !known.has(sameName(name)))known.set(sameName(name),row.genre);
  }
  for(const row of rows) {
    const genre=row.genre || row.people.map(name=>known.get(sameName(name))).find(Boolean);
    if(genre)add(genres,genre,row.ms);
  }
  const top=map=>[...map.values()].filter(item=>item.ms>=least).sort((a,b)=>b.ms-a.ms).slice(0,limit).map(({name,ms,cover})=>({name,ms,cover}));
  return {artists:top(artists),genres:top(genres).map(({name,ms})=>({name,ms}))};
}
// Итоги года открыты с 15 по 31 декабря, первый раз — за 2026 год.
function reviewYear(today) {
  const date=new Date(today*86400000);
  const day=date.getUTCDate(), newYear=date.getUTCMonth()===0 && day===1; // 1 января ещё видно, 2 января уже нет
  const year=newYear?date.getUTCFullYear()-1:date.getUTCMonth()===11 && day>=15?date.getUTCFullYear():0;
  return year>=2026?year:0;
}
// Прошедший год можно посмотреть в любое время (строка в настройках), текущий — только в дни показа.
const reviewAllowed=(year,today)=>year>=2026 && (year<new Date(today*86400000).getUTCFullYear() || year===reviewYear(today));
// Свои итоги: в дни показа — за этот год, а с of=2026 — за указанный.
async function yearReview(url,db,account) {
  const asked=Number(url.searchParams.get('of'))||0;
  const today=localDay(Date.now(),zoneOffset(url.searchParams.get('offset'))), year=asked || reviewYear(today);
  const row=year?await reviewRow(db,account.id,year):null;
  if(!year || (asked && !row && !reviewAllowed(asked,today)))return accessReply({year:0,ready:false});
  return accessReply({...await reviewData(db,account.id,year),...reviewState(row)});
}
// За 2026 год время по дням и трекам есть только с конца декабря, поэтому исполнители и жанры взяты из лайков,
// а минуты и недели — из общего счётчика, который работал с самого начала.
async function firstReview(db,id) {
  const year=2026, first=Date.UTC(year,0,1)/86400000, next=Date.UTC(year+1,0,1)/86400000;
  const [likes,time,week,count,track]=await db.batch([
    db.prepare("SELECT artist,genre,count(*) AS ms,max(CASE WHEN cover<>'' THEN liked_at ELSE 0 END) AS best,cover FROM ("+
      "SELECT coalesce(json_extract(track_json,'$.artist'),'') AS artist,coalesce(json_extract(track_json,'$.genre'),'') AS genre,coalesce(json_extract(track_json,'$.cover'),'') AS cover,liked_at "+
      'FROM volna_account_likes WHERE account_id=? AND track_json IS NOT NULL AND liked_at<?) GROUP BY artist,genre ORDER BY ms DESC LIMIT 5000').bind(id,next*86400000),
    db.prepare('SELECT max(0,coalesce(sum(listening_ms),0)) AS ms FROM volna_listening_days WHERE account_id=? AND ((day>=? AND day<?) OR day=?)').bind(id,first,next,-year),
    db.prepare('SELECT week*7-3 AS day,listening_ms AS ms FROM volna_listening_weeks WHERE account_id=? AND week*7-3<? AND listening_ms>=60000 ORDER BY listening_ms DESC,week LIMIT 1').bind(id,next),
    db.prepare('SELECT count(*) AS likes FROM volna_account_likes WHERE account_id=? AND track_json IS NOT NULL AND liked_at<?').bind(id,next*86400000),
    db.prepare('SELECT title,artist,cover,listening_ms AS ms,plays FROM seele_listening_tracks WHERE account_id=? AND month=202612 AND listening_ms>=60000 ORDER BY listening_ms DESC,track_key LIMIT 5').bind(id)
  ]);
  const named={results:likes.results.filter(row=>typeof row.artist==='string' && row.artist.trim()).map(row=>({...row,genre:String(row.genre),cover:String(row.cover)}))};
  const {artists,genres}=topNames(named,2,5), {ms}=time.results[0];
  return {year,byLikes:true,ready:ms>=600000,ms,bestWeek:week.results[0]?.day||null,likes:count.results[0].likes,artists,genres,tracks:track.results,months:[]};
}
async function reviewData(db,id,year) {
  if(year===2026)return firstReview(db,id);
  const first=Date.UTC(year,0,1)/86400000, next=Date.UTC(year+1,0,1)/86400000, from=year*100+1, to=year*100+12;
  const [top,[days,best,counts,months]]=await Promise.all([listeningTop(db,{id},from,to,5),db.batch([
    db.prepare('SELECT coalesce(sum(listening_ms),0) AS ms,count(*) AS days FROM volna_listening_days WHERE account_id=? AND day>=? AND day<? AND listening_ms>=60000').bind(id,first,next),
    db.prepare('SELECT day,listening_ms AS ms FROM volna_listening_days WHERE account_id=? AND day>=? AND day<? AND listening_ms>=60000 ORDER BY listening_ms DESC,day LIMIT 1').bind(id,first,next),
    db.prepare('SELECT count(DISTINCT track_key) AS tracks,coalesce(sum(plays),0) AS plays FROM seele_listening_tracks WHERE account_id=? AND month BETWEEN ? AND ?').bind(id,from,to),
    db.prepare('SELECT month,title,artist,cover,total AS ms FROM (SELECT month,title,artist,cover,sum(listening_ms) OVER (PARTITION BY month) AS total,'+
      'row_number() OVER (PARTITION BY month ORDER BY listening_ms DESC,track_key) AS place FROM seele_listening_tracks WHERE account_id=? AND month BETWEEN ? AND ?) '+
      'WHERE place=1 ORDER BY month').bind(id,from,to)
  ])]);
  const {ms,days:active}=days.results[0], {tracks:trackCount,plays}=counts.results[0];
  return {year,ready:ms>=600000 && top.tracks.length>0,ms,days:active,bestDay:best.results[0]||null,trackCount,plays,...top,months:months.results};
}
// Больше 14 часов за сутки (по UTC) не засчитываем: столько набирают только оставленная музыка и программы.
const listeningDayLimit=14*3600000;
// В таблицу лидеров одна песня идёт не больше часа в день: иначе часы набирают одной песней на повторе.
// Личная статистика и итоги года считают всё время полностью. heard — сколько сегодня звучала каждая песня.
const trackDayLimit=3600000;
function repeatedTime(heard,tracks,share) {
  let repeated=0;
  const next={...heard}, over=value=>Math.max(0,value-trackDayLimit);
  for(const {key,ms} of tracks) {
    const before=Number(next[key])||0, after=before+Math.floor(ms*share);
    next[key]=after;
    repeated+=over(after)-over(before);
  }
  const keys=Object.keys(next);
  return {repeated,heard:keys.length>400?Object.fromEntries(keys.sort((a,b)=>next[b]-next[a]).slice(0,400).map(key=>[key,next[key]])):next};
}
async function recordListening(request,url,db,account) {
  if(request.method==='GET') {
    if(url.searchParams.has('top'))return accessReply(await listeningTop(db,account));
    if(url.searchParams.has('year'))return yearReview(url,db,account);
    if(url.searchParams.has('track')) {
      const row=await db.prepare('SELECT sum(listening_ms) AS listening_ms FROM seele_listening_tracks WHERE account_id=? AND track_key=?')
        .bind(account.id,url.searchParams.get('track').trim().slice(0,200)).first();
      return accessReply({milliseconds:row?.listening_ms||0});
    }
    return listeningPeriods(url,db,account);
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url,32768);
  if(!input)return accessReply({error:'invalid_request'},400);
  if(input.accountId!==account.id)return accessReply({error:'account_changed'},409);
  if(input.review!==undefined)return changeReview(input,db,account);
  // Подарок от друга увидели: больше не показываем. Подарки, пришедшие позже, остаются.
  if(input.giftSeen!==undefined) {
    if(!Number.isSafeInteger(input.giftSeen))return accessReply({error:'invalid_request'},400);
    await db.prepare("UPDATE volna_listener_profiles SET gift_notice=(SELECT json_group_array(json(value)) FROM json_each(gift_notice) WHERE json_extract(value,'$.at')>?) WHERE account_id=?")
      .bind(input.giftSeen,account.id).run();
    return accessReply({ok:true});
  }
  if(input.noticeSeen!==undefined) {
    // Человек прочитал, за что забрали часы: больше не показываем. Более новые сообщения остаются.
    if(!Number.isSafeInteger(input.noticeSeen))return accessReply({error:'invalid_request'},400);
    await db.prepare("UPDATE volna_listener_profiles SET hours_notice=(SELECT json_group_array(json(value)) FROM json_each(hours_notice) WHERE json_extract(value,'$.at')>?) WHERE account_id=?")
      .bind(input.noticeSeen,account.id).run();
    return accessReply({ok:true});
  }
  const {endedAt,milliseconds}=input, now=Date.now();
  if(!Number.isSafeInteger(endedAt) || !Number.isSafeInteger(milliseconds) || milliseconds<100 ||
    milliseconds>185000 || endedAt>now+2500 || endedAt<now-45000) {
    return accessReply({error:'invalid_progress'},400);
  }
  const limitDay=Math.floor(now/86400000);
  const today=await db.prepare('SELECT l.listening_ms,l.heard,p.last_listened_at FROM seele_listening_limits l LEFT JOIN volna_listener_profiles p ON p.account_id=l.account_id WHERE l.account_id=? AND l.day=?').bind(account.id,limitDay).first();
  const used=today?.listening_ms||0;
  const end=Math.min(endedAt,now), start=Math.max(endedAt-milliseconds,end-Math.max(0,listeningDayLimit-used));
  if(end<=start)return accessReply({ok:true});
  // Take only the portion after the last accepted interval for this account.
  // Сначала счётчики за неделю и за день (они читают старое last_listened_at), потом общий — в одной транзакции.
  const last='coalesce((SELECT last_listened_at FROM volna_listener_profiles WHERE account_id=?),0)';
  const tracks=listenedTracks(input.tracks,end-start);
  const accepted=Math.max(0,end-Math.max(start,today?.last_listened_at||0));
  const {repeated,heard}=repeatedTime(JSON.parse(today?.heard||'{}'),tracks,accepted/(end-start));
  const week=listeningWeek(end);
  await db.batch([
    db.prepare(
      'INSERT INTO seele_listening_limits(account_id,day,listening_ms,heard) SELECT ?,?,?-max('+last+',?),? WHERE ?>'+last+' '+
      'ON CONFLICT(account_id) DO UPDATE SET listening_ms=excluded.listening_ms+CASE WHEN day=excluded.day THEN listening_ms ELSE 0 END,day=excluded.day,heard=excluded.heard'
    ).bind(account.id,limitDay,end,account.id,start,JSON.stringify(heard),end,account.id),
    // Если часть отрезка уже засчитана с другого устройства, время треков уменьшается в той же доле.
    ...(tracks.length?[db.prepare(
      'INSERT INTO seele_listening_tracks(account_id,month,track_key,title,artist,genre,cover,listening_ms,plays,first_at,last_at) '+
      "SELECT ?,?,json_extract(value,'$.key'),json_extract(value,'$.title'),json_extract(value,'$.artist'),json_extract(value,'$.genre'),json_extract(value,'$.cover'),"+
      "CAST(json_extract(value,'$.ms')*(?-max("+last+",?))*1.0/? AS INTEGER),json_extract(value,'$.plays'),?,? FROM json_each(?) WHERE ?>"+last+' '+
      'ON CONFLICT(account_id,track_key,month) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms,plays=plays+excluded.plays,last_at=excluded.last_at,'+
      "genre=CASE WHEN excluded.genre<>'' THEN excluded.genre ELSE genre END,cover=CASE WHEN excluded.cover<>'' THEN excluded.cover ELSE cover END"
    ).bind(account.id,listeningMonth(localDay(end,zoneOffset(input.offset))),end,account.id,start,end-start,end,end,JSON.stringify(tracks),end,account.id)]:[]),
    db.prepare(
      'INSERT INTO volna_listening_weeks(account_id,week,listening_ms) SELECT ?,?,?-max('+last+',?) WHERE ?>'+last+' '+
      'ON CONFLICT(account_id,week) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms'
    ).bind(account.id,week,end,account.id,start,end,account.id),
    ...(repeated?[
      db.prepare('UPDATE volna_listening_weeks SET repeat_ms=repeat_ms+? WHERE account_id=? AND week=? AND ?>'+last).bind(repeated,account.id,week,end,account.id),
      db.prepare('UPDATE volna_listener_profiles SET repeat_ms=repeat_ms+? WHERE account_id=? AND last_listened_at<?').bind(repeated,account.id,end)
    ]:[]),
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
    ?'(SELECT p.account_id,p.handle,p.nickname,p.avatar_key,max(0,w.listening_ms-w.repeat_ms) AS listening_ms,p.style_json FROM volna_listening_weeks w '+
      'JOIN volna_listener_profiles p ON p.account_id=w.account_id WHERE w.week='+listeningWeek(Date.now())+')'
    :'(SELECT account_id,handle,nickname,avatar_key,max(0,listening_ms-repeat_ms) AS listening_ms,style_json FROM volna_listener_profiles)';
  const rows=await listenerView(db).prepare(
    'WITH ranked AS (SELECT p.account_id,p.handle,coalesce(p.nickname,m.name,?) AS nickname,p.avatar_key,p.listening_ms,p.style_json,'+
    'row_number() OVER (ORDER BY p.listening_ms DESC,p.account_id) AS position '+
    'FROM '+source+' p LEFT JOIN volna_members m ON m.id=p.account_id '+
    'WHERE p.listening_ms>0 AND NOT EXISTS (SELECT 1 FROM seele_privacy s WHERE s.account_id=p.account_id AND s.leaderboard=0) AND (p.account_id=? OR (m.id IS NOT NULL AND m.disabled_at IS NULL))) '+
    'SELECT * FROM ranked WHERE position<=50 OR account_id=? ORDER BY position'
  ).bind('Владелец',ownerId||'',account.id).all();
  const ids=rows.results.map(row=>row.account_id);
  const badges=await badgesOf(db,ids,ownerId);
  const map=async row=>{const marks=badges(row.account_id);return {position:row.position,nickname:row.nickname,avatar:avatarLink(row.avatar_key),
    listeningMs:row.listening_ms,self:row.account_id===account.id,key:await personKey(row),
    ...marks,style:marks.premium?parseStyle(row.style_json):null};};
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
async function currentFaces(db,ids,ownerId) {
  const faces=new Map();
  for(let start=0;start<ids.length;start+=90) {
    const part=ids.slice(start,start+90);
    const rows=await listenerView(db).prepare(
      'SELECT p.account_id AS id,coalesce(p.nickname,m.name) AS name,p.avatar_key,p.handle FROM volna_listener_profiles p '+
      'LEFT JOIN volna_members m ON m.id=p.account_id WHERE p.account_id IN ('+part.map(()=>'?').join(',')+')'
    ).bind(...part).all();
    const marks=await marksOf(db,part,ownerId);
    for(const row of rows.results||[])faces.set(row.id,{name:cleanRoomText(row.name,40),avatar:avatarLink(row.avatar_key),key:row.handle||null,marks:marks(row.id)});
  }
  return faces;
}
// Накладывает свежие данные на сохранённую копию; чего нет в профиле, остаётся как было.
const withFace=(person,face)=>face?{...person,name:face.name||person.name,avatar:face.avatar,key:face.key||person.key,marks:face.marks}:person;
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
async function peopleCards(db,rows,ownerId) {
  const ids=rows.map(row=>row.account_id);
  if(!ids.length)return [];
  const badges=await badgesOf(db,ids,ownerId);
  return Promise.all(rows.map(async row=>{
    const marks=badges(row.account_id);
    return {...await personCard(row),...marks,style:marks.premium?parseStyle(row.style_json):null};
  }));
}
async function searchPeople(request,url,db,ownerId,viewerId='') {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const query=(url.searchParams.get('q')||'').trim().toLowerCase().replace(/^(?:(?:https?:\/\/)?[a-z0-9.-]+)?\/user\//,'').replace(/^@/,'').replace(/\/$/,'').slice(0,40);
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
  return accessReply({people:await peopleCards(db,found.map(([,row])=>row),ownerId)});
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
// GET /api/people/<ник>/likes — лайки человека. Их видит только владелец сайта, менять их здесь нельзя.
const personLikesPage=200;
async function personLikes(request,url,db,account,ownerId) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const id=await personAccount(db,decodeURIComponent(url.pathname.split('/').at(-2)||'').toLowerCase().replace(/^@/,''),ownerId);
  if(!id)return accessReply({error:'not_found'},404);
  const from=Number(url.searchParams.get('offset')), offset=Number.isSafeInteger(from) && from>0?from:0;
  const view=listenerView(db);
  const [rows,count]=await Promise.all([
    view.prepare('SELECT track_json FROM volna_account_likes WHERE account_id=? AND track_json IS NOT NULL ORDER BY liked_at DESC,track_key LIMIT ? OFFSET ?')
      .bind(id,personLikesPage,offset).all(),
    view.prepare('SELECT count(*) AS total FROM volna_account_likes WHERE account_id=? AND track_json IS NOT NULL').bind(id).first()
  ]);
  const total=count?.total||0, next=offset+(rows.results||[]).length;
  return accessReply({tracks:(rows.results||[]).map(row=>JSON.parse(row.track_json)),total,next:next>offset && next<total?next:0});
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
    'coalesce(p.listening_ms,0) AS listening_ms,coalesce(p.repeat_ms,0) AS repeat_ms FROM (SELECT id,name FROM volna_members WHERE id=? AND disabled_at IS NULL '+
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
  const [badges,followers,rank,look,releases,joined]=await Promise.all([
    profileBadges(db,row.account_id,ownerId,!!account.admin),listenerFollowState(db,row.account_id,account.id,ownerId),
    listenerRank(db,row.account_id,ownerId,rankedTime(row)),premiumLook(db,row.account_id,!!account.admin),
    releasedTracks(db,row.account_id,account),joinedAt(db,row.account_id)
  ]);
  return accessReply({...await personCard(row),banner:bannerLink(row.banner_key),pinned:pinnedTracks(row.pinned_json),releases,
    listeningMs:row.listening_ms||0,joinedAt:joined,self:row.account_id===account.id,...rank,...followers,
    blocked:relation.blocked,avatarHidden:relation.avatarHidden,
    followersVisible:row.account_id===account.id || (privacy.followers==='all' && !relation.blockedMe),
    ...badges,...look});
}
