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
      body = '<section class="block center"><div class="kicker">Ronda ' + S.round + ' de 5</div><h2 class="huge">' + esc(S.roundName) + '</h2><p>' + esc(S.rule) + '</p></section>';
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
  });

  if (!code) screenCode();
  else if (profile.name && profile.code === code) connect();
  else screenJoin();
})();
