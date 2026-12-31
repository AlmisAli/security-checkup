// The page background: a slow drift of dots joined by faint lines, which lean
// away from the pointer. Served as /bg.js and loaded with a plain script tag so
// the page keeps a strict Content-Security-Policy with no inline script.

export const BACKGROUND_JS = String.raw`(function () {
  var canvas = document.getElementById('bg');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var dpr = 1, w = 0, h = 0, points = [], raf = 0, last = 0;
  var mouse = { x: -9999, y: -9999 };
  var LINK = 132, MLINK = 170, SPEED = 0.14, REPEL = 110;

  function make() {
    return {
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * SPEED,
      vy: (Math.random() - 0.5) * SPEED,
      r: 1 + Math.random() * 1.3
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var target = Math.round(Math.min(80, Math.max(24, (w * h) / 28000)));
    while (points.length > target) points.pop();
    while (points.length < target) points.push(make());
    draw();
  }

  function step(dt) {
    var f = dt / 16.67;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      p.x += p.vx * f;
      p.y += p.vy * f;
      if (p.x < -20) p.x = w + 20; else if (p.x > w + 20) p.x = -20;
      if (p.y < -20) p.y = h + 20; else if (p.y > h + 20) p.y = -20;
      var dx = p.x - mouse.x, dy = p.y - mouse.y;
      var d2 = dx * dx + dy * dy;
      if (d2 < REPEL * REPEL && d2 > 0.01) {
        var d = Math.sqrt(d2);
        var push = (1 - d / REPEL) * 0.7 * f;
        p.x += (dx / d) * push;
        p.y += (dy / d) * push;
      }
    }
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    var i, j, a, b, dx, dy, dist;
    for (i = 0; i < points.length; i++) {
      a = points[i];
      for (j = i + 1; j < points.length; j++) {
        b = points[j];
        dx = a.x - b.x;
        dy = a.y - b.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < LINK) {
          ctx.strokeStyle = 'rgba(21,26,33,' + (0.10 * (1 - dist / LINK)).toFixed(3) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    if (mouse.x > -9999) {
      for (i = 0; i < points.length; i++) {
        a = points[i];
        dx = a.x - mouse.x;
        dy = a.y - mouse.y;
        dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < MLINK) {
          ctx.strokeStyle = 'rgba(23,96,60,' + (0.18 * (1 - dist / MLINK)).toFixed(3) + ')';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.stroke();
        }
      }
    }
    ctx.fillStyle = 'rgba(21,26,33,0.20)';
    for (i = 0; i < points.length; i++) {
      a = points[i];
      ctx.beginPath();
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(t) {
    var dt = Math.min(48, t - (last || t));
    last = t;
    step(dt);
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
  document.addEventListener('pointerleave', function () { mouse.x = -9999; mouse.y = -9999; });
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
  if (reduceQuery && reduceQuery.addEventListener) {
    reduceQuery.addEventListener('change', function () { stop(); start(); });
  }
  resize();
  start();
})();`;
