// Разовые покупки: подарок Premium другу, сезонные наборы, поддержка Seele и статистика автора.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {previewDatabase} from '../preview.mjs';
import worker from '../dist/server/index.js';
const secret='whsec_test_secret', origin='https://ongaku.test', day=86400000;
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test',STRIPE_SECRET_KEY:'sk_test_x',STRIPE_WEBHOOK_SECRET:secret,
  STRIPE_PRICE_MONTH:'price_month',STRIPE_PRICE_YEAR:'price_year',STRIPE_MANAGED_PAYMENTS:'1'};
const sql=(text,...values)=>env.DB.prepare(text).bind(...values);
const sessions=new Map();
let form, number=0;
globalThis.fetch=async(input,init={})=>{
  const path=new URL(String(input)).pathname;
  if(path==='/v1/checkout/sessions') {
    form=new URLSearchParams(String(init.body));
    const id='cs_test_'+ ++number;
    sessions.set(id,{id,mode:'payment',payment_status:'unpaid',status:'open'});
    return Response.json({id,url:'https://checkout.stripe.com/c/pay/'+id});
  }
  const session=sessions.get(path.split('/').at(-1));
  return session?Response.json(session):new Response('{}',{status:404});
};
// Вход обычного человека — по сеансу, владельца — как в остальных тестах.
const people={owner:{'oai-authenticated-user-id':'owner-test'}};
async function member(handle,nickname) {
  const id='member:'+crypto.randomUUID(), token=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
  await sql('INSERT INTO volna_members (id,name,created_at) VALUES (?,?,?)',id,nickname,Date.now()).run();
  await sql('INSERT INTO volna_listener_profiles (account_id,nickname,handle) VALUES (?,?,?)',id,nickname,handle).run();
  await sql('INSERT INTO volna_sessions (token_digest,account_id,expires_at) VALUES (?,?,?)',hash,id,Date.now()+day).run();
  people[handle]={Cookie:SESSION+'='+token};
  return id;
}
const SESSION='__Host-volna_session';
const call=async(user,path,body)=>{
  const response=await worker.fetch(new Request(origin+path,body?{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,...people[user]},body:JSON.stringify(body)}:{headers:people[user]}),env);
  return {status:response.status,...await response.json().catch(()=>({}))};
};
const hook=(event)=>{
  const body=JSON.stringify(event), time=Math.floor(Date.now()/1000);
  return worker.fetch(new Request(origin+'/api/premium/webhook',{method:'POST',headers:{'Stripe-Signature':'t='+time+',v1='+createHmac('sha256',secret).update(time+'.'+body).digest('hex')},body}),env);
};
const ids={anna:await member('anna','Аня'),boris:await member('boris','Боря')};
const buy=(user,body)=>call(user,'/api/shop/checkout',{accountId:ids[user],...body});
const pay=id=>{Object.assign(sessions.get(id),{payment_status:'paid',status:'complete'});return sessions.get(id);};
const last=()=>'cs_test_'+number;

// Подарок: сначала отказы.
assert.equal((await call('anna','/api/profile')).accountId,ids.anna,'вход работает');
assert.equal((await buy('anna',{kind:'gift',person:'@nobody',plan:'month'})).status,404);
assert.equal((await buy('anna',{kind:'gift',person:'@anna',plan:'month'})).error,'gift_self');
assert.equal((await buy('anna',{kind:'gift',person:'@boris',plan:'forever'})).error,'invalid_plan');
assert.equal((await call('boris','/api/shop/checkout',{accountId:ids.anna,kind:'support',amount:500})).status,409,'чужой аккаунт');
await sql('INSERT INTO seele_blocks (blocker,blocked,created) VALUES (?,?,?)',ids.boris,ids.anna,Date.now()).run();
assert.equal((await buy('anna',{kind:'gift',person:'@boris',plan:'month'})).status,404,'заблокировал');
await sql('DELETE FROM seele_blocks').run();
let order=await buy('anna',{kind:'gift',person:'@boris',plan:'month'});
assert.equal(order.url,'https://checkout.stripe.com/c/pay/'+last());
assert.equal(form.get('mode'),'payment');assert.equal(form.get('line_items[0][price_data][unit_amount]'),'200');
assert.equal(form.get('managed_payments[enabled]'),'true');assert.equal(form.has('payment_method_types[0]'),false);
assert.ok(form.get('success_url').endsWith('session_id={CHECKOUT_SESSION_ID}'));
// Не оплачено — ничего не выдаётся, даже если попросить.
assert.equal((await call('anna','/api/shop/confirm',{accountId:ids.anna,session:last()})).paid,false);
await hook({id:'evt_unpaid',type:'checkout.session.completed',data:{object:sessions.get(last())}});
assert.equal((await call('boris','/api/premium')).active,false);
assert.equal((await call('boris','/api/shop/confirm',{accountId:ids.boris,session:last()})).status,404,'чужой заказ');
// Оплачено: вебхук, повтор вебхука и возврат на сайт выдают подарок один раз.
pay(last());
for(const id of ['evt_g1','evt_g2'])assert.equal((await hook({id,type:'checkout.session.completed',data:{object:sessions.get(last())}})).status,200);
assert.deepEqual(await call('anna','/api/shop/confirm',{accountId:ids.anna,session:last()}),{status:200,paid:true,kind:'gift',item:'month',gift:true,friend:'Боря'});
let boris=await call('boris','/api/premium');
assert.equal(boris.active,true);assert.equal(boris.uploads,true);assert.equal(boris.source,'admin');
assert.ok(Math.abs(boris.until-Date.now()-30*day)<5000,'ровно месяц');
assert.equal((await call('anna','/api/premium')).active,false);
assert.equal((await call('owner','/api/people/boris')).premium,true);
assert.ok((await call('owner','/api/premium/list')).people.some(person=>person.handle==='boris'&&person.source==='admin'));
// Друг видит, кто подарил; после просмотра окно больше не приходит.
let gift=(await call('boris','/api/profile?summary=1')).giftNotice;
assert.equal(gift.length,1);assert.equal(gift[0].from,'Аня');assert.equal(gift[0].plan,'month');
await call('boris','/api/listening',{accountId:ids.boris,giftSeen:gift[0].at});
assert.deepEqual((await call('boris','/api/profile?summary=1')).giftNotice,[]);
// Второй подарок прибавляется, а подписка через Stripe его не затирает.
await buy('anna',{kind:'gift',person:'boris',plan:'year'});pay(last());
assert.equal((await call('anna','/api/shop/confirm',{accountId:ids.anna,session:last()})).paid,true,'возврат раньше вебхука');
assert.ok(Math.abs((await call('boris','/api/premium')).until-Date.now()-395*day)<5000);
const subscription={id:'sub_b',status:'canceled',metadata:{account_id:ids.boris},items:{data:[{current_period_end:Math.floor(Date.now()/1000),price:{recurring:{interval:'month'}}}]}};
await hook({id:'evt_s1',type:'customer.subscription.deleted',data:{object:subscription}});
assert.equal((await call('boris','/api/premium')).active,true,'подарок остался');
await hook({id:'evt_s2',type:'customer.subscription.updated',data:{object:{...subscription,status:'active',items:{data:[{current_period_end:Math.floor(Date.now()/1000)+30*86400,price:{recurring:{interval:'month'}}}]}}}});
assert.equal((await buy('anna',{kind:'gift',person:'boris',plan:'month'})).error,'gift_subscribed');
// Владелец может забрать и подарок.
assert.equal((await call('owner','/api/premium/grant',{accountId:'owner-test',person:'boris',days:0})).status,200);
assert.equal((await call('boris','/api/premium')).active,false);

// Сезонные наборы: продаются только в сезон, видны без Premium, Premium их не даёт.
const realNow=Date.now, at=date=>{Date.now=()=>Date.parse(date+'T12:00:00Z');};
const sale=async date=>{at(date);const sets=(await call('owner','/api/shop')).sets;Date.now=realNow;return sets.filter(set=>set.onSale).map(set=>set.id);};
assert.deepEqual(await sale('2027-01-31'),['newyear']);assert.deepEqual(await sale('2027-02-01'),['valentine']);
assert.deepEqual(await sale('2027-02-21'),[]);assert.deepEqual(await sale('2027-10-31'),['halloween']);assert.deepEqual(await sale('2026-12-01'),['newyear']);
const season=Date.now;
const day0=Date.parse('2027-01-10T12:00:00Z'), shift=day0-realNow();
Date.now=()=>realNow()+shift;
await sql('UPDATE volna_sessions SET expires_at=?',Date.now()+day).run();
assert.equal((await buy('anna',{kind:'season',item:'halloween'})).error,'not_on_sale');
assert.equal((await buy('anna',{kind:'season',item:'constructor'})).error,'invalid_item');
await call('anna','/api/profile',{accountId:ids.anna,nickname:'Аня',season:{effect:'newyear',ring:'newyear'}});
assert.deepEqual((await call('anna','/api/profile')).season,{effect:'',ring:'',colors:''},'некупленное не надеть');
await buy('anna',{kind:'season',item:'newyear'});
assert.equal(form.get('line_items[0][price_data][unit_amount]'),'100');
await hook({id:'evt_n1',type:'checkout.session.completed',data:{object:pay(last())}});
let anna=await call('anna','/api/profile');
assert.equal(anna.premium,false);assert.deepEqual(anna.sets,['newyear']);assert.deepEqual(anna.season,{effect:'newyear',ring:'newyear',colors:'newyear'});
assert.deepEqual((await call('boris','/api/people/anna')).season,{effect:'newyear',ring:'newyear',colors:'newyear'});
assert.equal((await call('boris','/api/people/anna')).sets,undefined,'чужие покупки не видны');
assert.deepEqual((await call('boris','/api/people?q=anna')).people[0].season,{effect:'newyear',ring:'newyear',colors:'newyear'});
assert.equal((await buy('anna',{kind:'season',item:'newyear'})).error,'already_owned');
await call('anna','/api/profile',{accountId:ids.anna,nickname:'Аня',season:{effect:'',ring:'newyear'}});
assert.deepEqual((await call('anna','/api/profile')).season,{effect:'',ring:'newyear',colors:'newyear'});
assert.deepEqual((await call('boris','/api/profile')).sets,[]);
// Набор в подарок: те же отказы, что и у Premium; сам не надевается, друг видит, кто подарил.
const present=(user,person,item='newyear')=>buy(user,{kind:'season',item,person});
assert.equal((await present('anna','@nobody')).status,404);assert.equal((await present('anna','@anna')).error,'gift_self');
assert.equal((await present('anna','')).status,404);assert.equal((await present('boris','@anna')).error,'gift_owned');
assert.equal((await present('anna','@boris','halloween')).error,'not_on_sale');
await sql('INSERT INTO seele_blocks (blocker,blocked,created) VALUES (?,?,?)',ids.boris,ids.anna,Date.now()).run();
assert.equal((await present('anna','@boris')).status,404);await sql('DELETE FROM seele_blocks').run();
await present('anna','@boris');
assert.equal(form.get('line_items[0][price_data][unit_amount]'),'100');
assert.deepEqual((await call('boris','/api/profile')).sets,[],'до оплаты ничего нет');
pay(last());
for(const id of ['evt_ng1','evt_ng2'])await hook({id,type:'checkout.session.completed',data:{object:sessions.get(last())}});
assert.deepEqual(await call('anna','/api/shop/confirm',{accountId:ids.anna,session:last()}),{status:200,paid:true,kind:'season',item:'newyear',gift:true,friend:'Боря'});
let lucky=await call('boris','/api/profile');
assert.deepEqual(lucky.sets,['newyear']);assert.deepEqual(lucky.season,{effect:'',ring:'',colors:''});
assert.deepEqual(lucky.giftNotice.filter(item=>item.set).map(({set,from})=>[set,from]),[['newyear','Аня']],'повтор не дублирует');
assert.deepEqual((await call('anna','/api/profile')).season,{effect:'',ring:'newyear',colors:'newyear'},'у дарителя ничего не изменилось');
await call('boris','/api/profile',{accountId:ids.boris,nickname:'Боря',season:{effect:'newyear',ring:'newyear'}});
assert.deepEqual((await call('boris','/api/profile')).season,{effect:'newyear',ring:'newyear',colors:''});
// Цвета набора надеваются и снимаются отдельно.
for(const colors of ['newyear','halloween','']) {
  await call('boris','/api/profile',{accountId:ids.boris,nickname:'Боря',season:{effect:'',ring:'newyear',colors}});
  assert.deepEqual((await call('anna','/api/people/boris')).season,{effect:'',ring:'newyear',colors:colors==='newyear'?colors:''});
}
await call('boris','/api/listening',{accountId:ids.boris,giftSeen:lucky.giftNotice.at(-1).at});
await sql('DELETE FROM seele_seasonal WHERE account_id=?',ids.boris).run();
// Магазин для владельца такой же, как для всех: те же цены и сезон.
for(const person of [{},{person:'boris'}]) {
  assert.equal((await call('owner','/api/shop/checkout',{accountId:'owner-test',kind:'season',item:'halloween',...person})).error,'not_on_sale');
  assert.ok((await call('owner','/api/shop/checkout',{accountId:'owner-test',kind:'season',item:'newyear',...person})).url);
  assert.equal(form.get('line_items[0][price_data][unit_amount]'),'100');
}
assert.deepEqual((await call('boris','/api/profile')).sets,[]);assert.deepEqual((await call('owner','/api/profile')).sets,[]);
// Бесплатно владелец выдаёт набор в блоке «Значки»: себе и другим, в любое время.
await call('owner','/api/profile',{accountId:'owner-test',nickname:'Владелец',handle:'boss'});
assert.equal((await call('owner','/api/shop/grant',{accountId:'owner-test',person:'boss',item:'halloween',granted:true})).ok,true);
assert.deepEqual((await call('owner','/api/profile')).season,{effect:'halloween',ring:'halloween',colors:'halloween'});
assert.equal((await call('owner','/api/shop/grant',{accountId:'owner-test',person:'boris',item:'valentine',granted:true})).ok,true);
assert.deepEqual((await call('owner','/api/people/boris')).granted.sets,['valentine']);
await call('owner','/api/shop/grant',{accountId:'owner-test',person:'boris',item:'valentine',granted:false});
assert.deepEqual((await call('boris','/api/profile')).sets,[]);
assert.equal((await call('boris','/api/shop/grant',{accountId:ids.boris,person:'boris',item:'support',granted:true})).status,403);

// Поддержка: любая сумма в пределах, значок навсегда, его можно скрыть.
for(const amount of [99,50001,150.5,'500',null])assert.equal((await buy('boris',{kind:'support',amount})).error,'invalid_amount');
for(const amount of [700,350]) {
  await buy('boris',{kind:'support',amount});
  assert.equal(form.get('line_items[0][price_data][unit_amount]'),String(amount));
  await hook({id:'evt_p'+amount,type:'checkout.session.completed',data:{object:pay(last())}});
}
assert.equal((await sql('SELECT total FROM seele_supporters WHERE account_id=?',ids.boris).first()).total,1050);
assert.equal((await call('anna','/api/people/boris')).supporter,true);
assert.deepEqual((await call('boris','/api/privacy')).badges.map(item=>item.kind),['support']);
// Цвет значка: выбирает сам человек, видят все; у кого значка нет, тому красить нечего.
const paint=(user,supporterColor)=>call(user,'/api/profile',{accountId:ids[user],nickname:user,supporterColor});
assert.equal((await paint('boris','red')).status,400);assert.equal((await paint('boris',null)).status,400);
assert.equal((await paint('boris','#FF5C9A')).supporterColor,'#ff5c9a');
assert.equal((await call('anna','/api/people/boris')).supporterColor,'#ff5c9a');
assert.equal((await call('boris','/api/privacy')).badges[0].color,'#ff5c9a');
assert.equal((await paint('anna','#ff5c9a')).supporterColor,'');
assert.equal((await paint('boris','')).supporterColor,'');
await call('boris','/api/privacy',{accountId:ids.boris,badge:'support',shown:false});
assert.equal((await call('anna','/api/people/boris')).supporter,false);

// Вебхук не дошёл и человек не вернулся: оплату находит ежечасная проверка, брошенный заказ удаляется.
await buy('anna',{kind:'support',amount:100});const lost=last();pay(lost);
await buy('anna',{kind:'support',amount:100});sessions.get(last()).status='expired';
await sql('UPDATE seele_purchases SET created=? WHERE applied=0 AND account_id=?',Date.now()-3600000,ids.anna).run();
await worker.scheduled({},env);
assert.equal((await call('boris','/api/people/anna')).supporter,true);
assert.equal((await sql('SELECT count(*) AS n FROM seele_purchases WHERE id=?',last()).first()).n,0);
await worker.scheduled({},env);
assert.equal((await sql('SELECT total FROM seele_supporters WHERE account_id=?',ids.anna).first()).total,100,'повтор не удваивает');
// Без Managed Payments остаются только карты, без ключей оплаты нет.
env.STRIPE_MANAGED_PAYMENTS='';await buy('anna',{kind:'support',amount:100});
assert.equal(form.get('payment_method_types[0]'),'card');assert.equal(form.has('managed_payments[enabled]'),false);
env.STRIPE_SECRET_KEY='';assert.equal((await buy('anna',{kind:'support',amount:100})).status,503);

// Статистика автора.
assert.equal((await call('anna','/api/community/stats')).status,403);
await call('owner','/api/premium/grant',{accountId:'owner-test',person:'anna',days:7});
const upload=async(id,title,published=1)=>sql('INSERT INTO seele_uploads (id,owner,title,artist,terms,size,created,duration,published) VALUES (?,?,?,?,?,?,?,?,?)',id,ids.anna,title,'Аня',title,10,Date.now(),60,published).run();
const [one,two,hidden]=[1,2,3].map(()=>crypto.randomUUID());
await upload(one,'Первая');await upload(two,'Вторая');await upload(hidden,'Черновик',0);
const slot=Math.floor(Date.now()/1800000);
const played=(track,listener,when)=>sql('INSERT INTO seele_creator_plays (track,listener,slot,author) VALUES (?,?,?,?)',track,listener,when,ids.anna).run();
await played(one,'a',slot);await played(one,'b',slot);await played(one,'a',slot-48);await played(one,'c',slot-48*60);await played(two,'a',slot);await played(crypto.randomUUID(),'z',slot);
const stats=await call('anna','/api/community/stats');
assert.deepEqual(stats.total,{plays:5,listeners:3});assert.deepEqual(stats.recent,{plays:4,listeners:2});
assert.deepEqual(stats.tracks.map(({title,plays,listeners,recent})=>[title,plays,listeners,recent]),[['Первая',4,3,3],['Вторая',1,1,1]]);
assert.equal(stats.days.length,30);assert.deepEqual(stats.days.slice(-2).map(item=>item.plays),[1,3]);
Date.now=season;
console.log('shop ok');
