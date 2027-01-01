const accessAssets=new Set([
  '/access.css','/access-ui.js','/access-ui-196.js','/access-ui-197.js','/access-ui-198.js','/access-ui-199.js','/access-ui-200.js','/access-ui-201.js','/access-ui-202.js','/access-ui-203.js','/access-ui-204.js','/people-admin.css','/compat.js','/assets/favicon.svg','/assets/icon-180.png','/assets/icon-192.png','/assets/icon-512.png',
  '/manifest.webmanifest','/pwa.js','/service-worker.js','/offline.html','/youtube-window.html','/language.js','/language.css','/routes.js','/winter.js','/premium-bulk.js'
]);
const readMethods=new Set(['GET','HEAD']);

async function winterTheme(request,url,db,account) {
  if(request.method==='GET') {
    const row=await db.prepare("SELECT enabled FROM seele_site_settings WHERE key='winter'").bind().first();
    return Response.json({enabled:row?.enabled===1},{headers:{'Cache-Control':'public, max-age=20'}});
  }
  if(!account?.admin)return accessReply({error:'forbidden'},403);
  if(request.method!=='POST')return accessReply({error:'method_not_allowed'},405);
  const body=await accessInput(request,url);
  if(typeof body?.enabled!=='boolean')return accessReply({error:'invalid_request'},400);
  await db.prepare("INSERT INTO seele_site_settings (key,enabled) VALUES ('winter',?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled")
    .bind(Number(body.enabled)).run();
  return accessReply({enabled:body.enabled});
}

function serveVolnaAsset(request,name,account) {
  let language=selectedLanguage(request);
  // /_/<language>/file — normally a free static asset; this is the fallback (local preview, missing [assets]).
  const prefixed=/^\/_\/(ru|en|de)(\/.+)$/.exec(name);
  if(prefixed) {
    language=prefixed[1];
    name=prefixed[2];
  }
  const variant=localized[language];
  const entry=variant && Object.hasOwn(variant,name)?variant[name]:Object.hasOwn(bundled,name)?bundled[name]:null;
  if(!entry)return new Response('Not found',{status:404,headers:accountHeaders});
  const [type,content]=entry;
  let body=request.method==='HEAD'?null:Uint8Array.from(atob(content),char=>char.charCodeAt(0));
  if(body && name==='/index.html' && !prefixed) {
    let html=new TextDecoder().decode(body);
    html=html.replace('<head>','<head><base href="/">');
    if(account && !account.admin)html=html.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="volna-profile" content="'+account.id+'">');
    // Styles and scripts come from the free static copy in the page's language.
    html=html.replace(/((?:href|src)=")\.\/([^"]+\.(?:css|js)(?:\?[^"]*)?")/g,'$1./_/'+language+'/$2');
    body=new TextEncoder().encode(html);
  }
  return new Response(body,{headers:{...accountHeaders,'Content-Type':type,'Content-Language':language,
    'Vary':'Cookie','Referrer-Policy':'strict-origin-when-cross-origin'}});
}
// Чьи-то итоги года по ссылке: отдельная страница, вход не нужен.
async function recapPage(request,token,env,language) {
  const data=await sharedReview(env.DB,token.replace(/\/$/,''),env.VOLNA_OWNER_ID);
  const translate=phrase=>translations[language]?.[phrase]??phrase;
  const text=value=>String(value).replace(/[&<>"]/g,char=>'&#'+char.charCodeAt(0)+';');
  const title=text(translate('Итоги года')+(data?' '+data.year+' · '+data.owner:'')+' · Seele');
  // Стили те же, что у плеера: берём их из его страницы.
  const styles=(atob(bundled['/index.html'][1]).match(/<link rel="stylesheet"[^>]+>/g)||[]).join('').replaceAll('./','./_/'+language+'/');
  const html='<!doctype html><html lang="'+language+'"><head><meta charset="utf-8"><base href="/"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'+
    '<meta name="theme-color" content="'+(data?.year===2026?'#0e8f4a':'#3454f5')+'"><meta name="robots" content="noindex"><title>'+title+'</title><meta property="og:title" content="'+title+'"><meta property="og:site_name" content="Seele">'+
    '<meta property="og:image" content="https://seele-music.cc/assets/icon-192.png?v=3"><link rel="icon" type="image/png" href="/assets/icon-192-round.png?v=4">'+styles+
    '</head><body class="recap-page"'+(data?' data-review="'+data.year+'"':'')+'><main id="recap"></main><script type="application/json" id="recap-data">'+JSON.stringify(data).replaceAll("<","\\u003c")+'</script>'+
    '<script type="module" src="./_/'+language+'/recap.js?v=18"></script></body></html>';
  return new Response(request.method==='HEAD'?null:html,{status:data?200:404,headers:{...accountHeaders,'Content-Type':'text/html; charset=utf-8','Content-Language':language,'Vary':'Cookie','Referrer-Policy':'strict-origin-when-cross-origin'}});
}
const seeleApp = {
  async fetch(request,env) {
    const url=new URL(request.url), path=url.pathname;
    const language=selectedLanguage(request);
    const translate=phrase=>translations[language]?.[phrase]??phrase;
    try {
      // Вход через Google из приложения: приложение открывает www.seele-music.cc в обычном браузере
      // (для него это чужой адрес), а сайт сразу возвращает браузер на seele-music.cc/login.
      if(readMethods.has(request.method) && url.hostname==='www.seele-music.cc' &&
        (path==='/app-sign-in' || path==='/login')) {
        const pair=url.searchParams.get('app_pair');
        if(path==='/app-sign-in' && !validPair(pair))return accessReply({error:'invalid_request'},400);
        const login=new URL('https://seele-music.cc/login');
        if(validPair(pair))login.searchParams.set('app_pair',pair);
        else {
          const next=playerReturn(url.searchParams.get('next'));
          if(next)login.searchParams.set('next',next);
        }
        return new Response(null,{status:303,headers:{Location:login.href,
          'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
      }
      if(path==='/api/access/login')return accessReply({error:'codes_disabled'},410);
      if(path==='/api/auth/config')return authConfig(env);
      if(path==='/api/site/winter' && request.method==='GET')return await winterTheme(request,url,env.DB);
      // Состояние сервера для status.seele-music.cc: без входа, только «работает / нет» и время ответа.
      if(path==='/api/health' && readMethods.has(request.method))
        return Response.json(await healthReport(env),{headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
      if(path==='/api/auth/register')return await registerWithPassword(request,url,env);
      if(path==='/api/auth/login')return await loginWithPassword(request,url,env);
      if(path==='/api/auth/google')return await loginWithGoogle(request,url,env);
      if(path==='/api/auth/login/code')return await finishTwoStepLogin(request,url,env);
      if(path==='/api/auth/password/reset')return await resetPassword(request,url,env);
      if(path==='/api/auth/pair/redeem')return await redeemAppPair(request,url,env);
      if(readMethods.has(request.method) && (path==='/privacy' || path==='/terms'))return legalPage(path.slice(1),language);
      if(path==='/api/premium/webhook')return await premiumWebhook(request,env);
      if(path==='/api/access/logout')return await endSession(request,url,env);
      if(path==='/api/accounts' || path.startsWith('/api/accounts/'))return await switchAccounts(request,url,env);
      if(path==='/api/admin/owner-code')return await manageOwnerCode(request,url,env);
      if(path==='/api/admin/members')return await manageMembers(request,url,env);
      if(readMethods.has(request.method) && accessAssets.has(path))return serveVolnaAsset(request,path);
      // Обложку опубликованной песни скачивает и Discord (активность в приложении): он приходит без входа.
      const publicCover=readMethods.has(request.method) && /^\/api\/community\/tracks\/([a-f0-9-]{36})\/cover$/.exec(path);
      if(publicCover && communityId.test(publicCover[1]))return await communityUpload(request,env.DB,null,publicCover[1],'cover');
      if(path.startsWith('/recap/') && readMethods.has(request.method))return await recapPage(request,path.slice(7),env,language);
      const account=await accessAccount(request,env);
      if(path==='/api/site/winter')return await winterTheme(request,url,env.DB,account);
      if(path==='/api/auth/pair/claim')return await claimAppPair(request,url,env,account);
      if(path==='/api/auth/music-onboarded')return await finishMusicOnboarding(request,url,account);
      if(path==='/api/account/likes')return await accountLikes(request,url,env?.DB,account);
      if(path.startsWith('/api/')) {
        if(!account)return accessReply({error:'sign_in_required'},401);
        if(path==='/api/auth/two-step')return await emailTwoStepSettings(request,url,env,account);
        if(path==='/api/auth/credentials')return await accountCredentials(request,url,env,account);
        if(path==='/api/admin/creator-badge')return await setCreatorBadge(request,url,env,account);
        if(path==='/api/account/playlists' || path.startsWith('/api/account/playlists/'))return await accountPlaylists(request,url,env.DB,account);
        if(path.startsWith('/api/community/'))return await communityApi(request,url,env.DB,account,env.VOLNA_INVITE_SECRET,env.VOLNA_OWNER_ID);
        if(path==='/api/devices/socket')return await deviceSocket(request,url,env,account);
        if(path.startsWith('/api/chat/group/'))return await chatPicture(request,url,env,account);
        if(path==='/api/chat/socket')return await chatSocket(request,url,env,account);
        if(path==='/api/rooms' || path==='/api/rooms/socket')return await roomsApi(request,url,env,account);
        if(path==='/api/premium')return await premiumStatus(request,env,account);
        if(path==='/api/premium/checkout')return await premiumCheckout(request,url,env,account);
        if(path==='/api/premium/portal')return await premiumPortal(request,url,env,account);
        if(path==='/api/premium/grant')return await premiumGrant(request,url,env,account);
        if(path==='/api/premium/grant-all')return await premiumGrantAll(request,url,env,account);
        if(path==='/api/premium/list')return await premiumList(request,env,account);
        if(path==='/api/shop')return await shopStatus(request,env,account);
        if(path==='/api/shop/checkout')return await shopCheckout(request,url,env,account);
        if(path==='/api/shop/confirm')return await shopConfirm(request,url,env,account);
        if(path==='/api/shop/grant')return await shopGrant(request,url,env,account);
        if(path==='/api/admin/stats')return await memberStats(request,env,account);
        if(path==='/api/listening/grant')return await listeningGrant(request,url,env,account);
        if(path==='/api/profile')return await listenerProfile(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(path==='/api/listening')return await recordListening(request,url,env.DB,account);
        if(path==='/api/leaderboard')return await listenerRanking(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(path.startsWith('/api/profile/avatar/'))return await listenerAvatar(request,url,env.DB,env.VOLNA_OWNER_ID,account.id);
        if(path.startsWith('/api/profile/banner/'))return await listenerBanner(request,url,env.DB,env.VOLNA_OWNER_ID);
        if(path==='/api/people')return await searchPeople(request,url,env.DB,env.VOLNA_OWNER_ID,account.id);
        if(path==='/api/privacy')return await privacySettings(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(/^\/api\/people\/[^/]+\/followers$/.test(path))return await personFollowers(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(/^\/api\/people\/[^/]+\/likes$/.test(path))return await personLikes(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(/^\/api\/people\/[^/]+\/review$/.test(path))return await personReview(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(path.startsWith('/api/people/'))return await personProfile(request,url,env.DB,account,env.VOLNA_OWNER_ID);
        if(!readMethods.has(request.method))return accessReply({error:'method_not_allowed'},405);
        if(path==='/api/search' && url.searchParams.has('sources')) {
          const sources=[...new Set(url.searchParams.get('sources').split(','))];
          if(!sources.length || sources.some(source=>!['soundcloud','youtube','seele'].includes(source)))
            return accessReply({error:'invalid_sources'},400);
          const results=await Promise.all(sources.map(async source=>{
            try {
              const providerUrl=new URL(url);
              providerUrl.searchParams.delete('sources');
              providerUrl.searchParams.set('platform',source);
              const response=source==='seele'?await communitySearch(env.DB,providerUrl.searchParams,account,env.VOLNA_OWNER_ID):
                await api(request,providerUrl,env);
              return [source,response.ok?await response.json():null];
            } catch {return [source,null];}
          }));
          return accessReply({results:Object.fromEntries(results)});
        }
        if(path==='/api/lyrics/ai')return await aiLyrics(request,url,env);
        const response=await api(request,url,env);
        const headers=new Headers(response.headers);
        const clientCache=/^\/api\/(?:search|lrclib|cover)$/.test(path) && response.ok;
        const maxAge=/\bmax-age=(\d+)\b/.exec(headers.get('Cache-Control')||'')?.[1];
        if(clientCache && maxAge) {
          headers.set('Cache-Control','private, max-age='+maxAge);
          headers.append('Vary','Cookie');
        } else headers.set('Cache-Control',accountHeaders['Cache-Control']);
        return new Response(response.body,{status:response.status,headers});
      }
      if(!readMethods.has(request.method))return new Response('Method not allowed',{status:405,headers:accountHeaders});
      if(path==='/wave' || path==='/wave/')return accessRedirect('/'+url.search);
      const route=playerRoute(path);
      if(path==='/login')return account && !url.searchParams.has('app_pair')?
        accessRedirect(playerReturn(url.searchParams.get('next')) || '/'):loginPage(language,!!account);
      if(!account)return accessRedirect(path!=='/' && route?'/login?next='+encodeURIComponent(path+url.search):'/login');
      if(path==='/connect')return accessRedirect('/');
      if(path==='/admin/music')return account.admin?accessRedirect('/'):new Response(translate('Доступ разрешён только владельцу.'),{status:403,headers:accountHeaders});
      if(path==='/admin') {
        return account.admin?adminPage(language,Boolean(ownerAccount(request,env))):new Response(translate('Доступ разрешён только владельцу.'),{status:403,headers:accountHeaders});
      }
      return serveVolnaAsset(request,route?'/index.html':path,account);
    } catch(error) {
      // Пишем причину в лог Cloudflare (wrangler tail), чтобы такие сбои можно было найти.
      console.error('seele 503',request.method,path,String(error?.stack||error).slice(0,600));
      if(path.startsWith('/api/'))return accessReply({error:'storage_unavailable'},503);
      return new Response(translate('Сайт временно недоступен. Попробуй ещё раз.'),{status:503,headers:accountHeaders});
    }
  }
};
// Заголовки безопасности для всех ответов сайта:
// — X-Frame-Options: чужой сайт не может встроить Seele в рамку и подсунуть «невидимые» кнопки (кликджекинг);
// — Strict-Transport-Security: браузер открывает сайт только по HTTPS;
// — nosniff и Referrer-Policy, если ответ их ещё не задал.
const securityHeaders = {
  'X-Frame-Options':'SAMEORIGIN',
  'Strict-Transport-Security':'max-age=31536000',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'strict-origin-when-cross-origin'
};
function withSecurityHeaders(response) {
  // Соединения WebSocket (управление с телефона) отдаём как есть.
  if(!response || response.status===101 || response.webSocket)return response;
  const headers=new Headers(response.headers);
  for(const [name,value] of Object.entries(securityHeaders))if(!headers.has(name))headers.set(name,value);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
// Адрес без «s» (http://seele-music.cc) Google не принимает: вход падает с ошибкой origin_mismatch.
// Поэтому страницы сразу переводим на https. Запросы /api/ (музыка, вебхуки) не трогаем.
function secureAddress(request) {
  const url=new URL(request.url);
  if(url.protocol!=='http:' || !['seele-music.cc','www.seele-music.cc'].includes(url.hostname) ||
    !['GET','HEAD'].includes(request.method) || url.pathname.startsWith('/api/') || request.headers.has('Upgrade'))return null;
  url.protocol='https:';
  return new Response(null,{status:301,headers:{Location:url.href}});
}
export default {
  async fetch(request,env,context) {
    const secure=secureAddress(request);
    if(secure)return secure;
    return withSecurityHeaders(await seeleApp.fetch(request,env,context));
  },
  // Раз в час (см. [triggers] в wrangler.toml): убираем треки тех, у кого закончилась подписка.
  async scheduled(event,env) {await Promise.all([removeExpiredUploads(env.DB),recoverPurchases(env)]);}
};
