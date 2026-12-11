import {urlValue} from './music.js?v=13';
import {FX_FREQUENCIES} from './effects.js?v=3';

function requestScript(url, readyName, readyValue, page=window) {
  if (page[readyName]) return Promise.resolve(page[readyName]);
  return new Promise((resolve,reject) => {
    const name = readyValue;
    const timeout = setTimeout(() => reject(new Error('Player API timeout')), 10500);
    if (name) page[name] = value => { clearTimeout(timeout); resolve(value || page[readyName]); };
    const tag = page.document.createElement('script');
    tag.src = url;
    tag.async = true;
    tag.onerror = () => {clearTimeout(timeout);reject(new Error('Player API unavailable'));};
    tag.onload = () => {
      if (!name && page[readyName]) { clearTimeout(timeout);resolve(page[readyName]); }
    };
    page.document.head.append(tag);
  });
}
const sdk = {};
function getSDK(kind) {
  sdk[kind] ||= ({
    youtube: () => requestScript('https://www.youtube.com/iframe_api','YT','onYouTubeIframeAPIReady'),
    soundcloud: () => requestScript('https://w.soundcloud.com/player/api.js','SC'),
    spotify: () => requestScript('https://open.spotify.com/embed/iframe-api/v1','SpotifyIframeAPI','onSpotifyIframeApiReady')
  })[kind]().catch(error => { delete sdk[kind]; throw error; });
  return sdk[kind];
}
function warmProvider(kind) {
  if(['soundcloud','spotify'].includes(kind))getSDK(kind).catch(()=>{});
}
const frequencies = [60,250,1000,4000,12000];
const mediaUrl = source => typeof source==='string' ? source : source?.url;
const nativeDesktopUrl = source => /^seele-audio:\/\/media\/stream\/[a-f0-9]{48}\/[a-f0-9]{40}$/.test(mediaUrl(source)||'');
const communityMedia = source => {
  try {
    const url=new URL(mediaUrl(source));
    return url.origin===location.origin && /^\/api\/community\/tracks\/[a-f0-9-]{36}\/audio$/.test(url.pathname);
  } catch {return false;}
};
const remoteMedia = source => urlValue(mediaUrl(source)) || nativeDesktopUrl(source) || communityMedia(source);
const nativeHls = element => !!element.canPlayType?.('application/vnd.apple.mpegurl');
let hlsLibrary;
function loadHls() {
  hlsLibrary ||= import('./hls-player.js?v=1.7.4').then(module=>module.default).catch(error=>{
    hlsLibrary=null;
    throw error;
  });
  return hlsLibrary;
}

export function createAudio(elements, callbacks) {
  const {frame,android,browserVideo} = elements;
  let androidId='', androidTerminal=false, androidStart, androidNext='', androidPrevious='';
  let syncAndroid=true;
  let audio=elements.audio, standby=elements.standby, staged;
  const sources=new WeakSet();
  const mediaInputs=new WeakMap();
  const state = {mode:'',android:false,isPlaying:false,buffering:false,providerBuffering:false,buffered:0,time:0,total:0,volume:.72,epoch:0,generation:0,blocked:false};
  let context, analyser, filters = [], noise = {}, driver = null, retryTimer, stallTimer, recovery;
  let providerStallTimer, providerRetried=false;
  let fxNodes=null, fx={speed:1,bands:[0,0,0,0,0,0],gain:0,rotate:0,echo:0};
  let config, holding=false, began=false, finished=false, wantsPlay=false, pendingSeek=null;
  let alternateStreams=[];
  let fade=null, fadeAttempt=null, fadeStarting=null;
  const setVolume=value=>{audio.volume=value;};
  const preferNative=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const installedAndroid=()=>!!(window.SeeleNative || android?.supportsControls?.());
  const usesMediaEffects=()=>Boolean(fx.gain || fx.rotate || fx.echo || fx.bands.some(Boolean));
  const usesAmbience=()=>Object.values(config?.mixer||{}).some(mix=>mix.on);
  if(preferNative)standby=null;
  // local — свои файлы с устройства («Мои файлы»), играют из blob: без интернета.
  const nativeModes=new Set(['direct','sc-direct','local']);
  const nativeMode=()=>!androidId && nativeModes.has(state.mode);
  // On iPhone the media element must stay outside Web Audio: iOS suspends the AudioContext
  // when the screen locks, which silences (and then pauses) anything routed through it.
  if(!preferNative)for(const element of [audio,standby].filter(Boolean)) element.crossOrigin='anonymous';
  let resumeTries=0, resumeAttempt=0;

  function connectMedia(element) {
    if(!context || sources.has(element) || preferNative)return;
    if(installedAndroid() && (!usesMediaEffects() || androidId))return;
    context.createMediaElementSource(element).connect(filters[0]);
    sources.add(element);
  }

  function settings(next) {
    config = next;
    state.volume = next.volume / 100;
    if(fade && next.crossfade)applyFade();
    else if(fade)finishFade();
    else setVolume(state.volume);
    if(!next.crossfade)cancelFadeStart();
    if(androidId)android.send('volume',{value:state.volume});
    driver?.volume?.(state.volume);
    connectMedia(audio);
    filters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(0, context.currentTime, .035);
    });
    updateNoise();
  }
  function updateNoise() {
    for (const [key,gain] of Object.entries(noise)) {
      const mix=config?.mixer?.[key];
      gain.gain.setTargetAtTime(state.isPlaying && mix?.on ? mix.level / 100 * state.volume * .32 : 0,context.currentTime,.07);
    }
  }
  function unlock() {
    if(navigator.audioSession && navigator.audioSession.type!=='playback') {
      try {navigator.audioSession.type='playback';} catch {}
    }
    if(installedAndroid() && !context && !usesAmbience() && (androidId || !usesMediaEffects()))return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!context) {
      // Android (особенно телефоны на MediaTek: Tecno, Infinix, Nothing): обычный AudioContext берёт
      // самый маленький буфер вывода, система не успевает его заполнять, и звук рвётся и трещит.
      // 'playback' просит большой буфер. Само воспроизведение от этого не меняется.
      const options=/Android/i.test(navigator.userAgent)?{latencyHint:'playback'}:undefined;
      try {context=new AudioContext(options);} catch {return;}
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = .76;
      filters = frequencies.map((frequency,index) => {
        const biquad = context.createBiquadFilter();
        biquad.type = index === 0 ? 'lowshelf' : index === 4 ? 'highshelf' : 'peaking';
        biquad.frequency.value = frequency;
        biquad.Q.value = 1.05;
        return biquad;
      });
      filters.forEach((node,index)=>node.connect(filters[index+1]||analyser));
      fxNodes=buildEffects();
      analyser.connect(fxNodes.input);
      for (const type of ['rain','vinyl']) {
        const buffer = context.createBuffer(1,context.sampleRate * 8,context.sampleRate);
        const samples = buffer.getChannelData(0);
        let tone = 0;
        for (let j = 0; j < samples.length; j++) {
          const random = Math.random()*2-1;
          tone = tone * .97 + random*.03;
          samples[j] = type === 'rain' ? tone*2.1 + random*.26 : tone*.26 + random*.02 + (Math.random() > .9985 ? random*.72 : 0);
        }
        const source = context.createBufferSource();
        const gain = context.createGain();
        const shaping = context.createBiquadFilter();
        shaping.type = 'lowpass';
        shaping.frequency.value = type === 'rain' ? 3600 : 2350;
        gain.gain.value = 0;
        source.buffer = buffer;
        source.loop = true;
        source.connect(shaping).connect(gain).connect(context.destination);
        source.start();
        noise[type] = gain;
      }
      effects({});
    }
    context.resume().catch(() => {});
    if (config) settings(config);
  }

  // Effects chain: 6-band EQ → gain → rotating panner → dry + echo.
  function buildEffects() {
    const eq=FX_FREQUENCIES.map((frequency,index)=>{
      const node=context.createBiquadFilter();
      node.type=index===0?'lowshelf':index===FX_FREQUENCIES.length-1?'highshelf':'peaking';
      node.frequency.value=frequency;
      node.Q.value=1;
      return node;
    });
    eq.forEach((node,index)=>eq[index+1]&&node.connect(eq[index+1]));
    const gain=context.createGain(), panner=context.createStereoPanner?.() || context.createGain();
    const lfo=context.createOscillator(), depth=context.createGain();
    lfo.frequency.value=.11;depth.gain.value=0;lfo.connect(depth);
    if(panner.pan)depth.connect(panner.pan);
    lfo.start();
    const delay=context.createDelay(1.5), feedback=context.createGain(), wet=context.createGain();
    feedback.gain.value=0;wet.gain.value=0;
    eq.at(-1).connect(gain).connect(panner);
    panner.connect(context.destination);
    panner.connect(delay);delay.connect(feedback).connect(delay);delay.connect(wet).connect(context.destination);
    return {input:eq[0],eq,gain,lfo,depth,delay,feedback,wet};
  }
  function applyRate(element) {
    if(!element)return;
    element.defaultPlaybackRate=fx.speed;
    if(Math.abs(element.playbackRate-fx.speed)>.001)element.playbackRate=fx.speed;
    // Slowed / sped up: the pitch follows the speed.
    element.preservesPitch=element.mozPreservesPitch=element.webkitPreservesPitch=false;
  }
  function effects(next) {
    fx={...fx,...next};
    for(const element of [audio,standby])applyRate(element);
    driver?.rate?.(fx.speed);
    if(androidId)android.send('effects',fx);
    if(installedAndroid() && nativeMode() && usesMediaEffects()) {
      if(!context)unlock();
      connectMedia(audio);
    }
    if(!fxNodes)return;
    const now=context.currentTime;
    fxNodes.eq.forEach((node,i)=>node.gain.setTargetAtTime(fx.bands[i]||0,now,.04));
    fxNodes.gain.gain.setTargetAtTime(Math.pow(10,(fx.gain||0)/20),now,.04);
    fxNodes.lfo.frequency.setTargetAtTime(fx.rotate===2?.22:.11,now,.1);
    fxNodes.depth.gain.setTargetAtTime(fx.rotate?.9:0,now,.1);
    fxNodes.delay.delayTime.setTargetAtTime(fx.echo===2?.36:.27,now,.05);
    fxNodes.feedback.gain.setTargetAtTime(fx.echo===2?.45:fx.echo?.28:0,now,.05);
    fxNodes.wet.gain.setTargetAtTime(fx.echo===2?.42:fx.echo?.26:0,now,.05);
  }
  function update(data) {
    const wasPlaying=state.isPlaying;
    Object.assign(state,data);
    if(wasPlaying!==state.isPlaying)updateNoise();
    callbacks.update(state);
  }
  function begin(kind,total=0) {
    clearRecovery();
    clearProviderStall();
    resumeTries=0;
    holding=false;
    began=false;
    finished=false;
    wantsPlay=true;
    state.generation++;
    update({mode:kind,time:0,total,buffered:0,isPlaying:false,buffering:true,providerBuffering:false,blocked:false});
  }
  function playing() {
    if(holding || !wantsPlay)return;
    clearTimeout(retryTimer);
    clearTimeout(stallTimer);
    began=true;
    clearProviderStall();
    update({isPlaying:true,buffering:false,providerBuffering:false,blocked:false});
  }
  function ended() {
    if(holding || finished || !began || !wantsPlay)return;
    finished=true;
    clearProviderStall();
    update({isPlaying:false,buffering:true,providerBuffering:false});
    callbacks.ended();
  }
  function block(message) {
    clearProviderStall();
    update({blocked:true,isPlaying:false,buffering:false,providerBuffering:false});
    if(!document.hidden)callbacks.message(message);
  }
  function settleAndroidStart(started) {
    const attempt=androidStart;
    if(!attempt)return;
    androidStart=null;
    attempt.cleanup();
    attempt.resolve(started);
  }
  function hold(continuing=false,keepCurrent=false) {
    pendingSeek=null;
    cancelFadeStart();
    finishFade();
    clearRecovery();
    clearProviderStall();
    const keepPlaying=keepCurrent && (androidId || ((standby || preferNative) && nativeMode() && !audio.ended && !audio.paused));
    holding=true;
    if(!keepPlaying && !audio.paused && !audio.ended)audio.pause();
    if(!finished)driver?.pause?.();
    if(androidId && !keepPlaying && !finished)android.send('pause');
    update({isPlaying:false,buffering:continuing||!!keepPlaying,providerBuffering:false,buffered:0,time:0,total:0,blocked:false});
  }
  function releaseMedia(element) {
    clearMediaInput(element);
    if(!element.paused && !element.ended)element.pause();
    if(element.hasAttribute('src')) {
      element.removeAttribute('src');
      element.load();
    }
  }
  function clearMediaInput(element) {
    const input=mediaInputs.get(element);
    mediaInputs.delete(element);
    input?.fail?.();
    input?.hls?.destroy();
  }
  function setMediaInput(element,source) {
    clearMediaInput(element);
    const url=mediaUrl(source);
    const input={source};
    mediaInputs.set(element,input);
    if(!source?.hls || nativeHls(element)) {
      element.src=url;
      return input;
    }
    if(element.hasAttribute('src')) {
      element.removeAttribute('src');
      element.load();
    }
    input.failure=new Promise(resolve=>{
      input.fail=()=>{input.failed=true;resolve();};
    });
    input.ready=loadHls().then(Hls=>{
      if(mediaInputs.get(element)!==input || !Hls.isSupported())throw new Error('HLS unavailable');
      const hls=new Hls({maxBufferLength:45,maxMaxBufferLength:90,backBufferLength:45});
      input.hls=hls;
      hls.on(Hls.Events.ERROR,(_,error)=>{
        if(!error.fatal || input.failed || mediaInputs.get(element)!==input)return;
        input.fail();
        if(element!==audio || !nativeMode() || !began || holding || !wantsPlay || recovery)return;
        const at=element.currentTime||state.time;
        if(!recoverNative(at))callbacks.error(state.mode,at);
      });
      hls.loadSource(url);
      hls.attachMedia(element);
    }).catch(input.fail);
    return input;
  }
  function startMedia(element,input) {
    if(!input?.ready)return element.play();
    const unavailable=()=>{throw new Error('HLS unavailable');};
    return Promise.race([
      input.ready.then(()=>input.failed?unavailable():element.play()),
      input.failure.then(unavailable)
    ]);
  }
  function clearStaged() {
    if(!staged)return;
    staged.cleanup();
    releaseMedia(staged.element);
    staged=null;
  }
  function prepareMedia(source,signal) {
    const url=mediaUrl(source);
    if(!standby || fade || !(remoteMedia(source) || /^blob:/.test(url||'')) || signal?.aborted || staged?.url===url)return;
    clearStaged();
    const element=standby;
    element.preload='auto';
    setMediaInput(element,source);
    const cancel=()=>{if(staged?.element===element && staged?.url===url)clearStaged();};
    signal?.addEventListener('abort',cancel,{once:true});
    staged={url,element,cleanup:()=>signal?.removeEventListener('abort',cancel)};
  }
  function reset(keepNative=false,keepAndroid=false,keepRunning=false) {
    pendingSeek=null;
    alternateStreams=[];
    cancelFadeStart();
    finishFade();
    settleAndroidStart(false);
    state.epoch++;
    state.generation++;
    clearTimeout(retryTimer);
    clearRecovery();
    clearProviderStall();
    state.mode = '';
    holding=false;
    wantsPlay=false;
    if(androidId && !keepAndroid) {
      syncAndroid=false;
      android.send(android.supportsControls?.()?'release':'stop');
    }
    androidId='';
    androidNext=androidPrevious='';
    androidTerminal=false;
    if(!keepRunning && !audio.paused && !audio.ended)audio.pause();
    if(!keepNative) {
      clearStaged();
      releaseMedia(audio);
    }
    driver?.destroy?.();
    driver = null;
    frame.replaceChildren();
    update({android:false,isPlaying:false,buffering:false,providerBuffering:false,buffered:0,time:0,total:0,blocked:false});
  }
  async function switchToPrepared(source,kind,signal) {
    const url=mediaUrl(source);
    if(!standby || !(remoteMedia(source) || kind==='local' && staged?.url===url && /^blob:/.test(url||'')))return false;
    if((audio.paused || audio.ended) && (staged?.url!==url || standby.readyState<2))return false;
    prepareMedia(source,signal);
    const next=staged;
    if(!next || next.url!==url || signal?.aborted)return false;
    const epoch=state.epoch;
    next.element.volume=0;
    let timer,abort;
    try {
      const cancelled=new Promise((_,reject)=>{
        abort=()=>reject(new Error('Cancelled'));
        signal?.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>reject(new Error('Audio unavailable')),1800);
      });
      await Promise.race([startMedia(next.element,mediaInputs.get(next.element)),cancelled]);
      if(signal?.aborted || epoch!==state.epoch || staged!==next)return false;
      const previous=audio;
      next.cleanup();
      staged=null;
      reset(true);
      audio=next.element;
      standby=previous;
      connectMedia(audio);
      audio.volume=state.volume;
      releaseMedia(standby);
      begin(kind);
      playing();
      position();
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      if(staged===next)clearStaged();
    }
  }
  function finishFade() {
    if(!fade)return;
    const tail=fade;
    fade=null;
    clearInterval(tail.timer);
    setVolume(state.volume);
    tail.release();
  }
  function cancelFadeStart() {
    if(fadeStarting && staged===fadeStarting)clearStaged();
    fadeStarting=null;
  }
  function applyFade() {
    const progress=Math.min(1,(performance.now()-fade.start)/fade.duration);
    if(progress>=1 || fade.ended()){finishFade();return;}
    fade.volume(state.volume*(1-progress));
    setVolume(state.volume*progress);
  }
  function startFade(duration,tail) {
    fade={...tail,duration,start:performance.now(),timer:setInterval(applyFade,40)};
  }
  function mediaTail(element) {
    return {ended:()=>element.ended, volume:value=>{element.volume=value;}, release:()=>releaseMedia(element)};
  }
  function remainingTime() {
    if(nativeMode())return (audio.duration-audio.currentTime)/(audio.playbackRate||1);
    return (state.total-(driver?.clock?.()||state.time))/(driver?.speed?.()||1);
  }
  function withinFade(seconds) {
    const remaining=remainingTime();
    return !holding && state.isPlaying && remaining>.2 && remaining<=seconds;
  }
  async function crossfade(source,kind,claim) {
    const seconds=config?.crossfade||0;
    const next=staged;
    if(!seconds || !next || !nativeModes.has(kind) || fade || fadeStarting ||
      !nativeMode() || audio.paused ||
      next.url!==mediaUrl(source) || next.element.readyState<3 || !withinFade(seconds))return;
    const generation=state.generation;
    if(fadeAttempt?.generation===generation && fadeAttempt.url===next.url)return;
    fadeAttempt={generation,url:next.url};
    fadeStarting=next;
    next.element.volume=0;
    try {
      await startMedia(next.element,mediaInputs.get(next.element));
      if(staged!==next || state.generation!==generation || !wantsPlay || !config?.crossfade || !withinFade(seconds) || !claim())return;
      const duration=Math.min(seconds,remainingTime())*1000;
      const previous=audio;
      const tail=mediaTail(previous);
      next.cleanup();
      staged=null;
      audio=next.element;
      standby=previous;
      connectMedia(audio);
      startFade(duration,tail);
      begin(kind);
      playing();
      position();
    } catch {} finally {
      if(fadeStarting===next)cancelFadeStart();
    }
  }
  async function playOnAndroid(urls,kind,track,signal) {
    const request=crypto.randomUUID();
    if(!android.send('play',{item:{...track,kind,urls,playRequest:request},volume:state.volume}))return false;
    android.send('effects',fx);
    reset(false,true);
    androidId=track.id;
    state.android=true;
    const epoch=state.epoch;
    const started=new Promise(resolve=>{
      const abort=()=>settleAndroidStart(false);
      const timeout=setTimeout(abort,5600);
      signal?.addEventListener('abort',abort,{once:true});
      androidStart={request,resolve,cleanup:()=>{
        clearTimeout(timeout);
        signal?.removeEventListener('abort',abort);
      }};
    });
    begin(kind,track.duration||0);
    if(await started)return true;
    if(epoch===state.epoch)reset();
    return false;
  }
  async function playMedia(urls, kind, {backupOnBlock=false,signal,track,startLimit}={}) {
    if (!nativeModes.has(kind) || !urls.length || signal?.aborted) return false;
    // Свои файлы играет сам WebView: нативный плеер Android не видит адреса blob: этой страницы.
    const progressive=urls.filter(source=>!source?.hls && !communityMedia(source)).map(mediaUrl);
    if(kind!=='local' && progressive.length && track?.id && android?.available() && await playOnAndroid(progressive,kind,track,signal))return !signal?.aborted;
    if(signal?.aborted)return false;
    if(standby && await switchToPrepared(urls[0],kind,signal)) {
      alternateStreams=urls.slice(1);
      return true;
    }
    if(signal?.aborted)return false;
    clearStaged();
    // On iOS keep the same authorized element active until its source changes.
    reset(true,false,preferNative && nativeMode());
    if(installedAndroid() && usesMediaEffects())unlock();
    const epoch = state.epoch;
    const candidates=urls.slice(0,3);
    const deadline=performance.now()+(startLimit??(urls[0]?.hls?8500:Math.max(4800,candidates.length*2400)));
    for (const [index,source] of candidates.entries()) {
      if (!(remoteMedia(source) || (kind==='local' && /^blob:/.test(mediaUrl(source)||''))) || epoch !== state.epoch || signal?.aborted) continue;
      const remaining=deadline-performance.now();
      if(remaining<=0)break;
      let timeout;
      begin(kind);
      try {
        const input=setMediaInput(audio,source);
        const limit=source?.hls?4200:candidates.length>1?2400:4000;
        const element=audio;
        let abort;
        const stop=new Promise((_,reject)=>{
          abort=()=>reject(new DOMException('Playback cancelled','AbortError'));
          signal?.addEventListener('abort',abort,{once:true});
          timeout=setTimeout(()=>reject(new Error('Audio unavailable')),Math.min(remaining,limit));
        });
        try {await Promise.race([startMedia(element,input),stop]);}
        finally {signal?.removeEventListener('abort',abort);}
        if(epoch!==state.epoch)return false;
        if(signal?.aborted){reset();return false;}
        alternateStreams=candidates.slice(index+1);
        if(!began && !element.paused)playing();
        return true;
      } catch(error) {
        if(epoch!==state.epoch)return false;
        if(signal?.aborted){reset();return false;}
        if(error.name==='NotAllowedError') {
          if(backupOnBlock)break;
          block('Нажми ▶, чтобы продолжить воспроизведение.');
          return true;
        }
      } finally {clearTimeout(timeout);}
    }
    if (epoch === state.epoch && !signal?.aborted) reset();
    return false;
  }
  function clearRecovery() {
    clearTimeout(stallTimer);
    if(recovery)recovery.element.removeEventListener('loadedmetadata',recovery.restore);
    recovery=null;
  }
  function recoverNative(at) {
    const source=mediaInputs.get(audio)?.source || audio.currentSrc || audio.src;
    if(holding || !wantsPlay || !began || !(at>2) || resumeTries>=2 || !remoteMedia(source))return false;
    if(nativeDesktopUrl(source) && window.seeleDesktop?.refreshAudio)return false;
    clearRecovery();
    resumeTries++;
    const element=audio,epoch=state.epoch,attemptNumber=resumeTries;
    const restore=()=>{
      if(recovery!==attempt || element!==audio || state.epoch!==epoch)return;
      recovery=null;
      const duration=element.duration;
      const target=Number.isFinite(duration)&&duration>0?Math.min(at,Math.max(0,duration-.25)):at;
      try {element.currentTime=target;} catch {}
      position();
    };
    const attempt={element,restore};
    recovery=attempt;
    element.addEventListener('loadedmetadata',restore,{once:true});
    const input=setMediaInput(element,alternateStreams.shift() || source);
    update({time:at,isPlaying:false,buffering:true});
    const failed=error=>{
      if(element!==audio || state.epoch!==epoch || attemptNumber!==resumeTries || holding || !wantsPlay)return;
      if(error?.name==='NotAllowedError'){block('Нажми ▶, чтобы продолжить воспроизведение.');return;}
      clearRecovery();
      callbacks.error(state.mode,at);
    };
    stallTimer=setTimeout(()=>{if(!state.isPlaying)failed();},8000);
    startMedia(element,input).catch(failed);
    return true;
  }
  function clearProviderStall() {
    clearTimeout(providerStallTimer);
    providerStallTimer=undefined;
    providerRetried=false;
  }
  function watchProviderBuffer(retry,report) {
    const {epoch,mode}=state;
    const waiting=()=>epoch===state.epoch && mode===state.mode && !holding && wantsPlay &&
      !finished && !state.blocked && state.providerBuffering;
    if(providerStallTimer!==undefined)return;
    const check=()=>{
      providerStallTimer=undefined;
      if(!waiting())return;
      if(providerRetried) {
        report(mode,state.time);
        return;
      }
      providerRetried=true;
      retry();
      if(waiting() && providerStallTimer===undefined)providerStallTimer=setTimeout(check,12000);
    };
    providerStallTimer=setTimeout(check,12000);
  }
  const position = () => {
    if (holding || !nativeMode() || recovery) return;
    applyPendingSeek();
    const time=pendingSeek ?? (audio.currentTime||0);
    const total=Number.isFinite(audio.duration)?audio.duration:0;
    const ranges=audio.buffered;
    let buffered=0;
    for(let i=0;i<(ranges?.length||0);i++) {
      if(ranges.start(i)<=time+.1 && ranges.end(i)>=time) {
        buffered=total?Math.min(1,ranges.end(i)/total):0;
        break;
      }
    }
    update({time,total,buffered});
  };
  for(const element of [audio,standby].filter(Boolean)) {
    const active=fn=>()=>{if(element===audio && nativeMode())fn();};
    element.addEventListener('timeupdate',active(position));
    element.addEventListener('progress',active(position));
    element.addEventListener('seeking',active(()=>{
      state.generation++;
      position();
    }));
    element.addEventListener('loadedmetadata',active(position));
    element.addEventListener('durationchange',active(position));
    element.addEventListener('canplay',active(()=>{if(pendingSeek!==null)position();}));
    element.addEventListener('playing',active(()=>{
      if(audio.paused || holding)return;
      if(preferNative && !wantsPlay){audio.pause();return;}
      playing();
    }));
    element.addEventListener('waiting',active(()=>{
      if(holding || !wantsPlay || !began || recovery || !(state.time>2))return;
      clearTimeout(stallTimer);
      const epoch=state.epoch;
      stallTimer=setTimeout(()=>{
        if(element!==audio || state.epoch!==epoch || holding || !wantsPlay || audio.paused || audio.readyState>=3)return;
        const at=audio.currentTime||state.time;
        if(!recoverNative(at))callbacks.error(state.mode,at);
      },8000);
    }));
    element.addEventListener('pause',active(()=>{
      if(holding || !audio.paused)return;
      if(audio.ended){ended();return;}
      if(preferNative || began)update({isPlaying:false,buffering:!preferNative && document.hidden && wantsPlay,providerBuffering:false});
    }));
    element.addEventListener('ended',active(()=>{
      if(!audio.ended)return;
      const total=Number.isFinite(audio.duration)?audio.duration:state.total;
      const at=audio.currentTime||0;
      if(began && total>30 && at<total-5 && wantsPlay) {
        if(!recoverNative(at))callbacks.error(state.mode,at);
        return;
      }
      ended();
    }));
    element.addEventListener('error',active(()=>{
      if(holding || !wantsPlay || !began)return;
      const input=mediaInputs.get(element);
      if(input?.ready && (recovery || input.failed))return;
      const at=audio.currentTime||state.time;
      if(!recoverNative(at))callbacks.error(state.mode,at);
    }));
  }
  function openBrowserVideo(track,startAt,{pip=null,surface=window,autoplay=true}={}) {
    const {panel,frame:slot,title,link}=browserVideo;
    const page=surface;
    const doc=page.document;
    const container=pip?doc.body:slot;
    const iframe=doc.createElement('iframe');
    const args=new URLSearchParams({enablejsapi:'1',origin:location.origin,playsinline:'1',rel:'0'});
    if(startAt>0)args.set('start',Math.floor(startAt));
    iframe.src='https://www.youtube.com/embed/'+track.video+'?'+args;
    iframe.title=track.title+' · YouTube';
    iframe.referrerPolicy='strict-origin-when-cross-origin';
    iframe.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
    iframe.allowFullscreen=true;
    title.textContent=track.title;
    const watchUrl='https://www.youtube.com/watch?v='+track.video;
    link.href=watchUrl;
    if(pip) {
      pip.document.title=track.title+' · YouTube';
      doc.body.style.cssText='margin:0;background:#000';
      iframe.style.cssText='display:block;width:100vw;height:100dvh;min-width:200px;min-height:200px;border:0';
    }
    container.replaceChildren(iframe);
    panel.hidden=!!pip;
    let player,target,poll,timer;
    let playWhenVisible=autoplay;
    const position=()=>target?.getCurrentTime()||state.time||startAt;
    const openAtCurrentTime=()=>{
      const time=Math.floor(position());
      link.href=time>0?watchUrl+'&t='+time+'s':watchUrl;
    };
    const visible=()=>{
      if(doc.hidden)return false;
      const rect=iframe.getBoundingClientRect();
      const width=Math.min(rect.right,page.innerWidth)-Math.max(rect.left,0);
      const height=Math.min(rect.bottom,page.innerHeight)-Math.max(rect.top,0);
      return rect.width>=200 && rect.height>=200 && width>0 && height>0 && width*height>rect.width*rect.height/2;
    };
    const active=()=>driver===session && state.mode==='youtube';
    const syncPosition=()=>{
      if(active() && target && !holding)update({
        time:target.getCurrentTime()||0,total:target.getDuration()||state.total,
        buffered:Math.max(0,Math.min(1,Number(target.getVideoLoadedFraction?.())||0))
      });
    };
    const resumeWhenVisible=()=>{
      if(!active() || !target || holding || !wantsPlay || !visible())return;
      playWhenVisible=false;
      target.playVideo();
    };
    const suspend=()=>{
      playWhenVisible=wantsPlay;
      clearProviderStall();
      target?.pauseVideo();
      update({isPlaying:false,buffering:false,providerBuffering:false});
    };
    const syncVisibility=()=>{
      if(!active())return;
      if(visible()) {
        if(playWhenVisible)resumeWhenVisible();
      } else if(state.isPlaying || state.providerBuffering)suspend();
    };
    const observer=new page.IntersectionObserver(syncVisibility,{threshold:.51});
    const transfer=(destination,at,shouldPlay)=>{
      session.destroy();
      wantsPlay=shouldPlay;
      update({time:at,isPlaying:false,buffering:shouldPlay,providerBuffering:false,blocked:false});
      openBrowserVideo(track,at,{...destination,autoplay:shouldPlay});
    };
    const returnToPage=()=>{
      if(active())transfer({},state.time||startAt,wantsPlay);
    };
    const session={
      play:()=>{
        playWhenVisible=true;
        resumeWhenVisible();
      },
      pause:()=>{
        playWhenVisible=false;
        target?.pauseVideo();
      },
      seek:time=>target?.seekTo(time,true),
      volume:value=>target?.setVolume(value*100),
      rate:value=>target?.setPlaybackRate(value),
      speed:()=>target?.getPlaybackRate(),
      clock:()=>target?.getCurrentTime(),
      popOut:async()=>{
        const floating=await window.documentPictureInPicture.requestWindow({width:380,height:230});
        if(!active() || pip) {floating.close();return;}
        const host=floating.document.createElement('iframe');
        host.title='Seele';
        host.allow=iframe.allow;
        host.allowFullscreen=true;
        host.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0';
        host.src=new URL('/youtube-window.html',location.origin).href;
        try {
          await new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>reject(new Error('Picture-in-picture document timeout')),5000);
            host.onload=()=>{clearTimeout(timeout);resolve();};
            floating.document.body.replaceChildren(host);
          });
          const surface=host.contentWindow;
          if(!active() || floating.closed) {floating.close();return;}
          if(surface.location.pathname!=='/youtube-window.html')throw new Error('Picture-in-picture document unavailable');
          transfer({pip:floating,surface},position(),wantsPlay);
        } catch(error) {
          floating.close();
          throw error;
        }
      },
      destroy:()=>{
        clearTimeout(timer);
        clearInterval(poll);
        observer.disconnect();
        doc.removeEventListener('visibilitychange',syncVisibility);
        link.removeEventListener('click',openAtCurrentTime);
        player?.destroy();
        container.replaceChildren();
        panel.hidden=true;
        if(pip) {
          pip.removeEventListener('pagehide',returnToPage);
          if(!pip.closed)pip.close();
        }
      }
    };
    const fail=()=>{
      if(!active())return;
      if(pip) {
        returnToPage();
        callbacks.message('Не удалось открыть YouTube в отдельном окне.');
      } else callbacks.error('youtube');
    };
    driver=session;
    observer.observe(iframe);
    doc.addEventListener('visibilitychange',syncVisibility);
    if(pip)pip.addEventListener('pagehide',returnToPage);
    else link.addEventListener('click',openAtCurrentTime);
    timer=setTimeout(fail,14000);
    const youtube=pip?requestScript('https://www.youtube.com/iframe_api','YT','onYouTubeIframeAPIReady',page):getSDK('youtube');
    youtube.then(YT=>{
      if(!active())return;
      player=new YT.Player(iframe,{events:{
        onReady:({target:ready})=>{
          if(!active())return;
          target=ready;
          clearTimeout(timer);
          session.volume(state.volume);
          session.rate(fx.speed);
          poll=setInterval(syncPosition,300);
          resumeWhenVisible();
        },
        onStateChange:({data})=>{
          if(!active() || holding)return;
          if(data===YT.PlayerState.PLAYING) {
            wantsPlay=true;
            if(!visible()){suspend();return;}
            playWhenVisible=false;
            finished=false;
            playing();
          } else if(data===YT.PlayerState.BUFFERING && wantsPlay) {
            if(!visible()){suspend();return;}
            update({isPlaying:false,buffering:true,providerBuffering:true});
            watchProviderBuffer(()=>{if(wantsPlay && visible())target.playVideo();},fail);
          } else if(data===YT.PlayerState.PAUSED || data===YT.PlayerState.ENDED) {
            clearProviderStall();
            if(data===YT.PlayerState.ENDED)ended();
            else update({isPlaying:false,buffering:false,providerBuffering:false});
          }
        },
        onAutoplayBlocked:()=>{
          if(active() && wantsPlay && !state.isPlaying)block('Нажми ▶ в плеере YouTube.');
        },
        onError:fail
      }});
    }).catch(fail);
  }
  function embed(kind, track, {startAt=0}={}) {
    if(kind==='youtube' && (!browserVideo || !/^[\w-]{11}$/.test(track.video||'')))return;
    if(state.mode===kind && driver?.load) {
      begin(kind,track.duration||0);
      driver.load(track,startAt);
      return;
    }
    reset();
    const epoch = state.epoch;
    const valid = () => epoch === state.epoch;
    const guard = fn => (...args) => {if (valid()) fn(...args);};
    const fail = guard(() => callbacks.error(kind));
    const set = guard(data=>{if(!holding)update(data);});
    const finish = guard(ended);
    begin(kind,track.duration||0);
    if(kind==='youtube') {
      openBrowserVideo(track,startAt);
    } else if (kind === 'soundcloud') {
      const iframe=document.createElement('iframe');
      iframe.title=track.title;
      iframe.allow='autoplay';
      iframe.height = '112';
      const args = new URLSearchParams({url:track.url,auto_play:'true',show_artwork:'true',show_comments:'false',buying:'false',sharing:'false'});
      iframe.src = 'https://w.soundcloud.com/player/?' + args;
      frame.replaceChildren(iframe);
      getSDK(kind).then(guard(SC => {
        const widget = SC.Widget(iframe);
        const events = SC.Widget.Events;
        let loadSequence=0;
        let changingSound=false;
        let resumeAt=startAt;
        const ready=guard(()=>{
          if(holding)return;
          driver.volume(state.volume);
          widget.getDuration(guard(n=>set({total:n/1000})));
          // Окно SoundCloud тоже может дать только отрывок (Go+ или закрыто в стране) — тогда это ошибка,
          // и плеер ищет звук в другом месте, а не играет 30 секунд.
          widget.getCurrentSound?.(guard(sound=>{
            const full=Number(sound?.full_duration)||0, length=Number(sound?.duration)||0;
            if(['SNIP','BLOCK'].includes(sound?.policy) || (full && length && length<full-5000)){widget.pause();fail();}
          }));
          if(wantsPlay)widget.play();
        });
        driver = {pause:()=>widget.pause(),play:()=>widget.play(),
          seek:n=>widget.seekTo(n*1000),volume:v=>widget.setVolume(v*100),
          load:(item,position=0)=>{
            const loadId=++loadSequence;
            changingSound=true;
            resumeAt=position;
            const callback=()=>{
              if(loadId!==loadSequence)return;
              changingSound=false;
              ready();
            };
            widget.load(item.url,{auto_play:true,show_artwork:true,show_comments:false,callback});
          }};
        widget.bind(events.READY,guard(()=>{if(!changingSound)ready();}));
        widget.bind(events.PLAY,guard(()=>{
          if(changingSound)return;
          if(resumeAt>0) {
            widget.seekTo(resumeAt*1000);
            resumeAt=0;
          }
          playing();
        }));
        widget.bind(events.PAUSE,guard(()=>{if(!changingSound)set({isPlaying:false});}));
        widget.bind(events.PLAY_PROGRESS,guard(event=>{
          if(changingSound || holding)return;
          if(!state.isPlaying && wantsPlay && event.currentPosition>0)playing();
          set({time:event.currentPosition/1000});
        }));
        widget.bind(events.FINISH,guard(()=>{if(!changingSound)finish();}));
        if(events.OPEN_SHARE_PANEL)widget.bind(events.OPEN_SHARE_PANEL,guard(()=>{
          if(!changingSound && state.total>0 && state.time>=state.total-1)finish();
        }));
        widget.bind(events.ERROR,fail);
      })).catch(fail);
    } else if (kind === 'spotify') {
      const uriFor=item=>'spotify:'+(['album','playlist'].includes(item.type)?item.type:'track')+':'+(item.url||'').split('/').at(-1);
      let uri=uriFor(track);
      let lastStart=0, attempts=0;
      getSDK(kind).then(guard(api => {
        const slot = document.createElement('div');
        frame.replaceChildren(slot);
        api.createController(slot,{width:'100%',height:'152',uri},controller => {
          if (!valid()) {controller.destroy?.();return;}
          function requestPlay() {
            lastStart=Date.now();
            attempts++;
            controller.play();
          }
          driver = {pause:()=>controller.pause(),play:requestPlay,
            seek:n=>controller.seek(n),destroy:()=>controller.destroy(),load(item) {
              uri=uriFor(item);
              attempts=0;
              if(controller.loadEntity)controller.loadEntity(uri);
              else controller.loadUri(uri);
              requestPlay();
            }};
          controller.addListener('ready',guard(() => {if(!holding&&wantsPlay)requestPlay();}));
          controller.addListener('playback_started',guard(({data})=>{
            if(!state.providerBuffering && (!data?.playingURI || data.playingURI===uri))playing();
          }));
          controller.addListener('playback_update',guard(({data}) => {
            if(holding || (data.playingURI && data.playingURI!==uri))return;
            const time = Number.isFinite(data.position)?data.position/1000:state.time;
            const total = data.duration/1000 || state.total;
            if(data.isPaused && !data.isBuffering && total && (time>=total-.75 || (time<1 && state.time>=total-1.4))) {
              finish();
              return;
            }
            const buffering=Boolean(data.isBuffering && wantsPlay);
            if(!data.isPaused && !data.isBuffering)playing();
            if(!data.isBuffering)clearProviderStall();
            if(!began && wantsPlay && data.isPaused && !data.isBuffering && time===0 && attempts<3 &&
              Date.now()-lastStart>=350)requestPlay();
            set({isPlaying:!data.isPaused&&!data.isBuffering,buffering,providerBuffering:buffering,time,total});
            if(buffering)watchProviderBuffer(()=>{
              if(typeof controller.resume==='function')controller.resume();
              else requestPlay();
            },callbacks.error);
          }));
        });
      })).catch(fail);
    }
  }
  function pause() {
    fadeAttempt=null;
    cancelFadeStart();
    finishFade();
    wantsPlay=false;
    resumeAttempt++;
    if(androidId)android.send('pause');
    clearTimeout(retryTimer);
    clearTimeout(stallTimer);
    clearProviderStall();
    audio.pause();
    driver?.pause?.();
    if(!androidId || state.blocked || state.buffering)update({isPlaying:false,blocked:false,buffering:false,providerBuffering:false});
  }
  function resume() {
    wantsPlay=true;
    finished=false;
    unlock();
    if(androidId)android.send('play-current');
    else if(nativeMode()) {
      const epoch=state.epoch, attempt=++resumeAttempt;
      const active=()=>epoch===state.epoch && attempt===resumeAttempt && !holding && wantsPlay;
      const failed=()=>{
        if(!active())return;
        if(!preferNative){callbacks.error(state.mode);return;}
        const at=pendingSeek ?? (audio.currentTime || state.time);
        if(!recoverNative(at))block('Нажми ▶, чтобы продолжить воспроизведение.');
      };
      if(preferNative) {
        clearTimeout(retryTimer);
        retryTimer=setTimeout(()=>{
          if(audio.paused || audio.readyState<3)failed();
        },8000);
      }
      audio.play().then(()=>{
        if(preferNative && active() && !audio.paused && audio.readyState>=3)playing();
      }).catch(error=>{
        if(!active())return;
        clearTimeout(retryTimer);
        if(error.name==='NotAllowedError')block('Нажми ▶, чтобы продолжить воспроизведение.');
        else failed();
      });
    } else driver?.play?.();
  }
  function retryStart() {
    if(!wantsPlay || holding || !state.mode)return;
    if(nativeMode() && audio.currentTime<1 && audio.readyState<2 && !mediaInputs.get(audio)?.hls)audio.load();
    resume();
  }
  function toggle() {
    if(androidId) {
      if(state.isPlaying || state.buffering)pause();
      else resume();
      return;
    }
    if(state.buffering && wantsPlay){pause();return;}
    if (nativeMode()) {
      if(audio.paused)resume();
      else pause();
    } else if (state.mode) {
      if(state.isPlaying){pause();return;}
      resume();
      const {epoch,generation,mode}=state;
      clearTimeout(retryTimer);
      retryTimer=setTimeout(()=>{
        if(epoch===state.epoch && generation===state.generation && wantsPlay && !state.isPlaying &&
          !state.providerBuffering)callbacks.error(mode);
      },driver?9000:14000);
    }
  }
  function applyPendingSeek() {
    if(pendingSeek===null || preferNative && audio.seekable?.length===0)return;
    const target=pendingSeek;
    pendingSeek=null;
    try {
      audio.currentTime=Number.isFinite(audio.duration) && audio.duration>0
        ? Math.min(target,Math.max(0,audio.duration-.25)) : target;
    } catch {pendingSeek=target;}
  }
  function seek(time) {
    if(!Number.isFinite(time))return;
    cancelFadeStart();
    finishFade();
    clearRecovery();
    state.generation++;
    const next = Math.max(0,state.total?Math.min(state.total-.25,time):time);
    if(androidId)android.send('seek',{position:Math.round(next*1000)});
    else if (nativeMode()) {pendingSeek=next;applyPendingSeek();}
    else driver?.seek?.(next);
    update({time:next});
  }
  function bins(target) {
    if (!sources.has(audio) || !state.isPlaying || !nativeMode()) return false;
    analyser.getByteFrequencyData(target);
    return true;
  }
  function recoverPlayback() {
    if(document.hidden || holding || !wantsPlay)return;
    if(nativeMode()&&audio.ended){ended();return;}
    if(preferNative && nativeMode()) {
      if(!audio.paused && audio.readyState>=3 && !state.isPlaying)playing();
      return;
    }
    if(state.blocked)resume();
    else if(nativeMode()&&audio.paused&&began)resume();
    else if(nativeMode()&&!audio.paused&&sources.has(audio)&&context?.state!=='running')context.resume().catch(()=>{});
  }
  document.addEventListener('visibilitychange',recoverPlayback);
  window.addEventListener?.('pageshow',recoverPlayback);
  android?.observe(status=>{
    const track=status?.track;
    if(androidStart) {
      if(track?.id!==androidId || track.playRequest!==androidStart.request)return;
      if(status.event==='error' || status.event==='ended') {
        settleAndroidStart(false);
        return;
      }
      if(!status.playing || !(status.position>0))return;
      settleAndroidStart(true);
    }
    if(track?.kind==='preview') {
      if(androidId)reset();
      else if(syncAndroid) {
        syncAndroid=false;
        android.send(android.supportsControls?.()?'release':'stop');
      }
      return;
    }
    if(!track?.id) {
      if(androidId)reset(false,true);
      return;
    }
    if(holding || (!androidId && !syncAndroid))return;
    if(track.id!==androidId) {
      reset(false,true);
      androidId=track.id;
      callbacks.androidTrack?.(track);
      state.android=true;
      begin(track.kind,track.duration||0);
    }
    androidNext=status.nextId||'';
    androidPrevious=status.previousId||'';
    if(status.event==='error' || status.event==='ended') {
      if(androidTerminal)return;
      androidTerminal=true;
      const position=Math.max(state.time,Number(status.position)/1000||0);
      const duration=Number(status.duration)/1000||state.total;
      if(status.event==='error' || duration>15 && duration-position>Math.max(3,duration*.05)) {
        callbacks.error(state.mode,position);
      } else ended();
      return;
    }
    androidTerminal=false;
    wantsPlay=!!status.playing || !!status.buffering;
    if(status.playing)began=true;
    update({isPlaying:!!status.playing,buffering:!!status.buffering,time:status.position/1000,
      total:status.duration?status.duration/1000:state.total,blocked:false});
  });
  function queueAndroid(parent,items) {
    if(parent!==androidId || !android.send('queue',{parent,items}))return false;
    if(items[0]?.id!==androidNext)androidNext='';
    return true;
  }
  function skipAndroid(id) {
    return state.android && !holding && android.supportsControls?.() &&
      (id===androidNext || id===androidPrevious) && android.send('skip-ready',{id,parent:androidId});
  }
  const canPlayHls=()=>android?.available() || nativeHls(audio) || !!globalThis.MediaSource;
  return {state,unlock,settings,effects,reset,hold,warmProvider,prepareMedia,playMedia,crossfade,embed,toggle,seek,bins,pause,resume,retryStart,queueAndroid,skipAndroid,canPlayHls,
    popOutVideo:()=>state.mode==='youtube'?driver?.popOut?.():null,
    usesDesktopStream:()=>nativeDesktopUrl(mediaInputs.get(audio)?.source || audio.currentSrc || audio.src),
    systemPlaying:()=>nativeMode()?(!audio.paused && !audio.ended && !state.blocked):state.isPlaying,
    canCrossfade:()=>!!standby,
    canStageCrossfade:()=>!!standby && !fade,
    awaitingPlayback:()=>wantsPlay&&!holding,suspend:()=>context?.suspend().catch(()=>{})};
}

