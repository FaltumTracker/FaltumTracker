// JumpersLab (v0.34): Sprungtraining mit Programmen, Einheiten und Übungen.
// Alle Inhalte sind Beispiele (Platzhalter). Das richtige Programm entsteht später mit Physiotherapeuten.
// Regeln: keine Ergebnis- oder Gesundheitsversprechen, Funktion statt Ergebnis. Die Messung bleibt ohne Abo,
// nur JumpersLab Plus ist ein Abo. Die Paywall ist eine Demo: Es fließt kein Geld, „Freischalten“ setzt nur einen Merker.
// Nachgebessert 13.12.: In der veröffentlichten App (Variante 'release') gibt es kein Demo-Abo, dort steht nur „kommt später“.
// Später optional: Übungen mit Sprüngen (z. B. Fußgelenk-Hops) zählen die Sensoren am Schuh mit (Merker sensor: true).
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hap = k => window.FaltumNative && FaltumNative.haptic && FaltumNative.haptic(k);
  const KEY = 'ft_lab';
  const load = () => { try { return Object.assign({ ok: false, plus: false, done: {} }, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ok: false, plus: false, done: {} }; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  let st = load(), view = { v: 'home' };
  const payDemo = () => window.FALTUM_VARIANT !== 'release';   // Web und Demo-App: Demo-Paywall
  const plus = () => payDemo() && st.plus;

  // ---------- Übungen (Beispiele) ----------
  const EX = {
    mob:   { n: 'Hüfte und Sprunggelenk mobilisieren', d: 'Ausfallschritt mit Drehung, dann Fußgelenkkreisen. Ruhig und ohne Schwung.', r: '1 × 60 s je Seite' },
    jog:   { n: 'Lockeres Einlaufen', d: 'Auf der Stelle oder durch die Halle, mit Hopserlauf und Seitgalopp.', r: '3 min' },
    sq:    { n: 'Kniebeuge', d: 'Füße hüftbreit, Knie zeigen in Richtung Zehen, Rücken gerade. Langsam runter, zügig hoch.', r: '3 × 10', p: '60 s' },
    lun:   { n: 'Ausfallschritt', d: 'Großer Schritt nach vorn, hinteres Knie Richtung Boden, vorderes Knie über dem Fuß.', r: '3 × 8 je Bein', p: '60 s' },
    calf:  { n: 'Wadenheben', d: 'Auf einer Stufe, langsam hoch auf die Zehen und kontrolliert ab.', r: '3 × 12', p: '45 s' },
    brid:  { n: 'Hüftheben', d: 'Rückenlage, Füße aufgestellt, Hüfte anheben bis Knie, Hüfte und Schulter eine Linie bilden.', r: '3 × 12', p: '45 s' },
    plank: { n: 'Unterarmstütz', d: 'Körper gerade halten, Bauch und Po fest. Nicht ins Hohlkreuz fallen.', r: '3 × 30 s', p: '30 s' },
    bal:   { n: 'Einbeinstand', d: 'Auf einem Bein stehen, Knie leicht gebeugt. Schwerer: Augen zu oder weicher Untergrund.', r: '3 × 30 s je Bein', p: '30 s' },
    snap:  { n: 'Landen lernen', d: 'Aus dem Zehenstand schnell in eine leise, stabile Landung fallen lassen. Knie über den Füßen, Hüfte nach hinten.', r: '3 × 6', p: '60 s' },
    pogo:  { n: 'Fußgelenk-Hops', d: 'Kleine, schnelle Sprünge fast nur aus den Fußgelenken. Knie fast gestreckt, kurzer Bodenkontakt.', r: '3 × 15', p: '60 s', s: true },
    sqj:   { n: 'Strecksprung', d: 'Aus der halben Kniebeuge kraftvoll nach oben springen, Arme mitnehmen, leise landen.', r: '3 × 6', p: '90 s', s: true },
    cmj:   { n: 'Sprung mit Ausholbewegung', d: 'Schnell in die Hocke, Arme nach hinten, sofort hochspringen. Wie beim Block, nur ohne Netz.', r: '4 × 5', p: '90 s', s: true },
    lat:   { n: 'Seitliche Sprünge', d: 'Über eine Linie seitlich hin und her springen, kurzer Bodenkontakt, Blick nach vorn.', r: '3 × 20 s', p: '60 s', s: true },
    broad: { n: 'Weitsprung aus dem Stand', d: 'Beidbeinig nach vorn springen und stabil landen. Erst stehen bleiben, dann der nächste.', r: '3 × 5', p: '90 s' },
    tuck:  { n: 'Hocksprung', d: 'Hoch springen und die Knie Richtung Brust ziehen. Nur, wenn die Landung sicher klappt.', r: '3 × 5', p: '90 s', s: true },
    appr:  { n: 'Anlaufsprung', d: 'Angriffsanlauf mit zwei oder drei Schritten, Absprung beidbeinig, Arme schwungvoll.', r: '4 × 4', p: '90 s', s: true },
    blk:   { n: 'Blocksprung mit Seitschritt', d: 'Zwei Seitschritte am Netz entlang, dann Blocksprung mit Händen nach oben.', r: '3 × 6', p: '90 s', s: true },
    drop:  { n: 'Niedersprung', d: 'Von einer niedrigen Kiste heruntersteigen und leise landen, ohne direkt weiterzuspringen.', r: '3 × 5', p: '90 s' },
    sls:   { n: 'Einbeinige Kniebeuge zur Bank', d: 'Auf einem Bein langsam auf eine Bank setzen und wieder aufstehen. Knie bleibt über dem Fuß.', r: '3 × 6 je Bein', p: '60 s' },
    cool:  { n: 'Lockern und Dehnen', d: 'Waden, Oberschenkel vorn und hinten, Hüfte. Jeweils ruhig halten.', r: '5 min' }
  };
  const WARM = ['jog', 'mob'];

  // ---------- Programme (Beispiele) ----------
  const PROG = [
    { id: 'warm', t: 'Aufwärmen vor dem Spiel', lv: 'Alle', w: 0, pw: 0, free: true,
      d: 'Eine kurze Routine vor Training oder Spiel. Bringt Fußgelenke, Hüfte und Beine in Bewegung.',
      s: [{ t: 'Aufwärmen', min: 8, ex: ['jog', 'mob', 'pogo', 'lat', 'cmj'] }] },
    { id: 'start', t: 'Erste Schritte', lv: 'Einsteiger', w: 2, pw: 2, free: true,
      d: 'Grundlagen für sicheres Springen: sauber landen, stabil stehen, Kraft in Beinen und Rumpf.',
      s: [{ t: 'Einheit A · Landen', min: 25, ex: [...WARM, 'snap', 'sq', 'bal', 'plank', 'cool'] },
          { t: 'Einheit B · Kraft', min: 25, ex: [...WARM, 'lun', 'brid', 'calf', 'pogo', 'cool'] }] },
    { id: 'base', t: 'Sprungkraft Grundlagen', lv: 'Einsteiger', w: 4, pw: 3,
      d: 'Kraft und erste Sprungübungen im Wechsel. Die Sprünge werden über die Wochen etwas mehr.',
      s: [{ t: 'Einheit A · Kraft', min: 35, ex: [...WARM, 'sq', 'lun', 'calf', 'brid', 'plank', 'cool'] },
          { t: 'Einheit B · Sprünge', min: 30, ex: [...WARM, 'snap', 'pogo', 'sqj', 'broad', 'cool'] },
          { t: 'Einheit C · Gemischt', min: 35, ex: [...WARM, 'sls', 'calf', 'sqj', 'lat', 'bal', 'cool'] }] },
    { id: 'react', t: 'Reaktiv und schnell', lv: 'Fortgeschritten', w: 4, pw: 2,
      d: 'Kurzer Bodenkontakt und schnelle Wechsel, wie im Spiel am Netz. Setzt saubere Landungen voraus.',
      s: [{ t: 'Einheit A · Kontakt', min: 30, ex: [...WARM, 'pogo', 'lat', 'tuck', 'drop', 'cool'] },
          { t: 'Einheit B · Volleyball', min: 35, ex: [...WARM, 'cmj', 'appr', 'blk', 'lat', 'cool'] }] },
    { id: 'land', t: 'Landung und Stabilität', lv: 'Alle', w: 3, pw: 2,
      d: 'Gleichgewicht, einbeinige Kraft und kontrollierte Landungen. Gut als Ergänzung zum Hallentraining.',
      s: [{ t: 'Einheit A · Gleichgewicht', min: 25, ex: [...WARM, 'bal', 'snap', 'sls', 'plank', 'cool'] },
          { t: 'Einheit B · Landen', min: 25, ex: [...WARM, 'drop', 'broad', 'lat', 'brid', 'cool'] }] }
  ];
  const locked = p => !p.free && !plus();
  // Als Nächstes: zuletzt benutztes Programm (sonst Erste Schritte), nächste Einheit im Wechsel
  const nextUp = () => { let p = PROG.find(x => x.id === st.last) || PROG[1]; if (locked(p)) p = PROG[1];
    const i = (st.done[p.id] || []).length % p.s.length; return { p, i, s: p.s[i] }; };
  const sprossen = () => Object.values(st.done).reduce((a, d) => a + d.length, 0);
  // Wochen in Folge mit mindestens einer Einheit (diese Woche zählt mit, sobald eine Einheit drin ist)
  const weekStreak = () => { const W = 7 * 864e5, d = new Date(); d.setHours(0, 0, 0, 0); const mon = d.getTime() - ((d.getDay() + 6) % 7) * 864e5;
    const ts = Object.values(st.done).flat(); let n = 0, w = mon; if (!ts.some(t => t >= w)) w -= W;
    while (ts.some(t => t >= w && t < w + W)) { n++; w -= W; } return n; };
  const doneN = p => (st.done[p.id] || []).length;
  const total = p => p.w * p.pw;
  const meta = p => [p.w ? `${p.w} Wochen` : 'Einzeln', p.pw ? `${p.pw}× pro Woche` : `${p.s[0].min} min`, p.lv].join(' · ');
  const CHEV = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 3.5 11 8l-4.5 4.5"/></svg>';
  const LOCK = '<svg class="lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const BACK = '<svg viewBox="0 0 12 20"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const NOTE = '<p class="labnote">Beispielprogramm. Die Übungen werden gerade mit Physiotherapeuten überarbeitet.</p>';
  // Fortschritt als liegende Leiter: eine Sprosse je Einheit
  const rungs = p => { const n = total(p); if (!n) return ''; const d = Math.min(n, doneN(p));
    return `<div class="lrung" aria-label="${d} von ${n} Einheiten">${Array.from({ length: n }, (_, i) => `<i${i < d ? ' class="on"' : ''}></i>`).join('')}</div>`; };

  function render() {
    const el = $('labBody'); if (!el) return;
    const nav = $('labNav');
    if (!st.ok) { view = { v: 'home' }; nav.innerHTML = ''; $('labTitle').hidden = true; el.innerHTML = disclaimer(); return bindDisc(); }
    const back = to => `<button class="navback" data-back="${to}">${BACK}${to === 'home' ? 'JumpersLab' : 'Programm'}</button>`;
    if (view.v === 'home') { nav.innerHTML = ''; el.innerHTML = home(); }
    if (view.v === 'prog') { nav.innerHTML = back('home'); el.innerHTML = prog(PROG.find(p => p.id === view.id)); }
    if (view.v === 'ses') { nav.innerHTML = back('prog'); el.innerHTML = ses(PROG.find(p => p.id === view.id), view.i); }
    if (view.v === 'pay') { nav.innerHTML = back(view.from || 'home'); el.innerHTML = pay(); }
    $('labTitle').hidden = view.v !== 'home';
    window.scrollTo(0, 0);
  }

  function home() {
    const pc = plus()
      ? `<section class="otile plusact"><div class="ohead"><span class="lbl">Plus aktiv</span><span class="ldemo">Demo</span></div>
           <p class="labt">Alle Programme sind frei. In der Demo wird nichts abgerechnet.</p>
           <button class="gobtn wide2" data-act="unplus">Demo-Abo beenden</button></section>`
      : `<section class="otile pluscard"><div class="ohead"><span class="lbl">JumpersLab Plus</span><button class="oarrow" data-act="pay" aria-label="JumpersLab Plus ansehen">${CHEV}</button></div>
           <p class="labt">Alle Programme, neue Programme mit Physiotherapeuten und dein Fortschritt je Programm. Die Messung deiner Sprünge bleibt kostenlos.</p></section>`;
    const nx = nextUp(), sp = sprossen(), wk = weekStreak();
    const hero = `<section class="otile labhero"><div class="lhart" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<i${i < Math.min(12, sp) ? ' class="on"' : ''}></i>`).join('')}</div>` +
      `<div class="lhtx"><div class="pmeta">Als Nächstes</div><div class="lhtitle">${esc(nx.s.t)}</div><div class="pmeta">${esc(nx.p.t)} · etwa ${nx.s.min} min · ${nx.s.ex.length} Übungen</div>` +
      `<button class="goplaywide lhgo" data-next="1">Einheit ansehen</button></div></section>` +
      `<div class="lstats"><div class="otile"><div class="lsv">${sp}</div><div class="pmeta">${sp === 1 ? 'Sprosse' : 'Sprossen'} gesammelt</div></div>` +
      `<div class="otile"><div class="lsv">${wk}</div><div class="pmeta">${wk === 1 ? 'Woche' : 'Wochen'} in Folge</div></div></div>`;
    return `<p class="labsub">Dein Trainingsraum für Sprünge. Jede erledigte Einheit ist eine Sprosse auf deiner Leiter.</p>` + hero + pc +
      `<div class="osec"><span class="lbl">Programme</span></div>` +
      PROG.map((p, k) => `<section class="otile pcard art${k % 4}${locked(p) ? ' locked' : ''}"><div class="part" aria-hidden="true">${'<i></i>'.repeat(7)}</div><div class="ohead"><span class="lbl">${esc(p.t)}</span>` +
        `<button class="oarrow" data-prog="${p.id}" aria-label="${esc(p.t)} öffnen">${locked(p) ? LOCK : CHEV}</button></div>` +
        `<div class="pmeta">${meta(p)}${p.free ? ' · <b>frei</b>' : ''}</div>` +
        `<p class="labt">${esc(p.d)}</p>${rungs(p)}` +
        (total(p) ? `<div class="pprog">${Math.min(doneN(p), total(p))} von ${total(p)} Einheiten</div>` : '') + `</section>`).join('') +
      `<button class="link labdisc" data-act="disc">Hinweise zum Training</button>`;
  }

  function prog(p) {
    const lock = locked(p);
    return `<h1 class="large">${esc(p.t)}</h1><div class="pmeta big">${meta(p)}</div><p class="labt">${esc(p.d)}</p>${NOTE}` +
      (total(p) ? `<section class="otile"><div class="ohead"><span class="lbl">Fortschritt</span></div>${rungs(p)}<div class="pprog">${Math.min(doneN(p), total(p))} von ${total(p)} Einheiten erledigt</div></section>` : '') +
      `<div class="osec"><span class="lbl">Einheiten</span></div>` +
      p.s.map((s, i) => `<section class="otile scard"><div class="ohead"><span class="lbl">${esc(s.t)}</span>` +
        `<button class="oarrow" data-ses="${i}" aria-label="${esc(s.t)} öffnen">${lock ? LOCK : CHEV}</button></div>` +
        `<div class="pmeta">${s.ex.length} Übungen · etwa ${s.min} min</div></section>`).join('') +
      (lock ? `<button class="goplaywide" data-act="pay">${payDemo() ? 'Mit Plus freischalten' : 'Mehr zu JumpersLab Plus'}</button>` : '');
  }

  function ses(p, i) {
    const s = p.s[i];
    return `<h1 class="large">${esc(s.t)}</h1><div class="pmeta big">${esc(p.t)} · etwa ${s.min} min</div>${NOTE}` +
      `<div class="exlist">` + s.ex.map((k, n) => { const e = EX[k];
        return `<details class="otile ex"><summary><span class="exn">${n + 1}</span><span class="grow"><span class="exname">${esc(e.n)}</span>` +
          `<span class="pmeta">${esc(e.r)}${e.p ? ' · Pause ' + e.p : ''}</span></span>${e.s ? '<span class="sens" title="Später mit Sensor">Sensor bald</span>' : ''}</summary>` +
          `<p class="labt">${esc(e.d)}</p></details>`; }).join('') + `</div>` +
      `<p class="labnote">Hör bei Schmerzen sofort auf. Sensor bald: Diese Übungen sollen später optional die Sensoren am Schuh mitzählen.</p>` +
      `<button class="goplaywide" data-act="done">Einheit erledigt</button>`;
  }

  // Pflichtangaben für ein Abo (Stand 12.12.2026, vor Veröffentlichung anwaltlich prüfen lassen):
  // Name, Laufzeit, Preis inkl. MwSt., automatische Verlängerung, Kündigung, Widerruf, Links zu Bedingungen und Datenschutz,
  // „Käufe wiederherstellen“ (App Store 3.1.2, Preisangabenverordnung, § 312j BGB Bestellbutton, §§ 355, 356 BGB Widerruf).
  function pay() {
    const pl = view.plan || 'year';
    const opt = (k, t, pr, sub) => `<button class="plan${pl === k ? ' sel' : ''}" data-plan="${k}" aria-pressed="${pl === k}"><span class="grow"><span class="exname">${t}</span><span class="pmeta">${sub}</span></span><span class="pprice">${pr}</span></button>`;
    return `<div class="paytop"><div class="paylad" aria-hidden="true">${'<i></i>'.repeat(9)}</div><h1 class="large">JumpersLab Plus</h1>` +
      `<p class="labt">Trainiere nach Plan, Einheit für Einheit.</p></div>` +
      `<section class="otile"><div class="feat">` +
      `<div class="fi">Alle Programme, auch Reaktiv und Stabilität</div><div class="fi">Neue Programme, die wir mit Physiotherapeuten erstellen</div>` +
      `<div class="fi">Fortschritt je Programm</div><div class="fi">Später: Sprungübungen mit den Sensoren mitzählen</div></div>` +
      `<p class="pmeta">Die Messung deiner Sprünge bleibt ohne Abo.</p></section>` +
      (!payDemo() ? `<div class="demobox">JumpersLab Plus kommt später. Bis dahin sind die Programme mit dem Zusatz „frei“ offen.</div>` :
      opt('year', 'Jährlich', '29,99 €', '12 Monate · 2,50 € pro Monat') + opt('month', 'Monatlich', '4,99 €', '1 Monat') +
      `<div class="demobox">Demo: Es wird nichts gekauft und nichts abgerechnet. Preise sind Beispielpreise.</div>` +
      `<button class="goplaywide" data-act="buy">Plus in der Demo freischalten</button>` +
      `<div class="lsmall">Preise inklusive Mehrwertsteuer. Das Abo verlängert sich automatisch um die gewählte Laufzeit, wenn du es nicht vor Ablauf kündigst. ` +
      `Abgerechnet und gekündigt wird über dein App-Store- oder Google-Play-Konto, jederzeit in dessen Abo-Einstellungen. ` +
      `Du hast ein Widerrufsrecht von 14 Tagen. Unter 18 brauchst du die Zustimmung deiner Eltern. Plus ist ein Trainingsplan und ersetzt keine ärztliche oder physiotherapeutische Beratung.</div>` +
      `<div class="paylinks"><button class="link" data-act="restore">Käufe wiederherstellen</button><button class="link" data-sub="subLegal">Nutzungsbedingungen und Datenschutz</button></div>`);
  }

  function disclaimer() {
    return `<h1 class="large">Bevor du trainierst</h1><section class="otile"><div class="feat lwarn">` +
      `<div class="fi">JumpersLab ist ein Trainingsplan. Es ist keine medizinische Beratung und kein Medizinprodukt.</div>` +
      `<div class="fi">Du trainierst auf eigene Verantwortung. Hast du Beschwerden, eine Verletzung oder eine Vorerkrankung, sprich vorher mit einer Ärztin, einem Arzt oder einer Physiotherapeutin.</div>` +
      `<div class="fi">Hör bei Schmerzen, Schwindel oder ungewohnter Atemnot sofort auf.</div>` +
      `<div class="fi">Wärm dich vor jeder Einheit auf. Trainiere mit Sportschuhen auf rutschfestem Boden und mit genug Platz.</div>` +
      `<div class="fi">Wie sich deine Sprünge entwickeln, hängt von vielen Dingen ab. Wir versprechen keine bestimmten Ergebnisse.</div>` +
      `<div class="fi">Unter 18: Sprich vorher mit deinen Eltern oder deinem Trainer.</div>` +
      `<div class="fi">Die Übungen sind Beispiele und werden gerade mit Physiotherapeuten überarbeitet.</div></div></section>` +
      `<label class="chk"><input type="checkbox" id="labOk"><span>Ich habe die Hinweise gelesen.</span></label>` +
      `<button class="goplaywide" id="labGo" disabled>Weiter zum JumpersLab</button>`;
  }
  function bindDisc() {
    const c = $('labOk'), b = $('labGo');
    c.onchange = () => { b.disabled = !c.checked; };
    b.onclick = () => { st.ok = true; st.okAt = Date.now(); save(); hap('light'); render(); };
  }

  function onClick(e) {
    const t = e.target.closest('[data-prog],[data-ses],[data-act],[data-back],[data-plan],[data-sub],[data-next]'); if (!t) return;
    const d = t.dataset;
    if (d.sub) { window.switchTab('set'); window.openSub(d.sub); return; }
    if (d.next) { const nx = nextUp(); view = { v: 'ses', id: nx.p.id, i: nx.i }; }
    else if (d.prog) { const p = PROG.find(x => x.id === d.prog); view = locked(p) && p.s.length === 1 ? { v: 'pay', from: 'home' } : { v: 'prog', id: p.id }; }
    else if (d.ses != null) { const p = PROG.find(x => x.id === view.id); view = locked(p) ? { v: 'pay', from: 'prog', id: p.id } : { v: 'ses', id: p.id, i: +d.ses }; }
    else if (d.back) view = d.back === 'prog' ? { v: 'prog', id: view.id } : { v: 'home' };
    else if (d.plan) { view.plan = d.plan; }
    else if (d.act === 'pay') view = { v: 'pay', from: view.v === 'prog' ? 'prog' : 'home', id: view.id };
    else if (d.act === 'buy') { st.plus = true; save(); hap('success'); view = view.from === 'prog' ? { v: 'prog', id: view.id } : { v: 'home' }; }
    else if (d.act === 'unplus') { st.plus = false; save(); }
    else if (d.act === 'restore') { alert(plus() ? 'Plus ist schon aktiv (Demo).' : 'In der Demo gibt es keine Käufe zum Wiederherstellen.'); return; }
    else if (d.act === 'disc') { st.ok = false; save(); }
    else if (d.act === 'done') { (st.done[view.id] = st.done[view.id] || []).push(Date.now()); st.last = view.id; save(); hap('success'); view = { v: 'prog', id: view.id }; }
    else return;
    hap('light'); render();
  }

  // Zurück-Taste: im JumpersLab eine Ebene zurück. true = erledigt
  window.labBack = () => {
    if (view.v === 'ses') view = { v: 'prog', id: view.id };
    else if (view.v === 'pay') view = view.from === 'prog' ? { v: 'prog', id: view.id } : { v: 'home' };
    else if (view.v === 'prog') view = { v: 'home' };
    else return false;
    render(); return true;
  };
  window.renderLab = render;
  window.labNext = () => { const nx = nextUp(); return { title: nx.s.t, prog: nx.p.t, min: nx.s.min, n: nx.s.ex.length, sp: sprossen() }; };
  window.labOpenNext = () => { const nx = nextUp(); view = st.ok ? { v: 'ses', id: nx.p.id, i: nx.i } : { v: 'home' }; };
  document.addEventListener('DOMContentLoaded', () => { const b = $('labBody'); if (b) b.addEventListener('click', onClick); $('labNav') && $('labNav').addEventListener('click', onClick); render(); });
})();
