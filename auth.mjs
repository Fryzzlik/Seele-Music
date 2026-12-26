// Seele accounts: Google sign-in and email + password. Open registration; the admin is the Google account
// whose verified e-mail equals VOLNA_ADMIN_EMAIL (mapped onto the existing VOLNA_OWNER_ID profile).
// Число проходов PBKDF2. На тарифе Workers Paid процессорного времени хватает на 100 000;
// старые хеши (20 000) пересчитываются при следующем удачном входе.
const passwordIterations=100000;
const authEncoder=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const fromB64url=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(text.length/4)*4,'=')),c=>c.charCodeAt(0));

async function passwordHash(password,salt,iterations=passwordIterations) {
  const key=await crypto.subtle.importKey('raw',authEncoder.encode(password),'PBKDF2',false,['deriveBits']);
  return b64url(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:fromB64url(salt),iterations},key,256));
}
function sameText(a,b) {
  if(typeof a!=='string' || typeof b!=='string' || a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
const cleanEmail=value=>typeof value==='string'?value.trim().toLowerCase().slice(0,254):'';
const validEmail=value=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

let googleKeys={keys:[],until:0};
async function googleKey(kid) {
  if(Date.now()>googleKeys.until || !googleKeys.keys.some(key=>key.kid===kid)) {
    const response=await fetch('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw new Error('google_keys');
    googleKeys={keys:(await response.json()).keys||[],until:Date.now()+3600000};
  }
  return googleKeys.keys.find(key=>key.kid===kid);
}
async function verifyGoogleToken(token,clientId) {
  const parts=typeof token==='string'?token.split('.'):[];
  if(parts.length!==3 || !clientId)return null;
  const header=JSON.parse(new TextDecoder().decode(fromB64url(parts[0])));
  const claims=JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  if(header.alg!=='RS256')return null;
  const jwk=await googleKey(header.kid);
  if(!jwk)return null;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,fromB64url(parts[2]),authEncoder.encode(parts[0]+'.'+parts[1]));
  if(!valid)return null;
  const now=Date.now()/1000;
  if(!['accounts.google.com','https://accounts.google.com'].includes(claims.iss) || claims.aud!==clientId ||
    !(claims.exp>now) || !claims.sub)return null;
  return claims;
}

async function openSession(db,accountId,revision) {
  const token=randomSession(), now=Date.now();
  const [created]=await db.batch([
    db.prepare('INSERT INTO volna_sessions (token_digest,account_id,expires_at) '+
      'SELECT ?,id,? FROM volna_members WHERE id=? AND disabled_at IS NULL AND credential_revision=? RETURNING account_id')
      .bind(await accessDigest(token),now+sessionLifetime,accountId,revision),
    db.prepare('UPDATE volna_members SET last_login_at=? WHERE id=? AND disabled_at IS NULL AND credential_revision=?').bind(now,accountId,revision)
  ]);
  return created.results.length?{'Set-Cookie':rememberSession(token,sessionLifetime/1000)}:null;
}
async function memberState(db,id) {
  return db.prepare('SELECT id,email,disabled_at AS disabledAt,email_two_step AS emailTwoStep,credential_revision AS revision FROM volna_members WHERE id=?').bind(id).first();
}
async function createMember(db,{name,email}) {
  const id='member:'+crypto.randomUUID();
  await db.prepare('INSERT INTO volna_members (id,name,created_at,email) VALUES (?,?,?,?)')
    .bind(id,(name||email.split('@')[0]||'Слушатель').slice(0,80),Date.now(),email||null).run();
  return id;
}
async function signedIn(db,accountId,member=null) {
  member??=await memberState(db,accountId);
  if(!member)return accessReply({error:'account_missing'},404);
  if(member.disabledAt!==null)return accessReply({error:'member_disabled'},403);
  const headers=await openSession(db,accountId,member.revision);
  return headers?accessReply({ok:true,next:'/'},200,headers):accessReply({error:'credentials_changed'},409);
}

const registrationCodeLifetime=10*60000;
const registrationResendDelay=60000;
const registrationMaxAttempts=5;
const registrationMail={
  ru:['Код подтверждения Seele','Код для регистрации в Seele: ','Код действует 10 минут. Если ты не регистрировался, просто проигнорируй письмо.'],
  en:['Seele verification code','Your Seele registration code: ','The code expires in 10 minutes. If you did not sign up, ignore this email.'],
  de:['Seele-Bestätigungscode','Dein Registrierungscode für Seele: ','Der Code ist 10 Minuten gültig. Wenn du dich nicht registriert hast, ignoriere diese E-Mail.']
};
const twoStepMail={
  ru:['Код безопасности Seele','Код безопасности: ','Код действует 10 минут. Если ты не запрашивал код, проигнорируй письмо.'],
  en:['Seele security code','Your security code: ','The code expires in 10 minutes. If you did not request it, ignore this email.'],
  de:['Seele-Sicherheitscode','Dein Sicherheitscode: ','Der Code ist 10 Minuten gültig. Wenn du ihn nicht angefordert hast, ignoriere diese E-Mail.']
};
const mailReady=env=>Boolean(env.RESEND_API_KEY && env.SEELE_VERIFICATION_FROM && env.SEELE_REGISTRATION_CODE_KEY);
const emailCodeKey=env=>crypto.subtle.importKey('raw',authEncoder.encode(env.SEELE_REGISTRATION_CODE_KEY),
  {name:'HMAC',hash:'SHA-256'},false,['sign']);
const validEmailChallenge=({challenge,code})=>typeof challenge==='string' && /^[a-f0-9-]{36}$/.test(challenge) &&
  typeof code==='string' && /^\d{6}$/.test(code);
async function registrationDigest(key,value) {
  return b64url(await crypto.subtle.sign('HMAC',key,authEncoder.encode(value)));
}
async function sendEmailCode(env,request,email,code,challenge,mail=registrationMail) {
  const [subject,intro,note]=mail[selectedLanguage(request)]||mail.ru;
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'seele-code-'+challenge},
    body:JSON.stringify({from:env.SEELE_VERIFICATION_FROM,to:[email],subject,text:intro+code+'\n\n'+note})
  });
  return response.ok;
}
function newEmailCode() {
  const number=new Uint32Array(1);
  do {crypto.getRandomValues(number);} while(number[0]>=4294000000);
  return String(number[0]%1000000).padStart(6,'0');
}
async function startRegistrationCode(db,env,request,key,email,emailKey,now) {
  const challenge=crypto.randomUUID(),code=newEmailCode();
  const digest=await registrationDigest(key,challenge+':'+code);
  const [,saved]=await db.batch([
    db.prepare('DELETE FROM volna_registration_codes WHERE expires_at<=?').bind(now),
    db.prepare('INSERT INTO volna_registration_codes (email_key,challenge,digest,expires_at,resend_at) VALUES (?,?,?,?,?) '+
      'ON CONFLICT(email_key) DO UPDATE SET challenge=excluded.challenge,digest=excluded.digest,'+
      'expires_at=excluded.expires_at,resend_at=excluded.resend_at,attempts=0 '+
      'WHERE volna_registration_codes.resend_at<=? RETURNING challenge')
      .bind(emailKey,challenge,digest,now+registrationCodeLifetime,now+registrationResendDelay,now)
  ]);
  if(!saved.results.length)return accessReply({error:'code_send_wait'},429);
  if(!await sendEmailCode(env,request,email,code,challenge).catch(()=>false)) {
    await db.prepare('UPDATE volna_registration_codes SET attempts=? WHERE email_key=? AND challenge=?')
      .bind(registrationMaxAttempts,emailKey,challenge).run();
    return accessReply({error:'mail_unavailable'},503);
  }
  return accessReply({challenge,resendAfter:registrationResendDelay/1000},202);
}
async function registerWithPassword(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const email=cleanEmail(body.email), password=typeof body.password==='string'?body.password:'';
  // Новая форма присылает никнейм (@handle); старые закэшированные версии — только имя.
  const handle=typeof body.handle==='string'?body.handle.trim().toLowerCase().replace(/^@/,''):null;
  const name=handle||(typeof body.name==='string'?body.name.trim().slice(0,80):'');
  if(!validEmail(email))return accessReply({error:'invalid_email'},400);
  if(handle!==null) {
    if(!handle)return accessReply({error:'handle_required'},400);
    if(!handlePattern.test(handle) || reservedHandles.has(handle) || handle.endsWith('.'))return accessReply({error:'invalid_handle'},400);
  }
  if(password.length<8 || password.length>200)return accessReply({error:'weak_password'},400);
  const db=env.DB, now=Date.now();
  if(!await loginAllowed(db,request,now))return accessReply({error:'try_later'},429);
  const taken=await db.prepare("SELECT 1 FROM volna_identities WHERE provider='password' AND subject=?").bind(email).first();
  if(taken)return accessReply({error:'email_taken'},409);
  if(handle && await db.prepare('SELECT 1 FROM volna_listener_profiles WHERE handle=?').bind(handle).first())
    return accessReply({error:'handle_taken'},422);
  if(!mailReady(env))return accessReply({error:'mail_unavailable'},503);
  const key=await emailCodeKey(env);
  const emailKey=await registrationDigest(key,'email:'+email);
  if(body.challenge===undefined && body.code===undefined)return startRegistrationCode(db,env,request,key,email,emailKey,now);
  const {challenge,code}=body;
  if(!validEmailChallenge(body))return accessReply({error:'invalid_code'},400);
  const digest=await registrationDigest(key,challenge+':'+code);
  const verified=await db.prepare('UPDATE volna_registration_codes SET attempts=CASE WHEN digest=? THEN ? ELSE attempts+1 END '+
    'WHERE email_key=? AND challenge=? AND expires_at>? AND attempts<? RETURNING digest=? AS verified')
    .bind(digest,registrationMaxAttempts,emailKey,challenge,now,registrationMaxAttempts,digest).first();
  if(!verified?.verified)return accessReply({error:'invalid_code'},400);
  const id='member:'+crypto.randomUUID();
  const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
  await db.batch([
    db.prepare('INSERT INTO volna_members (id,name,created_at,email) VALUES (?,?,?,?)')
      .bind(id,(name||email.split('@')[0]||'Слушатель').slice(0,80),now,email),
    ...(handle?[db.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?) ON CONFLICT DO NOTHING')
      .bind(id,handle,handle)]:[]),
    db.prepare("INSERT INTO volna_identities (provider,subject,account_id,email,created_at) VALUES ('password',?,?,?,?)").bind(email,id,email,now),
    db.prepare('INSERT INTO volna_passwords (account_id,salt,hash,iterations) VALUES (?,?,?,?)')
      .bind(id,salt,await passwordHash(password,salt),passwordIterations)
  ]);
  return signedIn(db,id);
}
async function loginWithPassword(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const email=cleanEmail(body.email), password=typeof body.password==='string'?body.password.slice(0,200):'';
  const db=env.DB;
  if(!await loginAllowed(db,request,Date.now()))return accessReply({error:'try_later'},429);
  const row=await db.prepare(
    "SELECT p.account_id AS id,p.salt,p.hash,p.iterations,m.credential_revision AS revision FROM volna_identities i "+
    "JOIN volna_passwords p ON p.account_id=i.account_id JOIN volna_members m ON m.id=i.account_id "+
    "WHERE i.provider='password' AND i.subject=?").bind(email).first();
  if(!row) {
    // Почта есть, но аккаунт создан через Google — подсказываем, как войти, вместо «неверный пароль».
    const google=await db.prepare("SELECT 1 FROM volna_identities WHERE provider='google' AND email=?").bind(email).first();
    return accessReply({error:google?'google_account':'wrong_password'},400);
  }
  if(!sameText(await passwordHash(password,row.salt,row.iterations),row.hash))
    return accessReply({error:'wrong_password'},400);
  // Пароль верный, но хеш старый и слабый — пересчитываем с новой солью и большим числом проходов.
  if((Number(row.iterations)||0)<passwordIterations) {
    const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
    await db.prepare('UPDATE volna_passwords SET salt=?,hash=?,iterations=? WHERE account_id=? AND hash=?')
      .bind(salt,await passwordHash(password,salt),passwordIterations,row.id,row.hash).run().catch(()=>{});
  }
  return startMemberLogin(request,env,row.id,true,row.revision);
}
async function loginWithGoogle(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url,8192);
  if(!body)return accessReply({error:'invalid_request'},403);
  const claims=await verifyGoogleToken(body.credential,env.GOOGLE_CLIENT_ID).catch(()=>null);
  if(!claims)return accessReply({error:'google_failed'},400);
  const db=env.DB, now=Date.now();
  const email=claims.email_verified===true?cleanEmail(claims.email):'';
  const known=await db.prepare("SELECT account_id AS id FROM volna_identities WHERE provider='google' AND subject=?").bind(claims.sub).first();
  let id=known?.id;
  if(!id) {
    const admin=email && env.VOLNA_ADMIN_EMAIL && email===cleanEmail(env.VOLNA_ADMIN_EMAIL) && env.VOLNA_OWNER_ID;
    if(admin) {
      id=env.VOLNA_OWNER_ID;
      await db.prepare('INSERT INTO volna_members (id,name,created_at,email) VALUES (?,?,?,?) '+
        'ON CONFLICT(id) DO UPDATE SET email=excluded.email,disabled_at=NULL').bind(id,claims.name||'Владелец',now,email).run();
    } else id=await createMember(db,{name:claims.name,email});
    await db.prepare("INSERT INTO volna_identities (provider,subject,account_id,email,created_at) VALUES ('google',?,?,?,?)")
      .bind(claims.sub,id,email||null,now).run();
  }
  return startMemberLogin(request,env,id);
}
async function startMemberLogin(request,env,id,rateChecked=false,revision) {
  const member=await memberState(env.DB,id);
  if(revision!==undefined && member?.revision!==revision)return accessReply({error:'credentials_changed'},409);
  if(!member?.emailTwoStep || member.disabledAt!==null)return signedIn(env.DB,id,member);
  if(!rateChecked && !await loginAllowed(env.DB,request,Date.now()))return accessReply({error:'try_later'},429);
  return issueTwoStepCode(request,env,member,'login');
}
async function issueTwoStepCode(request,env,member,purpose,mail=twoStepMail) {
  if(!mailReady(env))return accessReply({error:'mail_unavailable'},503);
  if(!validEmail(member.email||''))return accessReply({error:'invalid_email'},400);
  const now=Date.now(),challenge=crypto.randomUUID(),code=newEmailCode();
  const digest=await registrationDigest(await emailCodeKey(env),twoStepDigestInput(member,challenge,code));
  return deliverAccountCodes(request,env,member,purpose,challenge,digest,now,[[member.email,code,challenge]],mail);
}
const twoStepDigestInput=(member,challenge,code)=>challenge+':'+code+':'+member.email+(member.revision?':'+member.revision:'');

async function deliverAccountCodes(request,env,member,purpose,challenge,digest,now,deliveries,mail=twoStepMail) {
  const db=env.DB;
  const [,saved]=await db.batch([
    db.prepare('DELETE FROM volna_two_step_codes WHERE expires_at<=?').bind(now),
    db.prepare('INSERT INTO volna_two_step_codes (account_id,purpose,challenge,digest,expires_at,resend_at) VALUES (?,?,?,?,?,?) '+
      'ON CONFLICT(account_id,purpose) DO UPDATE SET challenge=excluded.challenge,digest=excluded.digest,'+
      'expires_at=excluded.expires_at,resend_at=excluded.resend_at,attempts=0 '+
      'WHERE volna_two_step_codes.resend_at<=? RETURNING challenge')
      .bind(member.id,purpose,challenge,digest,now+registrationCodeLifetime,now+registrationResendDelay,now)
  ]);
  if(!saved.results.length)return accessReply({error:'code_send_wait'},429);
  const sent=await Promise.all(deliveries.map(([email,code,deliveryId])=>sendEmailCode(env,request,email,code,deliveryId,mail).catch(()=>false)));
  if(sent.some(ok=>!ok)) {
    await db.prepare('UPDATE volna_two_step_codes SET attempts=? WHERE challenge=?').bind(registrationMaxAttempts,challenge).run();
    return accessReply({error:'mail_unavailable'},503);
  }
  return accessReply({challenge,resendAfter:registrationResendDelay/1000},202);
}
async function verifyTwoStepCode(env,member,purpose,{challenge,code}) {
  const digest=await registrationDigest(await emailCodeKey(env),twoStepDigestInput(member,challenge,code));
  return consumeAccountCode(env,member.id,purpose,challenge,digest);
}
async function consumeAccountCode(env,accountId,purpose,challenge,digest) {
  const result=await env.DB.prepare('UPDATE volna_two_step_codes SET attempts=CASE WHEN digest=? THEN ? ELSE attempts+1 END '+
    'WHERE account_id=? AND purpose=? AND challenge=? AND expires_at>? AND attempts<? RETURNING digest=? AS verified')
    .bind(digest,registrationMaxAttempts,accountId,purpose,challenge,Date.now(),registrationMaxAttempts,digest).first();
  return Boolean(result?.verified);
}
async function finishTwoStepLogin(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body || !validEmailChallenge(body))return accessReply({error:'invalid_code'},400);
  if(!mailReady(env))return accessReply({error:'mail_unavailable'},503);
  if(!await loginAllowed(env.DB,request,Date.now()))return accessReply({error:'try_later'},429);
  const member=await env.DB.prepare('SELECT m.id,m.email,m.disabled_at AS disabledAt,m.credential_revision AS revision FROM volna_two_step_codes c '+
    "JOIN volna_members m ON m.id=c.account_id WHERE c.challenge=? AND c.purpose='login' AND m.email_two_step=1")
    .bind(body.challenge).first();
  if(!member || member.disabledAt!==null || !await verifyTwoStepCode(env,member,'login',body))
    return accessReply({error:'invalid_code'},400);
  return signedIn(env.DB,member.id);
}

// «Забыл пароль»: код на почту аккаунта → новый пароль. Работает и для аккаунтов через Google:
// у них появляется вход по почте и паролю. После сброса все прежние входы (сессии, приложения) завершаются.
const resetMail={
  ru:['Восстановление пароля Seele','Код для сброса пароля: ','Код действует 10 минут. Если ты не просил сбросить пароль, просто проигнорируй письмо — пароль не изменится.'],
  en:['Seele password reset','Your password reset code: ','The code expires in 10 minutes. If you did not ask to reset your password, ignore this email — nothing will change.'],
  de:['Seele-Passwort zurücksetzen','Dein Code zum Zurücksetzen des Passworts: ','Der Code ist 10 Minuten gültig. Wenn du das nicht angefordert hast, ignoriere diese E-Mail — dein Passwort bleibt unverändert.']
};
async function resetPassword(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body)return accessReply({error:'invalid_request'},403);
  const email=cleanEmail(body.email);
  if(!validEmail(email))return accessReply({error:'invalid_email'},400);
  const sending=body.challenge===undefined && body.code===undefined;
  if(!sending && !validEmailChallenge(body))return accessReply({error:'invalid_code'},400);
  if(!sending && (typeof body.password!=='string' || body.password.length<8 || body.password.length>200))
    return accessReply({error:'weak_password'},400);
  if(!mailReady(env))return accessReply({error:'mail_unavailable'},503);
  const db=env.DB;
  if(!await loginAllowed(db,request,Date.now()))return accessReply({error:'try_later'},429);
  const member=await db.prepare(
    'SELECT m.id,m.email,m.disabled_at AS disabledAt,m.credential_revision AS revision FROM volna_members m '+
    "WHERE m.email=? OR m.id IN (SELECT account_id FROM volna_identities WHERE provider='password' AND subject=?) "+
    "ORDER BY EXISTS (SELECT 1 FROM volna_identities WHERE provider='password' AND account_id=m.id) DESC LIMIT 1")
    .bind(email,email).first();
  if(!member || !validEmail(member.email||''))return accessReply({error:'reset_unknown'},404);
  if(member.disabledAt!==null)return accessReply({error:'member_disabled'},403);
  if(sending)return issueTwoStepCode(request,env,member,'reset',resetMail);
  if(!await verifyTwoStepCode(env,member,'reset',body))return accessReply({error:'invalid_code'},400);

  // Пароль, новая ревизия и выход со всех устройств — одной транзакцией, как при смене пароля в настройках.
  const revision=body.challenge, salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
  const committed='EXISTS (SELECT 1 FROM volna_members WHERE id=? AND credential_revision=?)';
  const commitParams=[member.id,revision];
  let saved;
  try {
    [saved]=await db.batch([
      db.prepare('UPDATE volna_members SET credential_revision=? WHERE id=? AND credential_revision=? AND disabled_at IS NULL RETURNING id')
        .bind(revision,member.id,member.revision),
      db.prepare("INSERT INTO volna_identities(provider,subject,account_id,email,created_at) SELECT 'password',?,?,?,? WHERE "+committed+
        " AND NOT EXISTS (SELECT 1 FROM volna_identities WHERE provider='password' AND account_id=?)")
        .bind(member.email,member.id,member.email,Date.now(),...commitParams,member.id),
      db.prepare('INSERT INTO volna_passwords(account_id,salt,hash,iterations) SELECT ?,?,?,? WHERE '+committed+
        ' ON CONFLICT(account_id) DO UPDATE SET salt=excluded.salt,hash=excluded.hash,iterations=excluded.iterations')
        .bind(member.id,salt,await passwordHash(body.password,salt),passwordIterations,...commitParams),
      db.prepare('DELETE FROM volna_sessions WHERE account_id=? AND '+committed).bind(member.id,...commitParams),
      db.prepare('DELETE FROM volna_two_step_codes WHERE account_id=? AND '+committed).bind(member.id,...commitParams),
      db.prepare('DELETE FROM volna_app_pairs WHERE account_id=? AND '+committed).bind(member.id,...commitParams)
    ]);
  } catch(error) {
    if(/UNIQUE/i.test(String(error?.message||error)))return accessReply({error:'email_taken'},409);
    throw error;
  }
  if(!saved.results.length)return accessReply({error:'credentials_changed'},409);
  return signedIn(db,member.id);
}
async function emailTwoStepSettings(request,url,env,account) {
  const member=await memberState(env.DB,account.id);
  if(!member || member.disabledAt!==null)return accessReply({error:'sign_in_required'},401);
  const state={enabled:Boolean(member.emailTwoStep),available:validEmail(member.email||'') && mailReady(env)};
  if(request.method==='GET')return accessReply(state);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body || typeof body.enabled!=='boolean')return accessReply({error:'invalid_request'},400);
  if(body.enabled===state.enabled)return accessReply(state);
  if(!state.available)return accessReply({error:'mail_unavailable'},503);
  if(!await loginAllowed(env.DB,request,Date.now()))return accessReply({error:'try_later'},429);
  const purpose=body.enabled?'enable':'disable';
  if(body.challenge===undefined && body.code===undefined)return issueTwoStepCode(request,env,member,purpose);
  if(!validEmailChallenge(body) || !await verifyTwoStepCode(env,member,purpose,body))
    return accessReply({error:'invalid_code'},400);
  const [updated]=await env.DB.batch([
    env.DB.prepare('UPDATE volna_members SET email_two_step=? WHERE id=? AND credential_revision=? AND disabled_at IS NULL RETURNING id')
      .bind(Number(body.enabled),member.id,member.revision),
    env.DB.prepare('DELETE FROM volna_two_step_codes WHERE account_id=? AND purpose IN (\'login\',\'enable\',\'disable\') '+
      'AND EXISTS (SELECT 1 FROM volna_members WHERE id=? AND credential_revision=?)').bind(member.id,member.id,member.revision)
  ]);
  if(!updated.results.length)return accessReply({error:'credentials_changed'},409);
  return accessReply({enabled:body.enabled,available:true});
}

const credentialEmailAvailable='NOT EXISTS (SELECT 1 FROM volna_members WHERE email=? AND id<>?) '+
  'AND NOT EXISTS (SELECT 1 FROM volna_identities WHERE email=? AND account_id<>?)';

async function accountCredentials(request,url,env,account) {
  const db=env.DB;
  const member=await memberState(db,account.id);
  if(!member || member.disabledAt!==null)return accessReply({error:'sign_in_required'},401);
  const available=validEmail(member.email||'') && mailReady(env);
  if(request.method==='GET') {
    const stored=await db.prepare('SELECT 1 FROM volna_passwords WHERE account_id=?').bind(member.id).first();
    return accessReply({email:member.email||'',hasPassword:!!stored,available});
  }
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body || !['email','password'].includes(body.action))return accessReply({error:'invalid_request'},400);
  if(!available)return accessReply({error:'mail_unavailable'},503);
  const changingEmail=body.action==='email';
  const email=changingEmail?cleanEmail(body.email):member.email;
  if(!validEmail(email))return accessReply({error:'invalid_email'},400);
  if(changingEmail && email===member.email)return accessReply({error:'same_email'},400);
  const emailParams=[email,member.id,email,member.id];
  if(!await loginAllowed(db,request,Date.now()))return accessReply({error:'try_later'},429);
  if(changingEmail && !(await db.prepare('SELECT '+credentialEmailAvailable+' AS available').bind(...emailParams).first())?.available)
    return accessReply({error:'email_taken'},409);
  const purpose='credentials-'+body.action;
  const key=await emailCodeKey(env);
  const currentToken=sessionToken(request);
  const currentDigest=currentToken?await accessDigest(currentToken):'';
  const digestFor=(challenge,code,newCode)=>registrationDigest(key,JSON.stringify([purpose,member.id,member.revision,currentDigest,member.email,email,challenge,code,newCode]));
  if(body.challenge===undefined) {
    const challenge=crypto.randomUUID(), code=newEmailCode(), newCode=changingEmail?newEmailCode():'';
    const deliveries=[[member.email,code,challenge]];
    if(changingEmail)deliveries.push([email,newCode,challenge+'-new']);
    return deliverAccountCodes(request,env,member,purpose,challenge,await digestFor(challenge,code,newCode),Date.now(),deliveries);
  }
  if(!validEmailChallenge(body) || (changingEmail && !/^\d{6}$/.test(typeof body.newCode==='string'?body.newCode:'')))
    return accessReply({error:'invalid_code'},400);
  if(!changingEmail && (typeof body.password!=='string' || body.password.length<8 || body.password.length>200))
    return accessReply({error:'weak_password'},400);
  const {challenge,code}=body;
  if(!await consumeAccountCode(env,member.id,purpose,challenge,await digestFor(challenge,code,changingEmail?body.newCode:'')))
    return accessReply({error:'invalid_code'},400);

  // Keep the initiating session and make the credential write and revocation one transaction.
  const committed='EXISTS (SELECT 1 FROM volna_members WHERE id=? AND credential_revision=?)';
  const commitParams=[member.id,challenge];
  const writeMember=db.prepare('UPDATE volna_members SET email=?,credential_revision=? WHERE id=? AND credential_revision=? '+
    'AND disabled_at IS NULL '+(changingEmail?'AND '+credentialEmailAvailable+' ':'')+'RETURNING id')
    .bind(email,challenge,member.id,member.revision,...(changingEmail?emailParams:[]));
  const writes=[];
  if(changingEmail) {
    writes.push(db.prepare("UPDATE volna_identities SET subject=?,email=? WHERE provider='password' AND account_id=? AND "+committed)
      .bind(email,email,member.id,...commitParams));
  } else {
    const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
    writes.push(
      db.prepare("INSERT INTO volna_identities(provider,subject,account_id,email,created_at) SELECT 'password',?,?,?,? WHERE "+committed+
        " AND NOT EXISTS (SELECT 1 FROM volna_identities WHERE provider='password' AND account_id=?)")
        .bind(email,member.id,email,Date.now(),...commitParams,member.id),
      db.prepare('INSERT INTO volna_passwords(account_id,salt,hash,iterations) SELECT ?,?,?,? WHERE '+committed+
        ' ON CONFLICT(account_id) DO UPDATE SET salt=excluded.salt,hash=excluded.hash,iterations=excluded.iterations')
        .bind(member.id,salt,await passwordHash(body.password,salt),passwordIterations,...commitParams)
    );
  }
  let saved;
  try {
    [saved]=await db.batch([writeMember,...writes,
      db.prepare('DELETE FROM volna_sessions WHERE account_id=? AND token_digest<>? AND '+committed).bind(member.id,currentDigest,...commitParams),
      db.prepare('DELETE FROM volna_two_step_codes WHERE account_id=? AND '+committed).bind(member.id,...commitParams),
      db.prepare('DELETE FROM volna_app_pairs WHERE account_id=? AND '+committed).bind(member.id,...commitParams)
    ]);
  } catch(error) {
    if(/UNIQUE/i.test(String(error?.message||error)))return accessReply({error:'email_taken'},409);
    throw error;
  }
  if(!saved.results.length)return accessReply({error:'credentials_changed'},409);
  return accessReply({ok:true,email});
}
// Old clients can still submit the former confirmation screen.
async function finishMusicOnboarding(request,url,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  if(!account)return accessReply({error:'sign_in_required'},401);
  if(!await accessInput(request,url))return accessReply({error:'invalid_request'},403);
  return accessReply({ok:true});
}
function authConfig(env) {
  return accessReply({google:env.GOOGLE_CLIENT_ID||''});
}
// Android app: Google refuses sign-in inside WebViews, so the app opens the login page in the real browser with a
// random pair id, the signed-in browser confirms it, and the app redeems the pair for its own session.
const validPair=value=>typeof value==='string' && /^[a-f0-9]{48}$/.test(value);
// Код привязан к сети, из которой его подтвердили: приложение и браузер на одном телефоне выходят в интернет
// с одного адреса, а чужое устройство по присланной ссылке — нет. Так ссылкой нельзя увести чужой аккаунт.
function pairNetwork(request) {
  const ip=(request.headers.get('CF-Connecting-IP')||'').trim().toLowerCase();
  return ip.includes(':')?ip.split(':').slice(0,4).join(':'):ip;
}
const pairDigest=(pair,request)=>accessDigest('pair:'+pair+'|'+pairNetwork(request));
async function claimAppPair(request,url,env,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  if(!account)return accessReply({error:'sign_in_required'},401);
  const body=await accessInput(request,url);
  if(!body || !validPair(body.pair))return accessReply({error:'invalid_request'},400);
  const now=Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM volna_app_pairs WHERE expires_at<=?').bind(now),
    env.DB.prepare('INSERT OR REPLACE INTO volna_app_pairs (pair_digest,account_id,expires_at) VALUES (?,?,?)')
      .bind(await pairDigest(body.pair,request),account.id,now+5*minute)
  ]);
  return accessReply({ok:true});
}
async function redeemAppPair(request,url,env) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(!body || !validPair(body.pair))return accessReply({error:'invalid_request'},400);
  const row=await env.DB.prepare('DELETE FROM volna_app_pairs WHERE pair_digest=? AND expires_at>? RETURNING account_id AS id,'+
    '(SELECT credential_revision FROM volna_members WHERE id=account_id) AS revision')
    .bind(await pairDigest(body.pair,request),Date.now()).first();
  if(!row)return accessReply({pending:true},202);
  const member=await memberState(env.DB,row.id);
  if(member && member.revision!==row.revision)return accessReply({error:'credentials_changed'},409);
  return signedIn(env.DB,row.id,member);
}
function legalPage(kind,language) {
  const privacy=kind==='privacy';
  return accessPage(privacy?'Политика конфиденциальности':'Условия использования',`
    <main class="login-page legal-page">
      <div class="access-brand"><img src="/assets/icon-192.png?v=2" alt="">Seele</div>
      <section class="access-card">${privacy?`
        <h1>Политика конфиденциальности</h1>
        <p>Seele — личный некоммерческий музыкальный проект с сайта vibe-code-project.online.</p>
        <p><b>Что хранится:</b> имя и адрес почты из Google или из формы регистрации, хеш пароля (сам пароль не хранится), лайки, история прослушиваний (какие треки, в каком месяце и сколько ты слушал — для твоей статистики) и настройки плеера.</p>
        <p><b>Зачем:</b> только чтобы ты мог входить в свой аккаунт и видеть свою музыку на разных устройствах. Данные не продаются и не передаются третьим лицам.</p>
        <p><b>Кто видит лайки:</b> ты и владелец сайта. Другим пользователям они не видны.</p>
        <p><b>Сторонние сервисы:</b> музыка воспроизводится через встроенные плееры YouTube, SoundCloud и Spotify; у них свои правила конфиденциальности. Сайт работает на Cloudflare.</p>
        <p>Биографии артистов браузер загружает напрямую из Википедии.</p>
        <p><b>Удаление:</b> чтобы удалить аккаунт и все данные, напиши менеджеру в Telegram: <a href="https://t.me/seele_manager">@seele_manager</a>.</p>`:`
        <h1>Условия использования</h1>
        <p>Seele предоставляется бесплатно и «как есть», без гарантий бесперебойной работы.</p>
        <p>Музыка из YouTube, SoundCloud и Spotify принадлежит её правообладателям. Треки, которые загрузили пользователи, хранятся на сервере Seele.</p>
        <p>Накручивать часы прослушивания нельзя. Владелец может убрать накрученные часы и указать причину. Обжаловать это можно у менеджера: <a href="https://t.me/seele_manager">@seele_manager</a>.</p>
        <p>Не используй сервис для нарушения закона или чужих прав. Владелец может отключить аккаунт за злоупотребления.</p>
        <p>Вопросы: <a href="https://t.me/seele_manager">@seele_manager</a> в Telegram.</p>`}
        <p><a class="access-button" href="/login">Ко входу</a></p>
      </section>
    </main>`,language);
}
