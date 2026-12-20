import assert from 'node:assert/strict';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {registrationMailFixture} from './registration-mail-fixture.js';

// Переключение между аккаунтами на одном устройстве
const origin='https://ongaku.example';
const env={DB:previewDatabase(),VOLNA_OWNER_ID:'owner',VOLNA_ADMIN_EMAIL:'owner@example.test',VOLNA_INVITE_SECRET:'s',GOOGLE_CLIENT_ID:'cid'};
let ip=0;
// Браузер: хранит куки и отправляет их сам
const jar=new Map();
const cookieHeader=()=>[...jar].map(([k,v])=>k+'='+v).join('; ');
function keep(response) {
  for(const line of response.headers.getSetCookie?.()||[]) {
    const [pair]=line.split(';');const at=pair.indexOf('=');
    const name=pair.slice(0,at), value=pair.slice(at+1);
    if(/Max-Age=0/.test(line) || !value)jar.delete(name); else jar.set(name,value);
  }
  return response;
}
const call=(path,body,extra={})=>handler.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',
  headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'10.2.0.'+(++ip),Cookie:cookieHeader(),...extra},
  body:body===undefined?undefined:JSON.stringify(body)}),env).then(keep);
const plain=(path,body)=>handler.fetch(new Request(origin+path,{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'10.3.0.'+(++ip)},body:JSON.stringify(body)}),env);
const mail=registrationMailFixture(env);
const me=async()=>(await (await call('/api/profile')).json());

// Первый аккаунт
keep(await mail.register(plain,{email:'first@example.test',password:'first-pass-123',handle:'first_one'}));
assert.equal((await me()).handle,'first_one');
let list=await (await call('/api/accounts')).json();
assert.equal(list.current.handle,'first_one');
assert.equal(list.accounts.length,0);
assert.match(list.current.email,/^fi•••@example\.test$/,'почта скрыта');

// Чужой сайт не может переключать аккаунты
assert.equal((await call('/api/accounts/add',{}, {Origin:'https://evil.example'})).status,403);

// Добавить аккаунт: текущий вход откладывается, человек выходит
assert.equal((await call('/api/accounts/add',{})).status,200);
assert.equal((await call('/api/profile')).status,401);
// Отмена на странице входа возвращает прошлый аккаунт
assert.equal((await call('/api/accounts/restore',{})).status,200);
assert.equal((await me()).handle,'first_one');

// Добавляем второй аккаунт
await call('/api/accounts/add',{});
const second=await mail.register(plain,{email:'second@example.test',password:'second-pass-123',handle:'second_one'});
keep(second);
assert.equal((await me()).handle,'second_one');
list=await (await call('/api/accounts')).json();
assert.equal(list.current.handle,'second_one');
assert.deepEqual(list.accounts.map(a=>a.handle),['first_one']);
assert.ok(!JSON.stringify(list).match(/[a-f0-9]{64}/),'токены входа не отдаются странице');

// Переключение туда и обратно без пароля
assert.equal((await call('/api/accounts/switch',{slot:0})).status,200);
assert.equal((await me()).handle,'first_one');
list=await (await call('/api/accounts')).json();
assert.deepEqual(list.accounts.map(a=>a.handle),['second_one']);
await call('/api/accounts/switch',{slot:0});
assert.equal((await me()).handle,'second_one');
assert.equal((await call('/api/accounts/switch',{slot:5})).status,404);

// Выход из текущего — переходим в оставшийся
const out=await (await call('/api/access/logout',{})).json();
assert.equal(out.switched,true);
assert.equal((await me()).handle,'first_one');
assert.equal((await (await call('/api/accounts')).json()).accounts.length,0);

// Подделанная кука со случайным токеном ничего не даёт
jar.set('__Host-volna_accounts','a'.repeat(64));
assert.equal((await (await call('/api/accounts')).json()).accounts.length,0);
assert.equal((await call('/api/accounts/switch',{slot:0})).status,404);

// «Убрать с устройства» удаляет вход
jar.delete('__Host-volna_accounts');
await call('/api/accounts/add',{});
keep(await plain('/api/auth/login',{email:'second@example.test',password:'second-pass-123'}));
assert.equal((await me()).handle,'second_one');
assert.equal((await call('/api/accounts/forget',{slot:0})).status,200);
assert.equal((await (await call('/api/accounts')).json()).accounts.length,0);

// Последний выход — обычный выход
const last=await (await call('/api/access/logout',{})).json();
assert.ok(!last.switched);
assert.equal((await call('/api/profile')).status,401);
console.log('account switch ok');

// Вход через Google из приложения: www.seele-music.cc возвращает браузер на основной адрес
{
  const pair='ab'.repeat(24);
  const handoff='https://www.seele-music.cc/app-sign-in';
  const reply=await handler.fetch(new Request(handoff+'?app_pair='+pair+'&next=https://other.example'),env);
  assert.equal(reply.status,303);
  assert.equal(reply.headers.get('Location'),'https://seele-music.cc/login?app_pair='+pair);
  assert.equal((await handler.fetch(new Request(handoff+'?app_pair=invalid'),env)).status,400);
  const browser=await handler.fetch(new Request('https://www.seele-music.cc/login?next=%2Fliked'),env);
  assert.equal(browser.headers.get('Location'),'https://seele-music.cc/login?next=%2Fliked');
  console.log('app google handoff ok');
}
