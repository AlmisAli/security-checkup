// The page background: slow fields of green, amber, blue, teal and violet light
// drifting behind the page, gathering toward the pointer. Served as /bg.js and
// loaded with a plain script tag so the page keeps a strict
// Content-Security-Policy with no inline script.

export const BACKGROUND_JS = String.raw`(function () {
  var canvas = document.getElementById('bg');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var dpr = 1, w = 0, h = 0, raf = 0, last = 0, t = 0;

  // Each field wanders on its own slow path and leans toward the pointer.
  var FIELDS = [
    { color: '16,185,129',  cx: 0.18, cy: 0.18, r: 0.62 },  // green
    { color: '245,158,11',  cx: 0.82, cy: 0.22, r: 0.52 },  // amber
    { color: '59,130,246',  cx: 0.70, cy: 0.78, r: 0.58 },  // blue
    { color: '13,148,136',  cx: 0.30, cy: 0.62, r: 0.48 },  // teal
    { color: '139,92,246',  cx: 0.55, cy: 0.45, r: 0.42 }   // violet
  ];
  var fields = FIELDS.map(function (f, i) {
    return {
      color: f.color,
      cx: f.cx, cy: f.cy, r: f.r,
      ax: 0.06 + Math.random() * 0.10,
      ay: 0.06 + Math.random() * 0.10,
      sx: 0.00006 + Math.random() * 0.00012,
      sy: 0.00007 + Math.random() * 0.00013,
      phase: i * 1.7 + Math.random()
    };
  });

  var mouse = { x: -9999, y: -9999 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, window.innerWidth);
    h = Math.max(1, window.innerHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    var i, f, x, y, r, g;
    for (i = 0; i < fields.length; i++) {
      f = fields[i];
      x = (f.cx + Math.sin(t * f.sx + f.phase) * f.ax) * w;
      y = (f.cy + Math.cos(t * f.sy + f.phase * 1.6) * f.ay) * h;
      if (mouse.x > -9999) {
        x += (mouse.x - x) * 0.07;
        y += (mouse.y - y) * 0.07;
      }
      r = Math.max(w, h) * f.r;
      g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + f.color + ',0.50)');
      g.addColorStop(0.45, 'rgba(' + f.color + ',0.19)');
      g.addColorStop(1, 'rgba(' + f.color + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (mouse.x > -9999) {
      var halo = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 230);
      halo.addColorStop(0, 'rgba(16,185,129,0.22)');
      halo.addColorStop(1, 'rgba(16,185,129,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 230, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(now) {
    var dt = Math.min(48, now - (last || now));
    last = now;
    t += dt;
    draw();
    raf = window.requestAnimationFrame(loop);
  }

  function start() {
    if (raf) return;
    if (reduceQuery && reduceQuery.matches) { draw(); return; }
    last = 0;
    raf = window.requestAnimationFrame(loop);
  }

  function stop() {
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  window.addEventListener('pointerdown', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  document.addEventListener('pointerleave', function () { mouse.x = -9999; mouse.y = -9999; });
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
  if (reduceQuery && reduceQuery.addEventListener) {
    reduceQuery.addEventListener('change', function () { stop(); start(); });
  }
  resize();
  start();
})();`;
