'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
function create(bin) {
  const children = new Set();
  const windows=process.platform==='win32';
  const extractor=path.join(bin,windows?'yt-dlp.exe':'yt-dlp');
  const ffmpeg=windows?path.join(bin,'ffmpeg.exe'):'/usr/bin/ffmpeg';
  const runtime=windows?path.join(bin,'node.exe'):process.execPath;
  const tools=['--js-runtimes',`node:${runtime}`,'--ffmpeg-location',windows?bin:ffmpeg];
  const options={windowsHide:true,stdio:['ignore','pipe','pipe']};
  if(!windows && process.versions.electron)options.env={...process.env,ELECTRON_RUN_AS_NODE:'1'};
  const available=()=>[extractor,ffmpeg,runtime].every(file=>fs.existsSync(file));
  function kill(child) {
    if (process.platform === 'win32' && child.pid) {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => child.kill());
    } else child.kill();
  }
  function run(args, { signal, timeout = 90000, json = true } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }));
      const child = spawn(extractor, [
        '--ignore-config', '--no-cache-dir', '--no-colors', '--no-progress',
        ...tools,
        '--socket-timeout', '20', '--retries', '1', '--extractor-retries', '1', ...args,
      ], options);
      children.add(child);
      let stdout = '', stderr = '', reason = null;
      const stop = code => { reason = code; kill(child); };
      const abort = () => stop('cancelled');
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => stop('timeout'), timeout);
      child.stdout.on('data', data => { stdout += data; if (stdout.length > 20 * 1024 * 1024) stop('too_large'); });
      child.stderr.on('data', data => { stderr = (stderr + data).slice(-12000); });
      const cleanup = () => { clearTimeout(timer); children.delete(child); signal?.removeEventListener('abort', abort); };
      child.on('error', err => { cleanup(); reject(Object.assign(err, { code: 'engine_missing' })); });
      child.on('close', code => {
        cleanup();
        if (code !== 0 || reason) {
          const kind = reason || (/private|unavailable|not available|not found|removed|premium|sign in|login|DRM|403|429/i.test(stderr) ? 'unavailable' : 'network');
          return reject(Object.assign(new Error(stderr.slice(-2000) || kind), { code: kind }));
        }
        try { resolve(json ? JSON.parse(stdout) : stdout); } catch (e) { reject(Object.assign(e, { code: 'invalid_response' })); }
      });
    });
  }
  // Like run(), but hands stdout over chunk by chunk (yt-dlp writing audio to "-").
  function stream(args, { signal, onData, timeout = 600000 } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(Object.assign(new Error('Cancelled'), { code: 'cancelled' }));
      const child = spawn(extractor, [
        '--ignore-config', '--no-cache-dir', '--no-colors', '--no-progress', '--quiet', '--no-warnings',
        ...tools, ...args,
      ], options);
      children.add(child);
      let stderr = '', reason = null;
      const stop = code => { reason = code; kill(child); };
      const abort = () => stop('cancelled');
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => stop('timeout'), timeout);
      child.stdout.on('data', data => { try { onData(data); } catch { stop('write_failed'); } });
      child.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
      const cleanup = () => { clearTimeout(timer); children.delete(child); signal?.removeEventListener('abort', abort); };
      child.on('error', e => { cleanup(); reject(Object.assign(e, { code: 'engine_missing' })); });
      child.on('close', code => {
        cleanup();
        if (code !== 0 || reason) return reject(Object.assign(new Error(stderr.slice(-1000) || reason || 'network'), { code: reason || 'network' }));
        resolve();
      });
    });
  }
  return { run, stream, available, dispose: () => { for (const child of children) kill(child); } };
}
module.exports = { create };
