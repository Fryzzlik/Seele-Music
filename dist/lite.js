// Облегчённый режим: без размытия и декоративных движений. Включается сам, если устройство не успевает рисовать,
// или вручную в настройках. Запоминается только на этом устройстве: на другом может всё летать.
const key='seele.lite';
let choice=null;
try {choice=localStorage.getItem(key);} catch {}

function show() {
  document.documentElement.toggleAttribute('data-lite',choice==='on' || choice==='auto');
}
function remember(value) {
  choice=value;
  try {localStorage.setItem(key,value);} catch {}
  show();
}
show();

export const liteMode=()=>choice==='on' || choice==='auto';
export const setLiteMode=enabled=>remember(enabled?'on':'off');

// Сколько кадров в секунду получается за три секунды. null, если вкладку прятали: такой замер нечестный.
function measure() {
  return new Promise(done=>{
    let frames=0,start=0,hidden=document.hidden;
    const tick=now=>{
      if(!start)start=now;else frames++;
      hidden||=document.hidden;
      if(hidden)done(null);
      else if(now-start<3000)requestAnimationFrame(tick);
      else done(frames*1000/(now-start));
    };
    requestAnimationFrame(tick);
  });
}
// Порог ниже 30: ровно 30 кадров телефон держит сам, когда бережёт батарею, и это не тормоза.
export function watchSpeed(slow) {
  if(choice)return;
  let bad=0,checks=0;
  const check=async()=>{
    if(choice || checks>=8)return;
    if(!document.hidden) {
      const speed=await measure();
      if(speed!==null) {
        checks++;
        bad=speed<26?bad+1:0;
        if(bad>=2 && !choice) {remember('auto');slow();return;}
      }
    }
    setTimeout(check,bad?3000:15000);
  };
  setTimeout(check,6000);
}
