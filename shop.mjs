// ---------- Разовые покупки ----------
// Подарок другу (Premium или набор), сезонные наборы (рамка и эффект, не входят в Premium) и поддержка Seele.
// Покупка записывается до оплаты, а выдаётся один раз: её может подтвердить вебхук, возврат со страницы оплаты
// или ежечасная проверка — что придёт первым.
const shopDay=86400000;
// Даты — месяц и день по UTC включительно. Новогодний набор продаётся через границу года.
const seasonSets={
  newyear:{price:100,from:[12,1],to:[1,31],name:'Новогодний набор Seele'},
  valentine:{price:100,from:[2,1],to:[2,20],name:'Набор Seele ко Дню влюблённых'},
  halloween:{price:100,from:[10,1],to:[11,2],name:'Набор Seele на Хэллоуин'}
};
const giftPlans={month:{price:200,days:30,name:'Seele Premium в подарок, 1 месяц'},year:{price:2000,days:365,name:'Seele Premium в подарок, 1 год'}};
const supportLimits={min:100,max:50000};
const dayOfYear=([month,day])=>month*100+day;
function onSale({from,to},now=Date.now()) {
  const date=new Date(now), today=dayOfYear([date.getUTCMonth()+1,date.getUTCDate()]), start=dayOfYear(from), end=dayOfYear(to);
  return start<=end?today>=start && today<=end:today>=start || today<=end;
}
const shopReady=env=>!!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);

// Купленное для списков людей: id → значок поддержки, наборы и то, что из них надето.
async function shopExtras(db,ids) {
  const {results}=await db.prepare("SELECT account_id,'' AS item,0 AS effect,0 AS ring,0 AS colors,color FROM seele_supporters WHERE account_id IN (SELECT value FROM json_each(?1)) "+
    'UNION ALL SELECT account_id,item,effect,ring,colors,NULL FROM seele_seasonal WHERE account_id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all();
  const people=new Map();
  for(const row of results) {
    const person=people.get(row.account_id)||{support:false,color:'',sets:[],season:{effect:'',ring:'',colors:''}};
    people.set(row.account_id,person);
    if(!row.item){person.support=true;person.color=row.color;continue;}
    person.sets.push(row.item);
    if(row.effect)person.season.effect=row.item;
    if(row.ring)person.season.ring=row.item;
    if(row.colors)person.season.colors=row.item;
  }
  return id=>people.get(id)||{support:false,color:'',sets:[],season:{effect:'',ring:'',colors:''}};
}
// Надеть или снять купленное. Чужой или некупленный набор просто ничего не изменит.
// Открытая у человека старая версия сайта про цвета не знает — тогда они остаются как были.
function wearSeason(db,accountId,{effect='',ring='',colors}) {
  return db.prepare('UPDATE seele_seasonal SET effect=(item=?),ring=(item=?),colors=CASE WHEN ? THEN (item=?) ELSE colors END WHERE account_id=?')
    .bind(String(effect||''),String(ring||''),colors===undefined?0:1,String(colors||''),accountId);
}

// Цвет значка поддержки: свой #rrggbb или пусто — обычный голубой.
const supportColor=value=>value==='' || typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value);
const paintSupport=(db,accountId,color)=>db.prepare('UPDATE seele_supporters SET color=? WHERE account_id=?').bind(color.toLowerCase(),accountId);

async function shopStatus(request,env,account) {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const extras=(await shopExtras(env.DB,[account.id]))(account.id);
  return accessReply({ready:shopReady(env) || !!account.admin,support:extras.support,limits:supportLimits,
    gifts:Object.fromEntries(Object.entries(giftPlans).map(([id,plan])=>[id,plan.price])),
    sets:Object.entries(seasonSets).map(([id,set])=>({id,price:set.price,from:set.from,to:set.to,onSale:onSale(set),owned:extras.sets.includes(id)}))});
}

// Кому подарок: не себе и не тому, кто тебя заблокировал.
async function giftTarget(env,account,person) {
  const target=await findPerson(env,person);
  if(!target || (await relationOf(env.DB,account.id,target.account_id)).blockedMe)return {response:accessReply({error:'not_found'},404)};
  return target.account_id===account.id?{response:accessReply({error:'gift_self'},422)}:{id:target.account_id};
}

async function shopCheckout(request,url,env,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input)return accessReply({error:'invalid_request'},400);
  if(input.accountId!==account.id)return accessReply({error:'account_changed'},409);
  const order={kind:input.kind,item:'',target:'',amount:0,name:''};
  if(input.kind==='gift') {
    const plan=Object.hasOwn(giftPlans,String(input.plan))?giftPlans[input.plan]:null;
    if(!plan)return accessReply({error:'invalid_plan'},400);
    const target=await giftTarget(env,account,input.person);
    if(target.response)return target.response;
    // У друга подписка, которая сама продлевается: подарок наложился бы на уже оплаченные дни.
    const state=await premiumState(env.DB,target.id);
    if(state.active && state.renews)return accessReply({error:'gift_subscribed'},422);
    Object.assign(order,{item:input.plan,target:target.id,amount:plan.price,name:plan.name});
  } else if(input.kind==='season') {
    const set=Object.hasOwn(seasonSets,String(input.item))?seasonSets[input.item]:null;
    if(!set)return accessReply({error:'invalid_item'},400);
    const gift=input.person!==undefined, target=gift?await giftTarget(env,account,input.person):{id:account.id};
    if(target.response)return target.response;
    if((await shopExtras(env.DB,[target.id]))(target.id).sets.includes(input.item))return accessReply({error:gift?'gift_owned':'already_owned'},422);
    // Владельцу сайта наборы ничего не стоят и доступны всегда.
    if(account.admin) {
      await env.DB.batch(gift?await giftSeason(env.DB,{account_id:account.id,target:target.id,item:input.item}):giveSeason(env.DB,account.id,input.item));
      return accessReply({given:true});
    }
    if(!onSale(set))return accessReply({error:'not_on_sale'},422);
    Object.assign(order,{item:input.item,target:gift?target.id:'',amount:set.price,name:set.name+(gift?' в подарок':'')});
  } else if(input.kind==='support') {
    if(!Number.isInteger(input.amount) || input.amount<supportLimits.min || input.amount>supportLimits.max)return accessReply({error:'invalid_amount'},400);
    Object.assign(order,{amount:input.amount,name:'Значок «Поддержал Seele»'});
  } else return accessReply({error:'invalid_request'},400);
  if(!shopReady(env))return accessReply({error:'payments_not_configured'},503);
  const now=Date.now();
  const recent=await env.DB.prepare('SELECT count(*) AS total FROM seele_purchases WHERE account_id=? AND created>?').bind(account.id,now-3600000).first();
  if(recent.total>=30)return accessReply({error:'too_many'},429);
  const form={
    mode:'payment',
    'line_items[0][quantity]':'1',
    'line_items[0][price_data][currency]':'usd',
    'line_items[0][price_data][unit_amount]':String(order.amount),
    'line_items[0][price_data][tax_behavior]':'inclusive',
    'line_items[0][price_data][product_data][name]':order.name,
    'line_items[0][price_data][product_data][tax_code]':'txcd_10103000',
    client_reference_id:account.id,
    'metadata[kind]':order.kind,
    success_url:url.origin+'/?shop='+order.kind+'&session_id={CHECKOUT_SESSION_ID}',
    cancel_url:url.origin+'/?shop=cancel'
  };
  if(env.STRIPE_MANAGED_PAYMENTS==='1')form['managed_payments[enabled]']='true';
  else form['payment_method_types[0]']='card';
  const row=await env.DB.prepare('SELECT stripe_customer FROM volna_premium WHERE account_id=?').bind(account.id).first();
  if(row?.stripe_customer)form.customer=row.stripe_customer;
  else if(account.email)form.customer_email=account.email;
  try {
    const session=await stripeRequest(env,'POST','/checkout/sessions',form);
    await env.DB.prepare('INSERT INTO seele_purchases (id,account_id,kind,item,target,amount,created) VALUES (?,?,?,?,?,?,?)')
      .bind(session.id,account.id,order.kind,order.item,order.target,order.amount,now).run();
    return accessReply({url:session.url});
  } catch(error) {
    return accessReply({error:'checkout_failed',message:String(error.message||'').slice(0,200)},502);
  }
}

// Набор сразу надевается. when — условие, при котором выдача вообще происходит (его дают покупки).
function giveSeason(db,accountId,item,when='1',...values) {
  return [
    db.prepare('UPDATE seele_seasonal SET effect=0,ring=0,colors=0 WHERE account_id=? AND '+when).bind(accountId,...values),
    db.prepare('INSERT INTO seele_seasonal (account_id,item,effect,ring,colors) SELECT ?,?,1,1,1 WHERE '+when+' ON CONFLICT(account_id,item) DO UPDATE SET effect=1,ring=1,colors=1').bind(accountId,item,...values)
  ];
}
function giveSupport(db,accountId,amount,when='1',...values) {
  return [db.prepare('INSERT INTO seele_supporters (account_id,total) SELECT ?,? WHERE '+when+' ON CONFLICT(account_id) DO UPDATE SET total=total+excluded.total').bind(accountId,amount,...values)];
}
// Окно «Тебе сделали подарок»: кто подарил и что.
async function giftMessage(db,order,present,when,...values) {
  const giver=await listenerView(db).prepare('SELECT coalesce(p.nickname,m.name) AS name,p.handle FROM (SELECT ? AS id) a LEFT JOIN volna_listener_profiles p ON p.account_id=a.id LEFT JOIN volna_members m ON m.id=a.id')
    .bind(order.account_id).first();
  const notice=JSON.stringify({at:Date.now(),...present,from:giver?.name||giver?.handle||'Слушатель Seele'});
  return db.prepare("INSERT INTO volna_listener_profiles (account_id,gift_notice) SELECT ?,json_array(json(?)) WHERE "+when+
    " ON CONFLICT(account_id) DO UPDATE SET gift_notice=json_insert(gift_notice,'$[#]',json(?))").bind(order.target,notice,...values,notice);
}
async function givePremium(db,order,when,...values) {
  const now=Date.now(), time=giftPlans[order.item].days*shopDay;
  return [
    db.prepare('INSERT INTO volna_premium (account_id,gift_until_at,updated_at) SELECT ?,?,? WHERE '+when+
      ' ON CONFLICT(account_id) DO UPDATE SET gift_until_at=max(?,until_at,bulk_until_at,gift_until_at)+?,updated_at=excluded.updated_at').bind(order.target,now+time,now,...values,now,time),
    await giftMessage(db,order,{plan:order.item},when,...values)
  ];
}
// Подаренный набор сам не надевается: чужой выбор не должен менять профиль друга. Надеть можно прямо из окна подарка.
async function giftSeason(db,order,when='1',...values) {
  return [
    db.prepare('INSERT INTO seele_seasonal (account_id,item) SELECT ?,? WHERE '+when+' ON CONFLICT DO NOTHING').bind(order.target,order.item,...values),
    await giftMessage(db,order,{set:order.item},when,...values)
  ];
}
// Выдать оплаченное. Всё одним пакетом: либо выдано и отмечено, либо ничего, поэтому повтор безопасен.
async function applyPurchase(env,session) {
  if(session?.mode!=='payment' || session.payment_status!=='paid')return null;
  const db=env.DB, order=await db.prepare('SELECT * FROM seele_purchases WHERE id=?').bind(String(session.id)).first();
  if(!order || order.applied)return order;
  const when='EXISTS (SELECT 1 FROM seele_purchases WHERE id=? AND applied=0)';
  const changes=order.kind==='gift'?await givePremium(db,order,when,order.id):
    order.kind==='season' && order.target?await giftSeason(db,order,when,order.id):
    order.kind==='season'?giveSeason(db,order.account_id,order.item,when,order.id):giveSupport(db,order.account_id,order.amount,when,order.id);
  await db.batch([...changes,db.prepare('UPDATE seele_purchases SET applied=1 WHERE id=?').bind(order.id)]);
  return order;
}
const checkoutSession=(env,id)=>stripeRequest(env,'GET','/checkout/sessions/'+encodeURIComponent(id));
// Человек вернулся со страницы оплаты: проверяем её сразу, не дожидаясь вебхука.
async function shopConfirm(request,url,env,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input || input.accountId!==account.id || !/^cs_[A-Za-z0-9_]{1,200}$/.test(input.session||''))return accessReply({error:'invalid_request'},400);
  const order=await env.DB.prepare('SELECT * FROM seele_purchases WHERE id=? AND account_id=?').bind(input.session,account.id).first();
  if(!order)return accessReply({error:'not_found'},404);
  let paid=order.applied===1;
  if(!paid) {
    try {paid=!!await applyPurchase(env,await checkoutSession(env,order.id));}
    catch {return accessReply({error:'unavailable'},502);}
  }
  const friend=order.target?await listenerView(env.DB).prepare('SELECT coalesce(nickname,handle) AS name FROM volna_listener_profiles WHERE account_id=?').bind(order.target).first():null;
  return accessReply({paid,kind:order.kind,item:order.item,...(order.target?{gift:true}:{}),...(friend?.name?{friend:friend.name}:{})});
}
// Раз в час: оплату, о которой Stripe не смог сообщить, находим сами. Брошенные заказы убираем.
async function recoverPurchases(env,now=Date.now()) {
  if(!shopReady(env))return;
  const {results}=await env.DB.prepare('SELECT id,created FROM seele_purchases WHERE applied=0 AND created<? ORDER BY created LIMIT 30').bind(now-1800000).all();
  for(const {id,created} of results) {
    const session=await checkoutSession(env,id).catch(()=>null);
    if(!session)continue;
    if(session.payment_status==='paid')await applyPurchase(env,session);
    // Отложенный платёж может дойти через несколько дней после закрытия страницы.
    else if(session.status==='expired' || created<now-14*shopDay)await env.DB.prepare('DELETE FROM seele_purchases WHERE id=? AND applied=0').bind(id).run();
  }
}
// Владелец: выдать или забрать набор и значок поддержки вручную (например, после оплаты через менеджера).
async function shopGrant(request,url,env,account) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input || input.accountId!==account.id || typeof input.granted!=='boolean' || !(input.item==='support' || Object.hasOwn(seasonSets,String(input.item))))
    return accessReply({error:'invalid_request'},400);
  const target=await findPerson(env,input.person);
  if(!target)return accessReply({error:'not_found'},404);
  const db=env.DB, id=target.account_id;
  await db.batch(input.item==='support'?
    input.granted?giveSupport(db,id,0):[db.prepare('DELETE FROM seele_supporters WHERE account_id=?').bind(id)]:
    input.granted?giveSeason(db,id,input.item):[db.prepare('DELETE FROM seele_seasonal WHERE account_id=? AND item=?').bind(id,input.item)]);
  return accessReply({ok:true});
}
