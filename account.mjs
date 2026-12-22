const accountHeaders = {
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff'
};
const replyAccount = (data,status=200) => Response.json(data,{status,headers:accountHeaders});
const accountTrackFields = ['id','title','artist','album','genre','tags','platform','playPlatform','cover','url','video','preview','apple','spotify','soundcloud','type'];
const accountLinks = new Set(['url','preview','apple','spotify','soundcloud','cover']);
const accountNormalize = value => String(value??'').trim().slice(0,220).toLowerCase().normalize('NFKD')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function storedTrackKey(track) {
  if(track.platform==='seele' && /^seele:[a-f0-9-]{36}$/.test(track.id))return track.id;
  const title=accountNormalize(track.title);
  return title ? title+'|'+accountNormalize(track.artist) : track.id || '';
}
function storedTrack(value) {
  if (!value || typeof value.id!=='string' || typeof value.title!=='string' || !value.id.trim() || !value.title.trim()) return null;
  const result={};
  for (const key of accountTrackFields) {
    const raw=value[key];
    if(typeof raw!=='string')continue;
    if(!accountLinks.has(key)) result[key]=raw.slice(0,1100);
    else if(key==='cover' && /^\.\/assets\/cover-[0-4]\.jpg$/.test(raw))result[key]=raw;
    else if(key==='cover' && value.platform==='seele' && /^\/api\/community\/tracks\/[a-f0-9-]{36}\/cover\?v=\d+$/.test(raw))result[key]=raw;
    else if(key==='url' && value.platform==='seele' && /^\/tracks\/[a-f0-9-]{36}$/.test(raw))result[key]=raw;
    else if(raw.length<=1400) {
      try { const url=new URL(raw); if(url.protocol==='https:' && !url.username && !url.password)result[key]=url.href; } catch {}
    }
  }
  if(Number.isFinite(value.duration) && value.duration>=0)result.duration=Math.min(18000,value.duration);
  if(Number.isFinite(value.bpm) && value.bpm>=40 && value.bpm<=260)result.bpm=value.bpm;
  return result;
}
async function readAccountBody(request,max=650000) {
  if(Number(request.headers.get('Content-Length')||0)>max || !request.body)throw new Error('Invalid body');
  const reader=request.body.getReader();
  const decoder=new TextDecoder();
  let bytes=0,text='';
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>max){await reader.cancel();throw new Error('Payload too large');}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } finally {reader.releaseLock();}
}
function accountUpdates(body) {
  if (!body || typeof body!=='object') return null;
  const seed=Array.isArray(body.seed)?body.seed:[];
  const changes=Array.isArray(body.changes)?body.changes:[];
  const order=Array.isArray(body.order)?[...new Set(body.order.filter(key=>typeof key==='string' && key && key.length<=1100))]:[];
  if(seed.length>60 || changes.length>60)return null;
  const additions=seed.map(raw=>{
    const track=storedTrack(raw);
    return track ? {key:storedTrackKey(track),track} : null;
  });
  const operations=changes.map(raw=>{
    if(!raw || !/^[a-zA-Z0-9-]{16,80}$/.test(raw.id||''))return null;
    if(raw.track===null && typeof raw.key==='string' && raw.key.length>0 && raw.key.length<=1100)return {id:raw.id,key:raw.key,track:null};
    const track=storedTrack(raw.track);
    return track ? {id:raw.id,key:storedTrackKey(track),track} : null;
  });
  if(additions.some(item=>!item) || operations.some(item=>!item))return null;
  const offset=Number.isSafeInteger(body.offset) && body.offset>=0 ? Math.min(body.offset,200000):0;
  return {additions,operations,offset,order};
}
// Новый порядок лайков. Времена лайков остаются те же, меняется только, какому треку какое досталось,
// поэтому следующий лайк, как и раньше, встанет сверху. Треки, которых нет в order, остаются на своих местах.
async function orderAccountLikes(db,id,order) {
  const {results:rows=[]}=await db.prepare(
    'SELECT track_key,liked_at FROM volna_account_likes WHERE account_id=? AND track_json IS NOT NULL ORDER BY liked_at DESC, track_key'
  ).bind(id).all();
  const before=new Map(rows.map(row=>[row.track_key,row.liked_at]));
  const wanted=order.filter(key=>before.has(key)), known=new Set(wanted);
  let next=0;
  const keys=rows.map(row=>known.has(row.track_key)?wanted[next++]:row.track_key);
  const changed=[];
  let time=-Infinity;
  for(let i=keys.length-1;i>=0;i--) {
    time=Math.max(rows[i].liked_at,time+1);
    if(before.get(keys[i])!==time)changed.push({key:keys[i],time});
  }
  const statements=[];
  for(let i=0;i<changed.length;i+=2000)statements.push(db.prepare(
    // MATERIALIZED: иначе база для каждого лайка заново перебирает весь список, и на тысячах лайков это секунды.
    "WITH input AS MATERIALIZED (SELECT json_extract(value,'$.key') AS track_key,json_extract(value,'$.time') AS liked_at FROM json_each(?)) "+
    "UPDATE volna_account_likes SET liked_at=input.liked_at FROM input WHERE account_id=? AND volna_account_likes.track_key=input.track_key"
  ).bind(JSON.stringify(changed.slice(i,i+2000)),id));
  if(statements.length)await db.batch(statements);
}

async function accountLikes(request,url,db,account) {
  if(!account)return replyAccount({error:'sign_in_required'},401);
  const {id}=account;
  if(!db)return replyAccount({error:'storage_unavailable'},503);
  try {
    if(request.method==='GET') {
      const view=db.withSession ? db.withSession('first-primary') : db;
      const rows=await view.prepare(
        'SELECT track_key,track_json FROM volna_account_likes WHERE account_id=? ORDER BY liked_at DESC, track_key'
      ).bind(id).all();
      const likes=[], removed=[];
      for(const row of rows.results||[]) {
        if(row.track_json===null)removed.push(row.track_key);
        else likes.push(JSON.parse(row.track_json));
      }
      return replyAccount({account,likes,removed});
    }
    if(request.method!=='POST')return replyAccount({error:'method_not_allowed'},405);
    if(request.headers.get('Origin')!==url.origin || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) {
      return replyAccount({error:'invalid_origin'},403);
    }
    const body=await readAccountBody(request,1500000).catch(()=>null);
    const changes=accountUpdates(body);
    if(!changes)return replyAccount({error:'invalid_likes'},400);
    if(body.accountId!==id)return replyAccount({error:'account_changed'},409);
    const now=Date.now();
    const statements=[db.prepare('INSERT OR IGNORE INTO volna_profiles (account_id,created_at) VALUES (?,?)').bind(id,now)];
    if(changes.additions.length) statements.push(db.prepare(
      "INSERT OR IGNORE INTO volna_account_likes (account_id,track_key,track_json,liked_at) "+
      "SELECT ?,json_extract(value,'$.key'),json_extract(value,'$.track'),? - CAST(key AS INTEGER) FROM json_each(?)"
    ).bind(id,-changes.offset,JSON.stringify(changes.additions)));
    if(changes.operations.length) {
      const input=JSON.stringify(changes.operations);
      // The latest new operation for each track wins. Already acknowledged operations are harmless on retry.
      statements.push(db.prepare(
        "WITH incoming AS (SELECT CAST(input.key AS INTEGER) AS ordinal, json_extract(input.value,'$.key') AS track_key, "+
        "json_extract(input.value,'$.track') AS track_json FROM json_each(?) input "+
        "WHERE NOT EXISTS (SELECT 1 FROM volna_like_operations WHERE account_id=? AND operation_id=json_extract(input.value,'$.id'))), "+
        "latest AS (SELECT *,row_number() OVER(PARTITION BY track_key ORDER BY ordinal DESC) AS sequence FROM incoming) "+
        "INSERT INTO volna_account_likes (account_id,track_key,track_json,liked_at) "+
        "SELECT ?,track_key,track_json,?+ordinal FROM latest WHERE sequence=1 "+
        "ON CONFLICT(account_id,track_key) DO UPDATE SET track_json=excluded.track_json,liked_at=excluded.liked_at"
      ).bind(input,id,id,now));
      statements.push(db.prepare(
        "INSERT OR IGNORE INTO volna_like_operations (account_id,operation_id) SELECT ?, json_extract(value,'$.id') FROM json_each(?)"
      ).bind(id,input));
    }
    await db.batch(statements);
    if(changes.order.length)await orderAccountLikes(db,id,changes.order);
    return replyAccount({ok:true});
  } catch {
    return replyAccount({error:'storage_unavailable'},503);
  }
}

