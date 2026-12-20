const sessionCookie='__Host-volna_session';
const minute=60*1000;
const siteRateWindow=20*minute;
const sessionLifetime=180*24*60*minute;
const accessEncoder=new TextEncoder();
const hexAccess=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const randomSession=()=>hexAccess(crypto.getRandomValues(new Uint8Array(32)));
const accessReply=(data,status=200,extra={})=>Response.json(data,{status,headers:{...accountHeaders,...extra}});
const accessRedirect=path=>new Response(null,{status:303,headers:{...accountHeaders,Location:path}});

async function accessDigest(value) {
  return hexAccess(await crypto.subtle.digest('SHA-256',accessEncoder.encode(value)));
}
async function inviteDigest(secret,code) {
  const key=await crypto.subtle.importKey('raw',accessEncoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hexAccess(await crypto.subtle.sign('HMAC',key,accessEncoder.encode('invite:'+code)));
}
async function memberCodeKey(secret) {
  const bytes=await crypto.subtle.digest('SHA-256',accessEncoder.encode('volna-member-code-v1:'+secret));
  return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
}
async function encryptMemberCode(key,id,code) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:accessEncoder.encode(id)},key,accessEncoder.encode(code));
  return hexAccess(iv)+hexAccess(encrypted);
}
async function revealMemberCode(db,secret,id) {
  const view=db.withSession?db.withSession('first-primary'):db;
  const row=await view.prepare(
    'SELECT encrypted_code AS encryptedCode FROM volna_members WHERE id=? AND disabled_at IS NULL AND invite_digest IS NOT NULL AND invite_expires_at IS NULL'
  ).bind(id).first();
  const stored=row?.encryptedCode;
  if(!stored)return accessReply({error:'code_not_visible'},404);
  const bytes=Uint8Array.from(stored.match(/../g),byte=>parseInt(byte,16));
  const decoded=await crypto.subtle.decrypt(
    {name:'AES-GCM',iv:bytes.slice(0,12),additionalData:accessEncoder.encode(id)},await memberCodeKey(secret),bytes.slice(12)
  );
  return accessReply({id,code:new TextDecoder().decode(decoded)});
}
function randomCode() {
  const sample=new Uint16Array(1);
  do {crypto.getRandomValues(sample);} while(sample[0]>=60000);
  return String(sample[0]%10000).padStart(4,'0');
}
function sessionToken(request) {
  const cookie=request.headers.get('Cookie')||'';
  const prefix=sessionCookie+'=';
  const token=cookie.split(';').map(value=>value.trim()).find(value=>value.startsWith(prefix))?.slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(token||'')?token:null;
}
function rememberSession(token,maxAge) {
  return sessionCookie+'='+token+'; Path=/; Max-Age='+maxAge+'; Secure; HttpOnly; SameSite=Lax';
}
function ownerAccount(request,env) {
  // These headers are only trustworthy behind ChatGPT hosting; anywhere else anyone could forge them.
  if(env?.VOLNA_TRUST_OAI_HEADERS!=='1')return null;
  const id=request.headers.get('oai-authenticated-user-id');
  if(!env?.VOLNA_OWNER_ID || id!==env.VOLNA_OWNER_ID)return null;
  return {id,email:request.headers.get('oai-authenticated-user-email')||'',admin:true};
}
async function accessAccount(request,env) {
  const owner=ownerAccount(request,env);
  if(owner)return owner;
  const token=sessionToken(request);
  if(!token||!env?.DB)return null;
  const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
  const row=await db.prepare(
    'SELECT m.id,m.name,m.last_seen_at AS seen FROM volna_sessions s JOIN volna_members m ON m.id=s.account_id '+
    "WHERE s.token_digest=? AND s.expires_at>? AND m.disabled_at IS NULL AND (m.id=? OR m.id GLOB 'member:*')"
  ).bind(await accessDigest(token),Date.now(),env.VOLNA_OWNER_ID||'').first();
  if(!row)return null;
  // «Был в сети»: обновляем не чаще раза в 2 минуты, чтобы не тратить записи в базу на каждый запрос.
  const now=Date.now();
  if(!row.seen || row.seen<now-120000) {
    try {await env.DB.prepare('UPDATE volna_members SET last_seen_at=? WHERE id=?').bind(now,row.id).run();} catch {}
  }
  if(row.id===env.VOLNA_OWNER_ID)return {id:row.id,admin:true};
  return {id:row.id,name:row.name,admin:false};
}

// Владелец: сколько людей зарегистрировано и сколько сейчас пользуются Seele (сам владелец не считается).
async function memberStats(request,env,account) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const now=Date.now(), day=86400000, online=now-5*60000;
  const row=await env.DB.prepare(
    'SELECT count(*) AS total,'+
    'sum(created_at>?) AS newDay,sum(created_at>?) AS newWeek,'+
    'sum(coalesce(last_seen_at,0)>?) AS online,sum(coalesce(last_seen_at,0)>?) AS activeDay,sum(coalesce(last_seen_at,0)>?) AS activeWeek,'+
    '(SELECT count(*) FROM volna_listener_profiles p JOIN volna_members x ON x.id=p.account_id '+
    'WHERE p.last_listened_at>? AND x.disabled_at IS NULL AND x.id<>?) AS listening '+
    'FROM volna_members WHERE disabled_at IS NULL AND id<>?'
  ).bind(now-day,now-7*day,online,now-day,now-7*day,online,env.VOLNA_OWNER_ID||'',env.VOLNA_OWNER_ID||'').first();
  const stats=Object.fromEntries(Object.entries(row||{}).map(([key,value])=>[key,Number(value)||0]));
  return accessReply({...stats,at:now});
}

async function accessInput(request,url,max=2048) {
  if(request.headers.get('Origin')!==url.origin ||
    !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return null;
  const body=await readAccountBody(request,max).catch(()=>null);
  return body && typeof body==='object' && !Array.isArray(body)?body:null;
}
async function loginAllowed(db,request,now) {
  const network=request.headers.get('CF-Connecting-IP')||'unknown';
  const client=await accessDigest(network.slice(0,100));
  const globalEnd=(Math.floor(now/siteRateWindow)+1)*siteRateWindow;
  const clientEnd=(Math.floor(now/(10*minute))+1)*10*minute;
  const clientBucket=client+':'+clientEnd;
  const [, ,global]=await db.batch([
    db.prepare('DELETE FROM volna_login_limits WHERE expires_at<=?').bind(now),
    db.prepare(
      'INSERT INTO volna_login_limits (bucket,expires_at,attempts) VALUES (?,?,1) '+
      'ON CONFLICT(bucket) DO UPDATE SET attempts=min(attempts+1,31)'
    ).bind(clientBucket,clientEnd),
    // Лимиты подняты: раньше на ВЕСЬ сайт было 14 попыток входа/регистрации за 20 минут, а с одного IP — 6 за 10 минут.
    // Когда людей стало больше, остальным приходил отказ, хотя почта и пароль верные; в России у мобильных
    // операторов один IP на множество абонентов. Теперь: 30 попыток с одного IP за 10 минут и 3000 на весь сайт за 20 минут.
    db.prepare(
      'INSERT INTO volna_login_limits (bucket,expires_at,attempts) '+
      'SELECT ?,?,1 FROM volna_login_limits WHERE bucket=? AND attempts<=30 '+
      'ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<3000 RETURNING attempts'
    ).bind('site:'+globalEnd,globalEnd,clientBucket)
  ]);
  return global.results.length>0;
}

async function redeemInvite(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  if(typeof body.code!=='string' || !/^(?:\d{4}|\d{8}|\d{12})$/.test(body.code))return accessReply({error:'invalid_code'},400);
  const db=env?.DB, secret=env?.VOLNA_INVITE_SECRET;
  if(!db||!secret)return accessReply({error:'storage_unavailable'},503);
  const now=Date.now();
  if(!await loginAllowed(db,request,now))return accessReply({error:'try_later'},429);
  const token=randomSession();
  const [digest,code]=await Promise.all([accessDigest(token),inviteDigest(secret,body.code)]);
  // Self-hosted (Cloudflare): the owner signs in with the 12-digit VOLNA_OWNER_CODE secret.
  if(body.code.length===12 && /^\d{12}$/.test(env.VOLNA_OWNER_CODE||'') && env.VOLNA_OWNER_ID &&
    code===await inviteDigest(secret,env.VOLNA_OWNER_CODE)) {
    await db.prepare(
      'INSERT INTO volna_members (id,name,created_at,invite_digest) VALUES (?,?,?,?) '+
      'ON CONFLICT(id) DO UPDATE SET invite_digest=excluded.invite_digest,invite_expires_at=NULL,disabled_at=NULL'
    ).bind(env.VOLNA_OWNER_ID,'Владелец',now,code).run();
  }
  // A NULL expiry denotes a reusable code. Existing timed invitations remain one-use.
  const [session]=await db.batch([
    db.prepare(
      'INSERT INTO volna_sessions (token_digest,account_id,expires_at) '+
      'SELECT ?,id,? FROM volna_members WHERE invite_digest=? AND (invite_expires_at IS NULL OR invite_expires_at>?) '+
      "AND disabled_at IS NULL AND CASE WHEN ? THEN id=? ELSE id GLOB 'member:*' END RETURNING account_id"
    ).bind(digest,now+sessionLifetime,code,now,Number(body.code.length===12),env.VOLNA_OWNER_ID||''),
    db.prepare(
      'UPDATE volna_members SET invite_digest=CASE WHEN invite_expires_at IS NULL THEN invite_digest END,'+
      'invite_expires_at=NULL,last_login_at=? '+
      'WHERE id=(SELECT account_id FROM volna_sessions WHERE token_digest=?)'
    ).bind(now,digest)
  ]);
  if(!session.results.length)return accessReply({error:'invalid_code'},400);
  return accessReply({ok:true},200,{'Set-Cookie':rememberSession(token,sessionLifetime/1000)});
}
async function endSession(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  if(!await accessInput(request,url))return accessReply({error:'invalid_request'},403);
  const token=sessionToken(request);
  if(token) {
    if(!env?.DB)return accessReply({error:'storage_unavailable'},503);
    await env.DB.prepare('DELETE FROM volna_sessions WHERE token_digest=?').bind(await accessDigest(token)).run();
  }
  // Если на этом устройстве запомнены другие аккаунты, после выхода переходим в следующий из них.
  const saved=env?.DB?await savedSessions(env,savedTokens(request).filter(value=>value!==token)):[];
  const next=saved[0];
  if(next)return cookieReply({ok:true,switched:true},[rememberSession(next.token,sessionLifetime/1000),rememberAccounts(saved.slice(1).map(entry=>entry.token))]);
  return cookieReply({ok:true,chatgpt:Boolean(ownerAccount(request,env))},[rememberSession('',0),rememberAccounts([])]);
}

// Несколько аккаунтов на одном устройстве. Входы в другие аккаунты лежат в отдельной куке:
// HttpOnly (код страницы её не видит), Secure, только для этого сайта. Сами входы хранятся в базе как обычные сессии.
const accountsCookie='__Host-volna_accounts';
const accountsLimit=5;
function savedTokens(request) {
  const cookie=request.headers.get('Cookie')||'';
  const prefix=accountsCookie+'=';
  const value=cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith(prefix))?.slice(prefix.length)||'';
  return [...new Set(value.split('.').filter(token=>/^[a-f0-9]{64}$/.test(token)))].slice(0,accountsLimit);
}
function rememberAccounts(tokens) {
  return accountsCookie+'='+tokens.join('.')+'; Path=/; Max-Age='+(tokens.length?sessionLifetime/1000:0)+'; Secure; HttpOnly; SameSite=Lax';
}
function cookieReply(data,cookies,status=200) {
  const headers=new Headers(accountHeaders);
  headers.set('Content-Type','application/json');
  for(const cookie of cookies)headers.append('Set-Cookie',cookie);
  return new Response(JSON.stringify(data),{status,headers});
}
const hiddenEmail=email=>{
  const [name,domain]=String(email||'').split('@');
  return name&&domain?name.slice(0,2)+'•••@'+domain:'';
};
// Проверяет сохранённые входы: возвращает только живые, в том же порядке, по одному на аккаунт.
async function savedSessions(env,tokens) {
  if(!tokens.length)return [];
  const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
  const now=Date.now(), seen=new Set(), list=[];
  for(const token of tokens) {
    let row=null;
    try {
      row=await db.prepare(
        'SELECT m.id,coalesce(p.nickname,m.name) AS name,p.handle,p.avatar_key AS avatarKey,m.email FROM volna_sessions s '+
        'JOIN volna_members m ON m.id=s.account_id LEFT JOIN volna_listener_profiles p ON p.account_id=m.id '+
        "WHERE s.token_digest=? AND s.expires_at>? AND m.disabled_at IS NULL AND (m.id=? OR m.id GLOB 'member:*')"
      ).bind(await accessDigest(token),now,env.VOLNA_OWNER_ID||'').first();
    } catch {}
    if(!row || seen.has(row.id))continue;
    seen.add(row.id);
    list.push({token,id:row.id,name:row.name||'Слушатель',handle:row.handle||'',email:hiddenEmail(row.email),
      avatar:row.avatarKey?'/api/profile/avatar/'+row.avatarKey:null});
  }
  return list;
}
const publicAccount=(entry,extra={})=>({name:entry.name,handle:entry.handle,email:entry.email,avatar:entry.avatar,...extra});
async function switchAccounts(request,url,env) {
  if(!env?.DB)return accessReply({error:'storage_unavailable'},503);
  const path=url.pathname, current=sessionToken(request);
  const active=current?(await savedSessions(env,[current]))[0]:null;
  const others=async()=>(await savedSessions(env,savedTokens(request).filter(token=>token!==current))).filter(entry=>entry.id!==active?.id);
  if(path==='/api/accounts') {
    if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
    const list=await others();
    return accessReply({current:active?publicAccount(active):null,
      accounts:list.map((entry,slot)=>publicAccount(entry,{slot})),limit:accountsLimit});
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const list=await others();
  if(path==='/api/accounts/switch') {
    const target=list[body.slot];
    if(!Number.isInteger(body.slot) || !target)return accessReply({error:'account_missing'},404);
    const rest=list.filter(entry=>entry!==target).map(entry=>entry.token);
    const stash=(active?[current,...rest]:rest).slice(0,accountsLimit);
    return cookieReply({ok:true},[rememberSession(target.token,sessionLifetime/1000),rememberAccounts(stash)]);
  }
  if(path==='/api/accounts/add') {
    // Текущий вход откладываем в список, а сам выходим — дальше человек входит во второй аккаунт на странице входа.
    if(!active)return accessReply({error:'sign_in_required'},401);
    if(list.length>=accountsLimit-1)return accessReply({error:'too_many_accounts'},409);
    return cookieReply({ok:true},[rememberSession('',0),rememberAccounts([current,...list.map(entry=>entry.token)])]);
  }
  if(path==='/api/accounts/restore') {
    // «Отмена» на странице входа: возвращаемся в последний отложенный аккаунт.
    if(active)return accessReply({ok:true});
    const target=list[0];
    if(!target)return cookieReply({error:'account_missing'},[rememberAccounts([])],404);
    return cookieReply({ok:true},[rememberSession(target.token,sessionLifetime/1000),rememberAccounts(list.slice(1).map(entry=>entry.token))]);
  }
  if(path==='/api/accounts/forget') {
    // Убрать аккаунт из списка на этом устройстве: его вход удаляется из базы.
    const target=list[body.slot];
    if(!Number.isInteger(body.slot) || !target)return accessReply({error:'account_missing'},404);
    await env.DB.prepare('DELETE FROM volna_sessions WHERE token_digest=?').bind(await accessDigest(target.token)).run();
    return cookieReply({ok:true},[rememberAccounts(list.filter(entry=>entry!==target).map(entry=>entry.token))]);
  }
  return accessReply({error:'not_found'},404);
}

async function manageOwnerCode(request,url,env) {
  const owner=ownerAccount(request,env);
  if(!owner)return accessReply({error:'forbidden'},403);
  const db=env.DB, secret=env.VOLNA_INVITE_SECRET;
  if(!db||!secret)return accessReply({error:'storage_unavailable'},503);
  if(request.method==='GET') {
    const view=db.withSession?db.withSession('first-primary'):db;
    const row=await view.prepare(
      'SELECT invite_digest IS NOT NULL AS active FROM volna_members WHERE id=?'
    ).bind(owner.id).first();
    return accessReply({active:Boolean(row?.active)});
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const sessions=db.prepare('DELETE FROM volna_sessions WHERE account_id=?').bind(owner.id);
  if(body.action==='revoke') {
    await db.batch([
      db.prepare('UPDATE volna_members SET invite_digest=NULL WHERE id=?').bind(owner.id),
      sessions
    ]);
    return accessReply({active:false});
  }
  if(body.action!=='issue')return accessReply({error:'invalid_action'},400);
  const code=randomCode()+randomCode()+randomCode();
  const digest=await inviteDigest(secret,code);
  await db.batch([
    db.prepare(
      'INSERT INTO volna_members (id,name,created_at,invite_digest) VALUES (?,?,?,?) '+
      'ON CONFLICT(id) DO UPDATE SET invite_digest=excluded.invite_digest'
    ).bind(owner.id,'Владелец',Date.now(),digest),
    sessions
  ]);
  return accessReply({active:true,code});
}

async function issueInvite(db,secret,id,name) {
  const now=Date.now();
  const [,,existing]=await db.batch([
    db.prepare('UPDATE volna_members SET invite_digest=NULL,invite_expires_at=NULL WHERE invite_expires_at<=?').bind(now),
    db.prepare('DELETE FROM volna_sessions WHERE expires_at<=?').bind(now),
    db.prepare('SELECT disabled_at FROM volna_members WHERE id=?').bind(id)
  ]);
  if(!name && !existing.results.length)return accessReply({error:'member_not_found'},404);
  if(!name && existing.results[0].disabled_at!==null)return accessReply({error:'member_disabled'},409);
  const key=await memberCodeKey(secret);
  for(let attempt=0;attempt<8;attempt++) {
    const code=randomCode();
    const [hash,encrypted]=await Promise.all([inviteDigest(secret,code),encryptMemberCode(key,id,code)]);
    const statement=name
      ? db.prepare(
        'INSERT INTO volna_members (id,name,created_at,invite_digest,encrypted_code) VALUES (?,?,?,?,?) '+
        'ON CONFLICT(invite_digest) DO NOTHING RETURNING id'
      ).bind(id,name,now,hash,encrypted)
      : db.prepare(
        'UPDATE OR IGNORE volna_members SET invite_digest=?,invite_expires_at=NULL,encrypted_code=? '+
        'WHERE id=? AND disabled_at IS NULL AND (invite_digest IS NULL OR invite_digest<>?) RETURNING id'
      ).bind(hash,encrypted,id,hash);
    const result=await statement.all();
    if(result.results.length)return accessReply({id,code},name?201:200);
  }
  return accessReply({error:'invite_unavailable'},409);
}
async function manageMembers(request,url,env) {
  if(!(await accessAccount(request,env))?.admin)return accessReply({error:'forbidden'},403);
  const db=env?.DB, secret=env?.VOLNA_INVITE_SECRET;
  if(!db||!secret)return accessReply({error:'storage_unavailable'},503);
  if(request.method==='GET') {
    const view=db.withSession?db.withSession('first-primary'):db;
    const rows=await view.prepare(
      'SELECT m.id,m.name,m.email,m.created_at AS createdAt,m.disabled_at AS disabledAt,m.last_login_at AS lastLoginAt,'+
      '(m.invite_digest IS NOT NULL AND m.invite_expires_at IS NULL) AS permanentCode,'+
      '(m.encrypted_code IS NOT NULL AND m.invite_digest IS NOT NULL AND m.invite_expires_at IS NULL AND m.disabled_at IS NULL) AS canRevealCode,'+
      'CASE WHEN m.invite_expires_at>? THEN m.invite_expires_at END AS inviteExpiresAt,'+
      '(SELECT count(*) FROM volna_sessions s WHERE s.account_id=m.id AND s.expires_at>?) AS sessions '+
      "FROM volna_members m WHERE m.id GLOB 'member:*' ORDER BY m.created_at DESC,m.id"
    ).bind(Date.now(),Date.now()).all();
    return accessReply({members:rows.results});
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const name=typeof body.name==='string'?body.name.trim():'';
  if(['create','rename'].includes(body.action)&&(!name||name.length>80))return accessReply({error:'invalid_name'},400);
  if(body.action==='create')return issueInvite(db,secret,'member:'+crypto.randomUUID(),name);
  const {id}=body;
  if(typeof id!=='string'||!/^member:[0-9a-f-]{36}$/.test(id))return accessReply({error:'member_not_found'},404);
  if(body.action==='issue')return issueInvite(db,secret,id);
  if(body.action==='reveal')return revealMemberCode(db,secret,id);
  let result;
  switch(body.action) {
    case 'rename':
      result=await db.prepare('UPDATE volna_members SET name=? WHERE id=? RETURNING id').bind(name,id).all();
      break;
    case 'enable':
      result=await db.prepare('UPDATE volna_members SET disabled_at=NULL WHERE id=? RETURNING id').bind(id).all();
      break;
    case 'disable':
    case 'revoke':
      [result]=await db.batch([
        db.prepare(
          'UPDATE volna_members SET disabled_at=coalesce(?,disabled_at),invite_digest=NULL,invite_expires_at=NULL,encrypted_code=NULL WHERE id=? RETURNING id'
        ).bind(body.action==='disable'?Date.now():null,id),
        db.prepare('DELETE FROM volna_sessions WHERE account_id=?').bind(id)
      ]);
      break;
    default:
      return accessReply({error:'invalid_action'},400);
  }
  return result.results.length?accessReply({ok:true}):accessReply({error:'member_not_found'},404);
}
