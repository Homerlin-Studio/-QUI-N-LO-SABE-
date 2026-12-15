// Móvil del concursante: pulsador, votos y, para el anfitrión, el control de la partida.
(function () {
  const { LEVELS, LEVEL_ORDER, LETTERS, COLORS, esc } = QLS;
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

  let lastHtml = '', net = null, S = null, status = 'idle', joined = false, countdown = null, deadline = 0, total = 1;

  function send(m) { net && net.send(m); }
  function buzz(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

  // ---------- Pantallas ----------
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
        if (S.q && S.phase === 'question') { deadline = Date.now() + S.q.remain; total = S.q.total; }
        if (S.vote) { deadline = Date.now() + S.vote.remain; total = 15000; }
        if (S.phase === 'reveal' && (!prev || prev.phase !== 'reveal') && S.result) buzz(S.result.correct ? [60, 40, 60] : 250);
        if (S.me) { profile.level = S.me.level; }
        render();
      }
    });
    render();
  }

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
    return '<header class="me" style="--pc:' + me.color + '"><span class="dot"></span><b>' + esc(me.name) + '</b>' +
      '<span class="lvl" style="--lc:' + LEVELS[me.level].color + '">' + LEVELS[me.level].name + '</span><span class="pts">' + me.score + ' pts</span></header>';
  }

  function render() {
    if (!joined) return;
    if (!S) { app.innerHTML = '<main class="ph-wrap center">' + statusBanner() + '<div class="spinner"></div><p class="muted">Sala ' + esc(code) + '</p></main>'; return; }
    let body = '';
    const ph = S.phase;
    if (ph === 'lobby') {
      body = '<section class="block center"><div class="badge-big" style="--pc:' + S.me.color + '">' + esc(S.me.name.slice(0, 1).toUpperCase()) + '</div>' +
        '<h2>¡Estás dentro!</h2><p class="muted">Mira la tele: tu atril ya está encendido.</p>' +
        '<label>Nivel</label><div class="levels row">' + LEVEL_ORDER.map((l) =>
          '<button class="lv' + (l === S.me.level ? ' on' : '') + '" data-level="' + l + '" style="--lc:' + LEVELS[l].color + '"><b>' + LEVELS[l].name + '</b></button>').join('') + '</div>' +
        (S.isHost ? '<button class="big go" data-cmd="start">Empezar partida (' + S.players.filter((p) => p.online).length + ')</button><p class="muted">Eres el anfitrión: tú decides cuándo empieza.</p>'
          : '<p class="muted">Esperando a que el anfitrión empiece…</p>') + '</section>';
    } else if (ph === 'intro') {
      body = '<section class="block center"><div class="kicker">Ronda ' + S.round + '</div><h2 class="huge">' + esc(S.roundName) + '</h2><p>' + esc(S.rule) + '</p></section>';
    } else if (ph === 'vote') {
      const v = S.vote;
      body = '<section class="block"><div class="kicker">Categoría</div><h2 class="huge">' + esc(S.cat) + '</h2>' +
        '<p>¿Quién crees que acertará?</p><div class="tbar"><i id="tb"></i></div><div class="choices">' +
        v.options.map((o) => '<button class="choice who' + (v.chosen === o.id ? ' on' : '') + '" data-vote="' + esc(o.id) + '" style="--pc:' + o.color + '"' + (v.chosen ? ' disabled' : '') + '><span class="dot"></span>' + esc(o.name) + '</button>').join('') +
        '</div>' + (v.chosen ? '<p class="sent">Voto enviado. Es secreto hasta el final de la pregunta.</p>' : '') + '</section>';
    } else if (ph === 'question') {
      if (!S.q) body = '<section class="block center"><p>Esta pregunta no es de tu nivel. Entras en la siguiente.</p></section>';
      else {
        const q = S.q, done = q.choice !== null && q.choice !== undefined;
        body = '<section class="block"><div class="kicker">' + esc(S.cat) + ' · ' + S.qn + '/' + S.total + '</div><h2 class="qtext">' + esc(q.text) + '</h2>' +
          '<div class="tbar"><i id="tb"></i></div><div class="choices">' + q.options.map((o, i) =>
            '<button class="choice' + (done && q.choice === i ? ' on' : '') + '" data-ans="' + i + '"' + (done || S.paused ? ' disabled' : '') + '><b>' + LETTERS[i] + '</b>' + esc(o) + '</button>').join('') + '</div>' +
          (done ? '<p class="sent">Respuesta enviada. ¡Suerte!</p>' : '') + '</section>';
      }
    } else if (ph === 'reveal') {
      const r = S.result || {};
      const q = S.q;
      body = '<section class="block center result ' + (r.correct ? 'yes' : 'no') + '"><div class="mark">' + (r.correct ? '✓' : '✗') + '</div>' +
        '<h2>' + (r.correct ? '¡Correcto! +' + r.pts : (r.choice === null || r.choice === undefined ? 'Sin respuesta' : 'Fallaste')) + '</h2>' +
        (q && !r.correct ? '<p>Era <b>' + esc(q.options[q.correct]) + '</b></p>' : '') +
        (S.round === 2 && r.voteName ? '<p class="' + (r.voteOk ? 'okt' : '') + '">Votaste a ' + esc(r.voteName) + (r.voteOk ? ': acertó, +75' : ': no acertó') + '</p>' : '') +
        '<div class="total">' + S.me.score + ' pts</div></section>';
    } else if (ph === 'scores' || ph === 'final') {
      const pos = S.ranking.findIndex((p) => p.id === S.me.id) + 1;
      body = '<section class="block center"><div class="kicker">' + (ph === 'final' ? 'Resultado final' : 'Marcador') + '</div>' +
        '<h2 class="huge">' + (ph === 'final' && pos === 1 ? '¡Has ganado!' : 'Vas ' + pos + 'º') + '</h2>' +
        '<ol class="mini-rank">' + S.ranking.map((p) => '<li style="--pc:' + p.color + '"' + (p.id === S.me.id ? ' class="me-row"' : '') + '><span class="dot"></span>' + esc(p.name) + '<b>' + p.score + '</b></li>').join('') + '</ol>' +
        (ph === 'final' && S.isHost ? '<button class="big go" data-cmd="start">Otra partida</button>' : '') + '</section>';
    }
    if (S.paused) body += '<div class="pausebox">Partida en pausa</div>';
    const html = '<main class="ph-wrap">' + statusBanner() + head() + body + hostBar() + '</main>';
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
    if (b.dataset.ans != null) { send({ t: 'answer', choice: Number(b.dataset.ans) }); buzz(30); b.classList.add('on'); app.querySelectorAll('[data-ans]').forEach((x) => x.disabled = true); }
    else if (b.dataset.vote) { send({ t: 'vote', target: b.dataset.vote }); buzz(30); b.classList.add('on'); app.querySelectorAll('[data-vote]').forEach((x) => x.disabled = true); }
    else if (b.dataset.cmd) send({ t: 'cmd', c: b.dataset.cmd });
    else if (b.dataset.level) { send({ t: 'level', level: b.dataset.level }); profile.level = b.dataset.level; save(); }
  });

  if (!code) screenCode();
  else if (profile.name && profile.code === code) { connect(); }
  else screenJoin();
})();
