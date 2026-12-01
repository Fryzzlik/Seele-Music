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
  const upstream=t.mock.method(globalThis,'fetch',async target=>{
    const url=new URL(target,'https://seele.example');
    if(url.hostname==='seele.example')return api(new Request(url),url);
    if(url.pathname==='/search')return new Response('<script>window.__sc_hydration = [{"hydratable":"apiClient","data":{"id":"fixtureclientid12345678"}}];</script>');
    if(url.pathname==='/resolve')return Response.json({kind:'track',policy:'ALLOW',media:{transcodings}});
    return Response.json({url:cdn+url.pathname.split('/').pop()});
  });
  const link='https://soundcloud.com/artist/song';
  const preferred=await soundCloudStream(link,undefined,true);
  assert.deepEqual([...preferred],[{url:cdn+'hls-aac',hls:true},{url:cdn+'progressive',hls:false}]);
  assert.ok(!upstream.mock.calls.some(call=>String(call.arguments[0]).includes('/media/preview')));
  const withoutHls=await soundCloudStream(link);
  assert.deepEqual([...withoutHls],[{url:cdn+'progressive',hls:false}]);
});
