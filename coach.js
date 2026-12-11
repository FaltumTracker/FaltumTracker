'use strict';
// ======================================================================
// Coach: kurze Hinweise aus den eigenen Messwerten. Läuft ganz auf dem Handy, ohne Server und ohne KI-Modell:
// feste Regeln über analyze() und die Wochenwerte aus app.js. Jeder Hinweis nennt die Zahl, auf der er beruht.
// Wortwahl (SICHERHEIT 2.8): nur Messwerte und Trainingsplanung. Keine Aussagen über Verletzungen,
// Überlastung, Gesundheit oder Diagnosen.
// Wird vor app.js geladen und ruft dessen Funktionen erst beim Anzeigen auf.
// Ein Hinweis: { t: Überschrift, d: Erklärung, c: '' | 'up' (besser geworden) | 'pb' (Rekord) }
// ======================================================================
const COACH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.5z"/></svg>';

function coachCard(tips, foot) {
  if (!tips.length) return '';
  return `<div class="group coach"><div class="ch">${COACH_ICON}Coach</div>` +
    tips.map(x => `<div class="tip ${x.c || ''}"><b>${esc(x.t)}</b><span>${esc(x.d)}</span></div>`).join('') +
    (foot ? `<div class="cf">${esc(foot)}</div>` : '') + '</div>';
}

const bestOf = s => analyze(s).best ?? null;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Home: höchstens zwei Hinweise, der wichtigste zuerst
function coachHome() {
  const list = realSessions();   // neueste zuerst
  if (!list.length) return [{ t: 'Dein erstes Training', d: 'Spring dich ein paar Minuten ein, dann 10 Sprünge mit vollem Einsatz. Das ist dein Startwert, an dem du alles Weitere misst.' }];
  const out = [], last = list[0], r = analyze(last);
  const daysAgo = Math.round((startOfDay() - startOfDay(last.start)) / DAY);

  // Rekord im letzten Training (nur, solange es frisch ist)
  if (daysAgo <= 3 && list.length > 1 && r.best != null) {
    const before = Math.max(...list.slice(1).map(s => bestOf(s) ?? 0));
    if (r.best > before) out.push({ t: `Rekord: ${nf(r.best)} cm`, d: `Dein letztes Training hatte deinen höchsten Sprung bisher, ${nf(r.best - before)} cm über dem alten Bestwert. Merk dir, was du anders gemacht hast.`, c: 'pb' });
  }
  // deutlich mehr Sprünge als in den Wochen davor
  const t = jumpTrend(list);
  if (t && t.acute >= t.base * 1.3) out.push({ t: 'Mehr Sprünge als sonst', d: `${t.acute} Sprünge in 7 Tagen, in den 4 Wochen davor waren es im Schnitt ${nf(t.base, 0)} pro Woche. Steigere die Menge lieber Schritt für Schritt und plan ruhige Tage ein.` });
  // Bestwerte der letzten 3 Trainings gegen die 3 davor
  if (list.length >= 6) {
    const a = mean(list.slice(0, 3).map(bestOf).filter(x => x != null)), b = mean(list.slice(3, 6).map(bestOf).filter(x => x != null));
    if (a != null && b != null && a - b >= 1) out.push({ t: `+${nf(a - b)} cm in Form`, d: `Deine besten Sprünge der letzten 3 Trainings liegen im Schnitt ${nf(a - b)} cm höher als in den 3 davor.`, c: 'up' });
    else if (a != null && b != null && b - a >= 1.5) out.push({ t: `Bestwerte ${nf(b - a)} cm niedriger`, d: 'Deine letzten 3 Trainings lagen unter den 3 davor. Probier ein kurzes Training mit wenigen Sprüngen in voller Höhe und langen Pausen. So siehst du, was gerade drin ist.' });
  }
  // Ermüdung im letzten Training
  if (r.fatigue != null && r.fatigue < -8) out.push({ t: 'Zum Ende hin niedriger', d: `Im letzten Training lagen die letzten 10 Sprünge ${nf(-r.fatigue, 0)} % unter den ersten 10. Kürzere Serien mit Pausen halten die Höhe länger oben.` });
  // Wochenziel
  const goal = weekGoal(), cur = sumRange(list, startOfWeek());
  if (cur.trainings >= goal) out.push({ t: 'Wochenziel geschafft', d: `${cur.trainings} von ${goal} Trainings diese Woche.`, c: 'up' });
  else if (daysAgo >= 4) out.push({ t: `Letztes Training vor ${daysAgo} Tagen`, d: `Noch ${plural(goal - cur.trainings, 'Training', 'Trainings')} bis zu deinem Wochenziel. Fang ruhig mit weniger Sprüngen an.` });
  // Abstand der besten Sprünge zum Schnitt
  if (r.top20 != null && r.top20 >= 4) out.push({ t: `${nf(r.top20)} cm Luft nach oben`, d: 'So weit lagen deine besten 20 % im letzten Training über deinem Schnitt. Jeder Sprung wie deine guten: das ist das Ziel.' });
  return out.slice(0, 2);
}

// Nach dem Training: bis zu drei Hinweise zu genau diesem Training
function coachSession(ses) {
  const r = analyze(ses), out = [];
  if (!r.n) return out;
  const prev = realSessions().filter(s => s !== ses && s.start < ses.start && (!s.demo || ses.demo));
  if (prev.length && r.best != null) {
    const before = Math.max(...prev.map(s => bestOf(s) ?? 0));
    if (before > 0 && r.best > before) out.push({ t: `Neuer Rekord: ${nf(r.best)} cm`, d: `${nf(r.best - before)} cm über deinem bisherigen Bestwert von ${nf(before)} cm.`, c: 'pb' });
  }
  const avgs = prev.slice(0, 5).map(s => analyze(s).avg).filter(x => x != null);
  if (avgs.length >= 3 && r.avg != null) {
    const m = mean(avgs), d = r.avg - m;
    if (Math.abs(d) >= 0.5) out.push({ t: `Schnitt ${d > 0 ? '+' : '−'}${nf(Math.abs(d))} cm`, d: `${nf(r.avg)} cm heute, ${nf(m)} cm im Mittel deiner letzten ${avgs.length} Trainings.`, c: d > 0 ? 'up' : '' });
  }
  if (r.fatigue != null && r.fatigue < -5) out.push({ t: 'Zum Ende hin niedriger', d: `Die letzten 10 Sprünge lagen ${nf(-r.fatigue, 0)} % unter den ersten 10. Kürzere Serien mit Pausen halten die Höhe länger oben.` });
  else if (r.fatigue != null && r.fatigue > 5) out.push({ t: 'Am Ende höher als am Anfang', d: `Die letzten 10 Sprünge lagen ${nf(r.fatigue, 0)} % über den ersten 10. Mit längerem Aufwärmen bist du früher auf Höhe.` });
  if (r.top20 != null && r.n >= 5 && r.top20 >= 3) out.push({ t: `${nf(r.top20)} cm Luft nach oben`, d: 'So weit lagen deine besten 20 % über deinem Schnitt.' });
  if (!out.length) out.push({ t: plural(r.n, 'Sprung', 'Sprünge') + ' gespeichert', d: 'Nach ein paar Trainings mehr vergleicht der Coach dich mit dir selbst.' });
  return out.slice(0, 3);
}

// Statistik: Hinweise über den gewählten Zeitraum (L = Trainings im Zeitraum, neueste zuerst)
function coachStats(L) {
  const out = [];
  if (L.length < 2) return out;
  // Bestwerte: zweite Hälfte des Zeitraums gegen die erste
  const B = [...L].reverse().map(bestOf).filter(x => x != null);
  if (B.length >= 4) {
    const h = B.length >> 1, d = mean(B.slice(-h)) - mean(B.slice(0, h));
    if (Math.abs(d) >= 0.5) out.push({ t: `Bestwerte ${d > 0 ? '+' : '−'}${nf(Math.abs(d))} cm`, d: `Die neuere Hälfte deiner Trainings im Zeitraum liegt ${nf(Math.abs(d))} cm ${d > 0 ? 'höher' : 'niedriger'} als die ältere.`, c: d > 0 ? 'up' : '' });
    else out.push({ t: 'Bestwerte stabil', d: `Zwischen der älteren und der neueren Hälfte deiner Trainings liegen weniger als 0,5 cm.` });
  }
  // Trainings pro Woche
  const span = Math.max(7 * DAY, Date.now() - L[L.length - 1].start), perWeek = L.length / (span / (7 * DAY));
  const goal = weekGoal();
  out.push({ t: `${nf(perWeek)} Trainings pro Woche`, d: perWeek >= goal ? `Im Schnitt erreichst du dein Wochenziel von ${goal}.` : `Dein Wochenziel sind ${goal}. Regelmäßig zählt mehr als selten und lang.`, c: perWeek >= goal ? 'up' : '' });
  // stärkste Sprungart
  const J = L.flatMap(s => jumpsOf(s)), types = TYPES.map(t => { const h = J.filter(j => typeOf(j) === t).map(j => j.h); return { t, n: h.length, avg: mean(h) }; })
    .filter(x => x.n >= 5 && x.t !== 'Andere').sort((a, b) => b.avg - a.avg);
  if (types.length >= 2) out.push({ t: `Am höchsten beim ${types[0].t}`, d: `Ø ${nf(types[0].avg)} cm aus ${types[0].n} Sprüngen, beim ${types[types.length - 1].t} Ø ${nf(types[types.length - 1].avg)} cm.` });
  return out.slice(0, 3);
}
