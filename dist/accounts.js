// Несколько аккаунтов на одном устройстве: список, переключение, добавление и «забыть».
// Сами входы хранит сервер в защищённой куке, сюда приходят только имя, @ник, аватар и скрытая почта.
const post=(path,body={})=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(body),credentials:'same-origin',cache:'no-store'});

export function bindAccountSwitcher(box,{esc,icon,toast,beforeLeave=async()=>{}}) {
  if(!box)return;
  let busy=false;
  const face=account=>'<span class="account-face">'+(account.avatar?'<img alt="" src="'+esc(account.avatar)+'">':esc((account.name||'?').trim().charAt(0).toUpperCase()))+'</span>';
  const line=account=>'<span class="account-text"><b>'+esc(account.name)+'</b><small>'+
    esc([account.handle?'@'+account.handle:'',account.email].filter(Boolean).join(' · '))+'</small></span>';
  async function load() {
    try {
      const response=await fetch('/api/accounts',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error();
      const state=await response.json();
      if(!box.isConnected)return;
      const rows=(state.current?'<div class="account-row current">'+face(state.current)+line(state.current)+'<span class="account-badge">Сейчас</span></div>':'')+
        state.accounts.map(account=>'<div class="account-row">'+face(account)+line(account)+
          '<button type="button" class="outline-button" data-account-switch="'+account.slot+'">Перейти</button>'+
          '<button type="button" class="icon-button soft" data-account-forget="'+account.slot+'" aria-label="Убрать с этого устройства" title="Убрать с этого устройства">'+icon('x')+'</button></div>').join('');
      const full=state.accounts.length>=state.limit-1;
      box.innerHTML='<div class="account-list">'+rows+'</div>'+
        (full?'<p class="studio-note">На одном устройстве можно держать до '+state.limit+' аккаунтов.</p>':
          '<button type="button" class="outline-button" data-account-add>'+icon('plus')+'Добавить аккаунт</button>')+
        '<p class="studio-note">Переключаться можно без пароля. Список хранится только на этом устройстве.</p>';
    } catch {
      if(box.isConnected)box.innerHTML='<p class="studio-note">Список аккаунтов сейчас недоступен.</p>';
    }
  }
  box.addEventListener('click',async event=>{
    const target=event.target.closest('[data-account-switch],[data-account-forget],[data-account-add]');
    if(!target || busy)return;
    busy=true;
    target.disabled=true;
    try {
      if(target.hasAttribute('data-account-forget')) {
        const response=await post('/api/accounts/forget',{slot:Number(target.dataset.accountForget)});
        if(!response.ok)throw new Error();
        toast('Аккаунт убран с этого устройства');
        await load();
        return;
      }
      await beforeLeave();
      if(target.hasAttribute('data-account-add')) {
        const response=await post('/api/accounts/add');
        if(response.status===409){toast('На одном устройстве можно держать до 5 аккаунтов');return;}
        if(!response.ok)throw new Error();
        location.replace('/login?add=1');
        return;
      }
      const response=await post('/api/accounts/switch',{slot:Number(target.dataset.accountSwitch)});
      if(!response.ok)throw new Error();
      location.replace('/');
    } catch {
      toast('Не получилось. Попробуй ещё раз.');
      await load();
    } finally {
      busy=false;
      if(target.isConnected)target.disabled=false;
    }
  });
  box.innerHTML='<p class="studio-note">Загружаем…</p>';
  load();
}
