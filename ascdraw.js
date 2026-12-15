// Dibujo de «El ascensor», compartido por la tele y el móvil: fondo, muros, meta y bola.
window.QLSAsc = (function () {
  function rr(x, a, b, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  // Fondo: cielo nocturno con rejilla en perspectiva y estrellas que se desplazan con la bola.
  function bg(x, l, t, w, h, scroll, k) {
    const g = x.createLinearGradient(0, t, 0, t + h);
    g.addColorStop(0, '#120a3a'); g.addColorStop(0.55, '#0d1550'); g.addColorStop(1, '#2a0f4a');
    x.fillStyle = g; x.fillRect(l, t, w, h);
    x.save(); x.beginPath(); x.rect(l, t, w, h); x.clip();
    // estrellas (posiciones fijas pseudoaleatorias, parallax lento)
    for (let i = 0; i < 40; i++) {
      const sx = l + ((i * 197.3 - scroll * 0.25 * k) % w + w) % w, sy = t + (i * 83.7 % h);
      x.fillStyle = 'rgba(255,255,255,' + (0.15 + (i % 5) * 0.1) + ')';
      x.fillRect(sx, sy, i % 7 ? 2 : 3, i % 7 ? 2 : 3);
    }
    // rejilla vertical que avanza
    const step = 0.5 * k, off = ((-scroll * k) % step + step) % step;
    x.strokeStyle = 'rgba(120,140,255,.10)'; x.lineWidth = 2;
    for (let gx = l + off; gx < l + w; gx += step) { x.beginPath(); x.moveTo(gx, t); x.lineTo(gx, t + h); x.stroke(); }
    for (let i = 1; i < 6; i++) { const gy = t + h * i / 6; x.beginPath(); x.moveTo(l, gy); x.lineTo(l + w, gy); x.stroke(); }
    // suelo y techo luminosos
    const fl = x.createLinearGradient(0, t + h - 14, 0, t + h); fl.addColorStop(0, 'rgba(255,77,94,0)'); fl.addColorStop(1, 'rgba(255,77,94,.55)');
    x.fillStyle = fl; x.fillRect(l, t + h - 14, w, 14);
    const cl = x.createLinearGradient(0, t, 0, t + 14); cl.addColorStop(0, 'rgba(34,224,208,.5)'); cl.addColorStop(1, 'rgba(34,224,208,0)');
    x.fillStyle = cl; x.fillRect(l, t, w, 14);
    x.restore();
  }
  // Un bloque de muro: metal azulado con biselado y remaches; el borde del agujero lleva una luz de neón.
  function block(x, a, b, w, y0, y1, lipTop, lit) {
    const h = y1 - y0; if (h <= 1) return;
    const u = Math.min(w, 24); // tamaño de los detalles, igual en muros finos y en túneles largos
    const g = x.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#5b78f0'); g.addColorStop(0.5, '#3a52c8'); g.addColorStop(1, '#25348f');
    x.fillStyle = g; rr(x, a, y0, w, h, u * 0.35); x.fill();
    // brillo lateral y borde
    const sh = x.createLinearGradient(a, 0, a + w, 0);
    sh.addColorStop(0, 'rgba(255,255,255,.18)'); sh.addColorStop(0.15, 'rgba(255,255,255,0)'); sh.addColorStop(0.85, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,30,.35)');
    x.fillStyle = sh; rr(x, a, y0, w, h, u * 0.35); x.fill();
    x.strokeStyle = 'rgba(190,205,255,.55)'; x.lineWidth = Math.max(1.5, u * 0.08); rr(x, a, y0, w, h, u * 0.35); x.stroke();
    // juntas de paneles
    x.strokeStyle = 'rgba(10,16,60,.4)'; x.lineWidth = Math.max(1, u * 0.06);
    const step = u * 1.3;
    for (let yy = y0 + step; yy < y1 - u * 0.5; yy += step) { x.beginPath(); x.moveTo(a + u * 0.2, yy); x.lineTo(a + w - u * 0.2, yy); x.stroke(); }
    if (w > u * 2.5) for (let xx = a + w / 3; xx < a + w - 2; xx += w / 3) { x.beginPath(); x.moveTo(xx, y0 + u * 0.3); x.lineTo(xx, y1 - u * 0.3); x.stroke(); }
    // labio de neón en el borde del agujero
    const ly = lipTop ? y0 : y1, col = lit ? '#2bd96b' : '#22e0d0';
    x.save(); x.shadowColor = col; x.shadowBlur = u * 1.4; x.fillStyle = col;
    rr(x, a - u * 0.12, ly - u * 0.16, w + u * 0.24, u * 0.32, u * 0.16); x.fill(); x.restore();
    x.fillStyle = 'rgba(255,255,255,.85)'; rr(x, a + u * 0.1, ly - u * 0.05, w - u * 0.2, u * 0.1, u * 0.05); x.fill();
  }
  // Muro completo con su agujero entre ya (arriba) y yb (abajo).
  function wall(x, cx, w, top, ya, yb, bot, passed) {
    const a = cx - w / 2;
    block(x, a, null, w, top, ya, false, passed);
    block(x, a, null, w, yb, bot, true, passed);
  }
  // Meta: columna a cuadros con brillo dorado.
  function finish(x, fx, top, h, sq) {
    x.save(); x.shadowColor = '#ffd23f'; x.shadowBlur = sq * 1.5;
    x.fillStyle = '#ffd23f'; x.fillRect(fx - sq - 3, top, sq * 2 + 6, h); x.restore();
    for (let r = 0; r * sq < h; r++) for (let c = 0; c < 2; c++) {
      x.fillStyle = (r + c) % 2 ? '#111' : '#fff';
      x.fillRect(fx - sq + c * sq, top + r * sq, sq, Math.min(sq, h - r * sq));
    }
  }
  // Bola: esfera brillante con estela; si choca, anillo rojo.
  function ball(x, bx, by, r, color, bump, trail) {
    if (trail) trail.forEach((p, i) => {
      const f = (i + 1) / (trail.length + 1);
      x.globalAlpha = f * 0.35; x.fillStyle = color;
      x.beginPath(); x.arc(p[0], p[1], r * (0.35 + 0.6 * f), 0, 7); x.fill();
    });
    x.globalAlpha = 1;
    x.save(); x.shadowColor = bump ? '#ff4d5e' : color; x.shadowBlur = r * (bump ? 2.2 : 1.4);
    const g = x.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, color); g.addColorStop(1, shade(color, -0.55));
    x.fillStyle = g; x.beginPath(); x.arc(bx, by, r, 0, 7); x.fill(); x.restore();
    x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.ellipse(bx - r * 0.32, by - r * 0.42, r * 0.28, r * 0.16, -0.5, 0, 7); x.fill();
    if (bump) { x.strokeStyle = 'rgba(255,77,94,.9)'; x.lineWidth = Math.max(2, r * 0.18); x.beginPath(); x.arc(bx, by, r * 1.45, 0, 7); x.stroke(); }
  }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16), f = (v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }
  return { rr, bg, wall, finish, ball };
})();
