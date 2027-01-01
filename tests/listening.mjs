import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {chooseRecord,timedLyrics,wordTimes} from '../dist/lyrics.js';

const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner',VOLNA_INVITE_SECRET:'s'};
const call=(path,body)=>handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
  headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),env);

test('listening is counted once for the day, week, month and year',async()=>{
  const {accountId}=await (await call('/api/profile')).json();
  const now=Date.now();
  assert.equal((await call('/api/listening',{accountId,milliseconds:60000,endedAt:now-20000,offset:180})).status,200);
  assert.equal((await call('/api/listening',{accountId,milliseconds:60000,endedAt:now,offset:180})).status,200); // 40 с уже засчитаны
  const times=await (await call('/api/listening?offset=180')).json();
  assert.deepEqual(times,{day:80000,week:80000,month:80000,year:80000});
  assert.equal((await (await call('/api/profile')).json()).listeningMs,80000);

  const today=Math.floor((Date.now()+180*60000)/86400000);
  const add=(day,ms)=>env.DB.prepare('INSERT INTO volna_listening_days(account_id,day,listening_ms) VALUES (?,?,?)').bind(accountId,day,ms).run();
  await add(today-400,5000);
  const other=await (await call('/api/listening?offset=180')).json();
  assert.equal(other.year,80000);
  assert.equal((await call('/api/listening?offset=junk')).status,200);
});
test('hours given and taken by the owner change every counter',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, id='member:11111111-1111-4111-8111-111111111111', session=(path,body)=>handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own);
  const {accountId}=await (await session('/api/profile')).json();
  db.prepare('INSERT INTO volna_members (id,name,email,created_at) VALUES (?,?,?,?)').bind(id,'Иван','Ivan.Test@mail.test',1).run();
  db.prepare('INSERT INTO volna_listener_profiles (account_id,nickname,handle,listening_ms) VALUES (?,?,?,?)').bind(id,'Ёжик','hedgehog',7200000).run();
  const today=Math.floor(Date.now()/86400000), week=Math.floor((today+3)/7), hour=3600000;
  db.prepare('INSERT INTO volna_listening_days VALUES (?,?,?)').bind(id,today,2*hour).run();
  db.prepare('INSERT INTO volna_listening_weeks(account_id,week,listening_ms) VALUES (?,?,?)').bind(id,week,2*hour).run();
  const find=async q=>(await (await session('/api/admin/members?q='+encodeURIComponent(q))).json()).members;
  for(const q of ['ёжик','ЁЖ','@hedgehog','hedge','ivan.test@mail.test','IVAN.TEST','иван'])assert.equal((await find(q))[0]?.id,id,q);
  assert.deepEqual(await find('@иван'),[]);
  assert.deepEqual(await find('никого-нет'),[]);
  assert.equal((await find('')).length,1);
  const grant=async hours=>(await (await session('/api/listening/grant',{accountId,person:id,hours})).json()).listeningMs;
  const sum=table=>db.prepare('SELECT coalesce(sum(listening_ms),0) AS n FROM '+table+' WHERE account_id=?').bind(id).first().n;
  assert.equal(await grant(10),12*hour);
  assert.equal(sum('volna_listening_days'),12*hour);
  assert.equal(sum('volna_listening_weeks'),2*hour);
  assert.equal(await grant(-9),3*hour); // сначала уходят подаренные
  assert.equal(sum('volna_listening_weeks'),2*hour);
  assert.equal(await grant(-2),hour);
  assert.equal(sum('volna_listening_days'),hour);
  assert.equal(sum('volna_listening_weeks'),hour);
  assert.equal(await grant(-100000),0);
  assert.equal(sum('volna_listening_days')+sum('volna_listening_weeks'),0);
  assert.equal((await session('/api/premium/grant',{accountId,person:id,days:30})).status,200);
  assert.equal((await find('hedgehog'))[0].premium,true);
  assert.equal((await session('/api/premium/grant',{accountId,person:id,days:0})).status,200);
  assert.equal((await find('hedgehog'))[0].premium,false);
});
test('the first counted week belongs to December and the year matches the total',async()=>{
  const db=previewDatabase(), sql=await readFile(new URL('../drizzle/0031_listening_years.sql',import.meta.url),'utf8');
  assert.equal(20787,Date.UTC(2026,10,30)/86400000);
  db.prepare('INSERT INTO volna_listener_profiles (account_id,listening_ms) VALUES (?,?)').bind('a',1000).run();
  db.prepare('INSERT INTO volna_listening_days VALUES (?,?,?)').bind('a',20787,300).run();
  for(const part of sql.split('--> statement-breakpoint'))db.prepare(part).bind().run();
  assert.deepEqual(db.prepare('SELECT day,listening_ms FROM volna_listening_days ORDER BY day').bind().all().results.map(row=>({...row})),[{day:-2026,listening_ms:700},{day:20788,listening_ms:300}]);
});
test('top artists, genres and tracks count real listening time only',async()=>{
  const own={...env,DB:previewDatabase()}, send=(path,body)=>handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own);
  const {accountId}=await (await send('/api/profile')).json(), now=Date.now();
  const track=(title,artist,genre,ms)=>({key:title.toLowerCase()+'|'+artist.toLowerCase(),title,artist,genre,ms,cover:'https://i.test/'+title+'.jpg'});
  const post=(milliseconds,endedAt,tracks)=>send('/api/listening',{accountId,milliseconds,endedAt,tracks});
  assert.equal((await post(60000,now-20000,[track('A','Макан','Rap/Hip Hop',40000),track('B','Макан, Guest','',20000)])).status,200);
  assert.equal((await post(60000,now,[track('A','Макан','hip-hop & rap',30000),track('C','Kordhell','фонк',30000)])).status,200); // новых только 20 с из 60: по 10 с на трек
  const top=await (await send('/api/listening?top=1')).json();
  assert.deepEqual(top.artists,[{name:'Макан',ms:70000,cover:'https://i.test/A.jpg'},{name:'Guest',ms:20000,cover:'https://i.test/B.jpg'},{name:'Kordhell',ms:10000,cover:'https://i.test/C.jpg'}]);
  assert.deepEqual(top.genres,[{name:'Hip-hop',ms:70000},{name:'Phonk',ms:10000}]);
  assert.deepEqual(top.tracks.map(item=>[item.title,item.ms]),[['A',50000],['B',20000],['C',10000]]);
  assert.equal((await (await send('/api/listening?track='+encodeURIComponent('a|макан'))).json()).milliseconds,50000);
  assert.equal((await (await send('/api/listening?track=none')).json()).milliseconds,0);
  assert.equal(top.tracks[0].cover,'https://i.test/A.jpg');
  // Больше самого отрезка не засчитать, мусор не ломает запись.
  assert.equal((await post(1000,now+1000,[track('D','X','',9e9),{key:5},null,track('E','X','',500)])).status,200);
  const after=await (await send('/api/listening?top=1')).json();
  assert.ok(after.tracks.reduce((sum,item)=>sum+item.ms,0)<=(await (await send('/api/profile')).json()).listeningMs);
  assert.equal((await post(200,Date.now()+1500,'junk')).status,200);
});
test('tracks are kept by month for the year in review',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, send=async(path,body)=>(await handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own)).json();
  const {accountId}=await send('/api/profile'), real=Date.now;
  const listen=async(time,ms,plays)=>{Date.now=()=>time;try {assert.deepEqual(await send('/api/listening',{accountId,milliseconds:ms,endedAt:time,offset:180,tracks:[{key:'a|b',title:'A',artist:'B',ms,plays}]}),{ok:true});} finally {Date.now=real;}};
  const late=Date.UTC(2026,11,31,20,30); // в Москве ещё 2026 год
  await listen(late,60000,1);await listen(late+3600000,50000,1);await listen(late+7200000,40000,99);
  const rows=db.prepare('SELECT month,listening_ms AS ms,plays FROM seele_listening_tracks ORDER BY month').bind().all().results.map(row=>({...row}));
  assert.deepEqual(rows,[{month:202612,ms:60000,plays:1},{month:202701,ms:90000,plays:6}]);
  assert.equal((await send('/api/listening?track='+encodeURIComponent('a|b'))).milliseconds,150000);
  assert.equal((await send('/api/listening?top=1')).tracks[0].ms,150000);
});
test('the 2026 review uses likes and the yearly counter',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, real=Date.now;
  let open=Date.UTC(2026,11,26,9);
  const call=async(path,body)=>{Date.now=()=>open;try {return await (await handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own)).json();} finally {Date.now=real;}};
  const {accountId}=await call('/api/profile');
  await call('/api/account/likes');
  db.prepare('INSERT OR IGNORE INTO volna_profiles(account_id,created_at) VALUES (?,1)').bind(accountId).run();
  for(const [day,ms] of [[20790,600000],[-2026,1200000],[-2027,9e9],[Date.UTC(2027,0,1)/86400000,9e9]])db.prepare('INSERT INTO volna_listening_days VALUES (?,?,?)').bind(accountId,day,ms).run();
  db.prepare('INSERT INTO volna_listening_weeks(account_id,week,listening_ms) VALUES (?,2973,600000)').bind(accountId).run();
  for(const [key,artist,genre,at] of [['a','MIGAS','phonk',1],['b','migas','phonk',2],['c','Other','rock',3],['d','','',4],['e','Later','pop',Date.UTC(2027,0,2)]])
    db.prepare('INSERT INTO volna_account_likes(account_id,track_key,track_json,liked_at) VALUES (?,?,?,?)').bind(accountId,key,JSON.stringify({title:key,artist,genre}),at).run();
  const review=await call('/api/listening?year=1&offset=180');
  assert.deepEqual([review.year,review.ready,review.byLikes,review.ms,review.likes,review.bestWeek],[2026,true,true,1800000,4,2973*7-3]);
  assert.deepEqual(review.artists.map(item=>[item.name.toLowerCase(),item.ms]),[['migas',2]]);
  // Итоги 2026 года открываются из настроек и после показа, значок выдаётся тоже.
  const shown=open;open=Date.UTC(2027,4,1);
  assert.equal((await call('/api/listening?year=1&offset=180&of=2026')).ms,1800000);
  assert.equal((await call('/api/listening',{accountId,offset:180,review:'open'})).error,'review_closed');
  assert.equal((await call('/api/listening',{accountId,offset:180,review:'open',year:2026})).reviewBadge,2026);
  open=shown;
  db.prepare('INSERT INTO seele_review_badges(account_id,year,finished) VALUES (?,2027,1)').bind(accountId).run();
  const mine=await call('/api/profile');
  assert.deepEqual([mine.reviewBadge,mine.reviews],[2027,[{year:2026,open:false},{year:2027,open:true}]]);
});
test('the year in review opens on 15 December 2027 and counts only its year',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, real=Date.now;
  const at=async(time,path='/api/listening?year=1&offset=180')=>{Date.now=()=>time;try {return await (await handler.fetch(new Request('https://x.test'+path,{headers:{'oai-authenticated-user-id':'owner'}}),own)).json();} finally {Date.now=real;}};
  const {accountId}=await at(real(),'/api/profile'), day=(y,m,d)=>Date.UTC(y,m-1,d)/86400000, open=Date.UTC(2027,11,15,9);
  assert.equal((await at(open)).ready,false); // слушал слишком мало
  for(const [d,ms] of [[day(2026,12,31),9e6],[day(2027,1,1),600000],[day(2027,7,18),900000],[day(2028,1,1),9e6],[-2027,9e9]])db.prepare('INSERT INTO volna_listening_days VALUES (?,?,?)').bind(accountId,d,ms).run();
  for(const [month,key,ms,plays] of [[202612,'old',9e6,50],[202701,'a',600000,4],[202707,'a',300000,2],[202707,'b',600000,3],[202801,'new',9e6,50]])
    db.prepare('INSERT INTO seele_listening_tracks(account_id,month,track_key,title,artist,listening_ms,plays) VALUES (?,?,?,?,?,?,?)').bind(accountId,month,key,key,'X '+key,ms,plays).run();
  for(const closed of [Date.UTC(2026,11,14,9),Date.UTC(2027,0,10),Date.UTC(2027,11,14,9),Date.UTC(2028,0,2,9),Date.UTC(2028,0,31,9)])assert.deepEqual(await at(closed),{year:0,ready:false});
  const review=await at(open);
  assert.equal(review.year,2027);assert.equal(review.ready,true);assert.equal(review.ms,1500000);assert.equal(review.days,2);
  assert.deepEqual(review.bestDay,{day:day(2027,7,18),ms:900000});
  assert.equal(review.trackCount,2);assert.equal(review.plays,9);
  assert.deepEqual(review.tracks.map(item=>[item.title,item.ms,item.plays]),[['a',900000,6],['b',600000,3]]);
  assert.deepEqual(review.months.map(item=>[item.month,item.title,item.ms]),[[202701,'a',600000],[202707,'b',900000]]);
  // Значок — сразу после открытия; итоги другим — когда досмотрел и пока не выключил показ
  const call=async(time,user,path,body)=>{Date.now=()=>time;try {return await handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{...(user?{'oai-authenticated-user-id':user}:{}),Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own);} finally {Date.now=real;}};
  const act=(time,changes)=>call(time,'owner','/api/listening',{accountId,offset:180,...changes}), later=Date.UTC(2028,5,1);
  assert.equal((await act(Date.UTC(2027,11,14,9),{review:'open'})).status,403);
  assert.equal((await act(open,{review:'finish',year:2027})).status,403);
  assert.equal((await at(open,'/api/profile')).reviewBadge,0);
  assert.equal((await at(later,'/api/listening?year=1&of=2027')).ms,1500000); // не открывал — прошедший год всё равно можно посмотреть
  assert.equal((await at(Date.UTC(2027,5,1),'/api/listening?year=1&of=2027')).year,0); // текущий год раньше срока закрыт
  assert.equal((await at(later,'/api/listening?year=1&of=2025')).year,0);
  assert.equal((await act(Date.UTC(2027,5,1),{review:'open',year:2027})).status,403);
  assert.deepEqual(await (await act(open,{review:'open'})).json(),{reviewBadge:2027,seen:true,shown:true,link:''});
  let mine=await at(later,'/api/profile');
  assert.deepEqual([mine.reviewBadge,mine.reviewOpen],[2027,false]);
  assert.equal((await at(later,'/api/listening?year=1&of=2027')).ms,1500000); // свои — в любое время
  assert.equal((await act(later,{review:'share',year:2027})).status,403); // ещё не досмотрел
  assert.equal((await act(later,{review:'finish',year:2027})).status,200);
  assert.equal((await at(later,'/api/profile')).reviewOpen,true);
  const {link}=await (await act(later,{review:'share',year:2027})).json();
  assert.match(link,/^\/recap\/[a-f0-9]{32}$/);
  assert.equal((await (await act(later,{review:'share',year:2027})).json()).link,link);
  const page=await call(later,'',link), html=await page.text();
  assert.equal(page.status,200);assert.ok(html.includes('"ms":1500000'));assert.ok(!html.includes('account'));
  assert.equal((await call(later,'','/recap/'+'0'.repeat(32))).status,404);
  assert.equal((await (await act(later,{review:'shown',year:2027,shown:false})).json()).link,'');
  assert.equal((await call(later,'',link)).status,404);
  assert.equal((await at(later,'/api/profile')).reviewOpen,false);
  assert.equal((await act(later,{review:'shown',year:2026,shown:true})).status,403);
  assert.equal((await act(later,{review:'steal',year:2027})).status,400);
  assert.equal((await at(Date.UTC(2027,11,31,9))).year,2027);
  assert.equal((await at(Date.UTC(2028,0,1,9))).year,2027); // 1 января ещё видно
  assert.equal((await at(Date.UTC(2027,5,1),'/api/listening?year=1&preview=1')).year,0); // раньше срока не видно никому
});
test('the same nickname is one artist, a similar one is not',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, get=async path=>(await handler.fetch(new Request('https://x.test'+path,{headers:{'oai-authenticated-user-id':'owner'}}),own)).json();
  const {accountId}=await get('/api/profile');
  [['1','MIGAS'],['2','migas'],['3','MIGAS, 5mewmet'],['4','MIGAS!'],['5','Tyler, The Creator'],['6','Artist feat. MIGAS']].forEach(([key,artist])=>
    db.prepare('INSERT INTO seele_listening_tracks(account_id,month,track_key,title,artist,cover,listening_ms) VALUES (?,?,?,?,?,?,?)').bind(accountId,202612,key,key,artist,'',10000).run());
  const found=Object.fromEntries((await get('/api/listening?top=1')).artists.map(item=>[item.name.toLowerCase(),item.ms]));
  assert.deepEqual(found,{migas:40000,'5mewmet':10000,'migas!':10000,'tyler, the creator':10000,artist:10000});
});
test('old weekly totals move to the Monday of their week',async()=>{
  const sql=await readFile(new URL('../drizzle/0029_listening_days.sql',import.meta.url),'utf8');
  assert.match(sql,/week\*7-3/);
  const day=Date.UTC(2026,11,24)/86400000, week=Math.floor((day+3)/7);
  assert.equal(new Date((week*7-3)*86400000).getUTCDay(),1);
  assert.equal(week*7-3,day-(day+3)%7);
});
test('words light up in order inside their line',()=>{
  const lines=timedLyrics('[00:10.00]one two three\n[00:12.00]\n[00:20.00]<00:20.00>exact <00:21.50>words');
  const times=wordTimes(lines[0],lines[1]);
  assert.equal(times.length,3);
  assert.equal(times[0],10);
  assert.ok(times[1]>times[0] && times[2]>times[1] && times[2]<12);
  assert.equal(lines[2].text,'exact words');
  assert.deepEqual(wordTimes(lines[2]),[20,21.5]);
});
test('lyrics match the length of the playing sound and the majority timing',()=>{
  const lrc=shift=>[10,20,30,40].map((time,index)=>'[00:'+(time+shift)+'.00] строка '+'абвг'[index]).join('\n');
  const record=(id,duration,shift,extra={})=>({id,trackName:'Песня',artistName:'Кто-то',duration,syncedLyrics:lrc(shift),...extra});
  const queries=[{title:'Песня',artist:'Кто-то'}], pick=(items,track)=>chooseRecord(items,queries,track)?.id;
  assert.equal(pick([record(1,240,0,{albumName:'Альбом'}),record(2,210,5)],{duration:211,album:'Альбом'}),2);
  assert.equal(pick([record(1,200,7),record(2,200,0),record(3,201,0)],{duration:200}),2);
  assert.equal(pick([{id:4,trackName:'Песня',artistName:'Кто-то',duration:200,plainLyrics:'слова'}],{duration:200}),4);
  assert.equal(pick([],{duration:200}),undefined);
});
test('no more than 14 hours a day are counted',async()=>{
  const env2={...env,DB:previewDatabase()}, real=Date.now, midnight=(Math.floor(real()/86400000)+1)*86400000;
  const send=(time,path,body)=>{Date.now=()=>time;return handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),env2);};
  try {
    const {accountId}=await (await send(midnight,'/api/profile')).json();
    const total=async time=>(await (await send(time,'/api/profile')).json()).listeningMs;
    const push=async(from,hours)=>{for(let time=from+180000;time<=from+hours*3600000;time+=180000)
      assert.equal((await send(time,'/api/listening',{accountId,milliseconds:180000,endedAt:time,offset:(time/180000%2?-600:600)})).status,200);};
    await push(midnight,2);assert.equal(await total(midnight+2*3600000),2*3600000);
    await push(midnight+2*3600000,18);assert.equal(await total(midnight+20*3600000),14*3600000);
    await push(midnight+86400000,1);assert.equal(await total(midnight+90000000),15*3600000);
  } finally {Date.now=real;}
});
test('one song counts for the leaderboard up to an hour a day',async()=>{
  const env2={...env,DB:previewDatabase()}, real=Date.now, midnight=(Math.floor(real()/86400000)+1)*86400000, hour=3600000;
  const send=(time,path,body)=>{Date.now=()=>time;return handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),env2);};
  try {
    const {accountId}=await (await send(midnight,'/api/profile')).json();
    const push=async(from,hours,key)=>{for(let time=from+180000;time<=from+hours*hour;time+=180000)
      assert.equal((await send(time,'/api/listening',{accountId,milliseconds:180000,endedAt:time,...(key?{tracks:[{key,title:key,artist:'a',ms:180000,plays:1}]}:{})})).status,200);};
    const state=async time=>{
      const all=(await (await send(time,'/api/leaderboard')).json()).leaders[0], week=(await (await send(time,'/api/leaderboard?period=week')).json()).leaders[0];
      const profile=await (await send(time,'/api/profile')).json(), heard=await (await send(time,'/api/listening?top=1')).json();
      return [all.listeningMs,week.listeningMs,profile.listeningMs,heard.tracks.reduce((sum,track)=>sum+track.ms,0)].map(ms=>ms/hour);
    };
    await push(midnight,3,'one');assert.deepEqual(await state(midnight+3*hour),[1,1,3,3],'повтор: час в таблицу, три часа себе');
    await push(midnight+3*hour,.5,'two');await push(midnight+3.5*hour,.5,'one');await push(midnight+4*hour,.5,'two');
    assert.deepEqual(await state(midnight+4.5*hour),[2,2,4.5,4.5],'разные песни считаются отдельно');
    // Второе устройство прислало тот же отрезок: ничего не меняется.
    await send(midnight+4.5*hour,'/api/listening',{accountId,milliseconds:180000,endedAt:midnight+4.5*hour,tracks:[{key:'one',title:'one',artist:'a',ms:180000,plays:1}]});
    assert.deepEqual(await state(midnight+4.5*hour),[2,2,4.5,4.5]);
    await push(midnight+24*hour,.5,'one');
    const next=await state(midnight+24.5*hour);assert.equal(next[0],2.5,'на следующий день песня снова считается');assert.equal(next[2],5);
  } finally {Date.now=real;}
});
test('taken hours leave a notice with the reason until it is read',async()=>{
  const db=previewDatabase(), own={...env,DB:db}, hour=3600000;
  const session=(path,body)=>handler.fetch(new Request('https://x.test'+path,{method:body?'POST':'GET',
    headers:{'oai-authenticated-user-id':'owner',Origin:'https://x.test','Content-Type':'application/json'},body:body&&JSON.stringify(body)}),own);
  const get=async path=>(await session(path)).json(), {accountId}=await get('/api/profile');
  await session('/api/profile',{accountId,nickname:'Я',handle:'self_test'});
  const by=(hours,reason)=>session('/api/listening/grant',{accountId,person:'self_test',hours,...(reason===undefined?{}:{reason})});
  assert.equal((await by(10,'не важно')).status,200);
  assert.deepEqual((await get('/api/profile')).hoursNotice,[],'выдача часов ничего не показывает');
  assert.equal((await by(-3,'  Накрутка\n одной <b>песней</b> ')).status,200);
  await new Promise(done=>setTimeout(done,5));
  assert.equal((await by(-100)).status,200);
  assert.equal((await by(-1,'уже нечего')).status,200);
  const {hoursNotice}=await get('/api/profile?summary=1');
  assert.deepEqual(hoursNotice.map(({ms,reason})=>[ms/hour,reason]),[[3,'Накрутка одной <b>песней</b>'],[7,'']]);
  assert.equal((await by(-1,5)).status,400);
  assert.equal((await session('/api/listening',{accountId,noticeSeen:'x'})).status,400);
  assert.equal((await session('/api/listening',{accountId:'чужой',noticeSeen:Date.now()})).status,409);
  assert.equal((await session('/api/listening',{accountId,noticeSeen:hoursNotice[0].at})).status,200);
  assert.deepEqual((await get('/api/profile')).hoursNotice.map(item=>item.ms/hour),[7],'более новое сообщение осталось');
  await session('/api/listening',{accountId,noticeSeen:hoursNotice[1].at});
  assert.deepEqual((await get('/api/profile')).hoursNotice,[]);
  assert.equal(JSON.stringify(await get('/api/people/self_test')).includes('hoursNotice'),false,'другим это не видно');
});
test('silent music and music left alone for hours are not counted',async()=>{
  const {playbackProgress,createListenerSession,awakeFor}=await import('../dist/listener.js');
  const state={isPlaying:true,mode:'direct',generation:1,volume:.5,time:0,total:1e6};
  const run=volume=>playbackProgress({generation:1,position:0,time:0},{...state,volume,time:1},1000).milliseconds;
  assert.deepEqual([0,.01,.02,.03,.5].map(run),[0,0,0,1000,1000]);
  const realFetch=globalThis.fetch, realNow=Date.now, perf=performance.now, sent=[];let clock=1e6;
  Date.now=()=>1.8e12+clock;performance.now=()=>clock;
  globalThis.fetch=async(url,options)=>{if(options?.method==='POST')sent.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({accountId:'me',admin:true,serverTime:Date.now()})};};
  try {
    const session=createListenerSession({browserProfile:'me',onProfile(){},onExpired(){}});
    await session.ensure();
    let time=0;
    const play=async seconds=>{for(let i=0;i<seconds;i++){clock+=1000;time++;session.observe({...state,time},{id:'a',title:'A',artist:'B'});}const before=sent.length;await session.flush();return sent.length>before?sent.at(-1).milliseconds:0;};
    assert.ok(await play(60)>=58000);
    clock+=awakeFor;assert.equal(await play(60),0);
    session.touch();assert.ok(await play(60)>=58000);
  } finally {globalThis.fetch=realFetch;Date.now=realNow;performance.now=perf;}
});
