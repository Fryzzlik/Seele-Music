import assert from 'node:assert/strict';
import test from 'node:test';
import {previewDatabase} from '../preview.mjs';
import handler from '../dist/server/index.js';

const env={DB:previewDatabase(),VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner',VOLNA_INVITE_SECRET:'s'};
const track=(id,title,artist,extra={})=>({id,title,readable:true,duration:200,rank:500000,preview:'https://cdn.example/p'+id+'.mp3',
  artist:{id:artist.length,name:artist},album:{title:'A',cover_xl:'https://cdn.example/c.jpg'},...extra});
const calls=[];
globalThis.fetch=async url=>{
  const u=new URL(url); calls.push(u.pathname);
  const reply=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  if(u.pathname==='/search/artist')return reply({data:[{id:10,name:u.searchParams.get('q')}]});
  if(u.pathname.endsWith('/radio'))return reply({data:[track(1,'Song One','Radio Artist'),track(2,'Song Two (Karaoke Version)','X'),track(3,'Song Three','Other')]});
  if(u.pathname.endsWith('/related'))return reply({data:[{id:20,name:'Similar'},{id:10,name:'Seed'}]});
  if(u.pathname.endsWith('/top'))return reply({data:[track(4,'Hit','Similar')]});
  if(u.pathname.startsWith('/track/'))return reply({id:1,bpm:128});
  if(u.pathname.startsWith('/chart'))return reply({data:{}});
  return reply({error:{code:800}});
};
test('wave mix returns real recommendations without karaoke versions', async () => {
  const response=await handler.fetch(new Request('https://x.test/api/wave/mix?mode=personal&taste=fresh&tempo=fast&mood=up&artists=Seed|Two',
    {headers:{'oai-authenticated-user-id':'owner'}}),env);
  assert.equal(response.status,200);
  const body=await response.json();
  const titles=body.tracks.map(t=>t.title);
  assert.ok(titles.includes('Song One') && titles.includes('Hit'));
  assert.ok(!titles.some(t=>/karaoke/i.test(t)));
  assert.equal(body.tracks.find(t=>t.title==='Song One').bpm,128);
  assert.ok(calls.some(p=>p.endsWith('/related')));
});
