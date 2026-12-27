'use strict';
// v0.40: Bewegung und Wischen. Seit v0.41 gibt es nur vier Seiten und ein Blatt: Seiten blenden über, Blätter lassen sich herunterziehen.
// Grundsatz: Die Seite wechselt sofort, bewegt wird nur das Bild davon. Ein zweiter Tipp wartet also nie auf eine Animation.
const EASE = 'cubic-bezier(.22,1,.36,1)';
// WebView vor 99 kennt roundRect nicht: eckige Striche statt Abbruch, sonst fehlt das ganze Lineal
CanvasRenderingContext2D.prototype.roundRect ??= function (x, y, w, h) { this.rect(x, y, w, h); };

const Nav = (() => {
  const page = () => document.querySelector('body > .page:not([hidden])');
  const fade = el => { if (el && !RM.matches && !document.hidden) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: EASE }); };
  // fn wechselt die Seite oder baut ihren Inhalt um
  function go(fn) { const a = page(); fn(); const b = page(); fade(b); if (a !== b) grow(b); }
  // Innerhalb einer Seite umschalten (Woche, Ansicht): der Inhalt rückt kurz nach
  function step(el, dir = 0) {
    if (el && !RM.matches) el.animate([{ opacity: .2, transform: `translateX(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE });
  }

  // Balken wachsen beim Öffnen von unten, leicht versetzt. Gezeichnete Diagramme (canvas) laufen von links ein.
  const BARS = '.cols i, .dots span, .w4, .pgs, .wob i, .rp-chart rect, .pg-hb';
  function grow(root) {
    if (!root || RM.matches) return;
    const at = new Map(), o = { easing: EASE, fill: 'backwards' };
    root.querySelectorAll(BARS).forEach(e => { if (!e.parentNode) return;
      const box = e.closest('.cols, .dots, .pg-12, .wobars, svg, .pg-dl'), i = at.get(box) || 0; at.set(box, i + 1);
      e.animate([{ transform: e.matches('.pg-hb') ? 'scaleX(0)' : 'scaleY(0)' }, { transform: 'none' }], { ...o, duration: 420, delay: 90 + Math.min(i * 24, 260) }); });
    root.querySelectorAll('canvas').forEach(c => { if (c.offsetParent) c.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], { ...o, duration: 520, delay: 90 }); });
  }

  // ---------- Finger: gemeinsamer Ablauf für alles, was man ziehen kann ----------
  // begin(Berührung) liefert { axis, move(d), end(fertig, v) } oder null. d = Weg in px, fertig = weit oder schnell genug.
  function drag(el, begin) {
    let D = null;
    el.addEventListener('touchstart', e => { D = null; if (e.touches.length > 1) return;
      const t = e.touches[0], h = begin(e, t); if (h) D = { h, x: t.clientX, y: t.clientY, on: false, p: [] }; }, { passive: true });
    el.addEventListener('touchmove', e => { if (!D) return;
      const t = e.touches[0], dx = t.clientX - D.x, dy = t.clientY - D.y, a = D.h.axis === 'x' ? dx : dy, b = D.h.axis === 'x' ? dy : dx;
      if (!D.on) { if (Math.abs(a) < 8 && Math.abs(b) < 8) return;
        if (Math.abs(b) > Math.abs(a) || (D.h.sign && Math.sign(a) !== D.h.sign)) { D = null; return; }
        D.on = true; D.h.start && D.h.start(); }
      D.p.push([e.timeStamp, a]); while (D.p.length > 2 && e.timeStamp - D.p[0][0] > 80) D.p.shift();
      D.h.move(D.h.sign ? Math.max(0, a * D.h.sign) : a); }, { passive: true });
    const end = e => { if (!D) return; const d = D; D = null; if (!d.on) return;
      const [a, b] = [d.p[0], d.p[d.p.length - 1]], v = e.type === 'touchcancel' || b[0] === a[0] || e.timeStamp - b[0] > 80 ? 0 : (b[1] - a[1]) / (b[0] - a[0]);
      d.h.end(e.type === 'touchcancel' ? 0 : b[1], v); };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  const settle = (el, from, to, v, done) => { if (RM.matches) return done();
    const ms = Math.max(140, Math.min(300, 420 / (1 + Math.abs(v) * 1.4))); el.animate([{ transform: from }, { transform: to }], { duration: ms, easing: EASE, fill: 'forwards' }).onfinish = e => { done(); e.target.cancel(); }; };

  // Zurückwischen vom linken Rand: die oberste Vollbild-Seite folgt dem Finger, im Blatt der Inhalt, wenn man aus einer Liste kam
  function backLayer() {
    const open = [...document.querySelectorAll('.full:not([hidden]), .sheetbg:not([hidden]):not(#sh), #rstory:not([hidden])')], t = open[0];
    if (!t) return sheetFrom.length ? document.querySelector('#shBox > section:not([hidden])') : null;
    return open.length === 1 && t.matches('.full') && t.id !== 'onb' ? t : null;
  }
  drag(document, (e, t) => {
    const el = t.clientX > 28 ? null : backLayer(); if (!el) return null;
    return { axis: 'x', sign: 1, start: () => el.classList.add('nomv'), move: d => { el.style.transform = `translateX(${d}px)`; },
      end(d, v) { const ok = d > innerWidth * .35 || (v > .5 && d > 24);
        settle(el, el.style.transform, ok ? 'translateX(100%)' : 'none', v, () => { if (ok) { haptic('light'); handleBack(); } el.style.transform = ''; void el.offsetWidth; el.classList.remove('nomv'); }); } };
  });

  // Android ab 14: Beim Zurückwischen folgt das, was gleich zugeht, ein Stück dem Finger. p = 0 bis 1, null = abgebrochen
  let pk = null;
  const pkEnd = q => { q.el.style.transform = ''; void q.el.offsetWidth; (q.bg || q.el).classList.remove('nomv'); };
  function peek(p) {
    if (p == null) { const q = pk; pk = null; if (q) settle(q.el, q.el.style.transform, 'none', 0, () => pkEnd(q)); return; }
    if (!pk) { const bg = [...document.querySelectorAll('.sheetbg:not([hidden]):not(#sh)')][0] || $('sh'), el = !bg.hidden && (bg.id !== 'sh' || !sheetFrom.length && !backLayer()) ? bg.querySelector('.sheet, .asheet') : backLayer();
      if (!el || RM.matches) return; pk = { el, bg: el.matches('.sheet, .asheet') && bg }; (pk.bg || el).classList.add('nomv'); }
    pk.el.style.transform = pk.bg ? `translateY(${(p * 22).toFixed(1)}%)` : `translateX(${(p * 28).toFixed(1)}%)`;
  }
  function back(fn) { const q = pk; pk = null; if (!q) return fn(); settle(q.el, q.el.style.transform, q.bg ? 'translateY(100%)' : 'translateX(100%)', 1, () => { fn(); pkEnd(q); }); }

  // Blätter lassen sich überall herunterziehen und schließen wie beim Antippen der Fläche dahinter. Heruntergescrollt führt der Finger erst zum Anfang zurück
  const pulls = s => s.scrollTop <= 0;
  document.querySelectorAll('.sheetbg').forEach(bg => drag(bg, (e, t) => {
    const s = e.target.closest('.sheet, .asheet'); if (!s || !pulls(s) || e.target.closest('input, textarea, select')) return null;
    return { axis: 'y', sign: 1, start: () => bg.classList.add('nomv'), move: d => { s.style.transform = `translateY(${d}px)`; bg.style.backgroundColor = `color-mix(in srgb, var(--scrim) ${Math.round(100 - Math.min(90, d / s.offsetHeight * 100))}%, transparent)`; },
      end(d, v) { const ok = d > Math.min(140, s.offsetHeight * .4) || (v > .6 && d > 24);
        settle(s, s.style.transform, ok ? 'translateY(100%)' : 'none', v, () => {
          if (ok) { haptic('light'); bg.click(); }
          s.style.transform = bg.style.backgroundColor = ''; void bg.offsetWidth; bg.classList.remove('nomv'); }); } };
  }));

  // ---------- Nachgeben am Rand ----------
  // Passt alles auf den Bildschirm oder ist man am Ende angekommen, dehnt sich die Seite vom Rand aus und federt zurück, wie auf Android.
  // So antwortet jede Seite auf den Finger, auch wenn es nichts zu scrollen gibt.
  drag(document, (e, t) => {
    if (RM.matches || e.target.closest('.ruler, .tabbar, .runbar, #hWeek') || e.target === document.activeElement && e.target.matches('input, textarea')) return null;
    const box = e.target.closest('.sheet, .asheet, .full, .rp-story'); if (!box && e.target.closest('.sheetbg')) return null;
    const el = !box ? page() : box.matches('.sheet.big') ? box.querySelector(':scope > section:not([hidden])') : box; if (!el) return null;
    const sc = box || document.scrollingElement, down = !(box && (box.matches('.rp-story') || box.closest('.sheetbg') && pulls(box)));   // dort schließt Herunterziehen
    const edge = s => s > 0 ? down && sc.scrollTop <= 0 : !hcShuts(box) && sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 1;
    let on = 0, from = 0, last = 0;
    return { axis: 'y', move(d) {
        const s = Math.sign(d - last); if (!on && s && edge(s)) { on = s; from = last; el.style.transformOrigin = s > 0 ? '50% 0' : '50% 100%'; }
        last = d; const x = (d - from) * on; if (x <= 0) on = 0;
        el.style.transform = on ? `scaleY(${(1 + .08 * (1 - Math.exp(-x / 260))).toFixed(4)})` : ''; },
      end() { const a = el.style.transform; if (!a) return; el.style.transform = ''; el.animate([{ transform: a }, { transform: 'none' }], { duration: 420, easing: EASE }); } };
  });

  // Finger auf einem Diagramm: seitlich ziehen zeigt den Wert je Balken, senkrecht scrollt weiter
  let tip = null, on = null, last = -1;
  const hideTip = (ms = 0) => { clearTimeout(hideTip.t); hideTip.t = setTimeout(() => { if (tip) tip.classList.add('off'); if (on) { on.classList.remove('on'); on.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); } on = null; last = -1; }, ms); };
  function scrub(c, x) {
    const r = c.getBoundingClientRect();
    const P = c.nodeName === 'CANVAS' ? (c._tips || []).map(p => ({ x: r.left + p.x, t: p.t })) : [...c.children].filter(k => k.dataset.tip).map(k => { const q = k.getBoundingClientRect(); return { x: q.left + q.width / 2, t: k.dataset.tip, k }; });
    if (!P.length) return;
    clearTimeout(hideTip.t);
    const i = P.reduce((a, p, k) => Math.abs(p.x - x) < Math.abs(P[a].x - x) ? k : a, 0); if (on === c && i === last) return;
    if (on && on !== c) on.classList.remove('on');
    on = c; last = i; haptic('light');
    if (P[i].k) { c.classList.add('on'); [...c.children].forEach(k => k.classList.toggle('sel', k === P[i].k)); }
    if (!tip) { tip = document.createElement('div'); tip.id = 'tip'; tip.setAttribute('aria-hidden', 'true'); document.body.append(tip); }
    const [v, l] = P[i].t.split('|'); tip.innerHTML = `<b>${esc(v)}</b><span>${esc(l)}</span><i></i>`; tip.classList.remove('off');
    const w = tip.offsetWidth, h = tip.offsetHeight, left = Math.max(8, Math.min(innerWidth - w - 8, P[i].x - w / 2)), top = Math.max(8, r.top - h - 8);
    tip.style.transform = `translate(${left}px,${top}px)`; tip.style.setProperty('--x', P[i].x - left + 'px'); tip.style.setProperty('--len', (P[i].k ? Math.max(0, r.top - top - h) : Math.max(0, r.bottom - top - h - 8)) + 'px');
  }
  drag(document, (e, t) => { const c = e.target.closest('[data-scrub]'); if (!c || t.clientX <= 28) return null; return { axis: 'x', move: d => scrub(c, t.clientX + d), end: () => hideTip(900) }; });
  addEventListener('scroll', () => { if (on) hideTip(); }, { passive: true });

  // Ganze Karte antippbar, wenn sie einen Pfeil hat. Der Pfeil bleibt der Knopf für Vorlesefunktion und Tastatur.
  document.addEventListener('click', e => {
    const d = e.target.closest('[data-scrub]'); if (d) { if (d.dataset.wk == null || !pgShowWeek(d, e.clientX)) { scrub(d, e.clientX); hideTip(1800); } return; }   // Antippen zeigt den Wert, bei den Wochen gleich die ganze Woche
    const c = e.target.closest('.otile'); if (!c || e.target.closest('button, a, input, select, summary')) return;
    const a = c.querySelector(':scope > .ohead > .oarrow'); if (a) a.click();
  });
  return { go, step, grow, fade, drag, settle, peek, back };
})();

// ---------- Regler im Bild der Höhenleiter ----------
// 1 Strich = 1 Schritt. Man schiebt die Striche unter der Marke durch, jeder ist zu spüren, jeder zehnte stärker. Schwung und Einrasten kommen vom Scrollen.
// Der Wert steht im <input type=range> darunter, damit Tastatur und Vorlesefunktion ihn genauso ändern.
const RULER_GAP = 13;
// out: wo der Wert steht. In den Einstellungen ist das die Kachel darüber, gespeichert wird, wenn die Striche stehen.
function ruler(inp, out = inp.parentElement.parentElement.querySelector('.oval b')) {
  const box = inp.parentElement, v = box.classList.contains('v'), min = +inp.min, max = +inp.max;
  const cv = document.createElement('canvas'), rs = document.createElement('div'); rs.className = 'rs'; rs.tabIndex = -1; rs.innerHTML = '<i></i>'.repeat(max - min + 1); cv.setAttribute('aria-hidden', 'true'); box.append(cv, rs);
  const pos = () => v ? rs.scrollTop : rs.scrollLeft, val = () => v ? max - pos() / RULER_GAP : min + pos() / RULER_GAP;   // senkrecht stehen große Werte oben
  let user = false;   // nur der Finger stellt den Wert ein, nicht das Scrollen, wenn sich die Seite umbaut
  const place = () => { user = false; rs.scrollTo({ [v ? 'top' : 'left']: (v ? max - inp.value : inp.value - min) * RULER_GAP, behavior: 'instant' }); };
  let grown = 1, raf = 0, save;
  const draw = () => {
    raf = 0; const w = box.clientWidth, h = box.clientHeight, d = devicePixelRatio || 1, css = getComputedStyle(box), col = n => css.getPropertyValue(n).trim(); if (!w || !h) return;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    const at = val(), mid = (v ? h : w) / 2, m = Math.min(max, Math.max(min, Math.round(at))), n = Math.ceil(mid / RULER_GAP) + 1;
    c.font = '500 13px ' + col('--font'); c.textAlign = v ? 'left' : 'center'; c.textBaseline = 'middle';
    for (let k = Math.max(min, m - n); k <= Math.min(max, m + n); k++) {
      const o = k - at, s = mid + (v ? -o : o) * RULER_GAP, len = ((k % 10 ? k % 5 ? 24 : 34 : 46) + 58 * Math.exp(-o * o / 5)) * grown, t = k === m ? 4 : 2.5;
      c.fillStyle = col(k === m ? '--acc-o' : k < m ? '--fg' : '--c3'); c.beginPath(); v ? c.roundRect(0, s - t / 2, len, t, t / 2) : c.roundRect(s - t / 2, h - len, t, len, t / 2); c.fill();
      if (k % 10 === 0 && Math.abs(o) > 3) { c.fillStyle = col('--t2'); c.globalAlpha = Math.min(1, grown); v ? c.fillText(k, len + 10, s) : c.fillText(k, s, h - len - 12); c.globalAlpha = 1; }
    }
  };
  const ask = () => { raf = raf || requestAnimationFrame(draw); };
  rs.onscroll = () => { const n = Math.min(max, Math.max(min, Math.round(val()))); ask();
    if (user && n !== +inp.value) { inp.value = out.textContent = n; haptic(n % 10 ? 'light' : 'medium'); clearTimeout(save); save = setTimeout(() => inp.dispatchEvent(new Event('change')), 250); } };
  rs.onpointerdown = rs.onwheel = () => { user = true; };
  inp.oninput = () => { out.textContent = inp.value; place(); ask(); };
  new ResizeObserver(() => { if (box.offsetParent) { place(); ask(); } }).observe(box);
  box._show = () => { out.textContent = inp.value; place(); if (RM.matches) { grown = 1; return ask(); }
    const t0 = performance.now(), go = now => { const p = Math.min(1, (now - t0) / 700), q = 1 - p; grown = 1 - q * q * q * Math.cos(p * 5); draw(); if (p < 1 && box.offsetParent) requestAnimationFrame(go); else { grown = 1; ask(); } }; go(t0); };
}
const showRuler = inp => inp.parentElement._show();
