// Pantalla de la tele: lleva la partida y la muestra a 1920x1080.
(function () {
  const { LEVELS, LEVEL_ORDER, LETTERS, ROUNDS, esc } = QLS;
  const A = window.QLSAudio;
  const stage = document.getElementById('screen');
  const frame = document.getElementById('stage');
  let lastPh = null, lastRound = 0;
  const params = new URLSearchParams(location.search);

  // ---------- Sala ----------
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  function newCode() { let s = ''; for (let i = 0; i < 4; i++) s += ABC[Math.floor(Math.random() * ABC.length)]; return s; }
  let code = null;
  try { code = sessionStorage.getItem('qls-room'); } catch (e) {}
  if (!code) code = newCode();

  const G = {
    phase: 'lobby', players: [], round: 0, qIndex: 0, slots: [], cur: null,
    paused: false, phaseEnd: 0, phaseDur: 0, pauseLeft: 0, onEnd: null, netError: false, ready: false
  };

  let room;
  function openRoom() {
    try { sessionStorage.setItem('qls-room', code); } catch (e) {}
    room = QLSNet.createRoom(code, {
      onReady() { G.ready = true; G.netError = false; render(); },
      onError(kind) {
        if (kind === 'taken') { room.close(); code = newCode(); openRoom(); render(); }
        else { G.netError = true; render(); }
      },
      onMessage, onLeave
    });
  }

  function joinUrl() {
    let base = location.origin + location.pathname.replace(/index\.html$/, '');
    return base + '?s=' + code + (QLSNet.LOCAL ? '&local=1' : '');
  }

  // ---------- Jugadores ----------
  const byCid = (cid) => G.players.find((p) => p.cid === cid);
  const online = () => G.players.filter((p) => p.online);
  const host = () => online()[0] || null;
  const activeLevels = () => LEVEL_ORDER.filter((l) => online().some((p) => p.level === l));

  function onMessage(cid, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') {
      const name = String(m.name || '').trim().slice(0, 14) || 'Jugador';
      const level = LEVELS[m.level] ? m.level : 'm';
      const color = QLS.COLORS.includes(m.color) ? m.color : QLS.COLORS[0];
      let p = G.players.find((x) => x.id === m.id);
      if (p) {
        Object.assign(p, { cid, online: true, name, color });
        if (G.phase === 'lobby') p.level = level;
      } else {
        if (G.players.length >= 8) { room.send(cid, { t: 'full' }); return; }
        p = { id: String(m.id || cid).slice(0, 40), cid, name, color, level, score: 0, online: true, answer: null, answerAt: 0, vote: null, last: null };
        G.players.push(p);
        A.sfx('join');
      }
      render(); sync(); return;
    }
    const p = byCid(cid);
    if (!p) return;
    if (m.t === 'answer') answer(p, m.choice);
    else if (m.t === 'vote') vote(p, m.target);
    else if (m.t === 'level' && G.phase === 'lobby' && LEVELS[m.level]) { p.level = m.level; render(); sync(); }
    else if (m.t === 'cmd' && p === host()) command(m.c);
  }

  function onLeave(cid) {
    const p = byCid(cid);
    if (!p) return;
    p.online = false; p.cid = null;
    if (G.phase === 'lobby') G.players = G.players.filter((x) => x !== p);
    render(); sync(); checkAllDone();
  }

  function command(c) {
    if (c === 'start' && (G.phase === 'lobby' || G.phase === 'final')) startGame();
    else if (c === 'pause') setPaused(true);
    else if (c === 'resume') setPaused(false);
    else if (c === 'skip' && G.onEnd && G.phase !== 'lobby' && G.phase !== 'final') { G.paused = false; endPhase(); }
    else if (c === 'end') toLobby();
  }

  // ---------- Reloj de fases ----------
  function setPhase(phase, ms, onEnd) {
    G.phase = phase; G.phaseDur = ms || 0; G.phaseEnd = ms ? Date.now() + ms : 0; G.onEnd = onEnd || null;
    focusIndex = 0; soundFor(phase); render(); sync();
  }
  function soundFor(phase) {
    if (!A.unlocked) return;
    if (phase === 'lobby') A.music('lobby');
    else if (phase === 'intro') { A.music(null); A.sfx('intro'); }
    else if (phase === 'vote') A.music('vote');
    else if (phase === 'question') A.music('think');
    else if (phase === 'reveal') { A.music(null); A.sfx('reveal'); A.sfx(G.anyRight ? 'right' : 'wrong'); }
    else if (phase === 'scores') A.music('party');
    else if (phase === 'final') { A.music(null); A.sfx('win'); setTimeout(() => { if (G.phase === 'final') A.music('party'); }, 3600); }
  }
  function unlockAudio() {
    if (A.unlocked) return;
    A.init();
    setTimeout(() => { soundFor(G.phase === 'reveal' || G.phase === 'intro' ? 'none' : G.phase); render(); }, 60);
  }
  function endPhase() { const f = G.onEnd; G.onEnd = null; if (f) f(); }
  function remaining() { return G.paused ? G.pauseLeft : Math.max(0, G.phaseEnd - Date.now()); }
  function setPaused(v) {
    if (G.phase === 'lobby' || G.phase === 'final' || G.paused === v) return;
    if (v) { G.pauseLeft = Math.max(0, G.phaseEnd - Date.now()); G.paused = true; }
    else {
      const d = G.pauseLeft; G.paused = false; G.phaseEnd = Date.now() + d;
      if (G.cur) for (const l in G.cur.levels) G.cur.levels[l].deadline += Date.now() - G.cur.pausedAt;
    }
    if (v && G.cur) G.cur.pausedAt = Date.now();
    focusIndex = 0; render(); sync();
  }
  let lastTick = 0;
  setInterval(() => {
    if (!G.paused && G.onEnd && G.phaseEnd && Date.now() >= G.phaseEnd) endPhase();
    const r = Math.ceil(remaining() / 1000);
    if (G.phase === 'question' && !G.paused && r <= 5 && r > 0 && r !== lastTick) { lastTick = r; A.sfx('tick'); }
    paintTimers();
  }, 200);

  // ---------- Partida ----------
  function pickSlots(n) {
    const all = window.QLS_QUESTIONS;
    let used = [];
    try { used = JSON.parse(localStorage.getItem('qls-used') || '[]'); } catch (e) {}
    let pool = all.filter((q) => !used.includes(q.id));
    if (pool.length < n) { used = []; pool = all.slice(); }
    shuffle(pool);
    const chosen = pool.slice(0, n);
    try { localStorage.setItem('qls-used', JSON.stringify(used.concat(chosen.map((q) => q.id)))); } catch (e) {}
    return chosen;
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function startGame() {
    G.players = G.players.filter((p) => p.online);
    if (!G.players.length) return;
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    G.slots = pickSlots(ROUNDS[1].questions + ROUNDS[2].questions);
    G.round = 1; G.qIndex = 0; G.paused = false; G.cur = null;
    setPhase('intro', 5000, nextQuestion);
  }

  function toLobby() {
    G.paused = false; G.cur = null; G.round = 0;
    G.players = G.players.filter((p) => p.online);
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    setPhase('lobby');
  }

  function nextQuestion() {
    if (G.qIndex >= ROUNDS[G.round].questions) return roundEnd();
    const slotIdx = (G.round === 1 ? 0 : ROUNDS[1].questions) + G.qIndex;
    const slot = G.slots[slotIdx];
    const levels = {};
    for (const l of activeLevels()) {
      const raw = slot[l];
      const right = raw[1];
      let options = raw.slice(1);
      const vf = options.length === 2 && options.includes('Verdadero') && options.includes('Falso');
      options = vf ? ['Verdadero', 'Falso'] : shuffle(options);
      levels[l] = { text: raw[0], options, correct: options.indexOf(right), deadline: 0 };
    }
    G.cur = { cat: slot.c, levels, pausedAt: 0 };
    G.players.forEach((p) => { p.answer = null; p.answerAt = 0; p.vote = null; p.last = null; });
    if (G.round === 2 && online().length >= 2) setPhase('vote', 15000, askQuestion);
    else askQuestion();
  }

  function askQuestion() {
    const now = Date.now();
    let max = 0;
    for (const l in G.cur.levels) {
      if (!LEVELS[l]) continue;
      const t = LEVELS[l].time * 1000;
      G.cur.levels[l].deadline = now + t;
      G.cur.levels[l].total = t;
      max = Math.max(max, t);
    }
    // Un jugador que ha cambiado de nivel o ha entrado tarde usa el nivel que haya.
    lastTick = 0;
    setPhase('question', max + 300, endQuestion);
  }

  function levelFor(p) { return G.cur && G.cur.levels[p.level] ? p.level : null; }

  function answer(p, choice) {
    if (G.phase !== 'question' || G.paused || p.answer !== null) return;
    const l = levelFor(p);
    if (!l) return;
    const L = G.cur.levels[l];
    if (typeof choice !== 'number' || choice < 0 || choice >= L.options.length) return;
    if (Date.now() > L.deadline) return;
    p.answer = choice; p.answerAt = Date.now();
    A.sfx('answer');
    render(); sync(); checkAllDone();
  }

  function vote(p, target) {
    if (G.phase !== 'vote' || G.paused || p.vote) return;
    const t = G.players.find((x) => x.id === target && x !== p && x.online);
    if (!t) return;
    p.vote = t.id;
    A.sfx('answer');
    render(); sync(); checkAllDone();
  }

  function checkAllDone() {
    const on = online();
    if (!on.length) return;
    if (G.phase === 'question' && on.filter((p) => levelFor(p)).every((p) => p.answer !== null)) {
      setTimeout(() => { if (G.phase === 'question') endPhase(); }, 600);
    }
    if (G.phase === 'vote' && on.every((p) => p.vote)) {
      setTimeout(() => { if (G.phase === 'vote') endPhase(); }, 600);
    }
  }

  function endQuestion() {
    const correctIds = new Set();
    for (const p of G.players) {
      const l = levelFor(p);
      const last = { correct: false, pts: 0, votePts: 0, choice: p.answer, level: l, vote: p.vote, voteOk: false };
      if (l && p.answer !== null) {
        const L = G.cur.levels[l];
        if (p.answer === L.correct) {
          const left = Math.max(0, L.deadline - p.answerAt);
          last.correct = true;
          last.pts = 100 + Math.round(50 * left / L.total);
          correctIds.add(p.id);
        }
      }
      p.last = last;
    }
    if (G.round === 2) {
      for (const p of G.players) if (p.vote && correctIds.has(p.vote)) { p.last.voteOk = true; p.last.votePts = 75; }
    }
    for (const p of G.players) p.score += p.last.pts + p.last.votePts;
    G.anyRight = correctIds.size > 0;
    G.qIndex++;
    setPhase('reveal', G.round === 2 ? 8000 : 6500, nextQuestion);
  }

  function roundEnd() {
    G.cur = null;
    if (G.round === 1) {
      setPhase('scores', 8000, () => { G.round = 2; G.qIndex = 0; setPhase('intro', 7000, nextQuestion); });
    } else {
      setPhase('final');
    }
  }

  // ---------- Lo que ve cada móvil ----------
  function ranking() {
    return G.players.slice().sort((a, b) => b.score - a.score).map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, online: p.online }));
  }

  function view(p) {
    const v = {
      t: 'state', phase: G.phase, round: G.round, qn: G.qIndex, paused: G.paused, code,
      isHost: p === host(), me: { id: p.id, name: p.name, color: p.color, level: p.level, score: p.score },
      players: G.players.map((x) => ({ id: x.id, name: x.name, color: x.color, online: x.online, score: x.score, done: G.phase === 'vote' ? !!x.vote : x.answer !== null }))
    };
    if (G.phase === 'intro') v.roundName = ROUNDS[G.round].name, v.rule = ROUNDS[G.round].rule;
    const l = levelFor(p);
    if ((G.phase === 'question' || G.phase === 'reveal') && G.cur) {
      if (G.phase === 'question') v.qn = G.qIndex + 1;
      v.total = ROUNDS[G.round].questions;
      v.cat = G.cur.cat;
      if (l) {
        const L = G.cur.levels[l];
        v.q = { text: L.text, options: L.options, choice: p.answer,
          remain: G.paused ? Math.max(0, L.deadline - G.cur.pausedAt) : Math.max(0, L.deadline - Date.now()), total: L.total };
        if (G.phase === 'reveal') v.q.correct = L.correct;
      }
    }
    if (G.phase === 'vote' && G.cur) {
      v.cat = G.cur.cat; v.qn = G.qIndex + 1; v.total = ROUNDS[G.round].questions;
      v.vote = { chosen: p.vote, remain: remaining(), options: online().filter((x) => x !== p).map((x) => ({ id: x.id, name: x.name, color: x.color })) };
    }
    if (G.phase === 'reveal' && p.last) {
      const t = p.last.vote && G.players.find((x) => x.id === p.last.vote);
      v.result = { ...p.last, voteName: t ? t.name : null };
    }
    if (G.phase === 'scores' || G.phase === 'final') v.ranking = ranking();
    return v;
  }

  function sync() {
    for (const p of G.players) if (p.online && p.cid) room.send(p.cid, view(p));
  }
  // Reenvío periódico para que los relojes de los móviles no se desvíen.
  setInterval(() => { if (G.phase === 'question' || G.phase === 'vote') sync(); }, 3000);

  // ---------- Dibujo ----------
  function atriles(mode) {
    const ps = G.players.filter((p) => p.online || G.phase !== 'lobby');
    if (!ps.length) return '<div class="atriles empty">Aún no hay concursantes. Escanea el código con el móvil para entrar.</div>';
    return '<div class="atriles">' + ps.map((p) => {
      let status = '';
      if (mode === 'question') status = p.answer !== null ? '<b class="ok">Respondido</b>' : '<span>Pensando…</span>';
      else if (mode === 'vote') status = p.vote ? '<b class="ok">Ha votado</b>' : '<span>Votando…</span>';
      else if (mode === 'reveal' && p.last) {
        status = (p.last.correct ? '<b class="ok">+' + p.last.pts + '</b>' : '<b class="bad">' + (p.last.choice === null ? 'Sin respuesta' : 'Falla') + '</b>');
        if (G.round === 2 && p.last.vote) {
          const t = G.players.find((x) => x.id === p.last.vote);
          status += '<small class="' + (p.last.voteOk ? 'ok' : 'bad') + '">Votó a ' + esc(t ? t.name : '?') + (p.last.voteOk ? ' · +75' : '') + '</small>';
        }
      } else if (mode === 'lobby') status = '<span class="lvl" style="--lc:' + LEVELS[p.level].color + '">' + LEVELS[p.level].name + '</span>';
      const isHost = p === host() ? '<i class="crown" title="Anfitrión">Anfitrión</i>' : '';
      return '<div class="atril' + (p.online ? '' : ' off') + '" style="--pc:' + p.color + '">' + isHost +
        '<div class="atril-name">' + esc(p.name) + '</div>' +
        (mode === 'lobby' ? '' : '<div class="atril-score">' + p.score + '</div>') +
        '<div class="atril-status">' + status + '</div></div>';
    }).join('') + '</div>';
  }

  function topbar() {
    const R = ROUNDS[G.round];
    const n = G.phase === 'question' || G.phase === 'vote' ? G.qIndex + 1 : G.qIndex;
    return '<header class="topbar"><div class="brand">¿Quién lo sabe?</div><div class="round">Ronda ' + G.round + ' · ' + R.name +
      ' <span>Pregunta ' + Math.max(1, n) + ' de ' + R.questions + '</span></div></header>';
  }

  function qrSvg(text) {
    const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: 10, margin: 2, scalable: true });
  }

  function buttons(list) {
    return '<div class="tv-buttons">' + list.map((b) => '<button class="focusable' + (b.primary ? ' primary' : '') + '" data-act="' + b.act + '"' + (b.disabled ? ' disabled' : '') + '>' + b.label + '</button>').join('') + '</div>';
  }

  function render() {
    let h = '';
    const ph = G.phase;
    if (ph === 'lobby') {
      const url = joinUrl();
      const n = online().length;
      h = '<div class="lobby">' +
        '<section class="lobby-left">' +
        '<h1 class="logo">¿Quién lo sabe?</h1>' +
        '<p class="tagline">El concurso de casa. La tele hace de plató y cada móvil es un pulsador.</p>' +
        '<ol class="steps"><li><span>Escanea el código con el móvil.</span></li><li><span>Elige nombre, color y nivel.</span></li><li><span>El anfitrión pulsa <b>Empezar</b>.</span></li></ol>' +
        buttons([{ act: 'start', label: n ? 'Empezar partida (' + n + ')' : 'Esperando concursantes', primary: true, disabled: !n }, { act: 'music', label: 'Música: ' + (A.musicOn ? 'sí' : 'no') }, { act: 'full', label: 'Pantalla completa' }]) +
        '</section>' +
        '<section class="lobby-right"><div class="qr">' + (G.ready ? qrSvg(url) : '<div class="qr-wait">Preparando la sala…</div>') + '</div>' +
        '<div class="code">Código <b>' + code + '</b></div>' +
        (A.unlocked ? '' : '<div class="sound-hint">Pulsa OK en el mando para activar el sonido</div>') +
        '<div class="url">' + esc(url.replace(/^https?:\/\//, '').replace(/\?.*$/, '')) + '</div></section>' +
        '</div>' + atriles('lobby');
    } else if (ph === 'intro') {
      const R = ROUNDS[G.round];
      h = '<div class="intro"><div class="intro-n">Ronda ' + G.round + '</div><h1>' + R.name + '</h1><p>' + R.rule + '</p>' +
        '<div class="intro-meta">' + R.questions + ' preguntas</div></div>' + atriles('intro');
    } else if (ph === 'vote') {
      h = topbar() + '<div class="vote"><div class="cat-label">Categoría</div><div class="cat-big">' + esc(G.cur.cat) + '</div>' +
        '<p>¿Quién crees que acertará? Vota en secreto en tu móvil.</p><div class="bar big"><i data-timer="phase"></i></div></div>' + atriles('vote');
    } else if (ph === 'question' || ph === 'reveal') {
      const ls = Object.keys(G.cur.levels);
      const cls = 'panels n' + ls.length;
      h = topbar() + '<div class="cat-chip">' + esc(G.cur.cat) + '</div><div class="' + cls + '">' + ls.map((l) => {
        const L = G.cur.levels[l];
        return '<article class="panel" style="--lc:' + LEVELS[l].color + '"><div class="panel-head"><span class="lvl">' + LEVELS[l].name + '</span>' +
          (ph === 'question' ? '<span class="secs" data-secs="' + l + '"></span>' : '') + '</div>' +
          '<h2 class="qtext">' + esc(L.text) + '</h2><ul class="opts">' + L.options.map((o, i) => {
            const st = ph === 'reveal' ? (i === L.correct ? ' right' : ' wrong') : '';
            return '<li class="opt' + st + '"><b>' + LETTERS[i] + '</b><span>' + esc(o) + '</span></li>';
          }).join('') + '</ul>' + (ph === 'question' ? '<div class="bar"><i data-timer="' + l + '"></i></div>' : '') + '</article>';
      }).join('') + '</div>' + atriles(ph);
    } else if (ph === 'scores' || ph === 'final') {
      const r = ranking();
      const max = Math.max(1, ...r.map((p) => p.score));
      const title = ph === 'final' ? '<h1 class="winner">Gana <span style="color:' + r[0].color + '">' + esc(r[0].name) + '</span></h1>' : '<h1>Marcador tras la ronda 1</h1>';
      h = '<div class="scores">' + title + '<ol class="rank">' + r.map((p, i) =>
        '<li style="--pc:' + p.color + '"><span class="pos">' + (i + 1) + '</span><span class="nm">' + esc(p.name) + '</span>' +
        '<span class="track"><i style="width:' + Math.max(4, Math.round(100 * p.score / max)) + '%"></i></span><span class="pts">' + p.score + '</span></li>').join('') + '</ol>' +
        (ph === 'final' ? buttons([{ act: 'again', label: 'Otra partida', primary: true }, { act: 'end', label: 'Volver a la sala' }]) : '') + '</div>';
    }
    if (G.paused) {
      h += '<div class="overlay"><div class="pause-box"><h1>Pausa</h1>' +
        buttons([{ act: 'resume', label: 'Continuar', primary: true }, { act: 'skip', label: 'Saltar pregunta' }, { act: 'end', label: 'Terminar partida' }]) + '</div></div>';
    }
    if (G.netError) h += '<div class="net-banner">Sin conexión con el servidor de la sala. Reintentando…</div>';
    if (ph !== 'lobby' && !G.paused && ph !== 'final') h += '<div class="hint">Atrás: pausa</div>';
    const fresh = ph !== lastPh || G.round !== lastRound;
    lastPh = ph; lastRound = G.round;
    stage.className = 'screen ph-' + ph + (fresh ? ' fresh' : '') + (G.paused ? ' paused' : '');
    if (fresh && ph === 'final') h += confetti();
    stage.innerHTML = h;
    applyFocus();
    paintTimers();
  }

  function confetti() {
    let c = '<div class="confetti">';
    for (let i = 0; i < 90; i++) {
      const col = QLS.COLORS[i % 7];
      c += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + col + ';animation-delay:' + (Math.random() * 3).toFixed(2) + 's;animation-duration:' + (3 + Math.random() * 3).toFixed(2) + 's;transform:rotate(' + Math.round(Math.random() * 360) + 'deg)"></i>';
    }
    return c + '</div>';
  }

  function paintTimers() {
    if (!G.cur && G.phase !== 'vote') return;
    const now = G.paused && G.cur ? G.cur.pausedAt : Date.now();
    stage.querySelectorAll('[data-timer]').forEach((el) => {
      const k = el.dataset.timer;
      let frac;
      if (k === 'phase') frac = G.phaseDur ? remaining() / G.phaseDur : 0;
      else { const L = G.cur && G.cur.levels[k]; frac = L && L.total ? Math.max(0, L.deadline - now) / L.total : 0; }
      el.style.width = (Math.max(0, Math.min(1, frac)) * 100).toFixed(1) + '%';
      el.parentElement.classList.toggle('hurry', frac < 0.3);
    });
    stage.querySelectorAll('[data-secs]').forEach((el) => {
      const L = G.cur && G.cur.levels[el.dataset.secs];
      if (L) el.textContent = Math.ceil(Math.max(0, L.deadline - now) / 1000);
    });
  }

  // ---------- Mando a distancia ----------
  let focusIndex = 0;
  function focusables() { return Array.from(stage.querySelectorAll('.focusable:not([disabled])')); }
  function applyFocus() {
    const f = focusables();
    if (!f.length) return;
    focusIndex = Math.max(0, Math.min(focusIndex, f.length - 1));
    f[focusIndex].focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', unlockAudio);
  stage.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    act(b.dataset.act);
  });
  function act(a) {
    if (a === 'start' || a === 'again') startGame();
    else if (a === 'full') { const d = document.documentElement; (d.requestFullscreen || d.webkitRequestFullscreen || function () {}).call(d); }
    else if (a === 'music') { A.setMusicOn(!A.musicOn); render(); }
    else if (a === 'resume') setPaused(false);
    else if (a === 'skip') { G.paused = false; endPhase(); }
    else if (a === 'end') toLobby();
  }
  // Teclas: flechas, OK/Enter, Atrás (Escape, Retroceso, Tizen 10009, webOS 461).
  const BACK = [27, 8, 10009, 461];
  document.addEventListener('keydown', (e) => {
    const k = e.keyCode;
    unlockAudio();
    const f = focusables();
    if (k === 37 || k === 38) { focusIndex = (focusIndex - 1 + f.length) % Math.max(1, f.length); applyFocus(); A.sfx('select'); e.preventDefault(); }
    else if (k === 39 || k === 40) { focusIndex = (focusIndex + 1) % Math.max(1, f.length); applyFocus(); A.sfx('select'); e.preventDefault(); }
    else if (k === 13 || k === 32) {
      A.sfx('select');
      const el = f[focusIndex];
      if (el) { act(el.dataset.act); e.preventDefault(); }
    } else if (BACK.includes(k)) {
      if (G.phase === 'lobby') return; // en la sala, Atrás sale como siempre
      e.preventDefault();
      if (G.phase === 'final') toLobby();
      else setPaused(!G.paused);
    }
  });
  // Botón Atrás del navegador/mando que navega en vez de mandar tecla: lo usamos como pausa.
  history.pushState({ qls: 1 }, '');
  addEventListener('popstate', () => {
    if (G.phase !== 'lobby') { history.pushState({ qls: 1 }, ''); if (G.phase === 'final') toLobby(); else setPaused(!G.paused); }
  });

  // ---------- Escala 1920x1080 ----------
  function fit() {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    frame.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
  }
  addEventListener('resize', fit); fit();

  QLS.wakeLock();
  openRoom();
  render();
  window.__qls = G; window.__qlsRender = render; // para pruebas
})();
