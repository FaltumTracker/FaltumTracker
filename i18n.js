'use strict';
// v0.35 (13.12.2026): Sprache. Deutsch ist die Grundsprache, Englisch die erste weitere.
// Die App schreibt ihre Texte weiter auf Deutsch. Ist Englisch gewählt, übersetzt diese Datei jeden Text,
// der auf dem Bildschirm landet (Textknoten, aria-label, placeholder, title, alt, Dialoge, Canvas),
// über die Tabelle in i18n-en.js. So bleibt der übrige Code unverändert.
// Seit 21.12.2026 ist die App nur Deutsch (Max): Englisch war noch halb fertig. ENGLISCH = true holt die Wahl zurück, dann fehlt noch
// die Zeile „Sprache“ in den Einstellungen. Neue Texte weiter in i18n-en.js eintragen, die Swift-Tests prüfen das.
// Wahl: localStorage 'ft_lang' = 'auto' | 'de' | 'en'. Auto: Handy auf Deutsch -> Deutsch, sonst Englisch.
// Ein Text ohne Eintrag bleibt Deutsch. Fehlende Einträge findet scripts/i18n-check (siehe BESCHREIBUNG.txt).
const LANG_PREF = (() => { try { return localStorage.getItem('ft_lang') || 'auto'; } catch { return 'auto'; } })();
const ENGLISCH = false;
const LANG = !ENGLISCH ? 'de' : LANG_PREF === 'de' || LANG_PREF === 'en' ? LANG_PREF
  : (navigator.languages && navigator.languages[0] || navigator.language || 'de').toLowerCase().startsWith('de') ? 'de' : 'en';
const LOC = LANG === 'en' ? 'en-GB' : 'de-DE';
document.documentElement.lang = LANG;

const T = (() => {
  const EN = self.I18N_EN || { exact: {}, pat: [], words: {} };
  const exact = new Map(Object.entries(EN.exact));
  // Muster: {} steht für einen eingesetzten Wert. Im Englischen {0}, {1} … (Reihenfolge darf sich ändern).
  // {} ohne Trennzeichen (, ; | ·), damit ein Muster nicht über mehrere Listenteile greift. Am Ende des Musters
  // und als {*} darf der Wert alles enthalten.
  const pats = EN.pat.map(([de, en]) => {
    const lits = de.split(/\{\*?\}/), any = (de.match(/\{\*?\}/g) || []).map((m, i, a) => m === '{*}' || (i === a.length - 1 && de.endsWith(m)));
    const q = s => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    const re = new RegExp('^' + lits.map((s, i) => q(s) + (i < any.length ? (any[i] ? '(.*?)' : '([^,;|·]*?)') : '')).join('') + '$', 's');
    const key = lits.reduce((a, b) => b.length > a.length ? b : a, '');
    return { re, key, en, len: lits.join('').length };
  }).sort((a, b) => b.len - a.len);   // genaueres Muster zuerst
  const words = new Map(Object.entries(EN.words || {}));
  const one = s => {
    const v = exact.get(s); if (v != null) return v;
    for (const p of pats) {
      if (p.key && !s.includes(p.key)) continue;
      const m = p.re.exec(s);
      if (m) return p.en.replace(/\{(\d)\}/g, (_, i) => part(m[+i + 1] ?? ''));
    }
    return null;
  };
  // Text ohne eigenen Eintrag: in Sätze, dann an " | ", " · ", "; ", ": ", ", " zerlegen und die Teile einzeln übersetzen.
  const SEP = ['\n', ' | ', ' · ', '; ', ' , ', ': ', ', '];
  const deep = (s, k = -1) => {
    const v = one(s); if (v != null) return v;
    if (k < 0) {
      const ss = s.replace(/([.!?…]) (?=[A-ZÄÖÜ„"])/g, (m, c, i) => /(^|\s)(z\. ?B|u\. ?a|z|u|ca|bzw|Nr|d\. ?h)\.$/.test(s.slice(0, i + 1)) ? m : c + '\u0000').split('\u0000');
      if (ss.length > 1) { const r = ss.map(x => deep(x, 0)); return r.some(x => x != null) ? r.map((x, i) => x ?? ss[i]).join(' ') : null; }
      k = 0;
    }
    for (let i = k; i < SEP.length; i++) {
      if (!s.includes(SEP[i])) continue;
      const ps = s.split(SEP[i]), r = ps.map(x => { const t = x.replace(/^[·|,;:\s]+|[·|,;:\s]+$/g, ''); if (!t) return null; const y = deep(t, i + 1); return y == null ? null : x.replace(t, y); });
      return r.some(x => x != null) ? r.map((x, j) => x ?? ps[j]).join(SEP[i]) : deep(s, i + 1) ;
    }
    return null;
  };
  const part = s => { const t = s.trim(); if (!t) return s;
    const v = words.get(t) ?? deep(t); return v == null ? s : s.replace(t, v); };
  const tr = s => {
    if (LANG !== 'en' || s == null) return s;
    s = String(s);
    if (!/[A-Za-zÄÖÜäöüß]{2}/.test(s) && !exact.has(s.trim())) return s;   // nur Zahlen und Einheiten
    const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], core = s.trim();
    let v = deep(core);
    if (v == null) {   // Trennzeichen am Rand (z. B. „· Alle · frei“) abtrennen und nochmal versuchen
      const m = core.match(/^([·|,;:\s]*)(.*?)([·|,;:\s]*)$/s);
      if (m[2] && m[2] !== core) { const w = deep(m[2]); if (w != null) v = m[1] + w + m[3]; }
    }
    return v == null ? s : lead + v + tail;
  };
  tr.lines = s => LANG !== 'en' ? s : String(s).split('\n').map(tr).join('\n');
  tr.missing = new Set();
  return tr;
})();

if (LANG === 'en') {
  const ATTR = ['aria-label', 'placeholder', 'title', 'alt'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT']);
  const node = n => {
    if (n.nodeType === 3) {
      const p = n.parentNode; if (!p || SKIP.has(p.nodeName)) return;
      const d = n.data, t = T(d);
      if (t !== d) n.data = t; else if (self.I18N_LOG && /[äöüßÄÖÜ]|\b(der|die|das|und|mit|ein|nicht|noch|Sprünge?)\b/.test(d)) T.missing.add(d.trim());
    } else if (n.nodeType === 1) {
      for (const a of ATTR) if (n.hasAttribute(a)) { const v = n.getAttribute(a), t = T(v); if (t !== v) n.setAttribute(a, t); }
      if (SKIP.has(n.nodeName) && n.nodeName !== 'INPUT' && n.nodeName !== 'TEXTAREA') return;
      for (let c = n.firstChild; c; c = c.nextSibling) node(c);
    }
  };
  const mo = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') node(m.target);
      else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName), t = T(v); if (v != null && t !== v) m.target.setAttribute(m.attributeName, t); }
      else m.addedNodes.forEach(node);
    }
  });
  const start = () => { node(document.body); document.title = T(document.title);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  // Dialoge und Canvas (Teilen-Karte, Diagrammachsen)
  for (const k of ['alert', 'confirm']) { const f = self[k].bind(self); self[k] = m => f(T(m)); }
  { const f = self.prompt.bind(self); self.prompt = (m, d) => f(T(m), d); }
  const C = CanvasRenderingContext2D.prototype, ft = C.fillText, mt = C.measureText;
  C.fillText = function (t, ...a) { return ft.call(this, T(String(t)), ...a); };
  C.measureText = function (t) { return mt.call(this, T(String(t))); };
}
