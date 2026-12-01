import assert from 'node:assert/strict';
import test from 'node:test';
import {createAudio} from '../dist/audio.js';

function setup(sdk) {
  globalThis.window=sdk;
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({})});
  globalThis.location={origin:'https://seele.example'};
  const media=Object.assign(new EventTarget(),{paused:true,pause(){},hasAttribute(){return false;}});
  const frame={replaceChildren(){}};
  const youtube={frame,link:{},panel:{classList:{replace(){}}}};
  const errors=[];
  let ended=0;
  const audio=createAudio({audio:media,frame,youtube},{
    update(){},ended(){ended++;},error(kind,time){errors.push([kind,time]);}
  });
  return {audio,errors,ended:()=>ended};
}

test('YouTube reports loaded video and retries from the current position when buffering stalls',async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const states={PLAYING:1,PAUSED:2,BUFFERING:3,ENDED:0};
  const seeks=[];
  let plays=0;
  const target={
    playVideo(){plays++;},pauseVideo(){},seekTo(...args){seeks.push(args);},setVolume(){},setPlaybackRate(){},
    getCurrentTime:()=>42,getDuration:()=>180,getVideoLoadedFraction:()=>.45
  };
  let events;
  const {audio,errors}=setup({YT:{PlayerState:states,Player:class {
    constructor(_,options){events=options.events;}
    destroy(){}
  }}});
  audio.embed('youtube',{video:'4NRXx6U8ABQ',title:'Test',duration:180});
  await new Promise(setImmediate);
  events.onReady({target});
  events.onStateChange({target,data:states.PLAYING});
  t.mock.timers.tick(300);
  assert.equal(audio.state.buffered,.45);
  events.onStateChange({target,data:states.BUFFERING});
  assert.equal(audio.state.isPlaying,false);
  assert.equal(audio.state.buffering,true);
  t.mock.timers.tick(12000);
  assert.deepEqual(seeks,[[42,true]]);
  assert.equal(plays,2);
  events.onStateChange({target,data:states.PLAYING});
  t.mock.timers.tick(12000);
  assert.equal(audio.state.buffering,false);
  assert.deepEqual(errors,[]);
  audio.reset();
  assert.equal(audio.state.buffered,0);
});

test('Spotify honors buffering, resumes once and cancels recovery on pause',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const handlers=new Map();
  let resumes=0;
  const controller={
    play(){},resume(){resumes++;},pause(){},destroy(){},addListener(name,fn){handlers.set(name,fn);}
  };
  const {audio,errors,ended}=setup({SpotifyIframeAPI:{createController(_,options,ready){ready(controller);}}});
  audio.embed('spotify',{title:'Test',url:'https://open.spotify.com/track/1eyzqe2QqGZUmfcPZtrIyt',duration:180});
  await new Promise(setImmediate);
  const update=data=>handlers.get('playback_update')({data:{duration:180000,...data}});
  update({isPaused:false,isBuffering:false,position:179500});
  update({isPaused:true,isBuffering:true,position:179500});
  assert.equal(audio.state.providerBuffering,true);
  assert.equal(ended(),0);
  t.mock.timers.tick(12000);
  assert.equal(resumes,1);
  t.mock.timers.tick(12000);
  assert.deepEqual(errors,[['spotify',179.5]]);
  audio.pause();
  t.mock.timers.tick(24000);
  assert.equal(resumes,1);
  assert.equal(audio.state.buffering,false);
  assert.equal(audio.state.buffered,0);
});
