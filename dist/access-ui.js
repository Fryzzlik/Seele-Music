import {playerReturn} from './routes.js?v=3';
import {bindWinterControl} from './winter.js?v=1';

bindWinterControl(document);
// Человек вышел из аккаунта: уведомления о чужой переписке в этот браузер или приложение больше не приходят.
if(location.pathname==='/login')try {window.SeeleNative?.messages?.('stop','','');} catch {}
if(location.pathname==='/login')navigator.serviceWorker?.getRegistration().then(async worker=>(await worker?.pushManager?.getSubscription())?.unsubscribe()).catch(()=>{});

const $=id=>document.getElementById(id);
window.seeleAuthReady=true; // compat.js: скрипт входа загрузился, форму обрабатываем здесь
const errors={
  invalid_code:'Код неверный или больше не действует.',
  try_later:'Слишком много попыток. Попробуй позже.',
  invalid_name:'Введи имя длиной до 80 символов.',
  member_disabled:'Сначала восстанови доступ аккаунта.',
  invite_unavailable:'Не удалось выпустить код. Попробуй ещё раз.',
  code_not_visible:'У этого аккаунта пока нет кода, который можно показать. Выдай новый код.',
  forbidden:'Для этого действия нужен аккаунт владельца.',
  member_not_found:'Аккаунт не найден.',
  invalid_email:'Проверь адрес почты.',
  code_send_wait:'Подожди минуту перед повторной отправкой кода.',
  mail_unavailable:'Не удалось отправить код. Попробуй позже.',
  weak_password:'Пароль должен быть не короче 8 символов.',
  email_taken:'Эта почта уже зарегистрирована. Войди на вкладке «Вход».',
  handle_required:'Придумай юзернейм.',
  invalid_handle:'Юзернейм: 3–24 символа, латинские буквы, цифры, _ и точка.',
  handle_taken:'Этот юзернейм уже занят. Попробуй другой.',
  wrong_password:'Неверная почта или пароль.',
  reset_unknown:'Аккаунт с такой почтой не найден. Проверь адрес или зарегистрируйся.',
  credentials_changed:'Данные аккаунта только что изменились. Начни заново.',
  google_account:'Эта почта зарегистрирована через Google. Нажми «Войти через Google».',
  google_failed:'Не удалось войти через Google. Попробуй ещё раз.',
  codes_disabled:'Вход по кодам отключён. Войди через Google или почту.'
};
function message(node,text='',error=false) {
  node.textContent=text;
  node.hidden=!text;
  node.classList.toggle('error',error);
}
// Таймаут без AbortSignal.timeout: его нет на iOS 15 и старых Android, из-за этого регистрация падала сразу.
function deadline(ms) {
  const controller=new AbortController();
  setTimeout(()=>controller.abort(),ms);
  return controller.signal;
}
async function send(path,body,ms) {
  const options={cache:'no-store',credentials:'same-origin',signal:deadline(ms)};
  if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return fetch(path,options);
}
async function api(path,body,retry=true) {
  let response;
  try {
    response=await send(path,body,25000);
  } catch(error) {
    if(!retry)throw error;
    // Мобильная сеть оборвалась — пробуем ещё раз. Если почта уже успела зарегистрироваться,
    // сервер ответит «почта уже зарегистрирована», и человек просто войдёт.
    await new Promise(resolve=>setTimeout(resolve,1200));
    response=await send(path,body,25000);
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok || !data)throw new Error(errors[data?.error]||'Сервис временно недоступен. Попробуй ещё раз.');
  return data;
}
function errorText(error) {
  return error instanceof TypeError || ['TimeoutError','AbortError'].includes(error?.name)?'Нет связи с сайтом. Попробуй ещё раз.':error.message;
}
const passwordForm=$('password-auth');
if(passwordForm) {
  const submit=passwordForm.querySelector('button[type=submit]');
  const resend=$('auth-resend'),code=$('auth-code'),status=$('auth-code-status');
  const back=$('auth-change-email');
  let pending=null, resendTimer;
  const updateStage=()=>{
    $('auth-credentials').hidden=!!pending;
    $('auth-verification').hidden=!pending;
    const loginCode=pending?.login===true, mode=passwordForm.dataset.mode;
    resend.hidden=loginCode;
    back.textContent=loginCode?'Начать вход заново':'Изменить почту';
    submit.textContent=pending?(loginCode?'Подтвердить вход':pending.reset?'Сменить пароль и войти':'Подтвердить почту'):
      mode==='register' || mode==='reset'?'Получить код':'Войти';
  };
  const clearVerification=()=>{
    pending=null;
    code.value='';
    $('auth-new-password').value='';
    clearTimeout(resendTimer);
    resend.disabled=false;
    updateStage();
    message($('login-error'));
  };
  const setMode=mode=>{
    if(submit.disabled)return;
    passwordForm.dataset.mode=mode;
    document.querySelectorAll('[data-auth-tab]').forEach(tab=>{
      const active=tab.dataset.authTab===mode;
      tab.classList.toggle('active',active);
      tab.setAttribute('aria-selected',String(active));
    });
    passwordForm.querySelectorAll('.register-only').forEach(node=>{node.hidden=mode!=='register';});
    passwordForm.querySelectorAll('.login-only').forEach(node=>{node.hidden=mode!=='login';});
    passwordForm.querySelectorAll('.reset-only').forEach(node=>{node.hidden=mode!=='reset';});
    // «Забыл пароль»: остаются только почта и код, вкладки «Вход / Регистрация» прячем.
    $('auth-password-field').hidden=mode==='reset';
    $('auth-password').required=mode!=='reset';
    document.querySelector('.auth-tabs').hidden=mode==='reset';
    passwordForm.closest('.access-card')?.classList.toggle('resetting',mode==='reset');
    const title=document.querySelector('.login-title');
    if(title)title.textContent=mode==='reset'?'Восстановление пароля':'Вход в Seele';
    $('auth-name').required=mode==='register';
    $('auth-password').autocomplete=mode==='register'?'new-password':'current-password';
    clearVerification();
  };
  document.querySelectorAll('[data-auth-tab]').forEach(tab=>tab.addEventListener('click',()=>setMode(tab.dataset.authTab)));
  $('auth-forgot').addEventListener('click',()=>{
    setMode('reset');
    $('auth-email').focus();
  });
  $('auth-reset-back').addEventListener('click',()=>{
    setMode('login');
    $('auth-email').focus();
  });
  back.addEventListener('click',()=>{
    if(submit.disabled)return;
    clearVerification();
    $('auth-email').focus();
  });
  const credentials=()=>({email:$('auth-email').value,password:$('auth-password').value,handle:$('auth-name').value});
  async function requestCode(details,reset=false) {
    const result=await api(reset?'/api/auth/password/reset':'/api/auth/register',details,false);
    pending={details,challenge:result.challenge,reset};
    code.value='';
    status.textContent='Проверь почту. Код действует 10 минут.'+' ('+details.email+')';
    updateStage();
    resend.disabled=true;
    clearTimeout(resendTimer);
    resendTimer=setTimeout(()=>{resend.disabled=false;},result.resendAfter*1000);
    code.focus();
  }
  resend.addEventListener('click',async()=>{
    if(!pending?.details || submit.disabled)return;
    submit.disabled=resend.disabled=true;
    message($('login-error'));
    try {await requestCode(pending.details,pending.reset);}
    catch(error) {
      message($('login-error'),errorText(error),true);
      resend.disabled=false;
    } finally {submit.disabled=false;}
  });
  passwordForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    const register=passwordForm.dataset.mode==='register';
    submit.disabled=true;
    message($('login-error'));
    try {
      if(passwordForm.dataset.mode==='reset' && !pending){await requestCode({email:$('auth-email').value},true);return;}
      if(register && !pending){await requestCode(credentials());return;}
      if(pending && !/^\d{6}$/.test(code.value.trim())){
        message($('login-error'),'Введи шесть цифр из письма.',true);
        code.focus();return;
      }
      if(pending?.reset && $('auth-new-password').value.length<8) {
        message($('login-error'),'Пароль должен быть не короче 8 символов.',true);
        $('auth-new-password').focus();return;
      }
      if(pending) {
        const proof={challenge:pending.challenge,code:code.value.trim()};
        const result=pending.login?await api('/api/auth/login/code',proof,false):
          pending.reset?await api('/api/auth/password/reset',{...pending.details,...proof,password:$('auth-new-password').value},false):
          await api('/api/auth/register',{...pending.details,...proof},false);
        afterLogin(result);
      } else {
        finishFirstStep(await api('/api/auth/login',{email:$('auth-email').value,password:$('auth-password').value},false));
      }
    } catch(error) {
      message($('login-error'),errorText(error),true);
    } finally {submit.disabled=false;}
  });
  // The app sends its sign-in request to the system browser and redeems the confirmed pair.
  const iosApp=/\bSeeleIOS\//.test(navigator.userAgent);
  const webView=iosApp || /; wv\)|Version\/[\d.]+ Chrome\/[\d.]+ Mobile/.test(navigator.userAgent) && /Android/.test(navigator.userAgent);
  const params=new URLSearchParams(location.search);
  const pair=params.get('app_pair');
  const pairing=/^[a-f0-9]{48}$/.test(pair||'') && !webView;
  const afterLogin=result=>{
    if(pairing)location.replace('/login?app_pair='+pair);
    else location.replace(playerReturn(params.get('next')) || result.next || '/');
  };
  function finishFirstStep(result) {
    if(!result.challenge){afterLogin(result);return;}
    clearTimeout(resendTimer);
    pending={login:true,challenge:result.challenge};
    code.value='';
    $('auth-password').value='';
    status.textContent='Проверь почту. Код действует 10 минут.';
    updateStage();
    code.focus();
  }
  // Добавление второго аккаунта: прошлый вход отложен, его можно вернуть кнопкой «Отмена».
  if(params.get('add')==='1' && !pairing) {
    document.querySelector('.login-title').textContent='Добавить аккаунт';
    document.querySelector('.login-intro').textContent='Войди во второй аккаунт. Потом между ними можно переключаться в настройках.';
    const back=document.createElement('button');
    back.type='button';
    back.className='access-button';
    back.textContent='Отмена — вернуться в прошлый аккаунт';
    back.addEventListener('click',async()=>{
      back.disabled=true;
      try {
        const response=await fetch('/api/accounts/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin',cache:'no-store'});
        if(response.ok){location.replace('/');return;}
        back.textContent='Прошлый аккаунт не найден — войди заново';
      } catch {back.disabled=false;}
    });
    document.querySelector('.login-intro').after(back);
  }
  if(pairing) {
    $('app-pair').hidden=false;
    document.querySelector('.login-title').hidden=true;
    if($('app-pair').dataset.signedIn) {
      $('app-pair-text').textContent='Подтверждай, только если ты сам только что нажал «Войти через Google» в приложении Seele на этом телефоне. Если ссылку тебе прислали — не нажимай: так у тебя хотят забрать аккаунт.';
      $('app-pair-confirm').hidden=false;
      for(const node of document.querySelectorAll('.google-area,.auth-divider,.auth-tabs,#password-auth'))node.remove();
      $('app-pair-confirm').addEventListener('click',async()=>{
        $('app-pair-confirm').disabled=true;
        try {
          await api('/api/auth/pair/claim',{pair});
          $('app-pair-confirm').hidden=true;
          message($('app-pair-status'),'Готово! Вернись в приложение Seele — вход произойдёт сам.');
        } catch(error) {
          message($('app-pair-status'),errorText(error),true);
          $('app-pair-confirm').disabled=false;
        }
      });
    }
  }
  async function waitForApp(code) {
    for(let i=0;i<300;i++) {
      try {
        const result=await api('/api/auth/pair/redeem',{pair:code});
        if(!result.pending){sessionStorage.removeItem('ongaku-pair');location.replace(result.next||'/');return;}
      } catch {}
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  if(webView && sessionStorage.getItem('ongaku-pair')) {
    $('google-webview').hidden=false;
    $('google-webview').textContent='Ждём вход через Google в браузере…';
    waitForApp(sessionStorage.getItem('ongaku-pair'));
  }
  api('/api/auth/config').then(config=>{
    if(!config.google)return;
    if(webView) {
      const button=document.createElement('button');
      button.type='button';
      button.className='access-primary google-app-button';
      button.innerHTML='<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">'+
        '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>'+
        '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>'+
        '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>'+
        '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>'+
        '</svg><span>Войти через Google</span>';
      button.addEventListener('click',()=>{
        const code=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
        sessionStorage.setItem('ongaku-pair',code);
        $('google-webview').hidden=false;
        $('google-webview').textContent='Откроется браузер. Войди там через Google, нажми «Подтвердить вход в приложении» и вернись сюда.';
        // Приложение открывает чужой адрес в обычном браузере. www.seele-music.cc сразу возвращает браузер
        // на seele-music.cc, поэтому вход через Google идёт на основном адресе сайта.
        const target=new URL(!iosApp && location.hostname==='seele-music.cc'?
          'https://www.seele-music.cc/app-sign-in':'/login',location.origin);
        target.searchParams.set('app_pair',code);
        location.href=target.href;
        waitForApp(code);
      });
      $('google-area').replaceChildren(button);
      $('google-area').hidden=false;
      return;
    }
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.async=true;
    script.onload=()=>{
      google.accounts.id.initialize({client_id:config.google,ux_mode:'popup',callback:async({credential})=>{
        message($('login-error'));
        try {
          finishFirstStep(await api('/api/auth/google',{credential},false));
        } catch(error) {message($('login-error'),errorText(error),true);}
      }});
      $('google-area').hidden=false;
      google.accounts.id.renderButton($('google-button'),{theme:'filled_black',size:'large',shape:'pill',text:'continue_with',width:300,locale:document.documentElement.lang||'ru'});
    };
    document.head.append(script);
  }).catch(()=>{});
}
if($('owner-code')) {
  const endpoint='/api/admin/owner-code';
  const issue=$('issue-owner-code'), revoke=$('revoke-owner-code');
  const retry=$('retry-owner-code');
  const result=$('owner-code-result'), output=$('issued-owner-code'), status=$('owner-code-status');
  let active=false;
  function showCodeState(state) {
    active=state.active;
    issue.textContent=active?'Заменить мой код':'Создать мой код';
    revoke.hidden=!active;
    output.textContent=state.code||'';
    result.hidden=!state.code;
  }
  async function changeCode(action) {
    const prompt=action==='issue'
      ?'Заменить код владельца и завершить все сеансы входа по нему?'
      :'Отозвать код владельца и завершить все сеансы входа по нему?';
    if(active && !confirm(prompt))return;
    issue.disabled=revoke.disabled=true;
    message(status);
    try {
      showCodeState(await api(endpoint,{action}));
      message(status,action==='issue'?'Код создан. Сохрани его сейчас, повторно показать его нельзя.':'Код отозван.');
    } catch(error) {
      message(status,errorText(error),true);
    } finally {
      issue.disabled=revoke.disabled=false;
    }
  }
  issue.addEventListener('click',()=>changeCode('issue'));
  revoke.addEventListener('click',()=>changeCode('revoke'));
  $('copy-owner-code').addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText(output.textContent);
      message(status,'Код скопирован.');
    } catch {
      message(status,'Скопируй код вручную.',true);
    }
  });
  async function loadCodeState() {
    retry.hidden=true;
    issue.disabled=true;
    message(status);
    try {
      showCodeState(await api(endpoint));
      issue.disabled=false;
    } catch(error) {
      retry.hidden=false;
      message(status,errorText(error),true);
    }
  }
  retry.addEventListener('click',loadCodeState);
  loadCodeState();
}

const list=$('members-list');
if(list) {
  const endpoint='/api/admin/members';
  const status=$('admin-status');
  const invite=$('invite-details');
  const rename=$('rename-member');
  const refreshButton=$('refresh-members');
  const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
  let selectedMember, refreshSequence=0;
  function memberAction(label,handler,extra='') {
    const button=document.createElement('button');
    button.type='button';
    button.className='access-button '+extra;
    button.textContent=label;
    button.addEventListener('click',()=>handler(button));
    return button;
  }
  function showInvite(result,name) {
    $('invite-heading').textContent=name ? 'Код доступа · '+name : 'Код доступа';
    $('issued-code').textContent=result.code;
    message($('invite-copy-status'));
    invite.showModal();
  }
  async function change(member,action,button) {
    if(action==='disable' && !confirm('Отключить аккаунт «'+member.name+'» и завершить все его сеансы?'))return;
    if(action==='revoke' && !confirm('Завершить все сеансы аккаунта «'+member.name+'»?'))return;
    if(action==='issue' && (member.permanentCode || member.inviteExpiresAt) && !confirm('Заменить действующий код аккаунта «'+member.name+'»?'))return;
    button.disabled=true;
    message(status);
    try {
      const result=await api(endpoint,{action,id:member.id});
      if(result.code)showInvite(result,member.name);
      else message(status,'Настройки аккаунта сохранены.');
      if(action!=='reveal')await refresh();
    } catch(error) {
      message(status,errorText(error),true);
    } finally {button.disabled=false;}
  }
  function memberCard(member) {
    const card=document.createElement('article');
    card.className='member-card';
    const details=document.createElement('div');
    const heading=document.createElement('h3');
    heading.textContent=member.name;
    const summary=document.createElement('p');
    const state=member.disabledAt?'Доступ отключён':member.sessions?'Активных сеансов: '+member.sessions:'Нет активных сеансов';
    const login=member.lastLoginAt?'Последний вход '+date.format(member.lastLoginAt):'Ожидает первого входа';
    summary.textContent=[member.email||'без почты',state,login].join(' · ');
    details.append(heading,summary);
    const actions=document.createElement('div');
    actions.className='member-buttons';
    actions.append(memberAction('Переименовать',()=>{
      selectedMember=member;
      $('rename-name').value=member.name;
      message($('rename-status'));
      rename.showModal();
    }));
    if(!member.disabledAt && member.sessions) {
      actions.append(memberAction('Завершить сеансы',button=>change(member,'revoke',button)));
    }
    actions.append(member.disabledAt
      ? memberAction('Восстановить доступ',button=>change(member,'enable',button))
      : memberAction('Отключить',button=>change(member,'disable',button),'danger'));
    card.append(details,actions);
    return card;
  }
  async function refresh() {
    const sequence=++refreshSequence;
    refreshButton.disabled=true;
    list.setAttribute('aria-busy','true');
    try {
      const data=await api(endpoint);
      if(sequence!==refreshSequence)return;
      list.replaceChildren(...data.members.map(memberCard));
      if(!data.members.length) {
        const empty=document.createElement('p');
        empty.textContent='Пользователей пока нет.';
        list.append(empty);
      }
    } catch(error) {
      if(sequence!==refreshSequence)return;
      if(list.firstElementChild?.tagName==='P')list.replaceChildren();
      message(status,errorText(error),true);
    } finally {
      if(sequence===refreshSequence) {
        list.setAttribute('aria-busy','false');
        refreshButton.disabled=false;
      }
    }
  }
  $('create-member')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget, button=form.querySelector('button');
    button.disabled=true;
    message(status);
    try {
      const name=$('member-name').value.trim();
      const result=await api(endpoint,{action:'create',name});
      form.reset();
      showInvite(result,name);
      await refresh();
    } catch(error) {message(status,errorText(error),true);}
    finally {button.disabled=false;}
  });
  $('copy-invite')?.addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText('Seele\n'+location.origin+'/\nКод доступа: '+$('issued-code').textContent);
      message($('invite-copy-status'),'Ссылка и код скопированы.');
    } catch {message($('invite-copy-status'),'Скопируй ссылку на сайт и код вручную.',true);}
  });
  invite?.addEventListener('close',()=>{$('issued-code').textContent='';});
  $('rename-cancel').addEventListener('click',()=>rename.close());
  $('rename-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.submitter;
    button.disabled=true;
    try {
      await api(endpoint,{action:'rename',id:selectedMember.id,name:$('rename-name').value});
      rename.close();
      await refresh();
    } catch(error) {message($('rename-status'),errorText(error),true);}
    finally {button.disabled=false;}
  });
  refreshButton.addEventListener('click',()=>{message(status);refresh();});
  refresh();
}
