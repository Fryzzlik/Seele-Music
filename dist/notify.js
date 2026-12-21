// Уведомления о личных сообщениях. В браузере их показывает service worker (даже когда сайт закрыт),
// в приложении для Windows — сама страница, пока Seele запущен или свёрнут в трей.
// В приложении для Android (с версии 4.15) их принимает само приложение, см. SeeleMessages.java.
const OFF='seele-notify-off', HINT='seele-notify-hint';
const read=key=>{try {return localStorage.getItem(key)||'';} catch {return '';}};
const write=(key,value)=>{try {if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);} catch {}};
const bytes=text=>Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')),letter=>letter.charCodeAt(0));

export function createNotices({send,opened,changed}) {
  let serverKey='', pushed=false, phone=null, asked=null;
  const app=typeof window.SeeleNative?.messages==='function'?window.SeeleNative:null;
  const tellApp=(command,value='')=>{try {app.messages(command,value,document.documentElement.lang||'ru');} catch {}};
  const appState=()=>{try {const value=app.messageState();return value==='on' && read(OFF)?'off':value;} catch {return 'none';}};
  const supported=typeof Notification==='function' && !window.SeeleNative;
  // iPhone разрешает уведомления только сайту, добавленному на экран «Домой».
  const needsHome=!supported && /iPhone|iPad/.test(navigator.userAgent) && !window.SeeleNative && !navigator.standalone;
  const watching=()=>!document.hidden && document.hasFocus();
  const state=()=>app?appState():!supported?needsHome?'home':'none':Notification.permission==='denied'?'denied':
    Notification.permission!=='granted'?'ask':read(OFF)?'off':'on';
  const report=()=>send({type:'active',on:watching()});
  for(const name of ['focus','blur'])window.addEventListener(name,report);
  window.addEventListener('focus',()=>changed());
  document.addEventListener('visibilitychange',report);
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.data?.type==='seele-chat' && typeof event.data.id==='string')opened(event.data.id);
  });
  if(app)window.addEventListener('seele-native',({detail})=>{
    if(typeof detail?.open==='string'){tellApp('opened');opened(detail.open);}
    if(detail?.subscription && state()==='on'){phone=detail.subscription;sendPhone();}
    if(detail?.state){asked?.(state());asked=null;changed();}
  });
  const sendPhone=()=>{if(state()==='on')pushed=send({type:'push',subscription:phone,lang:document.documentElement.lang});};
  async function registration() {
    if(!navigator.serviceWorker || !window.PushManager)return null;
    return await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,6000,null))]);
  }
  async function subscribe() {
    pushed=false;
    if(state()!=='on' || !serverKey)return;
    if(app){if(phone)sendPhone();else tellApp('start',serverKey);return;}
    try {
      const worker=await registration();
      if(!worker)return;
      let current=await worker.pushManager.getSubscription();
      const same=current?.options?.applicationServerKey && String(new Uint8Array(current.options.applicationServerKey))===String(bytes(serverKey));
      if(current && !same){await current.unsubscribe();current=null;}
      current??=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(serverKey)});
      const {endpoint,keys}=current.toJSON();
      pushed=send({type:'push',subscription:{endpoint,p256dh:keys.p256dh,auth:keys.auth},lang:document.documentElement.lang});
    } catch {} // например, в приложении для Windows службы уведомлений нет: покажем сами
  }
  return {
    state,
    hint:()=>['ask','home'].includes(state()) && !read(HINT),
    hideHint() {write(HINT,'1');changed();},
    ready(key) {serverKey=key||'';report();subscribe();},
    async enable() {
      write(OFF,'');
      if(app && state()!=='on') {
        // Ответ придёт, когда человек вернётся из окна разрешения или из настроек телефона.
        asked?.('ask');
        return new Promise(resolve=>{asked=resolve;tellApp('enable',serverKey);});
      }
      if(!app && Notification.permission==='default')await Notification.requestPermission();
      await subscribe();
      changed();
      return state();
    },
    async disable() {
      write(OFF,'1');
      changed();
      if(app) {
        if(phone)send({type:'push',off:true,subscription:phone});
        phone=null;pushed=false;
        tellApp('stop');
        return;
      }
      try {
        const current=await (await registration())?.pushManager.getSubscription();
        if(current) {
          const {endpoint,keys}=current.toJSON();
          send({type:'push',off:true,subscription:{endpoint,p256dh:keys.p256dh,auth:keys.auth}});
          await current.unsubscribe();
        }
      } catch {}
      pushed=false;
    },
    watching,
    // Переписку открыли: её уведомление на телефоне больше не нужно.
    clear(id) {if(app)tellApp('clear',id);},
    // Сообщение пришло, пока страница открыта, но человек смотрит не на неё.
    show(person,text) {
      if(app || watching() || pushed || state()!=='on')return;
      try {
        const notice=new Notification(person.name||'Seele',{body:text,icon:'/assets/icon-192.png',tag:'seele-dm-'+person.id});
        notice.onclick=()=>{window.focus();opened(person.id);notice.close();};
      } catch {}
    }
  };
}
