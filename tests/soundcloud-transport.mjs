import assert from 'node:assert/strict';
import test from 'node:test';
import {createAudio} from '../dist/audio.js';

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
