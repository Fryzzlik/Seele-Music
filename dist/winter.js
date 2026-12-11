const endpoint='/api/site/winter';
const preferenceKey='seele.winter-theme';
let siteWinterEnabled=false;
let personalWinterEnabled=true;
try {personalWinterEnabled=localStorage.getItem(preferenceKey)!=='off';} catch {}

async function winterRequest(enabled) {
  const options=typeof enabled==='boolean'?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled})
  }:{};
  const response=await fetch(endpoint,options);
  if(!response.ok)throw new Error('winter_theme_unavailable');
  return (await response.json()).enabled===true;
}

function showWinter() {
  document.documentElement.toggleAttribute('data-winter',siteWinterEnabled && personalWinterEnabled);
}

export function winterPreference() {
  return personalWinterEnabled;
}

export function setWinterPreference(enabled) {
  personalWinterEnabled=enabled;
  try {localStorage.setItem(preferenceKey,enabled?'on':'off');} catch {}
  showWinter();
}

export function watchWinterTheme() {
  let latest=Symbol(),updatedAt=0;
  document.addEventListener('seele-winter-change',event=>{
    latest=Symbol();
    updatedAt=Date.now();
    siteWinterEnabled=event.detail;
    showWinter();
  });
  async function refresh() {
    if(document.hidden || !navigator.onLine || Date.now()-updatedAt<30000)return;
    updatedAt=Date.now();
    const request=latest=Symbol();
    try {
      const enabled=await winterRequest();
      if(request===latest) {
        siteWinterEnabled=enabled;
        showWinter();
      }
    } catch {}
  }
  refresh();
  setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
}

export async function bindWinterControl(panel) {
  const box=panel.querySelector('[data-winter-control]');
  if(!box)return;
  const button=box.querySelector('button'),status=box.querySelector('[role="status"]');
  let enabled;
  function show() {
    button.textContent=enabled?'Выключить зимнюю тему':'Включить зимнюю тему';
    button.setAttribute('aria-pressed',String(enabled));
  }
  button.addEventListener('click',async()=>{
    button.disabled=true;
    status.hidden=true;
    try {
      enabled=await winterRequest(typeof enabled==='boolean'?!enabled:undefined);
      show();
      document.dispatchEvent(new CustomEvent('seele-winter-change',{detail:enabled}));
      status.textContent=enabled?'Зимняя тема включена для всех.':'Зимняя тема выключена для всех.';
    } catch {status.textContent='Не удалось обновить зимнюю тему.';}
    finally {button.disabled=false;status.hidden=false;}
  });
  try {enabled=await winterRequest();show();}
  catch {button.textContent='Повторить';status.textContent='Не удалось загрузить зимнюю тему.';status.hidden=false;}
  finally {button.disabled=false;}
}
