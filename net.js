// Conexión tele <-> móviles.
// Producción: WebRTC con PeerJS (servidor de señalización público de PeerJS).
// Pruebas: ?local=1 usa BroadcastChannel entre pestañas del mismo navegador.
(function () {
  const PREFIX = 'quienlosabe-v1-';
  const LOCAL = new URLSearchParams(location.search).has('local');

  // ---------- Tele (anfitrión de la sala) ----------
  function createRoom(code, handlers) {
    return LOCAL ? localRoom(code, handlers) : peerRoom(code, handlers);
  }

  function peerRoom(code, h) {
    const conns = new Map(); // connId -> conn
    let peer, n = 0;
    function open() {
      peer = new Peer(PREFIX + code, { debug: 0 });
      peer.on('open', () => h.onReady && h.onReady());
      peer.on('connection', (conn) => {
        const cid = 'c' + (++n);
        conn.on('open', () => { conns.set(cid, conn); });
        conn.on('data', (d) => h.onMessage(cid, d));
        conn.on('close', () => { conns.delete(cid); h.onLeave(cid); });
        conn.on('error', () => { conns.delete(cid); h.onLeave(cid); });
      });
      // Vídeo en directo de un móvil (reto «No te rías»): se asocia a la conexión de datos de ese móvil.
      peer.on('call', (call) => {
        let cid = null;
        conns.forEach((c, id) => { if (c.peer === call.peer) cid = id; });
        if (!cid || !h.onCall) { try { call.close(); } catch (e) {} return; }
        h.onCall(cid, call);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') { h.onError && h.onError('taken'); }
        else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
          h.onError && h.onError('network');
          setTimeout(() => { if (peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch (e) {} }, 3000);
        }
      });
    }
    open();
    return {
      send(cid, msg) { const c = conns.get(cid); if (c && c.open) c.send(msg); },
      close() { try { peer.destroy(); } catch (e) {} }
    };
  }

  function localRoom(code, h) {
    const bc = new BroadcastChannel(PREFIX + code);
    const alive = new Map();
    bc.onmessage = (ev) => {
      const m = ev.data;
      if (m.to !== 'tv') return;
      if (m.kind === 'hello') { alive.set(m.from, Date.now()); bc.postMessage({ to: m.from, kind: 'welcome' }); return; }
      if (m.kind === 'bye') { alive.delete(m.from); h.onLeave(m.from); return; }
      if (m.kind === 'data') { alive.set(m.from, Date.now()); h.onMessage(m.from, m.data); }
    };
    setTimeout(() => h.onReady && h.onReady(), 50);
    return {
      send(cid, msg) { bc.postMessage({ to: cid, kind: 'data', data: msg }); },
      close() { bc.close(); }
    };
  }

  // ---------- Móvil (se une a una sala) ----------
  function joinRoom(code, handlers) {
    return LOCAL ? localJoin(code, handlers) : peerJoin(code, handlers);
  }

  function peerJoin(code, h) {
    let peer = null, conn = null, closed = false, timer = null;
    function retry() { if (!closed) { clearTimeout(timer); timer = setTimeout(connect, 2000); } }
    function connect() {
      if (closed) return;
      h.onStatus && h.onStatus('connecting');
      if (!peer || peer.destroyed) {
        peer = new Peer({ debug: 0 });
        peer.on('open', dial);
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
        peer.on('error', (err) => {
          if (err.type === 'peer-unavailable') h.onStatus && h.onStatus('noroom');
          retry();
        });
      } else if (peer.open) dial();
      else retry();
    }
    function dial() {
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => { h.onStatus && h.onStatus('open'); h.onOpen && h.onOpen(); });
      conn.on('data', (d) => h.onMessage(d));
      conn.on('close', () => { h.onStatus && h.onStatus('lost'); retry(); });
      conn.on('error', () => { h.onStatus && h.onStatus('lost'); retry(); });
    }
    connect();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!conn || !conn.open)) connect();
    });
    return {
      send(msg) { if (conn && conn.open) conn.send(msg); },
      // Manda a la tele el vídeo de la cámara. Devuelve la llamada (para cerrarla) o null.
      call(stream) { try { return peer && peer.open ? peer.call(PREFIX + code, stream) : null; } catch (e) { return null; } },
      close() { closed = true; try { peer.destroy(); } catch (e) {} }
    };
  }

  function localJoin(code, h) {
    const bc = new BroadcastChannel(PREFIX + code);
    const me = 'l' + Math.random().toString(36).slice(2, 8);
    bc.onmessage = (ev) => {
      const m = ev.data;
      if (m.to !== me) return;
      if (m.kind === 'welcome') { h.onStatus && h.onStatus('open'); h.onOpen && h.onOpen(); }
      if (m.kind === 'data') h.onMessage(m.data);
    };
    h.onStatus && h.onStatus('connecting');
    bc.postMessage({ to: 'tv', from: me, kind: 'hello' });
    addEventListener('pagehide', () => bc.postMessage({ to: 'tv', from: me, kind: 'bye' }));
    return {
      send(msg) { bc.postMessage({ to: 'tv', from: me, kind: 'data', data: msg }); },
      call() { return null; },
      close() { bc.postMessage({ to: 'tv', from: me, kind: 'bye' }); bc.close(); }
    };
  }

  window.QLSNet = { createRoom, joinRoom, LOCAL };
})();
