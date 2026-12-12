/* Schémas animés du blog (anime.js, licence MIT) : souffle et registres */
(function () {
  'use strict';
  var A = window.anime;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  /* ---------- Souffle : une phrase chantée, du début à la fin ---------- */
  var sf = document.getElementById('fig-souffle');
  if (sf) {
    var svg = sf.querySelector('svg');
    var P0 = [40, 50], P1 = [150, 80], P2 = [280, 150], P3 = [380, 205], UTILE = 125;
    var bz = function (t, i) { var u = 1 - t; return u*u*u*P0[i] + 3*u*u*t*P1[i] + 3*u*t*t*P2[i] + t*t*t*P3[i]; };
    var g = el('g', { 'aria-hidden': 'true' }, svg);
    var gap = el('line', { 'stroke-width': 5, 'stroke-linecap': 'round', opacity: 0.85 }, g);
    var head = el('line', { y1: 30, y2: 215, 'stroke-width': 1.5, 'stroke-dasharray': '3 4', class: 'd-axis' }, g);
    var dLung = el('circle', { r: 6, class: 'f-lap' }, g);
    var dUtile = el('circle', { r: 6, class: 'f-em' }, g);
    var range = sf.querySelector('input[type="range"]');
    var out = sf.querySelector('.out');
    var btn = sf.querySelector('button');
    function render(t) {
      var x = bz(t, 0), y = bz(t, 1);
      head.setAttribute('x1', x); head.setAttribute('x2', x);
      dLung.setAttribute('cx', x); dLung.setAttribute('cy', y);
      dUtile.setAttribute('cx', x); dUtile.setAttribute('cy', UTILE);
      gap.setAttribute('x1', x); gap.setAttribute('x2', x); gap.setAttribute('y1', y); gap.setAttribute('y2', UTILE);
      var d = UTILE - y;
      gap.setAttribute('class', d > 0 ? 'd-lap' : 'd-gold');
      gap.style.display = Math.abs(d) < 8 ? 'none' : '';
      if (range) range.value = Math.round(t * 100);
      if (out) out.textContent = d > 18
        ? 'Début de phrase : les poumons poussent plus fort qu’il ne faut. Les muscles de l’inspiration freinent, on garde les côtes ouvertes.'
        : d < -18
        ? 'Fin de phrase : la poussée naturelle ne suffit plus. Les abdominaux et les intercostaux internes prennent le relais, doucement.'
        : 'Entre les deux : le relais se passe progressivement. On ne doit pas l’entendre.';
    }
    var state = { t: 0 }, anim = null;
    render(0);
    if (range) range.addEventListener('input', function () { if (anim) anim.pause(); state.t = range.value / 100; render(state.t); });
    if (btn) btn.addEventListener('click', function () {
      if (anim) anim.pause();
      if (reduce || !A) { state.t = 1; render(1); return; }
      state.t = 0;
      anim = A.animate(state, { t: 1, duration: 6000, ease: 'linear', onUpdate: function () { render(state.t); } });
    });
  }

  /* ---------- Registres : les cordes vibrent (au ralenti) ---------- */
  var rg = document.getElementById('fig-registres');
  if (rg && A) {
    var b = rg.querySelector('button[data-vibre]');
    var anims = [];
    function vib(groupId, amp, closedShare, dur) {
      var grp = document.getElementById(groupId); if (!grp) return;
      var paths = grp.querySelectorAll('path'), line = grp.querySelector('line');
      var open = dur * (1 - closedShare) / 2, closed = dur * closedShare;
      [[paths[0], -1], [paths[1], 1]].forEach(function (p) {
        anims.push(A.animate(p[0], { translateX: [
          { to: p[1] * amp, duration: open, ease: 'inOutSine' },
          { to: 0, duration: open, ease: 'inOutSine' },
          { to: 0, duration: closed }
        ], loop: true, autoplay: false }));
      });
      anims.push(A.animate(line, { opacity: [
        { to: 0.15, duration: open * 0.3 },
        { to: 0.15, duration: open * 1.7 },
        { to: 1, duration: 80 },
        { to: 1, duration: Math.max(0, closed - 80) }
      ], loop: true, autoplay: false }));
    }
    vib('reg-m1', 16, 0.5, 1400);
    vib('reg-m2', 9, 0.15, 900);
    var playing = false;
    b.addEventListener('click', function () {
      playing = !playing;
      anims.forEach(function (a) { playing ? a.play() : a.pause(); });
      b.setAttribute('aria-pressed', playing ? 'true' : 'false');
      b.textContent = playing ? 'Arrêter' : 'Faire vibrer (au ralenti)';
    });
  }
})();
