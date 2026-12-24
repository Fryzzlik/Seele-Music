import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';
import {timedLyrics,wordTimes} from '../dist/lyrics.js';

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
