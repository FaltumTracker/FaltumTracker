'use strict';
// v0.41 (20.12.2026, Wunsch Max): Karten, die antworten. Oben nur die Rechnung, gleich in iphone/FaltumKern/…/Karten.swift (Soll-Werte: iphone/Vergleich/erzeugen.mjs).
// Braucht app.js und progress.js.

// ---------- Rechnen ----------
// Unterschied zweier Höhen, wie sie dastehen: 45,7 und 47,3 ergeben 1,6, auch wenn es ungerundet 1,54 sind
const cmDiff = (a, b) => (Math.round(a * 10) - Math.round(b * 10)) / 10;
// Eine Karte je Training, neuestes zuerst. Verglichen wird mit dem Bestwert davor, sonst mit dem letzten Training der gleichen Art, sonst mit dem Training davor.
// mit: das Training, mit dem verglichen wird
function cardList(list = realSessions()) {
  const L = list.filter(s => jumpsOf(s).length).sort((a, b) => b.start - a.start), top = L.map(s => Math.max(...jumpsOf(s).map(j => j.h)));
  const max = []; for (let i = L.length - 1; i >= 0; i--) max[i] = Math.max(top[i], max[i + 1] ?? 0);   // Bestwert von diesem Training an rückwärts
  return L.map((s, i) => {
    let v = i + 1; while (v < L.length && L[v].start === s.start) v++;   // das Training davor
    const J = jumpsOf(s), h = top[i], alt = max[v] ?? null, art = KIND_ZU[s.kind] ? L.findIndex((x, n) => n >= v && x.kind === s.kind) : -1, q = art < 0 ? v : art, pt = top[q] ?? null;
    const min = Math.round(durOf(s) / 60000), time = !s.end ? '' : min < 60 ? `${Math.max(1, min)} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;
    const pb = alt != null && h > alt;
    return { id: s.id, t: s.start, kind: s.kind || '', h, best: Math.max(h, alt ?? 0), sub: [`${J.length} ${J.length === 1 ? 'Sprung' : 'Sprünge'}`, `Schnitt ${nf(mean(J.map(j => j.h)))} cm`, time].filter(Boolean).join(' · '),
      d: alt == null ? null : cmDiff(h, pb ? alt : pt), pb, dt: alt == null ? '' : pb ? `neuer Bestwert · vorher ${nf(alt)} cm` : `${art < 0 ? 'zum Training' : KIND_ZU[s.kind]} davor (${nf(pt)} cm)`, mit: alt == null ? null : L[pb ? top.indexOf(alt, v) : q].id };
  });
}

// Zwei Trainings nebeneinander: Wert in a, Wert in b, Unterschied. Farbe nur, wo mehr eindeutig besser ist.
function sesCompare(a, b) {
  const A = analyze(a), B = analyze(b), min = s => Math.max(1, Math.round(durOf(s) / 60000));
  const rund = (v, d) => Math.round(v * 10 ** d) / 10 ** d;   // aus den gerundeten Werten, sonst passt der Unterschied nicht zu dem, was dasteht
  const row = (l, u, x, y, d, tol) => { const z = !Number.isFinite(x) || !Number.isFinite(y) ? null : rund(rund(x, d) - rund(y, d), d);
    return { l, u, a: nf(x, d), b: nf(y, d), t: z == null ? '' : z ? (z > 0 ? '+' : '−') + nf(Math.abs(z), d) : 'gleich', dir: tol && z != null ? dirOf(z, tol) : 0 }; };
  return [row('Bester', 'cm', A.best, B.best, 1, .5), row('Schnitt', 'cm', A.avg, B.avg, 1, .5), row('Explosivität', 'RSI', A.rsi, B.rsi, 2, .05), row('Bodenkontakt', 'ms', A.contact, B.contact, 0),
    row('Sprünge', '', A.n, B.n, 0), row('Dauer', 'min', min(a), min(b), 0), row('Belastung', 'g', A.load, B.load, 0)];
}

// Zeitraum a bis b im Kalender gegen den davor (ab v): Zahlen, kleine Zeile, Richtung von Trainings, Sprüngen und Bester.
// Die laufende Woche misst sich am Wochenziel, am eigenen Schnitt und am Bestwert. Was noch läuft, ist nicht vorbei und wird darum nie rot.
function cardSpan(list, v, a, b, goal = weekGoal(), now = Date.now()) {
  const { trainings, jumps, best } = sumRange(list, a, b), n = [trainings, jumps, best];
  if (a === startOfWeek(now) && b === weekAgo(-1, a)) {
    const avg = pgWeekAvg(list, a), old = sumRange(list, 0, a).best, up = (x, y) => x != null && y != null && x > y ? 1 : 0;
    return { n, dir: [trainings >= goal ? 1 : 0, up(jumps, avg), up(best, old)], txt: [`Ziel ${goal}`, avg == null ? '' : `sonst ${nf(avg, 0)}`, old == null ? '' : `${best > old ? 'vorher' : 'Bestwert'} ${nf(old)}`] };
  }
  const V = sumRange(list, v, a), cnt = (x, y) => dirOf(x - y, Math.max(1, y * .1)), D = V.trainings < 2 ? [0, 0, 0] : [cnt(trainings, V.trainings), cnt(jumps, V.jumps), best == null || V.best == null ? 0 : dirOf(best - V.best)];
  return { n, dir: b > now ? D.map(d => Math.max(0, d)) : D, txt: V.trainings ? [`davor ${V.trainings}`, `davor ${nf(V.jumps, 0)}`, V.best == null ? '' : `davor ${nf(V.best)}`] : ['', '', ''] };
}

// Ein Zeitraum (7 = Woche nach Tagen, 30 = fünf Wochen, 0 = Monate) für Schnitt und Belastung. Ohne Sprung in dieser Woche gilt die letzte.
function cardRange(list = realSessions(), range = 30, now = Date.now()) {
  const best = pgBest(list), all = list.filter(s => jumpsOf(s).length), day = t => startOfDay(t + 3 * 3600000), hs = J => J.map(j => j.h);
  const dm = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' });
  let edges, l, t, v, prev, sub, last = false, J = null;   // J: Sprünge für die Summe, wenn die Säulen einen anderen Zeitraum zeigen (fünf ganze Wochen, zwölf Monate)
  if (range === 7) {
    let w = startOfWeek(now); last = !all.some(s => s.start >= w); if (last) w = startOfWeek(w - DAY);
    edges = [...Array(8)].map((_, i) => day(w + i * DAY)); l = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']; t = [...Array(7)].map((_, i) => pgWDL(i));
    v = mean(hs(pgJumps(all.filter(s => s.start >= w && s.start < edges[7]))));
    prev = mean(hs(last ? pgJumps(all.filter(s => s.start >= startOfWeek(w - DAY) && s.start < w)) : lastWeekByNow(all, now).J));
    sub = (last ? 'Letzte Woche' : 'Diese Woche') + (prev == null ? '' : ` · ${last ? 'Woche davor' : 'Vorwoche bis jetzt'} ${nf(prev)} cm`);
  } else if (range === 30) {
    const w = startOfWeek(now); edges = [-4, -3, -2, -1, 0, 1].map(k => startOfWeek(day(w + k * 7 * DAY)));
    l = edges.slice(0, 5).map(dm); t = l.map(x => 'Woche ab ' + x);
    const m = pg30(all, now); v = m.now; prev = m.before; sub = 'Letzte 30 Tage' + (prev == null ? '' : ` · davor ${nf(prev)} cm`); J = pgJumps(all.filter(s => s.start >= now - 30 * DAY));
  } else {
    const M = pgMonths(all).slice(-12), n = k => new Date(Math.floor(k / 12), k % 12, 1).getTime();
    edges = M.map(m => n(m.k)); if (M.length) edges.push(n(M[M.length - 1].k + 1));
    l = M.map(m => MONTHS_S()[m.mo]); t = M.map(m => MONTHS_L()[m.mo] + ' ' + m.y);
    v = mean(hs(pgJumps(all))); sub = 'Alle Trainings';
    if (M.length > 1) { const a = M[0], b = M[M.length - 1]; return cardFill(all, best, edges, l, t, { v: b.avg, d: b.avg - a.avg, sub: `Im ${MONTHS_L()[b.mo]} · im ${MONTHS_L()[a.mo]} ${nf(a.avg)} cm`, last, J: pgJumps(all) }); }
  }
  return cardFill(all, best, edges, l, t, { v, d: v == null || prev == null ? null : v - prev, sub, last, J });
}
// Je Spalte Schnitt, Bester, Sprünge und höchstens 6 Punkte [leicht, mittel, hart]
function cardFill(all, best, edges, l, t, { J, ...o }) {
  const B = l.map((x, i) => { const H = pgJumps(all.filter(s => s.start >= edges[i] && s.start < edges[i + 1])).map(j => j.h);
    return { l: x, t: t[i], v: mean(H), best: H.length ? Math.max(...H) : null, n: H.length, lv: pgLevels(H.map(h => ({ h })), best) }; });
  const mx = Math.max(1, ...B.map(b => b.n));
  for (const b of B) b.dots = cardDots(b.lv, mx);
  return { ...o, n: J ? J.length : B.reduce((a, b) => a + b.n, 0), hard: J ? pgLevels(J, best)[2] : B.reduce((a, b) => a + b.lv[2], 0), bars: B, cur: B.reduce((a, b, i) => b.n ? i : a, -1) };
}
// Punkte im Verhältnis zur vollsten Spalte. Was vorkommt, bekommt auch mindestens einen Punkt, harte Sprünge zuerst.
function cardDots(lv, mx, N = 6) {
  const n = lv[0] + lv[1] + lv[2]; if (!n) return [0, 0, 0];
  const k = Math.max(1, Math.round(n / mx * N)), hard = lv[2] ? Math.max(1, Math.round(lv[2] / n * k)) : 0, mid = Math.min(k - hard, lv[1] ? Math.max(1, Math.round(lv[1] / n * k)) : 0);
  const easy = k - hard - mid; return lv[0] || !easy ? [easy, mid, hard] : [0, mid + easy, hard];
}

// n Tage ab einem Montag mit den Trainings je Tag (neuestes zuerst). Die letzten vier Wochen.
function cardDays(list, from, n, now) {
  const d0 = startOfDay(now);
  return [...Array(n)].map((_, i) => { const t = startOfDay(from + i * DAY + 3 * 3600000);
    return { t, ids: list.filter(s => startOfDay(s.start) === t).sort((a, b) => b.start - a.start).map(s => s.id), today: t === d0, fut: t > d0 }; });
}
const cardGrid = (list = realSessions(), now = Date.now()) => cardDays(list, startOfWeek(now) - 21 * DAY, 28, now);

// Höchster Sprung einer Sprungart, ohne Art der höchste überhaupt. Bei gleicher Höhe zählt der frühere.
const cardRecord = (list = realSessions(), type = null) => pgJumps(list).filter(j => !type || typeOf(j) === type).reduce((b, j) => !b || j.h > b.h || j.h === b.h && j.at < b.at ? j : b, null);

// Wie viel höher als der Rekord davor, nur wenn er in den letzten vier Wochen gefallen ist
function cardRecordUp(list = realSessions(), type = null, now = Date.now()) {
  const S = recSteps(list, type), n = S.length; return n > 1 && S[n - 1].at > now - 28 * DAY ? S[n - 1].h - S[n - 2].h : null;
}

// ---------- Farbe der Karten ----------
const tnCls = dir => dir ? ' tn ' + trCls(dir) : '';
function tint(el, dir, col = '') { el.classList.toggle('tn', !!(dir || col)); el.classList.toggle('up', dir > 0); el.classList.toggle('down', dir < 0); el.style.setProperty('--tn', col); }

// ---------- Bewegte Werte und Finger ----------
// Läuft vom letzten Wert weich zum neuen. Beim ersten Mal steht er gleich da.
function runTo(el, to, ms, paint) {
  if (el._to === to) return;
  const a = el._at ?? to, t0 = performance.now(), set = v => { el._at = v; paint(v); }; el._to = to; cancelAnimationFrame(el._run);
  if (a === to || RM.matches || document.hidden) return set(to);
  const step = now => { const p = Math.min(1, (now - t0) / ms); set(p < 1 ? a + (to - a) * (1 - (1 - p) ** 3) : to); if (p < 1) el._run = requestAnimationFrame(step); };
  el._run = requestAnimationFrame(step);
}
function roll(el, v, d = 1, ms = 350) {
  if (v != null) return runTo(el, v, ms, x => { el.textContent = nf(x, d); });
  cancelAnimationFrame(el._run); el._to = el._at = undefined; el.textContent = '–';
}
// Säulen: Antippen oder Darüberfahren wählt, senkrecht scrollt die Seite weiter (touch-action). stop kommt, wenn der Finger weg ist.
// rows > 1: mehrere Reihen übereinander, gezählt wird Reihe für Reihe.
function finger(el, n, pick, stop = () => {}, rows = 1) {
  let x0 = null, on = false; const teil = (v, a, len, k) => Math.max(0, Math.min(k - 1, Math.floor((v - a) / len * k)));
  const at = e => { const r = el.getBoundingClientRect(); return teil(e.clientX, r.left, r.width, n()) + n() * teil(e.clientY, r.top, r.height, rows); };
  el.addEventListener('pointerdown', e => { x0 = e.clientX; on = false; });
  el.addEventListener('pointermove', e => { if (x0 == null || !on && Math.abs(e.clientX - x0) < 6) return; if (!on) { on = true; el.setPointerCapture(e.pointerId); } pick(at(e)); });
  el.addEventListener('click', e => { e.stopPropagation(); pick(at(e)); stop(); });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { if (on) stop(); x0 = null; });
}

// ---------- Übersicht ----------
let deck = [], deckAt = 0, deckN = 0, deckKey = '';
const dayLong = t => new Date(t).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }), nTr = n => `${n} ${n === 1 ? 'Training' : 'Trainings'}`;
function renderToday() {
  const L = realSessions();
  $('hHello').textContent = greeting();
  renderMotiv(L);
  deck = cardList(L); deckAt = Math.min(deckAt, deck.length); deckN = Math.min(deck.length, Math.max(8, deck.filter(k => k.t >= startOfWeek()).length));
  const key = JSON.stringify([deck, L.length, jumpGoal()]); if (key !== deckKey) { if (!deckKey || deck[0]?.id !== JSON.parse(deckKey)[0][0]?.id) { deckAt = 0; hc = { p: hc.p }; } deckKey = key; drawDeck(L.length); }
  renderCal(L); renderNext(); renderArt(L);
  // Ist eine Sicherung fällig: Punkt an den Initialen und ein Wort in der Zeile „Daten und Sicherung“
  const b = backupState(), due = !!(L.length && b.due);
  $('btnMe').dataset.due = due ? '1' : '';
  $('btnMe').setAttribute('aria-label', 'Einstellungen' + (due ? ', Sicherung fällig' : ''));
  $('setDataDue').textContent = due ? (b.last ? 'fällig' : 'noch nie gesichert') : '';
}
// Was die große Zahl ist und was die gestrichelte Linie in der Leiter
const bestLine = k => 'Bester Sprung' + (k.best > k.h ? ` · Bestwert bis dahin ${nf(k.best)} cm` : '');
// Alle Trainings als Stapel. Hinter den neuesten (deckN) liegt der Weg zur Liste, weiter zurück geht es über den Kalender.
// Gezeichnet sind nur die vier obersten, sonst lägen nach zwei Jahren Hunderte Karten im Speicher.
const cardAfter = i => i === deck.length ? 0 : i === deckN - 1 ? deck.length : i + 1;
const cardBefore = i => i === 0 ? deck.length : i === deck.length ? Math.max(0, deckN - 1) : i - 1;
function cardHtml(i) {
  const k = deck[i], total = realSessions().length;
  if (!k) return total ? `<div class="sn mid"><span class="num">${total}</span><b>Alle Trainings</b><span>Kalender, Liste und Serie</span></div>`
    : `<div class="sn mid"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 12C9 8 9 5 10.5 2.2M12 12c5 .2 8-1.200 9.500-3.700M12 12c-2 4.500-5 6.300-8 6.200M3 8.200C7 6.500 11 7.200 14 9.800M15.600 21.300c.6-4.200-.5-7.600-3.600-9.300M20.700 16.300c-3.200 2.600-7.200 3-10.600 1.300"/></svg><b>Noch kein Training</b><span>Tippe auf die Karte oder unten rechts auf den Start-Knopf.</span></div>`;
  return `<div class="sn"><b class="one">${dayLong(k.t)}${k.kind ? `<i> · ${k.kind}</i>` : ''}</b><span class="one bl">${bestLine(k)}</span><div class="sm"><span class="cmn"><span class="num">${nf(k.h)}</span><small>cm</small></span><div class="ladder" aria-hidden="true"></div></div>` +
    (k.d == null ? '' : `<div class="sd1">${dpill(k.d, { pb: k.pb, tol: k.pb ? .05 : .5 })}<span class="one">${k.dt}</span></div>`) + `<div class="one">${k.sub}</div></div>`;
}
function drawDeck() { $('hStack').innerHTML = ''; layDeck(); }
// dx < 0: Die oberste Karte folgt dem Finger, darunter liegt die ältere. dx > 0: Die neuere kommt von links zurück und legt sich darauf.
function layDeck(dx = 0) {
  const rein = dx > 0 && deckAt ? cardBefore(deckAt) : -1; if (dx > 0) dx = rein < 0 ? dx / 4 : dx;
  const S = $('hStack'), n = deck.length + 1, top = [deckAt]; while (top.length < Math.min(4, n)) { const i = cardAfter(top[top.length - 1]); if (top.includes(i)) break; top.push(i); }
  if (rein >= 0 && !top.includes(rein)) top.push(rein);
  const C = new Map([...S.children].map(c => [+c.dataset.i, c]));
  for (const [i, c] of C) if (!top.includes(i) && !c.classList.contains('fly')) { c.remove(); C.delete(i); }
  for (const i of top) if (!C.has(i)) { const k = deck[i], c = document.createElement('div'); c.className = 'c' + (k ? tnCls(k.d == null ? 0 : dirOf(k.d, k.pb ? .05 : .5)) : ''); c.dataset.i = i; c.innerHTML = cardHtml(i); S.append(c); if (k) drawLadder(c.querySelector('.ladder'), k.h, k.best, false); C.set(i, c); }
  for (const [i, c] of C) { const r = i === rein, q = r ? 0 : top.includes(i) ? top.indexOf(i) : 4, t = Math.min(q, 3), x = r ? Math.min(0, dx - S.clientWidth - 24) : q || rein >= 0 ? 0 : dx;
    if (r && c.classList.contains('fly')) { c.getAnimations().forEach(a => a.cancel()); c.classList.remove('fly'); }   // gerade weggewischt und schon zurückgeholt
    c.style.cssText = `z-index:${r ? 6 : 5 - q};transform:translate(${x}px,${8 * Math.min(t, 2)}px) rotate(${x / 34}deg) scale(${1 - .055 * t});opacity:${t === 3 ? 0 : 1};--in:${q === 0 ? 1 : q === 1 && rein < 0 ? Math.min(1, Math.abs(dx) / 90) : 0};--lift:${t * 5}%`; }
  const k = deck[deckAt];
  S.setAttribute('aria-label', k ? [dayLong(k.t), k.kind, `Bester ${nf(k.h)} cm`, k.best > k.h ? `Bestwert bis dahin ${nf(k.best)} cm` : '', k.dt, k.sub].filter(Boolean).join(', ') : deck.length ? 'Alle Trainings. Kalender, Liste und Serie' : 'Noch kein Training, Training starten');
}
const topCard = () => $('hStack').querySelector(`[data-i="${deckAt}"]`);
// Legt Karte i nach oben, ohne den Kalender zu bewegen. Nur die nächste rückt sichtbar nach, alles andere blendet über.
function showCard(i) { if (i === deckAt) return; const next = i === cardAfter(deckAt) || i === cardBefore(deckAt) && $('hStack').querySelector(`[data-i="${i}"]`); deckAt = i; layDeck(); if (!next) Nav.fade(topCard()); }
function flip(to) { showCard((to + deck.length + 1) % (deck.length + 1)); hcFollow(); }
// r < 0: weiter zur älteren Karte, r > 0: zurück zur neueren
function throwCard(r) {
  if (r > 0) { haptic('light'); $('hStack').classList.remove('nomv'); return flip(cardBefore(deckAt)); }
  const c = topCard(), from = c.style.transform, to = cardAfter(deckAt);
  haptic('light'); $('hStack').classList.remove('nomv'); if (to === deckAt) return layDeck(); if (!RM.matches) c.classList.add('fly');   // liegt danach ganz hinten, bewegt wird nur das Bild
  flip(to); if (RM.matches) return;
  c.animate([{ transform: from, opacity: 1, zIndex: 100 }, { transform: `translateX(${r * Math.max(520, innerWidth * 1.2)}px) rotate(${r * 15}deg)`, opacity: 1, zIndex: 100 }], { duration: 320, easing: 'ease-out' }).onfinish = () => { c.classList.remove('fly'); layDeck(); };
}
function openDeck() { haptic('light'); const k = deck[deckAt]; if (k) openSaved(saved.find(s => s.id === k.id)); else if (deck.length) openSheet('list'); else goTrain(); }

// ---------- Kalender der Übersicht: Die Leiste ist seine zugeklappte Zeile ----------
// p: 0 = Woche, 1 = Monat, 2 = Jahr. w = gezeigter Montag, k = gezeigter Monat, t = angetippter Tag. Ohne w und k gilt heute, auch nach Mitternacht.
let hc = { p: 0 };
const hcW = () => hc.w ?? startOfWeek(), hcK = () => hc.k ?? monthNo(hc.w ? hc.w + 3.5 * DAY : Date.now()), monthAt = k => new Date(Math.floor(k / 12), k % 12, 1).getTime();
// Gezeigter Zeitraum: Anfang des davor, Anfang, Ende
function hcSpan() {
  const k = hcK(), y = Math.floor(k / 12) * 12;
  return hc.p === 0 ? [weekAgo(1, hcW()), hcW(), weekAgo(-1, hcW())] : (hc.p === 1 ? [k - 1, k, k + 1] : [y - 12, y, y + 12]).map(monthAt);
}
const hcNow = () => hc.p ? hcK() === monthNo(Date.now()) : hcW() === startOfWeek();
// Nächster Stand oder null: Vor dem ersten Training und nach heute ist nichts
function hcTurn(dir) {
  const t0 = deck.length ? deck[deck.length - 1].t : Date.now(), a = monthNo(t0), b = monthNo(Date.now()), k = hcK();
  if (hc.p === 0) { const w = weekAgo(-dir, hcW()); return w > startOfWeek() || w < startOfWeek(t0) ? null : { p: 0, w }; }
  if (hc.p === 1) return k + dir < a || k + dir > b ? null : { p: 1, k: k + dir };
  const y = Math.floor(k / 12) + dir; return y < Math.floor(a / 12) || y > Math.floor(b / 12) ? null : { p: 2, k: Math.max(a, Math.min(b, k + 12 * dir)) };
}
// Der Stapel zeigt das neueste Training im gezeigten Zeitraum, ohne eins das letzte davor
function hcDeck() { const e = hcSpan()[2], i = deck.findIndex(k => k.t < e); if (i >= 0) showCard(i); }
function hcGo(neu, dir) { haptic('light'); hc = neu; hcDeck(); renderCal(); if (dir) Nav.step($('calM'), dir); }
function hcStep(dir) { const neu = hcTurn(dir); if (neu) hcGo(neu, dir); }
function hcOpen(p) {
  const alt = hc.p, k = hcK(), c = deck[deckAt];
  if (p !== alt) {
    // zugeklappt: die Woche von vorhin oder die des gewählten Tages. Nach dem Blättern heute, sonst die der obersten Karte, wenn sie im Monat liegt
    if (!p) { const t = hc.t ?? hc.w ?? (k === monthNo(Date.now()) ? Date.now() : c && monthNo(c.t) === k ? c.t : monthAt(k) + 3 * DAY); hc = startOfWeek(t) === startOfWeek() ? { p, t: hc.t } : { p, w: startOfWeek(t), k, t: hc.t }; }
    else hc = { ...hc, p, k: hc.w || hc.k != null ? k : null };
  }
  renderCal(); if (!p !== !alt) Nav.fade($(p ? 'calT' : 'hHello'));
}
function hcPick(t) {
  const i = deck.findIndex(k => startOfDay(k.t) === t); haptic('light'); hc = { p: hc.p, w: startOfWeek(t), k: monthNo(t), t };
  if (i >= 0) showCard(i); hcOpen(1);
}
// Eine andere Karte liegt oben: Die Leiste zeigt ihren Tag
function hcFollow() {
  const c = deck[deckAt], p = hc.p, x = () => p ? hcK() : hcW(), alt = x();
  hc = !c || !p && startOfWeek(c.t) === startOfWeek() ? { p } : { p, w: startOfWeek(c.t), k: monthNo(c.t) }; renderCal(); if (x() !== alt) Nav.step($('calM'), Math.sign(x() - alt));
}
const spanText = (a, b) => { const x = new Date(a), y = new Date(b - DAY / 2), M = MONTHS_L(); return `${x.getDate()}. ${x.getMonth() === y.getMonth() ? '' : M[x.getMonth()] + ' '}bis ${y.getDate()}. ${M[y.getMonth()]}`; };
function renderCal(L = realSessions()) {
  const p = hc.p, k = hcK(), y = Math.floor(k / 12), ML = MONTHS_L(), w = hcW(), today = startOfDay(), a = startOfWeek(monthAt(k)), g = histDays(L, L), c = deck[deckAt], sel = hc.t ?? (c ? startOfDay(c.t) : null), jetzt = hcNow();
  const weeks = t => Math.round((t - a) / (7 * DAY)), rows = weeks(weekAgo(-1, monthAt(k + 1) - DAY / 2)), I = $('idle').style;
  for (const [n, v] of [['--p', Math.min(1, p)], ['--j', Math.max(0, p - 1)], ['--rows', rows], ['--r', Math.max(0, Math.min(rows - 1, weeks(w)))]]) I.setProperty(n, v);
  $('tabTrain').classList.toggle('cal', p > 0); $('calY').classList.toggle('da', p > 1); setHTML($('calT'), p > 1 ? String(y) : `${ML[k % 12]}<small>${y}</small>`);
  for (const [id, d, t] of [['calL', -1, ['', 'Voriger Monat', 'Voriges Jahr']], ['calR', 1, ['', 'Nächster Monat', 'Nächstes Jahr']]]) { $(id).disabled = !hcTurn(d); $(id).setAttribute('aria-label', t[p]); }
  // Tage: heller = mehr Sprünge, Ring = gewählt, dünner Ring = heute, Punkt = höchster Sprung des Monats. Zugeklappt liest die Vorlesefunktion nur die Woche vor.
  const T = [...Array(rows * 7)].map((_, i) => startOfDay(a + i * DAY + 3 * 3600000)), off = ' tabindex="-1" aria-hidden="true"', max = Math.max(...T.filter(t => monthNo(t) === k).map(t => g.get(t)?.top ?? 0)), best = T.find(t => max && monthNo(t) === k && g.get(t)?.top === max);
  setHTML($('calD'), T.map(t => { const d = g.get(t);
    return `<button class="d${d ? ' v' + d.lvl : ''}${t === today ? ' now' : ''}${monthNo(t) === k ? '' : ' fern'}${t > today ? ' fut' : ''}${t === best ? ' best' : ''}" data-t="${t}" aria-pressed="${t === sel}"${p > 1 || !p && startOfWeek(t) !== w ? off : ''} aria-label="${dayLong(t)}, ${d ? `${nTr(d.L.length)}, ${nJ(d.n)}` : t > today ? 'kommt noch' : t === today ? 'noch kein Training' : 'Pause'}"><b>${new Date(t).getDate()}</b></button>`; }).join(''));
  setHTML($('calY'), histYear(y, L, L).map((m, i) => `<button data-k="${y * 12 + i}"${m.n ? '' : ' disabled'}${p > 1 ? '' : off} aria-label="${ML[i]}: ${nTr(m.n)}"><span><b>${MONTHS_S()[i]}</b><small>${m.n || ''}</small></span><svg viewBox="0 0 70 60" aria-hidden="true">${m.lvls.map((l, d) => `<circle${l < 0 ? '' : ` class="v${l}"`} cx="${(m.lead + d) % 7 * 10 + 5}" cy="${Math.floor((m.lead + d) / 7) * 10 + 5}" r="4.2"/>`).join('')}</svg></button>`).join(''));
  // Zeile darunter: der angetippte Tag ohne Sprung, sonst was die Helligkeit heißt, sonst der Satz über dein Training oder die Tage der Woche
  const [v, von, bis] = hcSpan(), d = g.get(hc.t), leer = p < 2 && hc.t && !d?.n, motiv = !leer && !p && jetzt; $('hMotiv').classList.toggle('weg', !motiv); $('calS').hidden = motiv;
  if (!motiv) setHTML($('calS'), leer ? `${dayLong(hc.t)}: ${d ? 'kein Sprung' : hc.t > today ? 'kommt noch' : hc.t === today ? 'noch kein Training' : 'Pause'}` : p > 1 ? 'Tippe auf einen Monat' : p ? '<span class="cleg"><span>wenig</span><i class="v0"></i><i class="v1"></i><i class="v2"></i><span>viele Sprünge</span></span>' : spanText(von, bis));
  $('calH').hidden = jetzt; $('calJ').hidden = p !== 1; $('calX').setAttribute('aria-expanded', p > 0); $('calX').setAttribute('aria-label', p ? 'Kalender zuklappen' : 'Kalender aufklappen');
  // Trainings, Sprünge und Bester für den gezeigten Zeitraum
  const S = cardSpan(L, v, von, bis); $('hSumT').textContent = p > 1 ? y : p ? ML[k % 12] : jetzt ? 'Diese Woche' : spanText(von, bis);
  [...$('hSums').children].forEach((b, i) => { roll(b.querySelector('.num'), S.n[i], i > 1 ? 1 : 0); b.querySelector('small').textContent = S.txt[i]; tint(b, S.dir[i]); });
}
// Muss die Seite selbst scrollen (große Schrift), bleibt der Finger beim Scrollen
const hcShuts = box => !box && tab === 'train' && hc.p > 0 && document.documentElement.scrollHeight <= innerHeight + 1;
function initCal() {
  const W = $('hWeek'), M = $('calM'), I = $('idle'), far = (d, v, n) => Math.abs(d) > n || Math.abs(v) > .5 && Math.abs(d) > 16;
  W.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; b.dataset.t ? hcPick(+b.dataset.t) : hcGo({ p: 1, k: +b.dataset.k }); };
  // Ein Finger: seitlich blättert, nach unten klappt auf (Woche, Monat, Jahr), nach oben zu
  Nav.drag(W, () => ({ axis: 'x', move(d) { M.style.transform = `translateX(${hcTurn(d < 0 ? 1 : -1) ? d : d / 4}px)`; },
    end(d, v) { const from = M.style.transform, dir = d < 0 ? 1 : -1; M.style.transform = ''; if (far(d, v, 50) && hcTurn(dir)) hcStep(dir); else if (!RM.matches) M.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: EASE }); } }));
  const at = d => Math.max(0, Math.min(2, hc.p + d / (hc.p && d > 0 ? 260 : 190)));   // so weit ist er bei diesem Weg offen
  const fold = { axis: 'y', start: () => I.classList.add('nomv'),
    move(d) { const q = at(d); I.style.setProperty('--p', Math.min(1, q)); I.style.setProperty('--j', Math.max(0, q - 1)); },
    // weit genug: mindestens eine Stufe, sonst die, bei der der Finger losließ
    end(d, v) { I.classList.remove('nomv'); void I.offsetWidth; const q = Math.round(at(d)), p = !far(d, v, 44) ? hc.p : d > 0 ? Math.min(2, Math.max(hc.p + 1, q)) : Math.max(0, Math.min(hc.p - 1, q)); if (p !== hc.p) haptic('light'); hcOpen(p); } };
  Nav.drag(W, () => fold);
  // Offen klappt er zu, sobald man irgendwo auf der Seite nach unten scrollt
  Nav.drag($('tabTrain'), e => hcShuts() && !e.target.closest('#hWeek') ? { ...fold, sign: -1, move: d => fold.move(-d) } : null);
  const on = (id, fn) => { $(id).onclick = () => { haptic('light'); fn(); }; };
  $('calL').onclick = () => hcStep(-1); $('calR').onclick = () => hcStep(1); $('calH').onclick = () => hcGo({ p: Math.min(1, hc.p) }, 1);
  on('calJ', () => hcOpen(2)); on('calX', () => hcOpen(hc.p ? hc.p - 1 : 1)); on('hSums', () => hcOpen((hc.p + 1) % 3));   // Zahlen antippen: Woche, Monat, Jahr
}
function renderNext() {
  const n = labNext();
  setHTML($('hNextL'), n.pic); $('hNextT').textContent = n.title; $('hNextM').textContent = n.sub; tint($('hNext'), n.full ? 1 : 0);
}
// Schnitt je Sprungart der letzten 30 Tage, sonst aller Zeiten. Der Balken zeigt, wie oft welche Art vorkommt
let artAt = loadLS('ft_kachelArt', 0);
function renderArt(L = realSessions()) {
  const J = pgJumps(L.filter(s => s.start >= Date.now() - 30 * DAY)), all = J.length ? J : pgJumps(L);
  const A = [...TYPES, '?'].map(t => ({ t, h: all.filter(j => typeOf(j) === t).map(j => j.h) })).filter(x => x.h.length), a = A[artAt % A.length]; renderArt.n = A.length;
  setHTML($('hArtT'), `Ø <span>${a ? a.t === '?' ? 'unbekannt' : a.t : 'Sprungart'}</span>`); $('hArtP').style.background = a ? TYPE_COL[a.t] : 'none'; roll($('hArtN'), a ? mean(a.h) : null);
  $('hArtU').textContent = 'cm · ' + (!J.length ? 'alle' : innerWidth > 380 ? '30 Tage' : '30 T'); tint($('hArt'), 0, a ? TYPE_COL[a.t] : '');
  setHTML($('hArtB'), A.map(x => `<i style="flex:${x.h.length};background:${TYPE_COL[x.t]}"${x === a ? ' class="on"' : ''}></i>`).join(''));
}

// ---------- Fortschritt ----------
let avgAt = null, recType = null, avgBack;
function renderProgress() {
  const L = realSessions(), none = !pgJumps(L).length;
  $('pEmpty').hidden = !none; $('pCards').hidden = $('pRange').hidden = none; markRange(); if (none) return;
  const b = renderProgress.b = cardRange(L, statRange), V = b.bars.map(x => x.v).filter(v => v != null), lo = Math.min(...V) - 4, hi = Math.max(lo + 1, ...V), k = b.bars.length > 7 ? 0 : 1;
  const cols = setCols($('pAvgC'), b.bars.map(x => `<div>${x.v == null ? '' : `<b>${nf(x.v, k)}</b>`}<span><i style="height:${x.v == null ? 2 : Math.max(5, (x.v - lo) / (hi - lo) * 100).toFixed(1)}%"></i></span><small>${x.l}</small></div>`).join(''));
  $('pAvgC').setAttribute('aria-label', b.bars.filter(x => x.v != null).map(x => `${x.t}: ${nf(x.v)} cm`).join(', ')); drawAvg();
  $('pLoadS').textContent = nJ(b.n); setHTML($('pLoadH'), b.hard ? `<i class="l2"></i>${nf(b.hard, 0)} hart` : '');
  setCols($('pLoadD'), b.bars.map(x => { const c = [0, 1, 2].flatMap(k => Array(x.dots[k]).fill('l' + k)); return `<span>${[5, 4, 3, 2, 1, 0].map(k => `<i class="${c[k] || ''}"></i>`).join('')}</span>`; }).join(''));
  $('pLoadD').setAttribute('aria-label', b.bars.filter(x => x.n).map(x => `${x.t}: ${nJ(x.n)}`).join(', '));
  drawGrid(L); tint($('pGrid'), trendStats(L).find(t => t.k === 'tw').dir || 0);
  drawRec(L); if (cols) Nav.grow($('pCards'));
}
const setCols = (el, html) => { const neu = el._html !== html; setHTML(el, html); return neu; };
// Eine Säule unter dem Finger ersetzt die große Zahl
function drawAvg() {
  const b = renderProgress.b, x = b.bars[avgAt];
  $('pAvgT').textContent = x ? x.t : 'Sprunghöhe im Schnitt'; roll($('pAvgN'), x ? x.v : b.v); setHTML($('pAvgD'), x ? '' : pgDelta(b.d)); $('pAvgS').textContent = x ? `Bester ${nf(x.best)} cm · ${nJ(x.n)}` : b.sub;
  tint($('pAvg'), x || b.d == null ? 0 : dirOf(b.d));
  [...$('pAvgC').children].forEach((c, i) => c.classList.toggle('on', i === (x ? avgAt : b.cur)));
}
// Vier Wochen: Der Finger auf einem Tag zeigt, was da war
let gridAt = null, gridBack;
function drawGrid(L = realSessions()) {
  const G = cardGrid(L), d = G[gridAt]; drawGrid.G = G;
  setHTML($('pGridD'), G.map(d => `<i class="${d.ids.length ? 'on' : ''}${d.today ? ' now' : ''}${d.fut ? ' fut' : ''}"></i>`).join('')); [...$('pGridD').children].forEach((c, i) => c.classList.toggle('at', i === gridAt)); $('pGridD').classList.toggle('sel', !!d);
  $('pGridS').classList.toggle('arr', !d); $('pGridS').textContent = !d ? nTr(G.reduce((a, d) => a + d.ids.length, 0)) : `${new Date(d.t).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'numeric' })} · ${d.ids.length ? nJ(L.filter(s => d.ids.includes(s.id)).reduce((a, s) => a + jumpsOf(s).length, 0)) : 'Pause'}`;
}
function drawRec(L = realSessions()) {
  const j = cardRecord(L, recType), up = cardRecordUp(L, recType);   // grün, wenn der Rekord in den letzten vier Wochen gefallen ist, mit dem Vorsprung vor dem alten
  tint($('pRec'), !recType && up ? 1 : 0, recType ? TYPE_COL[recType] : ''); setHTML($('pRecD'), up ? pgDelta(up, '', 1, .05) : '');
  roll($('pRecN'), j ? j.h : null, 1, 500); $('pRecS').textContent = !j ? '' : new Date(j.at).toLocaleDateString(LOC, { day: 'numeric', month: 'short', ...(up ? {} : { year: 'numeric' }) }) + (typeOf(j) === '?' || recType ? '' : ' · ' + typeOf(j));
  drawRule.leer = !j; runTo($('pRecL'), j ? j.h : 40, 500, drawRule);
  document.querySelectorAll('#pRecC button').forEach(b => b.setAttribute('aria-selected', String((b.dataset.a || null) === recType)));
}
// Ausschnitt der Höhenleiter, liegend: 1 Strich = 1 cm, der Rekord steht orange in der Mitte. Ohne Rekord nur graue Striche
function drawRule(v) {
  const { g, w, h } = setupCanvas($('pRecL')), m = Math.round(v), n = Math.floor(w / 22) + 1, fg = cssVar('--fg'), rest = cssVar('--c3');
  for (let k = m - n; k <= m + n; k++) { const d = k - v, at = k === m && !drawRule.leer, H = at ? h : Math.max(k % 10 ? k % 5 ? 13 : 18 : 24, h * .72 - Math.abs(d) * 9), b = at ? 3 : 2;
    g.globalAlpha = Math.max(0, 1 - Math.abs(d) * 11 / (w / 2) * .9); g.fillStyle = at ? cssVar('--acc-o') : k < m && !drawRule.leer ? fg : rest; g.beginPath(); g.roundRect(w / 2 + d * 11 - b / 2, h - H, b, H, 1); g.fill(); }
}
const markRange = () => document.querySelectorAll('.rng button').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.r === statRange)));

// ---------- Das Blatt ----------
// Ein Abschnitt ist offen. Ein Training aus einer Liste ersetzt den Inhalt, „Zurück“ führt an dieselbe Stelle der Liste.
let sheet = null, sheetFrom = [], jumpSel = null;
const SHEETS = {
  ses: { draw: drawSession },
  cmp: { t: 'Vergleich', draw: drawCompare },
  list: { t: 'Trainings', draw() { renderHist(); } },
  dev: { t: 'Sprunghöhe', draw() { const L = realSessions(); setHTML($('devSay'), pgSay(L)); renderTrend(); renderTrends(); setHTML($('devMon'), pgMonthTable(L)); } },
  load: { t: 'Belastung', draw() { setHTML($('loadBody'), pgLoadPage(realSessions())); } },
  rec: { t: 'Rekorde', draw() { renderRec(); } },
  set: { t: 'Einstellungen', draw() { fillSettings(); renderBackupInfo(); } },
  plus: { t: 'JumpersLab Plus', draw: () => labSheet('plus') },
  hint: { t: 'Hinweise', draw: () => labSheet('hint') },
  prog: { t: 'Programme', draw: () => labSheet('prog') },
  rplus: { t: 'Freunde und Teams', draw: () => drawRankPlus() },
  rback: { t: 'Ich war schon dabei', draw() {} }
};
function drawSheet() { markRange(); if (SHEETS[sheet].t) { $('shT').textContent = SHEETS[sheet].t; $('shS').textContent = ''; } SHEETS[sheet].draw(); }
function openSheet(name, deeper = false) {
  const box = $('shBox');
  if (deeper && sheet) sheetFrom.push({ name: sheet, y: box.scrollTop, ses: viewed, j: jumpSel }); else sheetFrom = [];
  if (name === 'list') resetHist(); if (name === 'rec') recAt = null;
  if (name === 'load') pgWeekOff = pgJumps(realSessions().filter(s => s.start >= startOfWeek())).length ? 0 : 1;   // ohne Sprung in dieser Woche die letzte, wie auf der Karte
  showSheet(name); box.scrollTop = 0; Nav.grow(box);
}
function showSheet(name) {
  const was = sheet; sheet = name; if (name !== 'ses') viewed = null;
  $('sh').hidden = false; $('shBack').hidden = !sheetFrom.length;
  document.querySelectorAll('#shBox > section').forEach(s => { s.hidden = s.dataset.sh !== name; if (was && !s.hidden) Nav.fade(s); });
  drawSheet();
}
function sheetBack() { const f = sheetFrom.pop(); if (!f) return closeSheet(); if (f.name === 'ses') { viewed = f.ses; jumpSel = f.j; } showSheet(f.name); $('shBox').scrollTop = f.y; }
function closeSheet() {
  if (!sheet) return;
  if ($('sh').contains(document.activeElement)) document.activeElement.blur();   // ein offenes Eingabefeld speichert beim Verlassen
  $('sh').hidden = true; sheet = viewed = jumpSel = null; sheetFrom = []; renderRunBar();
}
function openSaved(ses, j = null) { viewed = ses; jumpSel = j; document.querySelectorAll('[data-sh="ses"] details').forEach(d => { d.open = false; }); openSheet('ses', !!sheet); }

// Ein Training: ohne Auswahl der beste Sprung, sonst der gewählte mit Flugkurve und Sprungart
// nurSprung: Ein anderer Sprung ist gewählt, Vergleich und Klappen bleiben, wie sie sind
function drawSession(nurSprung) {
  const s = viewed, J = jumpsOf(s), B = J.slice(-80), top = J.reduce((a, j) => !a || j.h > a.h ? j : a, null); if (!J.includes(jumpSel)) jumpSel = null;
  const j = jumpSel || top, t = jumpSel && typeOf(jumpSel), mx = Math.max(1, top ? top.h : 1);
  $('shT').textContent = new Date(s.start).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' }); $('shS').textContent = hhmm(s.start) + (s.end ? ' – ' + hhmm(s.end) : '') + (s.demo ? ' · Demo' : '') + (s.kind ? ' · ' + s.kind : '');
  roll($('jdNum'), j ? j.h : null, 1, 300); drawLadder($('vLadder'), j ? j.h : null, top ? top.h : null, true);
  $('vSub').textContent = !j ? 'Keine Sprünge' : jumpSel ? `Sprung ${J.indexOf(j) + 1} von ${J.length}${t === '?' ? '' : ' · ' + t}` : J.length === 1 ? 'Der einzige Sprung' : `Bester von ${J.length} Sprüngen`;
  const cmp = !nurSprung && cardList().find(k => k.id === s.id); if (!nurSprung) $('vCmp').hidden = !cmp || cmp.d == null; $('vCmp').style.visibility = jumpSel ? 'hidden' : '';   // Platz bleibt, sonst rutschen die Säulen unter dem Finger weg
  if (cmp && cmp.d != null) setHTML($('vCmp'), dpill(cmp.d, { pb: cmp.pb, tol: cmp.pb ? .05 : .5 }) + `<span class="one">${cmp.dt}</span>${CHEV}`); if (!nurSprung) drawSession.mit = cmp && cmp.mit;
  $('vShare').textContent = jumpSel ? 'Sprung als Bild teilen' : 'Training als Bild teilen';
  $('vCard').hidden = !J.length; $('vJump').hidden = !jumpSel; $('vShare').hidden = !j; $('vProto').hidden = !j;
  $('vColT').textContent = jumpSel ? `${nf(j.flight, 0)} ms in der Luft` : 'Alle Sprünge'; $('vColH').hidden = !!jumpSel;
  const c = $('vCols'), k = B.indexOf(jumpSel);
  setHTML(c, B.map(x => `<div><span><i style="height:${(x.h / mx * 100).toFixed(1)}%;background:${TYPE_COL[typeOf(x)]}"></i></span></div>`).join('')); c.classList.toggle('has', k >= 0); c.classList.toggle('dense', B.length > 40);
  [...c.children].forEach((e, i) => e.classList.toggle('on', i === k));
  for (const [a, v] of [['valuemin', 1], ['valuemax', B.length], ['valuenow', k + 1 || B.indexOf(top) + 1], ['valuetext', j ? nf(j.h) + ' cm' : '']]) c.setAttribute('aria-' + a, v);
  setHTML($('legend'), [...TYPES, '?'].filter(t => B.some(x => typeOf(x) === t)).map(t => `<span><i style="background:${TYPE_COL[t]}"></i>${t === '?' ? 'unbekannt' : t}</span>`).join(''));
  if (jumpSel) renderJump(jumpSel);
  if (nurSprung) return;
  setHTML($('vKind'), KINDS.map(k => `<button data-k="${k}" aria-pressed="${s.kind === k}">${k}</button>`).join('')); if (document.activeElement !== $('vNote')) $('vNote').value = s.note || '';
  renderStats(s); renderTypeTable(s); renderInsight(s); renderCharts(s); renderJumpRows(s);
}
function pickJump(j) { if (j === jumpSel) return; jumpSel = j; haptic('light'); drawSession(true); }
const openJump = j => { pickJump(j); $('shBox').scrollTo({ top: 0, behavior: RM.matches ? 'auto' : 'smooth' }); };

// Zwei Trainings nebeneinander. Links das geöffnete, rechts wählt man ein anderes.
let cmpA = null, cmpB = null;
function openCompare(a, b) { if (!b) return; cmpA = a; cmpB = b; haptic('light'); openSheet('cmp', true); }
function drawCompare() {
  const day = s => new Date(s.start).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' }), a = cmpA, b = cmpB, best = Math.max(bestOf(a), bestOf(b));
  const kopf = (s, id, wahl) => `<${wahl ? 'label' : 'div'} class="otile"><span class="tlb">${day(s)}${wahl ? '<i class="car"></i>' : ''}</span><small>${s.kind || (s.demo ? 'Demo' : hhmm(s.start))}</small><span class="cmn"><b class="num">${nf(bestOf(s))}</b><small>cm</small></span><span id="${id}" class="ladder" aria-hidden="true"></span>${wahl || ''}</${wahl ? 'label' : 'div'}>`;
  const L = saved.filter(s => s !== a && jumpsOf(s).length).map(s => `<option value="${s.id}"${s === b ? ' selected' : ''}>${day(s)}${s.kind ? ' · ' + s.kind : ''} · ${nf(bestOf(s))} cm</option>`).join('');
  $('cmpBody').innerHTML = `<div class="row2 cmps">${kopf(a, 'cLa')}${kopf(b, 'cLb', `<select id="cmpSel" aria-label="Vergleichen mit">${L}</select>`)}</div><div class="otile ctab">` +
    sesCompare(a, b).map(r => `<div><span>${r.l}${r.u ? ` <small>${r.u}</small>` : ''}</span><b>${r.a}</b><b>${r.b}</b><span class="${trCls(r.dir)}">${r.t}</span></div>`).join('') + '</div><p class="hint">Rechts steht der Unterschied. Bei Kontakt, Umfang und Belastung gibt es keine Farbe, weil mehr nicht automatisch besser ist.</p>';
  drawLadder($('cLa'), bestOf(a), best, false); drawLadder($('cLb'), bestOf(b), best, false);
  $('cmpSel').onchange = e => { cmpB = saved.find(s => s.id === +e.target.value) || cmpB; haptic('light'); drawCompare(); };
}

// ---------- Verdrahtung, einmal beim Start (app.js init) ----------
function initCards() {
  const S = $('hStack'); let mx = null, md = 0;
  initCal();
  S.onclick = () => { if (Math.abs(md) < 6) openDeck(); };
  S.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDeck(); } else if (deck.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); flip(e.key === 'ArrowRight' ? cardAfter(deckAt) : cardBefore(deckAt)); } };
  const letGo = (d, v) => { const r = d + v * 100 > 0 ? 1 : -1; if ((Math.abs(d) > 80 || Math.abs(v) > .5) && r * d > 0 && (r < 0 || deckAt)) return throwCard(r); S.classList.remove('nomv'); layDeck(d > 0 ? .01 : 0); };   // .01: Die halb hereingezogene Karte gleitet wieder hinaus
  Nav.drag(S, () => deck.length ? { axis: 'x', start: () => S.classList.add('nomv'), move: layDeck, end: letGo } : null);
  // Web-Demo am Rechner: ziehen mit der Maus
  S.onpointerdown = e => { md = 0; mx = e.pointerType === 'mouse' && deck.length ? e.clientX : null; };
  S.onpointermove = e => { if (mx == null) return; md = e.clientX - mx; if (Math.abs(md) < 6) return; S.setPointerCapture(e.pointerId); S.classList.add('nomv'); layDeck(md); };
  S.onpointerup = S.onpointercancel = () => { if (mx != null && Math.abs(md) >= 6) letGo(md, 0); mx = null; };
  $('hNext').onclick = () => { haptic('light'); labOpenNext(); Nav.go(() => switchTab('lab')); };
  $('hArt').onclick = () => { if (!renderArt.n) return; haptic('light'); artAt = (artAt + 1) % renderArt.n; saveLS('ft_kachelArt', artAt); renderArt(); };
  finger($('pAvgC'), () => renderProgress.b.bars.length, i => { clearTimeout(avgBack); if (i === avgAt || renderProgress.b.bars[i].v == null) return; avgAt = i; haptic('light'); drawAvg(); }, () => { clearTimeout(avgBack); avgBack = setTimeout(() => { avgAt = null; drawAvg(); }, 1600); });
  finger($('pGridD'), () => 7, i => { clearTimeout(gridBack); if (i === gridAt || drawGrid.G[i].fut) return; gridAt = i; haptic('light'); drawGrid(); }, () => { clearTimeout(gridBack); gridBack = setTimeout(() => { gridAt = null; drawGrid(); }, 1600); }, 4);
  $('pRecC').onclick = e => { const b = e.target.closest('button'); if (!b) return; haptic('light'); recType = b.dataset.a || null; drawRec(); };
  const shown = () => jumpsOf(viewed).slice(-80), V = $('vCols');
  finger(V, () => shown().length, i => pickJump(shown()[i]));
  V.onkeydown = e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key], B = shown(), i = B.indexOf(jumpSel); if (!d) return; e.preventDefault(); const j = B[i < 0 && d < 0 ? B.length - 1 : i + d]; if (j) pickJump(j); };
  $('vHero').onclick = () => { if (jumpSel) pickJump(null); };
  $('vArt').onchange = e => setLabel(viewed, jumpSel, e.target.value);
  $('vShare').onclick = () => jumpSel ? openShare(jumpSel) : shareSession(viewed);
  $('vCmp').onclick = () => openCompare(viewed, saved.find(s => s.id === drawSession.mit));
  $('vKind').onclick = e => { const b = e.target.closest('button'); if (b) { haptic('light'); setKind(viewed, b.dataset.k); } };
  let noteT; $('vNote').oninput = e => { const s = viewed, v = e.target.value.trim(); if (!s) return; if (v) s.note = v; else delete s.note; clearTimeout(noteT); noteT = setTimeout(() => sesSet(s, 'note', v), 400); };
  $('shX').onclick = closeSheet; $('shBack').onclick = () => { haptic('light'); sheetBack(); };
  $('sh').addEventListener('click', e => { if (e.target === $('sh')) return closeSheet(); const b = e.target.closest('.tile[data-k]'); if (b) toggleInfo(b); });
  $('sh').addEventListener('toggle', e => { if (!viewed) return; if (e.target.id === 'fdFive') renderCharts(viewed); if (e.target.id === 'fdRows') renderJumpRows(viewed); }, true);
  document.addEventListener('click', e => {
    const o = e.target.closest('[data-open]'), r = e.target.closest('.rng button');
    if (o) { haptic('light'); openSheet(o.dataset.open); }
    if (r && +r.dataset.r !== statRange) { haptic('light'); statRange = +r.dataset.r; avgAt = null; saveLS('ft_statRange', statRange); if (tab === 'prog') renderProgress(); if (sheet) drawSheet(); }
    if (e.target.closest('[data-sub="subLegal"]')) { openSheet('set', true); $('fdLegal').open = true; $('fdLegal').scrollIntoView(); }
  });
  // Größe, Gewicht, Wochenziel: Die Kachel holt ihren Regler darunter
  $('setVals').onclick = e => { const b = e.target.closest('[data-rul]'); if (!b) return; const on = b.getAttribute('aria-expanded') !== 'true', i = $(b.dataset.rul); haptic('light');
    document.querySelectorAll('#setVals button').forEach(x => x.setAttribute('aria-expanded', String(on && x === b))); $('setRul').hidden = !on;
    document.querySelectorAll('#setRul .ruler').forEach(r => { r.hidden = r !== i.parentNode; }); if (!on) return;
    $('setRulH').textContent = { inHeight: 'Daraus schätzt die App deine Schrittlänge.', inMass: 'Für Absprungkraft und Leistung.', inWeekGoal: 'Trainings pro Woche, steht auf der Übersicht.', inJumpGoal: 'Marke an der Höhenleiter, grün ab dem Ziel.' }[i.id]; showRuler(i); fillSettings(); };
}
