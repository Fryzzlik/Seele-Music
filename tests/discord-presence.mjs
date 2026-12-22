import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {createDiscordPresence} from '../desktop/discord-presence.cjs';

const id='123456789012345678';
const track={
  playing:true, title:'Example Song', artist:'Example Artist', source:'soundcloud',
  cover:'https://i1.sndcdn.com/artworks-example-large.jpg'
};

function fixture() {
  const commands=[];
  const presence=createDiscordPresence({connect(){
    const socket=new EventEmitter();
    socket.write=frame=>{
      const size=frame.readUInt32LE(4);
      assert.equal(frame.length,8+size);
      commands.push({opcode:frame.readUInt32LE(),data:JSON.parse(frame.subarray(8))});
    };
    socket.destroy=()=>socket.emit('close');
    socket.end=socket.destroy;
    queueMicrotask(()=>{
      socket.emit('connect');
      const body=Buffer.from(JSON.stringify({cmd:'DISPATCH',evt:'READY'}));
      const header=Buffer.alloc(8);
      header.writeUInt32LE(1);
      header.writeUInt32LE(body.length,4);
      socket.emit('data',header.subarray(0,6));
      socket.emit('data',Buffer.concat([header.subarray(6),body]));
    });
    return socket;
  }});
  return {presence,commands,last:()=>commands.at(-1)?.data.args?.activity};
}

test('Discord gets no listening information until explicitly enabled',async ()=>{
  const {presence,commands}=fixture();
  presence.update(track);
  presence.configure(true,'invalid');
  presence.update(track);
  await new Promise(setImmediate);
  assert.deepEqual(commands,[]);
});

test('Discord reports track, source, cover and Seele, and clears on pause or opt-out',async ()=>{
  const {presence,commands,last}=fixture();
  try {
    presence.configure(true,id);
    presence.update(track);
    await new Promise(setImmediate);
    assert.deepEqual(commands[0],{opcode:0,data:{v:1,client_id:id}});
    assert.deepEqual(last(),{
      type:2,details:'Example Song',state:'Example Artist · SoundCloud',
      assets:{
        large_image:track.cover,large_text:'Example Song',
        small_image:'https://seele-music.cc/assets/icon-192.png',small_text:'Seele'
      }
    });
    const count=commands.length;
    presence.update(track);
    assert.equal(commands.length,count);
    presence.update({...track,playing:false});
    assert.equal(last(),null);
    presence.update({...track,source:'youtube',cover:'blob:https://seele-music.cc/private-cover'});
    assert.equal(last().state,'Example Artist · YouTube');
    assert.equal(last().assets.large_image,last().assets.small_image);
    const uploaded='/api/community/tracks/11111111-2222-4333-8444-555555555555/cover?v=2';
    presence.update({...track,source:'seele',cover:uploaded});
    assert.equal(last().state,'Example Artist · Seele');
    assert.equal(last().assets.large_image,'https://seele-music.cc'+uploaded);
    presence.update({...track,source:'seele',cover:'/api/account/likes'});
    assert.equal(last().assets.large_image,last().assets.small_image);
    presence.configure(false,id);
    assert.equal(last(),null);
    const disabledCount=commands.length;
    presence.update(track);
    assert.equal(commands.length,disabledCount);
  } finally {presence.close();}
});
