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
  const audio=createAudio({audio:media,standby:standBy,frame:{replaceChildren(){}}},
    {update(){},ended(){},error(kind,at){errors.push({kind,at});},message(){}});
  return {audio,media,standBy,errors};
}
test('iPhone keeps the media element out of Web Audio (no CORS mode)', () => {
  const {media}=setup();
  assert.equal(media.crossOrigin,null);
});
test('seeking works before the duration is known', async () => {
  const {audio,media}=setup();
  assert.equal(await audio.playMedia(['https://cdn.example.com/a.mp3'],'sc-direct'),true);
  audio.seek(42);
  assert.equal(media.currentTime,42);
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
  await audio.playMedia(['https://cdn.example.com/b.mp3'],'direct');
  assert.equal(media.paused,true);
  assert.equal(standBy.src,'https://cdn.example.com/b.mp3');
  assert.equal(standBy.starts,1);
});
