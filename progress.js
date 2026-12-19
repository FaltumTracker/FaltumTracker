'use strict';
// Tab „Fortschritt“ (v0.39, 15.12.2026, Wunsch Poldi): Ob man sich verbessert, wie viel man springt und was die Rekorde sind.
// Drei Karten auf einer Seite (ohne Scrollen), jede mit Pfeil zu einer Detailseite:
//   Entwicklung: Ø Sprunghöhe der letzten 30 Tage gegen die 30 Tage davor, Ø je Kalendermonat.
//   Belastung:   Sprünge je Tag dieser Woche, nach Intensität. Detail: Wochen blättern, 12 Wochen, Anstrengung aus dem Bericht.
//   Rekorde:     höchster Sprung (alle Zeiten, 30 Tage), Ø Höhe, Sprünge pro Training und Woche. Detail: alle Bestwerte.
// Entscheidungen Poldi (15.12.):
//   - eigener Tab unten
//   - „Sprünge über X cm“: X = 90 % des persönlichen Bestwerts
//   - Intensität nach Höhe, gemessen am heutigen Bestwert: leicht unter 70 %, mittel 70 bis 90 %, hart ab 90 %
//   - Vergleich „Vormonat“ = letzte 30 Tage gegen die 30 Tage davor; die Monatstabelle nach Kalendermonaten
//   - nach dem Training „Wie war dein Training?“ (5 Gesichter) und Anstrengung 1 bis 10, als letzte Seite im Bericht.
//     17.12. (Max): die Frage „Tut dir etwas weh?“ ist wieder raus (SICHERHEIT.md 2.8, bei Leistung und Training bleiben).
// Braucht app.js (realSessions, jumpsOf, typeOf, analyze, durOf, openSaved, nf, mean, esc, setHTML, haptic, DAY, startOfWeek, startOfDay, …).

const PG = {
  HARD: .9, MID: .7,                                  // Anteil vom Bestwert
  MOODS: ['Schlecht', 'Mäßig', 'Okay', 'Gut', 'Super'],
  RPE: { 1: 'sehr leicht', 2: 'leicht', 3: 'locker', 4: 'etwas anstrengend', 5: 'anstrengend', 6: 'anstrengend', 7: 'sehr anstrengend', 8: 'sehr anstrengend', 9: 'extrem anstrengend', 10: 'Maximum' }
};
const MONTHS_S = () => [...Array(12)].map((_, i) => new Date(2026, i, 1).toLocaleDateString(LOC, { month: 'short' }).replace('.', ''));
const MONTHS_L = () => [...Array(12)].map((_, i) => new Date(2026, i, 1).toLocaleDateString(LOC, { month: 'long' }));

// ---------- Rechnen (auch für den Bericht) ----------
const pgJumps = L => L.flatMap(s => jumpsOf(s));
const pgHs = L => pgJumps(L).map(j => j.h);
function pgBest(list = realSessions(), until = Infinity) {   // Bestwert aller Trainings bis zum Zeitpunkt (einschließlich)
  let b = null; for (const s of list) if (s.start <= until) for (const j of jumpsOf(s)) if (b == null || j.h > b) b = j.h;
  return b;
}
// Grenze für „Sprünge über X cm“: 90 % des Bestwerts, auf ganze cm gerundet
const pgHardLine = best => best == null ? null : Math.round(best * PG.HARD);
const pgMidLine = best => best == null ? null : Math.round(best * PG.MID);
// Intensität eines Sprungs: 2 = hart, 1 = mittel, 0 = leicht
const pgLevel = (h, best) => h >= pgHardLine(best) ? 2 : h >= pgMidLine(best) ? 1 : 0;
function pgLevels(J, best) { const c = [0, 0, 0]; if (best != null) for (const j of J) c[pgLevel(j.h, best)]++; return c; }

// Ø Sprunghöhe letzte 30 Tage gegen die 30 Tage davor. Ein Vergleich erst, wenn es in beiden Zeiträumen
// mindestens 2 Trainings mit Sprüngen gibt, sonst sagt die Prozentzahl nichts.
function pg30(list = realSessions(), now = Date.now()) {
  const W = 30 * DAY, A = list.filter(s => s.start > now - W && s.start <= now && jumpsOf(s).length),
    B = list.filter(s => s.start > now - 2 * W && s.start <= now - W && jumpsOf(s).length);
  const a = mean(pgHs(A)), b = B.length >= 2 && A.length >= 1 ? mean(pgHs(B)) : null;
  return { now: a, before: b, nA: A.length, nB: B.length, pct: a != null && b != null && b > 0 ? (a - b) / b * 100 : null,
    best: A.length ? Math.max(...pgHs(A)) : null };
}

// Kalendermonate mit Training, älteste zuerst: Ø, Bester, Sprünge, Trainings, Sprünge über der Grenze
function pgMonths(list = realSessions()) {
  const m = new Map(), best = pgBest(list), line = pgHardLine(best);
  for (const s of list) {
    const J = jumpsOf(s); if (!J.length) continue;
    const d = new Date(s.start), k = d.getFullYear() * 12 + d.getMonth();
    const e = m.get(k) || { k, y: d.getFullYear(), mo: d.getMonth(), hs: [], n: 0, t: 0, over: 0 };
    e.hs.push(...J.map(j => j.h)); e.n += J.length; e.t++; e.over += J.filter(j => line != null && j.h >= line).length;
    m.set(k, e);
  }
  const out = [...m.values()].sort((a, b) => a.k - b.k);
  out.forEach((e, i) => { e.avg = mean(e.hs); e.best = Math.max(...e.hs); e.prev = i && out[i - 1].k === e.k - 1 ? out[i - 1].avg : null; delete e.hs; });
  return out;
}

// Sprünge je Tag einer Woche (Montag bis Sonntag) nach Intensität
function pgWeek(list, w0, best) {
  return [...Array(7)].map((_, i) => {
    const t0 = startOfDay(w0 + i * DAY + 3 * 3600000), t1 = startOfDay(t0 + DAY + 3 * 3600000);
    const L = list.filter(s => s.start >= t0 && s.start < t1), J = pgJumps(L);
    return { t: t0, n: J.length, lv: pgLevels(J, best), trainings: L.length, fut: t0 > startOfDay() };
  });
}

// Ø Sprünge pro Woche: die 4 vollen Wochen vor dieser (überall derselbe Wert). Erst, wenn in 2 davon trainiert wurde.
function pgWeekAvg(list, w0 = startOfWeek()) {
  const n = [1, 2, 3, 4].map(k => sumRange(list, w0 - k * 7 * DAY, w0 - (k - 1) * 7 * DAY).jumps);
  return n.filter(x => x).length >= 2 ? mean(n) : null;
}

// Anstrengung × Minuten (Trainingslast nach Foster): nur Trainings mit Antwort im Bericht
const pgFeelLoad = s => s.feel && s.feel.rpe ? s.feel.rpe * durOf(s) / 60000 : 0;

// ---------- Kleine Bausteine ----------
const PG_ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 3.5 11 8l-4.5 4.5"/></svg>';
const PG_BACK = '<svg viewBox="0 0 12 20"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>';
const pgWD = () => LANG === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['M', 'D', 'M', 'D', 'F', 'S', 'S'];
// Unterschied in Prozent als Pille, grün/rot wie die Trends (nur Rückblick, nur Höhe und Anzahl)
function pgPct(p, tol = 1) {
  if (p == null || !isFinite(p)) return '';
  const r = Math.round(p), cls = Math.abs(p) < tol ? 'eq' : p > 0 ? 'up' : 'down';
  return `<span class="pg-d ${cls}">${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r)} %</span>`;
}
function pgDelta(d, u = 'cm', dec = 1, tol = .5) {
  if (d == null || !isFinite(d)) return '';
  const cls = Math.abs(d) < tol ? 'eq' : d > 0 ? 'up' : 'down';
  return `<span class="pg-d ${cls}">${d >= 0 ? '+' : '−'}${nf(Math.abs(d), dec)}${u ? ' ' + u : ''}</span>`;
}
// gestapelter Balken (hart unten, dann mittel, dann leicht), Höhe relativ zu mx
function pgStack(lv, mx, h) {
  const tot = lv[0] + lv[1] + lv[2]; if (!tot) return '';
  const px = v => Math.max(v ? 2 : 0, Math.round(v / mx * h));
  return `<span class="pgs" style="height:${px(tot)}px"><i class="l0" style="flex:${lv[0]}"></i><i class="l1" style="flex:${lv[1]}"></i><i class="l2" style="flex:${lv[2]}"></i></span>`;
}
const pgLegend = best => best == null ? '' : `<div class="pg-leg"><span><i class="l2"></i>hart ab ${pgHardLine(best)} cm</span><span><i class="l1"></i>mittel</span><span><i class="l0"></i>leicht unter ${pgMidLine(best)} cm</span></div>`;
// fünf Gesichter, gezeichnet (Mund von traurig bis lachend)
function pgFace(i, cls = '') {
  const mouth = ['M8 17.5c2-2.6 6-2.6 8 0', 'M8.5 16.6c2-1.2 5-1.2 7 0', 'M8.5 16h7', 'M8.5 15.2c2 1.4 5 1.4 7 0', 'M7.8 14.4c1.4 3.4 7 3.4 8.4 0'][i];
  return `<svg class="pgf ${cls}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><circle class="e" cx="9" cy="10" r="1.1"/><circle class="e" cx="15" cy="10" r="1.1"/><path d="${mouth}"/></svg>`;
}

// ---------- Tab ----------
let pgView = 'home', pgWeekOff = 0;
function renderProgress() {
  const el = $('progBody'); if (!el) return;
  const nav = $('progNav'), title = $('progTitle');
  const back = `<button class="navback" data-pg="home">${PG_BACK}Fortschritt</button>`;
  title.hidden = pgView !== 'home';
  setHTML(nav, pgView === 'home' ? '' : back);
  const list = realSessions();
  if (!list.some(s => jumpsOf(s).length)) {
    setHTML(el, `<div class="otile"><div class="lbl">Noch keine Trainings</div><div class="hint" style="margin-top:6px">Nach deinem ersten Training stehen hier deine Entwicklung, deine Belastung und deine Rekorde.</div></div>`);
    return;
  }
  const was = el._html;
  setHTML(el, pgView === 'dev' ? pgDevPage(list) : pgView === 'load' ? pgLoadPage(list) : pgView === 'rec' ? pgRecPage(list) : pgHome(list));
  if (el._html !== was && Nav.dir !== -1) countUp(el);   // nur bei neuem Inhalt und nicht beim Zurückgehen, sonst liest ein zweites Hochzählen die halbe Zahl als Endwert
}
window.renderProgress = renderProgress;

function pgOpen(v) {
  // Belastung öffnet bei der Woche, die auch die Karte zeigt: ohne Sprung in dieser Woche die letzte
  if (v === 'load') pgWeekOff = pgJumps(realSessions().filter(s => s.start >= startOfWeek())).length ? 0 : 1;
  haptic('light'); Nav.go(v === 'home' ? -1 : 1, () => { pgView = v; renderProgress(); window.scrollTo(0, 0); });
}

function pgHome(list) {
  const best = pgBest(list), m30 = pg30(list), months = pgMonths(list).slice(-4);
  const MS = MONTHS_S();
  // Entwicklung
  let dev = `<div class="pg-big"><span class="num">${nf(m30.now)}</span><small>cm</small>${pgPct(m30.pct)}</div>
    <div class="osub">${m30.pct != null ? `Ø Sprunghöhe, 30 Tage · vorher ${nf(m30.before)} cm` : m30.now != null ? 'Ø Sprunghöhe, 30 Tage · Vergleich ab 2 Trainings davor' : 'In den letzten 30 Tagen kein Training'}</div>`;
  if (months.length >= 2) {
    const a = months.map(e => e.avg), lo = Math.floor(Math.min(...a) - 4), hi = Math.max(...a);
    dev += `<div class="pg-mon" data-scrub>${months.map((e, i) => `<div class="${i === months.length - 1 ? 'cur' : ''}" data-tip="Ø ${nf(e.avg)} cm|${MONTHS_L()[e.mo]} · ${nJ(e.n)}"><b>${nf(e.avg)}</b><span class="bar" style="height:${Math.round(8 + (e.avg - lo) / Math.max(1, hi - lo) * 30)}px"></span><small>${MS[e.mo]}</small></div>`).join('')}</div>`;
  }
  // Belastung diese Woche
  // Noch kein Sprung diese Woche: die letzte Woche zeigen, sonst steht nur eine leere Fläche da (Emulator-Test 15.12.)
  const base = pgWeekAvg(list, startOfWeek());
  let w0 = startOfWeek(), wk = pgWeek(list, w0, best), last = false;
  if (!wk.some(d => d.n)) { w0 -= 7 * DAY; wk = pgWeek(list, w0, best); last = true; }
  const tot = wk.reduce((a, d) => a + d.n, 0), mx = Math.max(1, ...wk.map(d => d.n));
  const lv = wk.reduce((a, d) => a.map((x, i) => x + d.lv[i]), [0, 0, 0]);
  const WD = pgWD();
  const days = wk.map((d, i) => `<div class="${d.fut ? 'fut' : ''}${!last && d.t === startOfDay() ? ' now' : ''}"${d.n ? ` data-tip="${nJ(d.n)}|${pgWDL(i)}${d.lv[2] ? ` · ${d.lv[2]} hart` : ''}"` : ''}><b>${d.n ? d.n : d.fut || d.t === startOfDay() ? '' : '–'}</b><span class="col">${pgStack(d.lv, mx, 58)}</span><small>${WD[i]}</small></div>`).join('');
  const load = `<div class="pg-wk"><span class="num" data-n="${tot}">${tot}</span><span class="osub">${last ? 'Sprünge letzte Woche' : 'Sprünge'}${base != null ? ` · Ø ${Math.round(base)} pro Woche` : ''}${lv[2] ? ` · ${lv[2]} hart` : ''}</span></div>
    <div class="pg-days" data-scrub role="img" aria-label="${esc(wk.map((d, i) => `${pgWDL(i)}: ${d.fut ? '' : d.n ? d.n + ' Sprünge' : 'Pause'}`).join(', '))}">${days}</div>`;
  // Rekorde
  const all = pgHs(list), L30 = list.filter(s => s.start > Date.now() - 30 * DAY && jumpsOf(s).length);
  const n30 = L30.reduce((a, s) => a + jumpsOf(s).length, 0), w4 = base;
  const R = [['Höchster Sprung', nf(best), 'cm'], ['Letzte 30 Tage', nf(m30.best), 'cm'], ['Ø Sprunghöhe', nf(mean(all)), 'cm'],
    ['Pro Training', L30.length ? String(Math.round(n30 / L30.length)) : '–', 'Sprünge'], ['Pro Woche', w4 ? String(Math.round(w4)) : '–', 'Sprünge'],
    ['Über ' + pgHardLine(best) + ' cm', String(all.filter(h => h >= pgHardLine(best)).length), 'Sprünge']];
  const rec = `<div class="pg-rec">${R.map(([l, v, u]) => `<div><div class="v">${v}<small>${u}</small></div><div class="l">${esc(l)}</div></div>`).join('')}</div>`;
  const card = (k, l, inner, aria) => `<section class="otile pg-card"><div class="ohead"><span class="lbl">${l}</span><button class="oarrow" data-pg="${k}" aria-label="${aria}">${PG_ARROW}</button></div>${inner}</section>`;
  return card('dev', 'Entwicklung', dev, 'Entwicklung nach Monaten ansehen') + card('load', 'Belastung', load, 'Belastung und Wochen ansehen') + card('rec', 'Rekorde', rec, 'Alle Rekorde ansehen');
}

// ---------- Detail: Entwicklung ----------
function pgDevPage(list) {
  const m30 = pg30(list), months = pgMonths(list), ML = MONTHS_L(), best = pgBest(list);
  let h = `<h1 class="large">Entwicklung</h1>`;
  h += `<section class="otile"><div class="lbl">Letzte 30 Tage</div>
    <div class="pg-big"><span class="num">${nf(m30.now)}</span><small>cm</small>${pgPct(m30.pct)}</div>
    <div class="osub">${m30.pct != null ? `Ø Sprunghöhe. In den 30 Tagen davor ${nf(m30.before)} cm (${m30.nB} ${m30.nB === 1 ? 'Training' : 'Trainings'}).` : 'Ø Sprunghöhe. Der Vergleich erscheint, sobald es in den 30 Tagen davor mindestens 2 Trainings gibt.'}</div></section>`;
  if (months.length >= 2) {
    const f = months[0], l = months[months.length - 1], d = l.avg - f.avg;
    h += `<p class="pg-say">Seit ${ML[f.mo]}${f.y !== l.y ? ' ' + f.y : ''} ${Math.abs(d) < .5 ? 'springst du im Schnitt etwa gleich hoch' : `ist dein Schnitt um ${nf(Math.abs(d))} cm ${d > 0 ? 'gestiegen' : 'gesunken'}`} (${nf(f.avg)} auf ${nf(l.avg)} cm).</p>`;
  }
  h += `<h2>Nach Monaten</h2><div class="group pg-tab"><div class="pg-tr hd"><span>Monat</span><span>Ø</span><span>Bester</span><span>Sprünge</span></div>` +
    [...months].reverse().map(e => `<div class="pg-tr"><span>${ML[e.mo]}${e.y !== new Date().getFullYear() ? ' ' + e.y : ''}<small>${e.t} ${e.t === 1 ? 'Training' : 'Trainings'}</small></span>` +
      `<span><b>${nf(e.avg)}</b>${e.prev != null ? pgDelta(e.avg - e.prev) : ''}</span><span>${nf(e.best)}</span><span>${e.n}<small>${e.over} über ${pgHardLine(best)} cm</small></span></div>`).join('') + '</div>';
  h += `<p class="hint pg-note">Ø = Schnitt aller Sprünge im Monat in cm. Kleine Zahl unter Ø: Unterschied zum Monat davor. „Über ${pgHardLine(best)}“: Sprünge über 90 % deines Bestwerts (${nf(best)} cm). Der laufende Monat ist noch nicht fertig.</p>`;
  return h;
}

// ---------- Detail: Belastung ----------
function pgLoadPage(list) {
  const best = pgBest(list), w0 = startOfWeek() - pgWeekOff * 7 * DAY, wk = pgWeek(list, w0, best);
  const first = Math.min(...list.map(s => s.start)), canBack = w0 > startOfWeek(first);
  const tot = wk.reduce((a, d) => a + d.n, 0), lv = wk.reduce((a, d) => a.map((x, i) => x + d.lv[i]), [0, 0, 0]);
  const fmt = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' });
  const wl = pgWeekOff === 0 ? 'Diese Woche' : pgWeekOff === 1 ? 'Letzte Woche' : `${fmt(w0)} – ${fmt(w0 + 6 * DAY)}`;
  const mx = Math.max(1, ...wk.map(d => d.n));
  let h = `<h1 class="large">Belastung</h1>`;
  h += `<div class="pg-wnav"><button data-pg="wk-1"${canBack ? '' : ' disabled'} aria-label="Woche davor">‹</button><b>${wl}</b><button data-pg="wk+1"${pgWeekOff ? '' : ' disabled'} aria-label="Woche danach">›</button></div>`;
  h += `<div class="group pg-dl">` + wk.map((d, i) => {
    const name = pgWDL(i), date = new Date(d.t).toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' });
    const right = d.fut || (!d.n && d.t === startOfDay()) ? '' : d.n ? `<span><b>${d.n}</b> ${d.n === 1 ? 'Sprung' : 'Sprünge'}</span>` : '<span class="dim">Pause</span>';
    const bar = d.n ? `<span class="pg-hb">${[2, 1, 0].map(k => d.lv[k] ? `<i class="l${k}" style="width:${d.lv[k] / mx * 100}%"></i>` : '').join('')}</span>` : '';
    return `<div class="pg-dr${d.fut ? ' fut' : ''}"><span class="d">${name}<small>${date}</small></span><span class="r">${right}${bar}</span></div>`;
  }).join('') + '</div>';
  h += `<div class="pg-sum"><span><b>${tot}</b> Sprünge</span><span><b>${lv[2]}</b> hart</span><span><b>${lv[1]}</b> mittel</span><span><b>${lv[0]}</b> leicht</span></div>`;
  h += pgLegend(best);
  // 12 Wochen, gestapelt
  const W = [...Array(12)].map((_, i) => { const a = startOfWeek() - (11 - i) * 7 * DAY, L = list.filter(s => s.start >= a && s.start < a + 7 * DAY);
    return { a, lv: pgLevels(pgJumps(L), best), n: pgJumps(L).length, fl: L.reduce((x, s) => x + pgFeelLoad(s), 0) }; });
  const mxw = Math.max(1, ...W.map(w => w.n));
  h += `<h2>Sprünge pro Woche</h2><div class="otile"><div class="pg-12" data-scrub role="img" aria-label="${esc(W.map(w => `${fmt(w.a)}: ${w.n}`).join(', '))}">${W.map((w, i) => `<div class="${i === 11 - pgWeekOff ? 'cur' : ''}" data-tip="${nJ(w.n)}|Woche ab ${fmt(w.a)}${w.lv[2] ? ` · ${w.lv[2]} hart` : ''}"><span class="col">${pgStack(w.lv, mxw, 90)}</span><small>${i % 3 === 2 ? fmt(w.a) : ''}</small></div>`).join('')}</div></div>`;
  // Anstrengung aus dem Bericht
  const F = list.filter(s => s.feel && (s.feel.mood || s.feel.rpe)).slice(0, 8);
  h += `<h2>Wie waren deine Trainings?</h2>`;
  if (!F.length) h += `<div class="otile"><div class="hint">Am Ende des Trainingsberichts fragt die App, wie das Training war und wie anstrengend es war. Deine Antworten stehen dann hier.</div></div>`;
  else {
    const mxf = Math.max(1, ...W.map(w => w.fl));
    if (W.some(w => w.fl)) h += `<div class="otile"><div class="lbl">Anstrengung × Minuten pro Woche</div><div class="pg-12 sm">${W.map((w, i) => `<div class="${i === 11 - pgWeekOff ? 'cur' : ''}"><span class="col"><span class="pgs" style="height:${w.fl ? Math.max(2, Math.round(w.fl / mxf * 60)) : 0}px"><i class="l1" style="flex:1"></i></span></span><small>${i % 3 === 2 ? fmt(w.a) : ''}</small></div>`).join('')}</div>
      <div class="hint" style="margin-top:6px">Nur Trainings, bei denen du die Anstrengung angegeben hast. Mehr ist nicht automatisch besser.</div></div>`;
    h += `<div class="group pg-fl">` + F.map(s => `<button class="cell pg-fr" data-pgses="${s.id}">${s.feel.mood ? pgFace(s.feel.mood - 1, 'm' + s.feel.mood) : '<span class="pgf"></span>'}<span class="grow">${esc(new Date(s.start).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' }))}<br><span class="info">${s.feel.mood ? PG.MOODS[s.feel.mood - 1] : ''}${s.feel.mood && s.feel.rpe ? ' · ' : ''}${s.feel.rpe ? `Anstrengung ${s.feel.rpe}/10` : ''}</span></span><span class="v">${jumpsOf(s).length}<small> Sprünge</small></span>${CHEV}</button>`).join('') + '</div>';
  }
  h += `<p class="hint pg-note">Die Stufen richten sich nach deinem Bestwert (${nf(best)} cm): hart ab 90 %, mittel ab 70 %. Wird dein Bestwert höher, rutschen ältere Sprünge eine Stufe tiefer.</p>`;
  return h;
}

// ---------- Detail: Rekorde ----------
function pgRecPage(list) {
  const fmtD = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' });
  const recs = [];   // [Titel, Wert, Info, Training]
  const top = (L, f) => { let b = null, bs = null; for (const s of L) for (const j of jumpsOf(s)) if (f(j) && (!b || j.h > b.h)) { b = j; bs = s; } return [b, bs]; };
  const [bj, bs] = top(list, () => true);
  if (bj) recs.push(['Höchster Sprung aller Zeiten', nf(bj.h) + ' cm', fmtD(bj.at) + (typeOf(bj) === '?' ? '' : ' · ' + typeOf(bj)), bs]);
  const L30 = list.filter(s => s.start > Date.now() - 30 * DAY);
  const [b30, s30] = top(L30, () => true);
  if (b30) recs.push(['Höchster Sprung, 30 Tage', nf(b30.h) + ' cm', fmtD(b30.at), s30]);
  for (const t of TYPES.filter(x => x !== 'Andere')) { const [b, s] = top(list, j => typeOf(j) === t); if (b && b !== bj) recs.push(['Höchster ' + t, nf(b.h) + ' cm', fmtD(b.at), s]); }
  const withJ = list.filter(s => jumpsOf(s).length), all = pgHs(withJ);
  recs.push(['Ø Sprunghöhe, alle Trainings', nf(mean(all)) + ' cm', `${all.length.toLocaleString(LOC)} Sprünge`, null]);
  const ba = withJ.filter(s => jumpsOf(s).length >= 10).map(s => [s, mean(jumpsOf(s).map(j => j.h))]).sort((a, b) => b[1] - a[1])[0];
  if (ba) recs.push(['Bester Schnitt in einem Training', nf(ba[1]) + ' cm', fmtD(ba[0].start) + ' · ab 10 Sprüngen', ba[0]]);
  const months = pgMonths(list), bm = [...months].sort((a, b) => b.avg - a.avg)[0];
  if (bm && months.length >= 2) recs.push(['Bester Monat', 'Ø ' + nf(bm.avg) + ' cm', MONTHS_L()[bm.mo] + ' ' + bm.y, null]);
  const most = withJ.reduce((m, s) => !m || jumpsOf(s).length > jumpsOf(m).length ? s : m, null);
  if (most) recs.push(['Meiste Sprünge in einem Training', String(jumpsOf(most).length), fmtD(most.start), most]);
  const line = pgHardLine(bj && bj.h), mo = withJ.map(s => [s, jumpsOf(s).filter(j => j.h >= line).length]).sort((a, b) => b[1] - a[1])[0];
  if (mo && mo[1]) recs.push([`Meiste Sprünge über ${line} cm`, String(mo[1]), fmtD(mo[0].start) + ' · in einem Training', mo[0]]);
  let wBest = null; for (let a = startOfWeek(Math.min(...withJ.map(s => s.start))); a <= startOfWeek(); a = startOfWeek(a + 8 * DAY)) {
    const n = sumRange(withJ, a, a + 7 * DAY).jumps; if (!wBest || n > wBest[1]) wBest = [a, n]; }
  if (wBest) recs.push(['Meiste Sprünge in einer Woche', String(wBest[1]), 'Woche ab ' + fmtD(wBest[0]), null]);
  const n30 = L30.filter(s => jumpsOf(s).length);
  if (n30.length) recs.push(['Sprünge pro Training', 'Ø ' + Math.round(pgJumps(n30).length / n30.length), 'letzte 30 Tage', null]);
  const w4 = pgWeekAvg(list);
  if (w4) recs.push(['Sprünge pro Woche', 'Ø ' + Math.round(w4), 'die 4 Wochen vor dieser', null]);
  recs.push(['Sprünge insgesamt', all.length.toLocaleString(LOC), `${withJ.length} Trainings seit ${fmtD(Math.min(...withJ.map(s => s.start)))}`, null]);
  pgRecPage.recs = recs;
  return `<h1 class="large">Rekorde</h1><div class="group">` + recs.map(([l, v, i, s], k) =>
    s ? `<button class="cell rec" data-pgrec="${k}"><span class="grow"><span>${esc(l)}</span><br><span class="info">${esc(i)}</span></span><span class="v">${esc(v)}</span>${CHEV}</button>`
      : `<div class="cell rec"><span class="grow"><span>${esc(l)}</span><br><span class="info">${esc(i)}</span></span><span class="v">${esc(v)}</span></div>`).join('') + '</div>';
}

function pgClick(e) {
  const b = e.target.closest('[data-pg],[data-pgrec],[data-pgses]'); if (!b || b.disabled) return;
  if (b.dataset.pgrec != null) { const r = pgRecPage.recs && pgRecPage.recs[+b.dataset.pgrec]; if (r && r[3]) openSaved(r[3]); return; }
  if (b.dataset.pgses != null) { const s = saved.find(x => String(x.id) === b.dataset.pgses); if (s) openSaved(s); return; }
  const v = b.dataset.pg;
  if (v === 'wk-1' || v === 'wk+1') { pgWeekOff = Math.max(0, pgWeekOff + (v === 'wk-1' ? 1 : -1)); haptic('light'); renderProgress(); const dl = document.querySelector('#progBody .pg-dl'); Nav.step(dl, v === 'wk-1' ? -1 : 1); Nav.grow(dl); return; }
  pgOpen(v);
}
document.addEventListener('DOMContentLoaded', () => {
  $('progBody') && $('progBody').addEventListener('click', pgClick);
  $('progNav') && $('progNav').addEventListener('click', pgClick);
});

// ---------- Fragen nach dem Training (letzte Seite im Bericht) ----------
// Antworten liegen am Training: ses.feel = { mood: 1–5, rpe: 1–10, at }.
function feelHtml(ses) {
  const f = ses.feel || {};
  const faces = PG.MOODS.map((m, i) => `<button class="fq-face${f.mood === i + 1 ? ' on' : ''}" data-rp="mood" data-v="${i + 1}" aria-pressed="${f.mood === i + 1}">${pgFace(i)}<span>${m}</span></button>`).join('');
  const rpe = [...Array(10)].map((_, i) => `<button class="fq-n${f.rpe === i + 1 ? ' on' : ''}" data-rp="rpe" data-v="${i + 1}" aria-pressed="${f.rpe === i + 1}">${i + 1}</button>`).join('');
  return `<div class="fq">
    <div class="fq-q">Wie war dein Training?</div><div class="fq-faces">${faces}</div>
    <div class="fq-q">Wie anstrengend war es?</div><div class="fq-rpe">${rpe}</div>
    <div class="fq-l"><span>sehr leicht</span><span>${f.rpe ? `${f.rpe}: ${PG.RPE[f.rpe]}` : ''}</span><span>Maximum</span></div>
  </div>`;
}
async function feelSet(ses, k, v) {
  ses.feel = Object.assign({}, ses.feel, { [k]: v, at: Date.now() });
  try { await dbPutSession(ses); } catch {}
  haptic('light');
}
