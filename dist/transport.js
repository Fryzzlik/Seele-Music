export function createPlayedHistory(key) {
  const tracks=[];
  let index=-1;
  function step(direction) {
    const track=tracks[index+direction];
    if(track)index+=direction;
    return track;
  }
  return {
    remember(track) {
      if(index>=0 && key(tracks[index])===key(track))return;
      tracks.splice(index+1);
      tracks.push(track);
      if(tracks.length>150)tracks.shift();
      index=tracks.length-1;
    },
    peek(direction) {
      return tracks[index+direction];
    },
    step,
    previous(current) {
      const latest=tracks[index];
      return latest && current && key(latest)!==key(current)?latest:step(-1);
    }
  };
}

export function shuffleOrder(items) {
  const order=items.slice();
  for(let i=order.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  return order;
}
export function shuffleCycle(items,current,same) {
  const order=shuffleOrder(items);
  if(order.length>1 && current && same(order[0],current))order.push(order.shift());
  return order;
}

export function trackSwipeDirection(dx,dy) {
  return Math.abs(dx)>=46 && Math.abs(dx)>Math.abs(dy)*1.35 ? Math.sign(dx) : 0;
}
export function bindTrackSwipe(element,onSwipe) {
  let start;
  let swallowClick=0;
  function clearDrag() {
    start=null;
    element.classList?.remove('track-dragging');
    element.style?.removeProperty('--track-drag');
  }
  element.addEventListener('pointerdown',event=>{
    if(!event.isPrimary || event.button!==0 ||
      event.target.closest('a,input,select,button:not([data-action="phone-player"])'))return;
    start={id:event.pointerId,x:event.clientX,y:event.clientY};
    swallowClick=0;
    // Capture on the original node so a tap still activates the phone player button.
    event.target.setPointerCapture?.(event.pointerId);
  });
  element.addEventListener('pointermove',event=>{
    if(start?.id!==event.pointerId)return;
    const dx=event.clientX-start.x, dy=event.clientY-start.y;
    if(!start.horizontal && Math.abs(dx)>9 && Math.abs(dx)>Math.abs(dy)*1.35)start.horizontal=true;
    if(!start.horizontal)return;
    element.classList?.add('track-dragging');
    element.style?.setProperty('--track-drag',Math.round(Math.max(-28,Math.min(28,dx*.22)))+'px');
  });
  const cancel=event=>{if(start?.id===event.pointerId)clearDrag();};
  element.addEventListener('pointercancel',cancel);
  element.addEventListener('lostpointercapture',cancel);
  element.addEventListener('pointerup',event=>{
    if(start?.id!==event.pointerId)return;
    const direction=trackSwipeDirection(event.clientX-start.x,event.clientY-start.y);
    clearDrag();
    if(!direction)return;
    swallowClick=performance.now()+450;
    onSwipe(direction);
  });
  element.addEventListener('click',event=>{
    if(event.detail && performance.now()<swallowClick) {
      event.preventDefault();
      event.stopImmediatePropagation();
      swallowClick=0;
    }
  },true);
}

// «Добавить в очередь»: эти треки всегда идут сразу после текущего, в том порядке, в каком их добавили.
// Если они уже стоят на месте, возвращает null.
export function placeNext(queue,index,list,same) {
  if(!list.length || list.every((track,i)=>queue[index+1+i] && same(queue[index+1+i],track)))return null;
  const rest=track=>!list.some(item=>same(item,track));
  const before=queue.slice(0,index+1).filter(rest);
  return {queue:[...before,...list,...queue.slice(index+1).filter(rest)],index:before.length-1};
}
