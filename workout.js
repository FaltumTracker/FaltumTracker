'use strict';
// Workout im JumpersLab (v0.36, 14.12.2026, Wunsch Poldi): Übung in der App wählen, die Sensoren am Schuh zählen mit.
// Wie gezählt wird, hängt von der Übung ab (Feld m in EX, lab.js):
//   jump = jeder erkannte Sprung ist eine Wiederholung (mit Höhe und Bodenkontaktzeit, wie im Training)
//   tilt = der Fuß kippt und kommt zurück (Wadenheben, Ausfallschritt). Braucht Firmware v3.6: Befehl [9, 1]
//          schaltet den Workout-Strom an, Ereignis Typ 10 (≈ 24 pro Sekunde, Mittel von Beschleunigung und Drehrate).
//   hand = von Hand eintragen (Kniebeuge, Split Squat: der Fuß bleibt flach am Boden, ob der Sensor sie
//          zählen kann, zeigt erst die Aufnahme vom 15.12.)
//   time = Übung auf Zeit (z. B. 3 × 30 s), nur Uhr
// Sprünge, die während eines offenen Workouts kommen, starten kein Volleyball-Training (app.js commitJump).
// Belastung = Summe der Aufprallspitzen (in g) aller Bodenkontakte während der Sätze: Schritte und Landungen.
// Das ist eine Zählgröße für den Wochenvergleich, keine medizinische Bewertung.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hap = k => window.FaltumNative && FaltumNative.haptic && FaltumNative.haptic(k);
  const num = (x, d = 0) => x == null || !isFinite(x) ? '–' : x.toLocaleString(typeof LOC !== 'undefined' ? LOC : 'de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

  // Schwellen fürs Kippen (Grad gegen die Lage beim Start des Satzes). Startwerte, an echten Aufnahmen nachstellen.
  const TILT = { calf: { hi: 9, lo: 4, min: 600 }, lun: { hi: 18, lo: 8, min: 900 } };
  const TILT_DEF = { hi: 12, lo: 5, min: 700 };
  const REF_MS = 500;            // so lange am Satzanfang die Lage mitteln (Fuß ruhig)
  const NO_STREAM_MS = 3000;     // kommt so lange kein Workout-Strom, zählt der Sensor diese Übung nicht

  let wo = null;                 // offenes Workout (eine Übung mit ihren Sätzen)
  let frames = [];               // Bewegungsdaten des letzten Workouts (nur im Speicher, für den CSV-Export)
  let tickT = null, keepT = null, demoT = [];

  // Sätze und Wiederholungen aus dem Text: „3 × 12“, „3 × 8 je Bein“, „3 × 30 s“
  function plan(e) {
    const m = /(\d+)\s*×\s*(\d+)(\s*s\b)?/.exec(e.r || '');
    const p = /(\d+)\s*s/.exec(e.p || '');
    if (!m) return null;
    return { sets: +m[1], target: +m[2], secs: !!m[3], rest: p ? +p[1] : 60 };
  }
  const modeOf = e => { const pl = plan(e); return pl && pl.secs ? 'time' : (e.m || 'hand'); };

  const liveSensors = () => typeof sensors === 'undefined' ? [] : [...sensors.values()].filter(s => s.status === 'verbunden' && !s.offline);
  async function stream(on) {
    for (const s of liveSensors()) {
      if (s.demo) continue;
      try { s.ctrl && await s.ctrl.writeValue(new Uint8Array([9, on ? 1 : 0])); } catch {}
    }
  }

  function open(key, ex, ctx) {
    const pl = plan(ex); if (!pl) return false;
    close(true);
    wo = { key, ex, ctx, pl, mode: modeOf(ex), at: Date.now(), sets: [], cur: null, phase: 'ready', restEnd: 0 };
    frames = [];
    return true;
  }

  function startSet() {
    if (!wo) return;
    if (typeof session !== 'undefined' && session) { typeof toast === 'function' && toast('Beende erst das laufende Training.'); return; }
    wo.phase = 'set';
    wo.cur = { t0: Date.now(), reps: [], load: 0, contacts: 0, hand: wo.mode === 'hand' ? wo.pl.target : null, add: 0,
               tilt: {}, lastFrame: 0, streamSeen: false };
    if (wo.mode === 'tilt') { stream(true); keepT = setInterval(keepStream, 2000); }
    if (liveSensors().some(s => s.demo)) demoSet();
    clearInterval(tickT); tickT = setInterval(tick, 250);
    wach(); hap('medium'); draw();
  }

  // Firmware schaltet den Strom bei Verbindungsabbruch aus: nach dem Wiederverbinden neu anschalten
  function keepStream() {
    if (!wo || wo.phase !== 'set' || wo.mode !== 'tilt') return;
    for (const s of liveSensors()) if (!s.demo && s.ctrl && Date.now() - (s.woLast || 0) > 1500) s.ctrl.writeValue(new Uint8Array([9, 1])).catch(() => {});
  }

  function endSet() {
    if (!wo || wo.phase !== 'set') return;
    const c = wo.cur;
    c.t1 = Date.now();
    if (wo.mode === 'hand') c.n = Math.max(0, c.hand);
    else if (wo.mode === 'time') c.n = Math.round((c.t1 - c.t0) / 1000);   // 17.12.: Sekunden statt 0
    else c.n = Math.max(0, c.reps.length + c.add);
    wo.sets.push(c); wo.cur = null;
    demoStop();
    if (wo.mode === 'tilt') { clearInterval(keepT); stream(false); }
    if (wo.sets.length >= wo.pl.sets) finish();
    else { wo.phase = 'rest'; wo.restEnd = Date.now() + wo.pl.rest * 1000; }
    hap('success'); draw();
  }

  function finish() {
    clearInterval(tickT); tickT = null;
    wo.phase = 'done'; wach();
    wo.res = result(wo);
    speichere(true);
  }
  // ganz: alle Sätze gemacht, die Übung gilt als erledigt
  function speichere(ganz) {
    const r = wo.res || result(wo);
    window.labSaveWorkout && window.labSaveWorkout({ at: wo.at, ex: wo.key, ctx: wo.ctx && wo.ctx.prog || null, mode: wo.mode,
      sets: wo.sets.map(s => ({ n: s.n, dur: s.t1 - s.t0, load: Math.round(s.load), reps: s.reps.map(x => [x.t - s.t0, x.h ?? null, x.ct ?? null]) })),
      load: Math.round(r.load) }, ganz);
  }
  const wach = () => { if (typeof keepAwake === 'function') keepAwake(); };   // Bildschirm bleibt in Satz und Pause an

  function close(silent) {
    clearInterval(tickT); clearInterval(keepT); tickT = keepT = null;
    demoStop();
    if (wo && wo.phase === 'set' && wo.mode === 'tilt') stream(false);
    if (wo && wo.phase !== 'done' && wo.sets.length) speichere(false);   // früher aufgehört: die gemachten Sätze zählen trotzdem
    wo = null; wach();
    if (!silent) draw();
  }

  function tick() {
    if (!wo) return;
    if (wo.phase === 'rest' && Date.now() >= wo.restEnd + 0) { /* Pause vorbei: Anzeige bleibt, Satz startet erst auf Tippen */ }
    if (wo.phase === 'set' && wo.mode === 'time' && Date.now() - wo.cur.t0 >= wo.pl.target * 1000) { endSet(); return; }
    upd();
  }

  // ---------- Daten von den Sensoren (aus app.js) ----------
  const counting = () => wo && wo.phase === 'set';
  function takeJump(j) {
    // 17.12.: nur im JumpersLab. Bleibt ein Workout offen und man geht in einen anderen Tab, gehen Sprünge ans Training statt verloren
    if (!wo || !(typeof tab === 'undefined' || tab === 'lab')) return false;
    if (!counting()) return true;   // zwischen den Sätzen: nicht zählen, aber auch kein Training starten
    const c = wo.cur;
    c.load += (j.peakL != null && j.peakR != null) ? j.peakL + j.peakR : (j.peak || 0);
    c.contacts++;
    if (wo.mode === 'jump') {
      c.reps.push({ t: j.at || Date.now(), h: j.h, ct: j.contact > 0 ? j.contact : null });
      hap('light'); upd();
    } else upd();
    return true;
  }
  function takeStep(st) {
    if (!counting()) return;
    const t = st[0], imp = st[2];
    if (t < wo.cur.t0) return;
    wo.cur.load += imp || 0; wo.cur.contacts++;
  }

  // Workout-Strom (Typ 10): Lage des Fußes, daraus das Kippen
  function frame(s, dv) {
    if (dv.byteLength < 19) return;
    const a = [dv.getInt16(5, true), dv.getInt16(7, true), dv.getInt16(9, true)].map(v => v / 1000);
    const g = [dv.getInt16(11, true), dv.getInt16(13, true), dv.getInt16(15, true)].map(v => v / 10);
    const peak = dv.getUint16(17, true) / 100, now = Date.now();
    s.woLast = now;
    if (!counting()) return;
    const c = wo.cur;
    c.streamSeen = true; c.lastFrame = now;
    if (frames.length < 200000) frames.push([now, s.side, wo.sets.length + 1, ...a, ...g, peak]);
    if (wo.mode !== 'tilt') return;
    const side = s.side || '?';
    const tl = c.tilt[side] || (c.tilt[side] = { ref: null, sum: [0, 0, 0], n: 0, t0: now, deg: 0 });
    const gn = Math.hypot(...g);
    if (!tl.ref) {                       // Lage beim Start: ruhig gemittelt
      if (gn < 20) { for (let i = 0; i < 3; i++) tl.sum[i] += a[i]; tl.n++; }
      if (now - tl.t0 >= REF_MS && tl.n >= 5) tl.ref = tl.sum.map(v => v / tl.n);
      return;
    }
    const an = Math.hypot(...a), rn = Math.hypot(...tl.ref);
    if (an < 0.3) return;                // freier Fall o. Ä.: keine Lage
    const cos = (a[0] * tl.ref[0] + a[1] * tl.ref[1] + a[2] * tl.ref[2]) / (an * rn);
    tl.deg = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
    tiltStep(now);
  }

  // Zählen über beide Füße: Neigung = größere der beiden. Hoch über hi, zurück unter lo = eine Wiederholung.
  function tiltStep(now) {
    const c = wo.cur, th = TILT[wo.key] || TILT_DEF;
    const deg = Math.max(0, ...Object.values(c.tilt).map(t => t.ref ? t.deg : 0));
    c.deg = deg;
    if (!c.up) {
      if (deg > th.hi) { c.up = true; c.upAt = now; c.top = deg; c.topAt = now; }
    } else {
      if (deg > c.top) { c.top = deg; c.topAt = now; }
      if (deg < th.lo) {
        c.up = false;
        const last = c.reps.length ? c.reps[c.reps.length - 1].t : 0;
        if (c.topAt - last >= th.min) { c.reps.push({ t: c.topAt, deg: c.top }); hap('light'); upd(); }
      }
    }
  }

  // ---------- Auswertung ----------
  const third = a => Math.max(1, Math.floor(a.length / 3));
  function result(w) {
    const all = w.sets.flatMap(s => s.reps), n = w.sets.reduce((x, s) => x + s.n, 0);
    const durs = w.sets.flatMap(s => s.reps.slice(1).map((r, i) => r.t - s.reps[i].t));
    const tempo = avg(durs);
    // Ermüdung: Zeit je Wiederholung im letzten Drittel gegen das erste Drittel, je Satz, dann gemittelt
    const fat = w.sets.map(s => { const d = s.reps.slice(1).map((r, i) => r.t - s.reps[i].t); if (d.length < 5) return null;
      const k = third(d); return avg(d.slice(-k)) / avg(d.slice(0, k)) - 1; }).filter(x => x != null);
    const hs = all.map(r => r.h).filter(h => h != null), cts = all.map(r => r.ct).filter(x => x != null);
    const drop = w.sets.map(s => { const h = s.reps.map(r => r.h).filter(x => x != null); if (h.length < 4) return null;
      const k = third(h); return avg(h.slice(-k)) / avg(h.slice(0, k)) - 1; }).filter(x => x != null);
    return { n, tempo: tempo != null ? tempo / 1000 : null, fat: fat.length ? avg(fat) : null,
             hAvg: avg(hs), hBest: hs.length ? Math.max(...hs) : null, ct: avg(cts), drop: drop.length ? avg(drop) : null,
             load: w.sets.reduce((x, s) => x + s.load, 0), dur: w.sets.reduce((x, s) => x + (s.t1 - s.t0), 0) };
  }

  // ---------- Anzeige (im JumpersLab, lab.js ruft html() und bind()) ----------
  const MODE_TXT = { jump: 'Die Sensoren zählen jeden Sprung.', tilt: 'Die Sensoren zählen, wenn dein Fuß kippt und zurückkommt.',
    hand: 'Diese Übung trägst du von Hand ein.', time: 'Übung auf Zeit.' };
  function sensorLine() {
    if (wo.mode === 'hand' || wo.mode === 'time') return '';
    const ls = liveSensors();
    if (!ls.length) return `<p class="labnote">Keine Sensoren verbunden. Verbinde sie oben auf der Übersicht, sonst zählst du mit + und −.</p>`;
    if (wo.mode === 'tilt' && wo.cur && !wo.cur.streamSeen && Date.now() - wo.cur.t0 > NO_STREAM_MS)
      return `<p class="labnote">Die Sensoren schicken keine Lagedaten. Für diese Übung brauchen sie die Firmware v3.6. Zähl bis dahin mit + und −.</p>`;
    return `<div class="pmeta wosens">${ls.length === 1 ? '1 Sensor verbunden' : ls.length + ' Sensoren verbunden'}</div>`;
  }
  const setsTxt = () => `Satz ${Math.min(wo.sets.length + 1, wo.pl.sets)} von ${wo.pl.sets}`;
  const goal = () => wo.pl.secs ? `${wo.pl.target} s` : `Ziel ${wo.pl.target}${/je Bein/.test(wo.ex.r) ? ' je Bein' : ''}`;
  const curN = () => !wo.cur ? 0 : wo.mode === 'hand' ? wo.cur.hand : Math.max(0, wo.cur.reps.length + wo.cur.add);
  const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function lastRepTxt() {
    const c = wo.cur; if (!c || !c.reps.length) return '';
    const r = c.reps[c.reps.length - 1];
    if (r.h != null) return `Letzter Sprung ${num(r.h, 1)} cm${r.ct ? ' · Kontakt ' + Math.round(r.ct) + ' ms' : ''}`;
    if (c.reps.length > 1) return `Letzte Wiederholung ${num((r.t - c.reps[c.reps.length - 2].t) / 1000, 1)} s`;
    return '';
  }

  function html() {
    if (!wo) return '';
    const e = wo.ex, head = `<h1 class="large">${esc(e.n)}</h1><div class="pmeta big">${esc(e.r)}${e.p ? ' · Pause ' + esc(e.p) : ''}</div>`;
    if (wo.phase === 'ready') return head + `<p class="labt">${esc(e.d)}</p><p class="labnote">${MODE_TXT[wo.mode]}</p>` + sensorLine() +
      `<button class="goplaywide" data-wo="start">Satz 1 starten</button>`;
    if (wo.phase === 'set') {
      const manual = wo.mode !== 'time';
      return head + `<section class="otile wolive"><div class="ohead"><span class="lbl">${setsTxt()}</span><span class="pmeta" id="woClock"></span></div>` +
        `<div class="wonum" id="woNum">${wo.mode === 'time' ? '' : curN()}</div><div class="pmeta wogoal" id="woGoal">${goal()}</div>` +
        `<div class="pmeta wolast" id="woLast">${lastRepTxt()}</div>` +
        (manual ? `<div class="wopm"><button class="gobtn" data-wo="minus" aria-label="Eine weniger">−</button><button class="gobtn" data-wo="plus" aria-label="Eine mehr">+</button></div>` : '') +
        `</section>` + sensorLine() + `<button class="goplaywide" data-wo="end">Satz fertig</button>`;
    }
    if (wo.phase === 'rest') {
      const s = wo.sets[wo.sets.length - 1];
      return head + `<section class="otile wolive"><div class="ohead"><span class="lbl">Pause</span><span class="pmeta">${setsTxt()} als Nächstes</span></div>` +
        `<div class="wonum" id="woRest"></div><div class="pmeta wogoal">Satz ${wo.sets.length}: ${s.n} ${wo.mode === 'time' ? 's' : s.n === 1 ? 'Wiederholung' : 'Wiederholungen'}</div></section>` +
        `<button class="goplaywide" data-wo="start">Satz ${wo.sets.length + 1} starten</button>`;
    }
    const r = wo.res, rows = [];
    if (wo.mode !== 'time') rows.push(['Wiederholungen', num(r.n)]);
    rows.push(['Zeit in den Sätzen', clock(r.dur)]);
    if (r.tempo != null && wo.mode !== 'jump') rows.push(['Tempo', num(r.tempo, 1) + ' s je Wiederholung']);
    if (r.fat != null) rows.push(['Tempo am Ende', r.fat >= 0 ? num(r.fat * 100) + ' % langsamer' : num(-r.fat * 100) + ' % schneller']);
    if (r.hAvg != null) rows.push(['Sprunghöhe', 'Ø ' + num(r.hAvg, 1) + ' cm · beste ' + num(r.hBest, 1) + ' cm']);
    if (r.ct != null) rows.push(['Bodenkontakt', 'Ø ' + num(r.ct) + ' ms']);
    if (r.drop != null) rows.push(['Höhe am Ende', r.drop <= 0 ? num(-r.drop * 100) + ' % niedriger' : num(r.drop * 100) + ' % höher']);
    rows.push(['Aufprall gesamt', num(r.load) + ' g']);
    return head + `<section class="otile tn up"><div class="ohead"><span class="lbl">Geschafft</span></div><div class="wores">` +
      rows.map(([k, v]) => `<div class="wor"><span>${k}</span><b>${v}</b></div>`).join('') + `</div>` +
      `<div class="wosets">${wo.sets.map((s, i) => `<span>Satz ${i + 1}: <b>${s.n}${wo.mode === 'time' ? ' s' : ''}</b></span>`).join('')}</div></section>` +
      `<p class="labnote">Aufprall gesamt ist die Summe aller Aufpralle in g, die die Sensoren in den Sätzen gemessen haben. Sie hilft, Wochen zu vergleichen.</p>` +
      (frames.length ? `<button class="link woexp" data-wo="csv">Bewegungsdaten als CSV sichern</button>` : '') +
      `<button class="goplaywide" data-wo="close">Fertig</button>`;
  }

  // nur Zahlen nachführen, ohne Knöpfe neu zu bauen (ein Antippen ginge sonst verloren)
  function upd() {
    if (!wo) return;
    const set = (id, t) => { const el = $(id); if (el && el.textContent !== t) el.textContent = t; };
    if (wo.phase === 'set') {
      const el = Date.now() - wo.cur.t0;
      set('woClock', wo.mode === 'time' ? '' : clock(el));
      if (wo.mode === 'time') set('woNum', clock(Math.max(0, wo.pl.target * 1000 - el)));
      else set('woNum', String(curN()));
      set('woLast', lastRepTxt());
      if (wo.mode === 'tilt' && !wo.cur.streamSeen && el > NO_STREAM_MS && !wo.cur.warned) { wo.cur.warned = true; draw(); }
    }
    if (wo.phase === 'rest') {
      const left = wo.restEnd - Date.now();
      set('woRest', left > 0 ? clock(left) : 'Los');
      if (left <= 0 && !wo.restBuzz) { wo.restBuzz = true; hap('success'); }
    }
  }
  function draw() { if (window.renderLabWorkout) window.renderLabWorkout(); }

  function onAct(act) {
    if (!wo) return;
    if (act === 'start') { wo.restBuzz = false; startSet(); }
    else if (act === 'end') endSet();
    else if (act === 'plus' && wo.cur) { if (wo.mode === 'hand') wo.cur.hand++; else wo.cur.add++; hap('light'); upd(); }
    else if (act === 'minus' && wo.cur) { if (wo.mode === 'hand') wo.cur.hand = Math.max(0, wo.cur.hand - 1); else if (curN() > 0) wo.cur.add--; hap('light'); upd(); }
    else if (act === 'csv') exportCsv();
    else if (act === 'close') { const ctx = wo.ctx; close(true); window.labWorkoutClosed && window.labWorkoutClosed(ctx); }
  }

  function exportCsv() {
    const head = 'zeit_ms,seite,satz,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps,spitze_g';
    const rows = frames.map(f => [f[0], f[1], f[2], ...f.slice(3, 6).map(v => v.toFixed(3)), ...f.slice(6, 9).map(v => v.toFixed(1)), f[9].toFixed(2)].join(','));
    const name = `faltum-workout-${wo ? wo.key : 'x'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
    if (typeof download === 'function') download(name, head + '\n' + rows.join('\n'), 'text/csv');
  }

  // ---------- Demo-Sensoren: erzeugen passende Bewegungen ----------
  function demoSet() {
    demoStop();
    const ds = liveSensors().filter(s => s.demo); if (!ds.length) return;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const t0 = Date.now(), n = wo.pl.target + Math.round(rnd(-2, 1));
    if (wo.mode === 'jump') {
      let t = 1500;
      for (let i = 0; i < n; i++) {
        const h = Math.max(8, 34 - i * 0.6 + rnd(-3, 3)), fl = Math.round(Math.sqrt(8 * h / 100 / 9.81) * 1000), ct = Math.round(rnd(220, 380) + i * 4);
        const land = t0 + t + fl;
        for (const s of ds) demoT.push(setTimeout(() => {
          if (!s.emit || s.offline) return;
          const u16 = v => [v & 255, (v >> 8) & 255], u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
          const at = s.fwNow() - 85 + (s.side === 'R' ? Math.round(rnd(0, 30)) : 0);
          s.emit([6, ...u32(at), ...u16(fl + Math.round(rnd(-8, 8))), ...u16(Math.round(h * 10)), ...u16(Math.round(rnd(4, 9) * 100)), ...u16(ct), 0]);
        }, land - Date.now() + 85));
        t += fl + ct + rnd(900, 1600);
      }
    } else if (wo.mode === 'tilt') {
      const per = wo.key === 'lun' ? 2600 : 1900, amp = wo.key === 'lun' ? 32 : 18, total = 1000 + n * per;
      let k = 0;
      const timer = setInterval(() => {
        const el = Date.now() - t0;
        if (!wo || wo.phase !== 'set' || el > total + 1500) { clearInterval(timer); return; }
        for (const s of ds) {
          const lead = wo.key === 'lun' ? (Math.floor((el - 1000) / per) % 2 === (s.side === 'L' ? 0 : 1)) : true;
          const p = el < 1000 || el > total ? 0 : ((el - 1000) % per) / per;
          const deg = (lead ? amp : amp * 0.35) * (1 - Math.cos(2 * Math.PI * p)) / 2 + rnd(-0.6, 0.6);
          const th = deg * Math.PI / 180, i16 = v => { v = Math.round(v) & 0xffff; return [v & 255, v >> 8]; };
          const b = [10, 0, 0, 0, 0, ...i16(Math.sin(th) * 1000), ...i16(rnd(-10, 10)), ...i16(Math.cos(th) * 1000),
            ...i16(rnd(-20, 20)), ...i16(rnd(-300, 300)), ...i16(rnd(-20, 20)), ...i16(Math.round(rnd(98, 115))), k & 255];
          if (!s.offline) frame(s, new DataView(new Uint8Array(b).buffer));
        }
        k++;
      }, 41);
      demoT.push({ i: timer });
    }
  }
  function demoStop() { demoT.forEach(t => t && t.i ? clearInterval(t.i) : clearTimeout(t)); demoT = []; }

  window.FaltumWorkout = { open, close: () => close(), html, onAct, upd, takeJump, takeStep, frame, plan, modeOf, result,
    active: () => !!wo, phase: () => wo && wo.phase, key: () => wo && wo.key,
    // für Tests (test/workout-test.mjs)
    _tilt: TILT };
})();
