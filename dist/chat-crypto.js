// Шифрование личных сообщений Seele (end-to-end).
// У каждого устройства своя пара ключей ECDH P-256. Закрытый ключ создаётся как «неизвлекаемый»: браузер не даёт
// его прочитать даже коду самого сайта, и на сервер он не уходит. Для каждого устройства получателя (и своих
// устройств, чтобы видеть свою переписку) сообщение шифруется отдельно: общий секрет ECDH → HKDF → AES-GCM 256.
// Сервер видит только шифр, кто кому написал и когда.
const encoder = new TextEncoder(), decoder = new TextDecoder();
const curve = {name: 'ECDH', namedCurve: 'P-256'};

export function toBase64(bytes) {
  const view = new Uint8Array(bytes);
  let text = '';
  for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromBase64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));

export async function createDeviceKeys() {
  const pair = await crypto.subtle.generateKey(curve, false, ['deriveBits']);
  const pub = toBase64(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {privateKey: pair.privateKey, pub};
}

async function messageKey(privateKey, ownPub, otherPub) {
  const other = await crypto.subtle.importKey('raw', fromBase64(otherPub), curve, false, []);
  const secret = await crypto.subtle.deriveBits({name: 'ECDH', public: other}, privateKey, 256);
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  // Обе стороны получают один и тот же ключ: открытые ключи берутся в одинаковом порядке.
  const info = encoder.encode([ownPub, otherPub].sort().join('|'));
  return crypto.subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('seele-dm-v1'), info}, material,
    {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
// Кто кому пишет вшито в шифр: сервер не сможет выдать сообщение за отправленное другим людям.
const extra = (from, to) => encoder.encode('seele-dm|' + from + '|' + to);

/** Шифрует текст для списка устройств [{device,pub}]. Возвращает {device: {iv, ct}}. */
export async function sealMessage(text, own, devices, from, to) {
  const boxes = {};
  const plain = encoder.encode(JSON.stringify({t: String(text)}));
  for (const target of devices) {
    if (!target?.device || !target?.pub || boxes[target.device]) continue;
    const key = await messageKey(own.privateKey, own.pub, target.pub);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: extra(from, to)}, key, plain);
    boxes[target.device] = {iv: toBase64(iv), ct: toBase64(ct)};
  }
  return boxes;
}

/** Расшифровывает сообщение для этого устройства. null — если оно зашифровано для другого устройства или подделано. */
export async function openMessage(message, own) {
  const box = message?.boxes?.[own.device];
  // box.pub есть, если старое сообщение перешифровало для этого устройства другое устройство того же человека.
  const pub = box?.pub || message?.pub;
  if (!box || !pub) return null;
  try {
    const key = await messageKey(own.privateKey, own.pub, pub);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: fromBase64(box.iv), additionalData: extra(message.from, message.to)}, key, fromBase64(box.ct));
    const value = JSON.parse(decoder.decode(plain));
    return typeof value?.t === 'string' ? value.t : null;
  } catch { return null; }
}

/** Шифрует сообщение для группы: текст — одним случайным ключом, сам ключ — отдельно для каждого устройства. */
export async function sealGroup(text, own, devices, from, group) {
  const secret = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  const ct = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: extra(from, group)}, key, encoder.encode(JSON.stringify({t: String(text)})));
  return {iv: toBase64(iv), ct: toBase64(ct), wraps: await sealMessage(toBase64(secret), own, devices, from, group)};
}
/** Ключ сообщения группы для этого устройства (нужен и чтобы передать его своему новому устройству). */
export const groupSecret = (message, own) => openMessage({...message, boxes: message?.wraps}, own);
export async function openGroup(message, own) {
  const secret = await groupSecret(message, own);
  if (!secret) return null;
  try {
    const key = await crypto.subtle.importKey('raw', fromBase64(secret), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: fromBase64(message.iv), additionalData: extra(message.from, message.to)}, key, fromBase64(message.ct));
    const value = JSON.parse(decoder.decode(plain));
    return typeof value?.t === 'string' ? value.t : null;
  } catch { return null; }
}

/** Код безопасности: одинаковый у обоих собеседников, если сервер не подменил ключи. */
export async function safetyCode(pubs) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode([...pubs].sort().join('|'))));
  const groups = [];
  for (let i = 0; i < 12; i += 2) groups.push(String(((digest[i] << 8) | digest[i + 1]) % 100000).padStart(5, '0'));
  return groups.join(' ');
}
