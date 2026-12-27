'use strict';
// Trainingsbericht nach dem Training (v0.37, 14.12.2026, Wunsch Poldi): Man soll sehen, was man im Training gemacht hat.
// Zwei Formen, Wahl in den Einstellungen (localStorage 'ft_report'):
//   'story' (Standard, Entwurf B): dunkel, fünf Seiten zum Durchtippen wie eine Instagram-Story, am Ende Teilen.
//   'page'  (Entwurf A): eine lange Seite zum Scrollen, hell oder dunkel wie die App.
// Es stehen nur Werte drin, die die zwei Schuhsensoren messen oder die die App daraus rechnet. Keine Wirkversprechen.
// Grün und Rot nur im Vergleich mit früheren Trainings und nur bei Höhe und Anzahl. Belastung und Strecke ohne Farbe.
// Braucht app.js (analyze, jumpsOf, durOf, realSessions, bestBefore, openShare, nf, …).

const reportMode = () => { try { return localStorage.getItem('ft_report') === 'page' ? 'page' : 'story'; } catch { return 'story'; } };
const RP_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z"/></svg>';
const RP_FLAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V3h11l-1.5 4L16 11H7v10z"/></svg>';
const RP_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 4 14h5v6h6v-6h5z"/></svg>';
const RP_MILESTONES = [100, 250, 500, 1000, 2500, 5000, 7500, 10000, 15000, 20000, 30000, 50000];
const hm = hhmm;   // app.js
const sumOf = a => a.reduce((x, y) => x + y, 0);

// ---------- Zahlen für den Bericht ----------
function reportData(ses) {
  const r = analyze(ses), J = jumpsOf(ses), d = { ses, r, J, n: J.length };
  d.start = ses.start; d.end = ses.end || Date.now(); d.dur = durOf(ses);
  d.sumH = sumOf(J.map(j => j.h)) / 100;                                  // m, alle Sprunghöhen zusammen
  const fl = J.map(j => j.flight).filter(x => x > 0);
  d.air = sumOf(fl) / 1000; d.airAvg = fl.length ? d.air / fl.length : null;   // s
  d.bestJ = J.reduce((a, j) => !a || j.h > a.h ? j : a, null);
  d.bestType = d.bestJ ? typeOf(d.bestJ) : null;

  // Frühere Trainings dieses Profils (ohne Demo, wenn es echte gibt), älteste zuletzt
  const prev = realSessions().filter(s => s !== ses && s.start < ses.start && jumpsOf(s).length);
  d.prevCount = prev.length;
  d.old = bestBefore(ses.start, ses);
  d.pb = d.bestJ && d.old != null && d.bestJ.h > d.old;

  // Meilensteine
  const ms = [];
  if (d.pb) ms.push({ ic: RP_STAR, t: 'Neuer Bestwert', s: `${nf(d.bestJ.h)} cm · vorher ${nf(d.old)} cm`, chip: 'Neuer Bestwert' });
  else if (d.bestJ && prev.length) {   // Bestwert je Sprungart, wenn es den Gesamt-Bestwert nicht gab
    const t = d.bestType, ok = TYPES.includes(t);
    let ob = null; for (const s of prev) for (const j of jumpsOf(s)) if (typeOf(j) === t && (ob == null || j.h > ob)) ob = j.h;
    if (ok && ob != null && d.bestJ.h > ob) ms.push({ ic: RP_STAR, t: `Neuer Bestwert beim ${t}`, s: `${nf(d.bestJ.h)} cm · vorher ${nf(ob)} cm`, chip: `Bestwert ${t}` });
  }
  const ziel = jumpGoal(); if (ziel && d.bestJ && d.bestJ.h >= ziel && (d.old == null || d.old < ziel)) ms.push({ ic: RP_FLAG, t: 'Sprungziel erreicht', s: `${ziel} cm · heute ${nf(d.bestJ.h)} cm`, chip: `Ziel ${ziel} cm erreicht` });
  const before = sumOf(prev.map(s => jumpsOf(s).length)), total = before + d.n;
  const m = RP_MILESTONES.filter(x => before < x && x <= total).pop();
  if (m && prev.length) {
    const jm = J[m - before - 1];
    ms.push({ ic: RP_FLAG, t: `${m.toLocaleString(LOC)} Sprünge mit Faltum`, s: jm ? `Der ${m.toLocaleString(LOC)}. war heute um ${hm(jm.at)}` : '', chip: `${m.toLocaleString(LOC)} Sprünge` });
  }
  if (prev.length >= 2) {
    const more = prev.find(s => jumpsOf(s).length >= d.n);   // prev ist neueste zuerst
    if (!more) ms.push({ ic: RP_UP, t: 'Meiste Sprünge in einem Training', s: `${d.n} · so viele wie noch nie`, chip: 'Meiste Sprünge' });
    else {
      const wk = Math.floor((ses.start - more.start) / 604800000);
      if (wk >= 2) ms.push({ ic: RP_UP, t: `Meiste Sprünge seit ${wk} Wochen`, s: `${d.n} · zuletzt mehr am ${new Date(more.start).toLocaleDateString(LOC, { day: 'numeric', month: 'long' })}`, chip: `Meiste Sprünge seit ${wk} Wochen` });
    }
  }
  d.ms = ms;

  // Sprünge je 5 Minuten über die ganze Zeit des Trainings, bei kurzen Trainings (bis 20 Min.) je Minute
  const BIN = d.end - d.start <= 1200000 ? 60000 : 300000, nb = Math.max(1, Math.ceil((d.end - d.start) / BIN));
  d.binLbl = BIN === 60000 ? 'Sprünge je Min.' : 'Sprünge je 5 Min.';
  d.bins = Array(nb).fill(0);
  for (const j of J) d.bins[Math.min(nb - 1, Math.max(0, Math.floor((j.at - d.start) / BIN)))]++;
  if (nb >= 4) {   // zwei Abschnitte nebeneinander mit den meisten Sprüngen
    let bi = 0; for (let i = 1; i < nb - 1; i++) if (d.bins[i] + d.bins[i + 1] > d.bins[bi] + d.bins[bi + 1]) bi = i;
    d.busy = [d.start + bi * BIN, Math.min(d.end, d.start + (bi + 2) * BIN)]; d.busyIdx = [bi, bi + 1];
  }

  // Sprungarten
  d.types = TYPES.map(t => { const a = J.filter(j => typeOf(j) === t); return { t, n: a.length, avg: a.length ? mean(a.map(j => j.h)) : null }; }).filter(x => x.n);
  const other = J.filter(j => !TYPES.includes(typeOf(j))).length;
  if (other) d.types.push({ t: 'Ohne Art', n: other, avg: null });

  // Erste und letzte 10
  if (d.n >= 20) { d.first10 = mean(J.slice(0, 10).map(j => j.h)); d.last10 = mean(J.slice(-10).map(j => j.h)); }

  // Vergleich mit dem Schnitt der letzten 5 Trainings
  const last5 = prev.slice(0, 5);
  if (last5.length >= 2) {
    const A = last5.map(analyze);
    d.cmp = { k: last5.length, best: mean(A.map(a => a.best)), avg: mean(A.map(a => a.avg)), n: mean(A.map(a => a.n)),
      load: mean(A.map(a => a.load || 0)), dist: mean(A.map(a => a.dist || 0)) };
  }
  // v0.39: Sprünge über 90 % des Bestwerts (Bestwert bis einschließlich dieses Trainings) und Ø der letzten 30 Tage
  // gegen die 30 Tage davor (Poldi, 15.12.)
  const bAll = Math.max(d.old ?? 0, d.bestJ ? d.bestJ.h : 0) || null;
  d.line = pgHardLine(bAll); d.over = d.line == null ? 0 : J.filter(j => j.h >= d.line).length;
  d.m30 = pg30(realSessions(), d.end);
  return d;
}

// Unterschied als Text mit Vorzeichen, Farbe nur, wenn color gesetzt ist
function rpDelta(now, ref, { u = '', dec = 1, color = false, pct = false } = {}) {
  if (now == null || ref == null || !isFinite(now) || !isFinite(ref)) return '';
  let v = pct ? (ref ? (now - ref) / ref * 100 : null) : now - ref;
  if (v == null) return '';
  const r = Math.round(v * 10 ** dec) / 10 ** dec, cls = !color || !dirOf(r) ? 'eq' : r > 0 ? 'up' : 'dn';   // unter 0,5 cm grau, wie im Fortschritt
  const txt = (r > 0 ? '+' : r < 0 ? '−' : '±') + nf(Math.abs(r), dec) + (pct ? ' %' : u ? ' ' + u : '');
  return `<span class="rp-d ${cls}">${txt}</span>`;
}

// Balken als SVG. hi = Indizes, die hervorgehoben werden (Orange)
function rpBars(vals, w, h, { gap = 4, hi = [], line = null } = {}) {
  const n = vals.length, bw = Math.max(1, (w - gap * (n - 1)) / n), mx = Math.max(1, ...vals);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none" aria-hidden="true">`;
  vals.forEach((v, i) => {
    const bh = v ? Math.max(3, v / mx * (h - 2)) : 2;
    s += `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(bw / 2, 3).toFixed(1)}" class="${hi.includes(i) ? 'hi' : v ? '' : 'z'}"/>`;
  });
  if (line != null) { const y = (h - line / mx * (h - 2)).toFixed(1); s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" class="avg"/>`; }
  return s + '</svg>';
}

// ---------- Öffnen und schließen ----------
let rpData = null, rpPage = 0;
function openReport(ses) {
  rpData = reportData(ses);
  if (!rpData.n) return;   // nur als Fehlerkennung markierte Sprünge: nichts zu berichten
  if (reportMode() === 'page') renderReportPage(); else { rpPage = 0; renderStory(); $('rstory').hidden = false; }
 
  Nav.grow($('rpage').hidden ? null : $('rpage'));
  haptic(rpData.pb && reportMode() === 'page' ? 'success' : 'medium');   // in der Story kommt der Impuls auf Seite 2 mit der Leiter
}
const reportOpen = () => !$('rstory').hidden || !$('rpage').hidden;
function closeReport() {
  $('rstory').hidden = true; $('rpage').hidden = true;
  // Sprünge, die während des Berichts erkannt wurden: jetzt fragen, ob ein neues Training starten soll (app.js)
  if (restartBuf.length) offerRestart(restartBuf.pop());
}
function reportAllValues() { const s = rpData && rpData.ses; closeReport(); if (s) openSaved(s); }
function reportShare() { if (rpData && rpData.bestJ) shareSession(rpData.ses); }

// ---------- Story (Entwurf B) ----------
const RP_PAGES = 6;   // v0.39: Seite 6 = Fragen nach dem Training
// v0.40: alte und neue Seite schieben sich nebeneinander weiter. dx = wie weit der Finger die alte schon gezogen hat
function storyGo(p, dx = 0) {
  const np = Math.max(0, Math.min(RP_PAGES - 1, p));
  if (np === rpPage) return;
  const dir = Math.sign(np - rpPage), w = innerWidth, old = $('rstory').querySelector('.rp-body');
  const box = old && { position: 'absolute', left: old.offsetLeft + 'px', top: old.offsetTop + 'px', width: old.offsetWidth + 'px', height: old.offsetHeight + 'px', pointerEvents: 'none' };
  rpPage = np; haptic('light'); renderStory();
  if (!old || RM.matches) return;
  const now = $('rstory').querySelector('.rp-body'), o = { duration: 320, easing: EASE };
  Object.assign(old.style, box); old.setAttribute('aria-hidden', 'true'); now.parentNode.append(old);
  old.animate([{ transform: `translateX(${dx}px)` }, { transform: `translateX(${-dir * w}px)` }], o).onfinish = () => old.remove();
  now.animate([{ transform: `translateX(${dir * w + dx}px)` }, { transform: 'none' }], o); Nav.grow(now);
}
// v0.40: Seite 2 mit derselben Leiter wie im Training. Neuer Bestwert: bis zur alten Marke, kurz halten, darüber; die Zahl geht mit.
const rpNum = v => { const [i, f] = nf(v).split(/[,.]/); return `${i}<span style="font-size:.53em">${LOC.startsWith('de') ? ',' : '.'}${f}</span>`; };
function rpMoment(d) {
  const el = $('rpLad'), num = $('rpTop'), to = d.bestJ.h; if (!el) return;
  if (!d.pb || d.old == null) return drawLadder(el, to, null, true);
  if (!RM.matches) num.innerHTML = rpNum(d.old);
  drawLadder(el, to, null, true, { old: d.old, mark: () => haptic('light'), done() {
    haptic('success'); if (RM.matches) return;
    const t0 = performance.now(), run = now => { const p = Math.min(1, (now - t0) / 400); num.innerHTML = rpNum(d.old + (to - d.old) * easeOut(p)); if (p < 1 && num.isConnected) requestAnimationFrame(run); };
    requestAnimationFrame(run); } });
}
function renderStory() {
  const d = rpData, r = d.r, p = rpPage, el = $('rstory');
  const bars = Array.from({ length: RP_PAGES }, (_, i) => `<i class="${i <= p ? 'on' : ''}"></i>`).join('');
  const date = new Date(d.start).toLocaleString(LOC, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  let body = '';
  if (p === 0) {
    const long = d.dur >= 3600000;   // ab einer Stunde Std:Min, sonst Min:Sek
    const cells = [['Dauer', long ? `${Math.floor(d.dur / 3600000)}:${String(Math.floor(d.dur / 60000) % 60).padStart(2, '0')}` : fmtDur(d.dur).replace(/^0(?=\d)/, ''), long ? 'Std.' : 'Min.']];
    if (r.steps) cells.push(['Schritte', r.steps.toLocaleString(LOC), ''], ['Gelaufen', nf(r.dist / 1000), 'km']);
    else cells.push(['Schnitt', nf(r.avg), 'cm']);
    body = `<div class="eb">${esc(date)}</div>
      <h2>Training vorbei.<br><span class="t2">Das hast du gemacht.</span></h2>
      <div class="eb" style="margin-top:7vh">Sprünge</div><div class="big" style="font-size:clamp(110px,34vw,150px)"><span data-n="${d.n}">${d.n}</span></div>
      <div class="hair"></div>
      <div class="row3">${cells.map(([l, v, u]) => `<div><div class="eb">${l}</div><div class="big mid">${v}${u ? `<span class="u">${u}</span>` : ''}</div></div>`).join('')}</div>`;
  } else if (p === 1) {
    const b = d.bestJ, t = d.bestType, typ = TYPES.includes(t) && t !== 'Andere' ? ` · ${t}` : '';
    body = `<div class="rp-hero">
      <div class="rp-lad"><div id="rpLad" class="ladder" aria-hidden="true"></div></div>
      <div class="rp-hc">
        <div class="eb${d.pb ? ' acc' : ''}">${d.pb ? 'Neuer Bestwert' : 'Höchster Sprung'}${typ}</div>
        <div id="rpTop" class="big" style="font-size:clamp(110px,38vw,170px)">${rpNum(b.h)}</div>
        <div class="u lg">Zentimeter · ${hm(b.at)}</div>
        ${d.old != null ? `<div class="eb" style="margin-top:30px">${d.pb ? 'Vorher' : 'Dein Bestwert'}</div><div class="v2">${nf(d.old)} cm</div>` : ''}
        <div class="eb" style="margin-top:16px">Schnitt heute</div><div class="v2">${nf(r.avg)} cm</div>
        ${d.line != null && d.n >= 3 ? `<div class="eb" style="margin-top:16px">Über ${d.line} cm</div><div class="v2">${d.over} ${d.over === 1 ? 'Sprung' : 'Sprünge'}</div>` : ''}
      </div></div>`;
  } else if (p === 2) {
    const floors = Math.round(d.sumH / 3);
    let house = '';
    if (floors >= 1) { const nF = Math.min(floors, 12); for (let k = 0; k < nF; k++) house += '<div class="fl"><i></i><i></i><i></i></div>'; }
    body = `<div class="rp-two"><div style="flex:1;min-width:0">
      <div class="eb">Alle Sprünge zusammen</div>
      <div class="big" style="font-size:clamp(72px,24vw,96px)">${nf(d.sumH)}</div><div class="u lg">Meter hoch</div>
      ${floors >= 2 ? `<p class="t2 p">Das ist ungefähr ein Haus mit ${floors} Stockwerken.</p>` : floors === 1 ? '<p class="t2 p">Das ist ungefähr ein Stockwerk.</p>' : ''}
      ${d.airAvg ? `<div class="hair"></div><div class="eb">In der Luft</div>
      <div class="big" style="font-size:72px">${nf(d.air, d.air < 10 ? 1 : 0)}<span class="u">s</span></div>
      <p class="t2 p sm">Summe aller Flugzeiten. Ein Sprung dauerte im Schnitt ${nf(d.airAvg, 2)} s.</p>` : ''}
      </div>${house ? `<div class="rp-house" aria-hidden="true">${house}</div>` : ''}</div>`;
  } else if (p === 3) {
    body = `<div class="eb">So lief dein Training</div>
      ${d.busy ? `<h2 style="font-size:26px">Am meisten los war<br>zwischen ${hm(d.busy[0])} und ${hm(d.busy[1])}.</h2>` : `<h2 style="font-size:26px">${d.n} Sprünge in ${fmtDur(d.dur).replace(/^0(?=\d)/, '')}.</h2>`}
      ${d.bins.length >= 3 ? `<div class="rp-chart">${rpBars(d.bins, 342, 150, { gap: d.bins.length > 30 ? 2 : 5, hi: d.busyIdx || [] })}</div>
      <div class="axis"><span>${hm(d.start)}</span><span>${d.binLbl}</span><span>${hm(d.end)}</span></div>` : ''}
      <div class="hair"></div>
      <div class="row3">
        <div><div class="eb">Aufprall gesamt</div><div class="big mid">${nf(r.load || 0, 0)}<span class="u">g</span></div><div class="t2 sm">${d.cmp && d.cmp.load ? (() => { const v = Math.round(((r.load || 0) - d.cmp.load) / d.cmp.load * 100); return v === 0 ? 'so viel wie dein Schnitt' : `${Math.abs(v)} % ${v > 0 ? 'mehr' : 'weniger'} als dein Schnitt`; })() : 'alle Landungen zusammen'}</div></div>
        ${r.contact ? `<div><div class="eb">Bodenkontakt</div><div class="big mid">${Math.round(r.contact)}<span class="u">ms</span></div><div class="t2 sm">im Schnitt vor dem Absprung</div></div>` : ''}
      </div>`;
  } else if (p === 4) {
    const c = d.cmp, rows = [
      ['Sprünge', String(d.n), c ? rpDelta(d.n, c.n, { dec: 0, color: true }) : ''],
      ['Höchster Sprung', nf(r.best) + ' cm', c ? rpDelta(r.best, c.best, { u: 'cm', color: true }) : ''],
      ['Schnitt', nf(r.avg) + ' cm', c ? rpDelta(r.avg, c.avg, { u: 'cm', color: true }) : '']];
    if (d.line != null) rows.push([`Über ${d.line} cm`, String(d.over), '']);
    if (d.airAvg) rows.push(['In der Luft', nf(d.air, d.air < 10 ? 1 : 0) + ' s', '']);
    if (r.steps) rows.push(['Gelaufen', nf(r.dist / 1000) + ' km', c && c.dist ? rpDelta(r.dist / 1000, c.dist / 1000, { u: 'km' }) : '']);
    rows.push(['Aufprall gesamt', nf(r.load || 0, 0) + ' g', c && c.load ? rpDelta(r.load || 0, c.load, { dec: 0, pct: true }) : '']);
    body = `<div class="eb">Dein Training in Zahlen</div>
      <div class="rp-list">${rows.map(([k, v, x]) => `<div><span class="t2">${k}</span><span class="v">${v}${x}</span></div>`).join('')}</div>
      ${c ? `<p class="t2 sm" style="margin-top:10px">Kleine Zahlen: Vergleich mit dem Schnitt deiner letzten ${c.k} Trainings.</p>` : ''}
      ${rpM30(d)}
      ${d.ms.length ? `<div class="eb" style="margin-top:26px">Geschafft</div><div class="rp-chips">${d.ms.map(m => `<span>${esc(m.chip)}</span>`).join('')}</div>` : ''}
      <div class="rp-btns">
        <button class="rp-b1" data-rp="share">Als Bild teilen</button>
        <div class="rp-b2"><button data-rp="all">Alle Werte</button><button data-rp="next">Weiter</button></div>
      </div>`;
  } else {
    body = `<div class="eb">Zum Schluss</div>${feelHtml(d.ses)}
      <div class="rp-btns"><button class="rp-b1" data-rp="done">Fertig</button></div>`;
  }
  el.innerHTML = `<div class="glow"></div><div class="rp-in">
    <div class="rp-top"><div class="bars" aria-hidden="true">${bars}</div>
      <button class="rp-x" data-rp="done" aria-label="Bericht schließen"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg></button></div>
    <div class="rp-body" aria-live="polite">${body}</div>
    ${p < RP_PAGES - 1 ? '<div class="rp-foot">Tippen für weiter</div>' : ''}</div>`;
  el.setAttribute('aria-label', `Trainingsbericht, Seite ${p + 1} von ${RP_PAGES}`);
  countUp(el); if (p === 1) rpMoment(d);
}
function storyClick(e) {
  const b = e.target.closest('[data-rp]');
  if (b) { const a = b.dataset.rp; if (a === 'done') closeReport(); else if (a === 'all') reportAllValues(); else if (a === 'share') reportShare();
    else if (a === 'next') storyGo(rpPage + 1); else rpFeel(b, renderStory); return; }
  if (rpPage === RP_PAGES - 1) return;   // Fragen-Seite: Tippen daneben blättert nicht zurück
  const x = e.clientX / innerWidth;
  if (x < 0.3) storyGo(rpPage - 1); else storyGo(rpPage + 1);
}
function storyKey(e) {
  if ($('rstory').hidden || !$('shareBg').hidden || (e.key === ' ' && e.target.closest && e.target.closest('button'))) return;   // Leertaste auf einem Knopf drückt den Knopf
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); storyGo(rpPage + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); storyGo(rpPage - 1); }
}

// ---------- Seite zum Scrollen (Entwurf A) ----------
function renderReportPage() {
  const d = rpData, r = d.r, el = $('rpage'), c = d.cmp;
  const t0 = hm(d.start), t1 = hm(d.end);
  const date = new Date(d.start).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  const durTxt = d.dur >= 3600000 ? `${Math.floor(d.dur / 3600000)} Std. ${Math.floor(d.dur / 60000) % 60} Min.` : `${Math.max(1, Math.round(d.dur / 60000))} Min.`;
  const top = [[`<span data-n="${d.n}">${d.n}</span>`, 'Sprünge']];
  if (r.steps) top.push([r.steps.toLocaleString(LOC), 'Schritte'], [`${nf(r.dist / 1000)}<span class="u">km</span>`, 'gelaufen']);
  const card = (title, right, inner, cls = '') => `<section class="rp-card${cls}"><div class="eb"><span>${title}</span>${right ? `<span>${right}</span>` : ''}</div>${inner}</section>`;
  const kv = (k, v) => `<div class="kv"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  let h = `<div class="top"><span class="spacer"></span><button class="navbtn" data-rp="done" style="font-weight:600">Fertig</button></div>
    <div class="eb">${esc(date)} · ${t0}–${t1}</div>
    <h1 class="rp-h1">Training</h1>
    <div class="rp-sub">${durTxt}${r.activeMin >= 1 ? ` · davon ${Math.round(r.activeMin)} Min. in Bewegung` : ''}</div>`;
  h += card('Das hast du heute gemacht', '',
    `<div class="row3">${top.map(([v, l]) => `<div><div class="big">${v}</div><div class="lb">${l}</div></div>`).join('')}</div>
     ${d.airAvg ? `<div class="hair"></div><div class="row3"><div><div class="big">${nf(d.sumH)}<span class="u">m</span></div><div class="lb">alle Sprunghöhen zusammen</div></div>
     <div><div class="big">${nf(d.air, d.air < 10 ? 1 : 0)}<span class="u">s</span></div><div class="lb">in der Luft, insgesamt</div></div></div>` : ''}`);
  if (d.ms.length) h += card('Geschafft', '', d.ms.map(m => `<div class="ms"><div class="ic">${m.ic}</div><div><b>${esc(m.t)}</b>${m.s ? `<small>${esc(m.s)}</small>` : ''}</div></div>`).join(''), ' tn up');
  const bi = d.J.indexOf(d.bestJ), typ = TYPES.includes(d.bestType) ? `${d.bestType}, ` : '';
  h += card('Sprunghöhe', `Ø ${nf(r.avg)} cm`,
    `<div class="big xl"><span data-n="${r.best}" data-d="1">${nf(r.best)}</span><span class="u">cm</span></div><div class="lb">höchster Sprung · ${typ}${hm(d.bestJ.at)}</div>
     <div class="rp-chart sm">${rpBars(d.J.map(j => j.h), 314, 92, { gap: d.n > 60 ? 1 : 2, hi: [bi], line: r.avg })}</div>
     <div class="axis"><span>${t0}</span><span>- - Schnitt</span><span>${t1}</span></div>
     ${d.line != null ? `<div class="hair"></div>${kv(`Sprünge über ${d.line} cm`, String(d.over))}` : ''}
     ${d.m30 && d.m30.pct != null ? kv('Ø letzte 30 Tage', `${nf(d.m30.now)} cm ${rpDelta(d.m30.now, d.m30.before, { u: 'cm', color: true })}`) : ''}
     ${d.first10 != null ? `<div class="hair"></div>${kv('Erste 10 Sprünge', `Ø ${nf(d.first10)} cm`)}${kv('Letzte 10 Sprünge', `Ø ${nf(d.last10)} cm`)}` : ''}`);
  if (d.bins.length >= 3) h += card('So lief dein Training', d.binLbl,
    `<div class="rp-chart sm">${rpBars(d.bins, 314, 70, { gap: d.bins.length > 30 ? 2 : 4 })}</div>
     <div class="axis"><span>${t0}</span><span>${t1}</span></div>
     ${d.busy ? `<p class="note">Am meisten los war zwischen ${hm(d.busy[0])} und ${hm(d.busy[1])}.</p>` : ''}`);
  if (d.types.length) h += card('Sprungarten', '',
    `<div class="rp-seg">${d.types.map(x => `<i style="flex:${x.n};background:${TYPE_COL[x.t] || TYPE_COL['?']}"></i>`).join('')}</div>
     <div class="rp-leg">${d.types.map(x => `<span><i style="background:${TYPE_COL[x.t] || TYPE_COL['?']}"></i><span>${x.t}</span> ${x.n}${x.avg != null ? ` · Ø ${nf(x.avg)}` : ''}</span>`).join('')}</div>`);
  let al = '';
  if (r.contact) al += kv('Bodenkontakt vor dem Absprung', `Ø ${Math.round(r.contact)} ms`);
  al += kv('Aufprall gesamt, alle Landungen', nf(r.load || 0, 0) + ' g');
  if (r.peakMax) al += kv('Härteste Landung', `${nf(r.peakMax)} g`);
  al += kv('Gelandet: beide / links / rechts', `${r.feet.B} / ${r.feet.L} / ${r.feet.R}`);
  if (r.cadMax) al += kv('Höchste Schrittfrequenz', `${nf(r.cadMax)} pro s`);
  h += card('Absprung und Landung', '', al);
  if (c) h += card('Im Vergleich', `Ø letzte ${c.k} Trainings`,
    kv('Höchster Sprung', rpDelta(r.best, c.best, { u: 'cm', color: true })) + kv('Schnitt', rpDelta(r.avg, c.avg, { u: 'cm', color: true })) +
    kv('Sprünge', rpDelta(d.n, c.n, { dec: 0, color: true })) + (c.load ? kv('Aufprall gesamt', rpDelta(r.load || 0, c.load, { dec: 0, pct: true })) : '') +
    '<p class="note">Grün heißt mehr als sonst, rot weniger, grau etwa gleich. Beim Aufprall gibt es keine Farbe, weil mehr nicht automatisch besser ist.</p>');
  h += card('Zum Schluss', '', `<div class="rp-feel">${feelHtml(d.ses)}</div>`);
  h += `<div class="rp-pbtns"><button data-rp="share">Als Bild teilen</button><button class="ghost" data-rp="all">Alle Sprünge ansehen</button></div>`;
  el.innerHTML = h;
  el.hidden = false; el.scrollTop = 0;
  countUp(el);
}
function pageClick(e) {
  const b = e.target.closest('[data-rp]'); if (!b) return;
  const a = b.dataset.rp; if (a === 'done') closeReport(); else if (a === 'all') reportAllValues(); else if (a === 'share') reportShare();
  else rpFeel(b, () => { const y = $('rpage').scrollTop; const f = $('rpage').querySelector('.rp-feel'); if (f) f.innerHTML = feelHtml(rpData.ses); $('rpage').scrollTop = y; });
}
// v0.39: Antworten auf die Fragen nach dem Training. Gesicht und Anstrengung werden am Training gespeichert.
function rpFeel(b, redraw) {
  const a = b.dataset.rp, v = +b.dataset.v;
  if (rpData && a === 'kind') { setKind(rpData.ses, b.dataset.v); return redraw(); }
  if (!rpData || !['mood', 'rpe'].includes(a)) return;
  feelSet(rpData.ses, a, v);
  redraw();
}
// Ø Sprunghöhe der letzten 30 Tage gegen die 30 davor, als Satz
function rpM30(d) {
  const m = d.m30; if (!m || m.pct == null) return '';
  const x = m.now - m.before;
  return `<p class="t2 sm" style="margin-top:10px">Ø Sprunghöhe der letzten 30 Tage: ${nf(m.now)} cm, ${dirOf(x, .05) ? `${nf(Math.abs(x))} cm ${x > 0 ? 'höher' : 'niedriger'} als` : 'so hoch wie'} in den 30 Tagen davor.</p>`;
}

// ---------- Einstellungen ----------
function initReport() {
  $('rstory').onclick = storyClick;
  // v0.40: seitlich wischen blättert, nach unten ziehen schließt. Der Inhalt folgt dem Finger.
  const st = $('rstory'), body = () => st.querySelector('.rp-in > .rp-body');
  Nav.drag(st, () => ({ axis: 'x',
    move(d) { const b = body(), stuck = d < 0 ? rpPage === RP_PAGES - 1 : rpPage === 0; if (b) b.style.transform = `translateX(${stuck ? d * .25 : d}px)`; },
    end(d, v) { const b = body(), to = rpPage + (d < 0 ? 1 : -1); if (!b) return;
      if (to >= 0 && to < RP_PAGES && (Math.abs(d) > innerWidth * .25 || (v * Math.sign(d) > .4 && Math.abs(d) > 24))) return storyGo(to, d);
      Nav.settle(b, b.style.transform, 'none', v, () => { b.style.transform = ''; }); } }));
  Nav.drag(st, () => ({ axis: 'y', sign: 1,
    start: () => st.classList.add('nomv', 'pull'),
    move: d => { st.style.transform = `translateY(${d}px) scale(${1 - Math.min(.06, d / 5000)})`; },
    end(d, v) { const ok = d > 130 || (v > .6 && d > 24);
      Nav.settle(st, st.style.transform, ok ? 'translateY(105%) scale(.94)' : 'none', v, () => { if (ok) closeReport(); st.style.transform = ''; void st.offsetWidth; st.classList.remove('nomv', 'pull'); }); } }));
  $('rpage').onclick = pageClick;
  document.addEventListener('keydown', storyKey);
  const seg = $('reportSeg'), mark = () => seg.querySelectorAll('[data-rep]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.rep === reportMode())));
  mark();
  seg.onclick = e => {
    const b = e.target.closest('[data-rep]'); if (!b) return;
    try { localStorage.setItem('ft_report', b.dataset.rep); } catch {}
    haptic('light'); mark();
  };
}
initReport();
