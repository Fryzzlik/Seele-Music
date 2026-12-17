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
  headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'10.9.0.'+(++ip)},body:JSON.stringify(body)}),env);
const get=(path,cookie)=>handler.fetch(new Request(origin+path,{headers:cookie?{Cookie:cookie}:{}}),env);
const cookieOf=r=>r.headers.get('Set-Cookie').split(';')[0];
const mail=registrationMailFixture(env);
const reset='/api/auth/password/reset';

test('forgotten password: code by email, new password, all old sessions end',async()=>{
  const details={email:'forgot@example.test',password:'old-password-123',handle:'forgot_user'};
  const first=cookieOf(await mail.register(post,details));
  const profile=await (await get('/api/profile',first)).json();

  assert.equal((await post(reset,{email:'nobody@example.test'})).status,404);
  assert.equal((await post(reset,{email:'not-an-email'})).status,400);
  const start=await post(reset,{email:' Forgot@Example.test '});
  assert.equal(start.status,202);
  const {challenge}=await start.json();
  const code=mail.inbox.get(details.email);
  assert.match(code,/^\d{6}$/);
  // Повторная отправка — не раньше чем через минуту.
  assert.equal((await post(reset,{email:details.email})).status,429);

  const proof={email:details.email,challenge,code,password:'new-password-456'};
  assert.equal((await post(reset,{...proof,password:'short'})).status,400);
  assert.equal((await post(reset,{...proof,code:code==='000000'?'111111':'000000'})).status,400);
  // Код для сброса не подходит для обычного входа по коду.
  assert.equal((await post('/api/auth/login/code',{challenge,code})).status,400);

  const done=await post(reset,proof);
  assert.equal(done.status,200);
  const fresh=cookieOf(done);
  assert.equal((await (await get('/api/profile',fresh)).json()).accountId,profile.accountId);
  assert.equal((await get('/api/profile',first)).status,401);
  assert.equal((await post(reset,proof)).status,400);
  assert.equal((await post('/api/auth/login',details)).status,400);
  assert.equal((await post('/api/auth/login',{email:details.email,password:proof.password})).status,200);
});

test('a Google account gets password sign-in after a reset',async()=>{
  const email='google-reset@example.test';
  const google=await post('/api/auth/google',{credential:await googleToken({sub:'g-reset',email,email_verified:true,name:'G'})});
  assert.equal(google.status,200);
  const account=(await (await get('/api/profile',cookieOf(google))).json()).accountId;
  assert.equal((await post('/api/auth/login',{email,password:'whatever-123'})).status,400);
  const start=await post(reset,{email});
  assert.equal(start.status,202);
  const proof={email,challenge:(await start.json()).challenge,code:mail.inbox.get(email),password:'google-pass-123'};
  assert.equal((await post(reset,proof)).status,200);
  const login=await post('/api/auth/login',{email,password:proof.password});
  assert.equal(login.status,200);
  assert.equal((await (await get('/api/profile',cookieOf(login))).json()).accountId,account);
  const again=await post('/api/auth/google',{credential:await googleToken({sub:'g-reset',email,email_verified:true,name:'G'})});
  assert.equal(again.status,200);
});
