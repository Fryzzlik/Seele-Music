import {urlValue} from './music.js?v=13';
import {FX_FREQUENCIES} from './effects.js?v=3';

function requestScript(url, readyName, readyValue) {
  if (window[readyName]) return Promise.resolve(window[readyName]);
  return new Promise((resolve,reject) => {
    const name = readyValue;
    const timeout = setTimeout(() => reject(new Error('Player API timeout')), 10500);
    if (name) window[name] = value => { clearTimeout(timeout); resolve(value || window[readyName]); };
    const tag = document.createElement('script');
    tag.src = url;
    tag.async = true;
    tag.onerror = () => {clearTimeout(timeout);reject(new Error('Player API unavailable'));};
    tag.onload = () => {
      if (!name && window[readyName]) { clearTimeout(timeout);resolve(window[readyName]); }
    };
    document.head.append(tag);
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
  if(['soundcloud','spotify','youtube'].includes(kind))getSDK(kind).catch(()=>{});
}
const frequencies = [60,250,1000,4000,12000];
const mediaUrl = source => typeof source==='string' ? source : source?.url;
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
  const {frame,youtube,android} = elements;
  let androidId='', androidTerminal=false, androidStart, androidNext='', androidPrevious='';
  let syncAndroid=true;
  let audio=elements.audio, standby=elements.standby, staged;
  const sources=new WeakSet();
  const mediaInputs=new WeakMap();
  const state = {mode:'',android:false,isPlaying:false,buffering:false,providerBuffering:false,buffered:0,time:0,total:0,volume:.72,epoch:0,generation:0,blocked:false};
  let context, analyser, filters = [], noise = {}, driver = null, retryTimer, youtubeTimer, stallTimer, recovery;
  let providerStallTimer, providerRetried=false;
  let fxNodes=null, fx={speed:1,bands:[0,0,0,0,0,0],gain:0,rotate:0,echo:0};
  let config, holding=false, began=false, finished=false, wantsPlay=false;
  const preferNative=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  if(preferNative)standby=null;
  // local — свои файлы с устройства («Мои файлы»), играют из blob: без интернета.
  const nativeModes=new Set(['direct','sc-direct','local']);
  const nativeMode=()=>!androidId && nativeModes.has(state.mode);
  // On iPhone the media element must stay outside Web Audio: iOS suspends the AudioContext
  // when the screen locks, which silences (and then pauses) anything routed through it.
  if(!preferNative)for(const element of [audio,standby].filter(Boolean)) element.crossOrigin='anonymous';
  let resumeTries=0;

  function connectMedia(element) {
    if(!context || sources.has(element) || preferNative)return;
    context.createMediaElementSource(element).connect(filters[0]);
    sources.add(element);
  }

  function settings(next) {
    config = next;
    state.volume = next.volume / 100;
    audio.volume = state.volume;
    if(androidId)android.send('volume',{value:state.volume});
    driver?.volume?.(state.volume);
    connectMedia(audio);
    filters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(0, context.currentTime, .035);
    });
    for (const [key, gain] of Object.entries(noise)) {
      const mix = next.mixer[key];
      gain.gain.setTargetAtTime(mix.on ? mix.level / 100 * state.volume * .32 : 0,context.currentTime,.07);
    }
  }
  function unlock() {
    if(navigator.audioSession && navigator.audioSession.type!=='playback') {
      try {navigator.audioSession.type='playback';} catch {}
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!context) {
      try {context=new AudioContext();} catch {return;}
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
    Object.assign(state,data);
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
    if(holding)return;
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
    clearRecovery();
    clearProviderStall();
    const keepPlaying=keepCurrent && (androidId || (standby && nativeMode() && !audio.ended && !audio.paused));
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
      const hls=new Hls({maxBufferLength:30,maxMaxBufferLength:55,backBufferLength:60});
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
    if(!standby || !urlValue(url) || signal?.aborted || staged?.url===url)return;
    clearStaged();
    const element=standby;
    element.preload='auto';
    setMediaInput(element,source);
    const cancel=()=>{if(staged?.element===element && staged?.url===url)clearStaged();};
    signal?.addEventListener('abort',cancel,{once:true});
    staged={url,element,cleanup:()=>signal?.removeEventListener('abort',cancel)};
  }
  function reset(keepNative=false,keepAndroid=false) {
    settleAndroidStart(false);
    state.epoch++;
    state.generation++;
    clearTimeout(retryTimer);
    clearRecovery();
    clearProviderStall();
    clearInterval(youtubeTimer);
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
    if(!audio.paused && !audio.ended)audio.pause();
    if(!keepNative) {
      clearStaged();
      releaseMedia(audio);
    }
    driver?.destroy?.();
    driver = null;
    frame.replaceChildren();
    if(youtube) {
      youtube.panel.hidden=true;
      youtube.frame.replaceChildren();
    }
    update({android:false,isPlaying:false,buffering:false,providerBuffering:false,buffered:0,time:0,total:0,blocked:false});
  }
  async function switchToPrepared(source,kind,signal) {
    const url=mediaUrl(source);
    if(!standby || !urlValue(url))return false;
    if((audio.paused || audio.ended) && (staged?.url!==url || standby.readyState<2))return false;
    prepareMedia(source,signal);
    const next=staged;
    if(!next || next.url!==url || signal?.aborted)return false;
    const epoch=state.epoch;
    next.element.volume=state.volume;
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
  async function playMedia(urls, kind, {backupOnBlock=false,signal,track}={}) {
    if (!nativeModes.has(kind) || !urls.length || signal?.aborted) return false;
    // Свои файлы играет сам WebView: нативный плеер Android не видит адреса blob: этой страницы.
    if(kind!=='local' && track?.id && android?.available() && await playOnAndroid(urls.map(mediaUrl),kind,track,signal))return !signal?.aborted;
    if(signal?.aborted)return false;
    const deadline=performance.now()+(urls[0]?.hls?7000:4800);
    if(standby && await switchToPrepared(urls[0],kind,signal))return true;
    if(signal?.aborted)return false;
    clearStaged();
    reset(true);
    const epoch = state.epoch;
    for (const source of urls.slice(0,2)) {
      if (!(urlValue(mediaUrl(source)) || (kind==='local' && /^blob:/.test(mediaUrl(source)||''))) || epoch !== state.epoch || signal?.aborted) continue;
      const remaining=deadline-performance.now();
      if(remaining<=0)break;
      let timeout;
      begin(kind);
      try {
        const input=setMediaInput(audio,source);
        const limit=source?.hls?4200:urls.length>1?2400:4000;
        await Promise.race([startMedia(audio,input),new Promise((_,reject)=>{
          timeout=setTimeout(()=>reject(new Error('Audio unavailable')),Math.min(remaining,limit));
        })]);
        if(epoch===state.epoch && !signal?.aborted && !began && !audio.paused)playing();
        return state.epoch === epoch && !signal?.aborted;
      } catch(error) {
        if(epoch!==state.epoch)return false;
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
    if(holding || !wantsPlay || !began || !(at>2) || resumeTries>=2 || !urlValue(mediaUrl(source)))return false;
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
    const input=setMediaInput(element,source);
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
    const time=audio.currentTime||0;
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
    element.addEventListener('playing',active(()=>{if(!audio.paused)playing();}));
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
      if(began)update({isPlaying:false,buffering:document.hidden && wantsPlay});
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
  function embed(kind, track, {startAt=0}={}) {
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
    if (kind === 'soundcloud') {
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
    } else if (kind === 'youtube') {
      const iframe=document.createElement('iframe');
      const args=new URLSearchParams({enablejsapi:'1',origin:location.origin,playsinline:'1',rel:'0'});
      iframe.src='https://www.youtube.com/embed/'+track.video+'?'+args;
      iframe.title=track.title+' · YouTube';
      iframe.referrerPolicy='strict-origin-when-cross-origin';
      iframe.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
      iframe.allowFullscreen=true;
      youtube.link.href='https://www.youtube.com/watch?v='+track.video;
      youtube.panel.classList.replace('youtube-inline','provider-playback');
      youtube.panel.inert=true;
      youtube.frame.replaceChildren(iframe);
      youtube.panel.hidden=false;
      const playWhenVisible=player=>player.playVideo();
      getSDK(kind).then(guard(YT=>{
        const player=new YT.Player(iframe,{events:{
          onReady:guard(({target})=>{
            driver={play:()=>playWhenVisible(target),pause:()=>target.pauseVideo(),
              seek:time=>target.seekTo(time,true),volume:value=>target.setVolume(value*100),
              rate:value=>{try {target.setPlaybackRate(value);} catch {}},
              load:(item,start=0)=>{
                youtube.link.href='https://www.youtube.com/watch?v='+item.video;
                target.loadVideoById({videoId:item.video,startSeconds:start||0});
                try {target.setPlaybackRate(fx.speed);} catch {}
              },
              destroy:()=>player.destroy()};
            driver.volume(state.volume);
            driver.rate(fx.speed);
            if(wantsPlay && !holding)driver.play();
            youtubeTimer=setInterval(guard(()=>set({time:target.getCurrentTime()||0,total:target.getDuration()||state.total,
              buffered:Math.min(1,Math.max(0,Number(target.getVideoLoadedFraction?.())||0))})),300);
          }),
          onStateChange:guard(({data,target})=>{
            if(data===YT.PlayerState.BUFFERING && wantsPlay && !holding) {
              set({isPlaying:false,buffering:true,providerBuffering:true});
              watchProviderBuffer(()=>{
                target.seekTo(state.time,true);
                target.playVideo();
              },callbacks.error);
            }
            if(data===YT.PlayerState.PLAYING && !holding) {
              wantsPlay=true;
              playing();
            }
            if(data===YT.PlayerState.PAUSED || data===YT.PlayerState.ENDED) {
              clearProviderStall();
              set({isPlaying:false,buffering:false,providerBuffering:false});
            }
            if(data===YT.PlayerState.ENDED && (state.total<=0 || state.time>=state.total-3))finish();
          }),
          onAutoplayBlocked:guard(()=>{
            if(holding)return;
            if(document.hidden)callbacks.error(kind);
            else block('Нажми ▶, чтобы продолжить воспроизведение.');
          }),
          onError:fail
        }});
        if(!driver)driver={destroy:()=>player.destroy()};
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
    wantsPlay=false;
    if(androidId)android.send('pause');
    clearTimeout(retryTimer);
    clearTimeout(stallTimer);
    clearProviderStall();
    audio.pause();
    driver?.pause?.();
    if(state.blocked || state.buffering)update({blocked:false,buffering:false,providerBuffering:false});
  }
  function resume() {
    wantsPlay=true;
    finished=false;
    unlock();
    if(androidId)android.send('play-current');
    else if(nativeMode()) {
      const generation=state.generation;
      audio.play().catch(error=>{
        if(generation!==state.generation || holding || !wantsPlay)return;
        if(error.name==='NotAllowedError')block('Нажми ▶, чтобы продолжить воспроизведение.');
        else callbacks.error(state.mode);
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
      if(state.mode==='youtube')return;
      const {epoch,generation,mode}=state;
      clearTimeout(retryTimer);
      retryTimer=setTimeout(()=>{
        if(epoch===state.epoch && generation===state.generation && wantsPlay && !state.isPlaying &&
          !state.providerBuffering)callbacks.error(mode);
      },driver?9000:14000);
    }
  }
  function seek(time) {
    clearRecovery();
    state.generation++;
    const next = Math.max(0,state.total?Math.min(state.total-.25,time):time);
    if(androidId)android.send('seek',{position:Math.round(next*1000)});
    else if (nativeMode()) audio.currentTime = next;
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
      if(status.event==='error') {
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
    if(status.event==='error' && !androidTerminal) {
      androidTerminal=true;
      callbacks.error(state.mode);
      return;
    }
    if(status.event==='ended') {ended();return;}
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
  return {state,unlock,settings,effects,reset,hold,warmProvider,prepareMedia,playMedia,embed,toggle,seek,bins,pause,resume,retryStart,queueAndroid,skipAndroid,canPlayHls,
    awaitingPlayback:()=>wantsPlay&&!holding,suspend:()=>context?.suspend().catch(()=>{})};
}

