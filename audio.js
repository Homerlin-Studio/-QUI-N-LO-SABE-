// Música y efectos de concurso, generados en el navegador con Web Audio.
// No hay archivos de audio: todo se sintetiza, así que pesa poco y carga al instante.
(function () {
  let ctx = null, master, musicBus, sfxBus, delay, noiseBuf;
  let track = null, step = 0, nextTime = 0, timer = null, musicOn = true;
  try { musicOn = localStorage.getItem('qls-music') !== 'off'; } catch (e) {}

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? 0.55 : 0; musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
    // Eco suave para dar sensación de plató.
    delay = ctx.createDelay(1); delay.delayTime.value = 0.28;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    delay.connect(lp).connect(fb).connect(delay); lp.connect(wet).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // ---------- Instrumentos ----------
  function voice(bus, { type = 'sawtooth', midi, t, dur, vol = 0.2, cutoff = 3000, q = 1, attack = 0.01, release = 0.12, detune = 0, send = 0, glideFrom = null }) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.detune.value = detune;
    if (glideFrom != null) { o.frequency.setValueAtTime(hz(glideFrom), t); o.frequency.exponentialRampToValueAtTime(hz(midi), t + 0.08); }
    else o.frequency.setValueAtTime(hz(midi), t);
    f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(bus);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(delay); }
    o.start(t); o.stop(t + dur + 0.05);
  }
  function brass(bus, midi, t, dur, vol = 0.12) {
    [-8, 0, 8].forEach((dt) => voice(bus, { type: 'sawtooth', midi, t, dur, vol: vol / 2, cutoff: 1800, attack: 0.03, release: 0.15, detune: dt, send: 0.5 }));
    voice(bus, { type: 'square', midi: midi + 12, t, dur, vol: vol / 4, cutoff: 2600, attack: 0.03, send: 0.4 });
  }
  function kick(t, vol = 0.9) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(g).connect(musicBus); o.start(t); o.stop(t + 0.35);
  }
  function noise(bus, t, dur, vol, freq, type = 'highpass') {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  const hat = (t, v = 0.12) => noise(musicBus, t, 0.05, v, 8000);
  const snare = (t, v = 0.35) => { noise(musicBus, t, 0.18, v, 1500, 'bandpass'); voice(musicBus, { type: 'triangle', midi: 50, t, dur: 0.1, vol: v / 2, cutoff: 4000 }); };
  const clap = (t, v = 0.3) => { [0, 0.012, 0.024].forEach((d) => noise(musicBus, t + d, 0.12, v, 1200, 'bandpass')); };
  const tickTock = (t, hi) => voice(musicBus, { type: 'square', midi: hi ? 96 : 89, t, dur: 0.03, vol: 0.06, cutoff: 6000, attack: 0.002, release: 0.02 });

  // ---------- Pistas ----------
  // Cada pista: bpm y una función que programa un paso de semicorchea.
  const TRACKS = {
    // Sala de espera: groove luminoso, tono de programa de tarde.
    lobby: {
      bpm: 118,
      bars: [[48, 52, 55, 59], [45, 48, 52, 55], [41, 45, 48, 52], [43, 47, 50, 53]], // Cmaj7 Am7 Fmaj7 G7
      lead: [72, null, 76, 79, null, 76, 74, null, 72, null, 69, 72, null, null, 74, null],
      play(s, t, d) {
        const bar = Math.floor(s / 16) % 4, i = s % 16, ch = this.bars[bar];
        if (i % 4 === 0) kick(t, 0.75);
        if (i === 4 || i === 12) clap(t, 0.22);
        if (i % 2 === 1) hat(t, 0.07); else hat(t, 0.035);
        const bassPat = [0, null, 0, 12, null, 0, 7, null, 0, null, 0, 12, null, 7, 10, null];
        if (bassPat[i] != null) voice(musicBus, { type: 'sawtooth', midi: ch[0] - 12 + bassPat[i], t, dur: d * 1.6, vol: 0.16, cutoff: 700, q: 6 });
        if (i === 0 || i === 6 || i === 10) ch.forEach((n) => voice(musicBus, { type: 'square', midi: n + 12, t, dur: d * 1.5, vol: 0.025, cutoff: 2200, send: 0.3 }));
        if (Math.floor(s / 64) % 2 === 1 && this.lead[i] != null) {
          const off = [0, -3, -7, -5][bar];
          voice(musicBus, { type: 'triangle', midi: this.lead[i] + off, t, dur: d * 1.8, vol: 0.09, cutoff: 5000, send: 0.45 });
        }
      }
    },
    // Pensando: tensión con pulso de bajo y reloj.
    think: {
      bpm: 112,
      bars: [45, 41, 38, 40], // A F D E
      play(s, t, d) {
        const bar = Math.floor(s / 16) % 4, i = s % 16, root = this.bars[bar];
        tickTock(t, i % 4 === 0);
        if (i % 8 === 0) kick(t, 0.5);
        if (i % 2 === 0) voice(musicBus, { type: 'sawtooth', midi: root - 12 + (i % 4 === 2 ? 12 : 0), t, dur: d * 0.9, vol: 0.13, cutoff: 500 + (s % 64) * 20, q: 8 });
        if (i === 0) [0, 3, 7].map((x) => root + 12 + x + (bar === 3 ? (x === 3 ? 1 : 0) : 0)).forEach((n) =>
          voice(musicBus, { type: 'sawtooth', midi: n, t, dur: d * 15, vol: 0.022, cutoff: 1400, attack: 0.4, release: 0.6, detune: 6, send: 0.5 }));
        if (i === 8 && bar % 2 === 1) voice(musicBus, { type: 'triangle', midi: root + 24 + 7, t, dur: d * 4, vol: 0.05, cutoff: 4000, send: 0.6 });
      }
    },
    // Votación: más intriga, misterio en pizzicato.
    vote: {
      bpm: 100,
      seq: [57, 60, 64, 60, 56, 59, 64, 59, 53, 57, 60, 57, 52, 56, 59, 62],
      play(s, t, d) {
        const i = s % 16;
        if (i % 2 === 0) voice(musicBus, { type: 'triangle', midi: this.seq[(s / 2) % 16], t, dur: d * 1.2, vol: 0.1, cutoff: 2500, send: 0.55 });
        if (i % 4 === 0) voice(musicBus, { type: 'sine', midi: this.seq[(Math.floor(s / 8) * 4) % 16] - 24, t, dur: d * 3.5, vol: 0.2 });
        if (i === 12) hat(t, 0.06);
        tickTock(t, i === 0);
      }
    },
    // Marcador y final: celebración.
    party: {
      bpm: 126,
      bars: [[48, 52, 55], [53, 57, 60], [55, 59, 62], [53, 57, 60]], // C F G F
      play(s, t, d) {
        const bar = Math.floor(s / 16) % 4, i = s % 16, ch = this.bars[bar];
        if (i % 4 === 0) kick(t, 0.8);
        if (i === 4 || i === 12) snare(t, 0.25);
        hat(t, i % 2 ? 0.08 : 0.04);
        if (i % 2 === 0) voice(musicBus, { type: 'sawtooth', midi: ch[0] - 12 + (i % 4 ? 12 : 0), t, dur: d * 0.9, vol: 0.14, cutoff: 900, q: 5 });
        if (i === 0 || i === 3 || i === 6 || i === 10 || i === 12) ch.forEach((n) => voice(musicBus, { type: 'sawtooth', midi: n + 12, t, dur: d * 1.2, vol: 0.03, cutoff: 2600, detune: 7, send: 0.35 }));
      }
    }
  };

  function scheduler() {
    if (!track) return;
    const d = 60 / track.bpm / 4;
    while (nextTime < ctx.currentTime + 0.12) {
      try { track.play(step, nextTime, d); } catch (e) {}
      step++; nextTime += d;
    }
  }

  function music(name) {
    if (!init()) return;
    const t = TRACKS[name] || null;
    if (t === track) return;
    track = t; step = 0; nextTime = ctx.currentTime + 0.08;
    clearInterval(timer);
    if (track) timer = setInterval(scheduler, 25);
  }

  // ---------- Efectos ----------
  function sfx(name) {
    if (!init()) return;
    const t = ctx.currentTime + 0.02, b = sfxBus;
    switch (name) {
      case 'join': // alguien entra
        [76, 83].forEach((m, k) => voice(b, { type: 'square', midi: m, t: t + k * 0.08, dur: 0.12, vol: 0.08, cutoff: 5000, send: 0.4 }));
        break;
      case 'select':
        voice(b, { type: 'triangle', midi: 88, t, dur: 0.06, vol: 0.08, cutoff: 6000 });
        break;
      case 'answer': // un concursante pulsa
        voice(b, { type: 'sine', midi: 84, t, dur: 0.09, vol: 0.12, glideFrom: 72 });
        break;
      case 'tick':
        voice(b, { type: 'square', midi: 93, t, dur: 0.05, vol: 0.07, cutoff: 5000 });
        break;
      case 'intro': { // sintonía de ronda: fanfarria
        noise(b, t, 1.0, 0.0001, 3000);
        for (let k = 0; k < 14; k++) snare(t + k * 0.045, 0.06 + k * 0.012);
        const hit = t + 0.66;
        kick(hit, 1); noise(b, hit, 1.4, 0.25, 6000);
        [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79]].forEach((ch, k) =>
          ch.forEach((m) => brass(b, m, hit + k * 0.22, k === 3 ? 1.3 : 0.2, 0.11)));
        break;
      }
      case 'reveal': { // redoble y golpe
        for (let k = 0; k < 10; k++) noise(b, t + k * 0.04, 0.05, 0.05 + k * 0.015, 1800, 'bandpass');
        noise(b, t + 0.42, 0.6, 0.3, 5000);
        break;
      }
      case 'right': // acierto
        [72, 76, 79, 84].forEach((m, k) => voice(b, { type: 'square', midi: m, t: t + 0.42 + k * 0.07, dur: 0.3, vol: 0.07, cutoff: 4500, send: 0.5 }));
        [84, 88, 91].forEach((m) => voice(b, { type: 'triangle', midi: m, t: t + 0.72, dur: 0.7, vol: 0.06, cutoff: 7000, send: 0.6 }));
        break;
      case 'wrong': // nadie acierta
        voice(b, { type: 'sawtooth', midi: 46, t: t + 0.42, dur: 0.35, vol: 0.14, cutoff: 900 });
        voice(b, { type: 'sawtooth', midi: 43, t: t + 0.8, dur: 0.6, vol: 0.14, cutoff: 700 });
        break;
      case 'buzzer': // pulsador de concurso
        voice(b, { type: 'sawtooth', midi: 40, t, dur: 0.45, vol: 0.2, cutoff: 1400, q: 3 });
        voice(b, { type: 'square', midi: 47, t, dur: 0.45, vol: 0.08, cutoff: 1800 });
        break;
      case 'open': // se abre el pulsador
        voice(b, { type: 'triangle', midi: 84, t, dur: 0.12, vol: 0.12, cutoff: 7000 });
        voice(b, { type: 'triangle', midi: 91, t: t + 0.09, dur: 0.2, vol: 0.12, cutoff: 7000, send: 0.4 });
        break;
      case 'timeup':
        [0, 0.15].forEach((d) => voice(b, { type: 'square', midi: 69, t: t + d, dur: 0.12, vol: 0.1, cutoff: 3000 }));
        break;
      case 'win': { // fanfarria final
        const seq = [[67, 0, 0.18], [67, 0.2, 0.18], [67, 0.4, 0.18], [72, 0.6, 0.9], [71, 1.55, 0.18], [72, 1.75, 1.5]];
        seq.forEach(([m, d, l]) => { brass(b, m, t + d, l, 0.12); brass(b, m - 12, t + d, l, 0.08); });
        kick(t + 0.6); kick(t + 1.75); noise(b, t + 1.75, 2, 0.25, 6000);
        break;
      }
    }
  }


  // ---------- Karaoke: acompañamiento sin la melodía ----------
  // Programa toda la canción de golpe en un bus propio; parar = desconectar ese bus.
  let karaBus = null;
  function karaokeStop() { if (karaBus) { try { karaBus.disconnect(); } catch (e) {} karaBus = null; } }
  function karaoke(song, startPerf, opts) {
    if (!init()) return;
    karaokeStop();
    opts = opts || {};
    karaBus = ctx.createGain(); karaBus.gain.value = 0.9; karaBus.connect(master);
    const b = karaBus, spb = song.spb;
    const t0 = ctx.currentTime + Math.max(0, (startPerf - performance.now()) / 1000); // inicio de la cuenta
    const ci = song.countIn, ts = t0 + ci * spb;                                      // inicio de la canción
    const click = (t, hi) => voice(b, { type: 'square', midi: hi ? 96 : 84, t, dur: 0.05, vol: 0.09, cutoff: 6000, attack: 0.002, release: 0.03 });
    const first = song.notes[0];
    for (let k = 0; k < ci; k++) click(t0 + k * spb, k % song.bar === 0);
    // Nota de entrada: suena la primera nota para que el cantante sepa dónde empezar.
    if (first) voice(b, { type: 'triangle', midi: first.m, t: t0 + (ci - 2) * spb, dur: spb * 1.6, vol: 0.12, cutoff: 5000, send: 0.4 });
    const kickB = (t, v) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(b); o.start(t); o.stop(t + 0.32);
    };
    const hatB = (t, v) => noise(b, t, 0.04, v, 8000);
    song.chords.forEach((ch, bar) => {
      const tb = ts + bar * song.bar * spb, root = 36 + ch.root, tones = ch.iv.map((x) => 52 + ((ch.root + x - 4 + 12) % 12)); // entre Mi3 y Re#4
      // Colchón suave de todo el compás.
      tones.slice(0, 3).forEach((m) => voice(b, { type: 'sawtooth', midi: m + 12, t: tb, dur: song.bar * spb, vol: 0.018, cutoff: 1300, attack: 0.15, release: 0.3, detune: 6 }));
      for (let k = 0; k < song.bar; k++) {
        const t = tb + k * spb;
        if (k === 0) { kickB(t, 0.55); voice(b, { type: 'sawtooth', midi: root, t, dur: spb * 0.9, vol: 0.16, cutoff: 600, q: 5 }); }
        else if (song.bar === 4 && k === 2) { kickB(t, 0.35); voice(b, { type: 'sawtooth', midi: root + 7, t, dur: spb * 0.9, vol: 0.13, cutoff: 600, q: 5 }); }
        else tones.forEach((m) => voice(b, { type: 'square', midi: m, t, dur: spb * 0.45, vol: 0.022, cutoff: 2200, send: 0.25 }));
        hatB(t + spb / 2, 0.05); hatB(t, 0.03);
        if (song.bar === 2) tones.forEach((m) => voice(b, { type: 'square', midi: m, t: t + spb / 2, dur: spb * 0.35, vol: 0.018, cutoff: 2200 }));
      }
    });
    // Final: acorde de tónica.
    const tEnd = ts + song.beats * spb, last = song.chords[0];
    voice(b, { type: 'sawtooth', midi: 36 + last.root, t: tEnd, dur: 1.6, vol: 0.14, cutoff: 600 });
    last.iv.slice(0, 3).forEach((x) => voice(b, { type: 'sawtooth', midi: 60 + ((last.root + x) % 12), t: tEnd, dur: 1.6, vol: 0.03, cutoff: 1800, send: 0.4 }));
    // Melodía guía (solo en el modo ensayo).
    if (opts.guide) song.notes.forEach((n) => {
      voice(b, { type: 'triangle', midi: n.m + 12, t: ts + n.t, dur: Math.max(0.08, n.d * 0.92), vol: 0.13, cutoff: 6000, send: 0.3 });
      voice(b, { type: 'square', midi: n.m, t: ts + n.t, dur: Math.max(0.08, n.d * 0.92), vol: 0.03, cutoff: 2500 });
    });
  }

  function setMusicOn(v) {
    musicOn = v;
    try { localStorage.setItem('qls-music', v ? 'on' : 'off'); } catch (e) {}
    if (musicBus) musicBus.gain.setTargetAtTime(v ? 0.55 : 0, ctx.currentTime, 0.1);
  }

  window.QLSAudio = {
    init, music, sfx, setMusicOn, karaoke, karaokeStop,
    get musicOn() { return musicOn; },
    get unlocked() { return !!ctx && ctx.state === 'running'; }
  };
})();
