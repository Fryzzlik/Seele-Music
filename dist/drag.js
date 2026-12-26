export const phoneViewport = typeof matchMedia === 'function' ? matchMedia('(max-width:640px)') : {matches:false};
const devices = ['phone','desktop'];
const identity = () => [0,0,0,1];

function unit(q) {
  const magnitude = Math.hypot(...q);
  return Number.isFinite(magnitude) && magnitude > 1e-9 ? q.map(value=>value/magnitude) : identity();
}
export function visualRotations(raw) {
  return Object.fromEntries(devices.map(device=>{
    const old=raw?.[device];
    return [device,Array.isArray(old) && old.length===4 && old.every(Number.isFinite) ? unit(old) : identity()];
  }));
}
export const rotationDevice = () => phoneViewport.matches ? 'phone' : 'desktop';

export function rotateBy(current,dx,dy) {
  const angle=Math.hypot(dx,dy);
  if(!angle)return current;
  // Screen-space axes keep the gesture direct regardless of the current pose.
  const sin=Math.sin(angle/2)/angle;
  const ax=-dy*sin, ay=dx*sin, aw=Math.cos(angle/2);
  const [x,y,z,w]=current;
  return unit([
    aw*x+ax*w+ay*z,
    aw*y+ay*w-ax*z,
    aw*z+ax*y-ay*x,
    aw*w-ax*x-ay*y
  ]);
}
export function rotationMatrix([x,y,z,w]) {
  return [
    1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),
    2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),
    2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)
  ];
}
export function bindVisualRotation(stage,grab,getStyle,save) {
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  let pointer=null, trail=[], spin=0;
  function move(dx,dy) {
    const rotations = getStyle().visualRotation;
    const device = rotationDevice();
    rotations[device] = rotateBy(rotations[device],dx,dy);
  }
  // После быстрого рывка фигура крутится дальше и плавно останавливается.
  function stopSpin() {
    if(!spin)return;
    cancelAnimationFrame(spin);
    spin=0;
    save();
  }
  function coast(time) {
    trail=trail.filter(step=>time-step.time<90);
    const span=Math.max(30,time-(trail[0]?.time ?? time)+16);
    let vx=0,vy=0;
    for(const step of trail){vx+=step.dx/span;vy+=step.dy/span;}
    trail=[];
    const speed=Math.hypot(vx,vy);
    // Скорость в радианах за миллисекунду. Медленное движение просто останавливаем.
    if(still.matches || speed<.0006)return false;
    // Сама фигура крутится на 20% медленнее, чем её толкнули: так спокойнее.
    const limit=.8*Math.min(1,.016/speed);
    vx*=limit;vy*=limit;
    let last=performance.now();
    const turn=now=>{
      const passed=Math.min(50,Math.max(0,now-last));
      last=now;
      move(vx*passed,vy*passed);
      const slow=Math.exp(-passed/420);
      vx*=slow;vy*=slow;
      if(Math.hypot(vx,vy)<.00004){spin=0;save();}
      else spin=requestAnimationFrame(turn);
    };
    spin=requestAnimationFrame(turn);
    return true;
  }
  function reset() {
    stopSpin();
    getStyle().visualRotation[rotationDevice()]=identity();
    save();
  }
  grab.addEventListener('pointerdown',event=>{
    if(!event.isPrimary || event.button!==0 || pointer)return;
    stopSpin();
    trail=[];
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY,changed:false};
    grab.setPointerCapture(event.pointerId);
    stage.classList.add('dragging');
  });
  grab.addEventListener('pointermove',event=>{
    if(pointer?.id!==event.pointerId)return;
    const rate=4.5/Math.max(180,Math.min(stage.clientWidth,stage.clientHeight));
    const dx=event.clientX-pointer.x;
    const dy=event.clientY-pointer.y;
    if(!dx&&!dy)return;
    move(dx*rate,dy*rate);
    trail.push({time:event.timeStamp,dx:dx*rate,dy:dy*rate});
    if(trail.length>40)trail.shift();
    pointer.x=event.clientX;
    pointer.y=event.clientY;
    pointer.changed=true;
  });
  function finish(event) {
    if(pointer?.id!==event.pointerId)return;
    if(pointer.changed && !(event.type==='pointerup' && coast(event.timeStamp)))save();
    pointer=null;
    stage.classList.remove('dragging');
  }
  ['pointerup','pointercancel','lostpointercapture'].forEach(name=>grab.addEventListener(name,finish));
  grab.addEventListener('dblclick',reset);
  grab.addEventListener('keydown',event=>{
    const direction={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
    if(!direction && !['Home','Escape'].includes(event.key))return;
    event.preventDefault();
    event.stopPropagation();
    if(!direction){reset();return;}
    stopSpin();
    const step=(event.shiftKey?22:7)*Math.PI/180;
    move(direction[0]*step,direction[1]*step);
    save();
  });
  phoneViewport.addEventListener('change',()=>{
    if(pointer && grab.hasPointerCapture(pointer.id))grab.releasePointerCapture(pointer.id);
  });
  return {reset};
}

