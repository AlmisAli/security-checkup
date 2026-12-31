// Small page script: on a touch screen there is no hover, so a tap lights the
// card under the finger for a moment. Served as /ui.js, same strict CSP rules as
// the background: no inline script anywhere.

export const UI_JS = String.raw`(function () {
  var lit = null;
  var timer = 0;

  function clear() {
    if (lit) lit.classList.remove('lit');
    lit = null;
  }

  document.addEventListener('pointerdown', function (event) {
    var target = event.target;
    var card = target && target.closest ? target.closest('.card') : null;
    if (!card) return;
    clear();
    lit = card;
    card.classList.add('lit');
    window.clearTimeout(timer);
    timer = window.setTimeout(clear, 1400);
  }, { passive: true });
})();`;
