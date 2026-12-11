import assert from 'node:assert/strict';
import test from 'node:test';
import {createAudio} from '../dist/audio.js';

function setup({desktop=false}={}) {
  globalThis.window={};
  const identity=desktop?{userAgent:'Desktop',platform:'Win32',maxTouchPoints:0}:
    {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',platform:'iPhone',maxTouchPoints:5};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:identity});
  globalThis.performance ??= {now:()=>Date.now()};
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,createElement:()=>({}),head:{append(){}}});
  const newMedia=()=>Object.assign(new EventTarget(),{paused:true,ended:false,currentTime:0,
    duration:NaN,crossOrigin:null,readyState:2,starts:0,loads:0,
    get currentSrc(){return this.src;},
    pause(){this.paused=true;},
    play(){this.paused=false;this.starts++;return Promise.resolve();},
    hasAttribute(name){return name==='src' && !!this.src;},
    removeAttribute(){delete this.src;},
    load(){this.loads++;}
  });
  const media=newMedia(), standBy=desktop?newMedia():undefined, errors=[];
  const videoFrame={replaceChildren(){}};
  const youtube={frame:videoFrame,panel:{hidden:true},link:{}};
  const audio=createAudio({audio:media,standby:standBy,frame:{replaceChildren(){}},youtube},
    {update(){},ended(){},error(kind,at){errors.push({kind,at});},message(){}});
  return {audio,media,standBy,errors,youtube};
}
test('iPhone keeps the media element out of Web Audio (no CORS mode)', () => {
  const {media}=setup();
  assert.equal(media.crossOrigin,null);
});
test('playback reaches a third stream when the first two are rejected',async ()=>{
  const {audio,media}=setup();
  const urls=['https://cdn.example.com/bad1.mp3','https://cdn.example.com/bad2.mp3','https://cdn.example.com/good.mp3'];
  const play=media.play;
  media.play=async function(){
    if(this.src!==urls[2])throw new DOMException('Unavailable','NotSupportedError');
    return play.call(this);
  };
  assert.equal(await audio.playMedia(urls,'direct'),true);
  assert.equal(media.src,urls[2]);
  assert.equal(audio.state.isPlaying,true);
  audio.reset();
});

test('aborting a pending start immediately clears its media',async ()=>{
  const {audio,media}=setup();
  const abort=new AbortController();
  media.play=()=>new Promise(()=>{});
  const playing=audio.playMedia(['https://cdn.example.com/pending.mp3'],'direct',{signal:abort.signal});
  assert.match(media.src,/pending\.mp3$/);
  abort.abort();
  assert.equal(await playing,false);
  assert.equal(media.src,undefined);
  assert.equal(audio.state.mode,'');
});

test('a stream that fails during playback is replaced at the current position',async ()=>{
  const {audio,media}=setup();
  await audio.playMedia(['https://cdn.example.com/main.mp3','https://cdn.example.com/backup.mp3'],'sc-direct');
  media.currentTime=47;
  media.dispatchEvent(new Event('error'));
  assert.match(media.src,/backup\.mp3$/);
  media.duration=120;
  media.currentTime=0;
  media.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(media.currentTime,47);
  audio.reset();
});
test('iPhone system pause updates immediately and invalidates a stale resume',async ()=>{
  const {audio,media}=setup();
  media.readyState=4;
  await audio.playMedia(['blob:fixture'],'local');
  let rejectPlay;
  media.play=()=>new Promise((resolve,reject)=>{rejectPlay=reject;});
  audio.resume();
  audio.pause();
  rejectPlay(new DOMException('Interrupted','AbortError'));
  await Promise.resolve();
  assert.equal(audio.state.isPlaying,false);
  assert.equal(audio.state.buffering,false);
  assert.equal(audio.systemPlaying(),false);
  assert.equal(audio.awaitingPlayback(),false);

  media.paused=false;
  media.dispatchEvent(new Event('playing'));
  assert.equal(media.paused,true);
  media.play=async()=>{media.paused=false;};
  audio.resume();
  await Promise.resolve();
  assert.equal(audio.state.isPlaying,true);
  assert.equal(audio.systemPlaying(),true);
  audio.reset();
});

test('iPhone can resume after the system pauses the audio while hidden',async ()=>{
  const {audio,media}=setup();
  media.readyState=4;
  await audio.playMedia(['blob:fixture'],'local');
  document.hidden=true;
  media.paused=true;
  media.dispatchEvent(new Event('pause'));
  assert.equal(audio.state.buffering,false);
  assert.equal(audio.systemPlaying(),false);
  document.hidden=false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(media.starts,1);
  audio.resume();
  await Promise.resolve();
  assert.equal(media.starts,2);
  assert.equal(audio.state.isPlaying,true);
  audio.reset();
});

test('iPhone keeps the authorized audio element active during a track switch',async ()=>{
  const {audio,media}=setup();
  await audio.playMedia(['blob:fixture-first'],'local');
  let pauses=0;
  media.pause=()=>{pauses++;media.paused=true;};
  audio.hold(false,true);
  assert.equal(media.paused,false);
  await audio.playMedia(['blob:fixture-next'],'local');
  assert.equal(pauses,0);
  assert.equal(media.src,'blob:fixture-next');
  assert.equal(audio.state.isPlaying,true);
  audio.pause();
  assert.equal(media.paused,true);
  assert.equal(audio.systemPlaying(),false);
});

test('seeking works before the duration is known', async () => {
  const {audio,media}=setup();
  assert.equal(await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct'),true);
  audio.seek(42);
  assert.equal(media.currentTime,42);
});

test('iPhone applies the latest seek once the media becomes seekable', async ()=>{
  const {audio,media}=setup();
  await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct');
  media.seekable={length:0};
  audio.seek(20);
  audio.seek(45);
  assert.equal(media.currentTime,0);
  assert.equal(audio.state.time,45);
  media.duration=120;
  media.seekable={length:1};
  media.dispatchEvent(new Event('canplay'));
  assert.equal(media.currentTime,45);
  media.seekable={length:0};
  audio.seek(70);
  await audio.playMedia(['https://cdn.example.com/b.mp3'],'sc-direct');
  media.currentTime=0;
  media.seekable={length:1};
  media.dispatchEvent(new Event('canplay'));
  assert.equal(media.currentTime,0);
});

test('a stream interruption restores its position and stays within the retry limit',async ()=>{
  const {audio,media,errors}=setup();
  await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct');
  media.duration=200;
  for(let i=0;i<2;i++) {
    media.currentTime=37;
    media.dispatchEvent(new Event('timeupdate'));
    media.dispatchEvent(new Event('error'));
    media.currentTime=0;
    media.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(media.currentTime,37);
    media.dispatchEvent(new Event('playing'));
  }
  media.dispatchEvent(new Event('error'));
  assert.equal(media.starts,3);
  assert.deepEqual(errors,[{kind:'sc-direct',at:37}]);
});

test('late metadata from recovery never overwrites a newly selected track',async ()=>{
  const {audio,media}=setup();
  await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct');
  media.currentTime=37;
  media.dispatchEvent(new Event('error'));
  await audio.playMedia(['https://cdn.example.com/b.mp3'],'sc-direct');
  media.currentTime=0;
  media.dispatchEvent(new Event('loadedmetadata'));
  assert.equal(media.currentTime,0);
});

test('an error received after pausing does not start a new source',async ()=>{
  const {audio,media,errors}=setup();
  await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct');
  media.currentTime=37;
  audio.pause();
  media.dispatchEvent(new Event('error'));
  assert.equal(media.starts,1);
  assert.deepEqual(errors,[]);
});

test('the prepared slot becomes the active player for the next track',async ()=>{
  const {audio,media,standBy}=setup({desktop:true});
  await audio.playMedia(['https://cdn.example.com/a.mp3'],'direct');
  audio.prepareMedia('https://cdn.example.com/b.mp3');
  audio.hold(true,true);
  assert.equal(media.paused,false);
  const play=standBy.play;
  let startingVolume;
  standBy.play=function(){startingVolume=this.volume;return play.call(this);};
  await audio.playMedia(['https://cdn.example.com/b.mp3'],'direct');
  assert.equal(startingVolume,0);
  assert.equal(media.paused,true);
  assert.equal(standBy.src,'https://cdn.example.com/b.mp3');
  assert.equal(standBy.volume,audio.state.volume);
  assert.equal(standBy.starts,1);
});

test('crossfade uses the configured duration and releases the previous player',async t=>{
  const {audio,media,standBy}=setup({desktop:true});
  let now=1000;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setInterval']});
  audio.settings({volume:80,crossfade:4,mixer:{}});
  await audio.playMedia(['blob:fixture-first'],'local');
  media.duration=30;
  media.currentTime=25;
  standBy.readyState=3;
  audio.prepareMedia('blob:fixture-second');
  let switched=0;
  const claim=()=>{switched++;return true;};
  await audio.crossfade('blob:fixture-second','local',claim);
  assert.equal(switched,0);
  media.currentTime=26;
  await audio.crossfade('blob:fixture-second','local',claim);
  assert.equal(switched,1);
  assert.equal(media.paused,false);
  assert.equal(standBy.paused,false);
  assert.equal(standBy.volume,0);
  now=3000;
  t.mock.timers.tick(40);
  assert.deepEqual([media.volume,standBy.volume],[.4,.4]);
  now=5000;
  t.mock.timers.tick(40);
  assert.equal(media.src,undefined);
  assert.equal(media.paused,true);
  assert.equal(standBy.volume,.8);
  audio.pause();
  assert.equal(standBy.paused,true);
});

test('SoundCloud fades into direct YouTube audio with no embedded player',async t=>{
  const {audio,media,standBy,youtube}=setup({desktop:true});
  let now=0;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setInterval']});
  audio.settings({volume:80,crossfade:4,mixer:{}});
  await audio.playMedia(['https://cdn.example.com/soundcloud.mp3'],'sc-direct');
  media.duration=30;
  media.currentTime=26;
  standBy.readyState=3;
  const next='https://cdn.example.com/youtube.m4a';
  audio.prepareMedia(next);
  await audio.crossfade(next,'direct',()=>true);
  assert.equal(audio.state.mode,'direct');
  assert.equal(media.paused,false);
  assert.equal(standBy.paused,false);
  assert.equal(youtube.panel.hidden,true);
  now=2000;
  t.mock.timers.tick(40);
  assert.deepEqual([media.volume,standBy.volume],[.4,.4]);
  audio.reset();
});

const videoTrack={video:'4NRXx6U8ABQ',title:'YouTube fixture',duration:30};
const YTPlaying=1, YTEnded=0;
const youtubeSDK={PlayerState:{PLAYING:YTPlaying,ENDED:YTEnded,BUFFERING:3,PAUSED:2}};
function youtubeFixture() {
  let events, time=0, volume, destroyed=false;
  const target={
    playVideo(){},pauseVideo(){},setPlaybackRate(){},
    setVolume(value){volume=value;},getCurrentTime:()=>time,getDuration:()=>30,
  };
  globalThis.location={origin:'https://seele.example'};
  globalThis.window.YT=youtubeSDK;
  youtubeSDK.Player=class {
    constructor(_,options){events=options.events;}
    destroy(){destroyed=true;}
  };
  return {
    async ready(){await new Promise(setImmediate);events.onReady({target});},
    state(data,at=time){time=at;events.onStateChange({target,data});},
    get volume(){return volume;},
    get destroyed(){return destroyed;}
  };
}

test('embedded YouTube overlaps the next YouTube audio stream and stops after the fade',async t=>{
  const {audio,standBy}=setup({desktop:true});
  const player=youtubeFixture();
  let now=0;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setInterval']});
  audio.settings({volume:80,crossfade:4,mixer:{}});
  audio.embed('youtube',videoTrack);
  await player.ready();
  player.state(YTPlaying,26);
  t.mock.timers.tick(300);
  const next='https://cdn.example.com/next-youtube.m4a';
  standBy.readyState=3;
  audio.prepareMedia(next);
  await audio.crossfade(next,'direct',()=>true);
  assert.equal(audio.state.mode,'direct');
  assert.equal(player.destroyed,false);
  assert.equal(standBy.volume,0);
  now=2000;
  t.mock.timers.tick(40);
  assert.equal(player.volume,40);
  assert.equal(standBy.volume,.4);
  now=4000;
  t.mock.timers.tick(40);
  assert.equal(player.destroyed,true);
  assert.equal(standBy.volume,.8);
  audio.reset();
});
