import assert from 'node:assert/strict';
import test from 'node:test';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {registrationMailFixture} from './registration-mail-fixture.js';

const origin='https://ongaku.example';
const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...(await crypto.subtle.exportKey('jwk',publicKey)),kid:'k1',alg:'RS256',use:'sig'};
const realFetch=globalThis.fetch;
globalThis.fetch=async(url,...rest)=>String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs')
  ?Response.json({keys:[jwk]}):realFetch(url,...rest);
const b64=v=>Buffer.from(typeof v==='string'?v:JSON.stringify(v)).toString('base64url');
async function googleToken(claims) {
  const head=b64({alg:'RS256',kid:'k1',typ:'JWT'}), body=b64({iss:'https://accounts.google.com',aud:'cid',exp:Math.floor(Date.now()/1000)+600,...claims});
  const sig=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,new TextEncoder().encode(head+'.'+body))).toString('base64url');
  return head+'.'+body+'.'+sig;
}
const env={DB:previewDatabase(),VOLNA_OWNER_ID:'owner',VOLNA_ADMIN_EMAIL:'owner@example.test',VOLNA_INVITE_SECRET:'s',GOOGLE_CLIENT_ID:'cid'};
let ip=0;
const post=(path,body)=>handler.fetch(new Request(origin+path,{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'10.0.0.'+(++ip)},body:JSON.stringify(body)}),env);
const get=(path,cookie)=>handler.fetch(new Request(origin+path,{headers:cookie?{Cookie:cookie}:{}}),env);
const cookieOf=r=>r.headers.get('Set-Cookie').split(';')[0];
const mail=registrationMailFixture(env);
const register=details=>mail.register(post,details);
const credentialsPath='/api/auth/credentials';
const editCredentials=(cookie,body,requestOrigin=origin)=>handler.fetch(new Request(origin+credentialsPath,{
  method:'POST',headers:{Origin:requestOrigin,Cookie:cookie,'Content-Type':'application/json','CF-Connecting-IP':'10.1.0.'+(++ip)},body:JSON.stringify(body)
}),env);

test('changing email requires both codes, preserves the profile and replaces the password login address',async()=>{
  const details={email:'change-old@example.test',password:'before-change-123',handle:'change_address'};
  const cookie=cookieOf(await register(details));
  const prior=cookieOf(await post('/api/auth/login',details));
  const profile=await (await get('/api/profile',cookie)).json();
  const payload={action:'email',email:'change-new@example.test'};
  assert.equal((await get(credentialsPath)).status,401);
  assert.equal((await editCredentials(cookie,payload,'https://other.example')).status,400);
  assert.equal((await editCredentials(cookie,{...payload,email:details.email})).status,400);
  const start=await editCredentials(cookie,payload);
  assert.equal(start.status,202);
  const proof={...payload,challenge:(await start.json()).challenge,code:mail.inbox.get(details.email),newCode:mail.inbox.get(payload.email)};
  assert.match(proof.code,/^\d{6}$/);
  assert.match(proof.newCode,/^\d{6}$/);
  assert.equal((await editCredentials(cookie,{...proof,email:'wrong-address@example.test'})).status,400);
  assert.equal((await editCredentials(cookie,{...proof,newCode:proof.newCode==='000000'?'111111':'000000'})).status,400);
  assert.equal((await editCredentials(prior,proof)).status,400);
  assert.deepEqual(await (await get(credentialsPath,cookie)).json(),{email:details.email,hasPassword:true,available:true});
  assert.equal((await editCredentials(cookie,proof)).status,200);
  assert.equal((await editCredentials(cookie,proof)).status,400);
  assert.equal((await get('/api/profile',prior)).status,401);
  assert.equal((await post('/api/auth/login',details)).status,400);
  const after=cookieOf(await post('/api/auth/login',{...details,email:payload.email}));
  assert.equal((await (await get('/api/profile',after)).json()).accountId,profile.accountId);
  assert.equal((await (await get('/api/profile',cookie)).json()).handle,details.handle);
  assert.equal((await editCredentials(cookie,{action:'email',email:payload.email})).status,400);
  const other=cookieOf(await register({email:'other-email@example.test',password:'other-account-123',handle:'another_address'}));
  assert.equal((await editCredentials(other,{action:'email',email:payload.email})).status,409);
});

test('password changes invalidate old credentials and other sessions while keeping email two-step enabled',async()=>{
  const details={email:'change-password@example.test',password:'old-password-123',handle:'change_password'};
  const cookie=cookieOf(await register(details));
  const prior=cookieOf(await post('/api/auth/login',details));
  const twoStep=body=>handler.fetch(new Request(origin+'/api/auth/two-step',{
    method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),env);
  const startTwoStep=await twoStep({enabled:true});
  assert.equal(startTwoStep.status,202);
  assert.equal((await twoStep({enabled:true,challenge:(await startTwoStep.json()).challenge,code:mail.inbox.get(details.email)})).status,200);
  const pending=await post('/api/auth/login',details);
  assert.equal(pending.status,202);
  const oldLoginProof={challenge:(await pending.json()).challenge,code:mail.inbox.get(details.email)};
  const start=await editCredentials(cookie,{action:'password'});
  assert.equal(start.status,202);
  const proof={action:'password',challenge:(await start.json()).challenge,code:mail.inbox.get(details.email),password:'new-password-123'};
  assert.equal((await editCredentials(cookie,{...proof,password:'short'})).status,400);
  assert.equal((await editCredentials(cookie,proof)).status,200);
  assert.equal((await editCredentials(cookie,proof)).status,400);
  assert.equal((await get('/api/profile',prior)).status,401);
  assert.equal((await get('/api/profile',cookie)).status,200);
  assert.equal((await post('/api/auth/login/code',oldLoginProof)).status,400);
  assert.equal((await post('/api/auth/login',details)).status,400);
  const login=await post('/api/auth/login',{...details,password:proof.password});
  assert.equal(login.status,202);
  assert.equal((await post('/api/auth/login/code',{challenge:(await login.json()).challenge,code:mail.inbox.get(details.email)})).status,200);
});

test('a Google account can add password login without losing its Google identity',async()=>{
  const email='google-credentials@example.test';
  const google=async()=>post('/api/auth/google',{credential:await googleToken({sub:'google-credentials',email,email_verified:true})});
  const cookie=cookieOf(await google());
  const profile=await (await get('/api/profile',cookie)).json();
  assert.equal((await (await get(credentialsPath,cookie)).json()).hasPassword,false);
  const start=await editCredentials(cookie,{action:'password'});
  assert.equal(start.status,202);
  const password='google-local-password';
  assert.equal((await editCredentials(cookie,{action:'password',challenge:(await start.json()).challenge,code:mail.inbox.get(email),password})).status,200);
  const passwordCookie=cookieOf(await post('/api/auth/login',{email,password}));
  assert.equal((await (await get('/api/profile',passwordCookie)).json()).accountId,profile.accountId);
  assert.equal((await (await get('/api/profile',cookieOf(await google()))).json()).accountId,profile.accountId);
});

test('codes are gone', async()=>{assert.equal((await post('/api/access/login',{code:'1234'})).status,410);});
test('optional email codes protect password and Google sign-in and require confirmation to disable',async()=>{
  const path='/api/auth/two-step';
  const details={email:'two-step@example.test',password:'test-password-123',handle:'two_step_user'};
  const cookie=cookieOf(await register(details));
  const change=(cookie,body)=>handler.fetch(new Request(origin+path,{
    method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),env);
  assert.equal((await get(path)).status,401);
  assert.deepEqual(await (await get(path,cookie)).json(),{enabled:false,available:true});
  const start=await change(cookie,{enabled:true});
  assert.equal(start.status,202);
  const activation={challenge:(await start.json()).challenge,code:mail.inbox.get(details.email)};
  assert.equal((await post('/api/auth/login/code',activation)).status,400);
  assert.deepEqual(await (await get(path,cookie)).json(),{enabled:false,available:true});
  assert.equal((await (await change(cookie,{enabled:true,...activation})).json()).enabled,true);
  const login=await post('/api/auth/login',details);
  assert.equal(login.status,202);
  assert.equal(login.headers.get('Set-Cookie'),null);
  const verification={challenge:(await login.json()).challenge,code:mail.inbox.get(details.email)};
  assert.equal((await change(cookie,{enabled:false,...verification})).status,400);
  assert.equal((await post('/api/auth/login/code',{...verification,code:verification.code==='111111'?'222222':'111111'})).status,400);
  const results=await Promise.all([post('/api/auth/login/code',verification),post('/api/auth/login/code',verification)]);
  assert.deepEqual(results.map(response=>response.status).sort(),[200,400]);
  assert.ok(results.find(response=>response.status===200).headers.get('Set-Cookie'));
  const disable=await change(cookie,{enabled:false});
  assert.equal(disable.status,202);
  assert.deepEqual(await (await get(path,cookie)).json(),{enabled:true,available:true});
  assert.equal((await (await change(cookie,{enabled:false,challenge:(await disable.json()).challenge,code:mail.inbox.get(details.email)})).json()).enabled,false);
  assert.ok((await post('/api/auth/login',details)).headers.get('Set-Cookie'));

  const googleEmail='google-two-step@example.test';
  const google=async()=>post('/api/auth/google',{credential:await googleToken({sub:'google-two-step',email:googleEmail,email_verified:true})});
  const googleCookie=cookieOf(await google());
  const googleStart=await change(googleCookie,{enabled:true});
  assert.equal(googleStart.status,202);
  assert.equal((await change(googleCookie,{enabled:true,challenge:(await googleStart.json()).challenge,code:mail.inbox.get(googleEmail)})).status,200);
  const googleLogin=await google();
  assert.equal(googleLogin.status,202);
  assert.equal(googleLogin.headers.get('Set-Cookie'),null);
  const googleProof={challenge:(await googleLogin.json()).challenge,code:mail.inbox.get(googleEmail)};
  assert.ok((await post('/api/auth/login/code',googleProof)).headers.get('Set-Cookie'));
});
test('email codes gate registration, expire, and limit guesses and resends',async()=>{
  const details={email:'otp@example.test',password:'example-password-123',handle:'verify_me'};
  const submit=extra=>post('/api/auth/register',{...details,...extra});
  const started=await submit();
  assert.equal(started.status,202);
  assert.equal(started.headers.get('Set-Cookie'),null);
  const {challenge}=await started.json();
  const code=mail.inbox.get(details.email);
  assert.match(code,/^\d{6}$/);
  assert.equal((await post('/api/auth/login',details)).status,400);
  assert.equal((await submit()).status,429);
  assert.equal((await submit({email:'other@example.test',challenge,code})).status,400);
  const wrong=code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.equal((await submit({challenge,code:wrong})).status,400);
  assert.equal((await submit({challenge,code})).status,400);
  env.DB.prepare('UPDATE volna_registration_codes SET resend_at=0 WHERE challenge=?').bind(challenge).run();
  const second=await submit();
  assert.equal(second.status,202);
  const next=(await second.json()).challenge;
  assert.notEqual(next,challenge);
  assert.equal((await submit({challenge,code})).status,400);
  env.DB.prepare('UPDATE volna_registration_codes SET expires_at=0 WHERE challenge=?').bind(next).run();
  assert.equal((await submit({challenge:next,code:mail.inbox.get(details.email)})).status,400);
  const third=await submit();
  assert.equal(third.status,202);
  const confirmation={challenge:(await third.json()).challenge,code:mail.inbox.get(details.email)};
  const responses=await Promise.all([submit(confirmation),submit(confirmation)]);
  assert.equal(responses.filter(response=>response.status===200).length,1);
  assert.equal(env.DB.prepare('SELECT count(*) AS total FROM volna_members WHERE email=?').bind(details.email).first().total,1);
});
test('email registration and login open Seele directly without music accounts', async()=>{
  const reg=await register({email:'A@B.example.test',password:'secret123',name:'Ann'});
  assert.equal(reg.status,200);
  assert.equal((await reg.json()).next,'/');
  const cookie=cookieOf(reg);
  const home=await get('/',cookie);
  assert.equal(home.status,200);
  const legacy=await get('/connect',cookie);
  assert.equal(legacy.status,303); assert.equal(legacy.headers.get('Location'),'/');
  assert.equal((await get('/')).headers.get('Location'),'/login');
  const done=await handler.fetch(new Request(origin+'/api/auth/music-onboarded',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:'{}'}),env);
  assert.equal(done.status,200);
  assert.equal((await get('/',cookie)).status,200);
  assert.equal((await post('/api/auth/register',{email:'a@b.example.test',password:'another123'})).status,409);
  assert.equal((await post('/api/auth/login',{email:'a@b.example.test',password:'wrong-pass'})).status,400);
  const ok=await post('/api/auth/login',{email:'a@b.example.test',password:'secret123'});
  assert.equal(ok.status,200); assert.equal((await ok.json()).next,'/');
  assert.equal((await get('/admin',cookieOf(ok))).status,403);
});
test('password account with admin e-mail is not admin', async()=>{
  const r=await register({email:'owner@example.test',password:'hackhack1'});
  assert.equal(r.status,200);
  assert.equal((await get('/admin',cookieOf(r))).status,403);
});
test('Google: admin by verified e-mail, others regular, forged tokens rejected', async()=>{
  const admin=await post('/api/auth/google',{credential:await googleToken({sub:'g1',email:'owner@example.test',email_verified:true,name:'Daniil'})});
  assert.equal(admin.status,200);
  assert.equal((await get('/admin',cookieOf(admin))).status,200);
  const other=await post('/api/auth/google',{credential:await googleToken({sub:'g2',email:'x@y.example.test',email_verified:true})});
  assert.equal((await get('/admin',cookieOf(other))).status,403);
  const forged=(await googleToken({sub:'g3',email:'owner@example.test',email_verified:true})).slice(0,-4)+'AAAA';
  assert.equal((await post('/api/auth/google',{credential:forged})).status,400);
  const wrongAud=await post('/api/auth/google',{credential:await googleToken({sub:'g4',aud:'other'})});
  assert.equal(wrongAud.status,400);
});
test('Android app pairing: browser confirms, app redeems once', async()=>{
  const pair='ab'.repeat(24);
  assert.equal((await post('/api/auth/pair/redeem',{pair})).status,202);
  const user=await register({email:'pair@x.example.test',password:'secret123'});
  const cookie=cookieOf(user);
  assert.equal((await get('/login?app_pair='+pair,cookie)).status,200);
  const claim=await handler.fetch(new Request(origin+'/api/auth/pair/claim',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,'CF-Connecting-IP':'10.9.9.9'},body:JSON.stringify({pair})}),env);
  assert.equal(claim.status,200);
  const redeemFrom=address=>handler.fetch(new Request(origin+'/api/auth/pair/redeem',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':address},body:JSON.stringify({pair})}),env);
  // Чужое устройство (другая сеть) по присланной ссылке войти не может.
  assert.equal((await post('/api/auth/pair/redeem',{pair})).status,202);
  const redeemed=await redeemFrom('10.9.9.9');
  assert.equal(redeemed.status,200);
  assert.equal((await redeemed.json()).next,'/');
  assert.ok(redeemed.headers.get('Set-Cookie').includes('__Host-volna_session='));
  assert.equal((await post('/api/auth/pair/redeem',{pair})).status,202);
});
test('legal pages are public', async()=>{
  assert.equal((await get('/privacy')).status,200);
  assert.equal((await get('/terms')).status,200);
});
