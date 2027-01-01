// ---------- Seele Premium ----------
// Payments go through Stripe Checkout (optionally with Managed Payments: Stripe is the merchant of record
// and handles VAT). The webhook below is the «bot»: Stripe calls it after a purchase, renewal or cancellation,
// and it switches Premium on or off for the account. The admin can also grant Premium by hand.
const premiumPlans={month:{label:'Месяц',env:'STRIPE_PRICE_MONTH'},year:{label:'Год',env:'STRIPE_PRICE_YEAR'}};
const premiumGrace=36*60*60*1000; // renewals can arrive a little late
const stripeVersion='2026-04-22.dahlia';

async function premiumState(db,accountId) {
  const row=await Promise.resolve().then(()=>db.prepare('SELECT until_at,bulk_until_at,gift_until_at,plan,source,status,stripe_subscription FROM volna_premium WHERE account_id=?').bind(accountId).first()).catch(()=>null);
  // gift_until_at — подарок от друга. Он лежит отдельно, чтобы его не затирали сообщения Stripe о подписке.
  const ownUntil=row?.until_at||0, giftUntil=row?.gift_until_at||0, individualUntil=Math.max(ownUntil,giftUntil), bulkUntil=row?.bulk_until_at||0;
  const now=Date.now(), bulkOnly=bulkUntil>now && individualUntil+premiumGrace<=now;
  return {active:bulkUntil>now || individualUntil+premiumGrace>now,personal:individualUntil+premiumGrace>now,until:Math.max(individualUntil,bulkUntil),
    plan:bulkOnly||giftUntil>ownUntil?'gift':row?.plan||null,source:bulkOnly||giftUntil>ownUntil?'admin':row?.source||null,
    renews:row?.status==='active'||row?.status==='trialing',
    // Отменена, но оплаченный срок ещё идёт: списаний больше не будет.
    ending:row?.status==='ending' && ownUntil+premiumGrace>now,manageable:!!row?.stripe_subscription};
}
// account ids with active Premium, for badges in lists
async function premiumSet(db,accountIds) {
  const ids=[...new Set(accountIds.filter(Boolean))].slice(0,200);
  if(!ids.length)return new Set();
  const now=Date.now();
  const rows=await Promise.resolve().then(()=>db.prepare('SELECT account_id FROM volna_premium WHERE (max(until_at,gift_until_at)>? OR bulk_until_at>?) AND account_id IN ('+ids.map(()=>'?').join(',')+')')
    .bind(now-premiumGrace,now,...ids).all()).catch(()=>({results:[]}));
  return new Set((rows.results||[]).map(row=>row.account_id));
}

function premiumConfig(env) {
  return {
    ready:!!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_MONTH && env.STRIPE_PRICE_YEAR),
    prices:{month:{amount:200,currency:'usd'},year:{amount:2000,currency:'usd',saving:17}}
  };
}

async function stripeRequest(env,method,path,form) {
  const headers={Authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Stripe-Version':stripeVersion};
  let body;
  if(form) {
    headers['Content-Type']='application/x-www-form-urlencoded';
    body=new URLSearchParams(form).toString();
  }
  const response=await fetch('https://api.stripe.com/v1'+path,{method,headers,body,signal:AbortSignal.timeout(15000)});
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw Object.assign(new Error(data?.error?.message||'stripe_error'),{stripe:data?.error});
  return data;
}

async function premiumCheckout(request,url,env,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input)return accessReply({error:'invalid_request'},400);
  if(input.accountId!==account.id)return accessReply({error:'account_changed'},409);
  const plan=premiumPlans[input.plan];
  if(!plan)return accessReply({error:'invalid_plan'},400);
  if(!premiumConfig(env).ready)return accessReply({error:'payments_not_configured'},503);
  const state=await premiumState(env.DB,account.id);
  if(state.active && (state.renews || state.ending))return accessReply({error:'already_subscribed'},422);
  const row=await Promise.resolve().then(()=>env.DB.prepare('SELECT stripe_customer FROM volna_premium WHERE account_id=?').bind(account.id).first()).catch(()=>null);
  const form={
    mode:'subscription',
    'line_items[0][price]':env[plan.env],
    'line_items[0][quantity]':'1',
    client_reference_id:account.id,
    'subscription_data[metadata][account_id]':account.id,
    'metadata[account_id]':account.id,
    success_url:url.origin+'/?premium=success',
    cancel_url:url.origin+'/?premium=cancel',
    allow_promotion_codes:'true'
  };
  if(env.STRIPE_MANAGED_PAYMENTS==='1')form['managed_payments[enabled]']='true';
  if(row?.stripe_customer)form.customer=row.stripe_customer;
  else if(account.email)form.customer_email=account.email;
  try {
    const session=await stripeRequest(env,'POST','/checkout/sessions',form);
    return accessReply({url:session.url});
  } catch(error) {
    return accessReply({error:'checkout_failed',message:String(error.message||'').slice(0,200)},502);
  }
}

async function premiumPortal(request,url,env,account) {
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input || input.accountId!==account.id)return accessReply({error:'invalid_request'},400);
  const row=await Promise.resolve().then(()=>env.DB.prepare('SELECT stripe_customer FROM volna_premium WHERE account_id=?').bind(account.id).first()).catch(()=>null);
  if(!row?.stripe_customer || !env.STRIPE_SECRET_KEY)return accessReply({error:'no_subscription'},404);
  try {
    const session=await stripeRequest(env,'POST','/billing_portal/sessions',{customer:row.stripe_customer,return_url:url.origin+'/'});
    return accessReply({url:session.url});
  } catch {
    return accessReply({error:'portal_failed'},502);
  }
}

// Stripe-Signature: t=<time>,v1=<hex hmac of "t.body">; 5 minutes tolerance.
async function verifyStripeSignature(secret,header,body,now=Date.now()) {
  if(!secret || !header)return false;
  const parts=header.split(',').map(part=>part.split('='));
  const time=Number(parts.find(([key])=>key==='t')?.[1]);
  const signatures=parts.filter(([key])=>key==='v1').map(([,value])=>value);
  if(!Number.isFinite(time) || !signatures.length || Math.abs(now/1000-time)>300)return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(time+'.'+body)));
  const expected=[...digest].map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return signatures.some(signature=>{
    if(signature.length!==expected.length)return false;
    let difference=0;
    for(let i=0;i<expected.length;i++)difference|=signature.charCodeAt(i)^expected.charCodeAt(i);
    return difference===0;
  });
}

const subscriptionEnd=subscription=>1000*(subscription?.current_period_end||
  Math.max(0,...(subscription?.items?.data||[]).map(item=>item.current_period_end||0)));
const subscriptionPlan=subscription=>subscription?.items?.data?.[0]?.price?.recurring?.interval==='year'?'year':'month';

// Номер аккаунта выглядит как member:…, поэтому двоеточие разрешено.
async function saveSubscription(db,accountId,subscription,customer) {
  if(!accountId || !/^[A-Za-z0-9_:-]{1,80}$/.test(accountId))return;
  const end=subscriptionEnd(subscription);
  const cancelled=subscription?.cancel_at_period_end===true || (subscription?.cancel_at>0 && 1000*subscription.cancel_at<=end+86400000);
  const status=cancelled && ['active','trialing'].includes(subscription?.status)?'ending':String(subscription?.status||'');
  const live=['active','trialing','past_due','ending'].includes(status);
  const until=live?subscriptionEnd(subscription):(status==='canceled'||status==='unpaid'||status==='incomplete_expired'
    ?Math.min(Date.now(),subscriptionEnd(subscription)||Date.now())-premiumGrace:subscriptionEnd(subscription));
  await db.prepare(
    'INSERT INTO volna_premium (account_id,until_at,plan,source,status,stripe_customer,stripe_subscription,updated_at) VALUES (?,?,?,?,?,?,?,?) '+
    'ON CONFLICT(account_id) DO UPDATE SET until_at=CASE WHEN volna_premium.source=\'admin\' AND volna_premium.until_at>excluded.until_at '+
    'THEN volna_premium.until_at ELSE excluded.until_at END,plan=excluded.plan,source=excluded.source,status=excluded.status,'+
    'stripe_customer=coalesce(excluded.stripe_customer,volna_premium.stripe_customer),stripe_subscription=excluded.stripe_subscription,updated_at=excluded.updated_at'
  ).bind(accountId,Math.max(0,until||0),subscriptionPlan(subscription),'stripe',status,customer||null,subscription?.id||null,Date.now()).run();
}

async function accountForSubscription(db,subscription) {
  const fromMetadata=subscription?.metadata?.account_id;
  if(fromMetadata)return fromMetadata;
  const row=await db.prepare('SELECT account_id FROM volna_premium WHERE stripe_subscription=?').bind(subscription?.id||'').first();
  return row?.account_id||null;
}

async function premiumWebhook(request,env) {
  if(request.method!=='POST')return new Response('Method not allowed',{status:405});
  const body=await request.text();
  if(body.length>512*1024)return new Response('Too large',{status:413});
  if(!await verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET,request.headers.get('Stripe-Signature'),body))
    return new Response('Bad signature',{status:400});
  let event;
  try {event=JSON.parse(body);} catch {return new Response('Bad JSON',{status:400});}
  if(!event?.id || !event.type)return new Response('Bad event',{status:400});
  const seen=await env.DB.prepare('INSERT INTO volna_premium_events (id,received_at) VALUES (?,?) ON CONFLICT(id) DO NOTHING')
    .bind(String(event.id).slice(0,100),Date.now()).run();
  if((seen?.meta?.changes??seen?.changes)===0)return Response.json({received:true,duplicate:true});
  const object=event.data?.object||{};
  try {
    if(event.type==='checkout.session.completed' && object.mode==='subscription' && object.subscription) {
      const subscription=await stripeRequest(env,'GET','/subscriptions/'+encodeURIComponent(object.subscription));
      const accountId=object.client_reference_id||object.metadata?.account_id||subscription.metadata?.account_id;
      await saveSubscription(env.DB,accountId,subscription,object.customer);
    } else if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) {
      await applyPurchase(env,object);
    } else if(event.type.startsWith('customer.subscription.')) {
      await saveSubscription(env.DB,await accountForSubscription(env.DB,object),object,object.customer);
    } else if(event.type==='invoice.paid' || event.type==='invoice.payment_succeeded') {
      const id=object.subscription||object.parent?.subscription_details?.subscription;
      if(id) {
        const subscription=await stripeRequest(env,'GET','/subscriptions/'+encodeURIComponent(id));
        await saveSubscription(env.DB,await accountForSubscription(env.DB,subscription),subscription,object.customer);
      }
    }
  } catch(error) {
    // let Stripe retry later
    await Promise.resolve().then(()=>env.DB.prepare('DELETE FROM volna_premium_events WHERE id=?').bind(String(event.id).slice(0,100)).run()).catch(()=>{});
    return new Response('Retry',{status:500});
  }
  await Promise.resolve().then(()=>env.DB.prepare('DELETE FROM volna_premium_events WHERE received_at<?').bind(Date.now()-30*86400000).run()).catch(()=>{});
  return Response.json({received:true});
}

async function premiumStatus(request,env,account) {
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const state=await premiumState(env.DB,account.id);
  return accessReply({...state,uploads:!!account.admin || state.personal,...premiumConfig(env)});
}

// Admin: give or take Premium by @nickname or profile key (days > 0 adds time, days = 0 removes it).
async function premiumGrant(request,url,env,account) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input || input.accountId!==account.id)return accessReply({error:'invalid_request'},400);
  const days=Number(input.days);
  if(!Number.isInteger(days) || days<0 || days>3660)return accessReply({error:'invalid_days'},400);
  const target=await findPerson(env,input.person);
  if(!target)return accessReply({error:'not_found'},404);
  const state=await premiumState(env.DB,target.account_id);
  const until=days?Math.max(Date.now(),state.until)+days*86400000:0;
  await env.DB.prepare(
    'INSERT INTO volna_premium (account_id,until_at,plan,source,status,updated_at) VALUES (?,?,?,?,?,?) '+
    'ON CONFLICT(account_id) DO UPDATE SET until_at=excluded.until_at,source=CASE WHEN excluded.until_at=0 THEN volna_premium.source ELSE \'admin\' END,'+
    'plan=CASE WHEN excluded.until_at=0 THEN volna_premium.plan ELSE \'gift\' END,'+
    'bulk_until_at=CASE WHEN excluded.until_at=0 THEN 0 ELSE volna_premium.bulk_until_at END,'+
    'gift_until_at=CASE WHEN excluded.until_at=0 THEN 0 ELSE volna_premium.gift_until_at END,updated_at=excluded.updated_at'
  ).bind(target.account_id,until,'gift','admin','gift',Date.now()).run();
  return accessReply({ok:true,until,nickname:target.nickname});
}

async function premiumGrantAll(request,url,env,account) {
  if(!account?.admin || account.id!==env.VOLNA_OWNER_ID)return accessReply({error:'forbidden'},403);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input)return accessReply({error:'invalid_request'},400);
  const {days}=input;
  if(!Number.isInteger(days) || days<1 || days>3650)return accessReply({error:'invalid_days'},400);
  const now=Date.now(), until=now+days*86400000;
  const result=await env.DB.prepare(
    'INSERT INTO volna_premium (account_id,bulk_until_at,updated_at) '+
    'SELECT active.id,?,? FROM (SELECT id FROM volna_members WHERE disabled_at IS NULL '+
    'UNION SELECT ?) active WHERE true '+
    'ON CONFLICT(account_id) DO UPDATE SET bulk_until_at=excluded.bulk_until_at '+
    'WHERE excluded.bulk_until_at>volna_premium.bulk_until_at'
  ).bind(until,now,account.id).run();
  return accessReply({until,count:Number(result.meta?.changes ?? result.changes ?? 0)});
}

// Admin: everyone with active Premium.
async function premiumList(request,env,account) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='GET')return accessReply({error:'method_not_allowed'},405);
  const now=Date.now();
  const rows=await env.DB.prepare(
    'SELECT p.account_id,max(p.until_at,p.bulk_until_at,p.gift_until_at) AS until_at,'+
    'CASE WHEN p.bulk_until_at>max(p.until_at,p.gift_until_at) AND p.bulk_until_at>? THEN \'bulk\' WHEN p.gift_until_at>p.until_at THEN \'admin\' ELSE p.source END AS source,p.plan,p.status,l.nickname,l.handle FROM volna_premium p '+
    'LEFT JOIN volna_listener_profiles l ON l.account_id=p.account_id '+
    'WHERE max(p.until_at,p.gift_until_at)>? OR p.bulk_until_at>? ORDER BY until_at DESC LIMIT 300'
  ).bind(now,now-premiumGrace,now).all();
  const people=await Promise.all((rows.results||[]).map(async row=>({
    key:row.handle||await personRef(row.account_id),handle:row.handle||'',nickname:row.nickname||row.handle||'Без имени',
    until:row.until_at,source:row.source,plan:row.plan,renews:row.status==='active'||row.status==='trialing',self:row.account_id===account.id
  })));
  return accessReply({people});
}

// Someone visible by @nickname or profile key.
async function findPerson(env,person) {
  const key=String(person||'').trim().toLowerCase().replace(/^@/,'');
  if(!key)return null;
  const owner=env.VOLNA_OWNER_ID||'';
  const id=/^member:[0-9a-f-]{36}$/.test(key)?key:await personAccount(env.DB,key,owner);
  if(!id)return null;
  return listenerView(env.DB).prepare(
    'SELECT a.id AS account_id,p.handle,coalesce(p.nickname,a.name,?) AS nickname FROM (SELECT id,name FROM volna_members WHERE id=? AND disabled_at IS NULL '+
    'UNION SELECT ?,NULL WHERE ?=? AND NOT EXISTS (SELECT 1 FROM volna_members WHERE id=?)) a LEFT JOIN volna_listener_profiles p ON p.account_id=a.id'
  ).bind('Владелец',id,id,id,owner,id).first();
}

// Админ-панель: поиск людей по никнейму, @юзернейму, имени и почте. Без запроса — последние зарегистрированные.
const memberSearchLimit=50;
async function searchMembers(url,db,account) {
  const query=(url.searchParams.get('q')||'').trim().toLowerCase().slice(0,100), view=listenerView(db), now=Date.now();
  const handleOnly=query.startsWith('@'), needle=query.replace(/^@/,'');
  const all=(await view.prepare('SELECT m.id,m.name,m.email,p.handle,p.nickname FROM volna_members m '+
    "LEFT JOIN volna_listener_profiles p ON p.account_id=m.id WHERE m.id GLOB 'member:*' ORDER BY m.created_at DESC,m.id"+(needle?'':' LIMIT '+memberSearchLimit)).bind().all()).results||[];
  // Регистр кириллицы SQLite не понимает, поэтому сравниваем здесь. Сначала точные совпадения, потом начало слова.
  const rank=row=>Math.min(...(handleOnly?[row.handle]:[row.handle,row.email,row.nickname,row.name]).map(value=>{
    const text=String(value||'').toLowerCase();
    return text===needle?0:text.startsWith(needle)?1:text.includes(needle)?2:3;
  }));
  const found=needle?all.map(row=>[rank(row),row.id]).filter(([place])=>place<3).sort((a,b)=>a[0]-b[0]):all.map(row=>[0,row.id]);
  const ids=found.slice(0,memberSearchLimit).map(([,id])=>id);
  const rows=ids.length?(await view.prepare(
    'SELECT m.id,m.name,m.email,m.disabled_at AS disabledAt,m.last_login_at AS lastLoginAt,p.handle,p.nickname,coalesce(p.listening_ms,0) AS listeningMs,'+
    '(SELECT count(*) FROM volna_sessions s WHERE s.account_id=m.id AND s.expires_at>?) AS sessions,'+
    'max(coalesce(v.until_at,0),coalesce(v.gift_until_at,0)) AS until,coalesce(v.bulk_until_at,0) AS bulk,v.source,v.status,v.stripe_subscription IS NOT NULL AS subscribed '+
    'FROM volna_members m LEFT JOIN volna_listener_profiles p ON p.account_id=m.id LEFT JOIN volna_premium v ON v.account_id=m.id '+
    'WHERE m.id IN (SELECT value FROM json_each(?))'
  ).bind(now,JSON.stringify(ids)).all()).results||[]:[];
  const byId=new Map(rows.map(row=>[row.id,row]));
  return accessReply({accountId:account.id,found:needle?found.length:null,members:ids.flatMap(id=>{
    const row=byId.get(id);
    if(!row)return [];
    const {until,bulk,source,status,subscribed,...member}=row;
    return [{...member,premium:until+premiumGrace>now || bulk>now,premiumUntil:Math.max(until,bulk),
      // Оплаченная подписка продолжит списывать деньги, даже если забрать Premium здесь.
      paying:subscribed===1 && ['active','trialing','past_due'].includes(status)}];
  })});
}

// Забрать часы: сначала подаренные, потом самые свежие дни. Так меняются и общий счёт, и неделя, и таблица лидеров.
async function takeListening(db,accountId,amount) {
  const profile=await db.prepare('SELECT listening_ms FROM volna_listener_profiles WHERE account_id=?').bind(accountId).first();
  const taken=Math.min(amount,profile?.listening_ms||0);
  let left=taken;
  if(left<=0)return 0;
  const {results}=await db.prepare('SELECT day,listening_ms FROM volna_listening_days WHERE account_id=? AND listening_ms>0 ORDER BY day<0 DESC,day DESC').bind(accountId).all();
  const changes=[db.prepare('UPDATE volna_listener_profiles SET listening_ms=max(0,listening_ms-?),repeat_ms=min(repeat_ms,max(0,listening_ms-?)) WHERE account_id=?').bind(left,left,accountId)], weeks=new Map();
  for(const row of results) {
    if(left<=0)break;
    const cut=Math.min(left,row.listening_ms);
    left-=cut;
    changes.push(db.prepare('UPDATE volna_listening_days SET listening_ms=max(0,listening_ms-?) WHERE account_id=? AND day=?').bind(cut,accountId,row.day));
    if(row.day>=0) {
      const week=Math.floor((row.day+3)/7);
      weeks.set(week,(weeks.get(week)||0)+cut);
    }
  }
  for(const [week,cut] of weeks)changes.push(db.prepare('UPDATE volna_listening_weeks SET listening_ms=max(0,listening_ms-?),repeat_ms=min(repeat_ms,max(0,listening_ms-?)) WHERE account_id=? AND week=?').bind(cut,cut,accountId,week));
  await db.batch(changes);
  return taken;
}

// Admin: add (or take away, with a negative number) listening hours. Never goes below zero.
async function listeningGrant(request,url,env,account) {
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const input=await accessInput(request,url);
  if(!input || input.accountId!==account.id)return accessReply({error:'invalid_request'},400);
  const hours=Number(input.hours);
  if(!Number.isFinite(hours) || hours===0 || Math.abs(hours)>100000)return accessReply({error:'invalid_hours'},400);
  // Причину человек увидит в окне «У тебя забрали часы».
  if(input.reason!==undefined && typeof input.reason!=='string')return accessReply({error:'invalid_request'},400);
  const reason=(input.reason||'').replace(/\s+/g,' ').trim().slice(0,300);
  const target=await findPerson(env,input.person);
  if(!target)return accessReply({error:'not_found'},404);
  const delta=Math.round(hours*3600000);
  if(delta<0) {
    const taken=await takeListening(env.DB,target.account_id,-delta);
    if(taken>=60000)await env.DB.prepare("UPDATE volna_listener_profiles SET hours_notice=json_insert(hours_notice,'$[#]',json(?)) WHERE account_id=?")
      .bind(JSON.stringify({at:Date.now(),ms:taken,reason}),target.account_id).run();
  }
  else await env.DB.batch([
    env.DB.prepare('INSERT INTO volna_listener_profiles(account_id,listening_ms) VALUES (?,?) '+
      'ON CONFLICT(account_id) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms').bind(target.account_id,delta),
    env.DB.prepare('INSERT INTO volna_listening_days(account_id,day,listening_ms) VALUES (?,?,?) '+
      'ON CONFLICT(account_id,day) DO UPDATE SET listening_ms=listening_ms+excluded.listening_ms').bind(target.account_id,-new Date().getUTCFullYear(),delta)
  ]);
  peopleCache=null;
  const row=await env.DB.prepare('SELECT listening_ms FROM volna_listener_profiles WHERE account_id=?').bind(target.account_id).first();
  return accessReply({ok:true,nickname:target.nickname,listeningMs:row?.listening_ms||0});
}
