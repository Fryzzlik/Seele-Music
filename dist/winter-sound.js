// Звук ёлочек: колокольчик на каждый прыжок ёлки и звон бубенцов, когда разлетаются искры.
// Всё синтезируется в браузере, без файлов. Свой маленький AudioContext — плеер и его эффекты не трогаем.
let context = null, idleTimer = 0, turn = 0;

// Три ноты — три ёлки (прыгают через 0, 0.11 и 0.22 с). Мелодии по кругу, чтобы не надоедало.
const tunes = [
  [1318.5, 1568.0, 1975.5],   // ми — соль — си
  [1046.5, 1318.5, 1568.0],   // до — ми — соль
  [1568.0, 1318.5, 2093.0],   // соль — ми — до
  [1174.7, 1480.0, 1760.0],   // ре — фа-диез — ля
];

function audio() {
  if (!context) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    try { context = new Context(); } catch { return null; }
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  // Через несколько секунд тишины усыпляем, чтобы не держать звук телефона занятым.
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { context?.suspend().catch(() => {}); }, 4000);
  return context;
}

// Колокольчик: основной тон и негармоничные обертоны, которые гаснут быстрее.
function bell(ctx, out, at, frequency, loud = 1) {
  for (const [ratio, level, decay] of [[1, .5, 1.4], [2.01, .22, .7], [3.02, .12, .45], [4.23, .07, .3], [5.4, .04, .2]]) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency * ratio;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * loud, at + .004);
    gain.gain.exponentialRampToValueAtTime(.0001, at + decay);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + decay + .05);
  }
}

// Бубенцы: короткие высокие всплески шума.
function jingle(ctx, out, at, count = 7) {
  const length = Math.floor(ctx.sampleRate * .06);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  for (let i = 0; i < count; i++) {
    const start = at + i * .045 + Math.random() * .02;
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = .85 + Math.random() * .4;
    filter.type = 'bandpass';
    filter.frequency.value = 6500 + Math.random() * 2500;
    filter.Q.value = 6;
    gain.gain.value = .5 * (1 - i / count * .6);
    source.connect(filter).connect(gain).connect(out);
    source.start(start);
  }
}

export function playWinterChime() {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime + .01;
  const out = ctx.createGain();
  out.gain.value = .22;
  out.connect(ctx.destination);
  const tune = tunes[turn++ % tunes.length];
  tune.forEach((note, index) => bell(ctx, out, now + index * .11, note, index === tune.length - 1 ? 1.1 : .9));
  // Искорки: бубенцы и тихий высокий перелив.
  jingle(ctx, out, now + .3);
  [2637, 3136, 3520].forEach((note, index) => bell(ctx, out, now + .42 + index * .06, note, .25));
}
