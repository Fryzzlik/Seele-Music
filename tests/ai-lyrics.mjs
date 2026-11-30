import assert from 'node:assert/strict';
import test from 'node:test';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';

let aiCalls=0;
const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner',VOLNA_INVITE_SECRET:'s',
  AI:{run:async(model,input)=>{aiCalls++;assert.equal(model,'@cf/openai/whisper-large-v3-turbo');assert.ok(input.audio.length>10);
    return {segments:[{start:1.2,text:' Первая строка'},{start:4.5,text:' Вторая строка'},{start:4.9,text:' Вторая строка'},{start:9,text:' ♪'},{start:12,text:' Третья строка'}]};}}};
globalThis.fetch=async url=>{
  const u=new URL(url);
  if(u.hostname==='soundcloud.com')return new Response('<script>window.__sc_hydration = [{"hydratable":"apiClient","data":{"id":"abcdefghijklmnopqrstuvwxyz123456"}}];</script>');
  if(u.pathname==='/resolve')return Response.json({kind:'track',policy:'ALLOW',duration:120000,media:{transcodings:[{url:'https://api-v2.soundcloud.com/media/1/stream/progressive',snipped:false,format:{protocol:'progressive',mime_type:'audio/mpeg'}}]}});
  if(u.pathname.includes('/media/'))return Response.json({url:'https://cf-media.sndcdn.com/a.mp3'});
  if(u.hostname==='cf-media.sndcdn.com')return new Response(new Uint8Array(5000).fill(7));
  return new Response('nope',{status:404});
};
const ask=()=>handler.fetch(new Request('https://x.test/api/lyrics/ai?title=Song&artist=Band&duration=120&soundcloud='+encodeURIComponent('https://soundcloud.com/band/song'),
  {headers:{'oai-authenticated-user-id':'owner'}}),env);
test('AI lyrics transcribe once, drop noise, then come from cache', async()=>{
  const first=await (await ask()).json();
  assert.deepEqual(first.lines.map(l=>l.text),['Первая строка','Вторая строка','Третья строка']);
  assert.equal(first.lines[0].time,1.2);
  const second=await (await ask()).json();
  assert.equal(second.cached,true);
  assert.equal(aiCalls,1);
});
