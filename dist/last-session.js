// Последняя песня: что играло, на какой секунде и какая была очередь. Хранится только на этом устройстве.
// Очередь пишется при смене трека, а секунда отдельно: она меняется часто и занимает мало места.
const queueSize=100, step=5;
export function createLastSession(profile,{storage=globalThis.localStorage}={}) {
  const base='seele.last.'+(profile||'default'), placeKey=base+'.place', offKey=base+'.off';
  let written='', place={id:'',time:-1};
  const read=key=>{try {return JSON.parse(storage.getItem(key));} catch {return null;}};
  const write=(key,value)=>{try {storage.setItem(key,JSON.stringify(value));} catch {}};
  const enabled=()=>{try {return storage.getItem(offKey)!=='1';} catch {return false;}};
  function forget() {
    written='';place={id:'',time:-1};
    try {storage.removeItem(base);storage.removeItem(placeKey);} catch {}
  }
  function save({track,queue,index,time=0,total=0,...extra},{force=false}={}) {
    if(!track?.id || !enabled())return;
    const start=Math.max(0,index-20), part=queue.slice(start,start+queueSize);
    const key=[track.id,index,queue.length,part.at(-1)?.id,extra.wave].join('|');
    if(key!==written) {
      written=key;
      write(base,{track,queue:part,index:Math.max(0,index-start),start,size:queue.length,...extra});
    }
    if(!force && place.id===track.id && Math.abs(place.time-time)<step)return;
    place={id:track.id,time};
    write(placeKey,{id:track.id,time:Math.round(time*10)/10,total});
  }
  function load() {
    if(!enabled())return null;
    const saved=read(base), at=read(placeKey);
    if(typeof saved?.track?.id!=='string' || typeof saved.track.title!=='string')return null;
    const total=Number(at?.total)||Number(saved.track.duration)||0;
    let time=at?.id===saved.track.id?Number(at.time)||0:0;
    // Песню почти дослушали или только включили: начнём сначала.
    if(time<3 || total && time>total-5)time=0;
    const queue=(Array.isArray(saved.queue)?saved.queue:[]).filter(item=>typeof item?.id==='string');
    return {...saved,queue,index:Number(saved.index)||0,time,total};
  }
  return {enabled,save,load,forget,setEnabled(value) {
    try {if(value)storage.removeItem(offKey);else storage.setItem(offKey,'1');} catch {}
    if(!value)forget();
  }};
}
