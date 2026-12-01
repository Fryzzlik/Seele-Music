function accessLanguage(language) {
  return '<label class="language-picker"><span>Язык интерфейса</span><select data-ongaku-language>'+
    Object.entries({ru:'Русский',en:'English',de:'Deutsch'}).map(([code,label])=>
      '<option value="'+code+'"'+(language===code?' selected':'')+'>'+label+'</option>').join('')+'</select></label>';
}
const googleCsp="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; "+
  "script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; "+
  "connect-src 'self' https://accounts.google.com/gsi/; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' https: data:";
function accessPage(title,content,language,csp="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'") {
  const pageTitle=language==='ru'?title+' · Seele':(translations[language]?.[title]||title)+' · Seele';
  const html='<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="theme-color" content="#080808"><title>'+pageTitle+'</title>' +
    '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/assets/icon-180.png?v=3">' +
    '<meta name="apple-mobile-web-app-capable" content="yes"><script type="module" src="/pwa.js"></script>' +
    '<link rel="icon" type="image/png" href="/assets/icon-192.png?v=3"><link rel="stylesheet" href="/access.css?v=7">' +
    '<link rel="stylesheet" href="/language.css"><script type="module" src="/language.js"></script>'+
    '<script src="/compat.js?v=3"></script><script type="module" src="/access-ui.js?v=14"></script></head><body>'+content+'</body></html>';
  return new Response(language==='ru'?html:localizeMarkup(html,translations[language],language),{
      headers:{...accountHeaders,'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin',
        'Content-Language':language,'Vary':'Cookie',
        'Content-Security-Policy':csp}
    });
}
function loginPage(language,signedIn=false) {
  return accessPage('Вход',`
    <main class="login-page">
      <div class="access-brand"><img src="/assets/icon-192.png?v=3" alt="">Seele</div>
      ${accessLanguage(language)}
      <section class="access-card">
        <div id="app-pair" class="app-pair" data-signed-in="${signedIn?'1':''}" hidden>
          <h1>Вход в приложение Seele</h1>
          <p id="app-pair-text">Войди ниже, а потом подтверди вход в приложении на этом телефоне.</p>
          <button type="button" id="app-pair-confirm" class="access-primary" hidden>Подтвердить вход в приложении</button>
          <p id="app-pair-status" class="access-message" role="status" hidden></p>
        </div>
        <h1 class="login-title">Вход в Seele</h1>
        <p>Войди через Google или по почте. Нет аккаунта — он создастся сразу.</p>
        <div id="google-area" class="google-area" hidden><div id="google-button"></div></div>
        <p id="google-webview" class="access-message" hidden>В приложении вход через Google недоступен — войди по почте и паролю.</p>
        <div class="auth-divider"><span>или по почте</span></div>
        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab active" data-auth-tab="login" role="tab" aria-selected="true">Вход</button>
          <button type="button" class="auth-tab" data-auth-tab="register" role="tab" aria-selected="false">Регистрация</button>
        </div>
        <form id="password-auth" data-mode="login" method="post" action="/login" novalidate>
          <div class="register-only" hidden><label for="auth-name">Юзернейм</label><input id="auth-name" name="handle" maxlength="24" minlength="3" pattern="@?[A-Za-z0-9_][A-Za-z0-9_.]{2,23}" placeholder="@username" autocomplete="username" autocapitalize="none" spellcheck="false"><small class="field-hint">3–24 символа: латиница, цифры, _ и точка.</small></div>
          <label for="auth-email">Почта</label>
          <input id="auth-email" name="email" type="email" autocomplete="email" required>
          <label for="auth-password">Пароль</label>
          <input id="auth-password" name="password" type="password" minlength="8" autocomplete="current-password" required>
          <p class="register-only auth-hint" hidden>Минимум 8 символов.</p>
          <button class="access-primary" type="submit">Войти</button>
          <p id="login-error" class="access-message" role="alert" hidden></p>
        </form>
        <p class="legal-links"><a href="/privacy">Конфиденциальность</a> · <a href="/terms">Условия</a></p>
      </section>
    </main>`,language,googleCsp);
}
function musicSignInPage(language,required=false) {
  return accessPage('Музыкальные аккаунты',`
    <main class="login-page">
      <div class="access-brand"><img src="/assets/icon-192.png?v=3" alt="">Seele</div>
      ${accessLanguage(language)}
      <section class="access-card">
        <h1>Войди в Spotify и SoundCloud</h1>
        <p>Seele играет музыку через плееры Spotify и SoundCloud. <b>Если ты не войдёшь в них в этом браузере, нормальная музыка играть не будет</b> — только 30-секундные отрывки и случайные версии песен.</p>
        <ol class="music-steps">
          <li><a class="access-button" href="https://accounts.spotify.com/login" target="_blank" rel="noopener noreferrer">Войти в Spotify</a><span>Откроется новая вкладка. Войди и вернись сюда.</span></li>
          <li><a class="access-button" href="https://soundcloud.com/signin" target="_blank" rel="noopener noreferrer">Войти в SoundCloud</a><span>Тоже в новой вкладке.</span></li>
        </ol>
        <label class="music-confirm"><input type="checkbox" id="music-confirm"> Я вошёл в Spotify и SoundCloud</label>
        <div class="music-sign-in">
          <button type="button" id="music-done" class="access-primary" disabled>${required?'Продолжить':'Открыть плеер'}</button>
        </div>
        <p id="music-status" class="access-message" role="alert" hidden></p>
      </section>
    </main>`,language);
}
function adminPage(language,verifiedOwner) {
  return accessPage('Управление аккаунтами',`
    <main class="admin-page">
      <header class="admin-top"><div class="access-brand"><img src="/assets/icon-192.png?v=3" alt="">Seele</div>
        <a class="access-button" href="/">К плееру</a></header>
      ${accessLanguage(language)}
      <h1>Управление аккаунтами</h1>
      <p id="admin-status" class="access-message" role="status" hidden></p>
      <section aria-labelledby="members-heading"><div class="dialog-heading"><h2 id="members-heading">Пользователи</h2>
        <button type="button" id="refresh-members" class="access-button">Обновить</button></div>
        <div id="members-list" aria-busy="true"><p>Загружаем аккаунты…</p></div></section>
      <dialog id="rename-member">
        <form id="rename-form"><h2>Переименовать аккаунт</h2><label for="rename-name">Имя пользователя</label>
          <input id="rename-name" name="name" maxlength="80" required autocomplete="off">
          <div class="member-buttons"><button type="submit" class="access-primary">Сохранить</button>
            <button type="button" id="rename-cancel" class="access-button">Отмена</button></div>
          <p id="rename-status" class="access-message" role="alert" hidden></p>
        </form>
      </dialog>
    </main>`,language);
}
