// Pantalla de la tele: lleva la partida (cinco rondas) y la muestra a 1920x1080.
(function () {
  const { LEVELS, LEVEL_ORDER, LETTERS, ROUNDS, OPT_COLORS, SHORT_CAT, esc } = QLS;
  const A = window.QLSAudio;
  const stage = document.getElementById('screen');
  const frame = document.getElementById('stage');
  const short = (c) => SHORT_CAT[c] || c;
  let lastPh = null, lastKey = '';

  // ---------- Sala ----------
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  function newCode() { let s = ''; for (let i = 0; i < 4; i++) s += ABC[Math.floor(Math.random() * ABC.length)]; return s; }
  let code = null;
  try { code = sessionStorage.getItem('qls-room'); } catch (e) {}
  if (!code) code = newCode();

  const G = {
    phase: 'lobby', players: [], round: 0, qIndex: 0, cur: null,
    paused: false, phaseEnd: 0, phaseDur: 0, pauseLeft: 0, onEnd: null, netError: false, ready: false,
    duel: null, board: null, ladder: null, ladderStart: null, champion: null, anyRight: false, swapInfo: null,
    kara: null, karaOn: true, ensayo: /[?&]ensayo=1/.test(location.search)
  };
  try { G.karaOn = localStorage.getItem('qls-kara') !== 'off'; } catch (e) {}
  // Orden de las rondas (el karaoke va entre el «¿Quién lo sabe?» y el duelo).
  // karaOn = «Pruebas físicas» (karaoke, estatuas y pulso de cirujano).
  const order = () => G.karaOn ? [1, 2, 6, 3, 8, 4, 9, 7, 5] : [1, 2, 3, 4, 7, 5];
  const after = (r) => { const o = order(); return o[o.indexOf(r) + 1] || 5; };
  const roundNo = () => Math.max(1, order().indexOf(G.round) + 1);

  // ---------- Canciones ----------
  function songPrefs() { try { return JSON.parse(localStorage.getItem('qls-songs') || '{}'); } catch (e) { return {}; } }
  function songOn(s) { const p = songPrefs(); return p[s.id] != null ? p[s.id] : !s.rev; }
  function toggleSong(id) {
    const p = songPrefs(), s = QLS_SONGS.list.find((x) => x.id === id); if (!s) return;
    p[id] = !songOn(s);
    try { localStorage.setItem('qls-songs', JSON.stringify(p)); } catch (e) {}
  }
  function pickSong(used) {
    const on = QLS_SONGS.list.filter(songOn);
    const pool = on.length ? on : QLS_SONGS.list.filter((x) => !x.rev);
    let h = [];
    try { h = JSON.parse(localStorage.getItem('qls-sung') || '[]'); } catch (e) {}
    let cand = pool.filter((x) => !used.includes(x.id) && !h.includes(x.id));
    if (!cand.length) { h = []; cand = pool.filter((x) => !used.includes(x.id)); }
    if (!cand.length) cand = pool;
    const s = cand[Math.floor(Math.random() * cand.length)];
    h.push(s.id); if (h.length >= pool.length) h = [s.id];
    try { localStorage.setItem('qls-sung', JSON.stringify(h)); } catch (e) {}
    return s.id;
  }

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
    const base = location.origin + location.pathname.replace(/index\.html$/, '');
    return base + '?s=' + code + (QLSNet.LOCAL ? '&local=1' : '');
  }

  // ---------- Banco de preguntas ----------
  const ALL_CATS = Array.from(new Set(QLS_QUESTIONS.map((q) => q.c)));
  const deck = {
    used: new Set(),
    history() { try { return JSON.parse(localStorage.getItem('qls-used') || '[]'); } catch (e) { return []; } },
    remember(id) {
      let h = this.history(); if (!h.includes(id)) h.push(id);
      if (h.length >= QLS_QUESTIONS.length) h = [id];
      try { localStorage.setItem('qls-used', JSON.stringify(h)); } catch (e) {}
    },
    available(cat) { return QLS_QUESTIONS.filter((q) => !this.used.has(q.id) && (!cat || q.c === cat)); },
    take(cat) {
      let pool = this.available(cat);
      if (!pool.length) pool = QLS_QUESTIONS.filter((q) => !cat || q.c === cat);
      const h = this.history();
      const fresh = pool.filter((q) => !h.includes(q.id));
      const from = fresh.length ? fresh : pool;
      const q = from[Math.floor(Math.random() * from.length)];
      this.used.add(q.id); this.remember(q.id);
      return q;
    },
    catsWith(n) {
      const c = {}; this.available().forEach((q) => { c[q.c] = (c[q.c] || 0) + 1; });
      return Object.keys(c).filter((k) => c[k] >= n);
    }
  };
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------- Jugadores ----------
  const byCid = (cid) => G.players.find((p) => p.cid === cid);
  const byId = (id) => G.players.find((p) => p.id === id);
  const online = () => G.players.filter((p) => p.online);
  const host = () => online()[0] || null;
  const mini = (p) => p && { id: p.id, name: p.name, color: p.color };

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
        if (G.ladder && G.ladder[p.id] == null) G.ladder[p.id] = 0;
        A.sfx('join');
      }
      render(); sync(); return;
    }
    const p = byCid(cid);
    if (!p) return;
    const D = G.duel, B = G.board, K = G.kara;
    if (m.t === 'answer' && G.phase === 'buzzAnswer') { if (G.buzz && p.id === G.buzz.buzzer && !G.paused) buzzJudge(m.choice); }
    else if (m.t === 'buzz') onBuzz(p);
    else if (m.t === 'senseReady') senseReady(p, m.ok);
    else if (m.t === 'mot') statMotion(p, Number(m.v) || 0);
    else if (m.t === 'ball') { if (G.pulso && G.phase === 'pulsoPlay') G.pulso.pos[p.id] = { x: +m.x || 0, y: +m.y || 0, in: !!m.in }; }
    else if (m.t === 'pulsoScore') pulsoScore(p, m);
    else if (m.t === 'answer') answer(p, m.choice);
    else if (m.t === 'vote') vote(p, m.target);
    else if (m.t === 'level' && G.phase === 'lobby' && LEVELS[m.level]) { p.level = m.level; render(); sync(); }
    else if (m.t === 'cmd' && p === host()) command(m.c);
    else if (m.t === 'duelPick' && G.phase === 'duelPick' && !G.paused && D && p.id === D.challenger) { G.onEnd = null; duelPicked(m.rival, m.cat); }
    else if (m.t === 'bet' && G.phase === 'duelBet' && !G.paused && D && p.id !== D.challenger && p.id !== D.rival && !D.bets[p.id]) {
      if ((m.on === D.challenger || m.on === D.rival) && [25, 50, 100].includes(m.amt)) {
        D.bets[p.id] = { on: m.on, amt: m.amt }; A.sfx('answer'); render(); sync();
        if (online().filter((x) => x.id !== D.challenger && x.id !== D.rival).every((x) => D.bets[x.id])) setTimeout(() => { if (G.phase === 'duelBet') endPhase(); }, 600);
      }
    }
    else if (m.t === 'cell' && G.phase === 'boardPick' && !G.paused && B && p.id === B.chooser) {
      const c = B.cells[m.i]; if (c && !c.used) { G.onEnd = null; A.sfx('select'); boardPicked(m.i); }
    }
    else if (m.t === 'swap' && G.phase === 'swapPick' && !G.paused && B && p.id === B.chooser) { G.onEnd = null; doSwap(m.target); }
    else if (K && p.id === K.singer) karaMessage(m);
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
    const music = { lobby: 'lobby', ensayo: 'lobby', karaPrep: 'vote', buzz: 'think', sensePrep: 'vote', statDance: 'party', pulsoPlay: 'think', pulsoCal: 'vote', vote: 'vote', question: 'think', duelPick: 'vote', duelBet: 'vote', boardPick: 'vote', swapPick: 'vote', scores: 'party', ladder: 'think' };
    if (phase === 'intro') { A.music(null); A.sfx('intro'); }
    else if (phase === 'reveal') { A.music(null); A.sfx('reveal'); A.sfx(G.anyRight ? 'right' : 'wrong'); }
    else if (phase === 'surprise' || phase === 'duelResult' || phase === 'swapDone') { A.music(null); A.sfx('intro'); }
    else if (phase === 'karaSing') A.music(null);
    else if (phase === 'buzzAnswer') { A.music(null); A.sfx('buzzer'); }
    else if (phase === 'buzzReveal') { A.music(null); A.sfx('reveal'); if (G.buzz && G.buzz.last && !G.buzz.last.nobody) A.sfx(G.buzz.last.correct ? 'right' : 'wrong'); }
    else if (phase === 'buzzWinner' || phase === 'statWinner') { A.music(null); A.sfx('win'); }
    else if (phase === 'statFreeze') { A.music(null); A.sfx('freeze'); }
    else if (phase === 'statResult' || phase === 'pulsoEnd') A.music(null);
    else if (phase === 'pulsoResult') { A.music(null); A.sfx('intro'); }
    else if (phase === 'karaResult') { A.music(null); A.sfx('reveal'); A.sfx(G.kara && G.kara.score >= 150 ? 'right' : 'wrong'); }
    else if (phase === 'final') { A.music(null); A.sfx('win'); setTimeout(() => { if (G.phase === 'final') A.music('party'); }, 3600); }
    else if (music[phase]) A.music(music[phase]);
  }
  function unlockAudio() {
    if (A.unlocked) return;
    A.init(); A.preload();
    setTimeout(() => { if (!['reveal', 'intro', 'surprise', 'duelResult', 'swapDone', 'final', 'karaSing', 'karaResult', 'buzzAnswer', 'buzzReveal', 'buzzWinner', 'statFreeze', 'statResult', 'statWinner', 'pulsoEnd', 'pulsoResult'].includes(G.phase)) soundFor(G.phase); render(); }, 60);
  }
  function endPhase() { const f = G.onEnd; G.onEnd = null; if (f) f(); }
  function remaining() { return G.paused ? G.pauseLeft : Math.max(0, G.phaseEnd - Date.now()); }
  function setPaused(v) {
    if (G.phase === 'lobby' || G.phase === 'final' || G.phase === 'ensayo' || G.paused === v) return;
    if (G.phase === 'karaSing') A.karaokeStop(); // al continuar, el cantante vuelve a empezar
    if (v) {
      G.pauseLeft = Math.max(0, G.phaseEnd - Date.now()); G.paused = true;
      if (G.cur) G.cur.pausedAt = Date.now();
    } else {
      G.paused = false; G.phaseEnd = Date.now() + G.pauseLeft;
      if (G.cur && G.cur.pausedAt) for (const l in G.cur.levels) G.cur.levels[l].deadline += Date.now() - G.cur.pausedAt;
      if (G.cur && G.cur.pausedAt && G.cur.open) for (const l in G.cur.open) G.cur.open[l] += Date.now() - G.cur.pausedAt;
      if (G.phase === 'karaSing') { G.onEnd = null; return karaStart(); }
      if (G.stat) G.stat.alive.forEach((id) => { G.stat.lastMove[id] = Date.now(); G.stat.warned[id] = false; });
    }
    focusIndex = 0; render(); sync();
  }
  let lastTick = 0;
  setInterval(() => {
    if (!G.paused && G.onEnd && G.phaseEnd && Date.now() >= G.phaseEnd) endPhase();
    if (!G.paused && G.phase === 'statDance') statIdleCheck();
    const r = Math.ceil(remaining() / 1000);
    if (G.phase === 'question' && !G.paused && r <= 5 && r > 0 && r !== lastTick) { lastTick = r; A.sfx('tick'); }
    paintTimers();
  }, 200);

  // ---------- Partida ----------
  function startGame() {
    G.players = G.players.filter((p) => p.online);
    if (!G.players.length) return;
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    deck.used = new Set();
    G.paused = false; G.cur = null; G.duel = null; G.board = null; G.ladder = null; G.champion = null; G.kara = null; G.buzz = null;
    startRound(order()[0]);
  }
  function toLobby() {
    G.paused = false; G.cur = null; G.round = 0; G.duel = null; G.board = null; G.ladder = null; G.kara = null; G.buzz = null;
    A.karaokeStop();
    G.players = G.players.filter((p) => p.online);
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    setPhase('lobby');
  }

  function startRound(r) {
    G.round = r; G.qIndex = 0; G.cur = null;
    if ((r === 3 || r === 8) && online().length < 2) return startRound(after(r));
    if (r === 3) G.duel = { n: 0, total: online().length >= 3 ? 2 : 1, done: [] };
    if (r === 4) setupBoard();
    if (r === 5) setupLadder();
    if (r === 7 && online().length < 2) return startRound(after(r));
    if (r === 8 || r === 9) G.sense = { kind: r, ready: {} };
    if (r === 8) G.stat = null;
    if (r === 9) G.pulso = null;
    if (r === 7) G.buzz = { alive: online().map((p) => p.id), out: [], q: 0, buzzer: null, last: null, winners: [], bonus: 0 };
    if (r === 6) G.kara = { done: [], used: [], take: 0, singer: null, song: null, results: [] };
    setPhase('intro', 7000, roundStep);
  }
  function roundStep() {
    const r = G.round;
    if (r === 1 || r === 2) {
      if (G.qIndex >= (r === 1 ? 8 : 6)) return roundEnd();
      prepare(deck.take(), null);
      if (r === 2 && online().length >= 2) setPhase('vote', 15000, askQuestion);
      else askQuestion();
    } else if (r === 3) duelNext();
    else if (r === 4) boardNext();
    else if (r === 6) karaNext();
    else if (r === 7) buzzNext();
    else if (r === 8 || r === 9) senseNext();
    else ladderNext();
  }
  function roundEnd() {
    G.cur = null;
    if (G.round === 5) return finish();
    const next = after(G.round);
    setPhase('scores', 8000, () => startRound(next));
  }
  function finish() {
    G.cur = null;
    const r = ranking();
    G.champion = r[0] ? r[0].id : null;
    setPhase('final');
  }

  // Prepara una pregunta: misma categoría, una por cada nivel en juego.
  function prepare(slot, ids, extra) {
    const parts = (ids ? G.players.filter((p) => ids.includes(p.id)) : online());
    const levels = {};
    for (const l of LEVEL_ORDER) {
      if (!parts.some((p) => p.level === l)) continue;
      const raw = slot[l], right = raw[1];
      let options = raw.slice(1);
      const vf = options.length === 2 && options.includes('Verdadero') && options.includes('Falso');
      options = vf ? ['Verdadero', 'Falso'] : shuffle(options);
      levels[l] = { text: raw[0], options, correct: options.indexOf(right), deadline: 0, total: 1 };
    }
    G.cur = Object.assign({ cat: slot.c, levels, parts: parts.map((p) => p.id), pausedAt: 0 }, extra || {});
    G.players.forEach((p) => { p.answer = null; p.answerAt = 0; p.vote = null; p.last = null; });
  }

  function askQuestion() {
    const now = Date.now();
    let max = 0;
    for (const l in G.cur.levels) {
      const t = LEVELS[l].time * 1000;
      Object.assign(G.cur.levels[l], { deadline: now + t, total: t });
      max = Math.max(max, t);
    }
    G.cur.start = now; lastTick = 0;
    setPhase('question', max + 300, endQuestion);
  }

  function levelFor(p) { return G.cur && G.cur.parts.includes(p.id) && G.cur.levels[p.level] ? p.level : null; }

  function answer(p, choice) {
    if (G.phase !== 'question' || G.paused || p.answer !== null) return;
    const l = levelFor(p); if (!l) return;
    const L = G.cur.levels[l];
    if (typeof choice !== 'number' || choice < 0 || choice >= L.options.length || Date.now() > L.deadline) return;
    p.answer = choice; p.answerAt = Date.now();
    A.sfx('answer');
    render(); sync(); checkAllDone();
  }

  function vote(p, target) {
    if (G.phase !== 'vote' || G.paused || p.vote) return;
    const t = G.players.find((x) => x.id === target && x !== p && x.online);
    if (!t) return;
    p.vote = t.id; A.sfx('answer');
    render(); sync(); checkAllDone();
  }

  function checkAllDone() {
    const on = online();
    if (!on.length) return;
    if (G.phase === 'question' && on.filter((p) => levelFor(p)).every((p) => p.answer !== null))
      setTimeout(() => { if (G.phase === 'question' && !G.paused) endPhase(); }, 600);
    if (G.phase === 'vote' && on.every((p) => p.vote))
      setTimeout(() => { if (G.phase === 'vote' && !G.paused) endPhase(); }, 600);
  }

  function endQuestion() {
    const r = G.round, right = new Set();
    for (const p of G.players) {
      const l = levelFor(p);
      const last = { correct: false, pts: 0, votePts: 0, choice: p.answer, level: l, vote: p.vote, voteOk: false, step: false, part: !!l };
      if (l && p.answer !== null && p.answer === G.cur.levels[l].correct) {
        const L = G.cur.levels[l];
        last.correct = true; right.add(p.id);
        if (r === 4) last.pts = G.cur.value * (G.cur.double ? 2 : 1);
        else if (r === 5) { last.step = true; G.ladder[p.id] = Math.min(10, (G.ladder[p.id] || 0) + 1); }
        else last.pts = 100 + Math.round(50 * Math.max(0, L.deadline - p.answerAt) / L.total);
        if (r === 3 && G.duel.stats[p.id]) { G.duel.stats[p.id].ok++; G.duel.stats[p.id].time += p.answerAt - G.cur.start; }
      }
      p.last = last;
    }
    if (r === 2) for (const p of G.players) if (p.vote && right.has(p.vote)) { p.last.voteOk = true; p.last.votePts = 75; }
    for (const p of G.players) p.score += p.last.pts + p.last.votePts;
    G.anyRight = right.size > 0;
    G.qIndex++;
    setPhase('reveal', r === 2 ? 8000 : 6500, afterReveal);
  }

  function afterReveal() {
    const r = G.round;
    if (r === 3) { G.duel.q++; return G.duel.q >= 3 ? duelResult() : duelQuestion(); }
    if (r === 4) {
      const ch = byId(G.board.chooser);
      if (G.cur.swap && ch && ch.last && ch.last.correct && online().some((p) => p !== ch)) return setPhase('swapPick', 15000, () => doSwap(null));
      return boardNext();
    }
    if (r === 5) return setPhase('ladder', 4500, ladderNext);
    roundStep();
  }

  // ---------- Ronda 3: el duelo ----------
  function duelNext() {
    const D = G.duel;
    if (D.n >= D.total || online().length < 2) return roundEnd();
    const on = online().sort((a, b) => a.score - b.score);
    const ch = on.find((p) => !D.done.includes(p.id)) || on[0];
    let cats = shuffle(deck.catsWith(3)).slice(0, 3);
    if (cats.length < 3) cats = cats.concat(shuffle(ALL_CATS.filter((c) => !cats.includes(c)))).slice(0, 3);
    Object.assign(D, { challenger: ch.id, rival: null, cat: null, cats, q: 0, bets: {}, stats: {}, winner: null });
    setPhase('duelPick', 25000, () => duelPicked(null, null));
  }
  function duelPicked(rivalId, cat) {
    const D = G.duel;
    const rivals = online().filter((p) => p.id !== D.challenger).sort((a, b) => b.score - a.score);
    if (!rivals.length) return roundEnd();
    const rv = rivals.find((p) => p.id === rivalId) || rivals[0];
    D.rival = rv.id; D.cat = D.cats.includes(cat) ? cat : D.cats[0];
    D.done.push(D.challenger, D.rival);
    D.stats = { [D.challenger]: { ok: 0, time: 0 }, [D.rival]: { ok: 0, time: 0 } };
    const bettors = online().filter((p) => p.id !== D.challenger && p.id !== D.rival);
    if (bettors.length) setPhase('duelBet', 15000, duelQuestion);
    else setPhase('duelBet', 5000, duelQuestion);
  }
  function duelQuestion() { const D = G.duel; prepare(deck.take(D.cat), [D.challenger, D.rival]); askQuestion(); }
  function duelResult() {
    const D = G.duel, a = D.stats[D.challenger], b = D.stats[D.rival];
    let win = null;
    if (a.ok !== b.ok) win = a.ok > b.ok ? D.challenger : D.rival;
    else if (a.ok > 0 && a.time !== b.time) win = a.time < b.time ? D.challenger : D.rival;
    D.winner = win; D.tieBreak = !!win && a.ok === b.ok;
    for (const id in D.bets) {
      const p = byId(id), bet = D.bets[id]; if (!p) continue;
      bet.delta = !win ? 0 : (bet.on === win ? bet.amt : -bet.amt);
      p.score = Math.max(0, p.score + bet.delta);
    }
    D.n++;
    setPhase('duelResult', 8000, duelNext);
  }

  // ---------- Ronda 4: el panel ----------
  function setupBoard() {
    let cats = shuffle(deck.catsWith(3)).slice(0, 4);
    if (cats.length < 4) cats = cats.concat(shuffle(ALL_CATS.filter((c) => !cats.includes(c)))).slice(0, 4);
    const cells = [];
    [100, 200, 300].forEach((v) => cats.forEach((c) => cells.push({ cat: c, value: v, used: false, surprise: null })));
    const idx = shuffle(cells.map((_, i) => i));
    cells[idx[0]].surprise = 'double'; cells[idx[1]].surprise = 'swap';
    G.board = { cats, cells, order: online().sort((a, b) => a.score - b.score).map((p) => p.id), turn: 0, chooser: null, cell: null };
  }
  function boardNext() {
    const B = G.board;
    if (!B.cells.some((c) => !c.used) || !online().length) return roundEnd();
    online().forEach((p) => { if (!B.order.includes(p.id)) B.order.push(p.id); });
    let id = null;
    for (let k = 0; k < B.order.length; k++) {
      const cand = B.order[B.turn % B.order.length]; B.turn++;
      if (byId(cand) && byId(cand).online) { id = cand; break; }
    }
    B.chooser = id || online()[0].id; B.cell = null;
    setPhase('boardPick', 20000, () => boardPicked(null));
  }
  function boardPicked(i) {
    const B = G.board;
    if (!B.cells[i] || B.cells[i].used) { const left = B.cells.map((c, k) => k).filter((k) => !B.cells[k].used); i = left[Math.floor(Math.random() * left.length)]; }
    const cell = B.cells[i]; cell.used = true; B.cell = i;
    const go = () => { prepare(deck.take(cell.cat), null, { value: cell.value, double: cell.surprise === 'double', swap: cell.surprise === 'swap' }); askQuestion(); };
    if (cell.surprise) setPhase('surprise', 4500, go); else go();
  }
  function doSwap(target) {
    const ch = byId(G.board.chooser), t = byId(target);
    if (ch && t && t !== ch && t.online) {
      G.swapInfo = { a: mini(ch), b: mini(t), aBefore: ch.score, bBefore: t.score };
      const s = ch.score; ch.score = t.score; t.score = s;
      setPhase('swapDone', 5000, boardNext);
    } else boardNext();
  }

  // ---------- Ronda del karaoke ----------
  // La tele pone el acompañamiento, la letra y las notas; el móvil del cantante escucha y puntúa.
  const LEAD = 1500; // margen para que el aviso de inicio llegue al móvil
  function karaNext() {
    const K = G.kara;
    A.karaokeStop();
    const next = online().filter((p) => !K.done.includes(p.id)).sort((a, b) => a.score - b.score)[0];
    if (!next) return roundEnd();
    K.done.push(next.id);
    Object.assign(K, { singer: next.id, song: pickSong(K.used), ready: false, nomic: false, score: null, pct: null, trail: [], t0: 0 });
    K.used.push(K.song);
    const sg = QLS_SONGS.get(K.song);
    K.sampleUntil = sg.sp ? Date.now() + 22000 : 0; // muestra de Spotify antes de cantar
    setPhase('karaPrep', sg.sp ? 40000 : 25000, karaStart);
  }
  function karaStart() {
    const K = G.kara, s = QLS_SONGS.get(K.song), p = byId(K.singer);
    if (!p || !p.online) return karaNext();
    K.take++; K.trail = []; K.score = null; K.t0 = Date.now() + LEAD;
    const ms = (s.countIn * s.spb + s.dur) * 1000;
    A.karaoke(s, performance.now() + LEAD);
    setPhase('karaSing', LEAD + ms + 5000, karaFinish);
  }
  function karaFinish() {
    const K = G.kara, p = byId(K.singer);
    A.karaokeStop();
    if (K.score == null) { K.score = 0; K.pct = 0; }
    if (p) p.score += K.score;
    K.results.push({ id: K.singer, song: K.song, score: K.score });
    setPhase('karaResult', 7000, karaNext);
  }
  function karaMessage(m) {
    const K = G.kara;
    if (m.t === 'karaReady' && G.phase === 'karaPrep' && !G.paused) {
      G.onEnd = null;
      if (m.ok && Date.now() < K.sampleUntil) { K.ready = true; G.onEnd = karaStart; G.phaseEnd = K.sampleUntil; G.phaseDur = K.sampleUntil - Date.now(); render(); sync(); }
      else if (m.ok) { K.ready = true; karaStart(); }
      else { K.nomic = true; karaFinish(); }
    } else if (m.t === 'pitch' && G.phase === 'karaSing' && m.take === K.take) {
      K.trail.push({ s: Number(m.s) || 0, m: typeof m.m === 'number' && m.m > 0 ? m.m : null });
      if (K.trail.length > 120) K.trail.shift();
    } else if (m.t === 'karaScore' && G.phase === 'karaSing' && m.take === K.take && K.score == null) {
      K.score = Math.max(0, Math.min(300, Math.round(Number(m.score) || 0)));
      K.pct = Math.max(0, Math.min(1, Number(m.pct) || 0));
      setTimeout(() => { if (G.phase === 'karaSing' && !G.paused) endPhase(); }, 900);
    }
  }

  // ---------- Ronda del botón rojo ----------
  // Una pregunta por nivel; el pulsador se abre antes para los niveles más fáciles.
  const BUZZ_GAP = 2000, BUZZ_READY = 1500;
  const aliveP = () => G.buzz.alive.map(byId).filter((p) => p && p.online);
  function buzzNext() {
    const Z = G.buzz;
    Z.alive = aliveP().map((p) => p.id);
    if (Z.alive.length <= 1 || Z.q >= 15) return buzzEnd();
    Z.q++; G.qIndex = Z.q;
    prepare(deck.take(), Z.alive);
    buzzOpen();
  }
  function buzzOpen() {
    const Z = G.buzz, now = Date.now();
    const ls = LEVEL_ORDER.filter((l) => G.cur.levels[l] && aliveP().some((p) => p.level === l));
    G.cur.open = {};
    ls.forEach((l, k) => { G.cur.open[l] = now + BUZZ_READY + k * BUZZ_GAP; });
    Z.buzzer = null; G.cur.opened = {};
    setPhase('buzz', BUZZ_READY + (ls.length - 1) * BUZZ_GAP + 12000, buzzNobody);
  }
  function onBuzz(p) {
    const Z = G.buzz;
    if (G.phase !== 'buzz' || G.paused || !Z || !Z.alive.includes(p.id)) return;
    const at = G.cur.open && G.cur.open[p.level];
    if (!at || Date.now() < at) return;
    G.onEnd = null; Z.buzzer = p.id; p.answer = null;
    setPhase('buzzAnswer', 8000, () => buzzJudge(null));
  }
  function buzzJudge(choice) {
    const Z = G.buzz, p = byId(Z.buzzer);
    G.onEnd = null;
    if (!p) return buzzNext();
    const L = G.cur.levels[p.level];
    const ok = typeof choice === 'number' && choice === L.correct;
    Z.last = { id: p.id, level: p.level, choice: typeof choice === 'number' ? choice : null, correct: ok };
    if (ok) p.score += 100;
    else { Z.alive = Z.alive.filter((id) => id !== p.id); Z.out.push(p.id); }
    G.anyRight = ok;
    const rebound = !ok && aliveP().length > 1 && aliveP().some((x) => G.cur.levels[x.level]);
    setPhase('buzzReveal', 5000, rebound ? buzzOpen : buzzNext);
  }
  function buzzNobody() {
    G.buzz.last = { nobody: true }; G.buzz.buzzer = null; G.anyRight = false;
    setPhase('buzzReveal', 5500, buzzNext);
  }
  function buzzEnd() {
    const Z = G.buzz, w = aliveP();
    Z.bonus = w.length === 1 ? 300 : w.length ? 150 : 0;
    w.forEach((p) => { p.score += Z.bonus; });
    Z.winners = w.map((p) => p.id); G.cur = null;
    setPhase('buzzWinner', 8000, roundEnd);
  }

  // ---------- Pruebas con el sensor del móvil: preparación común ----------
  function senseNext() { setPhase('sensePrep', 20000, senseGo); }
  function senseReady(p, ok) {
    if (G.phase !== 'sensePrep' || !G.sense) return;
    G.sense.ready[p.id] = ok ? 'ok' : 'no';
    render(); sync();
    if (online().every((x) => G.sense.ready[x.id])) setTimeout(() => { if (G.phase === 'sensePrep' && !G.paused) endPhase(); }, 800);
  }
  function senseGo() {
    G.onEnd = null;
    const ready = online().filter((p) => G.sense.ready[p.id] === 'ok').map((p) => p.id);
    if (G.sense.kind === 8) statStart(ready); else pulsoStart(ready);
  }

  // ---------- Las estatuas ----------
  // El móvil envía cada 0,1 s cuánto se ha movido (aceleración sin gravedad, en m/s²).
  const DANCE_T = 1.2, FREEZE_T = 1.6, IDLE_WARN = 2000, IDLE_OUT = 3000, FREEZE_HOLD = 3000;
  function statStart(ready) {
    G.stat = { alive: ready.slice(), out: [], stop: 0, margin: 1000, freezeAt: 0, lastMove: {}, warned: {}, pend: [], flash: null, winners: [], bonus: 0, why: {} };
    online().forEach((p) => { if (!ready.includes(p.id)) { G.stat.out.push(p.id); G.stat.why[p.id] = 'sin sensor'; } });
    statDance();
  }
  const statAlive = () => G.stat.alive.map(byId).filter((p) => p && p.online);
  function statDance() {
    const S = G.stat;
    S.alive = statAlive().map((p) => p.id);
    if (S.alive.length <= 1 || S.stop >= 8) return statEnd();
    const now = Date.now();
    S.alive.forEach((id) => { S.lastMove[id] = now; S.warned[id] = false; });
    S.pend = [];
    setPhase('statDance', 4000 + Math.random() * 5000, statFreeze);
  }
  function statFreeze() {
    const S = G.stat;
    S.stop++; S.freezeAt = Date.now(); S.margin = Math.max(600, 1000 - 100 * (S.stop - 1)); S.pend = [];
    setPhase('statFreeze', S.margin + FREEZE_HOLD, statJudge);
  }
  function statMotion(p, v) {
    const S = G.stat;
    if (!S || G.paused || !S.alive.includes(p.id)) return;
    const now = Date.now();
    if (G.phase === 'statDance' && v > DANCE_T) { S.lastMove[p.id] = now; S.warned[p.id] = false; }
    if (G.phase === 'statFreeze' && now - S.freezeAt > S.margin && v > FREEZE_T && !S.pend.includes(p.id)) { S.pend.push(p.id); render(); }
  }
  function statOut(ids, why) {
    const S = G.stat;
    ids.forEach((id) => { S.alive = S.alive.filter((x) => x !== id); S.out.push(id); S.why[id] = why; });
  }
  function statIdleCheck() {
    const S = G.stat; if (!S) return;
    const now = Date.now();
    for (const p of statAlive()) {
      const idle = now - (S.lastMove[p.id] || now);
      if (idle > IDLE_WARN && !S.warned[p.id]) { S.warned[p.id] = true; if (p.cid) room.send(p.cid, { t: 'warn' }); }
      if (idle > IDLE_OUT && statAlive().length > 1) {
        statOut([p.id], 'dejó de bailar');
        S.flash = { name: p.name, color: p.color, text: 'ha dejado de bailar', until: now + 2500 };
        A.sfx('wrong'); render(); sync();
        if (statAlive().length <= 1) { G.onEnd = null; return statEnd(); }
      }
    }
  }
  function statJudge() {
    const S = G.stat;
    let moved = S.pend.filter((id) => S.alive.includes(id));
    if (moved.length && moved.length >= S.alive.length) { S.lastAllMoved = true; moved = []; } else S.lastAllMoved = false;
    statOut(moved, 'se movió');
    S.lastMoved = moved;
    setPhase('statResult', 3000, statDance);
  }
  function statEnd() {
    const S = G.stat, w = statAlive();
    S.bonus = w.length === 1 ? 300 : w.length ? 150 : 0;
    w.forEach((p) => { p.score += S.bonus; });
    S.winners = w.map((p) => p.id);
    setPhase('statWinner', 8000, roundEnd);
  }

  // ---------- Pulso de cirujano ----------
  const PULSO_MS = 30000;
  function pulsoStart(ready) {
    G.pulso = { players: ready.slice(), pos: {}, scores: {}, quakes: 0 };
    if (!ready.length) return roundEnd();
    setPhase('pulsoCal', 4000, () => {
      setPhase('pulsoPlay', PULSO_MS, () => setPhase('pulsoEnd', 2500, pulsoResult));
      pulsoQuake();
    });
  }
  function pulsoQuake() {
    const delay = 3000 + Math.random() * 3000;
    setTimeout(() => {
      if (G.phase !== 'pulsoPlay') return;
      if (!G.paused && remaining() > 1500) {
        const ang = Math.random() * Math.PI * 2, f = 0.9 + Math.random() * 0.5;
        const q = { t: 'quake', x: Math.cos(ang) * f, y: Math.sin(ang) * f };
        G.pulso.quakes++; G.pulso.shake = Date.now();
        A.sfx('quake');
        online().forEach((p) => { if (p.cid && G.pulso.players.includes(p.id)) room.send(p.cid, q); });
      }
      pulsoQuake();
    }, delay);
  }
  function pulsoScore(p, m) {
    const P = G.pulso;
    if (!P || !P.players.includes(p.id) || P.scores[p.id] || !['pulsoPlay', 'pulsoEnd'].includes(G.phase)) return;
    P.scores[p.id] = { score: Math.max(0, Math.min(300, Math.round(+m.score || 0))), pct: Math.max(0, Math.min(1, +m.pct || 0)) };
    if (G.phase === 'pulsoEnd' && P.players.every((id) => P.scores[id] || !(byId(id) || {}).online)) { G.onEnd = null; pulsoResult(); }
  }
  function pulsoResult() {
    const P = G.pulso;
    P.players.forEach((id) => { const p = byId(id), r = P.scores[id]; if (p && r) p.score += r.score; });
    setPhase('pulsoResult', 9000, roundEnd);
  }

  // ---------- Modo ensayo: escuchar cada canción con la melodía guía ----------
  let ensayoFocus = 0;
  function ensayoPlay(id) {
    const s = QLS_SONGS.get(id); if (!s) return;
    ensayoFocus = focusIndex; G.ensayoSp = null; spotify();
    A.preload().then(() => {
      G.kara = { singer: null, song: id, take: 1, trail: [], t0: Date.now() + 600, guide: true };
      A.karaoke(s, performance.now() + 600, { guide: true });
      setPhase('karaSing', 600 + (s.countIn * s.spb + s.dur) * 1000 + 2000, ensayoBack);
    });
  }
  function ensayoBack() { A.karaokeStop(); G.onEnd = null; setPhase('ensayo'); focusIndex = ensayoFocus; applyFocus(); }

  // ---------- Ronda 5: la final ----------
  function setupLadder() {
    const max = Math.max(0, ...online().map((p) => p.score));
    G.ladder = {};
    G.players.forEach((p) => { G.ladder[p.id] = max > 0 ? Math.round(3 * p.score / max) : 0; });
    G.ladderStart = Object.assign({}, G.ladder);
  }
  function ladderNext() {
    if (online().some((p) => G.ladder[p.id] >= 10) || G.qIndex >= 15) return finish();
    if (G.qIndex === 0 && G.phase === 'intro') return setPhase('ladder', 6000, ladderNext);
    prepare(deck.take(), null); askQuestion();
  }

  // ---------- Lo que ve cada móvil ----------
  function ranking() {
    const L = G.ladder;
    return G.players.slice()
      .sort((a, b) => (L ? (L[b.id] || 0) - (L[a.id] || 0) : 0) || b.score - a.score)
      .map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, online: p.online, step: L ? L[p.id] || 0 : null }));
  }

  function view(p) {
    const D = G.duel, B = G.board;
    const v = {
      t: 'state', phase: G.phase, round: G.round, paused: G.paused, code,
      isHost: p === host(), me: { id: p.id, name: p.name, color: p.color, level: p.level, score: p.score, step: G.ladder ? G.ladder[p.id] || 0 : null },
      players: G.players.map((x) => ({ id: x.id, name: x.name, color: x.color, online: x.online, score: x.score }))
    };
    v.roundNo = roundNo(); v.roundsTotal = order().length;
    if (G.sense && (G.round === 8 || G.round === 9)) {
      v.sense = { kind: G.sense.kind, ready: G.sense.ready[p.id] || null, remain: remaining() };
      const S = G.stat, P = G.pulso;
      if (S && G.round === 8) v.stat = { alive: S.alive.includes(p.id), why: S.why[p.id] || null, stop: S.stop, winners: S.winners.map((id) => mini(byId(id))), bonus: S.bonus, moved: (S.lastMoved || []).map((id) => (byId(id) || {}).name) };
      if (P && G.round === 9) v.pulso = { playing: P.players.includes(p.id), remain: remaining(), res: P.scores[p.id] || null };
    }
    const Z = G.buzz;
    if (Z && G.round === 7) {
      const bz = byId(Z.buzzer);
      v.bz = { alive: Z.alive.includes(p.id), level: p.level, buzzer: mini(bz), isBuzzer: p.id === Z.buzzer, remain: remaining() };
      if (G.cur && G.cur.open && G.cur.open[p.level]) v.bz.openIn = G.paused ? null : G.cur.open[p.level] - Date.now();
      if (G.phase === 'buzzAnswer' && p.id === Z.buzzer && G.cur) v.bz.n = G.cur.levels[p.level].options.length;
      if (G.phase === 'buzzReveal' && Z.last) { const lp = byId(Z.last.id); v.bz.last = Object.assign({}, Z.last, { name: lp ? lp.name : '' }); }
      if (G.phase === 'buzzWinner') { v.bz.winners = Z.winners.map((id) => mini(byId(id))); v.bz.bonus = Z.bonus; }
    }
    if (G.phase === 'intro') { v.roundName = ROUNDS[G.round].name; v.rule = ROUNDS[G.round].rule; }
    const K = G.kara;
    if (K && G.round === 6 && K.singer) {
      const sg = QLS_SONGS.get(K.song);
      v.kara = { singer: mini(byId(K.singer)), isSinger: p.id === K.singer, song: K.song, title: sg.t, take: K.take, remain: remaining(),
        startIn: G.phase === 'karaSing' && !G.paused ? K.t0 - Date.now() : null, score: K.score, pct: K.pct, nomic: K.nomic };
    }
    const l = levelFor(p);
    if ((G.phase === 'question' || G.phase === 'reveal') && G.cur) {
      v.cat = G.cur.cat;
      if (l) {
        const L = G.cur.levels[l];
        v.q = { n: L.options.length, level: l, choice: p.answer,
          remain: G.paused ? Math.max(0, L.deadline - G.cur.pausedAt) : Math.max(0, L.deadline - Date.now()), total: L.total };
        if (G.phase === 'reveal') { v.q.correct = L.correct; v.q.correctText = L.options[L.correct]; }
      }
    }
    if (G.phase === 'vote' && G.cur) {
      v.cat = G.cur.cat;
      v.vote = { chosen: p.vote, remain: remaining(), options: online().filter((x) => x !== p).map(mini) };
    }
    if (G.phase === 'reveal' && p.last) {
      const t = p.last.vote && byId(p.last.vote);
      v.result = Object.assign({}, p.last, { voteName: t ? t.name : null });
    }
    if (D && G.round === 3 && D.challenger) {
      v.duel = { a: mini(byId(D.challenger)), b: mini(byId(D.rival)), cat: D.cat, bet: D.bets[p.id] || null,
        isDuelist: p.id === D.challenger || p.id === D.rival, remain: remaining() };
      if (G.phase === 'duelPick') {
        v.duel.isChallenger = p.id === D.challenger;
        v.duel.rivals = online().filter((x) => x.id !== D.challenger).map(mini);
        v.duel.cats = D.cats;
      }
      if (G.phase === 'duelResult') {
        const w = byId(D.winner);
        Object.assign(v.duel, { okA: D.stats[D.challenger].ok, okB: D.stats[D.rival].ok, winner: w ? w.name : null });
      }
    }
    if (B && G.round === 4) {
      const ch = byId(B.chooser);
      v.board = { chooser: mini(ch), isChooser: p.id === B.chooser, remain: remaining(),
        cells: B.cells.map((c, i) => ({ i, cat: short(c.cat), value: c.value, used: c.used })), cats: B.cats.map(short) };
      if (B.cell != null) { const c = B.cells[B.cell]; v.board.cell = { cat: c.cat, value: c.value, surprise: c.surprise }; }
      if (G.phase === 'swapPick') v.board.swapOptions = online().filter((x) => x.id !== B.chooser).map((x) => Object.assign(mini(x), { score: x.score }));
      if (G.phase === 'swapDone') v.swapInfo = G.swapInfo;
    }
    if (G.phase === 'scores' || G.phase === 'final' || G.phase === 'ladder') v.ranking = ranking();
    if (G.phase === 'final') v.champion = G.champion;
    return v;
  }

  function sync() { for (const p of G.players) if (p.online && p.cid) room.send(p.cid, view(p)); }
  setInterval(() => { if (G.onEnd) sync(); }, 3000);

  // ---------- Dibujo ----------
  function atriles(mode) {
    const ps = G.players.filter((p) => p.online || G.phase !== 'lobby');
    if (!ps.length) return '<div class="atriles empty">Aún no hay concursantes. Escanea el código con el móvil para entrar.</div>';
    const D = G.duel, B = G.board;
    return '<div class="atriles">' + ps.map((p) => {
      let status = '', dim = false;
      const inQ = G.cur && G.cur.parts.includes(p.id);
      if (mode === 'question') {
        if (!inQ) { dim = true; status = D && D.bets[p.id] ? '<span>Apuesta ' + D.bets[p.id].amt + '</span>' : '<span>Mirando</span>'; }
        else status = p.answer !== null ? '<b class="ok">Respondido</b>' : '<span>Pensando…</span>';
      } else if (mode === 'vote') status = p.vote ? '<b class="ok">Ha votado</b>' : '<span>Votando…</span>';
      else if (mode === 'duelBet') {
        if (p.id === D.challenger || p.id === D.rival) status = '<b class="gold">En duelo</b>';
        else status = D.bets[p.id] ? '<b class="ok">Ha apostado</b>' : '<span>Apostando…</span>';
      } else if (mode === 'reveal' && p.last) {
        if (!p.last.part) { dim = true; status = '<span>Mirando</span>'; }
        else if (G.round === 5) status = p.last.correct ? '<b class="ok">¡Sube!</b>' : '<b class="bad">' + (p.last.choice === null ? 'Sin respuesta' : 'Falla') + '</b>';
        else status = p.last.correct ? '<b class="ok">+' + p.last.pts + '</b>' : '<b class="bad">' + (p.last.choice === null ? 'Sin respuesta' : 'Falla') + '</b>';
        if (G.round === 2 && p.last.vote) {
          const t = byId(p.last.vote);
          status += '<small class="' + (p.last.voteOk ? 'ok' : 'bad') + '">Votó a ' + esc(t ? t.name : '?') + (p.last.voteOk ? ' · +75' : '') + '</small>';
        }
      } else if (mode === 'lobby') status = '<span class="lvl" style="--lc:' + LEVELS[p.level].color + '">' + LEVELS[p.level].name + '</span>';
      else if (mode === 'boardPick' && B && p.id === B.chooser) status = '<b class="gold">Elige casilla</b>';
      else if ((G.round === 8 || G.round === 9) && mode === 'sensePrep' && G.sense) {
        const r = G.sense.ready[p.id];
        status = r === 'ok' ? '<b class="ok">Listo</b>' : r === 'no' ? '<b class="bad">Sin sensor</b>' : '<span>Preparando…</span>';
      }
      else if (G.round === 8 && G.stat && mode.startsWith('stat')) {
        const S = G.stat;
        if (S.out.includes(p.id)) { dim = true; status = '<b class="bad">' + (S.why[p.id] === 'sin sensor' ? 'Sin sensor' : 'Eliminado') + '</b>'; }
        else if (mode === 'statFreeze' && S.pend.includes(p.id)) status = '<b class="bad">¡Se ha movido!</b>';
        else if (mode === 'statWinner') status = '<b class="ok">+' + S.bonus + '</b>';
        else status = '<b class="ok">En pie</b>';
      }
      else if (G.round === 7 && G.buzz && ['buzz', 'buzzAnswer', 'buzzReveal', 'buzzWinner'].includes(mode)) {
        const Z = G.buzz;
        if (Z.out.includes(p.id)) { dim = true; status = '<b class="bad">Eliminado</b>'; }
        else if (p.id === Z.buzzer && mode === 'buzzAnswer') status = '<b class="gold">Responde</b>';
        else if (mode === 'buzzWinner') status = Z.winners.includes(p.id) ? '<b class="ok">+' + Z.bonus + '</b>' : '';
        else status = '<span>' + (LEVELS[p.level] ? LEVELS[p.level].name : '') + '</span>';
      }
      else if (mode === 'karaPrep' && G.kara) {
        const r = G.kara.results.find((x) => x.id === p.id);
        status = p.id === G.kara.singer ? '<b class="gold">Al micro</b>' : r ? '<b class="ok">+' + r.score + '</b>' : '<span>Espera turno</span>';
      }
      const isHost = p === host() ? '<i class="crown">Anfitrión</i>' : '';
      const steps = G.ladder ? '<div class="mini-ladder">' + Array.from({ length: 10 }, (_, k) => '<i' + (k < (G.ladder[p.id] || 0) ? ' class="on"' : '') + '></i>').join('') + '</div>' : '';
      return '<div class="atril' + (p.online ? '' : ' off') + (dim ? ' dim' : '') + '" style="--pc:' + p.color + '">' + isHost +
        '<div class="atril-name">' + esc(p.name) + '</div>' +
        (mode === 'lobby' ? '' : '<div class="atril-score">' + (G.ladder ? (G.ladder[p.id] || 0) + '<small>/10</small>' : p.score) + '</div>') + steps +
        '<div class="atril-status">' + status + '</div></div>';
    }).join('') + '</div>';
  }

  function topbar() {
    const R = ROUNDS[G.round];
    let info = '';
    if (G.round === 1 || G.round === 2) info = 'Pregunta ' + Math.min(G.qIndex + (G.phase === 'reveal' ? 0 : 1), G.round === 1 ? 8 : 6) + ' de ' + (G.round === 1 ? 8 : 6);
    else if (G.round === 3 && G.duel) info = 'Duelo ' + Math.min(G.duel.n + (G.phase === 'duelResult' ? 0 : 1), G.duel.total) + ' de ' + G.duel.total + (G.phase === 'question' || G.phase === 'reveal' ? ' · Pregunta ' + Math.min(G.duel.q + 1, 3) + ' de 3' : '');
    else if (G.round === 4 && G.board) info = 'Quedan ' + G.board.cells.filter((c) => !c.used).length + ' casillas';
    else if (G.round === 5) info = 'Pregunta ' + Math.max(1, G.qIndex + (G.phase === 'question' ? 1 : 0));
    else if (G.round === 8 && G.stat) info = 'Quedan ' + G.stat.alive.length + ' · Parada ' + Math.max(1, G.stat.stop);
    else if (G.round === 7 && G.buzz) info = 'Quedan ' + G.buzz.alive.length + ' · Pregunta ' + Math.max(1, G.buzz.q);
    else if (G.round === 6 && G.kara) info = 'Cantante ' + G.kara.done.length + ' de ' + (G.kara.done.length + online().filter((p) => !G.kara.done.includes(p.id)).length);
    if (G.ensayo) return '<header class="topbar"><div class="brand">¿Quién lo sabe?</div><div class="round">Ensayo de canciones</div></header>';
    return '<header class="topbar"><div class="brand">¿Quién lo sabe?</div><div class="round">Ronda ' + roundNo() + ' · ' + R.name +
      (info ? ' <span>' + info + '</span>' : '') + '</div></header>';
  }

  function qrSvg(text) { const qr = qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createSvgTag({ cellSize: 10, margin: 2, scalable: true }); }
  function buttons(list) {
    return '<div class="tv-buttons">' + list.map((b) => '<button class="focusable' + (b.primary ? ' primary' : '') + '" data-act="' + b.act + '"' + (b.disabled ? ' disabled' : '') + '>' + b.label + '</button>').join('') + '</div>';
  }
  const nameTag = (p) => p ? '<span class="tag" style="--pc:' + p.color + '">' + esc(p.name) + '</span>' : '';
  const timerBar = () => '<div class="bar big"><i data-timer="phase"></i></div>';

  function renderQuestion(ph) {
    const ls = Object.keys(G.cur.levels);
    let chip = esc(G.cur.cat);
    if (G.round === 4) chip += ' · ' + G.cur.value + (G.cur.double ? ' × 2' : '');
    if (G.round === 3) chip = esc(G.duel && byId(G.duel.challenger) ? byId(G.duel.challenger).name : '') + ' vs ' + esc(G.duel && byId(G.duel.rival) ? byId(G.duel.rival).name : '') + ' · ' + esc(G.cur.cat);
    return topbar() + '<div class="cat-chip' + (G.cur.double ? ' hot' : '') + '">' + chip + '</div><div class="panels n' + ls.length + '">' + ls.map((l) => {
      const L = G.cur.levels[l];
      return '<article class="panel" style="--lc:' + LEVELS[l].color + '"><div class="panel-head"><span class="lvl">' + LEVELS[l].name + '</span>' +
        (ph === 'question' ? '<span class="secs" data-secs="' + l + '"></span>' : '') + '</div>' +
        '<h2 class="qtext">' + esc(L.text) + '</h2><ul class="opts">' + L.options.map((o, i) => {
          const st = ph === 'reveal' ? (i === L.correct ? ' right' : ' wrong') : '';
          return '<li class="opt' + st + '" style="--oc:' + OPT_COLORS[i] + '"><b>' + LETTERS[i] + '</b><span>' + esc(o) + '</span></li>';
        }).join('') + '</ul>' + (ph === 'question' ? '<div class="bar"><i data-timer="' + l + '"></i></div>' : '') + '</article>';
    }).join('') + '</div>' + atriles(ph);
  }

  function renderBuzz(ph) {
    const Z = G.buzz, ls = Object.keys(G.cur.levels), bz = byId(Z.buzzer), last = Z.last || {};
    let banner = '';
    if (ph === 'buzzAnswer' && bz) banner = '<div class="buzz-banner" style="--pc:' + bz.color + '">Responde <b>' + esc(bz.name) + '</b></div>';
    if (ph === 'buzzReveal') {
      const lp = byId(last.id);
      banner = last.nobody ? '<div class="buzz-banner">Nadie ha pulsado</div>' :
        '<div class="buzz-banner ' + (last.correct ? 'ok' : 'bad') + '" style="--pc:' + (lp ? lp.color : '#fff') + '"><b>' + esc(lp ? lp.name : '') + '</b> ' + (last.correct ? 'acierta · +100' : (last.choice === null ? 'no responde' : 'falla') + ' · eliminado') + '</div>';
    }
    return topbar() + '<div class="cat-chip">' + esc(G.cur.cat) + '</div><div class="panels n' + ls.length + ' buzzp">' + ls.map((l) => {
      const L = G.cur.levels[l];
      const active = ph === 'buzzAnswer' ? (bz && bz.level === l) : ph === 'buzzReveal' && !last.nobody ? last.level === l : true;
      const showRight = ph === 'buzzReveal' && (last.nobody || (last.correct && last.level === l));
      return '<article class="panel' + (active ? '' : ' faded') + '" style="--lc:' + LEVELS[l].color + '"><div class="panel-head"><span class="lvl">' + LEVELS[l].name + '</span>' +
        (ph === 'buzz' ? '<span class="lock" data-open="' + l + '"></span>' : '') + '</div>' +
        '<h2 class="qtext">' + esc(L.text) + '</h2><ul class="opts">' + L.options.map((o, i) => {
          let st = '';
          if (showRight) st = i === L.correct ? ' right' : ' wrong';
          else if (ph === 'buzzReveal' && last.level === l && last.choice === i) st = ' picked-bad';
          return '<li class="opt' + st + '" style="--oc:' + OPT_COLORS[i] + '"><b>' + LETTERS[i] + '</b><span>' + esc(o) + '</span></li>';
        }).join('') + '</ul></article>';
    }).join('') + '</div>' + banner + '<div class="buzz-timer">' + (ph !== 'buzzReveal' ? timerBar() : '') + '</div>' + atriles(ph);
  }

  function render() {
    let h = '';
    const ph = G.phase, D = G.duel, B = G.board;
    if (ph === 'lobby') {
      const url = joinUrl(), n = online().length;
      h = '<div class="lobby"><section class="lobby-left"><h1 class="logo">¿Quién lo sabe?</h1>' +
        '<p class="tagline">El concurso de casa. La tele hace de plató y cada móvil es un pulsador.</p>' +
        '<ol class="steps"><li><span>Escanea el código con el móvil.</span></li><li><span>Elige nombre, color y nivel.</span></li><li><span>El anfitrión pulsa <b>Empezar</b>.</span></li></ol>' +
        buttons([{ act: 'start', label: n ? 'Empezar partida (' + n + ')' : 'Esperando concursantes', primary: true, disabled: !n }, { act: 'kara', label: 'Pruebas físicas: ' + (G.karaOn ? 'sí' : 'no') }, { act: 'music', label: 'Música: ' + (A.musicOn ? 'sí' : 'no') }, { act: 'full', label: 'Pantalla completa' }]) +
        '</section><section class="lobby-right"><div class="qr">' + (G.ready ? qrSvg(url) : '<div class="qr-wait">Preparando la sala…</div>') + '</div>' +
        '<div class="code">Código <b>' + code + '</b></div>' +
        (A.unlocked ? '' : '<div class="sound-hint">Pulsa OK en el mando para activar el sonido</div>') +
        '<div class="url">' + esc(url.replace(/^https?:\/\//, '').replace(/\?.*$/, '')) + '</div></section></div>' + atriles('lobby');
    } else if (ph === 'intro') {
      const R = ROUNDS[G.round];
      h = '<div class="intro"><div class="intro-n">Ronda ' + roundNo() + ' de ' + order().length + '</div><h1>' + R.name + '</h1><p>' + R.rule + '</p></div>' + atriles('intro');
    } else if (ph === 'vote') {
      h = topbar() + '<div class="center-stage"><div class="cat-label">Categoría</div><div class="cat-big">' + esc(G.cur.cat) + '</div>' +
        '<p>¿Quién crees que acertará? Vota en secreto en tu móvil.</p>' + timerBar() + '</div>' + atriles('vote');
    } else if (ph === 'question' || ph === 'reveal') {
      h = renderQuestion(ph);
    } else if (ph === 'duelPick') {
      const ch = byId(D.challenger);
      h = topbar() + '<div class="center-stage"><div class="cat-label">El último del marcador lanza el reto</div><div class="cat-big" style="color:' + ch.color + '">' + esc(ch.name) + '</div>' +
        '<p>Elige en su móvil a qué rival desafía y en qué categoría.</p><div class="chips">' + D.cats.map((c) => '<span>' + esc(c) + '</span>').join('') + '</div>' + timerBar() + '</div>' + atriles('duelPick');
    } else if (ph === 'duelBet') {
      const a = byId(D.challenger), b = byId(D.rival);
      h = topbar() + '<div class="versus"><div class="vs-card" style="--pc:' + a.color + '"><span>Retador</span><b>' + esc(a.name) + '</b></div>' +
        '<div class="vs">VS</div><div class="vs-card" style="--pc:' + b.color + '"><span>Rival</span><b>' + esc(b.name) + '</b></div></div>' +
        '<div class="center-low"><div class="cat-chip static">' + esc(D.cat) + '</div><p>' + (online().length > 2 ? 'El resto apuesta en su móvil: ¿quién ganará el duelo?' : 'Tres preguntas cara a cara.') + '</p>' + timerBar() + '</div>' + atriles('duelBet');
    } else if (ph === 'duelResult') {
      const a = byId(D.challenger), b = byId(D.rival), w = byId(D.winner);
      const bets = Object.keys(D.bets).map((id) => { const p = byId(id), bt = D.bets[id]; return p ? '<li style="--pc:' + p.color + '">' + esc(p.name) + ' <b class="' + (bt.delta > 0 ? 'ok' : bt.delta < 0 ? 'bad' : '') + '">' + (bt.delta > 0 ? '+' : '') + bt.delta + '</b></li>' : ''; }).join('');
      h = topbar() + '<div class="center-stage"><div class="duel-score"><span style="color:' + a.color + '">' + esc(a.name) + '</span><b>' + D.stats[a.id].ok + ' – ' + D.stats[b.id].ok + '</b><span style="color:' + b.color + '">' + esc(b.name) + '</span></div>' +
        '<div class="cat-big small">' + (w ? 'Gana ' + '<span style="color:' + w.color + '">' + esc(w.name) + '</span>' : 'Empate') + '</div>' +
        '<p>' + (D.tieBreak ? 'Empate a aciertos: gana quien respondió más rápido.' : w ? '' : 'Las apuestas se devuelven.') + '</p>' + (bets ? '<ul class="bets">' + bets + '</ul>' : '') + '</div>';
    } else if (ph === 'boardPick' || ph === 'surprise' || ph === 'swapPick' || ph === 'swapDone') {
      const ch = byId(B.chooser);
      let head = '';
      if (ph === 'boardPick') head = '<div class="board-head">Turno de ' + nameTag(ch) + ' · elige casilla en su móvil</div>';
      else if (ph === 'surprise') {
        const c = B.cells[B.cell];
        h = topbar() + '<div class="center-stage surprise"><div class="cat-label">¡Casilla sorpresa!</div><div class="cat-big">' + (c.surprise === 'double' ? '¡Puntos dobles!' : '¡Intercambio!') + '</div><p>' +
          (c.surprise === 'double' ? 'Esta pregunta vale ' + c.value * 2 + ' puntos para todos los que acierten.' : 'Si ' + esc(ch.name) + ' acierta, podrá cambiar sus puntos por los de un rival.') + '</p></div>';
      } else if (ph === 'swapPick') head = '<div class="board-head">' + nameTag(ch) + ' ha acertado: ¿con quién cambia sus puntos?</div>';
      else if (ph === 'swapDone') {
        const s = G.swapInfo;
        h = topbar() + '<div class="center-stage surprise"><div class="cat-label">Intercambio</div><div class="cat-big small"><span style="color:' + s.a.color + '">' + esc(s.a.name) + '</span> ⇄ <span style="color:' + s.b.color + '">' + esc(s.b.name) + '</span></div>' +
          '<p>' + esc(s.a.name) + ' pasa de ' + s.aBefore + ' a ' + s.bBefore + ' puntos, y ' + esc(s.b.name) + ' de ' + s.bBefore + ' a ' + s.aBefore + '.</p></div>' + atriles('scores');
      }
      if (ph === 'boardPick' || ph === 'swapPick') {
        h = topbar() + head + '<div class="board">' + B.cats.map((c) => '<div class="bh">' + esc(short(c)) + '</div>').join('') +
          B.cells.map((c, i) => '<div class="cell' + (c.used ? ' used' : '') + (i === B.cell ? ' last' : '') + '">' + (c.used ? '' : c.value) + '</div>').join('') + '</div>' +
          '<div class="board-timer">' + timerBar() + '</div>' + atriles(ph);
      }
    } else if (ph === 'sensePrep') {
      const R = ROUNDS[G.round];
      h = topbar() + '<div class="center-stage"><div class="cat-label">' + R.name + '</div><div class="cat-big small">' + (G.round === 8 ? '¡A bailar!' : 'Pulso firme') + '</div>' +
        '<p>Pulsa <b>Activar sensor</b> en tu móvil y sujétalo bien con la mano.</p>' + timerBar() + '</div>' + atriles('sensePrep');
    } else if (ph === 'statDance' || ph === 'statFreeze' || ph === 'statResult' || ph === 'statWinner') {
      const S = G.stat;
      let mid = '';
      if (ph === 'statDance') mid = '<div class="stat-word dance">¡A bailar!</div><p class="stat-sub">Si te quedas quieto con música, quedas eliminado</p>';
      else if (ph === 'statFreeze') mid = '<div class="stat-word freeze">¡Quietos!</div>' + timerBar();
      else if (ph === 'statResult') {
        const m = (S.lastMoved || []).map(byId).filter(Boolean);
        mid = m.length ? '<div class="stat-word small">Se ' + (m.length > 1 ? 'han' : 'ha') + ' movido</div><div class="stat-names">' + m.map((p) => '<span style="color:' + p.color + '">' + esc(p.name) + '</span>').join(' · ') + '</div>'
          : '<div class="stat-word small">' + (S.lastAllMoved ? '¡Os habéis movido todos! Nadie queda fuera' : '¡Nadie se ha movido!') + '</div>';
      } else {
        const w = S.winners.map(byId).filter(Boolean);
        mid = '<div class="cat-label">' + (w.length === 1 ? 'Última estatua en pie' : 'Siguen en pie') + '</div><div class="cat-big' + (w.length > 1 ? ' small' : '') + '">' +
          (w.length ? w.map((p) => '<span style="color:' + p.color + '">' + esc(p.name) + '</span>').join(' · ') : 'Nadie') + '</div>' + (S.bonus ? '<div class="kara-score">+' + S.bonus + '</div>' : '');
      }
      const fl = S.flash && S.flash.until > Date.now() ? '<div class="buzz-banner bad" style="--pc:' + S.flash.color + '"><b>' + esc(S.flash.name) + '</b> ' + S.flash.text + '</div>' : '';
      h = topbar() + '<div class="center-stage stat ' + ph + '">' + mid + '</div>' + fl + atriles(ph);
    } else if (ph === 'pulsoCal' || ph === 'pulsoPlay' || ph === 'pulsoEnd' || ph === 'pulsoResult') {
      const P = G.pulso, ps = P.players.map(byId).filter(Boolean);
      if (ph === 'pulsoResult') {
        const r = ps.map((p) => ({ p, r: P.scores[p.id] || { score: 0, pct: 0 } })).sort((a, b) => b.r.score - a.r.score);
        h = topbar() + '<div class="scores pulso-res"><h1>Pulso de cirujano</h1><ol class="rank">' + r.map((x, i) =>
          '<li style="--pc:' + x.p.color + '"><span class="pos">' + (i + 1) + '</span><span class="nm">' + esc(x.p.name) + '</span><span class="track"><i style="width:' + Math.max(4, Math.round(100 * x.r.pct)) + '%"></i></span><span class="pts">+' + x.r.score + '</span></li>').join('') + '</ol></div>';
      } else {
        h = topbar() + '<div class="pulso-head">' + (ph === 'pulsoCal' ? 'Sujeta el móvil plano, como una bandeja… ¡ya casi!' : ph === 'pulsoEnd' ? '¡Tiempo!' : 'Mantén la bola en el centro') + '</div>' +
          (ph === 'pulsoPlay' ? '<div class="pulso-timer">' + timerBar() + '</div>' : '') +
          '<div class="arenas n' + Math.min(ps.length, 8) + '">' + ps.map((p) => '<div class="arena" style="--pc:' + p.color + '"><canvas data-arena="' + esc(p.id) + '" width="300" height="300"></canvas><b>' + esc(p.name) + '</b></div>').join('') + '</div>';
      }
    } else if (ph === 'buzz' || ph === 'buzzAnswer' || ph === 'buzzReveal') {
      h = renderBuzz(ph);
    } else if (ph === 'buzzWinner') {
      const Z = G.buzz, w = Z.winners.map(byId).filter(Boolean);
      h = topbar() + '<div class="center-stage"><div class="cat-label">' + (w.length === 1 ? 'Último en pie' : 'Siguen en pie') + '</div><div class="cat-big' + (w.length > 1 ? ' small' : '') + '">' +
        (w.length ? w.map((p) => '<span style="color:' + p.color + '">' + esc(p.name) + '</span>').join(' · ') : 'Nadie') + '</div>' +
        (Z.bonus ? '<div class="kara-score">+' + Z.bonus + '</div>' : '') + '</div>' + atriles('buzzWinner');
    } else if (ph === 'ensayo') {
      h = topbar() + '<div class="ensayo"><p class="ensayo-note">Escucha cada canción con la melodía guía. Las marcadas «por revisar» se transcribieron de memoria: actívalas solo si suenan bien.</p><div class="song-grid">' +
        QLS_SONGS.list.map((s) => '<div class="song-row' + (songOn(s) ? ' on' : '') + '"><div class="song-t"><b>' + esc(s.t) + '</b><small>' + esc(s.a) + (s.rev ? ' · <em>por revisar</em>' : '') + '</small></div>' +
          (s.sp ? '<button class="focusable" data-act="sp:' + s.id + '">Original</button>' : '') + '<button class="focusable" data-act="play:' + s.id + '">Base</button><button class="focusable tog" data-act="tog:' + s.id + '">' + (songOn(s) ? 'En el juego' : 'Fuera') + '</button></div>').join('') +
        '</div></div>';
    } else if (ph === 'karaPrep') {
      const K = G.kara, p = byId(K.singer), sg = QLS_SONGS.get(K.song);
      h = topbar() + '<div class="center-stage"><div class="cat-label">Le toca cantar a</div><div class="cat-big" style="color:' + p.color + '">' + esc(p.name) + '</div>' +
        '<div class="song-card"><b>' + esc(sg.t) + '</b><small>' + esc(sg.a) + '</small></div>' +
        (sg.sp ? '<div class="spot-slot"></div>' : '') +
        '<p>' + (K.ready ? '¡Micrófono listo! Empieza al terminar la muestra.' : 'Coge el móvil, pulsa <b>Activar micrófono</b> y acércatelo a la boca.') + '</p>' + timerBar() + '</div>' + atriles('karaPrep');
    } else if (ph === 'karaSing') {
      const K = G.kara, p = byId(K.singer), sg = QLS_SONGS.get(K.song);
      h = topbar() + '<div class="kara"><div class="kara-head">' + (p ? nameTag(p) + ' canta ' : (K.guide ? 'Ensayo · ' : '')) + '<b>' + esc(sg.t) + '</b></div>' +
        '<canvas id="roll" width="1728" height="430"></canvas><div class="lyrics"><div class="ly-now" id="lyNow"></div><div class="ly-next" id="lyNext"></div></div></div>';
    } else if (ph === 'karaResult') {
      const K = G.kara, p = byId(K.singer), sg = QLS_SONGS.get(K.song);
      const stars = Math.round(5 * K.score / 300);
      const word = K.nomic ? 'Sin micrófono' : K.score >= 270 ? '¡Estrella del plató!' : K.score >= 200 ? '¡Qué voz!' : K.score >= 120 ? '¡Muy bien!' : K.score > 0 ? 'Valiente actuación' : 'Hoy no era tu canción';
      h = topbar() + '<div class="center-stage"><div class="cat-label">' + esc(sg.t) + '</div><div class="cat-big small" style="color:' + p.color + '">' + esc(p.name) + '</div>' +
        '<div class="kara-stars">' + Array.from({ length: 5 }, (_, k) => '<i' + (k < stars ? ' class="on"' : '') + '>★</i>').join('') + '</div>' +
        '<div class="kara-score">+' + K.score + '</div><p>' + word + (K.pct != null && !K.nomic ? ' · afinación ' + Math.round(K.pct * 100) + ' %' : '') + '</p></div>' + atriles('scores');
    } else if (ph === 'ladder') {
      const ps = G.players.filter((p) => p.online || (G.ladder[p.id] || 0) > 0);
      h = topbar() + '<div class="ladder"><div class="rungs">' + Array.from({ length: 10 }, (_, k) => '<div class="rung"><span>' + (10 - k) + '</span></div>').join('') + '</div>' +
        '<div class="climbers">' + ps.map((p) => {
          const s = G.ladder[p.id] || 0;
          return '<div class="climber" style="--pc:' + p.color + ';--s:' + s + '"><div class="token">' + esc(p.name.slice(0, 1).toUpperCase()) + '</div><div class="cname">' + esc(p.name) + '</div></div>';
        }).join('') + '</div><div class="goal">Meta</div></div>' +
        (G.qIndex === 0 ? '<div class="ladder-note">Salida según los puntos: el líder empieza en el peldaño 3.</div>' : '');
    } else if (ph === 'scores' || ph === 'final') {
      const r = ranking();
      const max = Math.max(1, ...r.map((p) => p.score));
      const champ = byId(G.champion);
      const title = ph === 'final' && champ ? '<h1 class="winner">Gana <span style="color:' + champ.color + '">' + esc(champ.name) + '</span></h1>' : '<h1>Marcador tras la ronda ' + G.round + '</h1>';
      h = '<div class="scores">' + title + '<ol class="rank">' + r.map((p, i) =>
        '<li style="--pc:' + p.color + '"><span class="pos">' + (i + 1) + '</span><span class="nm">' + esc(p.name) + '</span>' +
        '<span class="track"><i style="width:' + Math.max(4, Math.round(100 * p.score / max)) + '%"></i></span><span class="pts">' + p.score + '</span></li>').join('') + '</ol>' +
        (ph === 'final' ? buttons([{ act: 'again', label: 'Otra partida', primary: true }, { act: 'end', label: 'Volver a la sala' }]) : '') + '</div>';
    }
    if (G.paused) {
      h += '<div class="overlay"><div class="pause-box"><h1>Pausa</h1>' +
        buttons([{ act: 'resume', label: 'Continuar', primary: true }, { act: 'skip', label: 'Saltar' }, { act: 'end', label: 'Terminar partida' }]) + '</div></div>';
    }
    if (G.netError) h += '<div class="net-banner">Sin conexión con el servidor de la sala. Reintentando…</div>';
    const hint = G.ensayo ? (ph === 'karaSing' ? 'Atrás: parar' : '') : 'Atrás: pausa';
    if (ph !== 'lobby' && ph !== 'final' && !G.paused && hint) h += '<div class="hint">' + hint + '</div>';
    const key = ph + '|' + G.round + '|' + G.qIndex + '|' + (D ? D.n : '') + '|' + (B ? B.turn : '') + '|' + (G.kara ? G.kara.take + G.kara.song : '') + '|' + (G.buzz ? G.buzz.q + '.' + G.buzz.out.length : '') + '|' + (G.stat ? G.stat.stop : '');
    const fresh = key !== lastKey;
    lastKey = key; lastPh = ph;
    stage.className = 'screen ph-' + ph + ' r' + G.round + (fresh ? ' fresh' : '') + (G.paused ? ' paused' : '');
    if (fresh && ph === 'final') h += confetti();
    stage.innerHTML = h;
    applyFocus();
    paintTimers();
    spotify();
  }

  // ---------- Muestra de Spotify (reproductor oficial incrustado) ----------
  // Vive fuera de la pantalla que se redibuja, para que no se reinicie con cada cambio.
  let spApi = null, spCtl = null, spFor = null, spLoading = false;
  const spBox = document.createElement('div'); spBox.id = 'spotify-box'; frame.appendChild(spBox);
  const spInner = document.createElement('div'); spBox.appendChild(spInner);
  function spotify() {
    const ens = G.phase === 'ensayo' && G.ensayoSp;
    const sg = ens ? QLS_SONGS.get(G.ensayoSp) : G.phase === 'karaPrep' && G.kara && QLS_SONGS.get(G.kara.song);
    const want = sg && sg.sp ? sg.sp + '#' + (ens ? 'e' : G.kara.done.length) : null;
    spBox.classList.toggle('on', !!want); spBox.classList.toggle('ens', !!ens);
    if (!want) { if (spCtl && spFor) { try { spCtl.pause(); } catch (e) {} } spFor = null; return; }
    if (want === spFor) return;
    if (!spApi) {
      if (!spLoading) {
        spLoading = true;
        window.onSpotifyIframeApiReady = (api) => { spApi = api; spotify(); };
        const s = document.createElement('script'); s.src = 'https://open.spotify.com/embed/iframe-api/v1'; s.async = true; document.head.appendChild(s);
      }
      return;
    }
    spFor = want;
    const uri = 'spotify:track:' + sg.sp;
    if (spCtl) { spCtl.loadUri(uri); setTimeout(() => { try { spCtl.play(); } catch (e) {} }, 400); return; }
    spApi.createController(spInner, { uri, width: 640, height: 152 }, (ctl) => {
      spCtl = ctl;
      ctl.addListener('ready', () => { if (spFor) try { ctl.play(); } catch (e) {} });
    });
  }

  function confetti() {
    let c = '<div class="confetti">';
    for (let i = 0; i < 90; i++) {
      c += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + QLS.COLORS[i % 7] + ';animation-delay:' + (Math.random() * 3).toFixed(2) + 's;animation-duration:' + (3 + Math.random() * 3).toFixed(2) + 's;transform:rotate(' + Math.round(Math.random() * 360) + 'deg)"></i>';
    }
    return c + '</div>';
  }

  function paintTimers() {
    const now = G.paused && G.cur && G.cur.pausedAt ? G.cur.pausedAt : Date.now();
    stage.querySelectorAll('[data-timer]').forEach((el) => {
      const k = el.dataset.timer;
      let frac;
      if (k === 'phase') frac = G.phaseDur ? remaining() / G.phaseDur : 0;
      else { const L = G.cur && G.cur.levels[k]; frac = L && L.total ? Math.max(0, L.deadline - now) / L.total : 0; }
      frac = Math.max(0, Math.min(1, frac));
      el.style.width = (frac * 100).toFixed(1) + '%';
      el.parentElement.classList.toggle('hurry', frac < 0.3);
    });
    stage.querySelectorAll('[data-open]').forEach((el) => {
      const at = G.cur && G.cur.open && G.cur.open[el.dataset.open];
      const left = at ? at - (G.paused && G.cur.pausedAt ? G.cur.pausedAt : Date.now()) : 0;
      el.textContent = left > 0 ? 'Se abre en ' + Math.ceil(left / 1000) : '¡Pulsador abierto!';
      el.classList.toggle('opened', left <= 0);
      if (left <= 0 && G.cur.opened && !G.cur.opened[el.dataset.open] && !G.paused) { G.cur.opened[el.dataset.open] = 1; A.sfx('open'); }
    });
    stage.querySelectorAll('[data-secs]').forEach((el) => {
      const L = G.cur && G.cur.levels[el.dataset.secs];
      if (L) el.textContent = Math.ceil(Math.max(0, L.deadline - now) / 1000);
    });
  }

  // ---------- Karaoke: rollo de notas, letra y voz del cantante en directo ----------
  let lyIdx = -2;
  function drawArenas() {
    if (!G.pulso || !['pulsoCal', 'pulsoPlay', 'pulsoEnd'].includes(G.phase)) return;
    const shake = G.pulso.shake && Date.now() - G.pulso.shake < 600 ? (Math.random() - 0.5) * 14 : 0;
    stage.querySelectorAll('canvas[data-arena]').forEach((cv) => {
      const x = cv.getContext('2d'), W = cv.width, c = W / 2, p = byId(cv.dataset.arena), pos = G.pulso.pos[cv.dataset.arena] || { x: 0, y: 0, in: true };
      x.clearRect(0, 0, W, W);
      x.save(); x.translate(shake, shake * 0.6);
      x.fillStyle = 'rgba(10,16,52,.9)'; x.beginPath(); x.arc(c, c, c - 6, 0, 7); x.fill();
      x.strokeStyle = 'rgba(255,255,255,.15)'; x.lineWidth = 3; x.stroke();
      x.beginPath(); x.arc(c, c, (c - 6) * 0.3, 0, 7); x.fillStyle = pos.in ? 'rgba(125,255,154,.25)' : 'rgba(255,210,63,.12)'; x.fill();
      x.strokeStyle = pos.in ? '#7dff9a' : '#ffd23f'; x.lineWidth = 4; x.stroke();
      const bx = c + pos.x * (c - 26), by = c + pos.y * (c - 26);
      x.beginPath(); x.arc(bx, by, 18, 0, 7); x.fillStyle = p ? p.color : '#fff'; x.shadowColor = x.fillStyle; x.shadowBlur = 20; x.fill(); x.shadowBlur = 0;
      x.restore();
    });
  }
  function drawKara() {
    requestAnimationFrame(drawKara);
    drawArenas();
    const cv = G.phase === 'karaSing' && G.kara && document.getElementById('roll');
    if (!cv) { lyIdx = -2; return; }
    const K = G.kara, s = QLS_SONGS.get(K.song), x = cv.getContext('2d');
    const W = cv.width, H = cv.height, PX = 330, PPS = 250;
    const t = G.paused ? -99 : (Date.now() - K.t0) / 1000 - s.countIn * s.spb;
    const lo = s.lo - 3, hi = s.hi + 3;
    const y = (m) => H - 24 - (m - lo) / (hi - lo) * (H - 48);
    const nh = Math.max(16, (H - 48) / (hi - lo) * 0.9);
    x.clearRect(0, 0, W, H);
    // Pentagrama de fondo
    for (let m = Math.ceil(lo); m <= hi; m++) {
      x.fillStyle = m % 12 === 0 ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.035)';
      x.fillRect(0, y(m) - 1, W, 2);
    }
    // Notas
    let cur = null;
    for (const n of s.notes) {
      const x0 = PX + (n.t - t) * PPS, w = Math.max(10, n.d * PPS - 6);
      if (x0 > W || x0 + w < 0) continue;
      const now = n.t <= t && t < n.t + n.d;
      if (now) cur = n;
      x.fillStyle = now ? '#ffd23f' : n.t + n.d < t ? 'rgba(34,224,208,.28)' : '#22e0d0';
      if (now) { x.shadowColor = '#ffd23f'; x.shadowBlur = 28; }
      rr(x, x0, y(n.m) - nh / 2, w, nh, nh / 2); x.fill();
      x.shadowBlur = 0;
    }
    // Línea de lectura
    x.fillStyle = 'rgba(255,77,94,.9)'; x.fillRect(PX - 2, 10, 4, H - 20);
    // Voz del cantante (llega del móvil con su tiempo de canción)
    const p = byId(K.singer);
    if (p && K.trail.length) {
      const near = (m, ref) => m + 12 * Math.round((ref - m) / 12);
      let last = null;
      x.lineWidth = 6; x.lineCap = 'round'; x.strokeStyle = p.color; x.globalAlpha = 0.85;
      x.beginPath();
      for (const q of K.trail) {
        if (q.s < t - 1.4 || q.s > t + 0.2) { last = null; continue; }
        if (q.m == null) { last = null; continue; }
        const ref = (s.notes.find((n) => n.t <= q.s && q.s < n.t + n.d) || cur || s.notes[0]).m;
        const px = PX + (q.s - t) * PPS, py = y(Math.max(lo, Math.min(hi, near(q.m, ref))));
        if (last) x.lineTo(px, py); else x.moveTo(px, py);
        last = { px, py, m: near(q.m, ref), ref };
      }
      x.stroke(); x.globalAlpha = 1;
      if (last && last.px > PX - 40) {
        const ok = Math.abs(last.m - last.ref) <= 0.7;
        x.beginPath(); x.arc(last.px, last.py, 15, 0, 7);
        x.fillStyle = ok ? '#7dff9a' : p.color; x.shadowColor = ok ? '#7dff9a' : p.color; x.shadowBlur = ok ? 36 : 12; x.fill(); x.shadowBlur = 0;
      }
    }
    // Cuenta atrás
    if (t < 0 && t > -s.countIn * s.spb - 0.5) {
      const left = Math.ceil(-t / s.spb);
      x.font = '160px "Lilita One"'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = '#ffd23f'; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 20;
      x.fillText(left > s.countIn ? '' : left, W / 2, H / 2); x.shadowBlur = 0;
    } else if (G.paused) {
      x.font = '64px "Lilita One"'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.fillText('En pausa: al continuar se empieza de nuevo', W / 2, H / 2);
    }
    // Letra: línea actual con barrido y la siguiente
    const tl = t + 0.35;
    let i = s.lines.findIndex((l) => tl >= l.t0 && tl < l.t1);
    if (i < 0) i = tl < 0 ? 0 : -1;
    const nowEl = document.getElementById('lyNow'), nextEl = document.getElementById('lyNext');
    if (i !== lyIdx && nowEl) {
      lyIdx = i;
      nowEl.textContent = i >= 0 ? s.lines[i].text : '';
      nextEl.textContent = i >= 0 && s.lines[i + 1] ? s.lines[i + 1].text : '';
      nowEl.classList.remove('in'); void nowEl.offsetWidth; nowEl.classList.add('in');
    }
    if (nowEl && i >= 0) {
      const L = s.lines[i], f = Math.max(0, Math.min(1, (t - L.t0) / (L.t1 - L.t0)));
      nowEl.style.setProperty('--p', (f * 100).toFixed(1) + '%');
    }
  }
  function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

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
    else if (a === 'kara') { G.karaOn = !G.karaOn; try { localStorage.setItem('qls-kara', G.karaOn ? 'on' : 'off'); } catch (e) {} render(); }
    else if (a.startsWith('play:')) { unlockAudio(); ensayoPlay(a.slice(5)); }
    else if (a.startsWith('sp:')) { G.ensayoSp = G.ensayoSp === a.slice(3) ? null : a.slice(3); A.music(null); render(); }
    else if (a.startsWith('tog:')) { toggleSong(a.slice(4)); render(); }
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
      if (G.ensayo) { if (G.phase === 'karaSing') { e.preventDefault(); ensayoBack(); } return; }
      if (G.phase === 'lobby') return;
      e.preventDefault();
      if (G.phase === 'final') toLobby(); else setPaused(!G.paused);
    }
  });
  history.pushState({ qls: 1 }, '');
  addEventListener('popstate', () => {
    if (G.ensayo) { history.pushState({ qls: 1 }, ''); if (G.phase === 'karaSing') ensayoBack(); return; }
    if (G.phase !== 'lobby') { history.pushState({ qls: 1 }, ''); if (G.phase === 'final') toLobby(); else setPaused(!G.paused); }
  });

  // ---------- Escala 1920x1080 ----------
  function fit() { const s = Math.min(innerWidth / 1920, innerHeight / 1080); frame.style.transform = 'translate(-50%,-50%) scale(' + s + ')'; }
  addEventListener('resize', fit); fit();

  QLS.wakeLock();
  if (G.ensayo) G.phase = 'ensayo'; else openRoom();
  render();
  requestAnimationFrame(drawKara);
  window.__qls = G; window.__qlsRender = render; window.__qlsRound = startRound; // para pruebas
})();
