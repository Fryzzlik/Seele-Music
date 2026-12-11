'use strict';
// Streaming audio with a background cache.
//
// A track is resolved (yt-dlp, ~2-4 s) to the best audio format the player can decode natively —
// Opus/WebM or AAC/MP4 on YouTube, AAC (HLS) on SoundCloud — and exposed to the page as one
// "virtual file" at /stream/<token>/<key>. The file is cut into blocks. Blocks download in the
// background from the start; a read the player makes (start, or a seek far ahead) moves the download
// cursor to the block it needs, so playback starts after the first block and a seek into a part that
// is not there yet costs one block, not the whole file. Complete files stay in the cache, so a replay
// needs no network at all.
//
// SoundCloud serves HLS: an init segment plus ~10 s fMP4 segments. Their sizes come from parallel HEAD
// requests (a few ms), and init + segments concatenated is a regular fragmented MP4.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { net } = require('electron');
const { trackUrl } = require('./track.cjs');
const direct = require('./sources/youtube-direct.cjs');

const BLOCK = 256 * 1024;            // YouTube block; SoundCloud uses one block per segment
const CACHE_LIMIT = 1024 * 1024 * 1024;
const RESOLVE_TTL = 50 * 60 * 1000;  // stream URLs expire (YouTube ~6 h, SoundCloud less)
const MIME = { webm: 'audio/webm', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg' };

const err = (code, message) => Object.assign(new Error(message || code), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function create({ extractor, dir, onComplete, onPrefix, route = 'stream', cacheLimit = CACHE_LIMIT }) {
  fs.mkdirSync(dir, { recursive: true });
  // A file counts as complete only once its .json metadata is written. Anything else is the leftover of
  // an interrupted download (useless without its block map) and goes.
  for (const name of fs.readdirSync(dir)) {
    const key = name.split('.')[0];
    if (name.endsWith('.json')) continue;
    if (name.endsWith('.part') || !fs.existsSync(path.join(dir, `${key}.json`))) {
      try { fs.rmSync(path.join(dir, name), { force: true }); } catch {}
    }
  }

  const token = randomBytes(24).toString('hex');
  const entries = new Map();   // key -> entry (in-flight or resolved this session)
  const resolved = new Map();  // track id -> { at, info } short-lived resolution cache
  let wanted = new Set();      // keys the player still needs

  const keyFor = (track) => createHash('sha256').update(String(track.id)).digest('hex').slice(0, 40);
  const metaPath = (key) => path.join(dir, `${key}.json`);
  const readMeta = (key) => { try { return JSON.parse(fs.readFileSync(metaPath(key), 'utf8')); } catch { return null; } };
  const notify = (entry) => { for (const fn of entry.listeners) fn(); };
  function fail(entry, error) {
    entry.error = error;
    for (const list of entry.waiters.values()) for (const fn of list) fn(error);
    entry.waiters.clear();
    notify(entry);
  }

  // ---------- resolution ----------
  function formatFor(track) {
    return track.source === 'youtube'
      // Opus first (YouTube's best audio), then AAC; direct https only, so byte ranges work.
      ? 'bestaudio[acodec=opus][protocol=https]/bestaudio[ext=m4a][protocol=https]/bestaudio[protocol=https]/bestaudio'
      : 'bestaudio[ext=m4a]/bestaudio[acodec=mp3]/bestaudio';
  }

  // A resolved URL is reused until 5 minutes before the expiry it carries (YouTube: ?expire=, about 6 h)
  // and never longer than RESOLVE_TTL (SoundCloud's carry none that we can read).
  function usable(hit) {
    if (Date.now() - hit.at >= RESOLVE_TTL) return false;
    try {
      const exp = Number(new URL(hit.info.url).searchParams.get('expire')) * 1000;
      if (exp && exp - Date.now() < 5 * 60 * 1000) return false;
    } catch {}
    return true;
  }

  // A resolution already running for this track (a warm-up, say) is joined, not repeated.
  // Each job counts the callers that really need it; a warm-up nobody joined can be cancelled
  // (its yt-dlp process is killed) when the query changes or another track is clicked.
  const resolving = new Map();   // track id -> { promise, controller, needed }
  function resolveInfo(track, signal, fresh = false, format = null, { warmup = false } = {}) {
    const hit = resolved.get(track.id);
    if (!fresh && hit && usable(hit)) return Promise.resolve(hit.info);
    let job = !fresh && !format ? resolving.get(track.id) : null;
    if (!job) {
      const controller = new AbortController();
      job = { controller, needed: 0, promise: runResolve(track, format, controller.signal) };
      if (!fresh && !format) {
        resolving.set(track.id, job);
        const mine = job;
        job.promise.finally(() => { if (resolving.get(track.id) === mine) resolving.delete(track.id); }).catch(() => {});
      }
    }
    if (!warmup) job.needed++;
    if (!signal) return job.promise;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(err('cancelled')), { once: true });
      job.promise.then(resolve, reject);
    });
  }

  // Not tied to one caller's signal: several callers may be waiting for it.
  async function runResolve(track, format, signal) {
    // SoundCloud: straight from its public API (two small requests), yt-dlp only if that fails
    if (track.source === 'soundcloud' && !format) {
      try {
        const info = await require('./sources/soundcloud-public.cjs').streamInfo(track.url);
        if (signal.aborted) throw err('cancelled');
        resolved.set(track.id, { at: Date.now(), info });
        return info;
      } catch (e) {
        if (signal.aborted) throw err('cancelled');
        if (e.code === 'preview') throw err('preview', 'SoundCloud gives only a preview of this track');
        if (e.code === 'restricted') throw e;
        console.warn(`soundcloud api for ${track.id}: ${e.code || ''} ${e.message}; using yt-dlp`);
      }
    }
    const data = await extractor.run(['-J', '--no-playlist', '-f', format || formatFor(track), '--', trackUrl(track)], { signal, timeout: 60000 });
    const f = data.requested_downloads?.[0] || data;
    const info = {
      url: f.url || data.url, headers: f.http_headers || data.http_headers || {},
      protocol: f.protocol || data.protocol, ext: f.ext || data.ext, acodec: f.acodec || data.acodec,
      size: Number(f.filesize || data.filesize) || 0, duration: Number(data.duration) || 0, format: data.format_id,
      // YouTube hands out the URL with a moment before which it answers 403; yt-dlp sleeps for it too.
      availableAt: Number(f.available_at || data.available_at) || 0,
      json: data,
    };
    if (!info.url) throw err('unavailable', 'no audio url');
    if (data.is_live || Number(data.age_limit)>=18 || data.has_drm || f.has_drm) throw err('restricted', 'restricted stream');
    // yt-dlp happily serves SoundCloud's 30-second preview (format «…_preview»): that is not the song
    if (track.source === 'soundcloud' && (/preview/i.test(String(data.format_id || '')) || isShortCut(info.duration, track.duration))) throw err('preview', 'only a preview');
    resolved.set(track.id, { at: Date.now(), info });
    return info;
  }

  // Drops warm-ups nobody needs (all of them, or all but one track).
  function cancelWarm(exceptId = null) {
    warmQueue.length = 0;
    for (const [id, job] of resolving) {
      if (id !== exceptId && job.needed === 0) { job.controller.abort(); resolving.delete(id); }
    }
  }

  async function untilAvailable(info, signal) {
    const wait = info.availableAt * 1000 + 250 - Date.now();
    if (wait <= 0) return;
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, Math.min(wait, 15000));
      signal?.addEventListener('abort', () => { clearTimeout(t); reject(err('cancelled')); }, { once: true });
    });
  }

  async function fetchOk(url, opts, signal) {
    let res;
    try { res = await net.fetch(url, { ...opts, signal }); } catch (e) {
      throw err(signal?.aborted ? 'cancelled' : 'network', e.message);
    }
    if (res.status === 403 || res.status === 410) throw err('expired', `HTTP ${res.status}`);
    if (!res.ok) throw err('network', `HTTP ${res.status}`);
    return res;
  }

  // Splits the resolved stream into blocks: [{ start, size, url, from }] in file order.
  async function layout(info, signal) {
    if (/m3u8/.test(info.protocol || '')) {
      const text = await (await fetchOk(info.url, { headers: info.headers }, signal)).text();
      const base = new URL(info.url);
      const map = /#EXT-X-MAP:URI="([^"]+)"/.exec(text);
      const urls = [...(map ? [map[1]] : []), ...text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))]
        .map((u) => new URL(u, base).href);
      if (!urls.length) throw err('unavailable', 'empty playlist');
      const sizes = new Array(urls.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(16, urls.length) }, async () => {
        while (next < urls.length) {
          const i = next++;
          const res = await fetchOk(urls[i], { method: 'HEAD', headers: info.headers }, signal);
          sizes[i] = Number(res.headers.get('content-length'));
          if (!sizes[i]) throw err('network', 'segment size unknown');
        }
      }));
      let start = 0;
      return urls.map((url, i) => { const b = { start, size: sizes[i], url, from: null }; start += sizes[i]; return b; });
    }
    let total = info.size;
    if (!total) {
      const res = await fetchOk(info.url, { headers: { ...info.headers, Range: 'bytes=0-0' } }, signal);
      total = Number((res.headers.get('content-range') || '').split('/')[1]) || 0;
      try { await res.arrayBuffer(); } catch {}
      if (!total) throw err('network', 'stream size unknown');
    }
    const blocks = [];
    for (let start = 0; start < total; start += BLOCK) blocks.push({ start, size: Math.min(BLOCK, total - start), url: info.url, from: start });
    return blocks;
  }

  // ---------- entries ----------
  function complete(key) {
    const meta = readMeta(key);
    try {
      if (meta && MIME[meta.ext] && meta.size > 0 && fs.statSync(path.join(dir, `${key}.${meta.ext}`)).size === meta.size) return meta;
    } catch {}
    return null;
  }

  // The file was written in place under its final name (no rename: the analyzer may have it open).
  function finish(entry) {
    const final = entry.part;
    try { fs.closeSync(entry.fd); } catch {}
    entry.fd = null;
    const meta = { id: entry.track.id, ext: entry.ext, mime: entry.mime, size: entry.total, duration: entry.duration, codec: entry.codec };
    fs.writeFileSync(metaPath(entry.key), JSON.stringify(meta));
    entry.done = true;
    entry.file = final;
    trim();
    notify(entry);
    onComplete?.(entry.track, final);
  }

  // A recording much shorter than the song it stands for, ~30 s: a cut preview, not a short song.
  function isShortCut(got, full) { return Boolean(got && full && got <= 35 && got < full - 5); }

  function makeEntry(track) {
    const key = keyFor(track);
    // an old cache entry made from a SoundCloud preview (before previews were recognised) is thrown away
    const old = complete(key);
    if (old && track.source === 'soundcloud' && isShortCut(old.duration, track.duration)) {
      try { fs.rmSync(path.join(dir, `${key}.${old.ext}`), { force: true }); fs.rmSync(metaPath(key), { force: true }); } catch {}
      console.warn(`stream cache: ${track.id} held a preview, removed`);
    }
    const entry = {
      key, track, controller: new AbortController(), ready: null, done: false, error: null,
      listeners: new Set(),
      blocks: null, have: null, inflight: new Set(), waiters: new Map(), cursor: 0,
      total: 0, mime: 'audio/webm', ext: 'webm', codec: '', duration: track.duration || 0, fd: null, part: null, file: null,
      prefixSignalled: false,
    };
    const meta = complete(key);
    if (meta) {
      Object.assign(entry, { done: true, total: meta.size, mime: meta.mime, ext: meta.ext, codec: meta.codec, duration: meta.duration || entry.duration, file: path.join(dir, `${key}.${meta.ext}`) });
      const now = new Date();
      try { fs.utimesSync(entry.file, now, now); } catch {}
      entry.ready = Promise.resolve(entry);
      return entry;
    }
    entry.timing = { start: Date.now() };
    entry.ready = (async () => {
      const signal = entry.controller.signal;
      let info;
      let blocks;
      // YouTube: the first 512 KiB straight from YouTube's player API (~0.1 s), the rest from yt-dlp's URL
      // for the same format, which resolves meanwhile (see fastStart). Without it: yt-dlp only.
      const fast = track.source === 'youtube' && !process.env.AKKU_NO_DIRECT ? await fastStart(entry, signal) : null;
      if (fast) {
        info = fast.info;
        blocks = fast.blocks;
      } else {
        info = await resolveInfo(track, signal);
        entry.timing.resolved = Date.now();
        await untilAvailable(info, signal);
        entry.timing.available = Date.now();
        try { blocks = await layout(info, signal); } catch (e) {
          if (e.code !== 'expired') throw e;
          info = await resolveInfo(track, signal, true);      // a stale URL: resolve once more
          await untilAvailable(info, signal);
          blocks = await layout(info, signal);
        }
      }
      entry.timing.laidOut = Date.now();
      entry.info = info;
      entry.blocks = blocks;
      entry.have = new Uint8Array(blocks.length);
      entry.total = blocks.at(-1).start + blocks.at(-1).size;
      if (!Number.isSafeInteger(entry.total) || entry.total <= 0 || entry.total > 150 * 1024 * 1024) {
        throw err('unavailable', 'audio size is unsupported');
      }
      entry.ext = /m3u8/.test(info.protocol || '') ? (info.ext === 'mp3' ? 'mp3' : 'm4a') : info.ext || 'webm';
      entry.mime = MIME[entry.ext] || 'application/octet-stream';
      entry.codec = info.acodec || '';
      entry.duration = info.duration || entry.duration;
      entry.part = path.join(dir, `${key}.${entry.ext}`);
      if (signal.aborted) throw err('cancelled');
      try { fs.rmSync(metaPath(key), { force: true }); } catch {}
      entry.fd = fs.openSync(entry.part, 'w+');
      fs.ftruncateSync(entry.fd, entry.total);
      // INEY_FORCE_PIPE=1 (development) exercises the yt-dlp fallback without waiting for a refusal.
      if (process.env.INEY_FORCE_PIPE && blocks[0].from !== null) pipe(entry);
      else for (let w = 0; w < (blocks[0].from === null ? 4 : 2); w++) worker(entry);
      return entry;
    })();
    entry.ready.catch((e) => fail(entry, e));
    return entry;
  }

  // Next block to fetch: from the cursor forward, then any gap left behind it. A block whose URL is
  // not known yet (past the fast-start prefix, before yt-dlp has answered) waits.
  function pick(entry) {
    const n = entry.blocks.length;
    for (let k = 0; k < n; k++) {
      const i = (entry.cursor + k) % n;
      if (!entry.have[i] && !entry.inflight.has(i) && entry.blocks[i].url) return i;
    }
    return -1;
  }

  // ---------- fast start (YouTube) ----------
  // Lays the file out from the direct answer at once; the prefix blocks point at the direct URL, the rest
  // get yt-dlp's URL for the very same format (same itag, same size — checked) when it arrives.
  async function fastStart(entry, signal) {
    const track = entry.track;
    let d;
    try {
      d = await Promise.race([direct.audioPrefix(track.sid, signal), sleep(2500).then(() => { throw new Error('slow'); })]);
    } catch (e) {
      if (signal.aborted) throw err('cancelled');
      console.warn(`fast start for ${track.id}: ${e.message}; yt-dlp only`);
      return null;
    }
    entry.timing.resolved = Date.now();
    entry.timing.available = entry.timing.resolved;
    entry.timing.fast = true;
    const blocks = [];
    for (let start = 0; start < d.size; start += BLOCK) {
      const size = Math.min(BLOCK, d.size - start);
      const inPrefix = start + size <= d.prefix;
      blocks.push({ start, size, from: start, url: inPrefix ? d.url : null, headers: inPrefix ? d.headers : null, direct: inPrefix });
    }
    const info = { url: null, headers: {}, format: String(d.itag), ext: d.ext, acodec: d.acodec, size: d.size, duration: d.duration, protocol: 'https' };
    entry.full = (async () => {
      let full = await resolveInfo(track, signal);   // joins a warm-up of this track, if one runs
      if (String(full.format) !== String(d.itag) || (full.size && full.size !== d.size)) full = await resolveInfo(track, signal, true, String(d.itag));
      if (String(full.format) !== String(d.itag) || (full.size && full.size !== d.size)) {
        throw err('network', 'format changed');
      }
      await untilAvailable(full, signal);
      entry.info = full;
      for (const b of entry.blocks) if (!b.url || b.failedDirect) { b.url = full.url; b.headers = null; }
      entry.timing.full = Date.now();
    })();
    entry.full.catch(() => {});
    return { info, blocks };
  }

  async function worker(entry) {
    const signal = entry.controller.signal;
    let failures = 0;
    while (!signal.aborted && !entry.done && !entry.pipe) {
      const i = pick(entry);
      if (i < 0 && entry.full && entry.blocks.some((b) => !b.url)) {
        // the rest of the file needs yt-dlp's URL: wait for it (a failure there: yt-dlp streams it)
        try { await entry.full; } catch (e) {
          if (signal.aborted) return;
          console.warn(`stream ${entry.track.id}: full URL failed (${e.code || ''} ${e.message}), yt-dlp streams it`);
          entry.full = null;
          pipe(entry);
          return;
        }
        continue;
      }
      if (i < 0) {
        if (entry.have.every(Boolean) && !entry.done && entry.inflight.size === 0) {
          try { finish(entry); } catch (e) { fail(entry, e); }
        }
        return;
      }
      entry.inflight.add(i);
      const b = entry.blocks[i];
      try {
        const headers = { ...(b.headers || entry.info.headers) };
        if (b.from !== null) headers.Range = `bytes=${b.from}-${b.from + b.size - 1}`;
        const res = await fetchOk(b.url, { headers }, signal);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length !== b.size) throw err('network', `block ${i}: ${buf.length} of ${b.size} bytes`);
        if (entry.fd === null) return;
        fs.writeSync(entry.fd, buf, 0, buf.length, b.start);
        entry.have[i] = 1;
        if (!entry.timing.firstBlock) entry.timing.firstBlock = Date.now();
        failures = 0;
        if (entry.cursor === i) entry.cursor = (i + 1) % entry.blocks.length;
        for (const fn of entry.waiters.get(i) || []) fn();
        entry.waiters.delete(i);
        signalPrefix(entry);
        notify(entry);
      } catch (e) {
        if (signal.aborted || entry.pipe) return;
        console.warn(`stream ${entry.track.id} block ${i}: ${e.code} ${e.message}`);
        if (b.direct && !b.failedDirect) {
          // the direct prefix was refused: this block waits for yt-dlp's URL like the rest
          b.failedDirect = true;
          if (entry.info.url) { b.url = entry.info.url; b.headers = null; } else b.url = null;
          continue;
        }
        if (e.code === 'expired' && b.from !== null) {
          // A first refusal is often a hiccup: one more try a moment later. After that, YouTube refuses
          // direct requests for this URL, and yt-dlp fetches the bytes itself, in order.
          // Some URLs YouTube hands out are refused for good (yt-dlp itself gets 403 on them too):
          // then a fresh URL for the same format, and only after that yt-dlp streaming on its own.
          entry.refusals = (entry.refusals || 0) + 1;
          if (entry.refusals === 1) { await sleep(900); continue; }
          if (entry.refusals === 2 || entry.have.some(Boolean)) {
            if (!entry.refreshing) {
              entry.refreshing = (async () => {
                const info = await resolveInfo(entry.track, signal, true, String(entry.info.format));
                const size = info.size;
                if (size && size !== entry.total) throw err('network', 'format changed');
                await untilAvailable(info, signal);
                entry.info = info;
                for (const blk of entry.blocks) blk.url = info.url;
              })().finally(() => { entry.refreshing = null; });
            }
            try { await entry.refreshing; continue; } catch {}
          }
          if (!entry.piped) { entry.inflight.delete(i); pipe(entry); return; }
        }
        if (++failures > 6) {
          fail(entry, e);
          return;
        }
        await sleep(300 * failures);
      } finally {
        entry.inflight.delete(i);
      }
    }
  }

  // Fallback for YouTube: yt-dlp streams the file to stdout, the blocks fill in order as bytes arrive.
  // A seek past what has arrived waits until the download gets there (usually a second or two).
  async function pipe(entry) {
    if (entry.piped) return;
    entry.piped = true;
    entry.pipe = true;
    const signal = entry.controller.signal;
    let pos = 0;
    let next = 0;
    try {
      // a fresh extraction: the URL we had is the one being refused
      await extractor.stream(['--no-playlist', '-f', String(entry.info.format), '-o', '-', '--', trackUrl(entry.track)], {
        signal,
        onData: (buf) => {
          if (entry.fd === null) return;
          const room = Math.max(0, entry.total - pos);
          const chunk = buf.length > room ? buf.subarray(0, room) : buf;
          fs.writeSync(entry.fd, chunk, 0, chunk.length, pos);
          pos += chunk.length;
          while (next < entry.blocks.length && entry.blocks[next].start + entry.blocks[next].size <= pos) {
            entry.have[next] = 1;
            for (const fn of entry.waiters.get(next) || []) fn();
            entry.waiters.delete(next);
            next++;
          }
          signalPrefix(entry);
          notify(entry);
        },
      });
      if (pos < entry.total) throw err('network', `stream ended at ${pos} of ${entry.total}`);
      if (!entry.done) { try { finish(entry); } catch (e) { fail(entry, e); } }
    } catch (e) {
      if (signal.aborted) return;
      console.warn(`stream ${entry.track.id} pipe failed at ${pos}: ${e.code} ${String(e.message).slice(-300)}`);
      fail(entry, e);
    }
  }

  // Loudness can be estimated as soon as the first ~minute is on disk.
  function signalPrefix(entry) {
    if (entry.prefixSignalled || !onPrefix) return;
    let bytes = 0;
    for (let i = 0; i < entry.blocks.length && entry.have[i]; i++) bytes = entry.blocks[i].start + entry.blocks[i].size;
    if (bytes >= Math.min(entry.total, 1200 * 1024)) {
      entry.prefixSignalled = true;
      onPrefix(entry.track, entry.part, bytes === entry.total);
    }
  }

  function waitBlock(entry, i) {
    if (entry.have[i]) return Promise.resolve();
    if (entry.error) return Promise.reject(entry.error);
    // The player needs this now: send the download there.
    if (!entry.inflight.has(i)) entry.cursor = i;
    return new Promise((resolve, reject) => {
      const list = entry.waiters.get(i) || [];
      list.push((e) => (e ? reject(e) : resolve()));
      entry.waiters.set(i, list);
    });
  }

  function drop(entry) {
    entry.controller.abort();
    fail(entry, err('cancelled'));
    if (!entry.done && entry.fd !== null) {
      try { fs.closeSync(entry.fd); } catch {}
      entry.fd = null;
      try { fs.rmSync(entry.part, { force: true }); } catch {}
    }
    entries.delete(entry.key);
  }

  function trim() {
    let files;
    try {
      files = fs.readdirSync(dir).filter((n) => !n.endsWith('.part') && !n.endsWith('.json'))
        .map((n) => ({ n, key: n.split('.')[0], ...fs.statSync(path.join(dir, n)) })).sort((a, b) => a.mtimeMs - b.mtimeMs);
    } catch { return; }
    let total = files.reduce((s, f) => s + f.size, 0);
    for (const f of files) {
      if (total <= cacheLimit) break;
      if (wanted.has(f.key)) continue;
      try { fs.unlinkSync(path.join(dir, f.n)); fs.rmSync(metaPath(f.key), { force: true }); total -= f.size; } catch {}
    }
  }

  // ---------- public ----------
  // Returns as soon as the stream is resolved; the audio itself arrives while it plays.
  // refresh: the player lost the stream (a dropped connection, an address that expired); start over from a
  // fresh address, keeping whatever finished file there is.
  async function prepare(track, { background = false, refresh = false } = {}) {
    trackUrl(track); // validates the source
    if (!background) cancelWarm(track.id);   // the track that was clicked goes first
    const key = keyFor(track);
    let entry = entries.get(key);
    if (refresh) resolved.delete(track.id);
    if (entry && (entry.error || (refresh && !entry.done))) { drop(entry); entry = null; }
    if (!entry) { entry = makeEntry(track); entries.set(key, entry); }
    wanted.add(key);
    await entry.ready;
    return {
      url: `/${route}/${token}/${key}`, mime: entry.mime, codec: entry.codec, duration: entry.duration,
      cached: entry.done, file: entry.done ? entry.file : null,
      // milliseconds: getting the stream (yt-dlp), the site's mandatory wait, laying out the file
      timing: entry.timing && entry.timing.resolved ? {
        resolve: entry.timing.resolved - entry.timing.start,
        wait: entry.timing.available - entry.timing.resolved,
        layout: (entry.timing.laidOut || entry.timing.available) - entry.timing.available,
      } : null,
    };
  }

  // The player tells which tracks it still needs; every other download stops.
  function keep(tracks) {
    wanted = new Set(tracks.filter(Boolean).map(keyFor));
    for (const entry of [...entries.values()]) if (!wanted.has(entry.key)) drop(entry);
  }

  function fileOf(track) {
    const entry = entries.get(keyFor(track));
    if (entry?.done) return entry.file;
    const meta = complete(keyFor(track));
    return meta ? path.join(dir, `${keyFor(track)}.${meta.ext}`) : null;
  }

  // The offline library uses its own instance, outside the player's cancellation and cache limit.
  function cachedFile(track) {
    const key = keyFor(track), meta = complete(key);
    return meta ? { ...meta, file: path.join(dir, `${key}.${meta.ext}`) } : null;
  }

  function importFile(track, source) {
    if (!MIME[source.ext] || !(source.size > 0) || fs.statSync(source.file).size !== source.size) throw err('missing');
    if (track.source === 'soundcloud' && isShortCut(source.duration, track.duration)) throw err('preview');
    const key = keyFor(track), file = path.join(dir, `${key}.${source.ext}`);
    const temp = `${file}.part`;
    try {
      fs.copyFileSync(source.file, temp);
      fs.renameSync(temp, file);
      fs.writeFileSync(metaPath(key), JSON.stringify({ id: track.id, ext: source.ext, mime: MIME[source.ext], codec: source.codec, size: source.size, duration: source.duration }));
    } finally { fs.rmSync(temp, { force: true }); }
    return cachedFile(track);
  }

  async function download(track, { signal, onProgress } = {}) {
    if (signal?.aborted) throw err('cancelled');
    const pending = prepare(track, { background: true });
    const entry = entries.get(keyFor(track));
    const abort = () => drop(entry);
    let update;
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await pending;
      if (signal?.aborted) throw err('cancelled');
      return await new Promise((resolve, reject) => {
        update = () => {
          if (entry.error) return reject(entry.error);
          const downloaded = entry.done ? entry.total : entry.blocks.reduce((sum, b, i) => sum + (entry.have[i] ? b.size : 0), 0);
          onProgress?.({ downloaded, total: entry.total });
          if (entry.done) resolve(cachedFile(track));
        };
        entry.listeners.add(update);
        update();
      });
    } catch (e) {
      if (entry && !entry.done && entries.get(entry.key) === entry) drop(entry);
      throw e;
    } finally {
      signal?.removeEventListener('abort', abort);
      entry?.listeners.delete(update);
    }
  }

  function remove(track) {
    const key = keyFor(track), entry = entries.get(key);
    if (entry) drop(entry);
    const meta = readMeta(key);
    if (meta && MIME[meta.ext]) fs.rmSync(path.join(dir, `${key}.${meta.ext}`), { force: true });
    fs.rmSync(metaPath(key), { force: true });
    wanted.delete(key);
  }

  function serve(req, res, pathname) {
    if (!pathname.startsWith(`/${route}/`)) return false;
    const m = new RegExp(`^/${route}/${token}/([a-f0-9]{40})$`).exec(pathname);
    const entry = m && entries.get(m[1]);
    if (!entry || (!entry.done && !entry.blocks)) { res.writeHead(404); res.end(); return true; }
    const size = entry.total;
    let start = 0;
    let end = size - 1;
    let partial = false;
    if (req.headers.range) {
      const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (!r || (!r[1] && !r[2])) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      start = r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]));
      end = r[1] && r[2] ? Math.min(Number(r[2]), end) : end;
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      partial = true;
    }
    res.writeHead(partial ? 206 : 200, {
      'Content-Type': entry.mime, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
      'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
      ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    });
    if (entry.done) {
      const s = fs.createReadStream(entry.file, { start, end });
      s.on('error', () => res.destroy());
      res.on('close', () => s.destroy());
      s.pipe(res);
      return true;
    }
    // Still downloading: hand out blocks as they land, in order.
    let closed = false;
    res.on('close', () => { closed = true; });
    (async () => {
      let pos = start;
      while (pos <= end && !closed) {
        if (entry.done) {   // finished meanwhile: the rest straight from the final file
          await new Promise((resolve) => {
            const s = fs.createReadStream(entry.file, { start: pos, end });
            s.on('end', resolve); s.on('error', resolve); res.on('close', () => { s.destroy(); resolve(); });
            s.pipe(res, { end: false });
          });
          break;
        }
        const i = blockAt(entry, pos);
        await waitBlock(entry, i);
        if (closed) break;
        const b = entry.blocks[i];
        const upto = Math.min(end, b.start + b.size - 1);
        const buf = Buffer.alloc(upto - pos + 1);
        if (entry.fd !== null) fs.readSync(entry.fd, buf, 0, buf.length, pos);
        else if (entry.file) { const fd = fs.openSync(entry.file, 'r'); fs.readSync(fd, buf, 0, buf.length, pos); fs.closeSync(fd); }
        if (!res.write(buf)) await new Promise((r) => res.once('drain', r));
        pos = upto + 1;
      }
      res.end();
    })().catch(() => res.destroy());
    return true;
  }

  function blockAt(entry, pos) {
    let lo = 0;
    let hi = entry.blocks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (entry.blocks[mid].start <= pos) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  // Resolve ahead of a likely click. Riff resolves the first four SoundCloud results, two at a time; Akku
  // warms the best match, the first SoundCloud results, the row under the pointer or keyboard focus, and
  // the track after next. At most WARM_MAX run at once; a request that is already resolving is joined, not
  // repeated; warm(null) (a new query) and any Play drop the warm-ups nobody joined. Nothing but the
  // stream address is fetched, so a warm-up never competes with the track that plays for bandwidth.
  const WARM_MAX = 2;
  const warmQueue = [];
  let warmActive = 0;
  function warm(track, { front = false } = {}) {
    if (!track) { cancelWarm(); return; }
    try { trackUrl(track); } catch { return; }
    const hit = resolved.get(track.id);
    if ((hit && usable(hit)) || resolving.has(track.id) || complete(keyFor(track))) return;
    const at = warmQueue.findIndex((t) => t.id === track.id);
    if (at >= 0) warmQueue.splice(at, 1);
    if (front) warmQueue.unshift(track); else warmQueue.push(track);
    if (warmQueue.length > 8) warmQueue.length = 8;
    pumpWarm();
  }
  function pumpWarm() {
    while (warmActive < WARM_MAX && warmQueue.length) {
      const t = warmQueue.shift();
      if (resolving.has(t.id)) continue;
      warmActive++;
      resolveInfo(t, null, false, null, { warmup: true }).catch(() => {}).finally(() => { warmActive--; pumpWarm(); });
    }
  }

  // Which of these tracks are fully in the cache (they start instantly).
  const cachedIds = (tracks) => (tracks || []).filter((t) => t && t.id && complete(keyFor(t))).map((t) => t.id);

  function stop() {
    keep([]);
    for (const job of resolving.values()) job.controller.abort();
    resolving.clear();
  }
  return { prepare, keep, serve, stop, fileOf, keyFor, warm, cachedIds, cancelWarm, cachedFile, importFile, download, remove };
}

module.exports = { create };
