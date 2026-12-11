import assert from 'node:assert/strict';
import test from 'node:test';
import {createAudio} from '../dist/audio.js';
import {soundCloudStream} from '../dist/music.js';
import {api} from '../providers.mjs';

test('SoundCloud resumes progress when the next widget is ready', async () => {
  const handlers=new Map();
  const loads=[];
  const seeks=[];
  let playCalls=0;
  const widget={
    bind(name,handler){handlers.set(name,handler);},
    load(url,options){loads.push({url,options});},
    getDuration(callback){callback(180000);},
    setVolume(){},
    seekTo(position){seeks.push(position);},
    pause(){},
    play(){playCalls++;}
  };
  const events={READY:'ready',PLAY:'play',PAUSE:'pause',PLAY_PROGRESS:'progress',FINISH:'finish',ERROR:'error'};
  globalThis.window={SC:{Widget:Object.assign(()=>widget,{Events:events})}};
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({})});
  const media=Object.assign(new EventTarget(),{paused:true,pause(){},hasAttribute(){return false;}});
  const audio=createAudio({audio:media,frame:{replaceChildren(){}}},{
    update(){},
    ended(){},
    error(){assert.fail('unexpected playback error');}
  });
  const first={title:'First',url:'https://soundcloud.com/artist/first',duration:180};
  const next={title:'Next',url:'https://soundcloud.com/artist/next',duration:180};
  audio.embed('soundcloud',first,{startAt:42.5});
  await new Promise(setImmediate);
  handlers.get(events.READY)();
  handlers.get(events.PLAY)();
  assert.deepEqual(seeks,[42500]);
  handlers.get(events.PLAY_PROGRESS)({currentPosition:178000});
  assert.equal(audio.state.time,178);

  audio.hold(true);
  audio.embed('soundcloud',next);
  assert.equal(loads[0].url,next.url);
  assert.equal(loads[0].options.auto_play,true);
  handlers.get(events.PLAY_PROGRESS)({currentPosition:179000});
  assert.equal(audio.state.time,0);
  loads[0].options.callback();
  assert.equal(playCalls,2);
  handlers.get(events.PLAY)();
  handlers.get(events.PLAY_PROGRESS)({currentPosition:1400});
  assert.equal(audio.state.time,1.4);
  assert.equal(audio.state.isPlaying,true);
  assert.equal(audio.state.buffering,false);
});

test('SoundCloud keeps its HLS format and offers progressive playback on fallback', async t => {
  const cdn='https://cdn.example.com/';
  const stream=(name,protocol,mime,snipped=false)=>({
    url:'https://api-v2.soundcloud.com/media/'+name,format:{protocol,mime_type:mime},snipped
  });
  const transcodings=[
    stream('progressive','progressive','audio/mpeg'),
    stream('hls-mpeg','hls','audio/mpeg'),
    stream('hls-aac','hls','audio/mp4; codecs="mp4a.40.2"'),
    stream('preview','hls','audio/aac',true)
  ];
  let resolution={duration:180000};
  const upstream=t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target,'https://seele.example');
    if(url.hostname==='seele.example')return api(new Request(url),url);
    if(url.pathname==='/search')return new Response('<script>window.__sc_hydration = [{"hydratable":"apiClient","data":{"id":"fixtureclientid12345678"}}];</script>');
    if(url.pathname==='/resolve')return Response.json({kind:'track',policy:'ALLOW',media:{transcodings},...resolution});
    return Response.json({url:cdn+url.pathname.split('/').pop()});
  });
  const link='https://soundcloud.com/artist/song';
  const preferred=await soundCloudStream(link,undefined,true);
  assert.deepEqual([...preferred],[{url:cdn+'hls-aac',hls:true},{url:cdn+'progressive',hls:false}]);
  assert.equal(preferred.widget,true);
  assert.ok(!upstream.mock.calls.some(call=>String(call.arguments[0]).includes('/media/preview')));
  const withoutHls=await soundCloudStream(link);
  assert.deepEqual([...withoutHls],[{url:cdn+'progressive',hls:false}]);
  resolution={duration:180000,media:{transcodings:[]}};
  const widgetOnly=await soundCloudStream(link,undefined,true);
  assert.equal(widgetOnly.widget,true);
  assert.equal(widgetOnly.length,0);
  resolution={duration:180000,sharing:'private',embeddable_by:'none'};
  assert.equal((await soundCloudStream(link,undefined,true)).widget,false);
  resolution={duration:30000,full_duration:180000};
  const truncated=await soundCloudStream(link,undefined,true);
  assert.equal(truncated.snipped,true);
  assert.equal(truncated.widget,false);
  assert.equal(truncated.length,0);
});

test('SoundCloud download accepts complete audio and rejects previews and foreign hosts', async t => {
  let policy='ALLOW', location='https://playback.media-streaming.soundcloud.cloud/song.mp3';
  const upstream=t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target);
    if(url.pathname==='/resolve')return Response.json({kind:'track',policy,duration:180000,
      media:{transcodings:[{url:'https://api-v2.soundcloud.com/media/complete',format:{protocol:'progressive',mime_type:'audio/mpeg'}}]}});
    if(url.pathname==='/media/complete')return Response.json({url:location});
    return new Response(new Uint8Array([0x49,0x44,0x33]),{headers:{'Content-Type':'audio/mpeg'}});
  });
  const url=new URL('https://seele.example/api/soundcloud/download?'+new URLSearchParams({url:'https://soundcloud.com/artist/song'}));
  const download=()=>api(new Request(url),url);
  const success=await download();
  assert.equal(success.status,200);
  assert.equal(success.headers.get('Cache-Control'),'private, no-store');
  assert.deepEqual([...new Uint8Array(await success.arrayBuffer())],[0x49,0x44,0x33]);
  policy='SNIP';
  assert.equal((await download()).status,404);
  policy='ALLOW';
  location='https://playback.media-streaming.soundcloud.cloud.unrelated.example/song.mp3';
  assert.equal((await download()).status,404);
  assert.ok(!upstream.mock.calls.some(call=>String(call.arguments[0])===location));
});

test('SoundCloud download follows media redirects and falls back to complete AAC', async t => {
  const cdn='https://playback.media-streaming.soundcloud.cloud';
  let seconds=180;
  t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target);
    if(url.pathname==='/resolve')return Response.json({kind:'track',policy:'ALLOW',duration:180000,
      media:{transcodings:[
        {url:'https://api-v2.soundcloud.com/media/mp3',format:{protocol:'progressive',mime_type:'audio/mpeg'}},
        {url:'https://api-v2.soundcloud.com/media/aac',format:{protocol:'hls',mime_type:'audio/mp4'}}
      ]}});
    if(url.pathname==='/media/mp3')return Response.json({url:cdn+'/gone.mp3'});
    if(url.pathname==='/gone.mp3')return new Response(null,{status:404});
    if(url.pathname==='/media/aac')return Response.json({url:cdn+'/redirect'});
    if(url.pathname==='/redirect')return new Response(null,{status:302,headers:{Location:cdn+'/audio.m3u8'}});
    if(url.pathname==='/audio.m3u8')return new Response(`#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:${seconds},\npart.m4s\n#EXT-X-ENDLIST\n`);
    return new Response(new Uint8Array([0x42]));
  });
  const url=new URL('https://seele.example/api/soundcloud/download?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Fsong');
  const download=()=>api(new Request(url),url);
  const success=await download();
  assert.equal(success.status,200);
  assert.equal(success.headers.get('Content-Type'),'audio/mp4');
  assert.equal(success.headers.get('X-Seele-Audio-Duration'),'180');
  assert.deepEqual([...new Uint8Array(await success.arrayBuffer())],[0x42,0x42]);
  seconds=30;
  assert.equal((await download()).status,404);
});
