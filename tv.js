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
    duel: null, board: null, ladder: null, ladderStart: null, champion: null, anyRight: false, swapInfo: null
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
    const D = G.duel, B = G.board;
    if (m.t === 'answer') answer(p, m.choice);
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
    const music = { lobby: 'lobby', vote: 'vote', question: 'think', duelPick: 'vote', duelBet: 'vote', boardPick: 'vote', swapPick: 'vote', scores: 'party', ladder: 'think' };
    if (phase === 'intro') { A.music(null); A.sfx('intro'); }
    else if (phase === 'reveal') { A.music(null); A.sfx('reveal'); A.sfx(G.anyRight ? 'right' : 'wrong'); }
    else if (phase === 'surprise' || phase === 'duelResult' || phase === 'swapDone') { A.music(null); A.sfx('intro'); }
    else if (phase === 'final') { A.music(null); A.sfx('win'); setTimeout(() => { if (G.phase === 'final') A.music('party'); }, 3600); }
    else if (music[phase]) A.music(music[phase]);
  }
  function unlockAudio() {
    if (A.unlocked) return;
    A.init();
    setTimeout(() => { if (!['reveal', 'intro', 'surprise', 'duelResult', 'swapDone', 'final'].includes(G.phase)) soundFor(G.phase); render(); }, 60);
  }
  function endPhase() { const f = G.onEnd; G.onEnd = null; if (f) f(); }
  function remaining() { return G.paused ? G.pauseLeft : Math.max(0, G.phaseEnd - Date.now()); }
  function setPaused(v) {
    if (G.phase === 'lobby' || G.phase === 'final' || G.paused === v) return;
    if (v) {
      G.pauseLeft = Math.max(0, G.phaseEnd - Date.now()); G.paused = true;
      if (G.cur) G.cur.pausedAt = Date.now();
    } else {
      G.paused = false; G.phaseEnd = Date.now() + G.pauseLeft;
      if (G.cur && G.cur.pausedAt) for (const l in G.cur.levels) G.cur.levels[l].deadline += Date.now() - G.cur.pausedAt;
    }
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
  function startGame() {
    G.players = G.players.filter((p) => p.online);
    if (!G.players.length) return;
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    deck.used = new Set();
    G.paused = false; G.cur = null; G.duel = null; G.board = null; G.ladder = null; G.champion = null;
    startRound(1);
  }
  function toLobby() {
    G.paused = false; G.cur = null; G.round = 0; G.duel = null; G.board = null; G.ladder = null;
    G.players = G.players.filter((p) => p.online);
    G.players.forEach((p) => { p.score = 0; p.last = null; });
    setPhase('lobby');
  }

  function startRound(r) {
    G.round = r; G.qIndex = 0; G.cur = null;
    if (r === 3 && online().length < 2) return startRound(4);
    if (r === 3) G.duel = { n: 0, total: online().length >= 3 ? 2 : 1, done: [] };
    if (r === 4) setupBoard();
    if (r === 5) setupLadder();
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
    else ladderNext();
  }
  function roundEnd() {
    G.cur = null;
    if (G.round >= 5) return finish();
    setPhase('scores', 8000, () => startRound(G.round + 1));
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
    if (G.phase === 'intro') { v.roundName = ROUNDS[G.round].name; v.rule = ROUNDS[G.round].rule; }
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
    return '<header class="topbar"><div class="brand">¿Quién lo sabe?</div><div class="round">Ronda ' + G.round + ' · ' + R.name +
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

  function render() {
    let h = '';
    const ph = G.phase, D = G.duel, B = G.board;
    if (ph === 'lobby') {
      const url = joinUrl(), n = online().length;
      h = '<div class="lobby"><section class="lobby-left"><h1 class="logo">¿Quién lo sabe?</h1>' +
        '<p class="tagline">El concurso de casa. La tele hace de plató y cada móvil es un pulsador.</p>' +
        '<ol class="steps"><li><span>Escanea el código con el móvil.</span></li><li><span>Elige nombre, color y nivel.</span></li><li><span>El anfitrión pulsa <b>Empezar</b>.</span></li></ol>' +
        buttons([{ act: 'start', label: n ? 'Empezar partida (' + n + ')' : 'Esperando concursantes', primary: true, disabled: !n }, { act: 'music', label: 'Música: ' + (A.musicOn ? 'sí' : 'no') }, { act: 'full', label: 'Pantalla completa' }]) +
        '</section><section class="lobby-right"><div class="qr">' + (G.ready ? qrSvg(url) : '<div class="qr-wait">Preparando la sala…</div>') + '</div>' +
        '<div class="code">Código <b>' + code + '</b></div>' +
        (A.unlocked ? '' : '<div class="sound-hint">Pulsa OK en el mando para activar el sonido</div>') +
        '<div class="url">' + esc(url.replace(/^https?:\/\//, '').replace(/\?.*$/, '')) + '</div></section></div>' + atriles('lobby');
    } else if (ph === 'intro') {
      const R = ROUNDS[G.round];
      h = '<div class="intro"><div class="intro-n">Ronda ' + G.round + ' de 5</div><h1>' + R.name + '</h1><p>' + R.rule + '</p></div>' + atriles('intro');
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
    if (ph !== 'lobby' && ph !== 'final' && !G.paused) h += '<div class="hint">Atrás: pausa</div>';
    const key = ph + '|' + G.round + '|' + G.qIndex + '|' + (D ? D.n : '') + '|' + (B ? B.turn : '');
    const fresh = key !== lastKey;
    lastKey = key; lastPh = ph;
    stage.className = 'screen ph-' + ph + ' r' + G.round + (fresh ? ' fresh' : '') + (G.paused ? ' paused' : '');
    if (fresh && ph === 'final') h += confetti();
    stage.innerHTML = h;
    applyFocus();
    paintTimers();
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
      if (G.phase === 'lobby') return;
      e.preventDefault();
      if (G.phase === 'final') toLobby(); else setPaused(!G.paused);
    }
  });
  history.pushState({ qls: 1 }, '');
  addEventListener('popstate', () => {
    if (G.phase !== 'lobby') { history.pushState({ qls: 1 }, ''); if (G.phase === 'final') toLobby(); else setPaused(!G.paused); }
  });

  // ---------- Escala 1920x1080 ----------
  function fit() { const s = Math.min(innerWidth / 1920, innerHeight / 1080); frame.style.transform = 'translate(-50%,-50%) scale(' + s + ')'; }
  addEventListener('resize', fit); fit();

  QLS.wakeLock();
  openRoom();
  render();
  window.__qls = G; window.__qlsRender = render; // para pruebas
})();
