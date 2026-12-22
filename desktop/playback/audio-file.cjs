'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
function trackUrl(track) {
  if (track?.source === 'youtube' && /^[\w-]{11}$/.test(track.sid || '')) return `https://www.youtube.com/watch?v=${track.sid}`;
  if (track?.source === 'soundcloud') {
    try {
      const u = new URL(track.url);
      if (u.protocol === 'https:' && ['soundcloud.com', 'www.soundcloud.com', 'on.soundcloud.com'].includes(u.hostname) && !u.username && !u.password) return u.href;
    } catch {}
  }
  throw Object.assign(new Error('Unsupported track'), { code: 'unsupported' });
}
function create(extractor, dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) if (!/^[a-f0-9]{64}\.mp3$/.test(name)) fs.rmSync(path.join(dir, name), { force: true, recursive: true });
  const token = randomBytes(24).toString('hex');
  const jobs = new Map();
  let active = null, ahead = null;
  const keyFor = track => createHash('sha256').update(trackUrl(track)).digest('hex');
  const fileFor = key => path.join(dir, `${key}.mp3`);
  function trim() {
    const files = fs.readdirSync(dir).filter(n => /^[a-f0-9]{64}\.mp3$/.test(n)).map(n => ({ n, ...fs.statSync(path.join(dir, n)) })).sort((a, b) => a.mtimeMs - b.mtimeMs);
    let total = files.reduce((n, f) => n + f.size, 0);
    for (const f of files) {
      if (total <= 512 * 1024 * 1024) break;
      if ([active, ahead].includes(f.n.slice(0, -4))) continue;
      try { fs.unlinkSync(path.join(dir, f.n)); total -= f.size; } catch {}
    }
  }
  function prune() { for (const [key, job] of jobs) if (key !== active && key !== ahead) job.controller.abort(); }
  async function prepare(track, prefetch = false) {
    const url = trackUrl(track), key = keyFor(track);
    if (prefetch) ahead = key; else { active = key; ahead = null; }
    prune();
    const ready = () => ({ url: `/audio/${token}/${key}.mp3` });
    if (fs.existsSync(fileFor(key))) {
      // 192 kbit/s MP3: a file under 40 % of the song's size is a cut-off preview from an earlier version
      if (track.source === 'soundcloud' && track.duration > 40 && fs.statSync(fileFor(key)).size < track.duration * 24000 * 0.4) fs.rmSync(fileFor(key), { force: true });
      else { const now = new Date(); fs.utimesSync(fileFor(key), now, now); return ready(); }
    }
    let job = jobs.get(key);
    if (job?.controller.signal.aborted) {
      await job.promise.catch(() => {}); job = null;
      if (key !== active && key !== ahead) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' });
    }
    if (!job) {
      const controller = new AbortController();
      const temp = path.join(dir, `${key}-${randomBytes(4).toString('hex')}`);
      job = { controller };
      job.promise = extractor.run([
        '--no-playlist', '--age-limit', '17', '--max-filesize', '150M', '--match-filters', '!is_live & duration < 7200',
        '--abort-on-unavailable-fragments', '--fragment-retries', '1',
        '-f', track.source === 'soundcloud' ? 'bestaudio[format_id!*=preview]/best[format_id!*=preview]' : 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '192K',
        '-o', `${temp}.%(ext)s`, '--', url,
      ], { signal: controller.signal, timeout: 180000, json: false }).then(() => {
        if (!fs.existsSync(`${temp}.mp3`)) throw Object.assign(new Error('No audio'), { code: 'unavailable' });
        if (track.source === 'soundcloud' && track.duration > 40 &&
            fs.statSync(`${temp}.mp3`).size < track.duration * 24000 * 0.4) {
          throw Object.assign(new Error('Only a short preview was returned'), { code: 'preview' });
        }
        fs.renameSync(`${temp}.mp3`, fileFor(key)); trim(); return ready();
      }).finally(() => {
        if (jobs.get(key) === job) jobs.delete(key);
        for (const name of fs.readdirSync(dir)) if (name.startsWith(path.basename(temp))) { try { fs.unlinkSync(path.join(dir, name)); } catch {} }
      });
      jobs.set(key, job);
    }
    return job.promise;
  }
  function stop() { active = ahead = null; prune(); }
  function serve(req, res, pathname) {
    if (!pathname.startsWith('/audio/')) return false;
    const m = new RegExp(`^/audio/${token}/([a-f0-9]{64})\\.mp3$`).exec(pathname);
    if (!m || !fs.existsSync(fileFor(m[1]))) { res.writeHead(404); res.end(); return true; }
    const file = fileFor(m[1]), size = fs.statSync(file).size;
    let start = 0, end = size - 1, partial = false;
    if (req.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!range || (!range[1] && !range[2])) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), end) : end;
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      partial = true;
    }
    res.writeHead(partial ? 206 : 200, {
      'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
      'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
      ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    });
    const stream = fs.createReadStream(file, { start, end });
    stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
    return true;
  }
  trim(); return { prepare, stop, serve };
}
module.exports = { create, trackUrl };
