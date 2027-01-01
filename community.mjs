const communityId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const uploadChunkSize=512*1024;
const uploadLimit=12*1024*1024;
const communityReply=(body,status=200)=>Response.json(body,{status,headers:accountHeaders});
const communityError=(error,status)=>communityReply({error},status);
const communityText=(value,limit)=>typeof value==='string'?value.trim().slice(0,limit):'';
const communityTrackFields='id,owner,title,artist,cover_version,duration,premium';
const communityDuration=value=>Number.isFinite(value) && value>0 && value<=18000?value:0;
const communityCoverLimit=384*1024;
// Загруженные треки: у одного человека до 36 МБ, у всех вместе до 2 ГБ (тариф базы — 10 ГБ).
const uploadOwnerLimit=36*1024*1024;
const uploadTotalLimit=2*1024*1024*1024;
const communityPlaylistTracks=4000, communityPlaylistBytes=6000000;
// Обложки плейлистов: гифка до 10 МБ, у одного человека до 60 МБ, всего до 1 ГБ (тариф базы — 10 ГБ).
const playlistCoverLimit=10*1024*1024;
const playlistCoverOwnerLimit=60*1024*1024;
const playlistCoverTotalLimit=1024*1024*1024;
const creatorPlaySlot=30*60*1000;
const discoveryDay=86400000;
// Значок «На волне»: столько разных людей должны послушать автора за календарный месяц (по UTC).
const creatorBadgeThreshold=50;
const creatorListenTime=40000;
// С одной сети засчитываем не больше двух слушателей, чтобы один человек не набирал их запасными аккаунтами.
const listenersPerNetwork=2;

async function popularCreators(db,ids) {
  const authors=[...new Set(ids)];
  if(!authors.length)return new Map();
  const now=new Date();
  const monthStart=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)/creatorPlaySlot;
  const {results}=await listenerView(db).prepare(
    'WITH targets AS (SELECT value FROM json_each(?)), people AS ('+
    'SELECT p.author,p.listener,max(p.network) AS network FROM seele_creator_plays p LEFT JOIN volna_members m ON m.id=p.listener '+
    'WHERE p.slot>=? AND p.author IN (SELECT value FROM targets) AND p.listener<>p.author AND m.disabled_at IS NULL '+
    'GROUP BY p.author,p.listener), networks AS ('+
    'SELECT author,CASE WHEN network IS NULL THEN count(*) ELSE min(count(*),?) END AS listeners FROM people GROUP BY author,network), roles AS ('+
    'SELECT author, 0 AS manual FROM networks GROUP BY author HAVING sum(listeners)>=? UNION ALL '+
    'SELECT author, 1 FROM seele_creator_badge_grants WHERE author IN (SELECT value FROM targets)) '+
    'SELECT author,max(manual) AS manual FROM roles GROUP BY author'
  ).bind(JSON.stringify(authors),monthStart,listenersPerNetwork,creatorBadgeThreshold).all();
  return new Map(results.map(row=>[row.author,row.manual===1]));
}
// Сеть слушателя храним только в виде подписи, своей для каждого месяца: сам адрес по ней не узнать.
async function listenerNetwork(request,secret) {
  const network=pairNetwork(request);
  if(!network || !secret)return null;
  const key=await crypto.subtle.importKey('raw',accessEncoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const month=new Date().toISOString().slice(0,7);
  return hexAccess(await crypto.subtle.sign('HMAC',key,accessEncoder.encode('listen:'+month+':'+network))).slice(0,24);
}
// Прослушивание засчитывается в два шага: плеер сообщает о начале и потом о 40 секундах, а время между ними
// считает сервер. Начатое прослушивание у человека одно, поэтому слушать сразу много треков нельзя.
async function communityListen(request,db,account,row,secret) {
  if(!row.published)return communityError('not_found',404);
  const input=await readAccountBody(request,256).catch(()=>null);
  const done=new Response(null,{status:204,headers:accountHeaders});
  // Старые открытые версии плеера присылают запрос без шага: их прослушивания проверить нельзя.
  if(row.owner===account.id || !['start','finish'].includes(input?.stage))return done;
  const now=Date.now();
  if(input.stage==='start') {
    await db.prepare('INSERT INTO seele_listen_starts (listener,track,started) VALUES (?,?,?) '+
      'ON CONFLICT(listener) DO UPDATE SET track=excluded.track,started=excluded.started').bind(account.id,row.id,now).run();
    return done;
  }
  const started=await db.prepare('DELETE FROM seele_listen_starts WHERE listener=? AND track=? AND started<=? RETURNING started')
    .bind(account.id,row.id,now-creatorListenTime).first();
  if(!started)return communityError('listen_restart',409);
  await db.prepare('INSERT INTO seele_creator_plays (track,listener,slot,author,network) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING')
    .bind(row.id,account.id,Math.floor(now/creatorPlaySlot),row.owner,await listenerNetwork(request,secret)).run();
  return done;
}
function creatorBadgeState(popular,id) {
  return {popularCreator:popular.has(id),manualCreatorBadge:popular.get(id)===true};
}
async function setCreatorBadge(request,url,env,account) {
  if(!account?.admin)return communityError('forbidden',403);
  if(request.method!=='POST')return communityError('method_not_allowed',405);
  const body=await accessInput(request,url);
  if(typeof body?.granted!=='boolean' || (body.badge!==undefined && body.badge!=='friend') || (body.person!==null &&
    (typeof body.person!=='string' || !/^@?(?:[a-z0-9_][a-z0-9_.]{2,23}|~[0-9a-f]{16})$/i.test(body.person))))
    return communityError('invalid_request',400);
  const target=body.person===null?account.id:(await findPerson(env,body.person))?.account_id;
  if(!target)return communityError('not_found',404);
  if(body.badge==='friend') {
    await env.DB.prepare(body.granted?'INSERT INTO seele_friends (account_id) VALUES (?) ON CONFLICT DO NOTHING':
      'DELETE FROM seele_friends WHERE account_id=?').bind(target).run();
    return communityReply({seeleFriend:body.granted});
  }
  if(body.granted)await env.DB.prepare('INSERT INTO seele_creator_badge_grants (author,granted_at) VALUES (?,?) ON CONFLICT DO NOTHING')
    .bind(target,Date.now()).run();
  else await env.DB.prepare('DELETE FROM seele_creator_badge_grants WHERE author=?').bind(target).run();
  return communityReply(creatorBadgeState(await popularCreators(env.DB,[target]),target));
}
const communityTrack=(row,account)=>({id:'seele:'+row.id,platform:'seele',title:row.title,artist:row.artist,
  url:'/tracks/'+row.id,own:row.owner===account.id,duration:row.duration,
  ...(row.premium && row.owner===account.id?{whilePremium:true}:{}),
  ...(row.cover_version?{cover:'/api/community/tracks/'+row.id+'/cover?v='+row.cover_version}:{})});
const communityPlaylist=(row,account)=>({id:'seele-playlist:'+row.id,platform:'seele',type:'playlist',
  title:row.title,count:row.count,url:'/playlists/'+row.id,own:row.owner===account.id,
  ...(row.cover_version?{cover:'/api/community/playlists/'+row.id+'/cover?v='+row.cover_version}:{})});

// Кто выложил: имя и адрес профиля. Не показываем, если человек закрыл поиск себя, отключён или заблокировал смотрящего.
async function communityAuthors(db,rows,account,ownerId) {
  const ids=[...new Set(rows.map(row=>row.owner))];
  if(!ids.length)return ()=>({});
  const {results}=await listenerView(db).prepare('SELECT a.value AS account_id,p.handle,coalesce(p.nickname,m.name,?) AS nickname FROM json_each(?) a '+
    'LEFT JOIN volna_members m ON m.id=a.value LEFT JOIN volna_listener_profiles p ON p.account_id=a.value '+
    'LEFT JOIN seele_privacy s ON s.account_id=a.value '+
    'WHERE a.value=? OR ((a.value=? OR (m.id IS NOT NULL AND m.disabled_at IS NULL)) AND coalesce(s.searchable,1)=1 '+
    'AND NOT EXISTS (SELECT 1 FROM seele_blocks b WHERE b.blocker=a.value AND b.blocked=?))')
    .bind('Владелец',JSON.stringify(ids),account.id,ownerId||'',account.id).all();
  const authors=new Map(await Promise.all(results.map(async row=>[row.account_id,{key:await personKey(row),nickname:row.nickname}])));
  return row=>authors.has(row.owner)?{author:authors.get(row.owner)}:{};
}

// Выпущенные человеком треки, новые сверху: для профиля и страницы «Мои публикации».
async function releasedTracks(db,owner,account) {
  const {results}=await db.prepare('SELECT '+communityTrackFields+' FROM seele_uploads WHERE owner=? AND published=1 ORDER BY created DESC')
    .bind(owner).all();
  return results.map(row=>communityTrack(row,account));
}

async function communitySearch(db,params,account,ownerId) {
  const type=params.get('type')||'all';
  const terms=accountNormalize(params.get('q')).split(' ').filter(Boolean).slice(0,8);
  const predicate=terms.length?terms.map(()=> 'instr(terms,?)>0').join(' AND '):'1=1';
  const [tracks,playlists]=await Promise.all([
    ['tracks','all'].includes(type)?db.prepare('SELECT '+communityTrackFields+' FROM seele_uploads WHERE published=1 AND '+predicate+
      ' ORDER BY created DESC LIMIT 40').bind(...terms).all():null,
    ['playlists','all'].includes(type)?db.prepare('SELECT id,owner,title,count,cover_version FROM seele_public_playlists WHERE '+predicate+
      ' ORDER BY updated DESC LIMIT 30').bind(...terms).all():null
  ]);
  const author=await communityAuthors(db,playlists?.results||[],account,ownerId);
  return communityReply({tracks:tracks?.results.map(row=>communityTrack(row,account))||[],
    playlists:playlists?.results.map(row=>({...communityPlaylist(row,account),...author(row)}))||[]});
}

// Главная: шесть случайных треков и плейлистов сообщества. seen — что человек видел в прошлый раз:
// это показываем, только если нового не хватает, поэтому после перезапуска набор другой.
async function communityDiscovery(db,params,account,ownerId) {
  const seen=JSON.stringify((params.get('seen')||'').split(',').filter(id=>communityId.test(id)).slice(0,12));
  const pick=' ORDER BY id IN (SELECT value FROM json_each(?)),random() LIMIT 6';
  const [tracks,playlists]=await Promise.all([
    db.prepare('SELECT '+communityTrackFields+' FROM seele_uploads WHERE published=1'+pick).bind(seen).all(),
    db.prepare('SELECT id,owner,title,count,cover_version FROM seele_public_playlists'+pick).bind(seen).all()
  ]);
  const author=await communityAuthors(db,playlists.results,account,ownerId);
  return communityReply({tracks:tracks.results.map(row=>communityTrack(row,account)),
    playlists:playlists.results.map(row=>({...communityPlaylist(row,account),...author(row)}))});
}

function communityRange(value,size) {
  if(!value)return {start:0,end:size-1,partial:false};
  const parts=/^bytes=(\d*)-(\d*)$/.exec(value);
  if(!parts || (!parts[1]&&!parts[2]))return null;
  const start=parts[1]?Number(parts[1]):Math.max(0,size-Number(parts[2]));
  const end=parts[1]&&parts[2]?Math.min(size-1,Number(parts[2])):size-1;
  return start<size && end>=start?{start,end,partial:true}:null;
}

function communityAudio(request,db,row) {
  const range=communityRange(request.headers.get('Range'),row.size);
  const headers=new Headers({...accountHeaders,'Content-Type':'audio/mpeg','Accept-Ranges':'bytes',
    'Cross-Origin-Resource-Policy':'same-origin'});
  if(!range) {
    headers.set('Content-Range','bytes */'+row.size);
    return new Response(null,{status:416,headers});
  }
  const {start,end,partial}=range;
  headers.set('Content-Length',String(end-start+1));
  if(partial)headers.set('Content-Range','bytes '+start+'-'+end+'/'+row.size);
  let offset=start;
  const body=request.method==='HEAD'?null:new ReadableStream({
    async pull(controller) {
      const part=Math.floor(offset/uploadChunkSize);
      const skip=offset%uploadChunkSize;
      const length=Math.min(uploadChunkSize-skip,end-offset+1);
      try {
        const chunk=await db.prepare('SELECT substr(audio,?,?) AS bytes FROM seele_upload_parts WHERE track=? AND part=?')
          .bind(skip+1,length,row.id,part).first();
        if(chunk?.bytes?.length!==length)throw new Error('Missing audio');
        controller.enqueue(Uint8Array.from(chunk.bytes));
        offset+=length;
        if(offset>end)controller.close();
      } catch(error) {controller.error(error);}
    }
  });
  return new Response(body,{status:partial?206:200,headers});
}

async function uploadBytes(request,limit,exact=true) {
  if(!request.body || Number(request.headers.get('Content-Length')||0)>limit)return null;
  const out=new Uint8Array(limit);
  const reader=request.body.getReader();
  let offset=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)return exact?(offset===limit?out:null):out.slice(0,offset);
      if(offset+value.length>limit){await reader.cancel();return null;}
      out.set(value,offset);
      offset+=value.length;
    }
  } finally {reader.releaseLock();}
}

const coverReply=(method,{jpeg})=>new Response(method==='HEAD'?null:Uint8Array.from(jpeg),{headers:{...accountHeaders,
  'Content-Type':'image/jpeg','Content-Length':String(jpeg.length),'Cross-Origin-Resource-Policy':'same-origin'}});
// Картинка обложки из запроса или null, если это не JPEG подходящего размера.
async function coverBytes(request) {
  const bytes=await uploadBytes(request,communityCoverLimit,false);
  return bytes && jpegBytes(bytes)?bytes:null;
}
function jpegBytes(bytes) {
  return bytes.length>=6 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 && bytes.at(-2)===255 && bytes.at(-1)===217;
}
// Загружать треки можно только со своей подпиской: оплаченной или выданной лично. Подаренный всем Premium не считается.
// Такие треки отмечены premium=1 и живут, пока есть подписка. Загруженные раньше (premium=0) и треки владельца остаются навсегда.
// updated_at даёт те же полтора дня запаса, если подписку забрали по ошибке или оплата немного задержалась.
async function removeExpiredUploads(db,now=Date.now()) {
  await db.prepare('DELETE FROM seele_uploads WHERE id IN (SELECT u.id FROM seele_uploads u WHERE u.premium=1 AND NOT EXISTS ('+
    'SELECT 1 FROM volna_premium p WHERE p.account_id=u.owner AND max(coalesce(p.until_at,0),p.gift_until_at,coalesce(p.updated_at,0))>?) LIMIT 200)')
    .bind(now-premiumGrace).run();
}
async function uploadStart(request,db,account) {
  if(!account.admin && !(await premiumState(db,account.id)).personal)return communityError('premium_required',403);
  const input=await readAccountBody(request,4096).catch(()=>null);
  const title=communityText(input?.title,120),artist=communityText(input?.artist,100),size=input?.size;
  if(!title || !artist || !Number.isInteger(size) || size<4 || size>uploadLimit || input?.permission!==true)
    return communityError('invalid_upload',400);
  const now=Date.now(),id=crypto.randomUUID();
  await db.prepare('DELETE FROM seele_uploads WHERE published=0 AND created<?').bind(now-3600000).run();
  const inserted=await db.prepare('INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created,duration,premium) '+
    'SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT coalesce(sum(size),0) FROM seele_uploads WHERE owner=?) + ? <= ? '+
    'AND (SELECT coalesce(sum(size),0) FROM seele_uploads) + ? <= ? '+
    'AND (SELECT count(*) FROM seele_uploads WHERE owner=?)<50 RETURNING id')
    .bind(id,account.id,title,artist,accountNormalize(title+' '+artist),size,now,communityDuration(input.duration),account.admin?0:1,account.id,size,uploadOwnerLimit,size,
      uploadTotalLimit,account.id).first();
  if(inserted)return communityReply({id,chunkSize:uploadChunkSize},201);
  // Человек должен понимать, чьё место кончилось: его собственное или общее.
  const used=await db.prepare('SELECT coalesce(sum(size),0) AS size,count(*) AS total FROM seele_uploads WHERE owner=?').bind(account.id).first();
  return communityError(used.total>=50 || used.size+size>uploadOwnerLimit?'upload_quota':'upload_full',409);
}

async function communityUpload(request,db,account,id,action,secret='',ownerId='') {
  const row=await db.prepare('SELECT * FROM seele_uploads WHERE id=?').bind(id).first();
  if(!row)return communityError('not_found',404);
  const method=request.method;
  if(method==='POST' && action==='listen')return communityListen(request,db,account,row,secret);
  if(readMethods.has(method)) {
    if(!row.published)return communityError('not_found',404);
    if(action==='audio')return communityAudio(request,db,row);
    if(action==='cover') {
      const cover=row.cover_version && await db.prepare('SELECT jpeg FROM seele_upload_covers WHERE track=?').bind(id).first();
      if(!cover)return communityError('not_found',404);
      return coverReply(method,cover);
    }
    if(!action)return communityReply({track:communityTrack(row,account),...(await communityAuthors(db,[row],account,ownerId))(row)});
  }
  if(row.owner!==account.id && !(account.admin && method==='DELETE'))return communityError('forbidden',403);
  if(method==='DELETE' && !action) {
    await db.prepare('DELETE FROM seele_uploads WHERE id=?').bind(id).run();
    return communityReply({ok:true});
  }
  if(method==='PUT' && action==='cover') {
    const bytes=await coverBytes(request);
    if(!bytes)return communityError('invalid_cover',400);
    await db.batch([
      db.prepare('INSERT INTO seele_upload_covers(track,jpeg) VALUES (?,?) ON CONFLICT(track) DO UPDATE SET jpeg=excluded.jpeg')
        .bind(id,bytes.buffer),
      db.prepare('UPDATE seele_uploads SET cover_version=cover_version+1 WHERE id=?').bind(id)
    ]);
    const current=await db.prepare('SELECT '+communityTrackFields+' FROM seele_uploads WHERE id=?').bind(id).first();
    return current?communityReply({track:communityTrack(current,account)}):communityError('not_found',404);
  }
  if(method==='PUT' && /^\d+$/.test(action) && !row.published) {
    const part=Number(action),length=Math.min(uploadChunkSize,row.size-part*uploadChunkSize);
    if(length<=0)return communityError('invalid_upload',400);
    const bytes=await uploadBytes(request,length);
    if(!bytes || part===0 && !(bytes[0]===73 && bytes[1]===68 && bytes[2]===51 ||
      bytes[0]===255 && (bytes[1]&224)===224 && (bytes[1]&6)!==0))return communityError('invalid_audio',400);
    await db.prepare('INSERT INTO seele_upload_parts (track,part,audio) SELECT ?,?,? '+
      'WHERE EXISTS (SELECT 1 FROM seele_uploads WHERE id=? AND published=0) '+
      'ON CONFLICT(track,part) DO UPDATE SET audio=excluded.audio')
      .bind(id,part,bytes.buffer,id).run();
    return communityReply({ok:true});
  }
  if(method==='POST' && action==='publish') {
    const published=await db.prepare('UPDATE seele_uploads SET published=1 WHERE id=? AND '+
      '(SELECT count(*) FROM seele_upload_parts WHERE track=?)=? RETURNING '+communityTrackFields)
      .bind(id,id,Math.ceil(row.size/uploadChunkSize)).first();
    return published?communityReply({track:communityTrack(published,account)}):communityError('incomplete_upload',409);
  }
  return communityError('method_not_allowed',405);
}

function communityPlaylistEntry(raw) {
  const track=storedTrack(raw);
  if(!track)return null;
  if(track.platform==='seele') {
    const id=track.id.startsWith('seele:')?track.id.slice(6):'';
    return communityId.test(id)?{id,platform:'seele'}:null;
  }
  if(!['youtube','soundcloud','spotify','yandex','deezer'].includes(track.platform))return null;
  const {preview,apple,playPlatform,cover,tags,...clean}=track;
  const hosts=new Set(['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be',
    'soundcloud.com','www.soundcloud.com','on.soundcloud.com','snd.sc','open.spotify.com','music.yandex.ru']);
  for(const key of ['url','spotify','soundcloud']) {
    if(!clean[key])continue;
    const url=new URL(clean[key]);
    if(!hosts.has(url.hostname) || url.searchParams.has('secret_token') ||
      /\/s-[a-zA-Z0-9]+\/?$/.test(url.pathname))delete clean[key];
  }
  return clean;
}

// Короткие плейлисты раньше лежали обычным текстом, новые — сжатые: иначе тысячи треков не помещаются в ячейку базы (2 МБ).
const publicPlaylistTracks=async value=>JSON.parse(typeof value==='string'?value:await unpackText(value));

async function communityPlaylistRequest(request,db,account,id,ownerId) {
  const row=await db.prepare('SELECT * FROM seele_public_playlists WHERE id=?').bind(id).first();
  if(readMethods.has(request.method)) {
    if(!row)return communityError('not_found',404);
    const tracks=await publicPlaylistTracks(row.tracks);
    const ids=[...new Set(tracks.filter(track=>track.platform==='seele').map(track=>track.id))];
    const saved=ids.length?await db.prepare('SELECT '+communityTrackFields+' FROM seele_uploads WHERE published=1 AND id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(ids)).all():null;
    const resolved=new Map(saved?.results.map(row=>[row.id,communityTrack(row,account)]));
    return communityReply({playlist:{...communityPlaylist(row,account),...(await communityAuthors(db,[row],account,ownerId))(row)},
      tracks:tracks.flatMap(track=>track.platform!=='seele'?[track]:resolved.has(track.id)?[resolved.get(track.id)]:[])});
  }
  if(row && row.owner!==account.id && !(account.admin && request.method==='DELETE'))return communityError('forbidden',403);
  if(request.method==='DELETE') {
    if(row)await db.prepare('DELETE FROM seele_public_playlists WHERE id=?').bind(id).run();
    return communityReply({ok:true});
  }
  if(request.method!=='PUT')return communityError('method_not_allowed',405);
  const value=await readAccountBody(request,communityPlaylistBytes).catch(()=>null);
  const title=communityText(value?.title,60);
  if(!title || !Array.isArray(value.tracks) || value.tracks.length>communityPlaylistTracks)return communityError('invalid_playlist',400);
  // Один неподходящий трек не должен мешать опубликовать остальные.
  const tracks=value.tracks.map(communityPlaylistEntry).filter(Boolean);
  if(value.tracks.length && !tracks.length)return communityError('invalid_playlist',400);
  const packed=await packText(JSON.stringify(tracks));
  if(packed.byteLength>1900000)return communityError('invalid_playlist',400);
  const saved=await db.prepare('INSERT INTO seele_public_playlists (id,owner,title,terms,tracks,count,updated) '+
    'SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM seele_public_playlists WHERE id=? AND owner=?) OR '+
    '(SELECT count(*) FROM seele_public_playlists WHERE owner=?)<30 '+
    'ON CONFLICT(id) DO UPDATE SET title=excluded.title,terms=excluded.terms,tracks=excluded.tracks,'+
    'count=excluded.count,updated=excluded.updated WHERE seele_public_playlists.owner=excluded.owner RETURNING id,cover_version')
    .bind(id,account.id,title,accountNormalize(title),packed,tracks.length,Date.now(),id,account.id,account.id).first();
  return saved?communityReply({playlist:communityPlaylist({...saved,owner:account.id,title,count:tracks.length},account)}):
    communityError('playlist_quota',409);
}

// Обложка публичного плейлиста: видят все, меняет только автор, убрать может ещё и владелец сайта.
// Гифка бывает до 10 МБ, а в одну ячейку базы столько не помещается, поэтому картинка лежит частями.
const playlistCoverImage=(method,db,row)=>storedCoverImage(method,row.cover_size,part=>
  db.prepare('SELECT image FROM seele_playlist_covers WHERE playlist=? AND version=? AND part=?').bind(row.id,row.cover_version,part).first());
function storedCoverImage(method,size,load) {
  const parts=Math.ceil(size/uploadChunkSize);
  let part=0;
  const read=async()=>{
    const chunk=await load(part);
    return chunk && Uint8Array.from(chunk.image);
  };
  return read().then(first=>{
    if(!first)return communityError('not_found',404);
    const body=method==='HEAD'?null:new ReadableStream({
      async pull(controller) {
        try {
          const bytes=part?await read():first;
          if(!bytes)throw new Error('Missing cover');
          controller.enqueue(bytes);
          if(++part>=parts)controller.close();
        } catch(error) {controller.error(error);}
      }
    });
    // У новой картинки новый адрес, поэтому старую можно держать в памяти телефона и не качать гифку каждый раз.
    return new Response(body,{headers:{...accountHeaders,'Cache-Control':'private, max-age=2592000, immutable',
      'Content-Type':first[0]===71?'image/gif':'image/jpeg','Content-Length':String(size),'Cross-Origin-Resource-Policy':'same-origin'}});
  });
}
function playlistCoverValid(bytes) {
  if(!bytes || bytes.length<6)return false;
  if(/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0,6))))return true;
  return jpegBytes(bytes) && bytes.length<=communityCoverLimit;
}
async function playlistCoverRequest(request,db,account,id) {
  const {method}=request;
  const row=await db.prepare('SELECT id,owner,title,count,cover_version,cover_size FROM seele_public_playlists WHERE id=?').bind(id).first();
  if(!row)return communityError('not_found',404);
  if(readMethods.has(method))return row.cover_version?playlistCoverImage(method,db,row):communityError('not_found',404);
  if(row.owner!==account.id && !(account.admin && method==='DELETE'))return communityError('forbidden',403);
  if(method==='DELETE') {
    await db.batch([
      db.prepare('UPDATE seele_public_playlists SET cover_version=0,cover_size=0 WHERE id=?').bind(id),
      db.prepare('DELETE FROM seele_playlist_covers WHERE playlist=?').bind(id)
    ]);
    return communityReply({playlist:communityPlaylist({...row,cover_version:0},account)});
  }
  if(method!=='PUT')return communityError('method_not_allowed',405);
  const bytes=await uploadBytes(request,playlistCoverLimit,false);
  if(!playlistCoverValid(bytes))return communityError('invalid_cover',400);
  const used=await db.prepare('SELECT coalesce(sum(cover_size),0) AS total,coalesce(sum(CASE WHEN owner=? THEN cover_size END),0) AS own FROM seele_public_playlists WHERE id<>?')
    .bind(account.id,id).first();
  if(used.own+bytes.length>playlistCoverOwnerLimit || used.total+bytes.length>playlistCoverTotalLimit)return communityError('cover_quota',409);
  // Сначала складываем новую картинку рядом со старой и только потом переключаемся на неё.
  const version=Math.max(Date.now(),row.cover_version+1);
  for(let part=0;part*uploadChunkSize<bytes.length;part++)
    await db.prepare('INSERT INTO seele_playlist_covers(playlist,version,part,image) VALUES (?,?,?,?)')
      .bind(id,version,part,bytes.slice(part*uploadChunkSize,(part+1)*uploadChunkSize).buffer).run();
  await db.batch([
    db.prepare('UPDATE seele_public_playlists SET cover_version=?,cover_size=? WHERE id=? AND cover_version<?').bind(version,bytes.length,id,version),
    db.prepare('DELETE FROM seele_playlist_covers WHERE playlist=? AND version<?').bind(id,version)
  ]);
  return communityReply({playlist:communityPlaylist({...row,cover_version:version},account)});
}

// Статистика автора: сколько раз и сколько разных людей слушали его опубликованные треки. Видит только он сам, с Premium.
// Прослушивание — от 40 секунд; один человек за полчаса считается один раз, свои прослушивания не считаются.
const statsDays=30;
async function authorStats(db,account) {
  if(!account.admin && !(await premiumState(db,account.id)).active)return communityError('premium_required',403);
  const daySlots=discoveryDay/creatorPlaySlot, today=Math.floor(Date.now()/discoveryDay), first=today-statsDays+1, since=first*daySlots;
  const plays='FROM seele_uploads u JOIN seele_creator_plays p ON p.track=u.id AND p.author=u.owner WHERE u.owner=? AND u.published=1';
  const [total,recent,days,tracks]=await db.batch([
    db.prepare('SELECT count(*) AS plays,count(DISTINCT p.listener) AS listeners '+plays).bind(account.id),
    db.prepare('SELECT count(*) AS plays,count(DISTINCT p.listener) AS listeners '+plays+' AND p.slot>=?').bind(account.id,since),
    db.prepare('SELECT p.slot/'+daySlots+' AS day,count(*) AS plays '+plays+' AND p.slot>=? GROUP BY day').bind(account.id,since),
    db.prepare('SELECT u.id,u.title,count(p.track) AS plays,count(DISTINCT p.listener) AS listeners,coalesce(sum(p.slot>=?),0) AS recent '+
      'FROM seele_uploads u LEFT JOIN seele_creator_plays p ON p.track=u.id AND p.author=u.owner WHERE u.owner=? AND u.published=1 '+
      'GROUP BY u.id ORDER BY recent DESC,plays DESC,u.created DESC').bind(since,account.id)
  ]);
  const byDay=new Map(days.results.map(row=>[row.day,row.plays]));
  return communityReply({total:total.results[0],recent:recent.results[0],tracks:tracks.results,
    days:Array.from({length:statsDays},(_,index)=>({at:(first+index)*discoveryDay,plays:byDay.get(first+index)||0}))});
}

async function communityApi(request,url,db,account,secret='',ownerId='') {
  const method=request.method,path=url.pathname;
  if(!readMethods.has(method) && request.headers.get('Origin')!==url.origin)return communityError('invalid_origin',403);
  if(path==='/api/community/search' && readMethods.has(method))return communitySearch(db,url.searchParams,account,ownerId);
  if(path==='/api/community/discovery' && readMethods.has(method))return communityDiscovery(db,url.searchParams,account,ownerId);
  if(path==='/api/community/tracks') {
    if(method==='POST')return uploadStart(request,db,account);
    if(readMethods.has(method))return communityReply({tracks:await releasedTracks(db,account.id,account)});
  }
  if(path==='/api/community/stats' && readMethods.has(method))return authorStats(db,account);
  const parts=/^\/api\/community\/(tracks|playlists)\/([^/]+)(?:\/([^/]+))?$/.exec(path);
  if(!parts || !communityId.test(parts[2]))return communityError('not_found',404);
  if(parts[1]==='playlists' && parts[3]==='view' && method==='POST') {
    await db.prepare('INSERT INTO seele_playlist_views (day,playlist,listener) '+
      'SELECT ?,id,? FROM seele_public_playlists WHERE id=? AND owner<>? ON CONFLICT DO NOTHING')
      .bind(Math.floor(Date.now()/discoveryDay),account.id,parts[2],account.id).run();
    return new Response(null,{status:204,headers:accountHeaders});
  }
  return parts[1]==='tracks'?communityUpload(request,db,account,parts[2],parts[3]||'',secret,ownerId):
    parts[3]==='cover'?playlistCoverRequest(request,db,account,parts[2]):
    parts[3]?communityError('not_found',404):communityPlaylistRequest(request,db,account,parts[2],ownerId);
}
