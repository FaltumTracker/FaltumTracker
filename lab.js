// JumpersLab (v0.34): Sprungtraining mit Programmen, Einheiten und Übungen.
// Alle Inhalte sind Beispiele (Platzhalter). Mit Fachleuten wirbt die App erst, wenn wirklich jemand die Übungen geprüft hat (§ 5 UWG).
// Regeln: keine Ergebnis- oder Gesundheitsversprechen, Funktion statt Ergebnis. Die Messung bleibt ohne Abo,
// nur JumpersLab Plus ist ein Abo. Die Paywall ist eine Demo: Es fließt kein Geld, „Freischalten“ setzt nur einen Merker.
// 22.12.2026: In der veröffentlichten App (Variante 'release') gibt es nur die offenen Programme und kein Plus, wie auf dem iPhone.
// v0.36 (14.12.2026): Workout. Jede Übung mit Sätzen hat einen Start-Knopf, die Sensoren zählen mit (workout.js).
// Merker m je Übung: jump = Sprünge zählen, tilt = Fuß kippt (Firmware v3.6), hand = von Hand eintragen.
// Dazu „Freies Workout“ ohne Programm und die Belastung der Woche. JumpersLab bleibt auf Sprunghöhe ausgerichtet (Poldi, 14.12.).
// 23.12.2026: Die Einheit ist eine Liste, die Übung, die dran ist, steht darin groß. Erledigte liegen als kleine Bilder oben. Wochenplan und Programme kommen als Blatt.
// b, g, o je Übung: Weg des Körpers, Gerät und Kopf im Feld 48 × 32, der Boden liegt bei 28. Nur M L H V C S Q q, die iPhone-App liest dieselben Pfade.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hap = k => window.FaltumNative && FaltumNative.haptic && FaltumNative.haptic(k);
  const KEY = 'ft_lab';
  const load = () => { try { return Object.assign({ ok: false, plus: false, done: {} }, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ok: false, plus: false, done: {} }; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  let st = load(), view = 'home', plan = 'year';
  let pick = null, unit = null, exAt = null;   // gewähltes Programm oder 'frei', Einheit, Übung. null = zuletzt benutzt bzw. als Nächstes
  const payDemo = () => window.FALTUM_VARIANT !== 'release';   // Web und Demo-App: Demo-Paywall
  const plus = () => payDemo() && st.plus;

  // ---------- Übungen (Beispiele) ----------
  const EX = {
    mob:   { n: 'Hüfte und Sprunggelenk mobilisieren', d: 'Ausfallschritt mit Drehung, dann Fußgelenkkreisen. Ruhig und ohne Schwung.', r: '1 × 60 s je Seite', b: 'M30 8C24.500 4 17 7 14.500 13C12 20 16.500 26.500 23.500 27C30 27.300 34.500 22 34 16M34 16L30 13M34 16L37 12' },
    jog:   { n: 'Lockeres Einlaufen', d: 'Auf der Stelle oder durch die Halle, mit Hopserlauf und Seitgalopp.', r: '3 min', b: 'M4 26q4-11 8 0q4-11 8 0q4-11 8 0q4-11 8 0q4-11 8 0' },
    sq:    { n: 'Kniebeuge', d: 'Füße hüftbreit, Knie zeigen in Richtung Zehen, Rücken gerade. Langsam runter, zügig hoch.', r: '3 × 10', p: '60 s', m: 'hand', b: 'M8 7C17 7 17 23 24 23S31 7 40 7' },
    lun:   { n: 'Ausfallschritt', d: 'Großer Schritt nach vorn, hinteres Knie Richtung Boden, vorderes Knie über dem Fuß.', r: '3 × 8 je Bein', p: '60 s', m: 'tilt', b: 'M8 7C20 6 33 11 36 23C25 23 11 18 8 7' },
    calf:  { n: 'Wadenheben', d: 'Auf einer Stufe, langsam hoch auf die Zehen und kontrolliert ab.', r: '3 × 12', p: '45 s', m: 'tilt', b: 'M6 22C12 22 12 12 18 12H30C36 12 36 22 42 22', g: 'M4 28V24H44V28' },
    brid:  { n: 'Hüftheben', d: 'Rückenlage, Füße aufgestellt, Hüfte anheben bis Knie, Hüfte und Schulter eine Linie bilden.', r: '3 × 12', p: '45 s', b: 'M10 26L30 12L36 26', o: [5.5, 24.5] },
    plank: { n: 'Unterarmstütz', d: 'Körper gerade halten, Bauch und Po fest. Nicht ins Hohlkreuz fallen.', r: '3 × 30 s', p: '30 s', b: 'M42 26L13 17V26', o: [8, 13] },
    bal:   { n: 'Einbeinstand', d: 'Auf einem Bein stehen, Knie leicht gebeugt. Schwerer: Augen zu oder weicher Untergrund.', r: '3 × 30 s je Bein', p: '30 s', b: 'M24 26V11M24 19L32 16', o: [24, 5.5] },
    snap:  { n: 'Landen lernen', d: 'Aus dem Zehenstand schnell in eine leise, stabile Landung fallen lassen. Knie über den Füßen, Hüfte nach hinten.', r: '3 × 6', p: '60 s', b: 'M10 6C21 6 19 26 27 26H40' },
    pogo:  { n: 'Fußgelenk-Hops', d: 'Kleine, schnelle Sprünge fast nur aus den Fußgelenken. Knie fast gestreckt, kurzer Bodenkontakt.', r: '3 × 15', p: '60 s', m: 'jump', b: 'M6 26q3-19 6 0q3-19 6 0q3-19 6 0q3-19 6 0q3-19 6 0q3-19 6 0' },
    sqj:   { n: 'Strecksprung', d: 'Aus der halben Kniebeuge kraftvoll nach oben springen, Arme mitnehmen, leise landen.', r: '3 × 6', p: '90 s', m: 'jump', b: 'M7 21H12C17 21 17 3 24 3S31 21 36 26H41' },
    cmj:   { n: 'Sprung mit Ausholbewegung', d: 'Schnell in die Hocke, Arme nach hinten, sofort hochspringen. Wie beim Block, nur ohne Netz.', r: '4 × 5', p: '90 s', m: 'jump', b: 'M4 12C10 12 9 25 14 25C20 25 20 2 28 2S36 22 40 26' },
    lat:   { n: 'Seitliche Sprünge', d: 'Über eine Linie seitlich hin und her springen, kurzer Bodenkontakt, Blick nach vorn.', r: '3 × 20 s', p: '60 s', m: 'jump', b: 'M9 26Q24 2 39 26M39 26Q24 14 9 26', g: 'M24 20V22.500M24 25V28' },
    broad: { n: 'Weitsprung aus dem Stand', d: 'Beidbeinig nach vorn springen und stabil landen. Erst stehen bleiben, dann der nächste.', r: '3 × 5', p: '90 s', m: 'jump', b: 'M4 26Q23 0 42 26' },
    tuck:  { n: 'Hocksprung', d: 'Hoch springen und die Knie Richtung Brust ziehen. Nur, wenn die Landung sicher klappt.', r: '3 × 5', p: '90 s', m: 'jump', b: 'M10 26C15 14 17 3 24 3S33 14 38 26M18 15Q24 9 30 15' },
    appr:  { n: 'Anlaufsprung', d: 'Angriffsanlauf mit zwei oder drei Schritten, Absprung beidbeinig, Arme schwungvoll.', r: '4 × 4', p: '90 s', m: 'jump', b: 'M3 26q3-6 6 0q4-9 9 0C24 26 23 2 31 2S40 20 43 26' },
    blk:   { n: 'Blocksprung mit Seitschritt', d: 'Zwei Seitschritte am Netz entlang, dann Blocksprung mit Händen nach oben.', r: '3 × 6', p: '90 s', m: 'jump', b: 'M3 26q4-7 8 0q4-7 8 0C24 26 24 3 29 3S34 20 35 26', g: 'M41 28V6' },
    drop:  { n: 'Niedersprung', d: 'Von einer niedrigen Kiste heruntersteigen und leise landen, ohne direkt weiterzuspringen.', r: '3 × 5', p: '90 s', b: 'M9 10C20 9 20 26 27 26H41', g: 'M3 28V14H16V28' },
    sls:   { n: 'Einbeinige Kniebeuge zur Bank', d: 'Auf einem Bein langsam auf eine Bank setzen und wieder aufstehen. Knie bleibt über dem Fuß.', r: '3 × 6 je Bein', p: '60 s', m: 'hand', b: 'M10 6C16 6 18 17 33 17', g: 'M27 28V20H42V28' },
    // v0.36: Übungen aus Poldis Liste (14.12.)
    box:   { n: 'Box Jump', d: 'Beidbeinig auf eine stabile Kiste springen, oben ganz aufrichten, dann heruntersteigen, nicht springen.', r: '4 × 5', p: '90 s', m: 'jump', b: 'M5 26C9 8 17 3 24 3S33 9 35 13', g: 'M27 28V16H42V28' },
    rope:  { n: 'Seilspringen', d: 'Locker auf den Fußballen springen, Knie leicht gebeugt, Seil aus den Handgelenken drehen.', r: '3 × 40', p: '60 s', m: 'jump', b: 'M6 26q3-10 6 0q3-10 6 0q3-10 6 0q3-10 6 0q3-10 6 0q3-10 6 0', g: 'M4 15C4 8.400 13 3 24 3S44 8.400 44 15S35 27 24 27S4 21.600 4 15' },
    depth: { n: 'Depth Jump', d: 'Von einer niedrigen Kiste fallen lassen, beidbeinig landen und sofort so hoch wie möglich abspringen. Nur mit sicherer Landung.', r: '3 × 5', p: '120 s', m: 'jump', b: 'M8 10C17 9 15 25 21 25C27 25 27 2 34 2S41 21 44 26', g: 'M3 28V14H14V28' },
    bss:   { n: 'Bulgarian Split Squat', d: 'Hinterer Fuß auf einer Bank, vorderes Bein beugen, bis der Oberschenkel waagrecht ist. Knie über dem Fuß.', r: '3 × 8 je Bein', p: '60 s', m: 'hand', b: 'M16 6C24 6 24 21 30 21S37 6 43 6', g: 'M4 28V18H14V28' },
    cool:  { n: 'Lockern und Dehnen', d: 'Waden, Oberschenkel vorn und hinten, Hüfte. Jeweils ruhig halten.', r: '5 min', b: 'M4 18C11 7 17 7 24 18S37 29 44 18' }
  };
  const WARM = ['jog', 'mob'];
  // Freies Workout: Sprungübungen und Beinkraft (Poldi, 14.12.)
  const FREE = ['box', 'sqj', 'cmj', 'tuck', 'depth', 'rope', 'pogo', 'broad', 'calf', 'lun', 'sq', 'bss'];
  const W = () => window.FaltumWorkout;
  // Belastung je Tag dieser Woche (Montag bis Sonntag)
  const weekLoad = () => { const d = new Date(); d.setHours(0, 0, 0, 0); const mon = d.getTime() - ((d.getDay() + 6) % 7) * 864e5;
    const days = Array(7).fill(0); (st.wo || []).forEach(w => { const i = Math.floor((w.at - mon) / 864e5); if (i >= 0 && i < 7) days[i] += w.load || 0; }); return days; };

  // ---------- Programme (Beispiele) ----------
  const PROG = [
    { id: 'warm', x: 'jog', t: 'Aufwärmen vor dem Spiel', lv: 'Alle', w: 0, pw: 0, free: true,
      d: 'Eine kurze Routine vor Training oder Spiel. Bringt Fußgelenke, Hüfte und Beine in Bewegung.',
      s: [{ t: 'Aufwärmen', min: 8, ex: ['jog', 'mob', 'pogo', 'lat', 'cmj'] }] },
    { id: 'start', x: 'snap', t: 'Erste Schritte', lv: 'Einsteiger', w: 2, pw: 2, free: true,
      d: 'Grundlagen für sicheres Springen: sauber landen, stabil stehen, Kraft in Beinen und Rumpf.',
      s: [{ t: 'Landen', min: 25, ex: [...WARM, 'snap', 'sq', 'bal', 'plank', 'cool'] },
          { t: 'Kraft', min: 25, ex: [...WARM, 'lun', 'brid', 'calf', 'pogo', 'cool'] }] },
    { id: 'base', x: 'sqj', t: 'Sprungkraft Grundlagen', lv: 'Einsteiger', w: 4, pw: 3,
      d: 'Kraft und erste Sprungübungen im Wechsel. Die Sprünge werden über die Wochen etwas mehr.',
      s: [{ t: 'Kraft', min: 35, ex: [...WARM, 'sq', 'lun', 'calf', 'brid', 'plank', 'cool'] },
          { t: 'Sprünge', min: 30, ex: [...WARM, 'snap', 'pogo', 'sqj', 'broad', 'cool'] },
          { t: 'Gemischt', min: 35, ex: [...WARM, 'sls', 'calf', 'sqj', 'lat', 'bal', 'cool'] }] },
    { id: 'react', x: 'pogo', t: 'Reaktiv und schnell', lv: 'Fortgeschritten', w: 4, pw: 2,
      d: 'Kurzer Bodenkontakt und schnelle Wechsel, wie im Spiel am Netz. Setzt saubere Landungen voraus.',
      s: [{ t: 'Kontakt', min: 30, ex: [...WARM, 'pogo', 'lat', 'tuck', 'drop', 'cool'] },
          { t: 'Volleyball', min: 35, ex: [...WARM, 'cmj', 'appr', 'blk', 'lat', 'cool'] }] },
    { id: 'land', x: 'bal', t: 'Landung und Stabilität', lv: 'Alle', w: 3, pw: 2,
      d: 'Gleichgewicht, einbeinige Kraft und kontrollierte Landungen. Gut als Ergänzung zum Hallentraining.',
      s: [{ t: 'Gleichgewicht', min: 25, ex: [...WARM, 'bal', 'snap', 'sls', 'plank', 'cool'] },
          { t: 'Landen', min: 25, ex: [...WARM, 'drop', 'broad', 'lat', 'brid', 'cool'] }] }
  ];
  const locked = p => !p.free && !plus();
  // Als Nächstes: zuletzt benutztes Programm (sonst Erste Schritte), nächste Einheit im Wechsel
  const nextUp = () => { let p = PROG.find(x => x.id === st.last) || PROG[1]; if (locked(p)) p = PROG[1];
    const i = (st.done[p.id] || []).length % p.s.length; return { p, i, s: p.s[i] }; };
  const einheiten = () => Object.values(st.done).reduce((a, d) => a + d.length, 0);
  // Wochen in Folge mit mindestens einer Einheit (diese Woche zählt mit, sobald eine Einheit drin ist)
  const weekStreak = () => { const ts = Object.values(st.done).flat(); let n = 0, w = startOfWeek(); if (!ts.some(t => t >= w)) w = weekAgo(1, w);
    while (ts.some(t => t >= w && t < weekAgo(-1, w))) { n++; w = weekAgo(1, w); } return n; };
  const doneN = p => (st.done[p.id] || []).length;
  const total = p => p.w * p.pw;
  const full = p => total(p) > 0 && doneN(p) >= total(p);
  // Programm geschafft: Als Nächstes kommt das nächste der Reihe nach, das noch nicht geschafft ist. Keins mehr da (null): freies Workout
  const folge = p => { const i = PROG.indexOf(p); return [...PROG.slice(i + 1), ...PROG.slice(0, i)].find(x => x.w && !full(x) && (payDemo() || x.free)) || null; };
  const meta = p => [p.w ? `${p.w} Wochen` : 'Einzeln', p.pw ? `${p.pw}× pro Woche` : `${p.s[0].min} min`, p.lv].join(' · ');
  const LOCK = '<svg class="lk" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const BACK = '<svg viewBox="0 0 12 20"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const OK = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>', DOWN = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9.500l5 5 5-5"/></svg>';

  // ---------- Bewegungsbild: der Weg des Körpers. Groß läuft ein oranger Punkt ihn ab ----------
  const STILL = matchMedia('(prefers-reduced-motion: reduce)');
  function move(k, big) {
    const e = EX[k], v = big ? ' vector-effect="non-scaling-stroke"' : '', way = 'M' + e.b.split('M')[1];
    const dot = e.o ? `<circle class="${big ? 'pt' : 'hd'}" cx="${e.o[0]}" cy="${e.o[1]}" r="2.8"/>` : big ? `<circle class="pt" r="1.5">${STILL.matches ? '' : `<animateMotion dur="${e.m === 'jump' ? 1.6 : 2.6}s" repeatCount="indefinite" path="${way}"/>`}</circle>` : '';
    return `<svg class="bew${big ? ' big' : ''}" viewBox="0 0 48 32" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${k === 'mob' || k === 'cool' ? '' : `<path class="g"${v} d="M${big ? '-3 28H51' : '3 28H45'}"/>`}${e.g ? `<path class="g h"${v} d="${e.g}"/>` : ''}<path${v} d="${e.b}"/>${dot && STILL.matches && !e.o ? dot.replace('<circle', `<circle cx="${way.match(/-?[\d.]+/g)[0]}" cy="${way.match(/-?[\d.]+/g)[1]}"`) : dot}</svg>`;
  }

  // ---------- Abgehakte Übungen der offenen Einheit. Nach 12 Stunden beginnt sie von vorn ----------
  const abKey = p => p.id + ' ' + unitAt(p);
  const checked = p => { const a = st.ab && st.ab[abKey(p)]; return a && Date.now() - a.at < 12 * 36e5 ? a.k : []; };
  function check(p, k, on) { const L = checked(p).filter(x => x !== k); if (on) L.push(k); (st.ab ??= {})[abKey(p)] = { at: Date.now(), k: L }; exAt = null; save(); }

  function render() {
    const el = $('labBody'), nav = $('labNav');
    if (view === 'run' && !(W() && W().active())) view = 'home';
    if (view === 'run') { nav.innerHTML = W().phase() === 'set' ? '' : `<button class="navback" data-act="close">${BACK}Zurück</button>`; el.innerHTML = W().html(); W().upd(); window.scrollTo(0, 0); return; }
    const sp = einheiten(), wk = weekStreak();
    nav.innerHTML = `<div class="grow"><h1 class="large">${st.ok ? 'JumpersLab' : 'Bevor du trainierst'}</h1>${st.ok ? `<small><span>${sp} ${sp === 1 ? 'Einheit' : 'Einheiten'}</span> · <span>${wk} ${wk === 1 ? 'Woche' : 'Wochen'} in Folge</span></small>` : ''}</div>` +
      (st.ok ? '<button class="pbadge" data-open="hint" aria-label="Hinweise zum Training"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v7M12 6.200v.1"/></svg></button>' : '');
    el.innerHTML = st.ok ? home() : notes() + '<label class="chk"><input type="checkbox" id="labOk"><span>Ich habe die Hinweise gelesen.</span></label><button class="wide" id="labGo" disabled>Weiter zum JumpersLab</button>';
    if (!st.ok) { $('labOk').onchange = e => { $('labGo').disabled = !e.target.checked; }; $('labGo').onclick = () => { st.ok = true; st.okAt = Date.now(); save(); hap('light'); Nav.go(render); }; }
  }

  const prog = () => pick === 'frei' ? null : PROG.find(x => x.id === pick) || nextUp().p;
  const unitAt = p => Math.min(unit ?? doneN(p) % p.s.length, p.s.length - 1);
  const NOTE = '<p class="labnote one">Allgemeine Beispielübungen, nicht auf dich abgestimmt</p>';
  const head = (t, sub, right, bar = '') => `<button class="lh" data-open="prog"><span class="grow"><b>${esc(t)}</b><small>${sub}</small></span>${right}${DOWN}${bar}<span class="vh">Programme</span></button>`;
  const stage = (k, t, right, text, id = k) => `<div class="lst" data-f="${id}">${k ? `<div class="lpic">${move(k, true)}</div>` : ''}<div class="lnm"><b>${esc(t)}</b><span>${esc(right)}</span></div><p>${text}</p></div>`;
  function home() {
    const p = prog(), days = weekLoad(), max = Math.max(1, ...days), today = (new Date().getDay() + 6) % 7;
    if (!p) return `<section class="otile lcard">${head('Freies Workout', `<span>Aufprall diese Woche</span> ${nf(days.reduce((a, b) => a + b, 0), 0)} g`, `<span class="wobars" aria-hidden="true">${days.map((v, i) => `<i class="${i === today ? 'on' : ''}" style="height:${Math.max(3, Math.round(30 * v / max))}px"></i>`).join('')}</span>`)}${list(FREE, [], exAt ?? 0)}</section>` + NOTE;
    const n = total(p), d = Math.min(doneN(p), n), voll = full(p), s = p.s[unitAt(p)], bar = n ? `<span class="lbar" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${i < d ? 'on' : i === d ? 'at' : ''}"></i>`).join('')}</span>` : '';
    if (locked(p)) return `<section class="otile lcard">${head(p.t, `<span>${p.w} Wochen</span>, <span>${p.pw}× pro Woche</span>`, '<small>Plus</small>')}${stage(p.x, p.lv === 'Alle' ? 'Für alle' : p.lv, '', esc(p.d))}<div class="lgo"><button class="wide" data-open="plus">Mit Plus freischalten</button></div></section>` + NOTE;
    if (voll && unit == null) { const f = folge(p);
      return `<section class="otile lcard tn up">${head(p.t, 'geschafft', `<small>${d} von ${n}</small>`, bar)}<h3 class="lnx">Als Nächstes</h3>` +
        (f ? stage(f.x, f.t, locked(f) ? 'Plus' : '', `<b><span>${f.w} Wochen</span>, <span>${f.pw}× pro Woche</span></b><br><span>${esc(f.d)}</span>`) : stage('box', 'Freies Workout', '', 'Einzelne Übungen ohne Plan')) +
        `<div class="lgo two"><button class="wide" data-prog="${f ? f.id : 'frei'}">Programm öffnen</button><button class="wide tinted" data-unit="${unitAt(p)}">Einheit wiederholen</button></div></section>` + NOTE; }
    const C = checked(p), all = s.ex.every(k => C.includes(k)), next = s.ex.findIndex(k => !C.includes(k));
    return `<section class="otile lcard${voll || all ? ' tn up' : ''}">` + head(s.t, n ? `<span>${esc(p.t)}</span>, <span>${voll ? 'geschafft' : `Einheit ${d + 1} von ${n}`}</span>` : `${s.ex.length} Übungen`, `<small>${s.min} min</small>`, bar) + list(s.ex, C, exAt ?? next, s) + '</section>' + NOTE;
  }
  // Oben die erledigten, dann die Liste. at = die große Übung, −1 = alles erledigt
  function list(keys, C, at, s) {
    const e = EX[keys[at]], k = keys[at], run = e && W() && W().plan(e), ok = C.includes(k), n = keys.filter(x => C.includes(x)).length;
    const off = n ? `<div class="loff">${keys.map((x, i) => C.includes(x) ? `<button data-ex="${i}" data-f="${x}" aria-pressed="${i === at}" aria-label="${esc(EX[x].n)}, erledigt">${move(x)}<i>${OK}</i></button>` : '').join('')}${n < 5 ? `<span>${n} von ${keys.length} erledigt</span>` : ''}</div>` : '';
    const rows = keys.map((x, i) => i === at ? stage(x, e.n, e.r, `<span>${esc(e.d)}</span>${e.p || /jump|tilt/.test(e.m) ? ` <b>${[e.p && `<span>Pause ${e.p}</span>`, /jump|tilt/.test(e.m) && '<span>Sensoren zählen mit</span>'].filter(Boolean).join(', ')}</b>` : ''}`)
      : C.includes(x) ? '' : `<button class="lrow" data-ex="${i}" data-f="${x}">${move(x)}<b>${esc(EX[x].n)}</b><small>${esc(EX[x].r.replace(/ je (Bein|Seite)$/, '').replace(/^1 × /, ''))}</small></button>`).join('');
    const go = !e ? '<button class="wide" data-act="done">Einheit abschließen</button>' : ok ? `<button class="wide tinted" data-check="">Wieder öffnen</button>`
      : run ? `<button class="wide" data-run="${k}">Übung starten</button>${s ? `<button class="lck" data-check="1" aria-label="Als erledigt abhaken">${OK}</button>` : ''}` : '<button class="wide" data-check="1">Erledigt, weiter</button>';
    return off + rows + (e ? '' : stage('', 'Alles erledigt', '', `${keys.length} Übungen, etwa ${s.min} min`, 'ende')) + `<div class="lgo">${go}</div>`;
  }
  // Beim Wechsel wandert jede Zeile sichtbar an ihren neuen Platz, die neue Übung wächst auf
  function redraw() {
    const el = $('labBody'), at = new Map([...el.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e.getBoundingClientRect()])); render();
    const big = el.querySelector('.lst'); if (big) big.scrollIntoView({ block: 'nearest' }); if (RM.matches) return;
    el.querySelectorAll('[data-f]').forEach(e => {
      const a = at.get(e.dataset.f), b = e.getBoundingClientRect(), o = { duration: 380, easing: EASE }; if (!a) return e.animate([{ opacity: 0 }, { opacity: 1 }], o);
      const y = a.top - b.top, x = e.closest('.loff') ? a.left - b.left : 0;
      if (e.matches('.lst') && b.height > a.height + 4) e.animate([{ transform: `translateY(${y}px)`, clipPath: `inset(0 0 ${100 - a.height / b.height * 100}% 0 round 18px)` }, { transform: 'none', clipPath: 'inset(0 round 18px)' }], o);
      else if (Math.abs(x) > 1 || Math.abs(y) > 1) e.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], o);
    });
  }

  // ---------- Blatt „Programme“: der Wochenplan des gewählten, darunter alle ----------
  function programs() {
    const p = prog(), n = p ? total(p) : 0, d = p ? doneN(p) : 0;
    const row = (id, k, t, sub, right) => `<button class="lp${(p ? p.id : 'frei') === id ? ' on' : ''}" data-prog="${id}" aria-pressed="${(p ? p.id : 'frei') === id}"><span class="lpi">${move(k)}</span><span class="grow"><b>${esc(t)}</b><small>${sub}</small></span><small>${right}</small></button>`;
    const week = w => `<div class="lwk"><span${Math.floor(d / p.pw) === w ? ' class="on"' : ''}>Woche ${w + 1}</span>${Array.from({ length: p.pw }, (_, j) => { const i = w * p.pw + j, u = i % p.s.length; return `<button data-unit="${u}" class="${i < d ? 'ok' : i === d ? 'on' : ''}">${i < d ? OK + '<span class="vh">erledigt</span>' : ''}<span>${esc(p.s[u].t)}</span></button>`; }).join('')}</div>`;
    return (n && !locked(p) ? `<h3>${esc(p.t)}</h3><section class="otile lplan">${Array.from({ length: p.w }, (_, w) => week(w)).join('')}${d < n ? '<button class="wide tinted" data-act="done">Einheit als erledigt eintragen</button>' : ''}${d ? '<button class="wide tinted" data-act="undone">Letzte Einheit zurücknehmen</button>' : ''}</section><h3>Programm wechseln</h3>` : '') +
      `<div class="group">${PROG.filter(x => payDemo() || x.free).map(x => { const n = total(x), d = Math.min(doneN(x), n); return row(x.id, x.x, x.t, x.w ? `<span>${x.w} Wochen</span>, <span>${x.pw}× pro Woche</span>` : `${x.s[0].min} min`, locked(x) ? `Plus${LOCK}<span class="vh">gesperrt</span>` : d ? `${d} von ${n}` : ''); }).join('')}${row('frei', 'box', 'Freies Workout', 'Einzelne Übungen ohne Plan', '')}</div>` +
      (plus() ? '<div class="otile plusrow"><span class="grow"><b>Plus aktiv</b><small>In der Demo wird nichts abgerechnet.</small></span><button class="tinted small" data-act="unplus">Beenden</button></div>' : '');
  }

  // Pflichtangaben für ein Abo (Stand 12.12.2026, vor Veröffentlichung anwaltlich prüfen lassen):
  // Name, Laufzeit, Preis inkl. MwSt., automatische Verlängerung, Kündigung, Widerruf, Links zu Bedingungen und Datenschutz,
  // „Käufe wiederherstellen“ (App Store 3.1.2, Preisangabenverordnung, § 312j BGB Bestellbutton, §§ 355, 356 BGB Widerruf).
  function pay() {
    const pl = plan;
    const opt = (k, t, pr, sub) => `<button class="plan${pl === k ? ' sel' : ''}" data-plan="${k}" aria-pressed="${pl === k}"><span class="grow"><span class="exname">${t}</span><span class="pmeta">${sub}</span></span><span class="pprice">${pr}</span></button>`;
    return `<p class="labt">Trainiere nach Plan, Einheit für Einheit.</p>` +
      `<section class="otile"><div class="feat">` +
      `<div class="fi">Alle Programme, auch Reaktiv und Stabilität</div>` +
      `<div class="fi">Fortschritt je Programm</div><div class="fi">Später: Sprungübungen mit den Sensoren mitzählen</div></div>` +
      `<p class="pmeta">Die Messung deiner Sprünge bleibt ohne Abo.</p></section>` +
      opt('year', 'Jährlich', '29,99 €', '12 Monate · 2,50 € pro Monat') + opt('month', 'Monatlich', '4,99 €', '1 Monat') +
      `<div class="demobox">Demo: Es wird nichts gekauft und nichts abgerechnet. Preise sind Beispielpreise.</div>` +
      `<button class="wide" data-act="buy">Plus in der Demo freischalten</button>` +
      // 17.12.: je Abschnitt ein eigener Textknoten, sonst findet i18n-en.js die Übersetzung nicht
      `<div class="lsmall"><span>Preise inklusive Mehrwertsteuer. Das Abo verlängert sich automatisch um die gewählte Laufzeit, wenn du es nicht vor Ablauf kündigst.</span> ` +
      `<span>Abgerechnet und gekündigt wird über dein App-Store- oder Google-Play-Konto, jederzeit in dessen Abo-Einstellungen.</span> ` +
      `<span>Du hast ein Widerrufsrecht von 14 Tagen. Unter 18 brauchst du die Zustimmung deiner Eltern. Plus ist ein Trainingsplan und ersetzt keine ärztliche oder physiotherapeutische Beratung.</span></div>` +
      `<div class="paylinks"><button class="link" data-act="restore">Käufe wiederherstellen</button><button class="link" data-sub="subLegal">Datenschutz und Impressum</button></div>`;
  }

  function notes() {
    return `<section class="otile"><div class="feat lwarn">` +
      `<div class="fi">JumpersLab ist ein Trainingsplan. Es ist keine medizinische Beratung und kein Medizinprodukt.</div>` +
      `<div class="fi">Du trainierst auf eigene Verantwortung. Hast du Beschwerden, eine Verletzung oder eine Vorerkrankung, sprich vorher mit einer Ärztin, einem Arzt oder einer Physiotherapeutin.</div>` +
      `<div class="fi">Hör bei Schmerzen, Schwindel oder ungewohnter Atemnot sofort auf.</div>` +
      `<div class="fi">Wärm dich vor jeder Einheit auf. Trainiere mit Sportschuhen auf rutschfestem Boden und mit genug Platz.</div>` +
      `<div class="fi">Wie sich deine Sprünge entwickeln, hängt von vielen Dingen ab. Wir versprechen keine bestimmten Ergebnisse.</div>` +
      `<div class="fi">Unter 18: Sprich vorher mit deinen Eltern oder deinem Trainer.</div>` +
      `<div class="fi">Die Übungen sind allgemeine Beispiele. Sie sind nicht auf dich abgestimmt und nicht von Fachleuten geprüft.</div></div></section>`;
  }

  function onClick(e) {
    const t = e.target.closest('[data-prog],[data-unit],[data-ex],[data-check],[data-act],[data-plan],[data-run],[data-wo]'); if (!t) return;
    const d = t.dataset, p = prog(), sheet = !!t.closest('#progBody');
    if (d.wo) { W() && W().onAct(d.wo); return; }
    if (d.run) { if (!W() || !W().open(d.run, EX[d.run], { prog: p && p.id })) return; view = 'run'; }
    else if (d.ex) { const i = +d.ex; exAt = i === exAt && p ? null : i; hap('light'); return redraw(); }
    else if (d.check != null) { const L = p.s[unitAt(p)].ex, C = checked(p), k = L[exAt ?? L.findIndex(x => !C.includes(x))]; check(p, k, !!d.check); hap('light'); return redraw(); }
    else if (d.prog) { pick = d.prog; unit = exAt = null; }
    else if (d.unit) { unit = +d.unit; exAt = null; }
    else if (d.plan) { plan = d.plan; hap('light'); return labSheet('plus'); }
    else if (d.act === 'close') { W() && W().close(); view = 'home'; }
    else if (d.act === 'buy') { st.plus = true; save(); hap('success'); closeSheet(); }
    else if (d.act === 'unplus') { st.plus = false; save(); }
    else if (d.act === 'restore') { alert(plus() ? 'Plus ist schon aktiv (Demo).' : 'In der Demo gibt es keine Käufe zum Wiederherstellen.'); return; }
    else if (d.act === 'done') { if (st.ab) delete st.ab[abKey(p)]; (st.done[p.id] = st.done[p.id] || []).push(Date.now()); st.last = pick = p.id; unit = exAt = null; save(); hap('success'); }
    else if (d.act === 'undone') { if (st.ab) delete st.ab[abKey(p)]; st.done[p.id].pop(); st.last = pick = p.id; unit = exAt = null; save(); }
    else return;
    if (d.act !== 'done' && d.act !== 'buy') hap('light');
    if (sheet) closeSheet();
    Nav.go(render); if (d.prog || d.unit || d.act === 'done') window.scrollTo(0, 0);
  }

  // Inhalt der Blätter „JumpersLab Plus“ und „Hinweise“
  window.labSheet = k => { const el = $(k + 'Body'); el.innerHTML = k === 'plus' ? pay() : k === 'prog' ? programs() : notes(); };
  // Zurück-Taste: im Satz passiert nichts, sonst schließt sie das Workout. true = erledigt
  window.labBack = () => { if (view !== 'run') return false; if (W() && W().phase() === 'set') { hap('medium'); return true; } W() && W().close(); view = 'home'; Nav.go(render); return true; };
  window.renderLab = render;
  // Workout (workout.js): Anzeige neu bauen, Ergebnis speichern, nach „Fertig“ zurück
  window.renderLabWorkout = () => { if (view === 'run') render(); };
  window.labSaveWorkout = (w, ganz = true) => { (st.wo = st.wo || []).push(w); if (st.wo.length > 500) st.wo = st.wo.slice(-500); const p = ganz && PROG.find(x => x.id === w.ctx); if (p) check(p, w.ex, true); else save(); };   // alle Sätze gemacht: abgehakt
  window.labWorkoutClosed = () => { view = 'home'; Nav.go(render); };
  window.labWorkouts = () => (st.wo || []).slice();
  window.labNext = () => { const nx = nextUp(), v = full(nx.p), f = v && folge(nx.p);
    return v ? { title: f ? f.t : 'Freies Workout', sub: '', pic: move(f ? f.x : 'box'), full: v } : { title: nx.s.t, sub: `${nx.s.min} min`, pic: move(nx.s.ex.find(k => !WARM.includes(k))), full: v }; };
  window.labOpenNext = () => { if (view !== 'run') { pick = unit = exAt = null; } };
  document.addEventListener('DOMContentLoaded', () => { for (const id of ['labBody', 'labNav', 'plusBody', 'progBody']) $(id).addEventListener('click', onClick); });
})();
