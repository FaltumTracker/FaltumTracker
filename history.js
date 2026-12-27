'use strict';
// Trainings und Rekorde (21.12.2026, Wunsch Max): Der Kalender antwortet, die Liste gehört zum gezeigten Monat, Rekorde stehen als Karten.
// Braucht app.js, progress.js und cards.js.

// ---------- Rechnen: gleich in iphone/FaltumKern/…/Verlauf.swift (Soll-Werte: iphone/Vergleich/erzeugen.mjs) ----------
const monthNo = t => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); };
const monthDays = k => { const y = Math.floor(k / 12), m = k % 12; return { lead: (new Date(y, m, 1).getDay() + 6) % 7, T: [...Array(new Date(y, m + 1, 0).getDate())].map((_, i) => new Date(y, m, i + 1).getTime()) }; };
// Trainings je Tag, neuestes zuerst. Stufe nach Sprüngen, gemessen am eigenen Schnitt je Trainingstag: 0 wenig, 1 mittel, 2 viele.
// list = alles, was in der Liste steht. real = was zählt: Demo-Trainings nur, solange es kein echtes gibt.
function histDays(list, real) {
  const g = new Map(), R = new Set(real);
  for (const s of [...list].sort((a, b) => b.start - a.start)) {
    const t = startOfDay(s.start), d = g.get(t) || g.set(t, { L: [], n: 0, top: null }).get(t); d.L.push(s);
    if (R.has(s)) for (const j of jumpsOf(s)) { d.n++; if (d.top == null || j.h > d.top) d.top = j.h; }
  }
  const avg = mean([...g.values()].filter(d => d.n).map(d => d.n));
  for (const d of g.values()) d.lvl = !d.n || d.n < avg * .75 ? 0 : d.n <= avg * 1.25 ? 1 : 2;
  return g;
}
// Ein Monat: Tage mit Stufe, der Tag mit dem höchsten Sprung, darunter die Wochen mit ihren Trainings (neueste zuerst)
function histMonth(k, list, real, now = Date.now()) {
  const g = histDays(list, real), R = new Set(real), today = startOfDay(now), { lead, T } = monthDays(k), weeks = [];
  const days = T.map((t, i) => { const d = g.get(t); return { d: i + 1, t, ids: d ? d.L.map(s => s.id) : [], n: d ? d.n : 0, lvl: d ? d.lvl : -1, top: d ? d.top : null, best: false, today: t === today, fut: t > today }; });
  const top = days.reduce((a, d) => d.top != null && (!a || d.top > a.top) ? d : a, null); if (top) top.best = true;
  const L = list.filter(s => monthNo(s.start) === k).sort((a, b) => b.start - a.start);
  for (const s of L) { const a = startOfWeek(s.start); let w = weeks[weeks.length - 1]; if (!w || w.a !== a) weeks.push(w = { a, jumps: 0, ids: [] }); w.ids.push(s.id); if (R.has(s)) w.jumps += jumpsOf(s).length; }
  return { lead, days, weeks, trainings: L.filter(s => R.has(s)).length, jumps: days.reduce((a, d) => a + d.n, 0), best: top ? top.top : null };
}
// Zwölf Monate, je Tag die Stufe oder -1 ohne Training
function histYear(y, list, real) {
  const g = histDays(list, real);
  return [...Array(12)].map((_, m) => { const { lead, T } = monthDays(y * 12 + m), lvls = T.map(t => g.has(t) ? g.get(t).lvl : -1); return { lead, lvls, n: T.reduce((a, t) => a + (g.has(t) ? g.get(t).L.length : 0), 0) }; });
}
// Unterschied des besten Sprungs zum letzten Training der gleichen Art, sonst zum Training davor, bei einem neuen Bestwert zum alten Bestwert
function histDelta(real) {
  const out = new Map(), art = new Map(); let mx = null, last = null;   // art: letzter Wert je Art der Einheit
  for (const s of real.filter(s => jumpsOf(s).length).sort((a, b) => a.start - b.start)) {
    const h = Math.max(...jumpsOf(s).map(j => j.h)), pb = mx != null && h > mx; out.set(s.id, { d: mx == null ? null : cmDiff(h, pb ? mx : (s.kind && art.get(s.kind)) ?? last), pb });
    mx = Math.max(mx ?? h, h); last = h; if (s.kind) art.set(s.kind, h);
  }
  return out;
}
// Alle Sprünge als höchstens n Säulen (0 bis 1), der Reihe nach. Bei mehr Sprüngen steht jede Säule für den höchsten ihrer Gruppe.
function histBars(J, n = 40) {
  const m = Math.min(n, J.length), H = [...Array(m)].map((_, i) => Math.max(...J.slice(Math.floor(i * J.length / m), Math.floor((i + 1) * J.length / m)).map(j => j.h)));
  const hi = Math.max(...H), lo = Math.min(...H) - (hi - Math.min(...H)) * .25; return H.map(h => hi > lo ? (h - lo) / (hi - lo) : 1);
}
// Wie der Rekord gewachsen ist: je Training höchstens eine Stufe, der höchste Sprung dieses Trainings, wenn er alle davor schlägt
function recSteps(list, type = null) {
  const out = []; let mx = -1;
  for (const s of [...list].sort((a, b) => a.start - b.start)) {
    const j = jumpsOf(s).filter(j => !type || typeOf(j) === type).reduce((a, j) => !a || j.h > a.h ? j : a, null);
    if (j && j.h > mx) { mx = j.h; out.push({ h: j.h, at: j.at, art: typeOf(j), id: s.id }); }
  }
  return out;
}
// Die drei höchsten Sprünge. Bei gleicher Höhe zählt der frühere.
const recTop = (list, type = null) => list.flatMap(s => jumpsOf(s).filter(j => !type || typeOf(j) === type).map(j => ({ h: j.h, at: j.at, art: typeOf(j), id: s.id }))).sort((a, b) => b.h - a.h || a.at - b.at).slice(0, 3);
// Übrige Rekorde als Kacheln. go sagt, wohin das Antippen führt: ein Training, eine Woche in „Belastung“ oder ein Monat im Kalender.
function recTiles(list, now = Date.now()) {
  const L = list.filter(s => jumpsOf(s).length), out = [], fmtD = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' }); if (!L.length) return out;
  const most = f => L.reduce((a, s) => { const v = f(s); return v != null && (!a || v > a[0]) ? [v, s] : a; }, null), add = (t, v, u, i, go) => out.push({ t, v, u, i, ...go });
  const n = most(s => jumpsOf(s).length); add('Meiste Sprünge in einem Training', String(n[0]), '', fmtD(n[1].start), { ses: n[1].id });
  const a = most(s => jumpsOf(s).length >= 10 ? mean(jumpsOf(s).map(j => j.h)) : null); if (a) add('Bester Schnitt in einem Training', nf(a[0]), 'cm', fmtD(a[1].start) + ' · ab 10 Sprüngen', { ses: a[1].id });
  const line = pgHardLine(pgBest(L)), o = most(s => jumpsOf(s).filter(j => j.h >= line).length); if (o[0]) add(`Meiste Sprünge über ${line} cm`, String(o[0]), '', fmtD(o[1].start) + ' · in einem Training', { ses: o[1].id });
  let w = null; for (let t = startOfWeek(Math.min(...L.map(s => s.start))); t <= startOfWeek(now); t = startOfWeek(t + 8 * DAY)) { const c = sumRange(L, t, t + 7 * DAY).jumps; if (!w || c > w[0]) w = [c, t]; }
  add('Meiste Sprünge in einer Woche', String(w[0]), '', 'Woche ab ' + fmtD(w[1]), { week: w[1] });
  const j = recTop(L.filter(s => s.start > now - 30 * DAY))[0]; if (j) add('Höchster Sprung, 30 Tage', nf(j.h), 'cm', fmtD(j.at), { ses: j.id, at: j.at });
  const M = pgMonths(L), m = [...M].sort((x, y) => y.avg - x.avg)[0]; if (M.length > 1) add('Bester Monat', 'Ø ' + nf(m.avg), 'cm', MONTHS_L()[m.mo] + ' ' + m.y, { month: m.k });
  return out;
}
// Summen und Mittelwerte sind keine Rekorde und stehen als Text darunter
function recTotals(list, now = Date.now()) {
  const L = list.filter(s => jumpsOf(s).length), n = pgJumps(L).length, L30 = L.filter(s => s.start > now - 30 * DAY), w = pgWeekAvg(list, startOfWeek(now)); if (!L.length) return [];
  return [`${n.toLocaleString(LOC)} ${n === 1 ? 'Sprung' : 'Sprünge'} in ${nTr(L.length)} seit ${new Date(Math.min(...L.map(s => s.start))).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' })}`, `Ø ${nf(mean(pgHs(L)))} cm über alle Sprünge`,
    L30.length ? `Ø ${Math.round(pgJumps(L30).length / L30.length)} Sprünge pro Training in den letzten 30 Tagen` : '', w ? `Ø ${Math.round(w)} Sprünge pro Woche in den 4 Wochen vor dieser` : ''].filter(Boolean);
}

// Wochen in Folge und wie viel vom Wochenziel geschafft ist
function histStreak(real) {
  const n = weekStreak(real), goal = weekGoal(), cur = sumRange(real, startOfWeek()).trainings;
  return { n, goal, cur, text: cur >= goal ? `Wochenziel geschafft: ${cur} von ${goal} Trainings` : cur ? `Diese Woche ${cur} von ${goal} Trainings` : n ? 'Trainier bis Sonntag, dann hält die Serie.' : 'Ein Training diese Woche startet die Serie.' };
}

// ---------- Blatt Trainings ----------
let calK = null, calSel = null, calYear = false, histKey = null;   // gezeigter Monat (null = der des letzten Trainings), gewählter Tag, Jahr statt Monat
function resetHist() { calK = calSel = null; calYear = false; }
function openMonth(k) { openSheet('list', !!sheet); calK = k; drawSheet(); }
const calRange = () => ({ from: monthNo(Math.min(...saved.map(s => s.start))), to: Math.max(monthNo(Date.now()), monthNo(Math.max(...saved.map(s => s.start)))) });
const calCan = dir => { const { from, to } = calRange(); return calYear ? Math.floor(calK / 12) + dir >= Math.floor(from / 12) && Math.floor(calK / 12) + dir <= Math.floor(to / 12) : calK + dir >= from && calK + dir <= to; };
function calStep(dir) {
  if (!calCan(dir)) return; const { from, to } = calRange(); haptic('light');
  calK = calYear ? Math.max(from, Math.min(to, calK + 12 * dir)) : calK + dir; calSel = null; renderHist(); Nav.step($('calG'), dir);
}
const histTime = ses => { const m = Math.round(durOf(ses) / 60000); return !ses.end ? '' : m < 60 ? `${Math.max(1, m)} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
const histPill = x => !x || x.d == null ? '' : x.pb ? '<span class="hpb">Bestwert</span>' : Math.abs(x.d) < .05 ? '<span class="dp eq">gleich</span>' : dpill(x.d, { u: '' });
const histDir = x => !x || x.d == null ? 0 : x.pb ? 1 : dirOf(x.d);
const histBarsHtml = (J, n) => { const B = histBars(J, n), top = B.indexOf(1); return `<span class="hbar" aria-hidden="true">${B.map((v, i) => `<i${i === top ? ' class="t"' : ''} style="height:${Math.max(8, v * 100).toFixed(0)}%"></i>`).join('')}</span>`; };
const bestOf = ses => jumpsOf(ses).reduce((a, j) => Math.max(a ?? 0, j.h), null);
// Zeile eines Trainings: Tag, alle Sprünge als Säulen, bester Wert und der Unterschied zum Training davor
function histRow(ses, D) {
  const d = new Date(ses.start), J = jumpsOf(ses), h = bestOf(ses);
  return `<span class="hday"><small>${d.toLocaleDateString(LOC, { weekday: 'short' }).replace('.', '')}</small><b>${d.getDate()}</b></span>` +
    `<span class="grow">${J.length ? histBarsHtml(J, 40) : ''}<span class="info one">${[ses.demo ? 'Demo' : hhmm(ses.start), ses.kind, nJ(J.length), histTime(ses)].filter(Boolean).join(' · ')}</span></span>` +
    `<span class="hb">${nf(h)}<small> cm</small>${histPill(D.get(ses.id))}</span>`;
}
const histName = ses => { const h = histLine(ses); return esc(`${h.title}, ${ses.kind ? ses.kind + ', ' : ''}${h.sub}, Bester ${nf(h.best)} cm`); };
const histCells = (L, D = histDelta(realSessions())) => L.map(s => `<button class="cell hrow" data-pgses="${s.id}" aria-label="${histName(s)}">${histRow(s, D)}</button>`).join('');
// Der gewählte Tag als Karte. Mehrere Trainings: mehrere Karten. Ohne Training sagt sie, wann das letzte davor war.
function histDayHtml(t, L, D) {
  const lang = new Date(t).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  if (L.length) return L.map(s => { const J = jumpsOf(s), h = bestOf(s);
    return `<button class="otile hbig${tnCls(histDir(D.get(s.id)))}" data-pgses="${s.id}"><span class="htop"><span>${lang}${L.length > 1 || s.demo ? ` · ${s.demo ? 'Demo' : hhmm(s.start)}` : ''}${s.kind ? ' · ' + s.kind : ''}</span>${histPill(D.get(s.id))}</span><span class="cmn"><span class="num">${nf(h)}</span><small>cm</small></span>` +
      `${J.length ? histBarsHtml(J, 80) : ''}<span class="hst"><span><b>${J.length}</b> ${J.length === 1 ? 'Sprung' : 'Sprünge'}</span>${J.length ? `<span><b>${nf(mean(J.map(j => j.h)))}</b> Schnitt</span>` : ''}${s.end ? `<span><b>${histTime(s)}</b></span>` : ''}${CHEV}</span></button>`; }).join('');
  const v = saved.filter(s => s.start < t).sort((a, b) => b.start - a.start)[0];
  return `<div class="hnone" role="status"><b>${lang}: ${t === startOfDay() ? 'noch kein Training' : 'Pause'}</b><span>${v ? `Davor trainiert am ${new Date(v.start).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' })}, ${nJ(jumpsOf(v).length)}` : 'Davor gibt es kein Training.'}</span></div>`;
}
function renderHist() {
  const list = saved, real = realSessions(); $('histNone').hidden = !!list.length; for (const id of ['histStreak', 'histCal', 'histBody', 'histFoot']) $(id).hidden = !list.length; if (!list.length) { histKey = null; return; }
  if (calK == null) calK = monthNo(Math.max(...list.map(s => s.start)));
  // Serie in einer Zeile, je Training des Wochenziels ein Strich
  const { n, goal, cur, text } = histStreak(real);
  setHTML($('histStreak'), `<span class="num${n ? '' : ' off'}">${n}</span><span class="grow"><b>${n === 1 ? 'Woche' : 'Wochen'} in Folge</b><small>${text}</small></span>` +
    (goal <= 7 ? `<span class="hpips" aria-hidden="true">${[...Array(goal)].map((_, i) => `<i${i < cur ? ' class="on"' : ''}></i>`).join('')}</span>` : ''));
  const M = histMonth(calK, list, real), y = Math.floor(calK / 12), ML = MONTHS_L(), name = calYear ? String(y) : `${ML[calK % 12]} ${y}`;
  const arrow = (d, t) => `<button data-cs="${d}" aria-label="${t}"${calCan(d) ? '' : ' disabled'}>${d < 0 ? '‹' : '›'}</button>`;
  const grid = calYear ? `<div id="calG" class="hyr">${histYear(y, list, real).map((m, i) => `<button data-cm="${y * 12 + i}"${m.n ? '' : ' disabled'} aria-label="${ML[i]}: ${nTr(m.n)}"><b>${MONTHS_S()[i]}</b><small>${m.n || ''}</small><svg viewBox="0 0 70 60" aria-hidden="true">${m.lvls.map((l, i) => `<circle${l < 0 ? '' : ` class="v${l}"`} cx="${(m.lead + i) % 7 * 10 + 5}" cy="${Math.floor((m.lead + i) / 7) * 10 + 5}" r="4.2"/>`).join('')}</svg></button>`).join('')}</div>`
    : `<div id="calG" class="hmo">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<span class="wd" aria-hidden="true">${d}</span>`).join('')}${'<span></span>'.repeat(M.lead)}${M.days.map(d => { const k = `d${d.lvl < 0 ? '' : ' v' + d.lvl}${d.today ? ' now' : ''}${d.best ? ' best' : ''}`;
        return d.fut ? `<span class="${k} fut" aria-hidden="true"><b>${d.d}</b></span>` : `<button class="${k}" data-cd="${d.t}" aria-pressed="${calSel === d.t}" aria-label="${d.d}. ${ML[calK % 12]}: ${d.ids.length ? `${nTr(d.ids.length)}, ${nJ(d.n)}` : 'Pause'}"><b>${d.d}</b></button>`; }).join('')}</div>` +
      '<div class="hleg" aria-hidden="true"><span><i class="v0"></i>wenig</span><span><i class="v1"></i>mittel</span><span><i class="v2"></i>viele Sprünge</span><span><i class="o"></i>höchster</span></div>';
  setHTML($('histCal'), `<div class="hhd">${arrow(-1, calYear ? 'Voriges Jahr' : 'Voriger Monat')}<button data-cy aria-expanded="${calYear}" aria-label="${name}, ${calYear ? 'Monat zeigen' : 'ganzes Jahr zeigen'}">${name}<i></i></button>${arrow(1, calYear ? 'Nächstes Jahr' : 'Nächster Monat')}</div>${grid}`);
  // Darunter der gewählte Tag oder die Summe des Monats, dann die Wochen. Nur bei einer Änderung neu bauen, sonst klappt ein aufgewischtes „Löschen“ zu.
  const Y = calYear && sumRange(real, monthAt(y * 12), monthAt(y * 12 + 12)), by = new Map(list.map(s => [s.id, s])), D = histDelta(real), key = JSON.stringify([calK, calSel, Y, calYear, startOfDay(), M.weeks, M.weeks.flatMap(w => w.ids.map(i => [i, by.get(i).end, by.get(i).kind, D.get(i)]))]); if (key === histKey) return; histKey = key;
  const box = $('histBody'); box.innerHTML = ''; $('histFoot').hidden = calYear || !M.weeks.length; const summe = (S, t) => `<div class="hsum"><span><b class="num">${S.trainings}</b>${S.trainings === 1 ? 'Training' : 'Trainings'}</span><span><b class="num">${S.jumps.toLocaleString(LOC)}</b>${S.jumps === 1 ? 'Sprung' : 'Sprünge'}</span><span><b class="num">${nf(S.best)}</b>Bester, cm</span></div>${S.jumps ? `<button class="tinted wide hshare">${t} als Bild teilen</button>` : ''}`;
  if (calYear) { box.innerHTML = summe({ ...Y, list: null }, 'Jahr'); return; }
  const sel = M.days.find(d => d.t === calSel);
  box.innerHTML = sel ? histDayHtml(sel.t, sel.ids.map(i => by.get(i)), D) : !M.weeks.length ? '<div class="hnone"><b>In diesem Monat kein Training</b></div>'
    : summe(M, 'Monat');
  for (const w of M.weeks) {
    const h = document.createElement('h3'), g = document.createElement('div'); h.innerHTML = `<span>${pgWeekTitle(Math.round((startOfWeek() - w.a) / (7 * DAY)))}</span><small>${nJ(w.jumps)}</small>`; g.className = 'group'; box.append(h, g);
    for (const id of w.ids) {
      const ses = by.get(id), row = document.createElement('div'); row.className = 'swrow';
      row.innerHTML = `<div class="swdel"><button aria-label="Training löschen">Löschen</button></div><div class="cell swfront hrow" tabindex="0" role="button" aria-label="${histName(ses)}">${histRow(ses, D)}</div>`;
      swipeRow(row.querySelector('.swfront'), () => openSaved(ses)); row.querySelector('.swdel button').onclick = () => deleteSaved(ses); g.append(row);
    }
  }
}
// Mehrere Trainings an einem Tag (Belastung): kurze Auswahl
function openDayOf(t) {
  const L = realSessions().filter(s => startOfDay(s.start) === t).sort((a, b) => a.start - b.start); if (L.length < 2) return L.length ? openSaved(L[0]) : undefined;
  $('infoBody').innerHTML = `<h3>${esc(new Date(t).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3><div class="group">${histCells(L)}</div>`; $('infoBg').hidden = false;
}

// ---------- Blatt Rekorde ----------
let recAt = null;   // gewählte Stufe im Verlauf, null = der Rekord von heute
// nurStufe: nur im Verlauf weitergefahren, Kacheln und Summen bleiben
function renderRec(nurStufe) {
  const L = realSessions(), none = !pgJumps(L).length; $('recNone').hidden = !none; $('recAll').hidden = none; if (none) return;
  const S = recSteps(L, recType), s = S[recAt] || S[S.length - 1], last = !s || s === S[S.length - 1], day = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' });
  document.querySelectorAll('#rChips button').forEach(b => b.setAttribute('aria-selected', String((b.dataset.a || null) === recType)));
  roll($('rNum'), s ? s.h : null, 1, 300); drawLadder($('rLadder'), s ? s.h : null, s ? S[S.length - 1].h : null, true);
  $('rSub').hidden = !s; if (s) { setHTML($('rSub'), `<span class="grow">${last ? 'Dein höchster Sprung' : 'Rekord bis dahin'} · ${day(s.at)}${recType || s.art === '?' ? '' : ' · ' + s.art}</span>${CHEV}`); $('rSub').dataset.ses = s.id; $('rSub').dataset.at = s.at; }
  $('rNo').hidden = !!s; $('rGrow').hidden = S.length < 2; if (S.length > 1) drawSteps(S, s);
  if (nurStufe) return;
  const T = recTop(L, recType); $('rTopT').hidden = !T.length;
  setHTML($('rTop'), T.map((j, i) => `<button class="tl tn" style="--tn:${TYPE_COL[j.art]}" data-ses="${j.id}" data-at="${j.at}"><span class="rno">${i + 1}</span><span class="num">${nf(j.h)}</span><small>${new Date(j.at).toLocaleDateString(LOC, { day: 'numeric', month: 'short' })}</small></button>`).join(''));
  setHTML($('rTiles'), recTiles(L).map(x => `<button class="tl"${x.ses ? ` data-ses="${x.ses}"${x.at ? ` data-at="${x.at}"` : ''}` : x.week ? ` data-week="${x.week}"` : ` data-month="${x.month}"`}><span class="tlb">${x.t}</span><span class="cmn"><span class="num">${x.v}</span>${x.u ? `<small>${x.u}</small>` : ''}</span><small>${x.i}</small></button>`).join(''));
  setHTML($('rTotal'), recTotals(L).map(t => `<span>${t}</span>`).join('')); renderTypes();
}
// Verlauf als Stufen: waagrecht, solange der Rekord hielt, senkrecht, wenn er fiel. Der Finger wählt die nächste Stufe.
function drawSteps(S, s) {
  const el = $('rLine'), W = el.clientWidth || 320, H = 96, t0 = S[0].at, t1 = Math.max(Date.now(), t0 + DAY), lo = S[0].h, hi = S[S.length - 1].h, X = t => 6 + (t - t0) / (t1 - t0) * (W - 12), Y = h => 74 - (h - lo) / (hi - lo) * 62;
  S.forEach((q, i) => { q.x = X(q.at); });
  setHTML($('rPlus'), pgDelta(hi - lo)); el._S = S;
  el.setAttribute('aria-valuemax', S.length); el.setAttribute('aria-valuenow', S.indexOf(s) + 1); el.setAttribute('aria-valuetext', `${nf(s.h)} cm, ${new Date(s.at).toLocaleDateString(LOC, { day: 'numeric', month: 'long', year: 'numeric' })}`);
  setHTML(el, `<svg width="${W}" height="${H}" aria-hidden="true"><path d="M${S.map((q, i) => (i ? `H${q.x.toFixed(1)}V${Y(q.h).toFixed(1)}` : `${q.x.toFixed(1)} ${Y(q.h).toFixed(1)}`)).join('')}H${W - 6}"/>${S.map(q => `<circle cx="${q.x.toFixed(1)}" cy="${Y(q.h).toFixed(1)}" r="${q === s ? 6 : S.length > 12 ? 1.5 : 3.5}"${q === s ? ' class="on"' : ''}/>`).join('')}<text x="6" y="${H - 3}">${new Date(t0).toLocaleDateString(LOC, { month: 'short', year: 'numeric' })}</text><text x="${W - 6}" y="${H - 3}" text-anchor="end">heute</text></svg>`);
}
function pickStep(i) { const S = $('rLine')._S; if (!S || !S[i] || i === (recAt ?? S.length - 1)) return; recAt = i; haptic('light'); renderRec(true); }

// ---------- Verdrahtung, einmal beim Start (app.js init) ----------
function initHist() {
  const C = $('histCal');
  C.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const x = b.dataset;
    if (x.cs) return calStep(+x.cs); haptic('light');
    if (x.cy != null) { calYear = !calYear; calSel = null; } else if (x.cm) { calK = +x.cm; calYear = false; } else if (x.cd) calSel = calSel === +x.cd ? null : +x.cd;
    renderHist(); if (!x.cd) Nav.fade($('calG')); else if (calSel) Nav.fade($('histBody').firstElementChild); };
  // Wischen wechselt den Monat. Links am Rand gehört das Wischen dem Zurück.
  Nav.drag(C, (e, t) => t.clientX <= 28 ? null : { axis: 'x', move: d => { $('calG').style.transform = `translateX(${d * (calCan(d < 0 ? 1 : -1) ? 1 : .25)}px)`; },
    end(d, v) { const g = $('calG'), from = g.style.transform, dir = d < 0 ? 1 : -1; g.style.transform = ''; if ((Math.abs(d) > 60 || Math.abs(v) > .5) && calCan(dir)) calStep(dir); else if (!RM.matches) g.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: EASE }); } });
  $('histBody').addEventListener('click', e => { if (e.target.closest('.hshare')) { haptic('light'); calYear ? shareYear(Math.floor(calK / 12)) : shareMonth(calK); } });
  $('rChips').onclick = e => { const b = e.target.closest('button'); if (!b) return; haptic('light'); recType = b.dataset.a || null; recAt = null; renderRec(); if (tab === 'prog') drawRec(); };
  const R = $('rLine'), near = x => R._S.reduce((a, q, i) => Math.abs(q.x - x) < Math.abs(R._S[a].x - x) ? i : a, 0);
  finger(R, () => 1000, i => pickStep(near(i / 1000 * R.clientWidth)));
  R.onkeydown = e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!d) return; e.preventDefault(); pickStep((recAt ?? R._S.length - 1) + d); };
  $('recAll').addEventListener('click', e => { const b = e.target.closest('[data-ses],[data-week],[data-month]'); if (!b) return; const x = b.dataset; haptic('light');
    if (x.month) return openMonth(+x.month);
    if (x.week) { openSheet('load', true); pgWeekOff = Math.round((startOfWeek() - x.week) / (7 * DAY)); return drawSheet(); }
    const s = saved.find(q => String(q.id) === x.ses); if (s) openSaved(s, x.at ? jumpsOf(s).find(j => j.at === +x.at) : null); });
}
