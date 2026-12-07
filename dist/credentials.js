const endpoint='/api/auth/credentials';

const errors={
  invalid_email:'Проверь адрес почты.',
  same_email:'Введи адрес, отличный от текущего.',
  email_taken:'Эта почта уже занята другим аккаунтом.',
  invalid_code:'Проверь коды из писем. Они действуют 10 минут.',
  weak_password:'Пароль должен содержать от 8 до 200 символов.',
  code_send_wait:'Подожди минуту перед повторной отправкой кода.',
  try_later:'Слишком много попыток. Попробуй позже.',
  mail_unavailable:'Не удалось отправить код. Попробуй позже.',
  credentials_changed:'Данные аккаунта изменились. Открой настройки ещё раз.'
};

async function credentialsRequest(body) {
  const response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(20000),
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok)throw new Error(errors[result.error]||'Не удалось обновить настройки входа.');
  return result;
}

const codeInput=(name,label)=>'<label>'+label+'<input class="field" name="'+name+
  '" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>';

export async function bindCredentialSettings(box,{modal,dialog,toast}) {
  const address=box.querySelector('[data-current-email]');
  const emailButton=box.querySelector('[data-change-email]');
  const passwordButton=box.querySelector('[data-change-password]');
  const status=box.querySelector('[role="status"]');
  let state;
  try {state=await credentialsRequest();}
  catch {status.textContent='Не удалось загрузить данные аккаунта.';return;}
  if(!box.isConnected)return;
  function showState() {
    address.textContent=state.email||'Почта не указана';
    emailButton.disabled=passwordButton.disabled=!state.available;
    passwordButton.textContent=state.hasPassword?'Изменить пароль':'Установить пароль';
    status.textContent=state.available?'':'Для изменения данных нужен доступ к текущей почте.';
  }
  showState();

  function showForm(title,fields,submitLabel,onSubmit) {
    modal(title,'<form class="dialog-list" data-credential-form>'+fields+
      '<p class="page-status" role="status" hidden></p><button class="primary-button" type="submit">'+submitLabel+'</button></form>');
    const form=dialog.querySelector('[data-credential-form]');
    const button=form.querySelector('button');
    const feedback=form.querySelector('[role="status"]');
    form.querySelector('input')?.focus();
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(button.disabled)return;
      button.disabled=true;
      feedback.hidden=true;
      try {await onSubmit(form);}
      catch(error) {
        feedback.textContent=error.message||'Не удалось обновить настройки входа.';
        feedback.hidden=false;
      } finally {button.disabled=false;}
    });
  }

  function confirmChange(title,body,challenge) {
    const changingEmail=body.action==='email';
    showForm(title,'<p>'+(changingEmail?'Введи коды, отправленные на текущую и новую почту.':'Введи код, отправленный на текущую почту.')+'</p>'+
      codeInput('code','Код с текущей почты')+(changingEmail?codeInput('newCode','Код с новой почты'):
        '<label>Новый пароль<input class="field" name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="200" required></label>'),
      'Сохранить',async form=>{
        const result=await credentialsRequest({...body,challenge,code:form.elements.code.value,
          ...(changingEmail?{newCode:form.elements.newCode.value}:{password:form.elements.newPassword.value})});
        state.email=result.email;
        if(!changingEmail)state.hasPassword=true;
        showState();
        if(form.isConnected && dialog.open)dialog.close();
        toast(changingEmail?'Почта изменена.':'Пароль сохранён.');
      });
  }

  emailButton.addEventListener('click',()=>{
    showForm(emailButton.textContent,'<label>Новая почта<input class="field" name="email" type="email" autocomplete="email" maxlength="254" required></label>',
      'Отправить коды',async form=>{
        const body={action:'email',email:form.elements.email.value};
        const {challenge}=await credentialsRequest(body);
        if(form.isConnected && dialog.open)confirmChange(emailButton.textContent,body,challenge);
      });
  });

  passwordButton.addEventListener('click',async()=>{
    passwordButton.disabled=true;
    try {
      const body={action:'password'};
      const {challenge}=await credentialsRequest(body);
      if(box.isConnected)confirmChange(passwordButton.textContent,body,challenge);
    } catch(error) {if(box.isConnected)status.textContent=error.message;}
    finally {passwordButton.disabled=false;}
  });
}
