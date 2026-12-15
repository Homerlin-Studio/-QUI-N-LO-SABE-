// Móvil del concursante: pulsador A/B/C/D, votos, apuestas y elecciones.
// Para el anfitrión, además, los controles de la partida.
(function () {
  const { LEVELS, LEVEL_ORDER, LETTERS, COLORS, OPT_COLORS, esc } = QLS;
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  let code = (params.get('s') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

  let profile = {};
  const store = QLSNet.LOCAL ? sessionStorage : localStorage; // en pruebas locales cada pestaña es un móvil
  try { profile = JSON.parse(store.getItem('qls-profile') || '{}'); } catch (e) {}
  if (!profile.id) profile.id = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  if (!profile.color) profile.color = COLORS[Math.floor(Math.random() * COLORS.length)];
  if (!profile.level) profile.level = 'm';
  const save = () => { try { store.setItem('qls-profile', JSON.stringify(profile)); } catch (e) {} };

  let lastHtml = '', net = null, S = null, status = 'idle', joined = false, deadline = 0, total = 1;
  let pickRival = null, betOn = null, betAmt = 50; // elecciones locales antes de enviar

  function send(m) { net && net.send(m); }

  // ---------- Micrófono del karaoke ----------
  // El tono se calcula aquí mismo; a la tele solo viajan la nota detectada y la puntuación.
  const P = window.QLSPitch;
  let mic = null, micErr = false, sing = null, readySent = null;
  function micOn() {
    if (mic) return Promise.resolve(true);
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micErr = true; return Promise.resolve(false); }
    const ctx = new AC(); // se crea dentro del toque para que iOS lo permita
    try { ctx.resume(); } catch (e) {}
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then((stream) => {
      const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(), mute = ctx.createGain();
      an.fftSize = 2048; mute.gain.value = 0;
      src.connect(an); an.connect(mute).connect(ctx.destination);
      mic = { stream, ctx, an, buf: new Float32Array(2048) };
      micErr = false;
      return true;
    }).catch(() => { micErr = true; try { ctx.close(); } catch (e) {} return false; });
  }
  function micOff() {
    if (!mic) return;
    try { mic.stream.getTracks().forEach((t) => t.stop()); mic.ctx.close(); } catch (e) {}
    mic = null; sing = null;
  }
  function micTick() {
    if (!mic) return;
    mic.an.getFloatTimeDomainData(mic.buf);
    const lv = P.rms(mic.buf);
    const meter = document.getElementById('lvl');
    if (meter) meter.style.width = Math.min(100, Math.round(lv * 900)) + '%';
    if (!sing) return;
    const song = sing.song, s = (Date.now() - sing.t0) / 1000 - song.countIn * song.spb;
    const f = s >= -0.3 && lv > 0.006 ? P.yin(mic.buf, mic.ctx.sampleRate) : null;
    const m = sing.scorer.push(s, f, lv);
    if (s >= 0 && s <= song.dur + 0.3 && ++sing.n % 2 === 0) send({ t: 'pitch', take: sing.take, s: Math.round(s * 100) / 100, m: m != null ? Math.round(m * 100) / 100 : -1 });
    const live = document.getElementById('live');
    if (live && sing.scorer.live.length) live.textContent = Math.round(100 * sing.scorer.live.reduce((a, b) => a + b, 0) / sing.scorer.live.length) + ' %';
    const cd = document.getElementById('cd');
    if (cd) cd.textContent = s < 0 ? Math.ceil(-s / song.spb) : s > song.dur ? '¡Hecho!' : '¡Canta!';
    if (s > song.dur + 0.4 && !sing.sent) {
      sing.sent = true;
      send({ t: 'karaScore', take: sing.take, score: sing.scorer.score(), pct: Math.round(sing.scorer.pct() * 1000) / 1000 });
    }
  }
  setInterval(micTick, 50);
  function karaState(prev) {
    const K = S.kara;
    if (S.round !== 6 || !K) { micOff(); readySent = null; return; }
    if (S.phase === 'karaPrep') deadlineFor(K.remain, 25000);
    if (!K.isSinger) { if (sing) sing = null; return; }
    if (S.phase === 'karaPrep' && mic && readySent !== K.singer.id + K.song) { readySent = K.singer.id + K.song; send({ t: 'karaReady', ok: true }); }
    if (S.phase === 'karaSing' && K.startIn != null && (!sing || sing.take !== K.take)) {
      const song = QLS_SONGS.get(K.song);
      sing = { take: K.take, t0: Date.now() + K.startIn, song, scorer: new P.Scorer(song), sent: false, n: 0 };
    }
    if (S.phase !== 'karaSing' && sing && sing.sent) sing = null;
  }
  // ---------- Sensores de movimiento (estatuas y pulso de cirujano) ----------
  let sensOn = false, motMax = 0, lastAcc = null, ori = { b: 0, g: 0 }, gotEvent = false;
  function onMotion(e) {
    gotEvent = true;
    let v = 0;
    const a = e.acceleration;
    if (a && a.x != null) v = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
    else if (e.accelerationIncludingGravity) {
      // Sin aceleración «limpia»: se quita la gravedad con un filtro paso alto.
      const g = e.accelerationIncludingGravity;
      if (lastAcc) { lastAcc.x = 0.9 * lastAcc.x + 0.1 * g.x; lastAcc.y = 0.9 * lastAcc.y + 0.1 * g.y; lastAcc.z = 0.9 * lastAcc.z + 0.1 * g.z; }
      else lastAcc = { x: g.x, y: g.y, z: g.z };
      v = Math.hypot(g.x - lastAcc.x, g.y - lastAcc.y, g.z - lastAcc.z);
    }
    if (v > motMax) motMax = v;
  }
  function onOrient(e) { gotEvent = true; if (e.beta != null) ori = { b: e.beta, g: e.gamma || 0 }; }
  function sensorsOn() {
    const asks = [];
    try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) asks.push(DeviceMotionEvent.requestPermission()); } catch (e) {}
    try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) asks.push(DeviceOrientationEvent.requestPermission()); } catch (e) {}
    return Promise.all(asks).then((r) => {
      if (r.some((x) => x !== 'granted')) return false;
      if (!sensOn) { addEventListener('devicemotion', onMotion); addEventListener('deviceorientation', onOrient); sensOn = true; }
      return true;
    }).catch(() => false);
  }
  // Movimiento: cada 0,1 s se manda a la tele el pico de aceleración.
  setInterval(() => {
    if (!S || !sensOn || !S.stat || !S.stat.alive || (S.phase !== 'statDance' && S.phase !== 'statFreeze')) { motMax = 0; return; }
    send({ t: 'mot', v: Math.round(motMax * 100) / 100 }); motMax = 0;
  }, 100);

  // Pulso: la bola rueda según la inclinación del móvil.
  let pul = null;
  function pulsoLoop() {
    requestAnimationFrame(pulsoLoop);
    if (!pul) return;
    const now = performance.now(), dt = Math.min(0.05, (now - pul.last) / 1000); pul.last = now;
    if (!S || S.phase !== 'pulsoPlay' || S.paused) return;
    const tx = Math.max(-1, Math.min(1, (ori.g - pul.g0) / 25)), ty = Math.max(-1, Math.min(1, (ori.b - pul.b0) / 25));
    pul.vx += tx * 3 * dt; pul.vy += ty * 3 * dt;
    const fr = Math.pow(0.2, dt); pul.vx *= fr; pul.vy *= fr; // rozamiento: pierde el 80 % de la velocidad por segundo
    pul.x += pul.vx * dt; pul.y += pul.vy * dt;
    const r = Math.hypot(pul.x, pul.y);
    if (r > 1) { pul.x /= r; pul.y /= r; const d = pul.vx * pul.x + pul.vy * pul.y; pul.vx -= 1.6 * d * pul.x; pul.vy -= 1.6 * d * pul.y; }
    const rr = Math.hypot(pul.x, pul.y), inside = rr <= 0.3;
    pul.total += dt; pul.good += inside ? dt : rr <= 0.5 ? dt * 0.4 : 0;
    pul.inside = inside;
    if (now - pul.sent > 150) { pul.sent = now; send({ t: 'ball', x: Math.round(pul.x * 100) / 100, y: Math.round(pul.y * 100) / 100, in: inside }); }
    const cv = document.getElementById('pcv');
    if (cv) {
      const x = cv.getContext('2d'), W = cv.width, c = W / 2;
      x.clearRect(0, 0, W, W);
      x.fillStyle = '#0a1034'; x.beginPath(); x.arc(c, c, c - 4, 0, 7); x.fill();
      x.beginPath(); x.arc(c, c, (c - 4) * 0.3, 0, 7); x.fillStyle = inside ? 'rgba(125,255,154,.3)' : 'rgba(255,210,63,.12)'; x.fill();
      x.lineWidth = 5; x.strokeStyle = inside ? '#7dff9a' : '#ffd23f'; x.stroke();
      x.beginPath(); x.arc(c + pul.x * (c - 30), c + pul.y * (c - 30), 26, 0, 7); x.fillStyle = S.me.color; x.shadowColor = S.me.color; x.shadowBlur = 24; x.fill(); x.shadowBlur = 0;
      const pc = document.getElementById('ppct'); if (pc) pc.textContent = Math.round(100 * pul.good / Math.max(0.1, pul.total)) + ' %';
    }
  }
  requestAnimationFrame(pulsoLoop);
  function pulsoState() {
    const P = S.pulso;
    if (S.phase === 'pulsoPlay' && P && P.playing && !pul) {
      pul = { x: 0, y: 0, vx: 0, vy: 0, b0: ori.b, g0: ori.g, last: performance.now(), sent: 0, total: 0, good: 0, inside: true, end: Date.now() + P.remain, done: false };
    }
    if (pul && !pul.done && (S.phase !== 'pulsoPlay' || Date.now() >= pul.end - 100)) pulsoFinish();
    if (S.phase === 'pulsoResult' || S.round !== 9) pul = S.phase === 'pulsoEnd' ? pul : null;
  }
  function pulsoFinish() {
    if (!pul || pul.done) return;
    pul.done = true;
    const pct = pul.total ? pul.good / pul.total : 0;
    send({ t: 'pulsoScore', score: Math.round(300 * pct), pct: Math.round(pct * 1000) / 1000 });
  }
  setInterval(() => { if (pul && !pul.done && Date.now() >= pul.end) pulsoFinish(); }, 200);

  let openAt = 0, openTimer = null;
  function buzzState() {
    const Z = S.bz;
    if (!Z) return;
    if (S.phase === 'buzz' && Z.openIn != null) {
      openAt = Date.now() + Z.openIn;
      clearTimeout(openTimer);
      if (Z.openIn > 0) openTimer = setTimeout(() => { buzz(80); render(); }, Z.openIn + 20);
    }
    if (S.phase === 'buzz' || S.phase === 'buzzAnswer') deadlineFor(Z.remain, S.phase === 'buzzAnswer' ? 8000 : Math.max(Z.remain, 12000));
  }
  function deadlineFor(remain, tot) { deadline = Date.now() + remain; total = tot; }
  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

  // ---------- Entrada ----------
  function screenCode() {
    app.innerHTML = '<main class="ph-wrap center"><h1 class="logo small">¿Quién lo sabe?</h1>' +
      '<form id="f" class="card"><label for="c">Código de la sala</label>' +
      '<input id="c" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="ABCD" value="' + esc(code) + '">' +
      '<button class="big">Entrar</button></form>' +
      '<p class="muted">El código aparece en la tele, debajo del QR.</p>' +
      '<p class="muted"><a href="?tv=1">Usar este dispositivo como pantalla del concurso</a></p></main>';
    app.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const v = app.querySelector('#c').value.toUpperCase().replace(/[^A-Z]/g, '');
      if (v.length !== 4) return;
      code = v; history.replaceState(null, '', '?s=' + code + (QLSNet.LOCAL ? '&local=1' : '')); screenJoin();
    };
  }

  function screenJoin() {
    app.innerHTML = '<main class="ph-wrap"><h1 class="logo small">¿Quién lo sabe?</h1>' +
      '<form id="f" class="card"><label for="n">Tu nombre</label>' +
      '<input id="n" maxlength="14" autocomplete="nickname" placeholder="Cómo te llamas" value="' + esc(profile.name || '') + '">' +
      '<label>Tu color</label><div class="swatches">' + COLORS.map((c) =>
        '<button type="button" class="sw' + (c === profile.color ? ' on' : '') + '" data-c="' + c + '" style="--pc:' + c + '" aria-label="Color"></button>').join('') + '</div>' +
      '<label>Tu nivel</label><div class="levels">' + LEVEL_ORDER.map((l) =>
        '<button type="button" class="lv' + (l === profile.level ? ' on' : '') + '" data-l="' + l + '" style="--lc:' + LEVELS[l].color + '"><b>' + LEVELS[l].name + '</b><small>' +
        { i: 'De 7 a 11 años · 25 s', m: 'Desde 12 años · 20 s', e: 'Un reto · 15 s' }[l] + '</small></button>').join('') + '</div>' +
      '<button class="big">Entrar al plató</button></form></main>';
    app.querySelectorAll('.sw').forEach((b) => b.onclick = () => { profile.color = b.dataset.c; app.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === b)); });
    app.querySelectorAll('.lv').forEach((b) => b.onclick = () => { profile.level = b.dataset.l; app.querySelectorAll('.lv').forEach((x) => x.classList.toggle('on', x === b)); });
    app.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const n = app.querySelector('#n').value.trim();
      if (!n) { app.querySelector('#n').focus(); return; }
      profile.name = n; profile.code = code; save();
      QLS.wakeLock();
      connect();
    };
  }

  function connect() {
    joined = true;
    if (net) net.close();
    net = QLSNet.joinRoom(code, {
      onStatus(s) { status = s; render(); },
      onOpen() { send({ t: 'join', id: profile.id, name: profile.name, color: profile.color, level: profile.level }); },
      onMessage(m) {
        if (m.t === 'full') { status = 'full'; render(); return; }
        if (m.t === 'warn') { buzz([300, 100, 300]); const w = document.getElementById('warnbox'); if (w) w.classList.add('on'); return; }
        if (m.t === 'quake') { if (pul && !pul.done) { pul.vx += m.x; pul.vy += m.y; buzz(250); } return; }
        if (m.t !== 'state') return;
        const prev = S; S = m;
        if (!prev || prev.phase !== S.phase) { pickRival = null; betOn = null; }
        if (S.q && S.phase === 'question') { deadline = Date.now() + S.q.remain; total = S.q.total; }
        else if (S.vote) { deadline = Date.now() + S.vote.remain; total = 15000; }
        else if (S.duel && (S.phase === 'duelPick' || S.phase === 'duelBet')) { deadline = Date.now() + S.duel.remain; total = S.phase === 'duelPick' ? 25000 : 15000; }
        else if (S.board && (S.phase === 'boardPick' || S.phase === 'swapPick')) { deadline = Date.now() + S.board.remain; total = S.phase === 'boardPick' ? 20000 : 15000; }
        if (S.phase === 'reveal' && (!prev || prev.phase !== 'reveal') && S.result && S.result.part) buzz(S.result.correct ? [60, 40, 60] : 250);
        if (S.phase === 'question' && (!prev || prev.phase !== 'question') && S.q) buzz(40);
        if (S.me) profile.level = S.me.level;
        karaState(prev);
        buzzState();
        if (S.sense) { if (S.phase === 'sensePrep') deadlineFor(S.sense.remain, 20000); pulsoState(); if (S.phase === 'pulsoPlay' && S.pulso) deadlineFor(S.pulso.remain, 30000); }
        if (S.phase === 'statFreeze' && (!prev || prev.phase !== 'statFreeze') && S.stat && S.stat.alive) buzz([200, 80, 200]);
        render();
      }
    });
    render();
  }

  // ---------- Piezas ----------
  function hostBar() {
    if (!S || !S.isHost || S.phase === 'lobby' || S.phase === 'final') return '';
    return '<div class="hostbar"><span>Anfitrión</span>' +
      (S.paused ? '<button data-cmd="resume">Continuar</button>' : '<button data-cmd="pause">Pausar</button>') +
      '<button data-cmd="skip">Saltar</button><button data-cmd="end" class="ghost">Terminar</button></div>';
  }
  function statusBanner() {
    const t = { connecting: 'Conectando con la tele…', lost: 'Se ha perdido la conexión. Reconectando…', noroom: 'No encuentro esa sala. ¿Está la tele encendida con el código ' + esc(code) + '?', full: 'La sala está llena (máximo 8 concursantes).' }[status];
    return t && (status !== 'connecting' || !S) ? '<div class="banner' + (status === 'connecting' ? '' : ' warn') + '">' + t + '</div>' : '';
  }
  function head() {
    const me = S.me;
    const pts = me.step != null && S.round === 5 ? 'Peldaño ' + me.step : me.score + ' pts';
    return '<header class="me" style="--pc:' + me.color + '"><span class="dot"></span><b>' + esc(me.name) + '</b>' +
      '<span class="lvl" style="--lc:' + LEVELS[me.level].color + '">' + LEVELS[me.level].name + '</span><span class="pts">' + pts + '</span></header>';
  }
  const who = (p, attrs, on) => '<button class="choice who' + (on ? ' on' : '') + '" ' + attrs + ' style="--pc:' + p.color + '"><span class="dot"></span>' + esc(p.name) + '</button>';
  const wait = (title, text) => '<section class="block center"><h2 class="huge">' + title + '</h2>' + (text ? '<p>' + text + '</p>' : '') + '</section>';
  const tbar = '<div class="tbar"><i id="tb"></i></div>';

  // ---------- Pantallas de juego ----------
  function render() {
    if (!joined) return;
    if (!S) { app.innerHTML = '<main class="ph-wrap center">' + statusBanner() + '<div class="spinner"></div><p class="muted">Sala ' + esc(code) + '</p></main>'; lastHtml = ''; return; }
    let body = '', bare = false;
    const ph = S.phase, me = S.me, D = S.duel, B = S.board;

    if (ph === 'lobby') {
      body = '<section class="block center"><div class="badge-big" style="--pc:' + me.color + '">' + esc(me.name.slice(0, 1).toUpperCase()) + '</div>' +
        '<h2>¡Estás dentro!</h2><p class="muted">Mira la tele: tu atril ya está encendido.</p>' +
        '<label>Nivel</label><div class="levels row">' + LEVEL_ORDER.map((l) =>
          '<button class="lv' + (l === me.level ? ' on' : '') + '" data-level="' + l + '" style="--lc:' + LEVELS[l].color + '"><b>' + LEVELS[l].name + '</b></button>').join('') + '</div>' +
        (S.isHost ? '<button class="big go" data-cmd="start">Empezar partida (' + S.players.filter((p) => p.online).length + ')</button><p class="muted">Eres el anfitrión: tú decides cuándo empieza.</p>'
          : '<p class="muted">Esperando a que el anfitrión empiece…</p>') + '</section>';
    } else if (ph === 'intro') {
      body = '<section class="block center"><div class="kicker">Ronda ' + (S.roundNo || S.round) + ' de ' + (S.roundsTotal || 5) + '</div><h2 class="huge">' + esc(S.roundName) + '</h2><p>' + esc(S.rule) + '</p></section>';
    } else if (ph === 'vote') {
      const v = S.vote;
      body = '<section class="block"><div class="kicker">' + esc(S.cat) + '</div><h2 class="huge">¿Quién acertará?</h2>' + tbar + '<div class="choices">' +
        v.options.map((o) => who(o, 'data-vote="' + esc(o.id) + '"' + (v.chosen ? ' disabled' : ''), v.chosen === o.id)).join('') + '</div>' +
        (v.chosen ? '<p class="sent">Voto enviado. Es secreto hasta el final de la pregunta.</p>' : '') + '</section>';
    } else if (ph === 'question') {
      if (!S.q) {
        if (D) body = wait('Mira el duelo', esc(D.a.name) + ' contra ' + esc(D.b.name) + (D.bet ? '. Has apostado ' + D.bet.amt + ' por ' + esc(D.bet.on === D.a.id ? D.a.name : D.b.name) + '.' : '.'));
        else body = wait('Atento a la tele', 'Entras en la siguiente pregunta.');
      } else {
        // Solo los botones: la pregunta se lee en la tele.
        const q = S.q, done = q.choice !== null && q.choice !== undefined, lv = LEVELS[q.level];
        bare = true;
        body = '<section class="pad" style="--lc:' + lv.color + '"><div class="pad-head"><span class="lvl">Tu panel: ' + lv.name + '</span>' + tbar + '</div>' +
          '<div class="pad-grid n' + q.n + '">' + Array.from({ length: q.n }, (_, i) =>
            '<button class="pad-btn' + (done && q.choice === i ? ' on' : '') + (done && q.choice !== i ? ' off' : '') + '" data-ans="' + i + '" style="--oc:' + OPT_COLORS[i] + '"' + (done || S.paused ? ' disabled' : '') + '>' + LETTERS[i] + '</button>').join('') +
          '</div>' + (done ? '<p class="sent">Respuesta enviada</p>' : '') + '</section>';
      }
    } else if (ph === 'reveal') {
      const r = S.result || {};
      if (!r.part) body = wait('Mira la tele', '');
      else {
        const q = S.q || {};
        const good = S.round === 5 ? '¡Subes un peldaño!' : '¡Correcto! +' + r.pts;
        body = '<section class="block center result ' + (r.correct ? 'yes' : 'no') + '"><div class="mark">' + (r.correct ? '✓' : '✗') + '</div>' +
          '<h2>' + (r.correct ? good : (r.choice === null || r.choice === undefined ? 'Sin respuesta' : 'Fallaste')) + '</h2>' +
          (!r.correct && q.correct != null ? '<p>Era la <b>' + LETTERS[q.correct] + '</b>: ' + esc(q.correctText) + '</p>' : '') +
          (S.round === 2 && r.voteName ? '<p class="' + (r.voteOk ? 'okt' : '') + '">Votaste a ' + esc(r.voteName) + (r.voteOk ? ': acertó, +75' : ': no acertó') + '</p>' : '') + '</section>';
      }
    } else if (ph === 'duelPick') {
      if (D.isChallenger) {
        if (!pickRival) body = '<section class="block"><div class="kicker">El duelo</div><h2 class="huge">¿A quién retas?</h2>' + tbar + '<div class="choices">' +
          D.rivals.map((o) => who(o, 'data-rival="' + esc(o.id) + '"')).join('') + '</div></section>';
        else body = '<section class="block"><div class="kicker">Retas a ' + esc((D.rivals.find((x) => x.id === pickRival) || {}).name || '') + '</div><h2 class="huge">Elige categoría</h2>' + tbar + '<div class="choices">' +
          D.cats.map((c) => '<button class="choice" data-cat="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div><button class="link" data-back="1">Cambiar de rival</button></section>';
      } else body = wait('Reto en marcha', esc(D.a.name) + ' está eligiendo rival y categoría.');
    } else if (ph === 'duelBet') {
      if (D.isDuelist) body = wait('¡A por el duelo!', 'Tres preguntas de ' + esc(D.cat) + ' contra ' + esc(D.a.id === me.id ? D.b.name : D.a.name) + '.');
      else if (D.bet) body = wait('Apuesta hecha', D.bet.amt + ' puntos por ' + esc(D.bet.on === D.a.id ? D.a.name : D.b.name) + '.');
      else body = '<section class="block"><div class="kicker">' + esc(D.cat) + '</div><h2 class="huge">¿Quién gana el duelo?</h2>' + tbar +
        '<div class="choices">' + [D.a, D.b].map((o) => who(o, 'data-on="' + esc(o.id) + '"', betOn === o.id)).join('') + '</div>' +
        '<label>Cuánto apuestas</label><div class="amounts">' + [25, 50, 100].map((a) => '<button class="amt' + (betAmt === a ? ' on' : '') + '" data-amt="' + a + '">' + a + '</button>').join('') + '</div>' +
        '<button class="big go" data-bet="1"' + (betOn ? '' : ' disabled') + '>Apostar</button></section>';
    } else if (ph === 'duelResult') {
      const bt = D.bet;
      body = wait(D.winner ? 'Gana ' + esc(D.winner) : 'Empate', esc(D.a.name) + ' ' + D.okA + ' – ' + D.okB + ' ' + esc(D.b.name) +
        (bt && bt.delta != null ? '<br>Tu apuesta: ' + (bt.delta > 0 ? '+' : '') + bt.delta + ' puntos' : ''));
    } else if (ph === 'boardPick') {
      if (B.isChooser) body = '<section class="block"><div class="kicker">El panel</div><h2 class="huge">Elige casilla</h2>' + tbar +
        '<div class="mini-board">' + B.cats.map((c) => '<div class="mbh">' + esc(c) + '</div>').join('') +
        B.cells.map((c) => '<button class="mcell" data-cell="' + c.i + '"' + (c.used ? ' disabled' : '') + '>' + (c.used ? '' : c.value) + '</button>').join('') + '</div></section>';
      else body = wait('Turno de ' + esc(B.chooser.name), 'Está eligiendo casilla.');
    } else if (ph === 'surprise') {
      body = wait(B.cell.surprise === 'double' ? '¡Puntos dobles!' : '¡Intercambio!', B.cell.surprise === 'double' ? 'Esta pregunta vale ' + B.cell.value * 2 + ' puntos.' : 'Si ' + esc(B.chooser.name) + ' acierta, podrá cambiar sus puntos con un rival.');
    } else if (ph === 'swapPick') {
      if (B.isChooser) body = '<section class="block"><div class="kicker">Intercambio</div><h2 class="huge">¿Cambias tus ' + me.score + ' puntos?</h2>' + tbar + '<div class="choices">' +
        B.swapOptions.map((o) => '<button class="choice who" data-swap="' + esc(o.id) + '" style="--pc:' + o.color + '"><span class="dot"></span>' + esc(o.name) + '<span class="right">' + o.score + '</span></button>').join('') +
        '<button class="choice" data-swap="">No cambiar</button></div></section>';
      else body = wait(esc(B.chooser.name) + ' decide', 'Puede cambiar sus puntos con los de un rival.');
    } else if (ph === 'swapDone') {
      body = wait('Intercambio hecho', esc(S.swapInfo.a.name) + ' y ' + esc(S.swapInfo.b.name) + ' cambian sus puntos.');
    } else if (ph === 'sensePrep') {
      const r = S.sense.ready;
      body = '<section class="block center"><div class="kicker">' + (S.sense.kind === 8 ? 'Las estatuas' : 'Pulso de cirujano') + '</div>' +
        (r === 'ok' ? '<h2 class="huge">Sensor listo</h2><p>' + (S.sense.kind === 8 ? 'Sujeta bien el móvil: vas a bailar con él.' : 'Sujeta el móvil plano, como una bandeja.') + '</p>'
          : '<h2 class="huge">Activa el sensor</h2>' + tbar + (r === 'no' ? '<p class="warn-t">No he podido usar el sensor de movimiento. Prueba otra vez.</p>' : '') +
            '<button class="big go" data-sense="1">Activar sensor</button><p class="muted">Solo se usa el movimiento del móvil durante esta prueba.</p>') +
        '<p class="muted">Agárralo con firmeza o con la correa: no lo sueltes.</p></section>';
    } else if (ph === 'statDance' || ph === 'statFreeze' || ph === 'statResult' || ph === 'statWinner') {
      const St = S.stat || {};
      if (ph === 'statWinner') body = wait((St.winners || []).some((w) => w.id === me.id) ? '¡Sigues en pie! +' + St.bonus : 'Fin de las estatuas', (St.winners || []).map((w) => esc(w.name)).join(', '));
      else if (!St.alive) body = wait('Eliminado', St.why === 'sin sensor' ? 'Tu móvil no tiene sensor de movimiento disponible.' : St.why === 'dejó de bailar' ? 'Te quedaste quieto con música.' : 'Te moviste cuando se paró la música.');
      else if (ph === 'statResult') body = wait('¡Sigues en pie!', (St.moved && St.moved.length ? 'Fuera: ' + St.moved.map(esc).join(', ') : 'Nadie se ha movido.'));
      else { bare = true; body = '<section class="stat-ph ' + (ph === 'statDance' ? 'dance' : 'freeze') + '"><div class="stat-big">' + (ph === 'statDance' ? '¡Baila!' : '¡Quieto!') + '</div><div id="warnbox" class="warnbox">¡Muévete o quedas fuera!</div></section>'; }
    } else if (ph === 'pulsoCal' || ph === 'pulsoPlay' || ph === 'pulsoEnd' || ph === 'pulsoResult') {
      const Pp = S.pulso || {};
      if (!Pp.playing) body = wait('Mira la tele', 'Esta prueba es para los que tienen sensor.');
      else if (ph === 'pulsoCal') body = wait('Sujeta el móvil plano', 'Como una bandeja, a la altura del pecho. Empieza enseguida.');
      else if (ph === 'pulsoPlay') { bare = true; body = '<section class="pulso-ph">' + tbar + '<canvas id="pcv" width="600" height="600"></canvas><div class="ppct-lab">En el centro</div><div class="ppct" id="ppct">–</div></section>'; }
      else body = wait(Pp.res ? '+' + Pp.res.score + ' puntos' : '¡Tiempo!', Pp.res ? 'Bola en el centro: ' + Math.round(Pp.res.pct * 100) + ' %' : 'Calculando…');
    } else if (ph === 'buzz' || ph === 'buzzAnswer' || ph === 'buzzReveal' || ph === 'buzzWinner') {
      const Z = S.bz, lv = LEVELS[me.level];
      if (ph === 'buzzWinner') body = wait((Z.winners || []).some((w) => w.id === me.id) ? '¡Sigues en pie! +' + Z.bonus : 'Fin del botón rojo', (Z.winners || []).map((w) => esc(w.name)).join(', ') + (Z.winners && Z.winners.length ? ' gana la ronda.' : ''));
      else if (!Z.alive && ph !== 'buzzReveal') body = wait('Eliminado', 'Mira la tele: sigue la ronda hasta que quede uno.');
      else if (ph === 'buzz') {
        const locked = !openAt || Date.now() < openAt;
        bare = true;
        body = '<section class="pad" style="--lc:' + lv.color + '"><div class="pad-head"><span class="lvl">Tu panel: ' + lv.name + '</span>' + tbar + '</div>' +
          '<div class="red-wrap"><button class="red-btn' + (locked ? ' locked' : '') + '" data-buzz="1"' + (locked || S.paused ? ' disabled' : '') + '><span>' + (locked ? 'Espera…' : '¡Pulsa!') + '</span></button></div>' +
          '<p class="sent">' + (locked ? 'Lee tu pregunta en la tele. El pulsador se abre en un momento.' : 'Pulsa solo si sabes la respuesta: si fallas, quedas eliminado.') + '</p></section>';
      } else if (ph === 'buzzAnswer') {
        if (Z.isBuzzer) {
          bare = true;
          body = '<section class="pad" style="--lc:' + lv.color + '"><div class="pad-head"><span class="lvl">¡Respondes tú! · ' + lv.name + '</span>' + tbar + '</div>' +
            '<div class="pad-grid n' + Z.n + '">' + Array.from({ length: Z.n }, (_, i) => '<button class="pad-btn" data-ans="' + i + '" style="--oc:' + OPT_COLORS[i] + '">' + LETTERS[i] + '</button>').join('') + '</div></section>';
        } else body = wait('Responde ' + esc(Z.buzzer ? Z.buzzer.name : ''), 'Si falla, queda eliminado.');
      } else {
        const L = Z.last || {};
        if (L.nobody) body = wait('Nadie ha pulsado', 'Siguiente pregunta.');
        else if (L.id === me.id) body = '<section class="block center result ' + (L.correct ? 'yes' : 'no') + '"><div class="mark">' + (L.correct ? '✓' : '✗') + '</div><h2>' + (L.correct ? '¡Correcto! +100' : 'Eliminado') + '</h2></section>';
        else body = wait(esc(L.name) + (L.correct ? ' acierta' : ' queda eliminado'), Z.alive ? 'Tú sigues en juego.' : '');
      }
    } else if (ph === 'karaPrep' || ph === 'karaSing' || ph === 'karaResult') {
      const K = S.kara;
      const meter = '<div class="meter"><i id="lvl"></i></div>';
      if (ph === 'karaResult') body = wait(K.isSinger ? (K.nomic ? 'Sin micrófono' : '+' + K.score + ' puntos') : esc(K.singer.name) + ': +' + K.score, K.nomic ? '' : 'Afinación ' + Math.round((K.pct || 0) * 100) + ' %');
      else if (!K.isSinger) body = wait(ph === 'karaPrep' ? 'Canta ' + esc(K.singer.name) : 'Escucha a ' + esc(K.singer.name), '«' + esc(K.title) + '»');
      else if (!mic) {
        body = '<section class="block center"><div class="kicker">El karaoke</div><h2 class="huge">¡Te toca cantar!</h2><p class="song-name">«' + esc(K.title) + '»</p>' +
          (ph === 'karaPrep' ? tbar : '') +
          (micErr ? '<p class="warn-t">No he podido usar el micrófono. Revisa el permiso del navegador y prueba otra vez.</p>' : '') +
          '<button class="big go" data-mic="1">Activar micrófono</button>' +
          (micErr && ph === 'karaPrep' ? '<button class="link" data-nomic="1">Pasar turno</button>' : '') +
          '<p class="muted">Tu voz no sale del móvil: solo se envían las notas que cantas y la puntuación.</p></section>';
      } else if (ph === 'karaPrep') {
        body = '<section class="block center"><div class="kicker">Micrófono listo</div><h2 class="huge">Acércalo a la boca</h2><p class="song-name">«' + esc(K.title) + '»</p>' + meter + '<p class="muted">Empieza enseguida. Mira la letra en la tele.</p></section>';
      } else {
        bare = true;
        body = '<section class="block center sing"><div class="kicker">' + esc(K.title) + '</div><div class="cd" id="cd">…</div>' + meter +
          '<div class="live-lab">Afinación en directo</div><div class="live" id="live">–</div><p class="muted">Canta mirando la letra de la tele. Da igual la octava: puntúa la nota.</p></section>';
      }
    } else if (ph === 'ladder') {
      body = '<section class="block center"><div class="kicker">La final</div><h2 class="huge">Peldaño ' + me.step + ' de 10</h2>' +
        '<ol class="mini-rank">' + S.ranking.map((p) => '<li style="--pc:' + p.color + '"' + (p.id === me.id ? ' class="me-row"' : '') + '><span class="dot"></span>' + esc(p.name) + '<b>' + p.step + '/10</b></li>').join('') + '</ol></section>';
    } else if (ph === 'scores' || ph === 'final') {
      const pos = S.ranking.findIndex((p) => p.id === me.id) + 1;
      body = '<section class="block center"><div class="kicker">' + (ph === 'final' ? 'Resultado final' : 'Marcador') + '</div>' +
        '<h2 class="huge">' + (ph === 'final' && S.champion === me.id ? '¡Has ganado!' : 'Vas ' + pos + 'º') + '</h2>' +
        '<ol class="mini-rank">' + S.ranking.map((p) => '<li style="--pc:' + p.color + '"' + (p.id === me.id ? ' class="me-row"' : '') + '><span class="dot"></span>' + esc(p.name) + '<b>' + p.score + '</b></li>').join('') + '</ol>' +
        (ph === 'final' && S.isHost ? '<button class="big go" data-cmd="start">Otra partida</button>' : '') + '</section>';
    }
    if (S.paused) body += '<div class="pausebox">Partida en pausa</div>';
    const html = '<main class="ph-wrap' + (bare ? ' bare' : '') + '">' + statusBanner() + (bare ? '' : head()) + body + hostBar() + '</main>';
    if (html !== lastHtml) { lastHtml = html; app.innerHTML = html; }
    paintBar();
  }

  function paintBar() {
    const el = document.getElementById('tb');
    if (!el) return;
    const left = S && S.paused ? (S.q ? S.q.remain : 0) : Math.max(0, deadline - Date.now());
    const f = Math.max(0, Math.min(1, left / total));
    el.style.width = (f * 100).toFixed(1) + '%';
    el.parentElement.classList.toggle('hurry', f < 0.3);
  }
  setInterval(paintBar, 150);

  app.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.ans != null) { send({ t: 'answer', choice: Number(d.ans) }); buzz(30); b.classList.add('on'); app.querySelectorAll('[data-ans]').forEach((x) => { x.disabled = true; if (x !== b) x.classList.add('off'); }); }
    else if (d.vote) { send({ t: 'vote', target: d.vote }); buzz(30); b.classList.add('on'); app.querySelectorAll('[data-vote]').forEach((x) => x.disabled = true); }
    else if (d.rival) { pickRival = d.rival; render(); }
    else if (d.back) { pickRival = null; render(); }
    else if (d.cat) { send({ t: 'duelPick', rival: pickRival, cat: d.cat }); buzz(30); }
    else if (d.on) { betOn = d.on; render(); }
    else if (d.amt) { betAmt = Number(d.amt); render(); }
    else if (d.bet) { if (betOn) { send({ t: 'bet', on: betOn, amt: betAmt }); buzz(30); } }
    else if (d.cell != null) { send({ t: 'cell', i: Number(d.cell) }); buzz(30); }
    else if (d.swap != null) { send({ t: 'swap', target: d.swap || null }); buzz(30); }
    else if (d.cmd) send({ t: 'cmd', c: d.cmd });
    else if (d.level) { send({ t: 'level', level: d.level }); profile.level = d.level; save(); }
    else if (d.sense) { sensorsOn().then((ok) => send({ t: 'senseReady', ok })); }
    else if (d.buzz) { if (Date.now() >= openAt) { send({ t: 'buzz' }); buzz(120); b.disabled = true; b.classList.add('pressed'); } }
    else if (d.mic) { micOn().then((ok) => { if (ok && S && S.phase === 'karaPrep') { readySent = S.kara.singer.id + S.kara.song; send({ t: 'karaReady', ok: true }); } render(); }); }
    else if (d.nomic) send({ t: 'karaReady', ok: false });
  });

  if (!code) screenCode();
  else if (profile.name && profile.code === code) connect();
  else screenJoin();
})();
