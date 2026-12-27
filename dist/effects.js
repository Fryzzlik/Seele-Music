// Sound effects: speed (slowed / sped up), 6-band equalizer, gain, «8D» rotation and echo.
// Settings live in localStorage; «Запомнить» keeps them for one track and restores them when it plays again.
export const FX_FREQUENCIES = [60, 150, 400, 1000, 2400, 15000];
export const FX_LABELS = ['60', '150', '400', '1k', '2.4k', '15k'];
const KEY = 'ongaku-fx', TRACKS = 'ongaku-fx-tracks', CUSTOM = 'ongaku-fx-presets';
export const SPEEDS = {slowed: .85, default: 1, speed: 1.25};
const BUILTIN = {
  'Нейтральный': [0, 0, 0, 0, 0, 0],
  'Басы': [8, 5, 1, 0, 0, 1],
  'Высокие': [0, 0, -1, 1, 4, 7],
  'Вокал': [-3, -1, 2, 4, 3, 0],
};
const ROTATE = ['Нет', 'Медленно', 'Быстро'], ECHO = ['Нет', 'Лёгкое', 'Сильное'];
const clamp = (value, min, max, fallback) => Number.isFinite(+value) ? Math.min(max, Math.max(min, +value)) : fallback;

export function cleanFx(value = {}) {
  const speed = clamp(value.speed, .5, 1.5, 1);
  return {
    speed: Math.round(speed * 100) / 100,
    speedMode: ['slowed', 'default', 'speed', 'custom'].includes(value.speedMode) ? value.speedMode : speed === 1 ? 'default' : 'custom',
    bands: FX_FREQUENCIES.map((_, i) => Math.round(clamp(value.bands?.[i], -12, 12, 0))),
    gain: Math.round(clamp(value.gain, -12, 12, 0)),
    rotate: Math.round(clamp(value.rotate, 0, 2, 0)),
    echo: Math.round(clamp(value.echo, 0, 2, 0)),
  };
}
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

export function createEffects({apply, currentKey, toast}) {
  let fx = cleanFx(read(KEY, {}));
  let custom = read(CUSTOM, {});
  let tracks = read(TRACKS, {});
  let general = fx;          // settings outside a remembered track
  let rememberedKey = '';
  let root = null;
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
  const presets = () => ({...BUILTIN, ...custom});
  const same = (a, b) => a.every((value, i) => value === b[i]);

  function commit(next, {persist = true} = {}) {
    fx = cleanFx(next);
    const key = currentKey();
    if (key && tracks[key]) { tracks[key] = fx; write(TRACKS, tracks); }
    else if (persist) { general = fx; write(KEY, fx); }
    apply(fx);
    render();
  }
  /** Called when a new track starts: restores remembered settings or returns to the general ones. */
  function trackChanged() {
    const key = currentKey();
    const saved = key && tracks[key];
    if (saved) { rememberedKey = key; fx = cleanFx(saved); }
    else if (rememberedKey) { rememberedKey = ''; fx = general; }
    else return render();
    apply(fx);
    render();
  }
  function toggleRemember() {
    const key = currentKey();
    if (!key) return toast?.('Сначала включи трек');
    if (tracks[key]) {
      delete tracks[key];
      rememberedKey = '';
      fx = general;
      apply(fx);
      toast?.('Настройки для трека забыты');
    } else {
      tracks[key] = fx;
      const keys = Object.keys(tracks);
      if (keys.length > 300) delete tracks[keys[0]];
      rememberedKey = key;
      toast?.('Запомнил настройки для этого трека');
    }
    write(TRACKS, tracks);
    render();
  }

  function chip(label, action, value, active, iconText = '') {
    return '<button type="button" class="fx-chip' + (active ? ' active' : '') + '" data-fx="' + action + '" data-value="' + esc(value) +
      '" aria-pressed="' + active + '">' + (iconText ? '<span aria-hidden="true">' + iconText + '</span>' : '') + esc(label) + '</button>';
  }
  function render() {
    if (!root) return;
    const key = currentKey();
    const remembered = !!(key && tracks[key]);
    const presetName = Object.entries(presets()).find(([, values]) => same(values, fx.bands))?.[0] || '';
    root.innerHTML =
      '<h3 class="fx-heading">Скорость</h3><div class="fx-chips">' +
        chip('Slowed', 'speed', 'slowed', fx.speedMode === 'slowed', '◔') +
        chip('Default', 'speed', 'default', fx.speedMode === 'default') +
        chip('Speed', 'speed', 'speed', fx.speedMode === 'speed', 'ϟ') +
        chip(fx.speedMode === 'custom' ? 'Своя ×' + fx.speed.toFixed(2) : 'Своя', 'speed', 'custom', fx.speedMode === 'custom', '⚙') + '</div>' +
      (fx.speedMode === 'custom' ? '<label class="fx-slider"><span>×' + fx.speed.toFixed(2) + '</span><input type="range" min="50" max="150" step="1" value="' +
        Math.round(fx.speed * 100) + '" data-fx-input="speed" aria-label="Своя скорость"></label>' : '') +
      '<div class="fx-heading-row"><h3 class="fx-heading">Эквалайзер</h3><button type="button" class="fx-plus" data-fx="save-preset" aria-label="Сохранить свой пресет" title="Сохранить свой пресет">+ Свой пресет</button></div>' +
      '<div class="fx-chips fx-scroll">' + Object.keys(presets()).map(name => chip(name, 'preset', name, name === presetName,
        name === 'Нейтральный' ? '—' : name === 'Басы' ? '◍' : name === 'Высокие' ? '✦' : name === 'Вокал' ? '♪' : '★')).join('') + '</div>' +
      '<div class="fx-bands">' + fx.bands.map((value, i) => '<label class="fx-band"><output>' + (value > 0 ? '+' : '') + value +
        '</output><input type="range" min="-12" max="12" step="1" value="' + value + '" data-fx-input="band" data-band="' + i + '" aria-label="' +
        FX_LABELS[i] + ' Гц"><span>' + FX_LABELS[i] + '</span></label>').join('') + '</div>' +
      '<label class="fx-bar" style="--fill:' + ((fx.gain + 12) / 24 * 100) + '%"><input type="range" min="-12" max="12" step="1" value="' + fx.gain + '" data-fx-input="gain" aria-label="Усиление"><span class="fx-bar-text"><b>Усиление</b><span>' + (fx.gain > 0 ? '+' : '') + fx.gain + ' дБ</span></span></label>' +
      '<h3 class="fx-heading">Пространство</h3>' +
      '<button type="button" class="fx-row" data-fx="rotate" style="--fill:' + (fx.rotate / 2 * 100) + '%"><b>Звук по кругу</b><span>' + ROTATE[fx.rotate] + '</span></button>' +
      '<button type="button" class="fx-row" data-fx="echo" style="--fill:' + (fx.echo / 2 * 100) + '%"><b>Эхо</b><span>' + ECHO[fx.echo] + '</span></button>' +
      '<button type="button" class="fx-remember' + (remembered ? ' active' : '') + '" data-fx="remember" aria-pressed="' + remembered + '">' +
        '<span aria-hidden="true">' + (remembered ? '★' : '☆') + '</span>' + (remembered ? 'Запомнено для трека' : 'Запомнить для трека') + '</button>' +
      (fx.speed !== 1 || fx.rotate || fx.echo || fx.gain || fx.bands.some(Boolean) ? '<button type="button" class="fx-reset" data-fx="reset">Сбросить всё</button>' : '');
  }
  function onClick(event) {
    const button = event.target.closest('[data-fx]');
    if (!button || !root?.contains(button)) return;
    const value = button.dataset.value;
    switch (button.dataset.fx) {
      case 'speed':
        commit({...fx, speedMode: value, speed: value === 'custom' ? (fx.speedMode === 'custom' ? fx.speed : 1.1) : SPEEDS[value]});
        break;
      case 'preset': commit({...fx, bands: presets()[value].slice()}); break;
      case 'rotate': commit({...fx, rotate: (fx.rotate + 1) % 3}); break;
      case 'echo': commit({...fx, echo: (fx.echo + 1) % 3}); break;
      case 'remember': toggleRemember(); break;
      case 'reset': commit(cleanFx({})); break;
      case 'save-preset': {
        const name = (prompt('Название пресета', 'Мой пресет') || '').trim().slice(0, 24);
        if (!name) break;
        if (BUILTIN[name]) { toast?.('Такое название уже занято'); break; }
        custom = {...custom, [name]: fx.bands.slice()};
        const names = Object.keys(custom);
        if (names.length > 8) delete custom[names[0]];
        write(CUSTOM, custom);
        render();
        break;
      }
    }
  }
  function onInput(event) {
    const input = event.target.closest('[data-fx-input]');
    if (!input || !root?.contains(input)) return;
    const value = +input.value;
    const next = {...fx};
    if (input.dataset.fxInput === 'band') { next.bands = fx.bands.slice(); next.bands[+input.dataset.band] = value; }
    if (input.dataset.fxInput === 'gain') next.gain = value;
    if (input.dataset.fxInput === 'speed') { next.speed = value / 100; next.speedMode = 'custom'; }
    fx = cleanFx(next);
    apply(fx);
    // Live feedback without rebuilding the sliders under the finger.
    const label = input.dataset.fxInput === 'band' ? input.previousElementSibling : input.dataset.fxInput === 'gain'
      ? input.nextElementSibling.lastElementChild : input.previousElementSibling;
    if (label) label.textContent = input.dataset.fxInput === 'speed' ? '×' + fx.speed.toFixed(2) : (value > 0 ? '+' : '') + value + (input.dataset.fxInput === 'gain' ? ' дБ' : '');
    if (input.dataset.fxInput === 'gain') input.parentElement.style.setProperty('--fill', ((value + 12) / 24 * 100) + '%');
  }
  function onChange(event) {
    if (event.target.closest('[data-fx-input]') && root?.contains(event.target)) commit(fx);
  }
  function mount(element) {
    root = element;
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    render();
  }
  return {mount, render, trackChanged, get: () => fx, active: () => fx.speed !== 1 || fx.rotate || fx.echo || fx.gain || fx.bands.some(Boolean)};
}
