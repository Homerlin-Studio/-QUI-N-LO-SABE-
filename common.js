// Datos y utilidades compartidas por la tele y el móvil.
window.QLS = {
  LEVELS: {
    i: { name: 'Infantil', time: 25, color: '#2ad1bf' },
    m: { name: 'Medio', time: 20, color: '#ff9a3c' },
    e: { name: 'Experto', time: 15, color: '#f0568f' }
  },
  LEVEL_ORDER: ['i', 'm', 'e'],
  COLORS: ['#ff5a3c', '#ffd23f', '#2ad1bf', '#5b8cff', '#b46cff', '#ff7ab6', '#9be15d', '#f2f2f2'],
  LETTERS: ['A', 'B', 'C', 'D'],
  ROUNDS: {
    1: { name: 'Todos a una', questions: 8, rule: 'Responde rápido: acertar vale 100 puntos y la velocidad suma hasta 50 más.' },
    2: { name: '¿Quién lo sabe?', questions: 6, rule: 'Antes de cada pregunta, vota qué rival acertará. Tu pronóstico vale 75 puntos.' }
  },
  esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },
  beep(kind) {
    try {
      const ctx = QLS._ctx || (QLS._ctx = new (window.AudioContext || window.webkitAudioContext)());
      if (ctx.state === 'suspended') ctx.resume();
      const notes = { join: [660, 880], ok: [523, 659, 784], tick: [440], start: [392, 523, 659, 784], bad: [220] }[kind] || [440];
      notes.forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = kind === 'bad' ? 'sawtooth' : 'triangle';
        o.frequency.value = f;
        const t = ctx.currentTime + i * 0.11;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g).connect(ctx.destination);
        o.start(t); o.stop(t + 0.2);
      });
    } catch (e) {}
  },
  wakeLock() {
    const req = () => { try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {} };
    req();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') req(); });
  }
};
