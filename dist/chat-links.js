// Ссылки в личных чатах и группах. В общем чате ссылки не нажимаются, поэтому там этот файл не используется.
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
// Невидимые знаки и знаки разворота текста в ссылку не входят: ими подделывают адрес.
const tail = '[^\\s<>"«»\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069]';
const zones = 'com|ru|net|org|cc|me|de|io|app|gg|tv|online|be|ly|info|dev|xyz|su|ua|by|kz|eu|uk|fm|co|link|site|shop|club';
const pattern = new RegExp('(?:https?://|www\\.)' + tail + '+|(?:[a-z0-9-]+\\.)+(?:' + zones + ')(?![a-zа-яё0-9.-]*[a-zа-яё0-9])(?::\\d+)?(?:[/?#]' + tail + '*)?', 'gi');

function trim(text) {
  // Точка, запятая или скобка в конце обычно относятся к фразе, а не к адресу.
  for (;;) {
    const last = text.at(-1);
    if (/[.,!?;:'…*]/.test(last) || last === ')' && text.split(')').length > text.split('(').length || last === ']' && !text.includes('[')) text = text.slice(0, -1);
    else return text;
  }
}
function address(text) {
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, 'https:') : 'https://' + text);
    // Адрес вида https://google.com@чужой.сайт выглядит как Google, но ведёт в другое место.
    return url.protocol === 'https:' && !url.username && !url.password && /[^.]\.[^.]/.test(url.hostname) ? url : null;
  } catch { return null; }
}
/** Текст сообщения → безопасный HTML, где адреса сайтов можно нажать. */
export function withLinks(text, own = []) {
  const source = String(text ?? '');
  let html = '', from = 0;
  for (const match of source.matchAll(pattern)) {
    const before = source[match.index - 1] || '', shown = trim(match[0]);
    const url = shown && !/[\p{L}\p{N}@._/-]/u.test(before) && address(shown);
    if (!url) continue;
    html += esc(source.slice(from, match.index));
    from = match.index + shown.length;
    // Ссылки на сам Seele открываются внутри, чтобы музыка не прерывалась.
    const inside = own.includes(url.hostname), room = inside && /^[a-z2-9]{8}$/i.exec(url.searchParams.get('room') || ''), user = inside && /^\/user\/([^/]+)\/?$/.exec(url.pathname);
    let nick = '';
    try { nick = user ? decodeURIComponent(user[1]) : ''; } catch {}
    html += room ? '<button type="button" class="room-link" data-chat="join" data-code="' + esc(room[0].toLowerCase()) + '">'
      : nick ? '<button type="button" class="room-link" data-view="user" data-id="' + esc(/^[@~]/.test(nick) ? nick : '@' + nick) + '">'
      : '<a class="room-link" href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer nofollow">';
    html += esc(shown) + (room || nick ? '</button>' : '</a>');
  }
  return html + esc(source.slice(from));
}
