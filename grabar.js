// Herramienta para transcribir estribillos cantando: ?grabar=1 en el móvil.
// Cantas (o tarareas) el estribillo con el metrónomo; el detector de tono lo convierte
// en notas con el formato de songs.js. No se guarda ni se envía audio: solo las notas.
(function () {
  const P = window.QLSPitch, A = window.QLSAudio, esc = QLS.esc;
  const app = document.getElementById('app');
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const nm = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  let st = { song: QLS_SONGS.list[0].id, bpm: 100, bar: 4, rec: null, notes: null, text: '' };
  let mic = null;

  function micOn() {
    if (mic) return Promise.resolve(true);
    const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC();
    try { ctx.resume(); } catch (e) {}
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((stream) => {
      const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), mute = ctx.createGain();
      an.fftSize = 2048; mute.gain.value = 0; src.connect(an); an.connect(mute).connect(ctx.destination);
      mic = { ctx, an, buf: new Float32Array(2048) }; return true;
    }).catch(() => false);
  }

  function render() {
    const s = QLS_SONGS.list.find((x) => x.id === st.song);
    app.innerHTML = '<main class="ph-wrap"><h1 class="logo small">Grabar estribillo</h1><section class="block">' +
      '<label>Canción</label><select id="song" class="sel">' + QLS_SONGS.list.map((x) => '<option value="' + x.id + '"' + (x.id === st.song ? ' selected' : '') + '>' + esc(x.t) + '</option>').join('') + '</select>' +
      '<label>Tempo (pulsos por minuto)</label><input id="bpm" type="number" min="50" max="200" value="' + st.bpm + '">' +
      '<label>Pulsos por compás</label><div class="amounts">' + [2, 3, 4].map((b) => '<button class="amt' + (st.bar === b ? ' on' : '') + '" data-bar="' + b + '">' + b + '</button>').join('') + '</div>' +
      '<p class="muted">Pulsa Grabar, espera la cuenta de un compás y canta el estribillo siguiendo el clic. Mejor con auriculares y en un sitio sin ruido. Pulsa Parar al terminar.</p>' +
      (st.rec ? '<div class="cd" id="cd">…</div><div class="meter"><i id="lvl"></i></div><button class="big" data-stop="1">Parar</button>'
        : '<button class="big go" data-rec="1">Grabar</button>') +
      (st.notes ? '<label>Resultado (' + st.notes.length + ' notas)</label><textarea id="out" rows="6" class="out">' + esc(st.text) + '</textarea>' +
        '<div class="amounts"><button class="amt" data-play="1">Escuchar</button><button class="amt" data-copy="1">Copiar</button></div>' +
        '<p class="muted">Escúchalo. Si suena bien, copia el texto y pégalo en el chat junto con el nombre de la canción (' + esc(s.t) + ').</p>' : '') +
      '</section></main>';
  }

  // Une los fotogramas de tono en notas y las ajusta a la rejilla de medio pulso.
  function transcribe(frames, spb) {
    const seg = [];
    let cur = null;
    frames.forEach((f) => {
      if (f.m == null) { if (cur) { seg.push(cur); cur = null; } return; }
      if (cur && Math.abs(f.m - cur.med) < 0.8) { cur.ms.push(f.m); cur.t1 = f.t; cur.med = median(cur.ms); }
      else { if (cur) seg.push(cur); cur = { t0: f.t, t1: f.t, ms: [f.m], med: f.m }; }
    });
    if (cur) seg.push(cur);
    const notes = seg.filter((x) => x.t1 - x.t0 >= 0.1).map((x) => ({ m: Math.round(median(x.ms)), t0: x.t0, t1: x.t1 + 0.05 }));
    // Rejilla: la nota empieza en el medio pulso más cercano y dura hasta la siguiente.
    const q = (t) => Math.max(0, Math.round(t / spb * 2) / 2);
    const out = [];
    let pos = 0;
    notes.forEach((n, i) => {
      const b0 = q(n.t0), b1 = i + 1 < notes.length ? q(notes[i + 1].t0) : Math.max(b0 + 0.5, q(n.t1));
      if (b1 <= b0) return;
      if (b0 > pos) out.push('R:' + fmt(b0 - pos));
      out.push(nm(n.m) + ':' + fmt(Math.max(0.5, Math.min(b1 - b0, q(n.t1) - b0 + 0.5))));
      pos = b0 + Math.max(0.5, Math.min(b1 - b0, q(n.t1) - b0 + 0.5));
      if (b1 > pos && i + 1 < notes.length) { out.push('R:' + fmt(b1 - pos)); pos = b1; }
    });
    return { notes, text: out.join(' ') };
  }
  const fmt = (x) => String(Math.round(x * 2) / 2).replace(/^0\./, '.');
  function median(a) { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }

  function record() {
    micOn().then((ok) => {
      if (!ok) { alert('No he podido usar el micrófono.'); return; }
      A.init();
      const spb = 60 / st.bpm, start = performance.now() + st.bar * spb * 1000 + 300;
      st.rec = { start, frames: [], timer: null, clicks: 0 };
      render();
      // Metrónomo: suena en el altavoz (mejor con auriculares para que no lo oiga el micrófono).
      const tick = () => {
        if (!st.rec) return;
        const k = st.rec.clicks++;
        A.sfx(k % st.bar === 0 ? 'open' : 'select');
        st.rec.timer = setTimeout(tick, spb * 1000);
      };
      setTimeout(tick, 300);
      st.rec.loop = setInterval(() => {
        mic.an.getFloatTimeDomainData(mic.buf);
        const lv = P.rms(mic.buf), t = (performance.now() - start) / 1000;
        const el = document.getElementById('lvl'); if (el) el.style.width = Math.min(100, lv * 900) + '%';
        const cd = document.getElementById('cd'); if (cd) cd.textContent = t < 0 ? Math.ceil(-t / spb) : '¡Canta!';
        if (t < 0) return;
        const f = lv > 0.015 ? P.yin(mic.buf, mic.ctx.sampleRate) : null;
        st.rec.frames.push({ t, m: f ? P.toMidi(f) : null });
      }, 20);
    });
  }
  function stop() {
    const r = st.rec; if (!r) return;
    clearTimeout(r.timer); clearInterval(r.loop); st.rec = null;
    const res = transcribe(r.frames, 60 / st.bpm);
    st.notes = res.notes; st.text = res.text; render();
  }
  function play() {
    A.init(); A.preload().then(() => {
      const spb = 60 / st.bpm;
      const song = { id: 'prueba', bpm: st.bpm, bar: st.bar, k: 'C', lines: [['prueba', st.text]] };
      const s = window.QLS_SONGS.compileRaw ? window.QLS_SONGS.compileRaw(song) : null;
      if (s) A.karaoke(s, performance.now() + 300, { guide: true });
    });
  }

  app.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.bar) { st.bar = Number(d.bar); render(); }
    else if (d.rec) { st.bpm = Math.max(50, Math.min(200, Number(document.getElementById('bpm').value) || 100)); record(); }
    else if (d.stop) stop();
    else if (d.play) { st.text = document.getElementById('out').value; play(); }
    else if (d.copy) { const o = document.getElementById('out'); o.select(); try { navigator.clipboard.writeText(o.value); } catch (er) { document.execCommand('copy'); } b.textContent = '¡Copiado!'; }
  });
  app.addEventListener('change', (e) => { if (e.target.id === 'song') { st.song = e.target.value; const s = QLS_SONGS.list.find((x) => x.id === st.song); st.bpm = s.bpm; st.bar = s.bar; render(); } });
  window.__grabar = { transcribe }; // para pruebas
  render();
})();
