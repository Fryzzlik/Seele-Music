import assert from 'node:assert/strict';
import test from 'node:test';
import catalog from '../dist/catalog.js';
import {blankCatalog, combineSearch, searchCatalog, searchCatalogGroup, searchPlan} from '../dist/catalog-search.js';
import {readLink, supportedTrack} from '../dist/music.js';
import {api} from '../providers.mjs';
import worker from '../dist/server/index.js';

const retired = {
  id:'apple:123',title:'Saved song',platform:'apple',playPlatform:'apple',
  url:'https://music.apple.com/us/album/song/123',
  apple:'https://music.apple.com/us/album/song/123',
  preview:'https://audio-ssl.itunes.apple.com/audio.m4a',
  cover:'https://is1-ssl.mzstatic.com/image.jpg'
};
const alternate = 'https://soundcloud.com/artist/song';

test('one catalog request carries multiple sources and retains successful results on a partial failure',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async target=>{
    calls.push(new URL(target,'https://seele.example'));
    return Response.json({results:{soundcloud:{tracks:[]},youtube:null,seele:{tracks:[]}}});
  });
  const result=await searchCatalogGroup(['soundcloud','youtube','seele'],'tracks','Grouped fixture');
  assert.equal(calls.length,1);
  assert.equal(calls[0].searchParams.get('sources'),'soundcloud,youtube,seele');
  assert.deepEqual(result.get('soundcloud'),blankCatalog());
  assert.deepEqual(result.get('seele'),blankCatalog());
  assert.equal(result.get('youtube'),null);
  assert.deepEqual(await searchCatalog('soundcloud','tracks','Grouped fixture'),blankCatalog());
  assert.equal(calls.length,1);
});
test('old iTunes records need a supported track link to appear in the library', () => {
  assert.equal(supportedTrack(retired),null);
  assert.equal(supportedTrack({...retired,soundcloud:'https://soundcloud.com/artist/sets/songs'}),null);
  assert.deepEqual(supportedTrack({...retired,soundcloud:alternate}),{
    id:retired.id,title:retired.title,url:alternate,soundcloud:alternate,platform:'soundcloud',type:'track'
  });
  assert.equal(retired.platform,'apple');
  assert.equal(retired.preview,'https://audio-ssl.itunes.apple.com/audio.m4a');
});

test('iTunes metadata drops out of otherwise supported tracks', () => {
  const clean={id:'soundcloud:123',title:'Saved song',platform:'soundcloud',url:alternate};
  assert.strictEqual(supportedTrack(clean),clean);
  assert.deepEqual(supportedTrack({...retired,...clean}),clean);
  const analysisPreview='https://cdns-preview.dzcdn.net/song.mp3';
  assert.equal(supportedTrack({...clean,preview:analysisPreview}).preview,analysisPreview);
});

test('search plans and starter tracks use supported providers', async () => {
  assert.deepEqual(searchPlan('all','tracks'),['spotify','soundcloud','youtube','seele']);
  assert.deepEqual(searchPlan('all','albums'),['spotify','soundcloud']);
  assert.deepEqual(searchPlan('apple','tracks'),[]);
  assert.deepEqual(await searchCatalog('apple','tracks','Saved song'),blankCatalog());
  assert.ok(catalog.length);
  for(const entry of catalog) {
    assert.equal(readLink(entry.url)?.platform,'youtube');
    assert.equal(readLink(entry.url)?.video,entry.video);
    assert.strictEqual(supportedTrack(entry),entry);
  }
  const group={tracks:[catalog[0]]};
  assert.deepEqual(combineSearch([group,group],catalog[0].title).tracks,[catalog[0]]);
});

test('a Spotify catalog miss never triggers an iTunes lookup on the server', async t => {
  const requestedHosts=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target);
    requestedHosts.push(url.hostname);
    if(url.hostname==='spotify.xwolf.space')return Response.json({success:true,results:[]});
    return new Response('<html></html>');
  });
  const request=new Request('https://seele.example/api/search?platform=spotify&type=tracks&q=missing+song');
  const response=await api(request,new URL(request.url));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),blankCatalog());
  assert.ok(requestedHosts.includes('spotify.xwolf.space') && requestedHosts.length>1);
  assert.ok(requestedHosts.every(host=>!/(?:^|\.)apple\.com$/.test(host)));
});

test('public music metadata can be cached in a signed-in browser', async t => {
  t.mock.method(globalThis,'fetch',async()=>Response.json([]));
  const url='https://seele.example/api/lrclib?path=search&track_name=Example';
  const env={VOLNA_TRUST_OAI_HEADERS:'1',VOLNA_OWNER_ID:'owner-test'};
  const response=await worker.fetch(new Request(url,{headers:{'oai-authenticated-user-id':'owner-test'}}),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'private, max-age=3600');
  assert.equal(response.headers.get('Vary'),'Cookie');
  const unauthenticated=await worker.fetch(new Request(url),env);
  assert.equal(unauthenticated.status,401);
  assert.equal(unauthenticated.headers.get('Cache-Control'),'private, no-store');
});
