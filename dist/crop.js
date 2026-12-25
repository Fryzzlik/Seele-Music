// Выбор части фото: картинку двигают мышью или пальцем, приближают колёсиком, двумя пальцами или ползунком.
// Возвращает область исходной картинки {x,y,width,height} или null, если человек передумал.
export function cropImage(dialog,image,{ratio=3,title='',note='',band=0,round=false}={}) {
  const {naturalWidth:w,naturalHeight:h}=image, most=5;
  const hidden=[...dialog.children].filter(node=>!node.hidden);
  const box=document.createElement('div');
  box.className='crop-box';
  box.innerHTML='<h2></h2><p class="crop-note"></p><div class="crop-stage" tabindex="0" role="group"></div>'+
    '<label class="crop-zoom"><span>Масштаб</span><input class="range" type="range" min="0" max="100" value="0" step="1"></label>'+
    '<div class="form-actions"><button type="button" class="outline-button">Отмена</button><button type="button" class="primary-button">Готово</button></div>';
  box.querySelector('h2').textContent=title;
  box.querySelector('p').textContent=note;
  const stage=box.querySelector('.crop-stage'), slider=box.querySelector('input'), [cancel,done]=box.querySelectorAll('button');
  stage.style.aspectRatio=ratio;
  stage.setAttribute('aria-label',title);
  image.className='crop-image';image.alt='';image.draggable=false;
  stage.append(image);
  // Полоса, которая видна и на широком экране компьютера.
  if(band) {
    const line=document.createElement('i');
    line.className='crop-band';
    line.style.height=band*100+'%';
    stage.append(line);
  }
  // Круг, который останется от аватарки.
  if(round) {
    stage.classList.add('square');
    const circle=document.createElement('i');
    circle.className='crop-circle';
    stage.append(circle);
  }
  for(const node of hidden)node.hidden=true;
  dialog.append(box);
  dialog.scrollTop=0;

  // Середина выбранной области в долях картинки и увеличение: так вид не сбивается при повороте телефона.
  const wide=Math.min(w,h*ratio), tall=wide/ratio;
  let zoom=1, cx=w/2, cy=h/2;
  const clamp=(value,low,high)=>Math.min(high,Math.max(low,value));
  const area=()=>({width:wide/zoom,height:tall/zoom,x:cx-wide/zoom/2,y:cy-tall/zoom/2});
  function draw() {
    zoom=clamp(zoom,1,most);
    cx=clamp(cx,wide/zoom/2,w-wide/zoom/2);
    cy=clamp(cy,tall/zoom/2,h-tall/zoom/2);
    const {x,y,width}=area(), scale=stage.clientWidth/width;
    image.style.width=w*scale+'px';
    image.style.height=h*scale+'px';
    image.style.transform='translate('+-x*scale+'px,'+-y*scale+'px)';
    slider.value=Math.log(zoom)/Math.log(most)*100;
    slider.style.setProperty('--range',slider.value+'%');
  }
  // Приближаем к точке под пальцами или курсором, а не к середине.
  function zoomTo(next,clientX,clientY) {
    const rect=stage.getBoundingClientRect(), before=area();
    const px=clientX===undefined?.5:(clientX-rect.left)/rect.width, py=clientY===undefined?.5:(clientY-rect.top)/rect.height;
    const fx=before.x+before.width*px, fy=before.y+before.height*py;
    zoom=clamp(next,1,most);
    cx=fx+wide/zoom*(.5-px);
    cy=fy+tall/zoom*(.5-py);
    draw();
  }
  const points=new Map();
  const spread=()=>{const [a,b]=[...points.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,size:Math.max(20,Math.hypot(a.x-b.x,a.y-b.y))};};
  const move=(dx,dy)=>{const scale=stage.clientWidth/area().width;cx-=dx/scale;cy-=dy/scale;draw();};
  stage.addEventListener('pointerdown',event=>{
    if(event.button || points.size>1)return;
    stage.setPointerCapture(event.pointerId);
    points.set(event.pointerId,{x:event.clientX,y:event.clientY});
    stage.classList.add('moving');
  });
  stage.addEventListener('pointermove',event=>{
    const old=points.get(event.pointerId);
    if(!old)return;
    const now={x:event.clientX,y:event.clientY};
    if(points.size===1) {
      points.set(event.pointerId,now);
      move(now.x-old.x,now.y-old.y);
      return;
    }
    const before=spread();
    points.set(event.pointerId,now);
    const after=spread();
    move(after.x-before.x,after.y-before.y);
    zoomTo(zoom*after.size/before.size,after.x,after.y);
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,event=>{
    points.delete(event.pointerId);
    if(!points.size)stage.classList.remove('moving');
  });
  // Жест внутри фото не должен закрывать окно или прокручивать страницу.
  for(const name of ['touchstart','touchmove'])stage.addEventListener(name,event=>{event.stopPropagation();if(event.cancelable)event.preventDefault();},{passive:false});
  stage.addEventListener('wheel',event=>{event.preventDefault();zoomTo(zoom*Math.exp(-event.deltaY*.0015),event.clientX,event.clientY);},{passive:false});
  stage.addEventListener('keydown',event=>{
    const step={ArrowLeft:[12,0],ArrowRight:[-12,0],ArrowUp:[0,12],ArrowDown:[0,-12]}[event.key];
    if(!step)return;
    event.preventDefault();event.stopPropagation();
    move(...step);
  });
  slider.addEventListener('input',()=>zoomTo(most**(slider.value/100)));

  return new Promise(resolve=>{
    const resize=new ResizeObserver(draw);
    function finish(result) {
      resize.disconnect();
      dialog.removeEventListener('cancel',back,true);
      dialog.removeEventListener('keydown',escape,true);
      dialog.removeEventListener('close',closed);
      box.remove();
      for(const node of hidden)node.hidden=false;
      resolve(result);
    }
    // Escape и «Назад» возвращают к профилю, а не закрывают его.
    const back=event=>{event.preventDefault();event.stopImmediatePropagation();finish(null);};
    const escape=event=>{if(event.key==='Escape')back(event);};
    const closed=()=>finish(null);
    dialog.addEventListener('cancel',back,true);
    dialog.addEventListener('keydown',escape,true);
    dialog.addEventListener('close',closed);
    cancel.addEventListener('click',()=>finish(null));
    done.addEventListener('click',()=>finish(area()));
    resize.observe(stage);
    draw();
    stage.focus({preventScroll:true});
  });
}
