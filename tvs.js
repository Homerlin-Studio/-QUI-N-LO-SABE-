// Conexión ligera con el servidor de tvshow.es (Supabase) para la portada y la tele.
// Usa fetch directamente, sin la librería de Supabase, para no cargar la tele.
window.TVS = (function () {
  var C = window.TVSHOW_CONFIG || {};
  var on = !!(C.supabaseUrl && C.supabaseKey);
  function rpc(name, args, jwt) {
    var h = { 'Content-Type': 'application/json', apikey: C.supabaseKey };
    if (jwt) h.Authorization = 'Bearer ' + jwt;
    return fetch(C.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + name, { method: 'POST', headers: h, body: JSON.stringify(args || {}) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) { var e = new Error((d && d.message) || r.status); e.status = r.status; throw e; } return d; }); });
  }
  // Ajustes públicos (precio y si la tienda está abierta). Rellena TVSHOW_CONFIG con lo del servidor.
  function settings() {
    if (!on) return Promise.resolve(C);
    return rpc('public_settings').then(function (s) {
      if (s && s.price) C.price = s.price;
      if (s && s.shop) C.shop = s.shop;
      return C;
    }).catch(function () { return C; });
  }
  // Carpeta base de la web (sirve igual en tvshow.es/ que en usuario.github.io/quien/).
  function base() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }
  return { on: on, C: C, rpc: rpc, settings: settings, base: base };
})();
