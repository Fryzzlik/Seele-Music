// Premium: Stripe checkout, the webhook «bot», premium-only profile look, badges and admin gifts.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
const secret='whsec_test_secret';
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test',STRIPE_SECRET_KEY:'sk_test_x',STRIPE_WEBHOOK_SECRET:secret,
  STRIPE_PRICE_MONTH:'price_month',STRIPE_PRICE_YEAR:'price_year',STRIPE_MANAGED_PAYMENTS:'1'};
const origin='https://ongaku.test';
const call=(path,body,user='owner-test')=>handler.fetch(new Request(origin+path,body?{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,
  'oai-authenticated-user-id':user},body:JSON.stringify(body)}:{headers:{'oai-authenticated-user-id':user}}),env);
const stripeCalls=[];
const periodEnd=Math.floor(Date.now()/1000)+30*86400;
globalThis.fetch=async(input,init={})=>{
  const u=new URL(String(input));
  stripeCalls.push({path:u.pathname,method:init.method,body:init.body?String(init.body):'',version:init.headers?.['Stripe-Version']});
  if(u.pathname==='/v1/checkout/sessions')return Response.json({id:'cs_1',url:'https://checkout.stripe.com/c/pay/cs_1'});
  if(u.pathname==='/v1/subscriptions/sub_1')return Response.json({id:'sub_1',status:'active',metadata:{account_id:'owner-test'},
    items:{data:[{current_period_end:periodEnd,price:{recurring:{interval:'year'}}}]}});
  if(u.pathname==='/v1/subscriptions/sub_2')return Response.json({id:'sub_2',status:'active',metadata:{account_id:buyer},
    items:{data:[{current_period_end:periodEnd+30*86400,price:{recurring:{interval:'month'}}}]}});
  return new Response('{}',{status:404});
};
const buyer='member:11111111-1111-4111-8111-111111111111';
const hook=(event,{sign=true,time=Math.floor(Date.now()/1000)}={})=>{
  const body=JSON.stringify(event);
  const sig=createHmac('sha256',secret).update(time+'.'+body).digest('hex');
  return handler.fetch(new Request(origin+'/api/premium/webhook',{method:'POST',headers:{'Stripe-Signature':'t='+time+',v1='+(sign?sig:'00'+sig.slice(2))},body}),env);
};
let me=await (await call("/api/profile")).json(); 
assert.equal(me.premium,false);
const status=await (await call('/api/premium')).json();
assert.equal(status.ready,true); assert.equal(status.prices.year.saving,17);
// premium-only look is refused without Premium
assert.equal((await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',style:{colors:['#ff0000','#00ff00'],effect:'snow'}})).status,403);
// checkout
let r=await call('/api/premium/checkout',{accountId:me.accountId,plan:'year'});
assert.equal((await r.json()).url,'https://checkout.stripe.com/c/pay/cs_1');
const form=new URLSearchParams(stripeCalls.at(-1).body);
assert.equal(form.get('line_items[0][price]'),'price_year'); assert.equal(form.get('client_reference_id'),'owner-test');
assert.equal(form.get('managed_payments[enabled]'),'true'); assert.equal(form.get('mode'),'subscription');
assert.equal((await call('/api/premium/checkout',{accountId:me.accountId,plan:'forever'})).status,400);
// webhook: forged signature and stale time are rejected
assert.equal((await hook({id:'evt_bad',type:'checkout.session.completed',data:{object:{}}},{sign:false})).status,400);
assert.equal((await hook({id:'evt_old',type:'x',data:{object:{}}},{time:Math.floor(Date.now()/1000)-3600})).status,400);
// purchase completes
r=await hook({id:'evt_1',type:'checkout.session.completed',data:{object:{mode:'subscription',subscription:'sub_1',customer:'cus_1',client_reference_id:'owner-test'}}});
assert.equal(r.status,200);
me=await (await call('/api/profile')).json();
assert.equal(me.premium,true);
assert.ok(Math.abs(me.premiumUntil-periodEnd*1000)<1000);
// duplicate delivery is ignored
assert.equal((await (await hook({id:'evt_1',type:'checkout.session.completed',data:{object:{}}})).json()).duplicate,true);
// now the look can be saved
r=await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',handle:'danii',style:{colors:['#FF0000','#00ff00'],effect:'snow',ring:'rainbow',name:'gradient',evil:'<script>'}});
assert.equal(r.status,200);
me=await r.json();
assert.deepEqual(me.style,{colors:['#ff0000','#00ff00'],effect:'snow',ring:'rainbow',name:'gradient',neon:false,ringColors:null});
me=await (await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',style:{colors:['#ff0000','#00ff00'],effect:'neon',ring:'crown',name:'glow'}})).json();
assert.equal(me.style.effect,'none'); assert.equal(me.style.neon,true);
me=await (await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',style:{colors:['#ff0000','#00ff00'],effect:'sakura',neon:true,ring:'flowers',name:'glow'}})).json();
assert.equal(me.style.effect,'sakura'); assert.equal(me.style.neon,true); assert.equal(me.style.ring,'flowers');
me=await (await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',style:{...me.style,ringColors:['#FF0000','#0000ff']}})).json();
assert.deepEqual(me.style.ringColors,['#ff0000','#0000ff']);
me=await (await call('/api/profile',{accountId:me.accountId,nickname:'Даниил',style:{...me.style,ringColors:['red','#0000ff']}})).json();
assert.equal(me.style.ringColors,null);
// badge visible to others
assert.equal((await (await call('/api/people/danii')).json()).premium,true);
// cancellation ends Premium
r=await hook({id:'evt_2',type:'customer.subscription.deleted',data:{object:{id:'sub_1',status:'canceled',customer:'cus_1',metadata:{account_id:'owner-test'},
  items:{data:[{current_period_end:periodEnd}]}}}});
assert.equal(r.status,200);
me=await (await call('/api/profile')).json();
assert.equal(me.premium,false); assert.equal((await (await call('/api/people/danii')).json()).style,null);
// admin gift
env.DB.prepare('INSERT INTO volna_members (id,name,created_at) VALUES (?,?,?)').bind('m1','Друг',Date.now()).run();
env.DB.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?)').bind('m1','Лёха','lexa').run();
r=await call('/api/premium/grant',{accountId:me.accountId,person:'@lexa',days:30});
assert.equal(r.status,200);
assert.equal((await (await call('/api/people/lexa')).json()).premium,true);
// someone who is not the owner cannot grant
r=await call('/api/premium/grant',{accountId:'m1',person:'@lexa',days:3650},'m1');
assert.ok([401,403,409].includes(r.status),'grant by non-admin: '+r.status);
// gift removed with days = 0
r=await call('/api/premium/grant',{accountId:me.accountId,person:'@lexa',days:0});
assert.equal(r.status,200);
assert.equal((await (await call('/api/people/lexa')).json()).premium,false);
// leaderboard and search carry the badge flag
await call('/api/premium/grant',{accountId:me.accountId,person:'@lexa',days:7});
const people=(await (await call('/api/people?q=lexa')).json()).people;
assert.equal(people[0].premium,true);
const list=(await (await call('/api/premium/list')).json()).people;
assert.deepEqual(list.map(p=>p.handle),['lexa']);
assert.equal((await call('/api/premium/list',null,'m1')).status===200,false);
r=await call('/api/premium/grant',{accountId:me.accountId,person:'danii',days:3650});
assert.equal(r.status,200);
assert.equal((await (await call('/api/premium/list')).json()).people[0].self,true);
r=await call('/api/listening/grant',{accountId:me.accountId,person:'@lexa',hours:10});
assert.equal((await r.json()).listeningMs,36000000);
r=await call('/api/listening/grant',{accountId:me.accountId,person:'@lexa',hours:-50});
assert.equal((await r.json()).listeningMs,0);
r=await call('/api/listening/grant',{accountId:me.accountId,person:'@danii',hours:2.5});
assert.equal((await r.json()).listeningMs,9000000);
assert.equal((await call('/api/listening/grant',{accountId:'m1',person:'@lexa',hours:5},'m1')).status===200,false);
assert.equal((await call('/api/listening/grant',{accountId:me.accountId,person:'@nobody1',hours:5})).status,404);
const board=(await (await call('/api/leaderboard')).json()).leaders;
assert.equal(board[0].handle??board[0].key,'danii');
const bulkPath='/api/premium/grant-all';
const added=env.DB.prepare('INSERT INTO volna_members (id,name,created_at,disabled_at) VALUES (?,?,?,?)');
added.bind('member:bulk','Bulk fixture',Date.now(),null).run();
added.bind('member:disabled','Disabled fixture',Date.now(),Date.now()).run();
env.DB.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?)')
  .bind('member:bulk','Bulk fixture','bulk_fixture').run();
assert.equal((await call(bulkPath)).status,405);
assert.equal((await call(bulkPath,{days:0})).status,400);
assert.equal((await call(bulkPath,{days:2.5})).status,400);
assert.equal((await call(bulkPath,{days:3651})).status,400);
assert.equal((await call(bulkPath,{days:3},'member:bulk')).status,401);
const given=await (await call(bulkPath,{days:3})).json();
assert.equal(given.count,3);
assert.ok(Math.abs(given.until-(Date.now()+3*86400000))<1000);
const bulkRow=env.DB.prepare('SELECT until_at,bulk_until_at,stripe_subscription FROM volna_premium WHERE account_id=?');
assert.equal(bulkRow.bind('member:disabled').first(),null);
assert.equal(bulkRow.bind('owner-test').first().stripe_subscription,'sub_1');
assert.ok(bulkRow.bind('owner-test').first().until_at>given.until);
assert.equal((await (await call('/api/people/bulk_fixture')).json()).premium,true);
assert.equal((await (await call('/api/people?q=bulk')).json()).people[0].premium,true);
assert.equal((await (await call('/api/premium/list')).json()).people.find(p=>p.handle==='bulk_fixture').source,'bulk');
assert.equal((await (await call(bulkPath,{days:2})).json()).count,0);
assert.equal(bulkRow.bind('member:bulk').first().bulk_until_at,given.until);
added.bind('member:late','Late fixture',Date.now(),null).run();
assert.equal(bulkRow.bind('member:late').first(),null);
await call('/api/premium/grant',{accountId:me.accountId,person:'bulk_fixture',days:0});
assert.equal((await (await call('/api/people/bulk_fixture')).json()).premium,false);
env.DB.prepare('UPDATE volna_premium SET bulk_until_at=? WHERE account_id=?').bind(Date.now()-1000,'member:bulk').run();
assert.equal((await (await call('/api/people/bulk_fixture')).json()).premium,false);
// Обычный человек (не владелец): в номере аккаунта есть двоеточие, оплата должна дойти до него
{
  added.bind(buyer,'Покупатель',Date.now(),null).run();
  env.DB.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?)').bind(buyer,'Покупатель','buyer').run();
  await call(bulkPath,{days:7});
  const premium=async()=>(await (await call('/api/people/buyer')).json()).premium, row=()=>env.DB.prepare('SELECT * FROM volna_premium WHERE account_id=?').bind(buyer).first();
  const sub={id:'sub_2',status:'active',customer:'cus_2',metadata:{account_id:buyer},items:{data:[{current_period_end:periodEnd,price:{recurring:{interval:'month'}}}]}};
  // Так же восстанавливается старая оплата, которая раньше потерялась: Stripe присылает «подписка изменилась».
  assert.equal((await hook({id:'evt_m1',type:'customer.subscription.updated',data:{object:sub}})).status,200);
  assert.equal(row().stripe_subscription,'sub_2');assert.equal(row().stripe_customer,'cus_2');assert.equal(row().until_at,periodEnd*1000);
  assert.equal(await premium(),true);
  assert.equal((await hook({id:'evt_m2',type:'invoice.paid',data:{object:{subscription:'sub_2',customer:'cus_2'}}})).status,200);
  assert.equal(row().until_at,(periodEnd+30*86400)*1000,'продление');
  env.DB.prepare('UPDATE volna_premium SET bulk_until_at=0 WHERE account_id=?').bind(buyer).run();
  assert.equal(await premium(),true);
  // Отмена в конце срока: доступ остаётся; когда срок вышел, Premium выключается.
  await hook({id:'evt_m3',type:'customer.subscription.updated',data:{object:{...sub,cancel_at_period_end:true}}});
  assert.equal(await premium(),true);
  const own=async()=>{
    const token=await handler.fetch(new Request(origin+'/api/premium',{headers:{'oai-authenticated-user-id':'owner-test'}}),env);return token.json();};
  assert.equal(row().status,'ending','отмена запомнилась');
  assert.equal((await (await call('/api/premium/list')).json()).people.find(p=>p.handle==='buyer').renews,false);
  await hook({id:'evt_m3b',type:'customer.subscription.updated',data:{object:{...sub,cancel_at_period_end:false,cancel_at:null}}});
  assert.equal(row().status,'active','передумал и вернул подписку');
  await hook({id:'evt_m3c',type:'customer.subscription.updated',data:{object:{...sub,cancel_at:periodEnd}}});
  assert.equal(row().status,'ending');
  // То же на своём аккаунте: срок виден, вторую подписку поверх оплаченной не оформить.
  await hook({id:'evt_o1',type:'customer.subscription.updated',data:{object:{...sub,id:'sub_1',customer:'cus_1',metadata:{account_id:'owner-test'},cancel_at_period_end:true}}});
  const mine=await own();assert.deepEqual([mine.active,mine.renews,mine.ending,mine.manageable],[true,false,true,true]);
  assert.equal((await call('/api/premium/checkout',{accountId:me.accountId,plan:'month'})).status,422);
  await hook({id:'evt_m4',type:'customer.subscription.deleted',data:{object:{...sub,status:'canceled'}}});
  assert.equal(await premium(),false);
  await hook({id:'evt_m5',type:'checkout.session.completed',data:{object:{mode:'subscription',subscription:'sub_2',customer:'cus_2',client_reference_id:buyer}}});
  assert.equal(await premium(),true,'новая покупка');
}
console.log('premium ok');
