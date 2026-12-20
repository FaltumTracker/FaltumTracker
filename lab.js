// JumpersLab (v0.34): Sprungtraining mit Programmen, Einheiten und Übungen.
// Alle Inhalte sind Beispiele (Platzhalter). Das richtige Programm entsteht später mit Physiotherapeuten.
// Regeln: keine Ergebnis- oder Gesundheitsversprechen, Funktion statt Ergebnis. Die Messung bleibt ohne Abo,
// nur JumpersLab Plus ist ein Abo. Die Paywall ist eine Demo: Es fließt kein Geld, „Freischalten“ setzt nur einen Merker.
// Nachgebessert 13.12.: In der veröffentlichten App (Variante 'release') gibt es kein Demo-Abo, dort steht nur „kommt später“.
// v0.36 (14.12.2026): Workout. Jede Übung mit Sätzen hat einen Start-Knopf, die Sensoren zählen mit (workout.js).
// Merker m je Übung: jump = Sprünge zählen, tilt = Fuß kippt (Firmware v3.6), hand = von Hand eintragen.
// Dazu „Freies Workout“ ohne Programm und die Belastung der Woche. JumpersLab bleibt auf Sprunghöhe ausgerichtet (Poldi, 14.12.).
// v0.41 (20.12.2026): eine große Karte statt vieler Seiten. Programme wechseln die Einheit, Antippen einer Übung zeigt gleich hier, wie sie geht.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hap = k => window.FaltumNative && FaltumNative.haptic && FaltumNative.haptic(k);
  const KEY = 'ft_lab';
  const load = () => { try { return Object.assign({ ok: false, plus: false, done: {} }, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ok: false, plus: false, done: {} }; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  let st = load(), view = 'home', plan = 'year';
  let pick = null, unit = null, exAt = 0;   // gewähltes Programm oder 'frei', Einheit, Übung. null = zuletzt benutzt bzw. als Nächstes
  const payDemo = () => window.FALTUM_VARIANT !== 'release';   // Web und Demo-App: Demo-Paywall
  const plus = () => payDemo() && st.plus;

  // ---------- Übungen (Beispiele) ----------
  const EX = {
    mob:   { n: 'Hüfte und Sprunggelenk mobilisieren', d: 'Ausfallschritt mit Drehung, dann Fußgelenkkreisen. Ruhig und ohne Schwung.', r: '1 × 60 s je Seite' },
    jog:   { n: 'Lockeres Einlaufen', d: 'Auf der Stelle oder durch die Halle, mit Hopserlauf und Seitgalopp.', r: '3 min' },
    sq:    { n: 'Kniebeuge', d: 'Füße hüftbreit, Knie zeigen in Richtung Zehen, Rücken gerade. Langsam runter, zügig hoch.', r: '3 × 10', p: '60 s', m: 'hand' },
    lun:   { n: 'Ausfallschritt', d: 'Großer Schritt nach vorn, hinteres Knie Richtung Boden, vorderes Knie über dem Fuß.', r: '3 × 8 je Bein', p: '60 s', m: 'tilt' },
    calf:  { n: 'Wadenheben', d: 'Auf einer Stufe, langsam hoch auf die Zehen und kontrolliert ab.', r: '3 × 12', p: '45 s', m: 'tilt' },
    brid:  { n: 'Hüftheben', d: 'Rückenlage, Füße aufgestellt, Hüfte anheben bis Knie, Hüfte und Schulter eine Linie bilden.', r: '3 × 12', p: '45 s' },
    plank: { n: 'Unterarmstütz', d: 'Körper gerade halten, Bauch und Po fest. Nicht ins Hohlkreuz fallen.', r: '3 × 30 s', p: '30 s' },
    bal:   { n: 'Einbeinstand', d: 'Auf einem Bein stehen, Knie leicht gebeugt. Schwerer: Augen zu oder weicher Untergrund.', r: '3 × 30 s je Bein', p: '30 s' },
    snap:  { n: 'Landen lernen', d: 'Aus dem Zehenstand schnell in eine leise, stabile Landung fallen lassen. Knie über den Füßen, Hüfte nach hinten.', r: '3 × 6', p: '60 s' },
    pogo:  { n: 'Fußgelenk-Hops', d: 'Kleine, schnelle Sprünge fast nur aus den Fußgelenken. Knie fast gestreckt, kurzer Bodenkontakt.', r: '3 × 15', p: '60 s', m: 'jump' },
    sqj:   { n: 'Strecksprung', d: 'Aus der halben Kniebeuge kraftvoll nach oben springen, Arme mitnehmen, leise landen.', r: '3 × 6', p: '90 s', m: 'jump' },
    cmj:   { n: 'Sprung mit Ausholbewegung', d: 'Schnell in die Hocke, Arme nach hinten, sofort hochspringen. Wie beim Block, nur ohne Netz.', r: '4 × 5', p: '90 s', m: 'jump' },
    lat:   { n: 'Seitliche Sprünge', d: 'Über eine Linie seitlich hin und her springen, kurzer Bodenkontakt, Blick nach vorn.', r: '3 × 20 s', p: '60 s', m: 'jump' },
    broad: { n: 'Weitsprung aus dem Stand', d: 'Beidbeinig nach vorn springen und stabil landen. Erst stehen bleiben, dann der nächste.', r: '3 × 5', p: '90 s', m: 'jump' },
    tuck:  { n: 'Hocksprung', d: 'Hoch springen und die Knie Richtung Brust ziehen. Nur, wenn die Landung sicher klappt.', r: '3 × 5', p: '90 s', m: 'jump' },
    appr:  { n: 'Anlaufsprung', d: 'Angriffsanlauf mit zwei oder drei Schritten, Absprung beidbeinig, Arme schwungvoll.', r: '4 × 4', p: '90 s', m: 'jump' },
    blk:   { n: 'Blocksprung mit Seitschritt', d: 'Zwei Seitschritte am Netz entlang, dann Blocksprung mit Händen nach oben.', r: '3 × 6', p: '90 s', m: 'jump' },
    drop:  { n: 'Niedersprung', d: 'Von einer niedrigen Kiste heruntersteigen und leise landen, ohne direkt weiterzuspringen.', r: '3 × 5', p: '90 s' },
    sls:   { n: 'Einbeinige Kniebeuge zur Bank', d: 'Auf einem Bein langsam auf eine Bank setzen und wieder aufstehen. Knie bleibt über dem Fuß.', r: '3 × 6 je Bein', p: '60 s', m: 'hand' },
    // v0.36: Übungen aus Poldis Liste (14.12.)
    box:   { n: 'Box Jump', d: 'Beidbeinig auf eine stabile Kiste springen, oben ganz aufrichten, dann heruntersteigen, nicht springen.', r: '4 × 5', p: '90 s', m: 'jump' },
    rope:  { n: 'Seilspringen', d: 'Locker auf den Fußballen springen, Knie leicht gebeugt, Seil aus den Handgelenken drehen.', r: '3 × 40', p: '60 s', m: 'jump' },
    depth: { n: 'Depth Jump', d: 'Von einer niedrigen Kiste fallen lassen, beidbeinig landen und sofort so hoch wie möglich abspringen. Nur mit sicherer Landung.', r: '3 × 5', p: '120 s', m: 'jump' },
    bss:   { n: 'Bulgarian Split Squat', d: 'Hinterer Fuß auf einer Bank, vorderes Bein beugen, bis der Oberschenkel waagrecht ist. Knie über dem Fuß.', r: '3 × 8 je Bein', p: '60 s', m: 'hand' },
    cool:  { n: 'Lockern und Dehnen', d: 'Waden, Oberschenkel vorn und hinten, Hüfte. Jeweils ruhig halten.', r: '5 min' }
  };
  const WARM = ['jog', 'mob'];
  // Freies Workout: Sprungübungen und Beinkraft (Poldi, 14.12.)
  const FREE = ['box', 'sqj', 'cmj', 'tuck', 'depth', 'rope', 'pogo', 'broad', 'calf', 'lun', 'sq', 'bss'];
  const W = () => window.FaltumWorkout;
  const SENS = e => e.m === 'jump' || e.m === 'tilt' ? '<span class="sens">Sensor</span>' : '';
  // Belastung je Tag dieser Woche (Montag bis Sonntag)
  const weekLoad = () => { const d = new Date(); d.setHours(0, 0, 0, 0); const mon = d.getTime() - ((d.getDay() + 6) % 7) * 864e5;
    const days = Array(7).fill(0); (st.wo || []).forEach(w => { const i = Math.floor((w.at - mon) / 864e5); if (i >= 0 && i < 7) days[i] += w.load || 0; }); return days; };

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
  const LOCK = '<svg class="lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const BACK = '<svg viewBox="0 0 12 20"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const PLUS = '<svg class="lk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 8v8M8 12h8"/></svg>';
  const rungs = (d, n) => `<span class="rgs${n > 8 ? ' many' : ''}" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${n - i <= d ? ' class="on"' : ''}></i>`).join('')}</span>`;

  function render() {
    const el = $('labBody'), nav = $('labNav'), car = [...el.querySelectorAll('.car')].map(c => c.scrollLeft);
    if (view === 'run' && !(W() && W().active())) view = 'home';
    if (view === 'run') { nav.innerHTML = W().phase() === 'set' ? '' : `<button class="navback" data-act="close">${BACK}Zurück</button>`; el.innerHTML = W().html(); W().upd(); window.scrollTo(0, 0); return; }
    const sp = sprossen(), wk = weekStreak();
    nav.innerHTML = `<div class="grow"><h1 class="large">${st.ok ? 'JumpersLab' : 'Bevor du trainierst'}</h1>${st.ok ? `<small><span>${sp} ${sp === 1 ? 'Sprosse' : 'Sprossen'}</span> · <span>${wk} ${wk === 1 ? 'Woche' : 'Wochen'} in Folge</span></small>` : ''}</div>` +
      (st.ok ? '<button class="pbadge" data-open="hint" aria-label="Hinweise zum Training"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v7M12 6.200v.1"/></svg></button>' : '');
    el.innerHTML = st.ok ? home() : notes() + '<label class="chk"><input type="checkbox" id="labOk"><span>Ich habe die Hinweise gelesen.</span></label><button class="wide" id="labGo" disabled>Weiter zum JumpersLab</button>';
    [...el.querySelectorAll('.car')].forEach((c, i) => { c.scrollLeft = car[i] || 0; });
    if (!st.ok) { $('labOk').onchange = e => { $('labGo').disabled = !e.target.checked; }; $('labGo').onclick = () => { st.ok = true; st.okAt = Date.now(); save(); hap('light'); Nav.go(render); }; }
  }

  function home() {
    const p = pick === 'frei' ? null : PROG.find(x => x.id === pick) || nextUp().p;
    const card = (id, on, t, sub, foot, icon, lock) => `<button class="pc${on ? ' on' : ''}" ${id === 'plus' ? 'data-open="plus"' : `data-prog="${id}" aria-pressed="${on}"`}><span class="pi">${icon}${lock ? LOCK + '<span class="vh">gesperrt</span>' : ''}</span><b>${esc(t)}</b><small>${sub}</small><small>${foot}</small></button>`;
    return `<section class="otile lcard">${p ? unitCard(p) : freeCard()}</section>` +
      (plus() ? '<div class="otile plusrow"><span class="grow"><b>Plus aktiv</b><small>In der Demo wird nichts abgerechnet.</small></span><button class="tinted small" data-act="unplus">Beenden</button></div>' : '') +
      `<h3>Programme</h3><div class="car pcs">` + PROG.map(x => { const n = total(x), d = Math.min(doneN(x), n), k = Math.max(1, Math.min(4, n)), zu = locked(x);
        return card(x.id, p === x, x.t, x.w ? `${x.w} Wochen` : `${x.s[0].min} min`, n && !zu ? `${d} von ${n}` : x.free ? 'frei' : 'Plus', rungs(n ? Math.ceil(d * k / n) : 0, k), zu); }).join('') +
      card('frei', !p, 'Freies Workout', 'eine Übung', 'frei', rungs(0, 1)) + (plus() ? '' : card('plus', false, 'JumpersLab Plus', 'Alle Programme', 'Messen bleibt kostenlos', PLUS)) + '</div>' +
      '<p class="labnote one">Beispiele, gerade in Überarbeitung mit Physiotherapeuten</p>';
  }
  const top = (a, t, b, right) => `<div class="lt"><span class="grow"><small>${a}</small><b>${esc(t)}</b><small>${b}</small></span>${right}</div>`;
  const unitAt = p => Math.min(unit ?? doneN(p) % p.s.length, p.s.length - 1);
  function unitCard(p) {
    const n = total(p), d = Math.min(doneN(p), n), i = unitAt(p), s = p.s[i];
    if (locked(p)) return top(esc(p.t), p.t, meta(p), n ? rungs(d, n) : '') + `<p class="ld">${esc(p.d)}</p><span class="grow"></span><button class="wide" data-open="plus">${payDemo() ? 'Mit Plus freischalten' : 'Mehr zu JumpersLab Plus'}</button>`;
    return top(n ? `<span>${esc(p.t)}</span> · <span>${d} von ${n}</span>` : esc(p.t), s.t, `${s.min} min · ${s.ex.length} Übungen`, n ? rungs(d, n) : '') +
      (p.s.length > 1 ? `<div class="chips" role="tablist" aria-label="Einheit">${p.s.map((x, k) => `<button data-unit="${k}" role="tab" aria-selected="${k === i}">${esc(T(x.t).split(' ').slice(1).join(' '))}</button>`).join('')}</div>` : '') + exercises(s.ex, true);
  }
  function freeCard() {
    const days = weekLoad(), max = Math.max(1, ...days), today = (new Date().getDay() + 6) % 7;
    return top('Übung wählen, die Sensoren zählen mit', 'Freies Workout', `<span>Belastung diese Woche</span> ${Math.round(days.reduce((a, b) => a + b, 0))}`,
      `<span class="wobars" aria-hidden="true">${days.map((v, i) => `<i class="${i === today ? 'on' : ''}" style="height:${Math.max(3, Math.round(40 * v / max))}px"></i>`).join('')}</span>`) + exercises(FREE, false);
  }
  // Übungen nebeneinander, darunter die gewählte mit Erklärung und Start. Ohne Zähler macht man sie einfach nach der Beschreibung
  function exercises(keys, done) {
    const e = EX[keys[Math.min(exAt, keys.length - 1)]], run = W() && W().plan(e);
    return `<div class="car exs">${keys.map((k, i) => `<button class="ex${EX[k] === e ? ' on' : ''}" data-ex="${i}" aria-pressed="${EX[k] === e}"><span class="en">${i + 1}${SENS(EX[k])}</span><b>${esc(EX[k].n)}</b><small>${esc(EX[k].r)}</small></button>`).join('')}</div>` +
      `<div class="ld"><b>${esc(e.r)}${e.p ? ' · Pause ' + e.p : ''}</b><p>${esc(e.d)}</p></div><span class="grow"></span><div class="lbtn">${run ? `<button class="wide" data-run="${keys[Math.min(exAt, keys.length - 1)]}">Übung starten</button>` : ''}${done ? `<button class="wide${run ? ' tinted' : ''}" data-act="done">Einheit erledigt</button>` : ''}</div>`;
  }

  // Pflichtangaben für ein Abo (Stand 12.12.2026, vor Veröffentlichung anwaltlich prüfen lassen):
  // Name, Laufzeit, Preis inkl. MwSt., automatische Verlängerung, Kündigung, Widerruf, Links zu Bedingungen und Datenschutz,
  // „Käufe wiederherstellen“ (App Store 3.1.2, Preisangabenverordnung, § 312j BGB Bestellbutton, §§ 355, 356 BGB Widerruf).
  function pay() {
    const pl = plan;
    const opt = (k, t, pr, sub) => `<button class="plan${pl === k ? ' sel' : ''}" data-plan="${k}" aria-pressed="${pl === k}"><span class="grow"><span class="exname">${t}</span><span class="pmeta">${sub}</span></span><span class="pprice">${pr}</span></button>`;
    return `<p class="labt">Trainiere nach Plan, Einheit für Einheit.</p>` +
      `<section class="otile"><div class="feat">` +
      `<div class="fi">Alle Programme, auch Reaktiv und Stabilität</div><div class="fi">Neue Programme, die wir mit Physiotherapeuten erstellen</div>` +
      `<div class="fi">Fortschritt je Programm</div><div class="fi">Später: Sprungübungen mit den Sensoren mitzählen</div></div>` +
      `<p class="pmeta">Die Messung deiner Sprünge bleibt ohne Abo.</p></section>` +
      (!payDemo() ? `<div class="demobox">JumpersLab Plus kommt später. Bis dahin sind die Programme mit dem Zusatz „frei“ offen.</div>` :
      opt('year', 'Jährlich', '29,99 €', '12 Monate · 2,50 € pro Monat') + opt('month', 'Monatlich', '4,99 €', '1 Monat') +
      `<div class="demobox">Demo: Es wird nichts gekauft und nichts abgerechnet. Preise sind Beispielpreise.</div>` +
      `<button class="wide" data-act="buy">Plus in der Demo freischalten</button>` +
      // 17.12.: je Abschnitt ein eigener Textknoten, sonst findet i18n-en.js die Übersetzung nicht
      `<div class="lsmall"><span>Preise inklusive Mehrwertsteuer. Das Abo verlängert sich automatisch um die gewählte Laufzeit, wenn du es nicht vor Ablauf kündigst.</span> ` +
      `<span>Abgerechnet und gekündigt wird über dein App-Store- oder Google-Play-Konto, jederzeit in dessen Abo-Einstellungen.</span> ` +
      `<span>Du hast ein Widerrufsrecht von 14 Tagen. Unter 18 brauchst du die Zustimmung deiner Eltern. Plus ist ein Trainingsplan und ersetzt keine ärztliche oder physiotherapeutische Beratung.</span></div>` +
      `<div class="paylinks"><button class="link" data-act="restore">Käufe wiederherstellen</button><button class="link" data-sub="subLegal">Nutzungsbedingungen und Datenschutz</button></div>`);
  }

  function notes() {
    return `<section class="otile"><div class="feat lwarn">` +
      `<div class="fi">JumpersLab ist ein Trainingsplan. Es ist keine medizinische Beratung und kein Medizinprodukt.</div>` +
      `<div class="fi">Du trainierst auf eigene Verantwortung. Hast du Beschwerden, eine Verletzung oder eine Vorerkrankung, sprich vorher mit einer Ärztin, einem Arzt oder einer Physiotherapeutin.</div>` +
      `<div class="fi">Hör bei Schmerzen, Schwindel oder ungewohnter Atemnot sofort auf.</div>` +
      `<div class="fi">Wärm dich vor jeder Einheit auf. Trainiere mit Sportschuhen auf rutschfestem Boden und mit genug Platz.</div>` +
      `<div class="fi">Wie sich deine Sprünge entwickeln, hängt von vielen Dingen ab. Wir versprechen keine bestimmten Ergebnisse.</div>` +
      `<div class="fi">Unter 18: Sprich vorher mit deinen Eltern oder deinem Trainer.</div>` +
      `<div class="fi">Die Übungen sind Beispiele und werden gerade mit Physiotherapeuten überarbeitet.</div></div></section>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-prog],[data-unit],[data-ex],[data-act],[data-plan],[data-run],[data-wo]'); if (!t) return;
    const d = t.dataset, p = PROG.find(x => x.id === pick) || nextUp().p;
    if (d.wo) { W() && W().onAct(d.wo); return; }
    if (d.run) { if (!W() || !W().open(d.run, EX[d.run], { prog: pick === 'frei' ? null : p.id })) return; view = 'run'; }
    else if (d.prog) { pick = d.prog; unit = null; exAt = 0; $('labBody').querySelector('.exs')?.scrollTo(0, 0); }
    else if (d.unit) { unit = +d.unit; exAt = 0; $('labBody').querySelector('.exs')?.scrollTo(0, 0); }
    else if (d.ex) { exAt = +d.ex; hap('light'); render(); Nav.fade($('labBody').querySelector('.ld')); return; }
    else if (d.plan) { plan = d.plan; hap('light'); return labSheet('plus'); }
    else if (d.act === 'close') { W() && W().close(); view = 'home'; }
    else if (d.act === 'buy') { st.plus = true; save(); hap('success'); closeSheet(); }
    else if (d.act === 'unplus') { st.plus = false; save(); }
    else if (d.act === 'restore') { alert(plus() ? 'Plus ist schon aktiv (Demo).' : 'In der Demo gibt es keine Käufe zum Wiederherstellen.'); return; }
    else if (d.act === 'done') { (st.done[p.id] = st.done[p.id] || []).push(Date.now()); st.last = pick = p.id; unit = null; exAt = 0; save(); hap('success'); $('labBody').querySelector('.exs')?.scrollTo(0, 0); }
    else return;
    if (d.act !== 'done' && d.act !== 'buy') hap('light');
    Nav.go(render);
  }

  // Inhalt der Blätter „JumpersLab Plus“ und „Hinweise“
  window.labSheet = k => { const el = $(k + 'Body'); el.innerHTML = k === 'plus' ? pay() : notes(); };
  // Zurück-Taste: im Satz passiert nichts, sonst schließt sie das Workout. true = erledigt
  window.labBack = () => { if (view !== 'run') return false; if (W() && W().phase() === 'set') return true; W() && W().close(); view = 'home'; Nav.go(render); return true; };
  window.renderLab = render;
  // Workout (workout.js): Anzeige neu bauen, Ergebnis speichern, nach „Fertig“ zurück
  window.renderLabWorkout = () => { if (view === 'run') render(); };
  window.labSaveWorkout = w => { (st.wo = st.wo || []).push(w); if (st.wo.length > 500) st.wo = st.wo.slice(-500); save(); };
  window.labWorkoutClosed = () => { view = 'home'; Nav.go(render); };
  window.labWorkouts = () => (st.wo || []).slice();
  window.labNext = () => { const nx = nextUp(); return { title: nx.s.t, min: nx.s.min, done: doneN(nx.p), of: Math.max(1, Math.min(8, total(nx.p))) }; };
  window.labOpenNext = () => { if (view !== 'run') { pick = unit = null; exAt = 0; } };
  document.addEventListener('DOMContentLoaded', () => { for (const id of ['labBody', 'labNav', 'plusBody']) $(id).addEventListener('click', onClick); });
})();
