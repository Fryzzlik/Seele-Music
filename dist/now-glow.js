// Живой фон открытого плеера: цветные капли медленно плавают, сливаются и снова расходятся, как в лава-лампе.
// Форму капель считаем на крошечной картинке и растягиваем: выходит мягко, и телефон почти не нагружается.
const frameGap=33;
const TAU=Math.PI*2;
// Размер капли, середина её пути, размах и период по каждой оси (в секундах), сдвиг начала.
const drops=[
  {r:.42*1.18,x:.22,y:.80,dx:.26,dy:.15,tx:23,ty:31,at:0},
  {r:.38*1.18,x:.78,y:.72,dx:.27,dy:.19,tx:29,ty:21,at:2.1},
  {r:.33*1.18,x:.50,y:.92,dx:.40,dy:.13,tx:19,ty:26,at:4.0},
  {r:.30*1.18,x:.52,y:.62,dx:.36,dy:.22,tx:26,ty:17,at:1.2},
  {r:.35*1.18,x:.16,y:.14,dx:.24,dy:.14,tx:27,ty:22,at:3.3},
  {r:.31*1.18,x:.84,y:.20,dx:.26,dy:.20,tx:21,ty:28,at:5.2},
  {r:.25*1.18,x:.50,y:.42,dx:.44,dy:.38,tx:33,ty:37,at:.6}
];

function surface(width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingQuality='high';
  return [canvas,ctx];
}
// Цвета обложки: сжимаем её до нескольких точек, делаем сочнее и ярче, а белому ставим потолок ради текста.
function coverColors(image,accent) {
  // Красим сами четыре на четыре точки и только потом растягиваем: иначе на тёмных местах видны рваные полосы.
  let [small,ctx]=surface(4,4);
  const fill=(mode,color,alpha=1)=>{
    ctx.globalCompositeOperation=mode;
    ctx.globalAlpha=alpha;
    ctx.fillStyle=color;
    ctx.fillRect(0,0,4,4);
  };
  fill('source-over','rgb('+accent+')');
  if(image) {
    let from=image,side=Math.min(image.naturalWidth,image.naturalHeight);
    let x=(image.naturalWidth-side)/2,y=(image.naturalHeight-side)/2;
    for(const size of [64,16,8]) {
      const [next,draw]=surface(size,size);
      draw.drawImage(from,x,y,side,side,0,0,size,size);
      from=next;side=size;x=y=0;
    }
    ctx.drawImage(from,0,0,4,4);
    // Почти чёрная обложка светится цветом темы.
    fill('lighten','rgb('+accent+')',.16);
    fill('saturation','hsl(0 100% 50%)',.45);
    fill('color-dodge','rgb(140,140,140)');
  }
  fill('multiply','rgb(180,180,180)');
  const [canvas,big]=surface(48,48);
  big.drawImage(small,.5,.5,3,3,0,0,48,48);
  return canvas;
}

export function createNowGlow({box,active,accent}) {
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  const [canvas,ctx]=surface(1,1);
  const [mask,maskCtx]=surface(1,1);
  let shape,colors=null,before=null,changed=0,last=0,frame=0,wanted;
  // Начинаем каждый раз с нового места, чтобы картина не повторялась.
  const offset=Math.random()*600;

  function resize() {
    const w=box.clientWidth,h=box.clientHeight;
    if(!w || !h)return false;
    const scale=Math.sqrt(16000/(w*h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(canvas.width!==width || canvas.height!==height) {
      canvas.width=mask.width=width;
      canvas.height=mask.height=height;
      shape=maskCtx.createImageData(width,height);
    }
    return true;
  }
  function draw(now) {
    if(!colors || !resize())return;
    const {width,height}=canvas;
    const time=now/1500+offset; // в 1,5 раза медленнее, чем периоды в таблице капель
    const unit=Math.min(Math.max(width,height*.55),height);
    const placed=drops.map(drop=>{
      const radius=drop.r*unit*(1+.12*Math.sin(time*TAU/13+drop.at*3));
      return {
        x:(drop.x+drop.dx*Math.sin(time*TAU/drop.tx+drop.at))*width,
        y:(drop.y+drop.dy*Math.cos(time*TAU/drop.ty+drop.at*1.7))*height,
        reach:1/(radius*radius)
      };
    });
    const pixels=shape.data;
    for(let y=0,at=3;y<height;y++)for(let x=0;x<width;x++,at+=4) {
      let field=0;
      for(const drop of placed) {
        const dx=x-drop.x,dy=y-drop.y;
        const near=1-(dx*dx+dy*dy)*drop.reach;
        if(near>0)field+=near*near;
      }
      // Вокруг капли слабое сияние, сама капля с мягким краем: рядом стоящие края тянутся друг к другу и сливаются.
      const edge=Math.max(0,Math.min(1,(field-.04)/.72));
      pixels[at]=255*Math.min(1,field*.22+edge*edge*(3-2*edge)*.78);
    }
    maskCtx.putImageData(shape,0,0);
    const mix=Math.min(1,(now-changed)/1400);
    ctx.globalCompositeOperation='copy';
    ctx.globalAlpha=1;
    ctx.drawImage(before && mix<1?before:colors,0,0,width,height);
    ctx.globalCompositeOperation='source-over';
    if(before && mix<1) {
      ctx.globalAlpha=mix;
      ctx.drawImage(colors,0,0,width,height);
      ctx.globalAlpha=1;
    } else before=null;
    ctx.globalCompositeOperation='destination-in';
    ctx.drawImage(mask,0,0);
  }
  function tick(now) {
    frame=0;
    if(!active())return;
    if(!document.hidden && now-last>=frameGap-4) {
      last=now;
      draw(now);
    }
    // Если в системе отключены анимации, капли стоят: рисуем только до конца смены цвета.
    if(!still.matches || before || now-changed<1500)frame=requestAnimationFrame(tick);
  }
  const start=()=>{if(!frame)frame=requestAnimationFrame(tick);};
  window.addEventListener('resize',start);

  return {
    show(art) {
      if(canvas.parentNode!==box)box.replaceChildren(canvas);
      start();
      if(wanted===art && colors)return;
      wanted=art;
      const use=image=>{
        if(wanted!==art)return;
        before=colors;
        colors=coverColors(image,accent());
        changed=performance.now();
        start();
      };
      if(!art){use(null);return;}
      const image=new Image();
      image.onload=()=>use(image.naturalWidth?image:null);
      image.onerror=()=>use(null);
      image.src=art;
    },
    hide() {box.replaceChildren();}
  };
}
