import assert from 'node:assert/strict';
import {createAudio} from '../dist/audio.js';
import {createAndroidAudio} from '../dist/android-audio.js';

globalThis.window={};
globalThis.document=new EventTarget();
document.hidden=false;
Object.defineProperty(globalThis,'navigator',{value:{userAgent:'Android',platform:'Linux'}});

class BrowserAudio extends EventTarget {
  paused=true;
  attempts=[];
  hasAttribute(name){return name==='src'&&Boolean(this.src);}
  removeAttribute(){this.src='';}
  load(){}
  pause(){this.paused=true;}
  async play(){
    this.attempts.push(this.src);
    this.paused=false;
    this.dispatchEvent(new Event('playing'));
  }
}
let observe;
const commands=[];
let enhanced=false;
const android={
  available:()=>true,
  supportsControls:()=>enhanced,
  observe:callback=>{observe=callback;},
  send(type,body){
    commands.push({type,...body});
    return true;
  }
};
const element=new BrowserAudio();
const interruptions=[];
let completed=0;
const player=createAudio({audio:element,android,frame:{replaceChildren(){}}},{
  update(){},
  error(mode,position){interruptions.push({mode,position});},
  ended(){completed++;}
});
const source='https://ongaku.test/song.mp3';
const track={id:'song',title:'Song',duration:120};
assert.equal(await player.playMedia([source],'preview',{track}),false);
assert.deepEqual(commands,[]);
observe({track:{...track,kind:'preview'},event:'status',playing:true,position:400});
assert.equal(commands.at(-1).type,'stop');
assert.equal(player.state.android,false);

let pending=player.playMedia([{url:'https://ongaku.test/song.m3u8',hls:true},{url:source,hls:false}],'direct',{track});
const first=commands.findLast(c=>c.type==='play').item;
assert.deepEqual(first.urls,[source]);
let started=false;
pending.then(value=>{started=value;});
observe({track:{...first,playRequest:'stale'},event:'error'});
observe({track:first,event:'status',playing:true,position:0});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(started,false);
assert.equal(player.state.buffering,true);
observe({track:first,event:'status',playing:true,position:410,duration:120000});
assert.equal(await pending,true);
assert.equal(player.state.android,true);
assert.equal(player.state.time,.41);
assert.deepEqual(element.attempts,[]);

pending=player.playMedia([source],'direct',{track});
const second=commands.findLast(c=>c.type==='play').item;
assert.notEqual(first.playRequest,second.playRequest);
observe({track:second,event:'error'});
assert.equal(await pending,true);
assert.equal(commands.at(-1).type,'stop');
assert.equal(player.state.android,false);
assert.equal(player.state.isPlaying,true);
assert.deepEqual(element.attempts,[source]);
assert.deepEqual(interruptions,[]);
observe({track:second,event:'status',playing:true,position:500,duration:120000});
assert.equal(player.state.android,false);

const controller=new AbortController();
pending=player.playMedia([source],'direct',{track,signal:controller.signal});
controller.abort();
assert.equal(await pending,false);
assert.equal(commands.at(-1).type,'stop');
assert.deepEqual(element.attempts,[source]);

enhanced=true;
pending=player.playMedia([source],'direct',{track});
const third=commands.findLast(c=>c.type==='play').item;
observe({track:third,event:'status',playing:true,position:530,duration:120000,nextId:'next',previousId:'previous'});
assert.equal(await pending,true);
assert.equal(Boolean(player.skipAndroid('unprepared')),false);
assert.equal(player.skipAndroid('next'),true);
assert.deepEqual(commands.at(-1),{type:'skip-ready',id:'next',parent:'song'});
assert.equal(player.skipAndroid('previous'),true);
assert.equal(player.queueAndroid('song',[]),true);
assert.equal(Boolean(player.skipAndroid('next')),false);
observe({track:third,event:'ended',position:1000,duration:120000});
observe({track:third,event:'ended',position:1000,duration:120000});
assert.deepEqual(interruptions,[{mode:'direct',position:1}]);
assert.equal(completed,0);
observe({track:third,event:'status',playing:true,position:119000,duration:120000});
observe({track:third,event:'ended',position:120000,duration:120000});
observe({track:third,event:'ended',position:120000,duration:120000});
assert.equal(completed,1);
player.reset();
assert.equal(commands.at(-1).type,'release');

let graphAttempts=0;
window.SeeleNative={};
window.AudioContext=class {
  constructor(){graphAttempts++;throw new Error('No audio device in this test');}
};
const standby=new BrowserAudio();
const webViewPlayer=createAudio({audio:new BrowserAudio(),standby,frame:{replaceChildren(){}}},{update(){}});
webViewPlayer.settings({volume:80,crossfade:0});
webViewPlayer.unlock();
webViewPlayer.prepareMedia(source);
assert.equal(graphAttempts,0);
assert.equal(standby.src,source);
webViewPlayer.settings({volume:80,crossfade:4,mixer:{rain:{on:true}}});
webViewPlayer.unlock();
webViewPlayer.prepareMedia(source);
assert.equal(graphAttempts,1);
assert.equal(standby.src,source);

globalThis.window=new EventTarget();
document.documentElement={lang:'en'};
const messages=[], snapshots=[], controls=[];
const bridge=createAndroidAudio();
bridge.observe(event=>snapshots.push(event));
bridge.onControl(event=>controls.push(event));
let ready=0;
bridge.onReady(()=>ready++);
const port={postMessage:message=>messages.push(JSON.parse(message)),close(){}};
function connect(version,source=null) {
  const event=new Event('message');
  Object.assign(event,{data:'volna-native:'+version,ports:[port],source});
  window.dispatchEvent(event);
}
connect('v2',{});
assert.equal(bridge.available(),false);
connect('v1');
assert.equal(bridge.supportsControls(),false);
connect('v2');
assert.equal(bridge.supportsControls(),true);
assert.equal(ready,2);
assert.deepEqual(messages.slice(-2),[{type:'language',value:'en'},{type:'sync'}]);
port.onmessage({data:JSON.stringify({event:'control',action:'like',id:'1',track})});
port.onmessage({data:JSON.stringify({event:'status',playing:true,track})});
assert.deepEqual(controls,[{event:'control',action:'like',id:'1',track}]);
assert.deepEqual(snapshots,[{event:'status',playing:true,track}]);
console.log('Verified Android startup, browser fallback, ready-track skips and media action routing.');
