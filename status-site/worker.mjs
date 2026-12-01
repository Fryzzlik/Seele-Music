// Страница состояния Seele (status.seele-music.cc).
// Раз в 5 минут проверяет плеер и пишет результат в базу; страница показывает текущее состояние и историю за сутки,
// а ещё проверяет из браузера человека, видит ли его сеть Seele, YouTube и SoundCloud.
import page from './page.html';
import script from './status.js.txt';

const SITE = 'https://seele-music.cc';
const PARTS = ['site', 'database', 'youtube', 'soundcloud', 'spotify', 'wave'];

async function timed(run, limit = 9000) {
  const started = Date.now();
  try {
    const result = await Promise.race([run(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), limit))]);
    return { ...result, ms: result?.ms ?? Date.now() - started };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: String(error?.message || error).slice(0, 80) };
  }
}

// Одна проверка: сайт снаружи + состояние сервера плеера (/api/health).
async function checkNow(env) {
  const site = await timed(async () => {
    try {
      const response = await fetch(SITE + '/login', { redirect: 'manual', cf: { cacheTtl: 0 } });
      return { ok: response.status === 200 };
    } catch {
      // Внешний адрес не ответил — проверяем Worker плеера напрямую, чтобы отличить «плеер упал» от «сеть».
      const response = await env.SEELE.fetch(new Request(SITE + '/login', { redirect: 'manual' }));
      return { ok: response.status === 200, via: 'binding' };
    }
  });
  const health = await timed(async () => {
    const response = await env.SEELE.fetch(new Request(SITE + '/api/health'));
    if (!response.ok) throw new Error('health ' + response.status);
    return { ok: true, report: await response.json() };
  }, 15000);
  const checks = { site: { ok: site.ok, ms: site.ms } };
  for (const part of PARTS.slice(1)) {
    const item = health.report?.checks?.[part];
    checks[part] = item ? { ok: !!item.ok, ms: item.ms } : { ok: false, ms: null };
  }
  return { at: Date.now(), checks };
}

let liveCache = null;
async function liveStatus(env) {
  if (liveCache && Date.now() - liveCache.at < 60000) return liveCache.pending;
  const entry = { at: Date.now() };
  entry.pending = checkNow(env).catch(() => null);
  liveCache = entry;
  return entry.pending;
}

async function history(env) {
  const since = Date.now() - 24 * 3600000;
  const { results } = await env.DB.prepare(
    'SELECT at,site,database,youtube,soundcloud,spotify,wave,ms FROM seele_status_checks WHERE at>? ORDER BY at'
  ).bind(since).all();
  return results || [];
}

async function saveCheck(env) {
  const now = await checkNow(env);
  const c = now.checks;
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO seele_status_checks (at,site,database,youtube,soundcloud,spotify,wave,ms) VALUES (?,?,?,?,?,?,?,?)')
      .bind(now.at, +c.site.ok, +c.database.ok, +c.youtube.ok, +c.soundcloud.ok, +c.spotify.ok, +c.wave.ok, c.site.ms ?? null),
    env.DB.prepare('DELETE FROM seele_status_checks WHERE at<?').bind(Date.now() - 7 * 24 * 3600000)
  ]);
}

const security = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
    "connect-src 'self' https://seele-music.cc https://www.youtube.com https://w.soundcloud.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};
const favicon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#13111d"/>' +
  '<path d="M7 18c3-6 6-6 9 0s6 6 9 0" fill="none" stroke="#a78bff" stroke-width="3" stroke-linecap="round"/></svg>';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    if (url.pathname === '/api/status') {
      const cache = caches.default;
      const key = new Request(url.origin + '/api/status');
      const cached = await cache.match(key);
      if (cached) return cached;
      const [now, past] = await Promise.all([liveStatus(env), history(env).catch(() => [])]);
      const response = Response.json({ now, history: past, server: Date.now() },
        { headers: { 'Cache-Control': 'public, max-age=30', ...security } });
      ctx.waitUntil(cache.put(key, response.clone()));
      return response;
    }
    if (url.pathname === '/status.js') return new Response(script, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...security } });
    if (url.pathname === '/favicon.svg') return new Response(favicon, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
    if (url.pathname === '/' || url.pathname === '/index.html') return new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...security } });
    return new Response('Не найдено', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(saveCheck(env));
  }
};
