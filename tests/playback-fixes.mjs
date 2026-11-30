import assert from 'node:assert/strict';
import test from 'node:test';
import {createAudio} from '../dist/audio.js';

function setup() {
  globalThis.window={};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',platform:'iPhone',maxTouchPoints:5}});
  globalThis.performance ??= {now:()=>Date.now()};
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,createElement:()=>({}),head:{append(){}}});
  const media=Object.assign(new EventTarget(),{paused:true,ended:false,currentTime:0,duration:NaN,crossOrigin:null,
    pause(){this.paused=true;},play(){this.paused=false;return Promise.resolve();},hasAttribute(){return false;},removeAttribute(){},load(){}});
  const audio=createAudio({audio:media,frame:{replaceChildren(){}}},{update(){},ended(){},error(){},message(){}});
  return {audio,media};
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
