'use strict';
// v0.41 (20.12.2026, Wunsch Max): Karten, die antworten. Oben nur die Rechnung, gleich in iphone/FaltumKern/…/Karten.swift (Soll-Werte: iphone/Vergleich/erzeugen.mjs).
// Braucht app.js und progress.js.

// ---------- Rechnen ----------
// Eine Karte je Training, neuestes zuerst. Verglichen wird mit dem Bestwert davor, sonst mit dem Training davor.
function cardList(list = realSessions()) {
  const L = list.filter(s => jumpsOf(s).length).sort((a, b) => b.start - a.start), top = L.map(s => Math.max(...jumpsOf(s).map(j => j.h)));
  const max = []; for (let i = L.length - 1; i >= 0; i--) max[i] = Math.max(top[i], max[i + 1] ?? 0);   // Bestwert von diesem Training an rückwärts
  return L.map((s, i) => {
    let v = i + 1; while (v < L.length && L[v].start === s.start) v++;   // das Training davor
    const J = jumpsOf(s), h = top[i], alt = max[v] ?? null, pt = top[v] ?? null;
    const min = Math.round(durOf(s) / 60000), time = !s.end ? '' : min < 60 ? `${Math.max(1, min)} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;
    const pb = alt != null && h > alt;
    return { id: s.id, t: s.start, h, best: Math.max(h, alt ?? 0), sub: [`${J.length} ${J.length === 1 ? 'Sprung' : 'Sprünge'}`, `Schnitt ${nf(mean(J.map(j => j.h)))} cm`, time].filter(Boolean).join(' · '),
      d: alt == null ? null : pb ? h - alt : h - pt, pb, dt: alt == null ? '' : pb ? `neuer Bestwert · vorher ${nf(alt)} cm` : `zum Training davor (${nf(pt)} cm)` };
  });
}

// Diese Woche, 30 Tage, alle
const cardSums = (list = realSessions(), now = Date.now()) => [startOfWeek(now), now - 30 * DAY, 0].map(a => { const { trainings, jumps, best } = sumRange(list, a); return { trainings, jumps, best }; });
// Richtung von Trainings, Sprüngen und Bester je Zeitraum. Die laufende Woche ist noch nicht vorbei und wird darum nie rot: 1 heißt Wochenziel erreicht,
// mehr Sprünge als im Schnitt, neuer Bestwert. 30 Tage gegen die 30 davor (ab 2 Trainings dort), für alle gibt es keinen Vergleich.
function cardSumDirs(list = realSessions(), goal = weekGoal(), now = Date.now()) {
  const S = cardSums(list, now), w0 = startOfWeek(now), V = sumRange(list, now - 60 * DAY, now - 30 * DAY), up = (a, b) => a != null && b != null && a > b ? 1 : 0, cnt = (a, b) => dirOf(a - b, Math.max(1, b * .1));
  return [[S[0].trainings >= goal ? 1 : 0, up(S[0].jumps, pgWeekAvg(list, w0)), up(S[0].best, sumRange(list, 0, w0).best)],
    V.trainings < 2 ? [0, 0, 0] : [cnt(S[1].trainings, V.trainings), cnt(S[1].jumps, V.jumps), S[1].best == null || V.best == null ? 0 : dirOf(S[1].best - V.best)], [0, 0, 0]];
}

// Kleine Zeile unter der Zahl: womit verglichen wird. Der Zeitraum steht über den Kacheln
const SUM_T = ['Diese Woche', 'Letzte 30 Tage', 'Alle Trainings'];
function cardSumTexts(list = realSessions(), goal = weekGoal(), now = Date.now()) {
  const S = cardSums(list, now), w0 = startOfWeek(now), a = pgWeekAvg(list, w0), old = sumRange(list, 0, w0).best, V = sumRange(list, now - 60 * DAY, now - 30 * DAY), n = S[2].trainings;
  return [[`Ziel ${goal}`, a == null ? '' : `sonst ${nf(a, 0)}`, old == null ? '' : `${S[0].best > old ? 'vorher' : 'Bestwert'} ${nf(old)}`],
    V.trainings < 2 ? ['', '', ''] : [`vorher ${V.trainings}`, `vorher ${nf(V.jumps, 0)}`, V.best == null ? '' : `vorher ${nf(V.best)}`],
    n ? ['seit ' + new Date(Math.min(...list.map(s => s.start))).toLocaleDateString(LOC, { month: 'short', year: 'numeric' }), `${nf(S[2].jumps / n, 0)} je Training`, 'Bestwert'] : ['', '', '']];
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

// n Tage ab einem Montag mit den Trainings je Tag (neuestes zuerst). Die letzten vier Wochen und die Woche, in der t liegt.
function cardDays(list, from, n, now) {
  const d0 = startOfDay(now);
  return [...Array(n)].map((_, i) => { const t = startOfDay(from + i * DAY + 3 * 3600000);
    return { t, ids: list.filter(s => startOfDay(s.start) === t).sort((a, b) => b.start - a.start).map(s => s.id), today: t === d0, fut: t > d0 }; });
}
const cardGrid = (list = realSessions(), now = Date.now()) => cardDays(list, startOfWeek(now) - 21 * DAY, 28, now);
const cardWeek = (list = realSessions(), t = Date.now(), now = Date.now()) => cardDays(list, startOfWeek(t), 7, now);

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
let deck = [], deckAt = 0, deckKey = '';
const dayLong = t => new Date(t).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }), nTr = n => `${n} ${n === 1 ? 'Training' : 'Trainings'}`;
function renderToday() {
  const L = realSessions(), C = cardList(L), wk = k => startOfWeek(C[k].t);
  let n = Math.max(8, C.filter(k => k.t >= startOfWeek()).length); while (n < C.length && wk(n) === wk(n - 1)) n++;   // die Woche der letzten Karte ganz, sonst fehlt ein Tag in der Leiste
  $('hHello').textContent = greeting();
  renderMotiv(L);
  deck = C.slice(0, n); deckAt = Math.min(deckAt, deck.length);
  const key = JSON.stringify([deck, L.length]); if (key !== deckKey) { if (!deckKey || deck[0]?.id !== JSON.parse(deckKey)[0][0]?.id) deckAt = 0; deckKey = key; drawDeck(L.length); }
  renderWeek(); renderSums(L); renderNext(); renderArt(L);
  // Ist eine Sicherung fällig: Punkt an den Initialen und ein Wort in der Zeile „Daten und Sicherung“
  const b = backupState(), due = !!(L.length && b.due);
  $('btnMe').dataset.due = due ? '1' : '';
  $('btnMe').setAttribute('aria-label', 'Einstellungen' + (due ? ', Sicherung fällig' : ''));
  $('setDataDue').textContent = due ? (b.last ? 'fällig' : 'noch nie gesichert') : '';
}
// Montag bis Sonntag der Woche, aus der die oberste Karte ist. Voll = Training, weiß = liegt oben im Stapel, Ring = heute
function renderWeek() {
  const k = deck[deckAt], W = cardWeek(realSessions(), k ? k.t : Date.now()), top = k && startOfDay(k.t), was = $('hWeek').dataset.w, dir = Math.sign(W[0].t - was), WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  setHTML($('hWeek'), W.map((d, i) => { const n = d.ids.length, on = n && d.t === top, c = `<small>${WD[i]}</small><b>${new Date(d.t).getDate()}</b>`, k = `${n ? 'has' : ''}${on ? ' on' : ''}${d.today ? ' now' : ''}${d.fut ? ' fut' : ''}`;
    return n ? `<button class="${k}" data-id="${d.ids[0]}" aria-pressed="${!!on}" aria-label="${dayLong(d.t)}, ${nTr(n)}">${c}</button>` : `<span class="${k}" aria-hidden="true">${c}</span>`; }).join(''));
  $('hWeek').dataset.w = W[0].t; if (was && dir) Nav.step($('hWeek'), dir);
}
// Was die große Zahl ist und was die gestrichelte Linie in der Leiter
const bestLine = k => 'Bester Sprung' + (k.best > k.h ? ` · Bestwert bis dahin ${nf(k.best)} cm` : '');
// Die letzten Trainings als Stapel, ganz hinten der Weg zu allen
function drawDeck(total) {
  const all = total ? `<div class="sn mid"><span class="num">${total}</span><b>Alle Trainings</b><span>Kalender, Liste und Serie</span></div>`
    : `<div class="sn mid"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 12C9 8 9 5 10.5 2.2M12 12c5 .2 8-1.200 9.500-3.700M12 12c-2 4.500-5 6.300-8 6.200M3 8.200C7 6.500 11 7.200 14 9.800M15.600 21.300c.6-4.200-.5-7.600-3.600-9.300M20.700 16.300c-3.200 2.600-7.200 3-10.600 1.300"/></svg><b>Noch kein Training</b><span>Tippe auf die Karte oder unten rechts auf den Start-Knopf.</span></div>`;
  $('hStack').innerHTML = deck.map(k => `<div class="c${tnCls(k.d == null ? 0 : dirOf(k.d, k.pb ? .05 : .5))}"><div class="sn"><b>${dayLong(k.t)}</b><span class="one">${bestLine(k)}</span><div class="sm"><span class="cmn"><span class="num">${nf(k.h)}</span><small>cm</small></span><div class="ladder" aria-hidden="true"></div></div>` +
    (k.d == null ? '' : `<div class="sd1">${dpill(k.d, { pb: k.pb, tol: k.pb ? .05 : .5 })}<span class="one">${k.dt}</span></div>`) + `<div class="one">${k.sub}</div></div></div>`).join('') + `<div class="c">${all}</div>`;
  $('hStack').querySelectorAll('.ladder').forEach((el, i) => drawLadder(el, deck[i].h, deck[i].best, false));
  layDeck();
}
function layDeck(dx = 0) {
  const C = [...$('hStack').children], n = C.length;
  C.forEach((c, i) => { const q = (i - deckAt + n) % n, t = Math.min(q, 3), x = q ? 0 : dx;
    c.style.cssText = `z-index:${n - q};transform:translate(${x}px,${8 * Math.min(t, 2)}px) rotate(${x / 34}deg) scale(${1 - .055 * t});opacity:${t === 3 ? 0 : 1};--in:${q === 0 ? 1 : q === 1 ? Math.min(1, Math.abs(dx) / 90) : 0};--lift:${t * 5}%`; });
  const k = deck[deckAt];
  $('hStack').setAttribute('aria-label', k ? [dayLong(k.t), `Bester ${nf(k.h)} cm`, k.best > k.h ? `Bestwert bis dahin ${nf(k.best)} cm` : '', k.dt, k.sub].filter(Boolean).join(', ') : deck.length ? 'Alle Trainings. Kalender, Liste und Serie' : 'Noch kein Training, Training starten');
}
function flip(to) { deckAt = (to + deck.length + 1) % (deck.length + 1); layDeck(); renderWeek(); }
function throwCard(r) {
  const c = $('hStack').children[deckAt], from = c.style.transform;
  haptic('light'); $('hStack').classList.remove('nomv'); flip(deckAt + 1); if (RM.matches) return;
  c.classList.add('fly');   // liegt danach ganz hinten, bewegt wird nur das Bild
  c.animate([{ transform: from, opacity: 1, zIndex: 100 }, { transform: `translateX(${r * Math.max(520, innerWidth * 1.2)}px) rotate(${r * 15}deg)`, opacity: 1, zIndex: 100 }], { duration: 320, easing: 'ease-out' }).onfinish = () => c.classList.remove('fly');
}
function openDeck() { haptic('light'); const k = deck[deckAt]; if (k) openSaved(saved.find(s => s.id === k.id)); else if (deck.length) openSheet('list'); else goTrain(); }

// Trainings, Sprünge, Bester: Antippen wechselt alle drei gemeinsam
let sumAt = loadLS('ft_kacheln', 0);
function renderSums(L = realSessions()) {
  const s = cardSums(L)[sumAt], g = weekGoal(), D = cardSumDirs(L, g)[sumAt], X = cardSumTexts(L, g)[sumAt], T = [[s.trainings, 0, X[0]], [s.jumps, 0, X[1]], [s.best, 1, X[2]]];
  $('hSumT').textContent = SUM_T[sumAt];
  [...$('hSums').children].forEach((b, i) => { roll(b.querySelector('.num'), T[i][0], T[i][1]); b.querySelector('small').textContent = T[i][2]; tint(b, D[i]); });
}
function renderNext() {
  const n = labNext();
  setHTML($('hNextL'), Array.from({ length: n.of }, (_, i) => `<i${n.of - i <= n.done ? ' class="on"' : ''}></i>`).join('')); $('hNextT').textContent = n.title; $('hNextM').textContent = n.min + ' min'; tint($('hNext'), n.full ? 1 : 0);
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
  list: { t: 'Trainings', draw() { renderHist(); } },
  dev: { t: 'Sprunghöhe', draw() { const L = realSessions(); setHTML($('devSay'), pgSay(L)); renderTrend(); renderTrends(); setHTML($('devMon'), pgMonthTable(L)); } },
  load: { t: 'Belastung', draw() { setHTML($('loadBody'), pgLoadPage(realSessions())); } },
  rec: { t: 'Rekorde', draw() { renderRec(); } },
  set: { t: 'Einstellungen', draw() { fillSettings(); renderBackupInfo(); } },
  plus: { t: 'JumpersLab Plus', draw: () => labSheet('plus') },
  hint: { t: 'Hinweise', draw: () => labSheet('hint') },
  rplus: { t: 'Freunde und Teams', draw: () => drawRankPlus() },
  rback: { t: 'Ich war schon dabei', draw() {} }
};
function drawSheet() { markRange(); if (SHEETS[sheet].t) { $('shT').textContent = SHEETS[sheet].t; $('shS').textContent = ''; } SHEETS[sheet].draw(); }
function openSheet(name, deeper = false) {
  const box = $('shBox');
  if (deeper && sheet) sheetFrom.push({ name: sheet, y: box.scrollTop }); else sheetFrom = [];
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
function sheetBack() { const f = sheetFrom.pop(); if (!f) return closeSheet(); showSheet(f.name); $('shBox').scrollTop = f.y; }
function closeSheet() {
  if (!sheet) return;
  if ($('sh').contains(document.activeElement)) document.activeElement.blur();   // ein offenes Eingabefeld speichert beim Verlassen
  $('sh').hidden = true; sheet = viewed = jumpSel = null; sheetFrom = []; renderRunBar();
}
function openSaved(ses, j = null) { viewed = ses; jumpSel = j; document.querySelectorAll('[data-sh="ses"] details').forEach(d => { d.open = false; }); openSheet('ses', !!sheet); }

// Ein Training: ohne Auswahl der beste Sprung, sonst der gewählte mit Flugkurve und Sprungart
function drawSession() {
  const s = viewed, J = jumpsOf(s), B = J.slice(-80), top = J.reduce((a, j) => !a || j.h > a.h ? j : a, null); if (!J.includes(jumpSel)) jumpSel = null;
  const j = jumpSel || top, t = jumpSel && typeOf(jumpSel), mx = Math.max(1, top ? top.h : 1);
  $('shT').textContent = new Date(s.start).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' }); $('shS').textContent = hhmm(s.start) + (s.end ? ' – ' + hhmm(s.end) : '') + (s.demo ? ' · Demo' : '');
  roll($('jdNum'), j ? j.h : null, 1, 300); drawLadder($('vLadder'), j ? j.h : null, top ? top.h : null, true);
  $('vSub').textContent = !j ? 'Keine Sprünge' : jumpSel ? `Sprung ${J.indexOf(j) + 1} von ${J.length}${t === '?' ? '' : ' · ' + t}` : J.length === 1 ? 'Der einzige Sprung' : `Bester von ${J.length} Sprüngen`;
  const cmp = cardList().find(k => k.id === s.id); $('vCmp').hidden = !cmp || cmp.d == null; $('vCmp').style.visibility = jumpSel ? 'hidden' : '';   // Platz bleibt, sonst rutschen die Säulen unter dem Finger weg
  if (cmp && cmp.d != null) setHTML($('vCmp'), dpill(cmp.d, { pb: cmp.pb, tol: cmp.pb ? .05 : .5 }) + `<span class="one">${cmp.dt}</span>`);
  $('vCard').hidden = !J.length; $('vJump').hidden = !jumpSel; $('vShare').hidden = !j; $('vProto').hidden = !j;
  $('vColT').textContent = jumpSel ? `${nf(j.flight, 0)} ms in der Luft` : 'Alle Sprünge'; $('vColH').hidden = !!jumpSel;
  const c = $('vCols'), k = B.indexOf(jumpSel);
  setHTML(c, B.map(x => `<div><span><i style="height:${(x.h / mx * 100).toFixed(1)}%;background:${TYPE_COL[typeOf(x)]}"></i></span></div>`).join('')); c.classList.toggle('has', k >= 0); c.classList.toggle('dense', B.length > 40);
  [...c.children].forEach((e, i) => e.classList.toggle('on', i === k));
  for (const [a, v] of [['valuemin', 1], ['valuemax', B.length], ['valuenow', k + 1 || B.indexOf(top) + 1], ['valuetext', j ? nf(j.h) + ' cm' : '']]) c.setAttribute('aria-' + a, v);
  setHTML($('legend'), [...TYPES, '?'].filter(t => B.some(x => typeOf(x) === t)).map(t => `<span><i style="background:${TYPE_COL[t]}"></i>${t === '?' ? 'unbekannt' : t}</span>`).join(''));
  if (jumpSel) renderJump(jumpSel);
  renderStats(s); renderTypeTable(s); renderInsight(s); renderCharts(s); renderJumpRows(s);
}
function pickJump(j) { if (j === jumpSel) return; jumpSel = j; haptic('light'); drawSession(); }
const openJump = j => { pickJump(j); $('shBox').scrollTo({ top: 0, behavior: RM.matches ? 'auto' : 'smooth' }); };

// ---------- Verdrahtung, einmal beim Start (app.js init) ----------
function initCards() {
  const S = $('hStack'); let mx = null, md = 0;
  $('hWeek').onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; const i = deck.findIndex(k => String(k.id) === b.dataset.id); if (i >= 0 && i !== deckAt) { haptic('light'); flip(i); } };
  S.onclick = () => { if (Math.abs(md) < 6) openDeck(); };
  S.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDeck(); } else if (deck.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); flip(deckAt + (e.key === 'ArrowRight' ? 1 : -1)); } };
  const letGo = (d, v) => { if (Math.abs(d) > 80 || Math.abs(v) > .5) return throwCard(d + v * 100 > 0 ? 1 : -1); S.classList.remove('nomv'); layDeck(); };
  Nav.drag(S, () => deck.length ? { axis: 'x', start: () => S.classList.add('nomv'), move: layDeck, end: letGo } : null);
  // Web-Demo am Rechner: ziehen mit der Maus
  S.onpointerdown = e => { md = 0; mx = e.pointerType === 'mouse' && deck.length ? e.clientX : null; };
  S.onpointermove = e => { if (mx == null) return; md = e.clientX - mx; if (Math.abs(md) < 6) return; S.setPointerCapture(e.pointerId); S.classList.add('nomv'); layDeck(md); };
  S.onpointerup = S.onpointercancel = () => { if (mx != null && Math.abs(md) >= 6) letGo(md, 0); mx = null; };
  $('hSums').onclick = e => { if (!e.target.closest('button')) return; haptic('light'); sumAt = (sumAt + 1) % 3; saveLS('ft_kacheln', sumAt); renderSums(); };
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
  $('vShare').onclick = () => openShare(jumpSel || jumpsOf(viewed).reduce((a, j) => !a || j.h > a.h ? j : a, null));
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
    $('setRulH').textContent = { inHeight: 'Daraus schätzt die App deine Schrittlänge.', inMass: 'Für Absprungkraft und Leistung.', inWeekGoal: 'Trainings pro Woche, steht auf der Übersicht.' }[i.id]; showRuler(i); fillSettings(); };
}
