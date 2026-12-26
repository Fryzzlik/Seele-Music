import {rotationDevice,rotationMatrix} from './drag.js?v=4';

const TAU = Math.PI*2;
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

const goldenAngle = Math.PI*(3-Math.sqrt(5));
const sphereSizes = {dots:105,sphere:94};

// Equal-area sampling covers the complete shell, including both poles.
function makeDotSphere(count,radius,fine=false) {
  const minimumSize = fine ? .57 : .84;
  const sizeVariation = fine ? .54 : .60;
  return Array.from({length:count},(_,i)=>{
    const y=1-2*(i+.5)/count;
    const radial=Math.sqrt(1-y*y);
    const theta=i*goldenAngle;
    const x=Math.cos(theta)*radial;
    const z=Math.sin(theta)*radial;
    const texture=.5+.5*Math.sin(7*x-4*y+5*z+Math.sin(5*y));
    return {
      x:x*radius,y:y*radius,z:z*radius,
      r:minimumSize+texture*sizeVariation,
      a:.65+texture*.32,
      phase:3.6*x+2.5*y-2.2*z,
      bend:4.1*z-2.2*x+3.5*y
    };
  });
}
function makeParticles() {
  return Array.from({length:190},(_,i)=>{
    const h=1-2*(i+.5)/190;
    const a=i*Math.PI*(3-Math.sqrt(5));
    const radius=31+60*((i*83)%191)/191;
    const spread=radius*Math.sqrt(1-h*h);
    return {x:Math.cos(a)*spread*1.4,y:h*radius,z:Math.sin(a)*spread,r:.75+(i%13)/9,a:.35+(i%11)/20};
  });
}
const pointModels={dots:makeDotSphere(2600,sphereSizes.dots),sphere:makeDotSphere(3420,sphereSizes.sphere,true),particles:makeParticles()};
const lightModels={};

function projectFrom(matrix,cx,cy,scale) {
  const [a,b,c,d,e,f,g,h,i]=matrix;
  const camera=485;
  return (x,y,z)=>{
    const depth=g*x+h*y+i*z;
    const perspective=camera/(camera-depth);
    const zoom=scale*perspective;
    return [cx+(a*x+b*y+c*z)*zoom,cy+(d*x+e*y+f*z)*zoom,zoom,depth];
  };
}
// Точки ставим прямо в пиксели картинки. Раньше каждая точка была отдельным кругом, и на слабой
// видеокарте тысячи кругов в кадре оставляли 2-3 кадра в секунду на весь сайт.
let dots=null;
function pointField(ctx,kind,matrix,{time,level,rgb,cx,cy,scale,zoom:grow,step=1,ratio}) {
  const {width,height}=ctx.canvas;
  // На слабых устройствах рисуем каждую вторую точку (точки чуть крупнее, сфера выглядит так же).
  const all=pointModels[kind];
  const field=step>1?(lightModels[kind]||=all.filter((_,i)=>i%step===0)):all;
  if(dots?.width!==width || dots.height!==height) {
    const image=ctx.createImageData(width,height);
    dots={width,height,image,alpha:image.data,whole:new Uint32Array(image.data.buffer)};
  }
  const {alpha,whole,image}=dots;
  const [red,green,blue]=rgb.split(',').map(Number);
  whole.fill((blue<<16|green<<8|red)>>>0);
  const shellRadius=sphereSizes[kind];
  const [a,b,c,d,e,f,g,h,i]=matrix;
  for(const point of field) {
    // Displace along each point's own radial vector so there is no privileged side.
    const shape=shellRadius && time ? 1+.038*Math.sin(point.phase+time*1.13)+.018*Math.sin(point.bend-time*1.49) : 1;
    const ripple=!shellRadius && time ? 2.6*Math.sin(point.x*.038+point.y*.025+time*.89) : 0;
    const px=point.x*shape,py=point.y*shape,pz=point.z*shape+ripple;
    const z=g*px+h*py+i*pz;
    const zoom=grow*485/(485-z);
    const depthLight = shellRadius ? clamp(.56+.31*z/shellRadius,.19,.93) : clamp(.66+z/230,.30,1.0);
    const brightness=clamp(point.a*(depthLight+level*.35),0,1);
    if(brightness<.045)continue;
    const x=(cx+(a*px+b*py+c*pz)*zoom)*ratio-.5,y=(cy+(d*px+e*py+f*pz)*zoom)*ratio-.5;
    const radius=Math.max(.42,point.r*zoom*(.93+level*.19)*(step>1?1.25:1))*ratio;
    const reach=radius+.5;
    const left=Math.max(0,Math.ceil(x-reach)),right=Math.min(width-1,Math.floor(x+reach));
    const top=Math.max(0,Math.ceil(y-reach)),bottom=Math.min(height-1,Math.floor(y+reach));
    for(let row=top;row<=bottom;row++) {
      const dy=row-y;
      for(let column=left;column<=right;column++) {
        const dx=column-x;
        const cover=reach-Math.sqrt(dx*dx+dy*dy);
        if(cover<=0)continue;
        const at=(row*width+column)*4+3;
        alpha[at]+=(255-alpha[at])*brightness*(cover<1?cover:1);
      }
    }
  }
  ctx.putImageData(image,0,0);
}
function trace(ctx,steps,makePoint,project) {
  ctx.beginPath();
  for(let i=0;i<=steps;i++) {
    const [x,y]=project(...makePoint(i/steps,i));
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.stroke();
}
function drawStructure(ctx,kind,project,{time,real,bins,rgb,scale}) {
  if(kind==='rings') {
    for(let i=0;i<7;i++) {
      ctx.strokeStyle='rgba('+rgb+','+(.82-i*.085)+')';
      ctx.lineWidth=Math.max(.75,scale*1.7);
      const r=25+14*i;
      const tilt=i*.48+time*.16;
      trace(ctx,68,t=>[Math.cos(t*TAU)*r,Math.sin(t*TAU)*r*Math.cos(tilt),Math.sin(t*TAU)*r*Math.sin(tilt)],project);
    }
    return;
  }
  if(kind==='waveform') {
    for(let line=0;line<4;line++) {
      ctx.strokeStyle='rgba('+rgb+','+(.79-line*.14)+')';
      ctx.lineWidth=Math.max(.85,scale*1.4);
      trace(ctx,110,(k,i)=>{
        const intensity=real ? bins[i]/255 : .66;
        const buzz=Math.cos(k*17-time*1.6+line*.8)*intensity+.22*Math.sin(k*34+time);
        return [276*(k-.5),Math.sin(k*Math.PI)*buzz*55+(line-1.5)*7,(line-1.5)*16];
      },project);
    }
    return;
  }
  for(let i=0;i<41;i++) {
    const sample=real?bins[i*3]/255:.19+.17*Math.abs(Math.sin(i*.59+time*1.4));
    const length=(14+sample*162)*Math.sin((i+2)/44*Math.PI);
    const x=(i-20)*6.45;
    const z=15*Math.sin(i*.15);
    ctx.lineCap='round';
    ctx.strokeStyle='rgba('+rgb+','+(.43+.54*sample)+')';
    ctx.lineWidth=Math.max(1,scale*3.75);
    trace(ctx,1,t=>[x,length*(t-.5),z],project);
  }
}

export function startVisualizer({canvas,audio,data,visible,color}) {
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const bins=new Uint8Array(256);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  // Телефоны и слабые устройства: реже кадры, меньше точек и пикселей — визуализатор сильно грузил процессор.
  const light=matchMedia('(max-width: 700px)').matches || (navigator.deviceMemory||8)<=4 || (navigator.hardwareConcurrency||8)<=4;
  // Плавность подбираем сами: если устройство успевает, рисуем до 60 кадров, если нет, 30.
  let frameGap=15,last=0,previous=0,average=16,pulse=1,orbs=[],glow='';
  function paint(now) {
    requestAnimationFrame(paint);
    const passed=now-previous;
    previous=now;
    if(document.hidden || !visible())return;
    if(passed<200)average+=(passed-average)*.03;
    if(average>24)frameGap=31;else if(average<18)frameGap=15;
    if(now-last<frameGap)return;
    // Скорость «дыхания» одинаковая при любом числе кадров.
    const ease=1-Math.pow(.81,Math.min(200,now-last)/(light?50:33));
    last=now;
    const animated=!reduce.matches && data.style.animate;
    const real=audio.bins(bins);
    let bass=0;
    if(real)for(let i=1;i<20;i++)bass+=bins[i];
    const level=bass/(19*255);
    const goal=audio.state.isPlaying && animated ? 1+(real?level*.19:.035*Math.sin(now*.004)) : 1;
    pulse+=(goal-pulse)*ease;
    // --pulse ставим только самим «сферам», а не всей странице: иначе браузер пересчитывал стили всех элементов 30 раз в секунду.
    if(!orbs.length || !orbs[0].isConnected)orbs=[...document.querySelectorAll('.orb,.vibe-orb')];
    const value=pulse.toFixed(3);
    for(const orb of orbs)orb.style.setProperty('--pulse',value);
    if(data.visual==='none')return;
    const {clientWidth:w,clientHeight:h}=canvas;
    if(!w||!h)return;
    const ratio=Math.min(window.devicePixelRatio||1,light?1.5:2);
    const pixelWidth=Math.round(w*ratio),pixelHeight=Math.round(h*ratio);
    if(canvas.width!==pixelWidth || canvas.height!==pixelHeight) {
      canvas.width=pixelWidth;
      canvas.height=pixelHeight;
    }
    const shell=Object.hasOwn(sphereSizes,data.visual);
    const scale=shell ? Math.min(w/270,h/254) : Math.min(w/355,h/225);
    const cx=w*.5,cy=h*.485;
    const pose=rotationMatrix(data.style.visualRotation[rotationDevice()]);
    const zoom=scale*(shell?Math.min(pulse,1.085):pulse);
    const frame={ratio,zoom,time:animated?now*.001*data.style.speed/100:0,level,rgb:color(),cx,cy,scale,real,bins};
    frame.step=light?2:1;
    const points=Object.hasOwn(pointModels,data.visual);
    // Мягкий свет за точками не меняется от кадра к кадру: это обычный фон, а не рисунок.
    const halo=points?'radial-gradient(circle '+Math.round(145*scale)+'px at 50% 48.5%,rgba('+frame.rgb+',.09),transparent)':'';
    if(glow!==halo)canvas.style.background=glow=halo;
    if(points) {pointField(ctx,data.visual,pose,frame);return;}
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    drawStructure(ctx,data.visual,projectFrom(pose,cx,cy,zoom),frame);
  }
  requestAnimationFrame(paint);
}

