// Web Push: уведомления о личных сообщениях в браузере, даже когда сайт закрыт (RFC 8291 и RFC 8292).
// Текста сообщения в уведомлении нет: личные сообщения зашифрованы, и сервер их прочитать не может.
const pushB64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const pushBytes=text=>Uint8Array.from(atob(String(text).replace(/-/g,'+').replace(/_/g,'/')),letter=>letter.charCodeAt(0));
const pushJoin=(...parts)=>{
  const out=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));
  let at=0;
  for(const part of parts){out.set(part,at);at+=part.length;}
  return out;
};
// Отправляем только в настоящие службы уведомлений браузеров, а не по любому присланному адресу.
const pushHosts=/^(fcm\.googleapis\.com|web\.push\.apple\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/;

export function pushSubscription(value) {
  try {
    const url=new URL(value.endpoint);
    if(url.protocol!=='https:' || url.port || url.username || !pushHosts.test(url.hostname) || value.endpoint.length>1000)return null;
    if(pushBytes(value.p256dh).length!==65 || pushBytes(value.auth).length!==16)return null;
    return {endpoint:url.href,p256dh:value.p256dh,auth:value.auth};
  } catch {return null;}
}
export async function pushServerKeys() {
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  return {pub:pushB64(await crypto.subtle.exportKey('raw',pair.publicKey)),jwk:await crypto.subtle.exportKey('jwk',pair.privateKey)};
}
async function pushDerive(secret,salt,info,length) {
  const key=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8));
}
export async function pushSeal(subscription,text) {
  const encoder=new TextEncoder(), theirs=pushBytes(subscription.p256dh), salt=crypto.getRandomValues(new Uint8Array(16));
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const ours=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const peer=await crypto.subtle.importKey('raw',theirs,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
  const secret=await pushDerive(shared,pushBytes(subscription.auth),pushJoin(encoder.encode('WebPush: info\0'),theirs,ours),32);
  const key=await crypto.subtle.importKey('raw',await pushDerive(secret,salt,encoder.encode('Content-Encoding: aes128gcm\0'),16),'AES-GCM',false,['encrypt']);
  const nonce=await pushDerive(secret,salt,encoder.encode('Content-Encoding: nonce\0'),12);
  const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,pushJoin(encoder.encode(text),new Uint8Array([2]))));
  return pushJoin(salt,new Uint8Array([0,0,16,0,65]),ours,sealed);
}
// 'gone' — подписки больше нет, её надо забыть.
export async function pushSend(keys,subscription,payload,fetcher=fetch) {
  const encoder=new TextEncoder(), part=value=>pushB64(encoder.encode(JSON.stringify(value)));
  const claims=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:new URL(subscription.endpoint).origin,exp:Math.floor(Date.now()/1000)+43200,sub:'https://seele-music.cc'});
  const signer=await crypto.subtle.importKey('jwk',keys.jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const signature=pushB64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signer,encoder.encode(claims)));
  const response=await fetcher(subscription.endpoint,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'86400',Urgency:'high',
      Authorization:'vapid t='+claims+'.'+signature+', k='+keys.pub},body:await pushSeal(subscription,JSON.stringify(payload))});
  return response.status===404 || response.status===410?'gone':response.ok?'sent':'failed';
}
