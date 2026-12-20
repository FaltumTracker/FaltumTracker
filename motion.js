'use strict';
// v0.40: Bewegung und Wischen. Seitenübergänge, Zurückwischen vom Rand, Blätter herunterziehen, Karten antippen.
// Grundsatz: Die Seite wechselt sofort, bewegt wird nur das Bild davon. Ein zweiter Tipp wartet also nie auf eine Animation.
const EASE = 'cubic-bezier(.22,1,.36,1)';

const Nav = (() => {
  const trail = [];        // je Ebene das Bild der Seite, von der man kam: { g, y, key }
  let nested = false, quiet = false, stop = null;
  const page = () => document.querySelector('body > .page:not([hidden])');
  const key = p => p.id + '|' + (viewed ? viewed.start : '') + '|' + [...p.querySelectorAll('h1')].filter(h => h.offsetParent).map(h => h.textContent).join('|');

  // Bild der Seite: eine Kopie in einem festen Rahmen, an derselben Stelle gescrollt. Sie reagiert auf nichts.
  function snap(p) {
    const g = document.createElement('div'), c = p.cloneNode(true), r = p.getBoundingClientRect();
    g.className = 'mvg'; g.inert = true; g.setAttribute('aria-hidden', 'true');
    g.style.left = r.left + 'px'; g.style.width = r.width + 'px'; g._y = scrollY;
    const A = p.querySelectorAll('canvas, input, select'), B = c.querySelectorAll('canvas, input, select');
    A.forEach((a, i) => { const b = B[i]; if (a.nodeName !== 'CANVAS') b.value = a.value; else if (a.width && a.offsetParent) b.getContext('2d').drawImage(a, 0, 0); });
    g.append(c); return g;
  }
  const show = (g, top) => { g.classList.toggle('top', top); document.body.append(g); g.scrollTop = g._y; };
  const lift = (p, on) => { p.classList.toggle('mv', on); if (on) p.style.setProperty('--by', scrollY + 'px'); else p.style.removeProperty('--by'); };

  // dir: 1 = eine Ebene tiefer, −1 = zurück, 0 = anderer Tab. fn wechselt die Seite.
  function go(dir, fn) {
    if (nested) return fn();
    if (stop) stop();
    const old = page(); if (!old) return fn();
    const k = key(old), y = scrollY, top = dir === -1 ? trail.pop() : null;
    const move = !quiet && !RM.matches && !document.hidden, wide = innerWidth > 760;
    const g = dir === 1 || (dir === -1 && move && !wide) ? snap(old) : null;
    nested = true; Nav.dir = dir; try { fn(); } finally { nested = false; Nav.dir = 0; }
    const now = page(), k2 = key(now), same = k2 === k;
    if (dir === 0) { if (!same) trail.length = 0; }
    else if (dir === 1 && !same) trail.push({ g, y, key: k });
    if (top && top.key === k2) window.scrollTo(0, top.y);   // zurück: an dieselbe Stelle der Liste
    if (!move || same) return;
    if (dir >= 0) grow(now, dir);
    const A = [], run = (el, f, ms) => A.push(el.animate(f, { duration: ms, easing: EASE, fill: 'backwards' }));
    const side = x => `translateX(${x})`;
    if (dir === 0 || wide) run(now, [{ opacity: 0 }, { opacity: 1 }], 160);
    else if (dir === 1) { show(g, false); lift(now, true);
      run(now, [{ transform: side('100%') }, { transform: 'none' }], 340); run(g, [{ transform: 'none', opacity: 1 }, { transform: side('-25%'), opacity: .4 }], 340); }
    else { show(g, true);
      run(g, [{ transform: 'none' }, { transform: side('100%') }], 300); run(now, [{ transform: side('-25%'), opacity: .4 }, { transform: 'none', opacity: 1 }], 300); }
    const end = stop = () => { if (stop !== end) return; stop = null; A.forEach(a => a.cancel()); if (g) g.remove(); lift(now, false); };
    A[0].onfinish = end;
  }
  // Innerhalb einer Seite umschalten (Woche, Ansicht): der Inhalt rückt kurz nach
  function step(el, dir = 0) {
    if (el && !RM.matches) el.animate([{ opacity: .2, transform: `translateX(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE });
  }

  // Balken wachsen beim Öffnen von unten, leicht versetzt. Gezeichnete Diagramme (canvas) laufen von links ein.
  const BARS = '.dbar i, .pgs, .pg-mon .bar, .wob i, .rp-chart rect, .pg-hb';
  function grow(root, dir = 0) {
    if (!root || RM.matches) return;
    const at = new Map(), o = { easing: EASE, fill: 'backwards' };
    root.querySelectorAll(BARS).forEach(e => { if (!e.parentNode) return;
      const box = e.closest('.dchart, .pg-days, .pg-mon, .pg-12, .wobars, svg, .pg-dl'), i = at.get(box) || 0; at.set(box, i + 1);
      e.animate([{ transform: e.matches('.pg-hb') ? 'scaleX(0)' : 'scaleY(0)' }, { transform: 'none' }], { ...o, duration: 420, delay: 90 + Math.min(i * 24, 260) }); });
    root.querySelectorAll('canvas').forEach(c => { if (c.offsetParent) c.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], { ...o, duration: 520, delay: dir === 1 ? 300 : 90 }); });   // erst nach dem Hineinschieben
  }
  const rungs = root => { if (!RM.matches) root.querySelectorAll('.l3r').forEach(l => [...l.querySelectorAll('.on')].reverse().forEach((e, i) => e.animate([{ opacity: .12 }, { opacity: 1 }], { duration: 180, delay: i * 26, fill: 'backwards' }))); };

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

  // Zurückwischen: überall dort, wo es ein Zurück gibt. Die Seite folgt dem Finger, darunter liegt die, von der man kam.
  function backLayer() {
    const open = [...document.querySelectorAll('.full:not([hidden]), .sheetbg:not([hidden]), #rstory:not([hidden])')];
    if (open.length) { const t = open[open.length - 1];
      return !t.matches('.full') || t.id === 'onb' || (t.id === 'profiles' && !profile) || (open.length > 1 && t.id !== 'shareBg') ? null : t; }
    if (session && liveOpen && tab === 'train' && !viewed) return null;
    return viewed || tab === 'set' || tab === 'hist' || (tab === 'prog' && pgView !== 'home') || (tab === 'lab' && labDeep()) ? page() : null;
  }
  drag(document, (e, t) => {
    const all = tab === 'hist' && !viewed && !e.target.closest('.swrow, [data-scrub], .seg, .mcal, .full, .sheetbg, #rstory');   // im Verlauf von überall
    if (t.clientX > 28 && !all) return null;
    const el = backLayer(); if (!el) return null;
    let under = null; const isPage = el.matches('.page'), set = d => { el.style.transform = `translateX(${d}px)`; if (under) { const p = Math.min(1, d / innerWidth); under.style.transform = `translateX(${-25 * (1 - p)}%)`; under.style.opacity = .4 + .6 * p; } };
    return { axis: 'x', sign: 1,
      start() { if (stop) stop(); if (!isPage) el.classList.add('nomv'); else { under = (trail[trail.length - 1] || {}).g; if (under) show(under, false); lift(el, true); } },
      move: set,
      end(d, v) {
        const ok = d > innerWidth * .35 || (v > .5 && d > 24);
        if (under && !RM.matches) under.animate([{ transform: ok ? 'none' : 'translateX(-25%)', opacity: ok ? 1 : .4 }], { duration: 200, easing: EASE, fill: 'forwards' });
        settle(el, el.style.transform, ok ? 'translateX(100%)' : 'none', v, () => {
          if (ok) { haptic('light'); quiet = true; try { handleBack(); } finally { quiet = false; } }
          el.style.transform = ''; if (isPage) lift(el, false); else { void el.offsetWidth; el.classList.remove('nomv'); }
          if (under) { under.remove(); under.getAnimations().forEach(a => a.cancel()); under.style.transform = under.style.opacity = ''; }
        });
      } };
  });

  // Blätter lassen sich herunterziehen und schließen wie beim Antippen der Fläche dahinter
  document.querySelectorAll('.sheetbg').forEach(bg => drag(bg, (e, t) => {
    const s = e.target.closest('.sheet, .asheet'); if (!s || e.target.closest('input, textarea, select, canvas')) return null;
    if (s.scrollTop > 0 || (s.scrollHeight > s.clientHeight + 1 && t.clientY - s.getBoundingClientRect().top > 72)) return null;   // lange Blätter: nur oben anfassen
    return { axis: 'y', sign: 1, start: () => bg.classList.add('nomv'), move: d => { s.style.transform = `translateY(${d}px)`; bg.style.backgroundColor = `color-mix(in srgb, var(--scrim) ${Math.round(100 - Math.min(90, d / s.offsetHeight * 100))}%, transparent)`; },
      end(d, v) { const ok = d > Math.min(140, s.offsetHeight * .4) || (v > .6 && d > 24);
        settle(s, s.style.transform, ok ? 'translateY(100%)' : 'none', v, () => {
          if (ok) bg.click();
          s.style.transform = bg.style.backgroundColor = ''; void bg.offsetWidth; bg.classList.remove('nomv'); }); } };
  }));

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
    const d = e.target.closest('[data-scrub]'); if (d && !d.closest('.pg-card')) { scrub(d, e.clientX); hideTip(1800); return; }   // Antippen zeigt den Wert, außer die Karte führt weiter
    const c = e.target.closest('.otile'); if (!c || e.target.closest('button, a, input, select, summary')) return;
    const a = c.querySelector(':scope > .ohead > .oarrow'); if (a) a.click();
  });
  return { go, step, grow, rungs, drag, settle, trail, dir: 0 };
})();

// ---------- Regler im Bild der Höhenleiter ----------
// 1 Strich = 1 Schritt. Man schiebt die Striche unter der Marke durch, jeder ist zu spüren, jeder zehnte stärker. Schwung und Einrasten kommen vom Scrollen.
// Der Wert steht im <input type=range> darunter, damit Tastatur und Vorlesefunktion ihn genauso ändern.
const RULER_GAP = 13;
function ruler(inp) {
  const box = inp.parentElement, v = box.classList.contains('v'), min = +inp.min, max = +inp.max, out = box.parentElement.querySelector('.oval b');
  const cv = document.createElement('canvas'), rs = document.createElement('div'); rs.className = 'rs'; rs.tabIndex = -1; rs.innerHTML = '<i></i>'.repeat(max - min + 1); cv.setAttribute('aria-hidden', 'true'); box.append(cv, rs);
  const pos = () => v ? rs.scrollTop : rs.scrollLeft, val = () => v ? max - pos() / RULER_GAP : min + pos() / RULER_GAP;   // senkrecht stehen große Werte oben
  let user = false;   // nur der Finger stellt den Wert ein, nicht das Scrollen, wenn sich die Seite umbaut
  const place = () => { user = false; rs.scrollTo({ [v ? 'top' : 'left']: (v ? max - inp.value : inp.value - min) * RULER_GAP, behavior: 'instant' }); };
  let grown = 1, raf = 0;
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
    if (user && n !== +inp.value) { inp.value = out.textContent = n; haptic(n % 10 ? 'light' : 'medium'); } };
  rs.onpointerdown = rs.onwheel = () => { user = true; };
  inp.oninput = () => { out.textContent = inp.value; place(); ask(); };
  new ResizeObserver(() => { if (box.offsetParent) { place(); ask(); } }).observe(box);
  box._show = () => { out.textContent = inp.value; place(); if (RM.matches) { grown = 1; return ask(); }
    const t0 = performance.now(), go = now => { const p = Math.min(1, (now - t0) / 700), q = 1 - p; grown = 1 - q * q * q * Math.cos(p * 5); draw(); if (p < 1 && box.offsetParent) requestAnimationFrame(go); else { grown = 1; ask(); } }; go(t0); };
}
const showRuler = inp => inp.parentElement._show();
