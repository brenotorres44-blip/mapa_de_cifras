// ==================== SOM (Web Audio, sem arquivos) ====================
// Violão sintetizado com Karplus-Strong + clique de metrônomo.
const Som = (function () {
  let ctx = null, master = null;
  const cache = {};

  function init() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  function bufferCorda(midi) {
    if (cache[midi]) return cache[midi];
    const sr = ctx.sampleRate;
    const dur = 2.4;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const N = Math.max(2, Math.round(sr / freq(midi)));
    let prev = 0;
    for (let i = 0; i < N; i++) { const r = Math.random() * 2 - 1; d[i] = (r + prev) * 0.5; prev = r; }
    const decay = midi < 50 ? 0.9975 : 0.996;
    for (let i = N; i < len; i++) d[i] = 0.5 * (d[i - N] + d[i - N + 1]) * decay;
    const fade = Math.floor(sr * 0.15);
    for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade;
    cache[midi] = buf;
    return buf;
  }

  function tocarNota(midi, quando, vol) {
    const src = ctx.createBufferSource();
    src.buffer = bufferCorda(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, quando);
    g.gain.exponentialRampToValueAtTime(0.0008, quando + 2.3);
    src.connect(lp); lp.connect(g); g.connect(master);
    src.start(quando);
    src.stop(quando + 2.4);
  }

  // Batida no violão: as cordas soam uma depois da outra (rasgueado).
  function acorde(token, opts) {
    if (!init()) return;
    const notas = chordMidiNotes(token);
    if (!notas) return;
    const t = ctx.currentTime + 0.01;
    const paraCima = opts && opts.paraCima;
    const ordem = paraCima ? notas.slice().reverse() : notas;
    const espaco = (opts && opts.espaco) || 0.022;
    ordem.forEach(function (m, i) { tocarNota(m, t + i * espaco, (opts && opts.vol) || 0.26); });
  }

  function nota(midi) {
    if (!init()) return;
    tocarNota(midi, ctx.currentTime + 0.01, 0.3);
  }

  function clique(forte) {
    if (!init()) return;
    const t = ctx.currentTime + 0.005;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = forte ? 1760 : 1100;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(forte ? 0.35 : 0.2, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.08);
  }

  return { init: init, acorde: acorde, nota: nota, clique: clique };
})();
