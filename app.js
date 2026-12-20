'use strict';
const NATIVE = !!(window.FaltumNative && FaltumNative.isNative);
// Demo-Sensoren: im Browser immer, in der App nur in der Variante "Faltum Demo" (www/variant.js, scripts/variante.mjs)
const DEMO = !NATIVE || window.FALTUM_VARIANT === 'demo';


// ======================================================================
// Konstanten (müssen zur Firmware passen)
// ======================================================================
const SVC_UUID   = 'a1b20000-5c1d-4e8b-9f00-766f6c6c6579';
const JUMP_UUID  = 'a1b20001-5c1d-4e8b-9f00-766f6c6c6579';   // v1
const STATS_UUID = 'a1b20002-5c1d-4e8b-9f00-766f6c6c6579';
const EVENT_UUID = 'a1b20003-5c1d-4e8b-9f00-766f6c6c6579';   // v2
const CTRL_UUID  = 'a1b20004-5c1d-4e8b-9f00-766f6c6c6579';   // v2
const V1_DELAY_MS = 80;    // v1: so lange nach der Landung sendet die Firmware
const PAIR_MS     = 400;   // Landungen links/rechts höchstens so weit auseinander = ein beidbeiniger Sprung
const PAIR_OVERLAP_MS = 100;   // ... und beide Füße mindestens so lange gleichzeitig in der Luft (v0.38)
const G = 9.81;

const TYPES = ['Angriff', 'Block', 'Aufschlag', 'Andere'];   // Zuspiel kommt mit dem Armsensor
// Farben der Sprungarten kommen aus dem Farbschema (CSS-Variablen), Angriff = Akzent. Wird in applyTheme() neu gelesen.
const TYPE_COL = { Angriff: '#e9b45f', Block: '#8f877b', Aufschlag: '#8a9a7a', Andere: '#5c564e', '?': '#3a3631' };
function readTypeCols() {
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  Object.assign(TYPE_COL, { Angriff: v('--t-atk') || v('--acc2'), Block: v('--t-blk'), Aufschlag: v('--t-srv'), Andere: v('--t-oth'), '?': v('--t-unk') });
}
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const FAKE = '__fake';
const FEET_TXT = { L: 'links', R: 'rechts', B: 'beide', '?': '?' };

// Farbschemata nach den Gehäusefarben, die es gibt (wie auf der Website): Onyx, Kreide, Court.
// acc = Knöpfe, acc2 = Akzent für Auswahl, Bestwert und Angriff im Diagramm, tint = Schrift auf Textknöpfen
// (nur wenn acc auf dunklem Grund zu wenig Kontrast hat). Onyx nutzt das Amber der Website.
// Alte Profile mit Signal oder Volt bekommen Onyx.
const THEMES = {
  onyx:   { name: 'Onyx',   body: '#161514', logo: '#f7f1e8', acc: '#f7f1e8', ink: '#0b0a09', acc2: '#e9b45f', light: false },
  kreide: { name: 'Kreide', body: '#f1f0eb', logo: '#111111', acc: '#1a1714', ink: '#f7f1e8', acc2: '#9a6512', light: true },
  court:  { name: 'Court',  body: '#1f45b5', logo: '#ff8a1e', acc: '#3a63f0', ink: '#ffffff', acc2: '#ff8a1e', tint: '#7d97ff', light: false }
};

// Schritt (kompakt gespeichert): [zeit, seite(0=L,1=R,2=?), aufprall_g, schwung_ms, gyroX, gyroY, gyroZ, accX, accY, accZ, anschlag]
const S_T = 0, S_SIDE = 1, S_IMP = 2, S_SWING = 3, S_G = 4, S_A = 7, S_CLIP = 10;

// ======================================================================
// Kleine Helfer
// ======================================================================
const $ = id => document.getElementById(id);
const nf = (x, d = 1) => x == null || !isFinite(x) ? '–' : x.toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtTime = ms => new Date(ms).toLocaleTimeString(LOC);
const fmtDur = ms => { const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0'); };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); const i = b.length >> 1; return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2; };
const quantile = (a, q) => { const b = [...a].sort((x, y) => x - y); const p = (b.length - 1) * q; const i = Math.floor(p); return b[i] + (b[Math.min(i + 1, b.length - 1)] - b[i]) * (p - i); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// HTML nur schreiben, wenn es sich geändert hat. Die Sensoranzeigen werden jede Sekunde neu berechnet;
// ein Knopf, der dabei ersetzt wird, verschluckt ein Antippen, das gerade läuft.
const setHTML = (el, html) => { if (el && el._html !== html) { el._html = html; el.innerHTML = html; } };

const haptic = kind => FaltumNative.haptic && FaltumNative.haptic(kind);
// Zahlen in [data-n] von 0 hochzählen (Home, Zusammenfassung, Statistik). Am Ende steht wieder genau der alte Text.
function countUp(root) {
  if (!root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('[data-n]').forEach(e => {
    const to = +e.dataset.n, d = +(e.dataset.d || 0), fin = e.textContent, t0 = performance.now();
    if (!(to > 0)) return;
    const step = now => {
      const p = Math.min(1, (now - t0) / 750), v = to * (1 - (1 - p) ** 3);
      e.textContent = p < 1 ? (d ? nf(v, d) : String(Math.round(v))) : fin;
      if (p < 1) requestAnimationFrame(step);
    };
    e.textContent = d ? nf(0, d) : '0'; requestAnimationFrame(step);
  });
}

function toast(msg, ms = 3000) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.style.display = 'none', ms);
}
function loadLS(key, fb) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fb; } catch { return fb; } }
function saveLS(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

// ======================================================================
// Speicher (IndexedDB, weil Schrittdaten für localStorage zu groß werden)
// ======================================================================
let db = null;
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('vbtracker', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('sessions', { keyPath: 'id' }); d.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function idb(store, mode, fn) {
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode); const req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req ? req.result : undefined); tx.onerror = () => rej(tx.error);
  });
}
const dbPutSession = s => idb('sessions', 'readwrite', st => st.put(s));
const dbDelSession = id => idb('sessions', 'readwrite', st => st.delete(id));
const dbAllSessions = () => idb('sessions', 'readonly', st => st.getAll());
const dbSetKV = (k, v) => idb('kv', 'readwrite', st => v == null ? st.delete(k) : st.put(v, k));
const dbGetKV = k => idb('kv', 'readonly', st => st.get(k));

// ======================================================================
// Zustand
// ======================================================================
// Profile: jedes Profil hat eigene Trainings, Einstellungen, Erkennung und Farbschema
let profiles = loadLS('vb_profiles', []);
let profile = null;
let settings = { mass: 75, stepLen: 0.6, landDrop: 5 };   // zeigt auf das aktive Profil
let allSaved = [];                                          // Trainings aller Profile
const saveProfiles = () => saveLS('vb_profiles', profiles);
const curKey = () => 'current:' + (profile ? profile.id : 'none');
const sensors = new Map();
let session = null;         // laufendes Training
let viewed = null;          // angesehenes gespeichertes Training (null = live)
let saved = [];             // gespeicherte Trainings, neueste zuerst
let pending = null;         // wartender Einzelfuß-Sprung (Paarbildung)
let stepBuf = [];           // Schritte der letzten Sekunden, auch ohne laufendes Training
let calib = null;           // Schrittlängen-Messung
let wakeLock = null;
let dirty = false, lastSave = 0;
let trainCache = null;

const view = () => viewed || session;

// ======================================================================
// Bluetooth
// ======================================================================
function sideOf(name) {
  if (/-L\b/i.test(name)) return 'L';
  if (/-R\b/i.test(name)) return 'R';
  return '?';
}

function newSensor(key, name, demo) {
  const s = { key, name, side: sideOf(name), status: 'neu', demo, proto: 0, stats: null,
              lastT: null, offs: [], offset: 0, retry: 0, manual: false, device: null, ctrl: null,
              seen: new Set(), contigT: 0, needReplay: false, replaying: false, lastSyncNow: null, early: null,
              lastPkt: 0, syncTimes: [], rssi: null, seqSet: new Set(), seqContig: null, gapSeen: 0, recovered: 0 };
  s.onJumpV1 = e => onJumpV1(s, e.target.value);
  s.onEvent  = e => onEvent(s, e.target.value);
  s.onStats  = e => onStatsData(s, e.target.value);
  return s;
}

// Beim Start mit Sensoren verbinden, die schon einmal erlaubt wurden (ohne Antippen).
// Braucht navigator.bluetooth.getDevices(); in Chrome je nach Version hinter zwei Schaltern unter chrome://flags.
async function autoConnect() {
  const hint = $('autoHint');
  if (NATIVE && hint) hint.textContent = 'Die App verbindet sich beim Öffnen von selbst mit Sensoren, die schon einmal verbunden waren.';
  if (!navigator.bluetooth || !navigator.bluetooth.getDevices) { if (hint && navigator.bluetooth) hint.hidden = false; return; }
  let devs = [];
  try { devs = await navigator.bluetooth.getDevices(); } catch { return; }
  for (const device of devs) {
    if (!/^VB-/.test(device.name || '') || sensors.has(device.id)) continue;
    const s = newSensor(device.id, device.name, false);
    s.device = device;
    device.addEventListener('gattserverdisconnected', () => onDisconnect(s));
    sensors.set(s.key, s);
    s.status = 'suche';
    if (device.watchAdvertisements) {
      // erst verbinden, wenn der Sensor in Reichweite ist und funkt
      device.addEventListener('advertisementreceived', () => { if (s.status === 'suche') connectGatt(s); });
      try { await device.watchAdvertisements(); } catch { connectGatt(s); }
    } else connectGatt(s);
  }
  renderSensors();
}

// Bluetooth-Fehler auf Deutsch. Der Browser liefert englische Texte wie „GATT Server is disconnected“.
function btMsg(e) {
  const m = String(e && e.message || e || '');
  if (e && e.name === 'BtOff') return m;
  if (e && e.name === 'NotAllowedError') return 'Bluetooth ist für diese Seite nicht erlaubt. In den Website-Einstellungen des Browsers Bluetooth erlauben.';
  if (e && e.name === 'SecurityError') return 'Bluetooth geht nur über eine sichere Adresse (https).';
  if ((e && e.name === 'NetworkError') || /gatt|disconnect|connection/i.test(m)) return 'Verbindung zum Sensor abgebrochen. Sensor näher ans Handy halten und noch einmal verbinden.';
  if (/time ?out/i.test(m)) return 'Der Sensor antwortet nicht. Kurz schütteln, damit er aufwacht, und noch einmal verbinden.';
  return 'Bluetooth: ' + m;
}

async function connectNew() {
  if (NATIVE) return connectScan(false);
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'VB-' }, { services: [SVC_UUID] }],
      optionalServices: [SVC_UUID, 'battery_service']
    });
    let s = sensors.get(device.id);
    if (!s) {
      s = newSensor(device.id, device.name || 'Sensor', false);
      s.device = device;
      device.addEventListener('gattserverdisconnected', () => onDisconnect(s));
      sensors.set(s.key, s);
    }
    s.manual = false;
    await connectGatt(s);
  } catch (e) {
    if (e.name !== 'NotFoundError') toast(btMsg(e), 5000);
  }
}

// App: ein paar Sekunden suchen und alle gefundenen Sensoren verbinden (keine Auswahlliste nötig)
let scanBusy = false;
async function connectScan(quiet) {
  if (scanBusy) return;
  scanBusy = true; renderScanBtn();
  try {
    const found = await FaltumNative.scanSensors(quiet ? 8000 : 6000);
    let n = 0;
    for (const device of found) {
      let s = sensors.get(device.id);
      if (s && (s.status === 'verbunden' || s.status === 'verbinde')) continue;
      if (!s) {
        s = newSensor(device.id, device.name, false);
        s.device = device;
        device.addEventListener('gattserverdisconnected', () => onDisconnect(s));
        sensors.set(s.key, s);
      }
      s.manual = false; clearTimeout(s.retryTimer); n++;
      connectGatt(s);
    }
    if (!found.length && !quiet) { toast('Kein Sensor gefunden. Schüttel die Sensoren kurz, dann wachen sie auf.', 5000); $('cShake').hidden = false; }
  } catch (e) {
    if (!quiet) toast(btMsg(e), 5000);
  } finally { scanBusy = false; renderScanBtn(); }
}
function renderScanBtn() {
  if (!NATIVE) return;
  for (const id of ['btnConnect', 'lBtnConnect']) { const b = $(id); if (b) { b.disabled = scanBusy; b.textContent = scanBusy ? 'Suche Sensoren …' : 'Sensoren suchen'; } }
}

async function connectGatt(s) {
  s.status = 'verbinde'; renderSensors();
  try {
    const server = await s.device.gatt.connect();
    const svc = await server.getPrimaryService(SVC_UUID);
    let ev = null;
    try { ev = await svc.getCharacteristic(EVENT_UUID); } catch {}
    if (ev) {
      ev.addEventListener('characteristicvaluechanged', s.onEvent);
      await ev.startNotifications();
      s.proto = 2;
      try { s.ctrl = await svc.getCharacteristic(CTRL_UUID); } catch { s.ctrl = null; }
    } else {
      const jc = await svc.getCharacteristic(JUMP_UUID);
      jc.addEventListener('characteristicvaluechanged', s.onJumpV1);
      await jc.startNotifications();
      s.proto = 1;
    }
    try {
      const sc = await svc.getCharacteristic(STATS_UUID);
      sc.addEventListener('characteristicvaluechanged', s.onStats);
      await sc.startNotifications();
      onStatsData(s, await sc.readValue());
    } catch {}
    // Akku (Firmware ab v3.4): Standard-Batteriedienst. Fehlt er, wird einfach nichts angezeigt.
    try {
      const bs = await server.getPrimaryService('battery_service');
      const bl = await bs.getCharacteristic('battery_level');
      bl.addEventListener('characteristicvaluechanged', e => onBattLevel(s, e.target.value.getUint8(0)));
      await bl.startNotifications();
      onBattLevel(s, (await bl.readValue()).getUint8(0));
    } catch {}
    s.status = 'verbunden'; s.retry = 0; s.offs = []; btOff = false;
    s.needReplay = true; s.replaying = false; s.liveMax = 0; s.lastPkt = Date.now(); s.syncTimes = [];   // Firmware v3: nach dem ersten Zeitsignal Verpasstes abholen
    if (s.proto === 1) toast(s.name + ': alte Firmware, zählt keine Schritte', 5000);
  } catch (e) {
    s.status = 'getrennt';
    if (!s.manual) scheduleReconnect(s);
  }
  renderSensors();
}

function onDisconnect(s) {
  if (s.status === 'getrennt' || s.status === 'warte') return;
  s.status = 'getrennt'; s.replaying = false; s.calSent = false; renderSensors();
  if (!s.manual) scheduleReconnect(s);
}

// v0.32: Klappt das Neuverbinden mehrmals nicht, nachsehen, ob Bluetooth überhaupt an ist (dann sagt die
// Zeile im Training „Bluetooth ist aus“ statt „verbindet neu“). btOff wird beim nächsten Verbinden zurückgesetzt.
let btOff = false;
function scheduleReconnect(s) {
  clearTimeout(s.retryTimer);
  if (s.retry >= 2 && navigator.bluetooth && navigator.bluetooth.getAvailability)
    navigator.bluetooth.getAvailability().then(on => { if (btOff !== !on) { btOff = !on; renderSensors(); } }).catch(() => {});
  const wait = Math.min(10000, 1000 * 2 ** s.retry);
  s.retry++;
  s.status = 'warte'; renderSensors();
  s.retryTimer = setTimeout(() => { if (!s.manual) connectGatt(s); }, wait);
}

function disconnectSensor(s) {
  s.manual = true; clearTimeout(s.retryTimer); clearTimeout(s.demoTimer);
  if (s.device && s.device.gatt.connected) s.device.gatt.disconnect();
  sensors.delete(s.key); renderSensors();
}

async function resetSensor(s) {
  if (!s.ctrl) return;
  try { await s.ctrl.writeValue(new Uint8Array([1])); }
  catch (e) { toast(btMsg(e)); }
}

function onStatsData(s, dv) {
  if (dv.byteLength < 6) return;
  s.stats = { count: dv.getUint16(0, true), best: dv.getUint16(2, true) / 10 };
  renderSensors();
}

// Uhrenabgleich: Jedes v2-Paket enthält die Sensorzeit beim Senden. Der kleinste Abstand
// Handyzeit - Sensorzeit der letzten Pakete ist die beste Schätzung (geringste Funkverzögerung).
function syncClock(s, sendT) {
  s.offs.push(Date.now() - sendT);
  if (s.offs.length > 30) s.offs.shift();
  s.offset = Math.min(...s.offs);
  return sensorT => sensorT + s.offset;
}

// ---------- Firmware v3: Ereignisse mit eigener Sensorzeit, Puffer im Sensor ----------
function onEvent(s, dv) {
  if (dv.byteLength >= 2 && dv.getUint8(0) === 9) return onCalEvent(s, dv);   // Kalibrierung (v3.5)
  if (dv.byteLength < 5) return;
  const type = dv.getUint8(0);
  s.lastPkt = Date.now();
  if (type === 1 || type === 2) return onEventV2(s, dv);
  if (type === 7) {
    s.syncTimes.push(Date.now()); while (s.syncTimes.length > 20) s.syncTimes.shift();
    if (dv.byteLength >= 8) { const r = dv.getInt8(7); s.rssi = r < 0 ? r : null; }
    if (dv.byteLength >= 12) onBattSync(s, dv.getUint8(8), dv.getUint8(9), dv.getUint16(10, true));
    if (dv.byteLength >= 19) {                                  // v3.5: Lage beim letzten Stillstehen
      s.calCap = true;
      const f = dv.getUint8(18);
      if (f & 2) s.restU = [dv.getInt16(12, true) / 10000, dv.getInt16(14, true) / 10000, dv.getInt16(16, true) / 10000];
      calRestore(s);
    }
    return onSync(s, dv.getUint32(1, true), dv.byteLength >= 7 ? dv.getUint16(5, true) : null);
  }
  if (type === 10) { if (window.FaltumWorkout) FaltumWorkout.frame(s, dv); return; }   // v0.36: Workout-Strom (Firmware v3.6), nur live
  if (!s.offs.length) { (s.early ||= []).push(dv); return; }   // erst Zeitsignal abwarten
  const evT = dv.getUint32(1, true);
  if (type === 8) return onReplayEnd(s, evT);
  const flags = dv.getUint8(dv.byteLength - 1), replay = !!(flags & 0x80);
  const key = type + ':' + evT;
  // laufende Nummer (ab Firmware v3.1): Schritt 15 Byte, Sprung 16 Byte, Nummer vor dem Flag-Byte
  if ((type === 5 && dv.byteLength >= 15) || (type === 6 && dv.byteLength >= 16)) noteSeq(s, dv.getUint16(dv.byteLength - 3, true));
  if (s.seen.has(key)) return;                                 // schon da (live oder früher nachgeliefert)
  s.seen.add(key);
  if (replay) { s.contigT = Math.max(s.contigT, evT); s.replayN++; }
  else if (s.replaying || s.needReplay) s.liveMax = Math.max(s.liveMax || 0, evT);   // Live-Ereignis vor/während dem Nachladen: Lücke davor bleibt offen
  else s.contigT = Math.max(s.contigT, evT);
  const at = Math.round(evT + s.offset + (s.side === 'R' ? (settings.syncBias || 0) : 0));
  if (type === 5 && dv.byteLength >= 13) {
    addStep([at, s.side === 'L' ? 0 : s.side === 'R' ? 1 : 2,
             dv.getUint16(5, true) / 100, dv.getUint16(7, true),
             dv.getUint8(9) * 10, dv.getUint8(10) * 10, dv.getUint8(11) * 10, 0, 0, 0, flags & 1]);
  } else if (type === 6 && dv.byteLength >= 14) {
    if (session && at < session.start - 5000) return;
    const ev = { sensor: s.name, side: s.side, at, flight: dv.getUint16(5, true), h: dv.getUint16(7, true) / 10,
                 peak: dv.getUint16(9, true) / 100, contact: dv.getUint16(11, true), clipped: !!(flags & 1), v2: true };
    if (replay) commitSingle(ev); else footEvent(ev);
  }
}

// ======================================================================
// Akku: Prozent aus dem Batteriedienst 0x180F, Lade-Flag und Spannung aus dem Zeitsignal (v3.4).
// Der letzte bekannte Stand jedes Sensors wird gemerkt, damit er auch ohne Verbindung sichtbar bleibt.
// ======================================================================
let battStore = loadLS('vb_batt', {});              // { 'VB-Schuh-L': { pct, chg, mv, at } }
const battKey = s => (s.demo ? 'demo:' : '') + s.name;   // Demo-Werte nicht als echte Sensorwerte merken
function battSave(s, patch) {
  const k = battKey(s);
  const b = battStore[k] = Object.assign(battStore[k] || {}, patch, { at: Date.now() });
  s.batt = b;
  if (!s.demo) { clearTimeout(battSave.t); battSave.t = setTimeout(() => saveLS('vb_batt', Object.fromEntries(Object.entries(battStore).filter(([k]) => !k.startsWith('demo:')))), 500); }
  battCheckWarn(s);
}
function onBattLevel(s, pct) {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) return;   // unplausible Werte vom Sensor verwerfen
  s.hasBatt = true;
  battSave(s, { pct });
  renderSensors();
}
function onBattSync(s, flags, pct, mv) {
  s.hasBatt = true;
  const patch = { chg: !!(flags & 1) };
  if ((flags & 2) && (pct > 100 || mv < 2500 || mv > 4500)) flags &= ~2;   // unplausible Akkuwerte nicht übernehmen
  if (flags & 2) { patch.pct = pct; patch.mv = mv; }
  const prev = Object.assign({}, battStore[battKey(s)]);
  battSave(s, patch);
  if (s.demo) return;
  // Verlauf der Spannung für den Akkutest (neuer Wert kommt etwa einmal pro Minute)
  if ((flags & 2) && mv && (mv !== prev.mv || Date.now() - (prev.logAt || 0) > 55000)) {
    battStore[battKey(s)].logAt = Date.now();
    const key = 'vb_battlog_' + s.name, log = loadLS(key, []);
    log.push([Date.now(), mv, pct, flags & 1]);
    while (log.length > 3000) log.shift();         // reicht für gut 2 Tage Laufzeit
    saveLS(key, log);
  }
}
// Akkustand einer Seite: vom verbundenen Sensor oder der zuletzt gemerkte Wert
function battOf(side) {
  const s = sensorFor(side);
  const b = battStore[s ? battKey(s) : 'VB-Schuh-' + side];
  if (!b || b.pct == null && !b.chg) return null;
  const live = !!(s && s.hasBatt && linkState(s).cls === 'on');
  return { pct: b.pct, chg: !!b.chg && live, at: b.at, live, mv: b.mv };
}
const battLevel = p => p == null ? 'ok' : p < 10 ? 'crit' : p < 20 ? 'low' : 'ok';
function battIcon(b) {
  const p = b.pct ?? 0, w = Math.max(1.5, Math.round(16 * p / 100 * 10) / 10);
  const col = b.chg ? 'var(--ok)' : battLevel(b.pct) === 'crit' ? 'var(--bad)' : battLevel(b.pct) === 'low' ? 'var(--orange)' : 'currentColor';
  return `<svg class="batt" viewBox="0 0 25 12" aria-hidden="true"><rect x=".75" y=".75" width="20.5" height="10.5" rx="3" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5"/>` +
    `<rect x="22.6" y="4" width="1.6" height="4" rx=".8" fill="currentColor" fill-opacity=".45"/>` +
    (b.chg ? `<path d="M12.2 1.8 7.6 6.6h3.1l-1.4 3.6 4.6-4.8h-3.1z" fill="currentColor"/>` : `<rect x="2.5" y="2.5" width="${w}" height="7" rx="1.5" fill="${col}"/>`) + `</svg>`;
}
function battText(b) { return b.chg ? 'lädt' : b.pct + ' %'; }
function agoText(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} min` : m < 1440 ? `vor ${Math.round(m / 60)} h` : Math.round(m / 1440) === 1 ? 'vor 1 Tag' : `vor ${Math.round(m / 1440)} Tagen`;
}
function battHtml(side, long = false) {
  const b = battOf(side);
  if (!b) return '';
  const cls = 'battw' + (b.live ? '' : ' stale') + (b.chg ? '' : ' ' + battLevel(b.pct));
  return `<span class="${cls}" aria-label="Akku ${b.chg ? 'lädt' : b.pct + ' %'}">${battIcon(b)}${b.chg ? '' : esc(b.pct + ' %')}` +
    (long && !b.live ? ` · ${agoText(b.at)}` : '') + `</span>`;
}
// Warnung beim Unterschreiten von 10 % einmal als Meldung, sonst als Hinweis im Training
const battWarned = {};
function battCheckWarn(s) {
  const b = s.batt; if (!b || b.chg || b.pct == null) return;
  if (b.pct < 10 && !battWarned[s.name]) { battWarned[s.name] = true; toast(`Akku ${s.side === 'L' ? 'links' : 'rechts'} fast leer (${b.pct} %). Bald aufladen.`, 5000); }
  if (b.pct >= 15) battWarned[s.name] = false;
}
function renderBattWarn() {
  const out = [];
  for (const side of ['L', 'R']) {
    const b = battOf(side);
    if (!b || b.chg || b.pct == null || b.pct >= 20) continue;
    if (!b.live && Date.now() - b.at > 30 * 60000) continue;   // alte Werte nicht anmahnen
    out.push({ side, pct: b.pct, crit: b.pct < 10 });
  }
  const side = o => o.side === 'L' ? 'links' : 'rechts';
  const html = out.map(o => o.crit
    ? `<div class="warn">Akku ${side(o)} fast leer (${o.pct} %). Bald aufladen, sonst hört der Sensor mitten im Training auf zu messen.</div>`
    : `<div class="battnote">${battIcon({ pct: o.pct })} Akku ${side(o)} fast leer (${o.pct} %)</div>`).join('');
  // Home und Training: immer nur eine kurze Zeile, damit Home nicht scrollt. „Bald aufladen“ sagen die Meldung unter 10 % und die Sensoren
  let short = !out.length ? '' : `<div class="battnote">${battIcon({ pct: Math.min(...out.map(o => o.pct)) })} Akku ` +
    (out.length === 1 ? `${side(out[0])} fast leer (${out[0].pct} %)` : `fast leer: L ${out[0].pct} %, R ${out[1].pct} %`) + '</div>';
  // v0.32: Im laufenden Training sagen, wenn ein Sensor weg ist (Apple HIG „Workouts“: erklären, wenn
  // Sensordaten fehlen). Nur für Sensoren, die verbunden waren; die App verbindet von selbst neu.
  if (session && !viewed) {
    // nur echte Trennung (Status), nicht schon nach 3 s Funkstille: die trennt der Wächter nach 8 s ohnehin
    const lost = ['L', 'R'].filter(x => { const s = sensorFor(x); return s && !s.demo && !s.manual && s.status !== 'verbunden'; });
    if (lost.length) short = `<div class="battnote lost" role="status">${lost.length === 2 ? 'Beide Sensoren' : 'Sensor ' + (lost[0] === 'L' ? 'links' : 'rechts')} ohne Verbindung. ${btOff ? 'Bluetooth ist aus. Schalte es ein, dann verbindet die App neu.' : 'Die App verbindet neu …'}</div>` + short;
  }
  if (viewed) short = '';   // gespeichertes Training: Akku von heute gehört nicht dazu
  for (const [id, h] of [['battWarn', short], ['cBattWarn', html]]) { const el = $(id); if (el && el.innerHTML !== h) el.innerHTML = h; }
}
function exportBattLog() {
  const lines = ['zeit;sensor;spannung_mv;prozent;laedt'];
  for (const name of ['VB-Schuh-L', 'VB-Schuh-R', ...Object.keys(battStore)].filter((v, i, a) => a.indexOf(v) === i && !v.startsWith('demo:')))
    for (const [t, mv, pct, chg] of loadLS('vb_battlog_' + name, [])) lines.push([new Date(t).toISOString(), name, mv, pct, chg ? 'ja' : 'nein'].join(';'));
  if (lines.length < 2) { toast('Noch keine Akkuwerte aufgezeichnet (ab Firmware v3.4).'); return; }
  download('akku-verlauf.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
}

function noteSeq(s, seq) {
  if (!seq) return;
  s.seqSet.add(seq);
  if (s.seqContig == null) s.seqContig = seq;
  while (s.seqSet.has(s.seqContig + 1)) s.seqContig++;
  if (s.seqSet.size > 20000) s.seqSet = new Set([...s.seqSet].filter(x => x > s.seqContig - 100));
}

function onSync(s, now, lastSeq) {
  if (s.lastSyncNow != null && now + 2000 < s.lastSyncNow) {   // Sensoruhr ist zurückgesprungen: Sensor wurde neu gestartet
    s.offs = []; s.contigT = 0; s.seen.clear(); s.seqSet.clear(); s.seqContig = null;
  }
  // Lücke in den laufenden Nummern, obwohl die Verbindung steht (einzelne Meldung bei schwachem Signal verloren)?
  // Erst nachfordern, wenn sie bei zwei Zeitsignalen hintereinander noch offen ist.
  if (lastSeq && s.seqContig != null && lastSeq > s.seqContig && !s.replaying && !s.needReplay && session && s.ctrl) {
    if (++s.gapSeen >= 2) { s.gapSeen = 0; requestSeqReplay(s, s.seqContig + 1); }
  } else s.gapSeen = 0;
  s.lastSyncNow = now; s.proto = 3;
  syncClock(s, now);
  if (s.early) { const e = s.early; s.early = null; e.forEach(d => onEvent(s, d)); }
  if (s.needReplay) {
    s.needReplay = false;
    if (session) {
      const fromSession = Math.max(0, Math.round(session.start - s.offset) - 5000);
      requestReplay(s, s.contigT ? Math.max(s.contigT + 1, fromSession) : fromSession);
    } else s.contigT = Math.max(s.contigT, now, s.liveMax || 0);   // ohne Training nichts Altes holen
    renderSensors();
  }
}

async function requestSeqReplay(s, fromSeq) {
  s.replaying = true; s.replayN = 0; s.replayFromAt = Date.now() - 120000; s.replayStart = Date.now();
  const b = new Uint8Array(3); b[0] = 4;
  new DataView(b.buffer).setUint16(1, fromSeq, true);
  try { await s.ctrl.writeValue(b); } catch { s.replaying = false; }
  renderSensors();
}

async function requestReplay(s, fromT) {
  if (!s.ctrl) return;
  s.replaying = true; s.replayN = 0; s.replayFromAt = fromT + s.offset; s.replayStart = Date.now();
  const b = new Uint8Array(5); b[0] = 2;
  new DataView(b.buffer).setUint32(1, fromT, true);
  try { await s.ctrl.writeValue(b); } catch { s.replaying = false; s.needReplay = true; }
  renderSensors();
}

function onReplayEnd(s, endT) {
  s.replaying = false;
  s.contigT = Math.max(s.contigT, endT, s.liveMax || 0);
  if (s.replayN) s.recovered = (s.recovered || 0) + s.replayN;
  if (session && s.replayN) {
    // Sprünge im nachgeladenen Zeitraum neu auswerten: ihre Anlaufschritte können erst jetzt vollständig sein
    for (const j of session.jumps) if (j.at >= s.replayFromAt - 3000) {
      j.app = (j.v2 || session.v2) ? analyzeApproach(session.steps, j.to) : null;
      if (!j.label) j.pred = classify(j);
      checkSingle(j);
    }
    markDirty(true);
  }
  renderSensors(); renderAll();
}
const anyReplaying = () => [...sensors.values()].some(s => s.replaying);

// ---------- Firmware v2 ----------
function onEventV2(s, dv) {
  const type = dv.getUint8(0), sendT = dv.getUint32(1, true);
  const toPhone = syncClock(s, sendT);
  if (type === 1 && dv.byteLength >= 18) {
    const at = Math.round(toPhone(sendT - dv.getUint16(5, true)));
    addStep([at, s.side === 'L' ? 0 : s.side === 'R' ? 1 : 2,
             dv.getUint16(7, true) / 100, dv.getUint16(9, true),
             dv.getUint8(11) * 10, dv.getUint8(12) * 10, dv.getUint8(13) * 10,
             dv.getUint8(14) / 16, dv.getUint8(15) / 16, dv.getUint8(16) / 16,
             dv.getUint8(17) & 1]);
  } else if (type === 2 && dv.byteLength >= 16) {
    const tLand = sendT - dv.getUint16(5, true);
    if (tLand === s.lastT) return;
    s.lastT = tLand;
    footEvent({ sensor: s.name, side: s.side, at: Math.round(toPhone(tLand)),
                flight: dv.getUint16(7, true), h: dv.getUint16(9, true) / 10,
                peak: dv.getUint16(11, true) / 100, contact: dv.getUint16(13, true),
                clipped: !!(dv.getUint8(15) & 1), v2: true });
  }
}

function onJumpV1(s, dv) {
  if (dv.byteLength < 10) return;
  const t = dv.getUint32(0, true);
  if (t === s.lastT) return;
  s.lastT = t;
  footEvent({ sensor: s.name, side: s.side, at: Date.now() - V1_DELAY_MS,
              flight: dv.getUint16(4, true), h: dv.getUint16(6, true) / 10,
              peak: dv.getUint16(8, true) / 100, contact: 0, clipped: false, v2: false });
}

// ======================================================================
// Schritte und Sprünge
// ======================================================================
// in eine nach Zeit sortierte Liste einfügen (nachgelieferte Ereignisse sind älter)
function insertSorted(arr, item, key) {
  const t = key(item);
  if (!arr.length || key(arr[arr.length - 1]) <= t) { arr.push(item); return; }
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (key(arr[mid]) <= t) lo = mid + 1; else hi = mid; }
  arr.splice(lo, 0, item);
}

function addStep(st) {
  const cut = Date.now() - 10000;
  if (st[S_T] >= cut) {
    insertSorted(stepBuf, st, x => x[S_T]);
    while (stepBuf.length && stepBuf[0][S_T] < cut) stepBuf.shift();
  }
  if (session && st[S_T] >= session.start - 5000 && !inPause(session, st[S_T])) { insertSorted(session.steps, st, x => x[S_T]); session.v2 = true; markDirty(); }
  syncTestStep(st);
  if (window.FaltumWorkout) FaltumWorkout.takeStep(st);      // v0.36: Belastung im Workout
  if (calib) { calib.count++; calib.sides.add(st[S_SIDE]); $('btnCalib').textContent = `Fertig (${calib.count} Schritte)`; }
}

// v0.38: Zwei Meldungen gehören zu einem Sprung, wenn sie von verschiedenen Schuhen kommen, die Landungen
// höchstens PAIR_MS auseinander liegen und beide Flugphasen sich um mindestens PAIR_OVERLAP_MS überschneiden.
// Bis v0.37 zählte nur der Landeabstand (250 ms). Am 08.12. landete ein Angriff mit 339 ms Versatz,
// daraus wurden zwei Einzelfuß-Sprünge, einer davon mit fast 1 m Höhe.
function pairable(a, b) {
  if (a.sensor === b.sensor || Math.abs(a.at - b.at) > PAIR_MS) return false;
  const overlap = Math.min(a.at, b.at) - Math.max(a.at - a.flight, b.at - b.flight);
  return overlap >= PAIR_OVERLAP_MS;
}

function footEvent(ev) {
  if (pending && pairable(pending.ev, ev)) {
    clearTimeout(pending.timer);
    const a = pending.ev; pending = null;
    commitJump(buildPair(a, ev));
    return;
  }
  if (pending) { clearTimeout(pending.timer); commitSingle(pending.ev); }
  // etwas länger warten als PAIR_MS, weil die zweite Meldung per Funk später ankommen kann
  pending = { ev, timer: setTimeout(() => { const p = pending; pending = null; commitSingle(p.ev); }, PAIR_MS + 150) };
}

function buildPair(a, ev) {
  const L = a.side === 'L' ? a : ev, R = a.side === 'L' ? ev : a;
  const cs = [a.contact, ev.contact].filter(c => c > 0);
  // Der Fuß, der zuletzt aufsetzt, hat den kürzeren Kontakt und macht den eigentlichen Absprung.
  const toL = L.at - L.flight, toR = R.at - R.flight;
  return { at: Math.min(a.at, ev.at), feet: 'B', h: (a.h + ev.h) / 2, toL, toR,
           flight: Math.round((a.flight + ev.flight) / 2), peak: Math.max(a.peak, ev.peak),
           hL: L.h, hR: R.h, peakL: L.peak, peakR: R.peak,
           contact: cs.length ? Math.min(...cs) : 0, contactL: L.contact || null, contactR: R.contact || null,
           clipped: a.clipped || ev.clipped, v2: a.v2 || ev.v2, sensors: [a.sensor, ev.sensor] };
}

function commitSingle(ev) {
  // Gibt es schon einen Einzelfuß-Sprung vom anderen Schuh zur selben Zeit? Dann zusammenführen.
  // (passiert, wenn ein Schuh live gemeldet hat und der andere erst nachliefert)
  if (session) {
    for (let i = session.jumps.length - 1; i >= 0; i--) {
      const j = session.jumps[i];
      if (j.at < ev.at - PAIR_MS - 2000) break;
      if (j.sensors && j.sensors.length === 1 && j.sensors[0] !== ev.sensor && (j.feet === 'L' || j.feet === 'R')
          && j.feet !== ev.side && pairable({ sensor: j.sensors[0], at: j.at, flight: j.flight }, ev)) { mergeInto(j, ev); return; }
    }
  }
  const j = commitJump({ at: ev.at, feet: ev.side, h: ev.h, flight: ev.flight, peak: ev.peak,
               hL: ev.side === 'L' ? ev.h : null, hR: ev.side === 'R' ? ev.h : null,
               peakL: ev.side === 'L' ? ev.peak : null, peakR: ev.side === 'R' ? ev.peak : null,
               contact: ev.contact, clipped: ev.clipped, v2: ev.v2, sensors: [ev.sensor] });
  // Die Landung des anderen Fußes kann noch unterwegs sein: kurz warten, dann prüfen.
  if (j && !anyReplaying()) setTimeout(() => { if (checkSingle(j)) { markDirty(true); renderAll(); } }, 900);
}

// ---------- Einbeiniger Sprung oder nur ein Bein angehoben? ----------
// Bei einem echten Sprung ist der ganze Körper in der Luft: Der andere Fuß berührt während der
// Flugphase den Boden nicht und kommt um die Landung herum ebenfalls auf. Hebt man nur ein Bein,
// steht der andere Fuß die ganze Zeit (keine Landung) oder macht währenddessen einen Schritt.
// Geprüft wird nur, wenn der andere Schuh im Training überhaupt Daten liefert.
const OTHER_CODE = { L: 1, R: 0 };
function checkSingle(j) {
  if (!session || !j || !session.jumps.includes(j)) return false;
  if (j.feet !== 'L' && j.feet !== 'R') return false;
  if (j.manual) return false;                         // von Hand markiert: nichts überschreiben
  const oc = OTHER_CODE[j.feet], otherFeet = j.feet === 'L' ? 'R' : 'L';
  const S = session.steps;
  const active = S.some(s => s[S_SIDE] === oc && Math.abs(s[S_T] - j.at) < 30000)
              || session.jumps.some(o => o !== j && (o.feet === 'B' || o.feet === otherFeet) && Math.abs(o.at - j.at) < 30000);
  let bad = false;
  if (active) {
    const to = j.at - j.flight;
    const during = S.some(s => s[S_SIDE] === oc && s[S_T] > to + 50 && s[S_T] < j.at - 50);
    const landed = S.some(s => s[S_SIDE] === oc && s[S_T] >= j.at - 200 && s[S_T] <= j.at + PAIR_MS);
    bad = during || !landed;
  }
  const before = !!j.autoFake;
  if (bad) { j.fake = true; j.autoFake = true; }
  else if (j.autoFake) { j.fake = false; j.autoFake = false; }
  return before !== !!j.autoFake;
}

function mergeInto(j, ev) {
  const a = { sensor: j.sensors[0], side: j.feet, at: j.at, flight: j.flight, h: j.hRaw ?? j.h,
              peak: j.peak, contact: j.contact, clipped: j.clipped, v2: j.v2 };
  Object.assign(j, buildPair(a, ev), { hRaw: null, hLRaw: null, hRRaw: null });
  if (j.autoFake) { j.fake = false; j.autoFake = false; }   // beide Füße waren in der Luft
  correctHeight(j);
  j.to = j.at - j.flight;
  j.app = (j.v2 || session.v2) ? analyzeApproach(session.steps, j.to) : null;
  if (!j.label) j.pred = classify(j);
  session.jumps.sort((x, y) => x.at - y.at);
  markDirty(true);
  if (!viewed && !anyReplaying()) renderAll();
}

// ---------- Stemmschritt: wie weit setzen die zwei Füße vor dem Absprung nacheinander auf? ----------
// Beim Angriff setzt erst der eine Fuß auf, der andere einen Tick später (Stemmschritt).
// Beim Block stehen oder landen beide Füße fast gleichzeitig.
// Aufsetzen = Absprung minus Kontaktzeit. Die Kontaktzeit misst jeder Sensor mit seiner eigenen Uhr,
// nur der Unterschied der Absprungzeiten hängt vom Uhrenabgleich zwischen den Schuhen ab.
// Ergebnis in ms: positiv = rechts hat später aufgesetzt, negativ = links später, null = unbekannt.
function plantGapOf(j) {
  if (j.feet === 'B' && j.contactL > 0 && j.contactR > 0) {
    const toL = j.toL ?? j.to, toR = j.toR ?? j.to;
    return Math.round((toR - j.contactR) - (toL - j.contactL));
  }
  return j.app && j.app.stepGapLR != null ? j.app.stepGapLR : null;
}
const STAGGER_MS = 60;     // ab diesem Abstand zählt es als Stemmschritt (Startwert, wird mit Markierungen gelernt)

// ---------- Höhe korrigieren: Landung mit leicht gebeugten Beinen ----------
// Landet der Körperschwerpunkt um d tiefer, als er beim Absprung war, ist die Flugzeit
//   t = sqrt(2h/g) + sqrt(2(h+d)/g).
// Nach h aufgelöst (q = t / sqrt(2/g), u = sqrt(h)):  u = (q² − d) / (2q)
function heightFromFlight(flightMs) {
  const q = (flightMs / 1000) / Math.sqrt(2 / G), d = (settings.landDrop || 0) / 100;
  const u = (q * q - d) / (2 * q);
  return u > 0 ? u * u * 100 : 0;          // cm
}
function correctHeight(j) {
  if (j.hRaw == null) { j.hRaw = j.h; j.hLRaw = j.hL; j.hRRaw = j.hR; }   // Sensorwerte aufheben
  const h = heightFromFlight(j.flight), off = j.hRaw - h;
  j.h = h;
  j.hL = j.hLRaw != null ? Math.max(0, j.hLRaw - off) : null;
  j.hR = j.hRRaw != null ? Math.max(0, j.hRRaw - off) : null;
}
const v0Of = j => Math.sqrt(2 * G * j.h / 100);
const rsiOf = j => j.contact >= 50 && j.contact <= 1000 ? (j.h / 100) / (j.contact / 1000) : null;   // Höhe [m] / Kontaktzeit [s]   // Absprunggeschwindigkeit aus der korrigierten Höhe

async function recorrectAll() {
  for (const ses of [...saved, session].filter(Boolean)) {
    ses.jumps.forEach(correctHeight);
    if (ses !== session) await dbPutSession(ses);
  }
  if (session) markDirty(true);
  renderAll();
}

function commitJump(j) {
  correctHeight(j);
  // v0.36: Während eines Workouts im JumpersLab zählt der Sprung dort und startet kein Volleyball-Training
  if (!session && window.FaltumWorkout && FaltumWorkout.takeJump(j)) return null;
  if (!session) {
    if (askRestart) { offerRestart(j); return j; }   // nach "Training beenden" nicht sofort neu starten
    startSession(true);
  }
  if (inPause(session, j.at)) return null;   // in der Pause gesprungen: zählt nicht
  j.to = j.at - j.flight;                  // Zeitpunkt des Absprungs
  j.app = (j.v2 || session.v2) ? analyzeApproach(session.steps, j.to) : null;
  j.label = null;
  j.pred = classify(j);
  insertSorted(session.jumps, j, x => x.at);
  markDirty(true);
  if (anyReplaying()) return j;              // beim Nachladen erst am Ende neu zeichnen
  if (!viewed) renderAll(true);
  if (learnOpen) { renderLearn(); haptic('medium'); }
  return j;
}

// ---------- Anlauf: Schritte vor dem Absprung rückwärts verfolgen ----------
function analyzeApproach(steps, to) {
  const cand = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const t = steps[i][S_T];
    if (t < to - 4000) break;
    if (t <= to + 40) cand.push(steps[i]);
  }
  cand.sort((a, b) => a[S_T] - b[S_T]);
  const chain = [];
  let tPrev = to;
  for (let i = cand.length - 1; i >= 0; i--) {
    const gap = tPrev - cand[i][S_T];
    if (gap > (chain.length ? 900 : 700)) break;   // längere Pause = gehört nicht mehr zum Anlauf
    if (to - cand[i][S_T] > 2500) break;            // ein Anlauf dauert nicht länger als 2,5 s
    chain.unshift(cand[i]); tPrev = cand[i][S_T];
  }
  const n = chain.length;
  // Ruhe vor dem Anlauf: Abstand zum letzten Bodenkontakt davor (vor dem Aufschlag steht man meist ein paar Sekunden still)
  const startT = n ? chain[0][S_T] : to;
  let prevT = null;
  for (let i = steps.length - 1; i >= 0; i--) {
    const t = steps[i][S_T];
    if (t < startT - 30000) break;
    if (t < startT - 5 && (prevT == null || t > prevT)) prevT = t;
  }
  const rest = prevT == null ? 30000 : startT - prevT;
  const gaps = [];
  for (let i = 1; i < n; i++) gaps.push(chain[i][S_T] - chain[i - 1][S_T]);
  const lats = [], latsPre = [], rots = [];
  chain.forEach((st, i) => {
    const g = [st[S_G], st[S_G + 1], st[S_G + 2]], sum = g[0] + g[1] + g[2];
    if (sum < 100) return;                          // kaum Bewegung -> keine Aussage
    const l = 1 - g[pitchAxis(steps, st[S_SIDE])] / sum;
    lats.push(l); rots.push(sum);
    if (i < n - 2) latsPre.push(l);                 // die letzten zwei sind der Stemmschritt, da dreht der Fuß ein
  });
  // letztes Aufsetzen je Fuß kurz vor dem Absprung (Ersatz, wenn die Sprungmeldung keine Kontaktzeit hat)
  let lastL = null, lastR = null;
  for (const st of chain) { if (to - st[S_T] > 700) continue; if (st[S_SIDE] === 0) lastL = st[S_T]; else if (st[S_SIDE] === 1) lastR = st[S_T]; }
  return { n, gaps, lastGap: gaps.length ? gaps[gaps.length - 1] : null, meanGap: gaps.length ? mean(gaps) : null,
           dur: n ? to - chain[0][S_T] : 0, rest, lat: lats.length ? mean(lats) : null, rot: rots.length ? mean(rots) : null,
           latPre: latsPre.length ? mean(latsPre) : null,
           stepGapLR: lastL != null && lastR != null ? Math.round(lastR - lastL) : null };
}

// Die Achse, um die sich der Fuß beim normalen Vorwärtsschritt am stärksten dreht (Abrollen).
// Wird aus allen Schritten des Trainings geschätzt, damit die Einbaulage egal ist.
const pitchCache = new Map();
function pitchAxis(steps, side) {
  const key = side + ':' + Math.floor(steps.length / 50);
  if (pitchCache.has(key)) return pitchCache.get(key);
  const sel = steps.filter(s => s[S_SIDE] === side && s[S_G] + s[S_G + 1] + s[S_G + 2] > 150).slice(-400);
  let ax = 1;
  if (sel.length >= 5) {
    const m = [0, 1, 2].map(i => median(sel.map(s => s[S_G + i])));
    ax = m.indexOf(Math.max(...m));
  }
  pitchCache.set(key, ax);
  return ax;
}

// ======================================================================
// Sprungart erkennen: erst Regeln, dann aus eigenen Markierungen lernen (k nächste Nachbarn)
// ======================================================================
function features(j) {
  const a = j.app;
  if (!a) return null;
  const pg = plantGapOf(j);
  return [Math.min(a.n, 6), a.lastGap ?? 800, a.meanGap ?? 800, a.latPre ?? a.lat ?? 0.5, (a.rot ?? 0) / 100,
          j.contact || 0, Math.min(a.dur, 4000), j.feet === 'B' ? 1 : 0, Math.min(a.rest ?? 2000, 15000),
          pg == null ? 0 : Math.min(Math.abs(pg), 400), pg == null ? 0 : Math.max(-400, Math.min(400, pg))];
}

function ruleClassify(j) {
  const a = j.app;
  if (!a) return null;
  // seitlich nur nach den Schritten vor dem Stemmschritt beurteilen: beim Stemmschritt dreht der Fuß immer ein
  const latV = a.latPre ?? (a.n >= 4 ? a.lat : null);
  const sideways = latV != null && latV >= 0.5;
  const pg = plantGapOf(j), stagger = pg != null && Math.abs(pg) >= STAGGER_MS;
  if (a.n >= 2 && !sideways && (a.rest ?? 0) >= 3000) return 'Aufschlag';   // erst Stillstand, dann Anlauf
  if (j.feet !== 'B' && a.n >= 2) return 'Angriff';                         // einbeinig mit Anlauf (z. B. Schuss am Netz)
  if (pg != null) return stagger && (a.n >= 2 || !sideways) ? 'Angriff' : 'Block';
  // ohne Stemmschritt-Messung: Anlauf nach vorne = Angriff
  if (a.n >= 2 && !sideways) return 'Angriff';
  return 'Block';
}

function trainingSet() {
  if (trainCache) return trainCache;
  const all = [...realSessions()];
  if (session && !all.some(s => s.id === session.id)) all.push(session);
  const X = [], y = [];
  for (const ses of all) for (const j of ses.jumps) {
    if (!j.label || j.fake) continue;
    const f = features(j); if (!f) continue;
    X.push(f); y.push(j.label);
  }
  const dims = X.length ? X[0].length : 0;
  const mu = [], sg = [];
  for (let d = 0; d < dims; d++) {
    const col = X.map(r => r[d]);
    mu[d] = mean(col); sg[d] = sd(col) || 1;
  }
  trainCache = { X, y, mu, sg, classes: new Set(y).size };
  return trainCache;
}

function classify(j) {
  const f = features(j);
  if (!f) return null;
  const T = trainingSet();
  if (T.X.length < 10 || T.classes < 2) return ruleClassify(j);
  const z = r => r.map((v, d) => (v - T.mu[d]) / T.sg[d]);
  const q = z(f);
  const dist = T.X.map((r, i) => { const zr = z(r); return [Math.hypot(...zr.map((v, d) => v - q[d])), T.y[i]]; })
                  .sort((a, b) => a[0] - b[0]);
  const k = Math.min(5, dist.length), votes = {};
  for (let i = 0; i < k; i++) votes[dist[i][1]] = (votes[dist[i][1]] || 0) + 1 / (dist[i][0] + 0.1);
  return Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
}

function typeOf(j) { return j.fake ? 'kein Sprung' : (j.label || j.pred || '?'); }
const jumpsOf = ses => ses ? ses.jumps.filter(j => !j.fake) : [];   // ohne als Fehlerkennung markierte

function setLabel(ses, j, label) {
  if (!j) return;
  j.fake = label === FAKE;
  j.label = (label && label !== FAKE) ? label : null;
  j.manual = true; j.autoFake = false;
  trainCache = null;
  for (const o of ses.jumps) if (!o.label) o.pred = classify(o);   // neu Gelerntes sofort anwenden
  if (ses === session) markDirty(true); else dbPutSession(ses);
  renderAll();
}

// ======================================================================
// Auswertung
// ======================================================================
function analyze(ses) {
  const J = jumpsOf(ses), S = ses.steps || [];
  const end = ses.end || Date.now();
  const r = { n: J.length, durMin: durOf(ses) / 60000 };
  const hs = J.map(j => j.h);
  if (r.n) {
    r.best = Math.max(...hs); r.avg = mean(hs); r.sd = sd(hs);
    if (r.n >= 20) {
      const f10 = mean(hs.slice(0, 10)), l10 = mean(hs.slice(-10));
      r.fatigue = (l10 - f10) / f10 * 100;
    }
    const top = [...hs].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(r.n * 0.2)));
    r.top20 = mean(top) - r.avg;
  }
  // aktive Zeit: alle Ereignisse, Lücken über 5 s zählen als Pause
  const times = S.map(s => s[S_T]).concat(J.map(j => j.at)).sort((a, b) => a - b);
  let active = 0;
  for (let i = 1; i < times.length; i++) { const d = times[i] - times[i - 1]; if (d <= 5000) active += d; }
  r.activeMin = active / 60000;
  r.jpm = r.durMin > 0.5 ? r.n / r.durMin : null;
  r.jpmActive = r.activeMin > 1 ? r.n / r.activeMin : null;

  // Schritte und Strecke
  const sides = new Set(S.map(s => s[S_SIDE]));
  r.oneSided = sides.size === 1;
  r.steps = S.length * (r.oneSided ? 2 : 1);
  r.dist = r.steps * settings.stepLen;
  if (S.length) {
    const ts = S.map(s => s[S_T]).sort((a, b) => a - b);
    let best = 0, lo = 0;
    for (let hi = 0; hi < ts.length; hi++) { while (ts[hi] - ts[lo] > 3000) lo++; best = Math.max(best, hi - lo + 1); }
    r.cadMax = best / 3 * (r.oneSided ? 2 : 1);
  }

  // Absprung
  const withC = J.filter(j => j.contact >= 50 && j.contact <= 1000);
  const m = settings.mass;
  r.contact = withC.length ? mean(withC.map(j => j.contact)) : null;
  r.rsi = withC.length ? mean(withC.map(rsiOf)) : null;
  r.rsiBest = withC.length ? Math.max(...withC.map(rsiOf)) : null;
  r.v0 = r.n ? mean(J.map(v0Of)) : null;
  r.v0Best = r.n ? Math.max(...J.map(v0Of)) : null;
  // Leistung nach Sayers (1999): P = 60,7·h[cm] + 45,3·m[kg] − 2055
  r.powerAvg = r.n ? 60.7 * r.avg + 45.3 * m - 2055 : null;
  r.powerBest = r.n ? 60.7 * r.best + 45.3 * m - 2055 : null;
  // mittlere Kraft im letzten Bodenkontakt: F = m·(v0/t + g)
  r.force = withC.length ? mean(withC.map(j => m * (v0Of(j) / (j.contact / 1000) + G))) : null;

  // Landung
  if (r.n) {
    const pk = J.map(j => j.peak);
    r.peakMax = Math.max(...pk); r.peakAvg = mean(pk);
    r.clipped = J.filter(j => j.clipped).length;
    r.load = pk.reduce((a, b) => a + b, 0);
    const both = J.filter(j => j.peakL && j.peakR);
    if (both.length >= 5) {
      const l = mean(both.map(j => j.peakL)), rr = mean(both.map(j => j.peakR));
      r.asym = (l - rr) / ((l + rr) / 2) * 100;
    }
  }
  r.feet = { L: J.filter(j => j.feet === 'L').length, R: J.filter(j => j.feet === 'R').length, B: J.filter(j => j.feet === 'B').length };
  return r;
}

function insight(ses) {
  const r = analyze(ses), out = [];
  if (r.n >= 5) out.push(`Deine besten 20 % der Sprünge liegen ${nf(r.top20)} cm über deinem Schnitt. So viel wäre drin, wenn jeder Sprung so gut wäre wie deine guten.`);
  if (r.fatigue != null) {
    out.push(r.fatigue < -5
      ? `Die letzten 10 Sprünge waren ${nf(-r.fatigue, 0)} % niedriger als die ersten 10. Das spricht für Ermüdung.`
      : r.fatigue > 5
        ? `Die letzten 10 Sprünge waren ${nf(r.fatigue, 0)} % höher als die ersten 10. Du warst am Anfang wohl noch nicht ganz warm.`
        : `Zwischen den ersten und letzten 10 Sprüngen gibt es kaum einen Unterschied (${nf(r.fatigue, 0)} %).`);
  }
  let pool = jumpsOf(ses).filter(j => j.app && j.app.n >= 2);
  if (pool.length < 12) pool = jumpsOf(ses).filter(j => j.app);
  if (pool.length < 12) {
    out.push(ses.v2 || pool.length
      ? `Für eine Auswertung der Technik braucht die App mindestens 12 Sprünge mit Schrittdaten (bisher ${pool.length}).`
      : 'Für eine Auswertung der Technik braucht es die Firmware v2 (Schrittdaten).');
    return out;
  }
  const cand = [
    { name: 'Kontaktzeit beim Absprung', unit: 'ms', get: j => j.contact >= 50 && j.contact <= 1000 ? j.contact : null },
    { name: 'Zeit zwischen den letzten zwei Schritten', unit: 'ms', get: j => j.app.lastGap },
    { name: 'Dauer des Anlaufs', unit: 'ms', get: j => j.app.n >= 2 ? j.app.dur : null },
    { name: 'Zahl der Anlaufschritte', unit: '', get: j => j.app.n },
    { name: 'mittlere Zeit zwischen den Anlaufschritten', unit: 'ms', get: j => j.app.meanGap }
  ];
  let best = null;
  for (const c of cand) {
    const p = pool.map(j => [c.get(j), j.h]).filter(x => x[0] != null);
    if (p.length < 12) continue;
    const xs = p.map(x => x[0]), ys = p.map(x => x[1]);
    const mx = mean(xs), my = mean(ys), sx = sd(xs), sy = sd(ys);
    if (!sx || !sy) continue;
    const rr = p.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / ((p.length - 1) * sx * sy);
    if (!best || Math.abs(rr) > Math.abs(best.r)) best = { c, r: rr, b: rr * sy / sx, xs, mx, n: p.length };
  }
  if (!best || Math.abs(best.r) < 0.3) {
    out.push('In deinen Anlauf-Werten zeigt sich kein deutlicher Zusammenhang mit der Sprunghöhe. Das kann heißen, dass dein Anlauf gleichmäßig ist, oder dass es noch zu wenige Sprünge sind.');
    return out;
  }
  const { c, r: rr, b, xs, mx } = best;
  const target = b > 0 ? quantile(xs, 0.75) : quantile(xs, 0.25);
  const gain = b * (target - mx);
  const dir = b > 0 ? 'größer' : 'kleiner';
  out.push(`Am stärksten hängt deine Sprunghöhe mit der ${c.name} zusammen (r = ${nf(rr, 2)}, ${best.n} Sprünge): Je ${dir} der Wert, desto höher der Sprung. ` +
    `Im Schnitt liegst du bei ${nf(mx, 0)} ${c.unit}, bei deinem besten Viertel ${b > 0 ? 'bei mindestens' : 'bei höchstens'} ${nf(target, 0)} ${c.unit}. ` +
    `Wenn du das regelmäßig schaffst, wären nach deinen Daten etwa ${nf(gain)} cm mehr im Schnitt drin.`);
  out.push('Das ist ein Zusammenhang in deinen Messwerten. Ob genau das die Ursache ist, zeigt erst ein Test: bewusst so springen und schauen, ob die Höhe steigt.');
  return out;
}

// ======================================================================
// Training starten, beenden, speichern
// ======================================================================
// Nach dem Beenden startet das nächste Training nicht von selbst, sondern die App fragt nach.
let askRestart = false, restartBuf = [], restartMute = 0;
function offerRestart(j) {
  if (calRun) return;                                  // während der Kalibrierung zählt nichts
  const now = Date.now();
  restartBuf = restartBuf.filter(x => x.at > now - 60000);
  restartBuf.push(j);
  if (now < restartMute || !$('againBg').hidden) return;
  if (typeof reportOpen === 'function' && reportOpen()) return;   // v0.37: nicht über den Trainingsbericht legen, closeReport fragt danach
  const n = restartBuf.length;
  $('againTitle').textContent = n === 1 ? 'Gerade wurde ein Sprung erkannt. Neues Training starten?' : `Gerade wurden ${n} Sprünge erkannt. Neues Training starten?`;
  $('againBg').hidden = false;
}
function acceptRestart() {
  $('againBg').hidden = true;
  const buf = restartBuf; restartBuf = [];
  startSession();
  buf.sort((a, b) => a.at - b.at).forEach(j => commitJump(j));
}
function declineRestart() {
  $('againBg').hidden = true; restartBuf = [];
  restartMute = Date.now() + 120000;   // 2 Minuten Ruhe, dann fragt die App wieder
}

// ---------- Pause: im Training den breiten Knopf unten antippen. Zeit und Sprünge in einer Pause zählen nicht ----------
// session.pauses = [[Beginn, Ende], …], die laufende Pause hat Ende null. Nachgeladene Ereignisse aus einer Pause fallen auch weg.
const inPause = (ses, t) => !!ses && (ses.pauses || []).some(([a, b]) => t >= a && (b == null || t <= b));
const isPaused = ses => !!ses && !!ses.pauses && ses.pauses.length > 0 && ses.pauses[ses.pauses.length - 1][1] == null;
function durOf(ses) {   // Trainingsdauer ohne Pausen, in ms
  const end = ses.end || Date.now();
  const off = (ses.pauses || []).reduce((a, [p0, p1]) => a + Math.max(0, Math.min(p1 ?? end, end) - p0), 0);
  return Math.max(0, end - ses.start - off);
}
function pauseSession() {
  if (!session || isPaused(session)) return;
  (session.pauses ||= []).push([Date.now(), null]);
  markDirty(true); renderAll();
}
function resumeSession() {
  if (!isPaused(session)) return;
  session.pauses[session.pauses.length - 1][1] = Date.now();
  markDirty(true); renderAll();
}

function startSession(auto = false) {
  viewed = null; askRestart = false; restartBuf = []; $('againBg').hidden = true;
  session = { id: Date.now(), profileId: profile ? profile.id : null, start: Date.now(), end: null, jumps: [], steps: [...stepBuf], v2: stepBuf.length > 0 };
  if ([...sensors.values()].some(x => x.demo)) session.demo = true;   // gespeichert, überlebt also auch ein Neuladen
  haptic('medium');
  requestWakeLock();
  markDirty(true);
  Nav.go(0, () => { if (tab !== 'train') switchTab('train'); renderAll(); });   // im Training gibt es unten nur den breiten Knopf, also zur Live-Ansicht
}

async function stopSession() {
  if (!session) return;
  if (pending) { clearTimeout(pending.timer); const p = pending; pending = null; commitSingle(p.ev); }
  session.end = Date.now();
  if (isPaused(session)) session.pauses[session.pauses.length - 1][1] = session.end;
  askRestart = true; restartMute = 0;
  const s = session; session = null;
  if (s.jumps.length) {
    try { await dbPutSession(s); }
    catch {   // Speicher voll o. Ä.: Training nicht verschwinden lassen, es läuft weiter
      session = s; s.end = null; askRestart = false;
      toast('Speichern fehlgeschlagen. Das Training läuft weiter. Ist der Speicher des Handys voll?', 6000);
      renderAll(); return null;
    }
    saved.unshift(s); allSaved.unshift(s);
  } else if (!s.dropped) toast('Keine Sprünge, nichts gespeichert');
  await dbSetKV(curKey(), null);
  trainCache = null;
  releaseWakeLock();
  if (learnOpen) { learnOpen = false; $('learn').hidden = true; }
  learnUndo = [];
  renderAll();
  if (s.jumps.length) setTimeout(() => rankSync(true), 500);
  return s.jumps.length ? s : null;
}

function markDirty(now = false) {
  dirty = true;
  if (now || Date.now() - lastSave > 3000) saveCurrent();
}
async function saveCurrent() {
  if (!db || !dirty) return;
  dirty = false; lastSave = Date.now();
  try { await dbSetKV(curKey(), session); } catch { toast('Speichern fehlgeschlagen. Ist der Speicher des Handys voll?', 6000); }
}

async function requestWakeLock() {
  if (NATIVE) { if (session) FaltumNative.keepScreenOn(true); return; }
  try { if ('wakeLock' in navigator && session) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
function releaseWakeLock() { if (NATIVE) FaltumNative.keepScreenOn(false); try { wakeLock && wakeLock.release(); } catch {} wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session) requestWakeLock();
  if (document.visibilityState === 'hidden') { dirty = true; saveCurrent(); }
});

// ======================================================================
// Anzeige
// ======================================================================
// Verbindung: "Daten kommen" heißt, es kam in den letzten Sekunden wirklich etwas an.
// Ab Firmware v3 schickt der Sensor jede Sekunde ein Zeitsignal, ab v3.3 mit Signalstärke.
function linkState(s) {
  if (s.status !== 'verbunden') return { cls: s.status === 'getrennt' ? 'off' : 'wait', text: s.status, q: 0 };
  const age = s.lastPkt ? (Date.now() - s.lastPkt) / 1000 : Infinity;
  const recent = s.syncTimes.filter(t => Date.now() - t < 10000).length;   // erwartet: 10 in 10 s
  let q;
  if (s.rssi != null) q = s.rssi >= -65 ? 4 : s.rssi >= -75 ? 3 : s.rssi >= -85 ? 2 : 1;
  else q = s.proto >= 3 ? Math.max(1, Math.round(recent / 10 * 4)) : 0;
  if (s.proto >= 3 && age > 3) return { cls: 'wait', text: `verbunden, aber seit ${Math.round(age)} s keine Daten`, q: 0 };
  if (s.proto >= 3 && recent < 7) q = Math.min(q, 1);
  return { cls: 'on', text: s.proto >= 3 ? 'Daten kommen' : 'verbunden', q, age };
}
function barsHtml(q) { return `<span class="bars q${q}"><i></i><i></i><i></i><i></i></span>`; }

// Logo-Zeichen als Sensor-Anzeige: oberer Balken = linker Sensor, unterer = rechter.
// Gefüllt = verbunden (orange/rot bei wenig Akku), gestrichelt = verbindet, rot umrandet = getrennt, Umriss = kein Sensor.
const MARK_D = ['M62,0 L154,0 L138,19 L64,19 C48,19 35,21 19.65,37.01 Q14.79,37.64 16.35,32.99 C21,20 32,0 62,0 Z',
                'M60,29 L120,29 L104,48 L62,48 C46,48 33,50 17.65,66.01 Q12.79,66.64 14.35,61.99 C19,49 30,29 60,29 Z'];
function markCls(side) {
  const st = sideState(side), b = battOf(side);
  let c = st.cls === 'none' ? '' : st.cls;
  if (st.cls === 'on' && b && !b.chg && b.pct != null && battLevel(b.pct) !== 'ok') c += ' ' + battLevel(b.pct);
  return c;
}
function markLabel() {
  return ['L', 'R'].map(x => { const st = sideState(x), b = battOf(x);
    return (x === 'L' ? 'Linker Sensor ' : 'Rechter Sensor ') + st.text + (b ? ', Akku ' + battText(b) : ''); }).join('; ');
}
function markSvg() {
  return `<svg class="lmark" viewBox="12.97 -1.00 142.03 68.09" role="img" aria-label="${esc(markLabel())}">` +
    `<path class="${markCls('L')}" d="${MARK_D[0]}"/><path class="${markCls('R')}" d="${MARK_D[1]}"/></svg>`;
}
// Akkuwert einer Seite als kurzer Text mit Warnstufe
function sideTxt(side) {
  const b = battOf(side);
  if (!b) return { t: '–', c: '' };
  return { t: battText(b), c: (b.chg ? '' : battLevel(b.pct)) + (b.live ? '' : ' stale') };
}
const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

// Verbunden, aber stumm: Verbindung neu aufbauen
function watchdog() {
  for (const s of sensors.values()) {
    if (s.replaying && s.replayStart && Date.now() - s.replayStart > 20000) s.replaying = false;   // Ende nie angekommen
    if (s.demo || s.status !== 'verbunden' || s.proto < 3 || !s.lastPkt) continue;
    if (Date.now() - s.lastPkt > 8000 && s.device && s.device.gatt.connected) {
      s.lastPkt = Date.now();
      try { s.device.gatt.disconnect(); } catch {}
    }
  }
}

// ---------- Verbinden-Bildschirm und Kurzanzeige ----------
let connectOpen = false, connectAuto = false, connectDoneTimer = null;
function sensorFor(side) { return [...sensors.values()].find(s => s.side === side && s.status !== 'neu') || null; }
function sideState(side) { const s = sensorFor(side); return s ? linkState(s) : { cls: 'none', text: 'nicht verbunden', q: 0 }; }

function openConnect(auto = false) {
  connectOpen = true; connectAuto = auto; $('connect').hidden = false; document.body.style.overflow = 'hidden';
  $('cShake').hidden = true; clearTimeout(openConnect.t);
  openConnect.t = setTimeout(() => { if (connectOpen && !(sideState('L').cls === 'on' && sideState('R').cls === 'on')) $('cShake').hidden = false; }, 10000);
  renderConnect();
  if (NATIVE) {
    const known = [...sensors.values()].some(s => !s.demo);
    clearTimeout(openConnect.scanT);
    openConnect.scanT = setTimeout(() => {
      if (connectOpen && !(sideState('L').cls === 'on' && sideState('R').cls === 'on')) connectScan(true);
    }, known ? 2500 : 300);
  }
}
function closeConnect() {
  connectOpen = false; clearTimeout(connectDoneTimer); connectDoneTimer = null;
  $('connect').hidden = true; document.body.style.overflow = '';
  if (startOnConnect) {
    startOnConnect = false;
    if (!session && ['L', 'R'].some(x => sideState(x).cls === 'on')) withCalibration(() => { if (!session) startSession(); });
  }
  renderAll();
}

function renderConnect() {
  if (!connectOpen) return;
  for (const side of ['L', 'R']) {
    const st = sideState(side), el = $('slot' + side);
    el.className = 'slot' + (st.cls === 'on' ? ' on' : '');
    setHTML(el, `<div class="big">${side}</div><div class="info">${side === 'L' ? 'Linker Schuh' : 'Rechter Schuh'}</div>
      <div class="st">${st.cls === 'on' && st.q ? barsHtml(st.q) : ''}${esc(st.text)}</div>
      <div class="sbatt">${battHtml(side, true)}</div>`);
  }
  setHTML($('cMark'), markSvg());
  const both = sideState('L').cls === 'on' && sideState('R').cls === 'on';
  const nOn = ['L', 'R'].filter(x => sideState(x).cls === 'on').length;
  $('cGo').textContent = both ? 'Weiter' : nOn ? 'Mit einem Sensor weiter' : 'Weiter ohne Sensoren';
  if (both) $('cShake').hidden = true;
  if (both && connectAuto && !connectDoneTimer) {
    $('cAuto').textContent = 'Beide Sensoren liefern Daten.';
    haptic('success');
    connectDoneTimer = setTimeout(() => { if (connectOpen) closeConnect(); }, 1000);
  } else if (!both) $('cAuto').textContent = sensors.size ? '' : 'Schuhe anziehen, Sensoren kurz bewegen, dann verbinden.';
}

function renderSensorBar() {
  const p = $('pillL');
  // v0.34: Akku je Tracker direkt neben L und R (Zahl in %, unter 20 % rot; blass, wenn der Wert vom letzten Mal stammt)
  const bat = x => { const b = battOf(x); if (!b) return '';
    return `<span class="sb${b.live ? '' : ' stale'}${!b.chg && battLevel(b.pct) !== 'ok' ? ' low' : ''}">${battIcon({ ...b, pct: b.pct })}${b.chg ? 'lädt' : b.pct + ' %'}</span>`; };
  const dot = x => { const c = sideState(x).cls; return `<span class="sd" aria-hidden="true"><i class="${c === 'on' || c === 'wait' ? c : ''}"></i>${x}${bat(x)}</span>`; };
  const bt = ['L', 'R'].map(x => { const b = battOf(x); return b ? `${x === 'L' ? 'links' : 'rechts'} ${b.chg ? 'lädt' : b.pct + ' %'}` : ''; }).filter(Boolean).join(', ');
  setHTML(p, dot('L') + dot('R') + `<span class="vh">Sensoren: ${esc(markLabel())}${bt ? '. Akku ' + esc(bt) : ''}</span>`);   // v0.32: Name als Text statt aria-label
  $('pillR').hidden = true;
  renderBattWarn();
  if (tab === 'go' && typeof renderGo === 'function') renderGo();   // v0.34: Akku auf der Trainings-Seite aktuell halten
}

// ---------- Daten für die eigene KI ----------
function buildExport() {
  const DAY = 86400000, since = Date.now() - 28 * DAY;
  const all = [...realSessions()]; if (session && !all.includes(session)) all.push(session);
  const list = all.filter(x => x.start >= since && jumpsOf(x).length).sort((a, b) => a.start - b.start);
  const p = profile || {};
  const L = [];
  L.push('Du bist Athletiktrainer für Volleyball. Unten stehen meine Trainingsdaten der letzten 4 Wochen. Gemessen wurden sie mit Sensoren an beiden Schuhen (FaltumTracker).');
  L.push('Erstelle mir daraus einen Trainingsplan für die nächsten 2 Wochen, zusätzlich zum Volleyballtraining.');
  L.push('Achte dabei auf Folgendes:');
  L.push('- Die Sprungbelastung pro Woche nicht sprunghaft erhöhen, besonders vor Spielen.');
  L.push('- Begründe jede Empfehlung kurz mit den Werten unten.');
  L.push('- Wenn dir Angaben fehlen (Alter, Ausstattung), frag erst nach.');
  L.push('- Weise darauf hin, den Plan mit meinem Trainer abzusprechen.');
  L.push('');
  L.push('ÜBER MICH');
  L.push(`Körpergewicht ${nf(p.mass, 0)} kg` + (p.height ? `, Größe ${p.height} cm` : '') + (p.pos ? `, Position: ${p.pos}` : ''));
  if (p.goal) L.push('Ziel: ' + p.goal);
  if (p.days) L.push('Trainings und Spiele: ' + p.days);
  L.push('');
  L.push('SO SIND DIE WERTE ZU LESEN');
  L.push('- Sprunghöhe: aus der Flugzeit berechnet und für die Landehaltung korrigiert. Für Vergleiche untereinander gut, absolut noch nicht gegen eine Referenzmessung geprüft.');
  L.push('- Landung in g: Aufprall am Schuh, deutlich höher als am Körper, nur untereinander vergleichbar. Landebelastung = Summe aller Landespitzen.');
  L.push('- RSI = Sprunghöhe in m geteilt durch die Kontaktzeit des letzten Fußes in s. Höher = explosiver.');
  L.push('- Ermüdung = Höhe der letzten 10 Sprünge gegenüber den ersten 10.');
  L.push('- Sprungart (Angriff, Block, Aufschlag) erkennt die App aus dem Anlauf und kann sich irren.');
  L.push('');
  if (!list.length) { L.push('TRAININGS: In den letzten 4 Wochen wurden keine Trainings aufgezeichnet.'); return L.join('\n'); }
  L.push('TRAININGS');
  const weeks = {};
  for (const ses of list) {
    const r = analyze(ses), J = jumpsOf(ses), d = new Date(ses.start);
    const types = {};
    for (const j of J) { const t = typeOf(j); (types[t] ||= []).push(j.h); }
    const tt = Object.entries(types).map(([t, hs]) => `${t === '?' ? 'unbekannt' : t} ${hs.length} (Ø ${nf(mean(hs))} cm)`).join(', ');
    L.push(`${d.toLocaleDateString(LOC, { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${fmtDur(durOf(ses))}: ` +
      `${r.n} ${r.n === 1 ? 'Sprung' : 'Sprünge'}` + (r.jpm ? `, ${nf(r.jpm)}/min` : '') + `, bester ${nf(r.best)} cm, Ø ${nf(r.avg)} cm` +
      (r.fatigue != null ? `, Ermüdung ${nf(r.fatigue, 0)} %` : '') +
      (r.rsi ? `, RSI Ø ${nf(r.rsi, 2)}` : '') + (r.contact ? `, Kontakt Ø ${nf(r.contact, 0)} ms` : '') +
      `, Landung Ø ${nf(r.peakAvg)} g, Belastung ${nf(r.load, 0)}` +
      (ses.v2 ? `, ca. ${nf(r.dist / 1000, 1)} km` : '') + (tt ? ` | ${tt}` : ''));
    const wk = Math.floor((Date.now() - ses.start) / (7 * DAY));
    const w = weeks[wk] ||= { n: 0, load: 0, hs: [], count: 0 };
    w.n += r.n; w.load += r.load; w.hs.push(...J.map(j => j.h)); w.count++;
  }
  L.push('');
  L.push('PRO WOCHE (älteste zuerst)');
  for (const k of Object.keys(weeks).map(Number).sort((a, b) => b - a)) {
    const w = weeks[k];
    L.push(`${k === 0 ? 'Diese Woche' : `Vor ${k} ${k === 1 ? 'Woche' : 'Wochen'}`}: ${w.count} ${w.count === 1 ? 'Training' : 'Trainings'}, ${w.n} Sprünge, Ø ${nf(mean(w.hs))} cm, bester ${nf(Math.max(...w.hs))} cm, Belastung ${nf(w.load, 0)}`);
  }
  return L.join('\n');
}

function openExport() {
  $('exportText').value = T.lines(buildExport());
  $('exportShare').hidden = !(NATIVE || navigator.share);
  $('exportBg').hidden = false; document.body.style.overflow = 'hidden';
}
function closeExport() { $('exportBg').hidden = true; document.body.style.overflow = ''; }
async function copyExport() {
  const t = $('exportText').value;
  try { await navigator.clipboard.writeText(t); }
  catch { $('exportText').select(); document.execCommand && document.execCommand('copy'); toast('Text markiert. Falls nötig, lange drücken und kopieren.'); }
}

// ---------- Zeit-Test: beide Sensoren aneinanderschlagen ----------
let syncTest = null;
function startSyncTest() {
  const L = sensorFor('L'), R = sensorFor('R');
  if (!L || !R || L.proto < 3 || R.proto < 3) { toast('Erst beide Sensoren verbinden (Firmware v3).'); return; }
  syncTest = { L: [], R: [], hits: [] };
  $('btnSyncApply').hidden = true; $('btnSyncTest').textContent = 'Test läuft …';
  renderSyncTest();
  clearTimeout(startSyncTest.t); startSyncTest.t = setTimeout(() => { if (syncTest) { finishSyncTest(); } }, 30000);
}
function syncTestStep(st) {
  if (!syncTest) return;
  const k = st[S_SIDE] === 0 ? 'L' : st[S_SIDE] === 1 ? 'R' : null;
  if (!k) return;
  syncTest[k].push(st[S_T]);
  // Paare suchen: je ein Schlag links und rechts innerhalb von 300 ms
  for (const tl of syncTest.L) {
    const i = syncTest.R.findIndex(tr => Math.abs(tr - tl) <= 300);
    if (i >= 0) { syncTest.hits.push(syncTest.R[i] - tl); syncTest.R.splice(i, 1); syncTest.L = syncTest.L.filter(x => x !== tl); break; }
  }
  const cut = st[S_T] - 1500;
  syncTest.L = syncTest.L.filter(x => x > cut); syncTest.R = syncTest.R.filter(x => x > cut);
  renderSyncTest();
  if (syncTest.hits.length >= 5) finishSyncTest();
}
function renderSyncTest() {
  const h = syncTest ? syncTest.hits : [];
  $('syncOut').textContent = syncTest ? `${h.length} von 5 Schlägen erkannt` + (h.length ? `: ${h.map(x => (x > 0 ? '+' : '') + x).join(', ')} ms` : '') : '';
}
function finishSyncTest() {
  const t = syncTest; syncTest = null; clearTimeout(startSyncTest.t);
  $('btnSyncTest').textContent = 'Test starten';
  if (!t || t.hits.length < 3) { $('syncOut').textContent = 'Zu wenige Schläge erkannt. Fester aneinanderschlagen und nochmal versuchen.'; return; }
  const m = Math.round(median(t.hits)), spread = Math.round(Math.max(...t.hits) - Math.min(...t.hits));
  const verdict = Math.abs(m) <= 15 && spread <= 30 ? 'Das reicht, um den Stemmschritt (meist über 60 ms) sicher zu erkennen.'
                : Math.abs(m) > 15 && spread <= 30 ? 'Die Uhren liegen gleichmäßig versetzt. Mit „Versatz übernehmen“ gleicht die App das aus.'
                : 'Die Werte schwanken stark. Nochmal testen, Handy näher an die Sensoren.';
  $('syncOut').textContent = `Rechts liegt im Mittel ${m > 0 ? '+' : ''}${m} ms neben links, Schwankung ${spread} ms (${t.hits.map(x => (x > 0 ? '+' : '') + x).join(', ')} ms). ${verdict}` +
    (settings.syncBias ? ` Bisher eingestellter Ausgleich: ${settings.syncBias} ms.` : '');
  syncTest = null; finishSyncTest.m = m;
  $('btnSyncApply').hidden = Math.abs(m) <= 5;
}
function applySyncBias() {
  settings.syncBias = Math.round((settings.syncBias || 0) - (finishSyncTest.m || 0));
  saveProfiles(); $('btnSyncApply').hidden = true;
}

function renderSensors() {
  renderLearnSensors(); renderConnect(); renderSensorBar();
  const nOn = ['L', 'R'].filter(x => sideState(x).cls === 'on').length;
  $('sensSum').textContent = nOn === 2 ? 'beide verbunden' : nOn === 1 ? '1 von 2 verbunden' : 'nicht verbunden';
  // Eine Zeile pro Sensor, die stehen bleibt (Knöpfe nicht jede Sekunde ersetzen), nur Texte werden aktualisiert
  const list = $('sensorList');
  for (const c of [...list.children]) if (!sensors.has(c.dataset.key)) c.remove();
  if (!sensors.size) { list.innerHTML = '<div class="empty">Noch kein Sensor verbunden.</div>'; return; }
  for (const s of sensors.values()) {
    let row = [...list.children].find(r => r.dataset.key === s.key);
    if (!row) {
      row = document.createElement('div'); row.className = 'sensor'; row.dataset.key = s.key;
      row.innerHTML = `<span class="dot"></span><div class="grow"><div class="name"></div><div class="info"></div></div>
        <button class="ghost small" data-a="reset">Zähler 0</button><button class="ghost small" data-a="off">Trennen</button>`;
      const cur = () => sensors.get(row.dataset.key);
      row.querySelector('[data-a=off]').onclick = () => { const x = cur(); if (x) disconnectSensor(x); };
      row.querySelector('[data-a=reset]').onclick = () => { const x = cur(); if (x) resetSensor(x); };
      list.appendChild(row);
    }
    const L = linkState(s), bb = s.batt;
    const info = [L.text, s.rssi != null && L.cls === 'on' ? s.rssi + ' dBm' : '',
                  bb ? 'Akku ' + (bb.chg ? 'lädt' : bb.pct + ' %') + (bb.mv ? ` (${nf(bb.mv / 1000, 2)} V)` : '') : '', s.replaying ? 'lädt Verpasstes nach …' : '',
                  s.recovered ? `${s.recovered} nachgeholt` : '', s.proto ? 'Firmware v' + s.proto : ''].filter(Boolean).join(' · ');
    row.querySelector('.dot').className = 'dot ' + L.cls;
    setHTML(row.querySelector('.name'), `${L.cls === 'on' && L.q ? barsHtml(L.q) : ''}${esc(s.name)}${s.demo ? ' (Demo)' : ''}`);
    row.querySelector('.info').textContent = info;
    row.querySelector('[data-a=reset]').hidden = !s.ctrl;
  }
}

// Kachel: kleine Beschriftung, große Zahl. Antippen öffnet die Erklärung.
const U = (v, unit) => v + '<small> ' + unit + '</small>';
function tile(label, val, hint, key) {
  return `<button class="tile tl"${key ? ` data-k="${key}"` : ''}><div class="lbl">${label}</div><div class="val">${val}</div>${key ? '<span class="vh">, Erklärung</span>' : ''}</button>`;
}
let moreOpen = false;

function renderStats(ses) {
  const r = ses ? analyze(ses) : { n: 0, feet: { L: 0, R: 0, B: 0 } };
  const no = !ses || !ses.v2;
  const step = no ? 'braucht Firmware v2' : '';
  $('stats').innerHTML =
    `<div class="tiles three">` +
      tile('Pro Min.', nf(r.jpm), '', 'jpm') +
      tile('Bester', r.n ? U(nf(r.best), 'cm') : '–', '', 'best') +
      tile('Schnitt', r.n ? U(nf(r.avg), 'cm') : '–', '', 'avg') +
      tile('RSI', r.rsi ? nf(r.rsi, 2) : '–', '', 'rsi') +
      tile('Kontakt', r.contact ? U(nf(r.contact, 0), 'ms') : '–', '', 'contact') +
      tile('Strecke', no ? '–' : U(nf(r.dist / 1000, 2), 'km'), '', 'dist') +
    `</div>` +
    `<details class="more"${moreOpen ? ' open' : ''}><summary>Weitere Werte</summary>` +
    `<h2>Sprünge</h2><div class="tiles three">` +
      tile('Ermüdung', r.fatigue != null ? U(nf(r.fatigue, 0), '%') : '–', '', 'fatigue') +
      tile('L / R / B', `${r.feet.L}/${r.feet.R}/${r.feet.B}`, '', 'feet') +
      tile('Streuung', r.sd ? U('± ' + nf(r.sd), 'cm') : '–', '', 'sd') +
    `</div>` +
    `<h2>Absprung</h2><div class="tiles three">` +
      tile('Tempo', r.v0 ? U(nf(r.v0, 2), 'm/s') : '–', '', 'v0') +
      tile('Kraft', r.force ? U(nf(r.force, 0), 'N') : '–', '', 'force') +
      tile('Leistung', r.n ? U(nf(r.powerAvg, 0), 'W') : '–', '', 'power') +
    `</div>` +
    `<h2>Laufen</h2><div class="tiles three">` +
      tile('Schritte', no ? '–' : r.steps, '', 'steps') +
      tile('Schritte/s', r.cadMax ? nf(r.cadMax) : '–', '', 'cad') +
      tile('Aktiv', r.activeMin ? fmtDur(r.activeMin * 60000) : '–', '', 'active') +
    `</div>` +
    `<h2>Landung</h2><div class="tiles three">` +
      tile('Härteste', r.n ? U(nf(r.peakMax), 'g') : '–', '', 'peakMax') +
      tile('Schnitt', r.n ? U(nf(r.peakAvg), 'g') : '–', '', 'peakAvg') +
      tile('Belastung', r.n ? nf(r.load, 0) : '–', '', 'load') +
      tile('Seiten', r.asym != null ? U(nf(Math.abs(r.asym), 0) + ' %', r.asym > 0 ? 'L' : 'R') : '–', '', 'asym') +
    `</div></details>`;
  const d = $('stats').querySelector('details.more');
  d.addEventListener('toggle', () => { moreOpen = d.open; });
}

// ======================================================================
// Info zu jedem Wert: Erklärung, eigener Schnitt, Vergleichswerte
// ======================================================================
// get: Wert aus analyze() für den eigenen Schnitt; fmt: Anzeige
const INFO = {
  n: { t: 'Sprünge', get: r => r.n, fmt: v => nf(v, 0) + ' pro Training',
    what: 'Alle erkannten Sprünge in diesem Training. Ein beidbeiniger Sprung zählt einmal.',
    ref: ['Profis: 54–90 Sprünge pro Spiel und 45–128 Sprünge pro Trainingsstunde.',
          'Zuspieler springen auf internationalem Niveau 18–22-mal pro Satz, Mittelblocker 18–23-mal.'],
    src: 'Bahr & Bahr 2014; Sheppard u. a. 2009; Esper 2013 (zitiert in Lima u. a. 2019, Retos 36, und Lima u. a. 2019, J. Hum. Kinet.)' },
  jpm: { t: 'Sprünge pro Minute', get: r => r.jpm, fmt: v => nf(v),
    what: 'Sprünge geteilt durch die Trainingsdauer. Der kleine Wert darunter rechnet Pausen über 5 Sekunden heraus.',
    ref: ['Profis der ersten portugiesischen Liga im Training: im Schnitt etwa 1,0 bis 1,3 Sprünge pro Minute, je nach Abstand zum Spieltag.'],
    src: 'Lima u. a. 2023, Scientific Reports' },
  best: { t: 'Bester Sprung', get: r => r.best, fmt: v => nf(v) + ' cm',
    what: 'Der höchste Sprung im Training, aus der Flugzeit berechnet und für die Landehaltung korrigiert. Für Vergleiche deiner Sprünge untereinander gut. Wie genau der Wert absolut ist, prüfen wir noch mit einer zweiten Messung.',
    ref: ['Angriffssprung, Profis der ersten slowenischen Liga: 64,4 cm im Schnitt, zweite Liga: 60,7 cm.',
          'Blocksprung, gleiche Studie: 49,1 cm (erste Liga), 46,9 cm (zweite Liga).',
          'Frauen, erste portugiesische Liga (beste Gruppe): Angriffssprung 43 cm, Blocksprung 36 cm.',
          'Profis im Maximaltest mit Anlauf, gemessen mit VERT an der Hüfte: Männer 92,5 cm, Frauen 70,4 cm.'],
    note: 'Die Studien messen mit verschiedenen Methoden. VERT lag in einer Prüfung im Schnitt 5,5 cm daneben. Die Zahlen sind deshalb nur grob mit deinen vergleichbar.',
    src: 'Sattler u. a. (zitiert in Pawlik & Mroczek 2023, Scientific Reports); Studie zu Spielerinnen in Portugal (PMC7052714); Biology of Sport 43/2026; Skazalski u. a. 2018' },
  avg: { t: 'Schnitt der Sprunghöhe', get: r => r.avg, fmt: v => nf(v) + ' cm',
    what: 'Durchschnitt aller Sprünge in diesem Training, egal ob Angriff, Block oder Aufschlag. Berechnet wie der beste Sprung, absolut also noch nicht geprüft.',
    ref: ['Profis im Spiel, alle Sprünge zusammen (VERT an der Hüfte): Männer 57,2 cm, Frauen 41,7 cm.'],
    note: 'Im Training springt man oft nicht voll. Der Schnitt liegt deshalb meist deutlich unter dem besten Sprung.',
    src: 'Biology of Sport 43/2026 (Saison 2024/25, 24 Profis)' },
  sd: { t: 'Streuung der Sprunghöhe', get: r => r.sd, fmt: v => '± ' + nf(v) + ' cm',
    what: 'Wie weit deine Sprünge im Schnitt von deinem Durchschnitt abweichen (Standardabweichung). Klein heißt: Du springst gleichmäßig hoch. Angriff, Block und Aufschlag zusammen machen den Wert größer.',
    ref: ['Vergleichswerte dafür kennen wir nicht. Am aussagekräftigsten ist der Vergleich mit deinen eigenen Trainings.'] },
  rsi: { t: 'Explosivität (RSI)', get: r => r.rsi, fmt: v => nf(v, 2),
    what: 'Sprunghöhe in Metern geteilt durch die Kontaktzeit des letzten Fußes in Sekunden. Hoch ist er, wenn du kurz am Boden bist und trotzdem hoch springst.',
    ref: ['Für Anlaufsprünge im Volleyball kennen wir keine veröffentlichten Vergleichswerte. Die bekannten RSI-Normen stammen aus Niedersprüngen von einer Kiste und sind nicht vergleichbar.'],
    note: 'Am aussagekräftigsten ist der Vergleich mit deinem eigenen Schnitt über die Wochen.' },
  dist: { t: 'Strecke', get: r => r.dist / 1000, fmt: v => nf(v, 2) + ' km',
    what: 'Schritte mal Schrittlänge. Weil kleine und große Schritte gleich zählen, ist das eine grobe Schätzung. Miss die Schrittlänge in den Einstellungen, dann wird sie genauer.',
    ref: ['Spieler legen im Spiel im Schnitt 1221 m zurück (3 Sätze) und 1757 m (4 Sätze). Am meisten laufen die Zuspieler, am wenigsten die Mittelblocker.'],
    src: 'Januszkiewicz u. a., Messung von Spielern in Spielen' },
  fatigue: { t: 'Ermüdung', get: r => r.fatigue, fmt: v => nf(v, 0) + ' %',
    what: 'Wie viel höher oder niedriger deine letzten 10 Sprünge im Vergleich zu deinen ersten 10 waren. Negativ heißt: am Ende niedriger.',
    ref: ['Bei Profi-Männern nehmen Angriffs-, Block- und Aufschlagsprünge von Satz zu Satz ab, bei Frauen fand dieselbe Studie das Gegenteil.'],
    src: 'Pawlik & Mroczek 2023, Scientific Reports' },
  feet: { t: 'Links / Rechts / Beide', get: null,
    what: 'Auf welchem Fuß du gelandet bist. „Beide“ heißt, beide Schuhe haben innerhalb von 0,4 Sekunden aufgesetzt.',
    ref: ['Vergleichswerte dazu kennen wir nicht.'] },
  v0: { t: 'Absprunggeschwindigkeit', get: r => r.v0, fmt: v => nf(v, 2) + ' m/s',
    what: 'Wie schnell du beim Abheben nach oben unterwegs bist, berechnet aus der Sprunghöhe.',
    ref: ['Umgerechnet aus den Angriffssprüngen der ersten slowenischen Liga (64,4 cm): etwa 3,55 m/s. Bei 49,1 cm Blocksprung: etwa 3,10 m/s.'],
    note: 'Das ist unsere Umrechnung mit derselben Formel, die die App nutzt, keine eigene Messung der Studie.' },
  contact: { t: 'Kontaktzeit vor dem Absprung', get: r => r.contact, fmt: v => nf(v, 0) + ' ms',
    what: 'Wie lange der letzte Fuß beim Absprung am Boden steht, vom Aufsetzen bis zum Abheben.',
    ref: ['Eine Fallstudie mit zwei Spielerinnen: Beim Step-Close-Anlauf standen die Füße zusammen 0,37 s am Boden, beim Hop-Anlauf 0,28 s.'],
    note: 'Die Studie misst beide Füße zusammen, die App nur den letzten Fuß. Deine Werte sind deshalb kürzer.',
    src: 'ISBS-Konferenzband, Fallstudie zum Angriffssprung' },
  force: { t: 'Absprungkraft', get: r => r.force, fmt: v => nf(v, 0) + ' N',
    what: 'Mittlere Kraft beim letzten Bodenkontakt, aus Absprunggeschwindigkeit, Kontaktzeit und Körpergewicht. Die Rechnung nimmt an, dass du beim Aufsetzen stillstehst. Weil du dich im Anlauf aber schon bewegst, kommt eher zu wenig heraus.',
    ref: ['Für diese Rechnung gibt es keine passenden Vergleichswerte. Kraftmessplatten in Studien messen anders.'] },
  power: { t: 'Leistung', get: r => r.powerAvg, fmt: v => nf(v, 0) + ' W',
    what: 'Geschätzt mit der Sayers-Formel aus Sprunghöhe und Körpergewicht. Die Formel ist für Sprünge aus dem Stand gemacht, für Anlaufsprünge ist sie nur ein Richtwert.',
    ref: ['Vergleichswerte für Anlaufsprünge mit dieser Formel kennen wir nicht.'],
    src: 'Sayers u. a. 1999' },
  steps: { t: 'Schritte', get: r => r.steps, fmt: v => nf(v, 0),
    what: 'Alle Bodenkontakte beider Schuhe. Mit nur einem Schuh rechnet die App hoch.',
    ref: ['Vergleichswerte für Schritte im Volleyball kennen wir nicht. Für die Strecke gibt es welche, siehe dort.'] },
  cad: { t: 'Schnellste Schrittfolge', get: r => r.cadMax, fmt: v => nf(v) + ' /s',
    what: 'Die meisten Schritte pro Sekunde in einem 3-Sekunden-Fenster. Zeigt, wie schnell deine Beine bei kurzen Antritten sind.',
    ref: ['Vergleichswerte kennen wir nicht.'] },
  active: { t: 'Aktive Zeit', get: r => r.activeMin, fmt: v => fmtDur(v * 60000),
    what: 'Die Zeit, in der du in Bewegung warst. Pausen über 5 Sekunden ohne Schritt oder Sprung zählen nicht mit.',
    ref: ['Im Spiel dauern 80 % der Ballwechsel höchstens 10 Sekunden.'],
    src: 'Hank u. a. 2024, PeerJ' },
  peakMax: { t: 'Härteste Landung', get: r => r.peakMax, fmt: v => nf(v) + ' g',
    what: 'Die größte Beschleunigung bei einer Landung, gemessen am Schuh. 1 g ist die Erdanziehung.',
    ref: ['Profis im Spiel, gemessen mit VERT an der Hüfte: Männer im Schnitt 10,4 g, Frauen 8,4 g pro Landung.'],
    note: 'Am Schuh sind die Werte deutlich höher als an der Hüfte, weil Beine und Gelenke den Stoß auf dem Weg nach oben abfedern. Direkt vergleichen lassen sich die Zahlen nicht.',
    src: 'Biology of Sport 43/2026' },
  peakAvg: { t: 'Schnitt Landung', get: r => r.peakAvg, fmt: v => nf(v) + ' g',
    what: 'Durchschnitt der Landespitzen am Schuh in diesem Training.',
    ref: ['Profis im Spiel, VERT an der Hüfte: Männer 10,4 g, Frauen 8,4 g. Am Schuh liegen die Werte höher.'],
    src: 'Biology of Sport 43/2026' },
  load: { t: 'Landebelastung', get: r => r.load, fmt: v => nf(v, 0),
    what: 'Alle Landespitzen zusammengezählt. Viele Sprünge oder harte Landungen erhöhen den Wert. Nützlich, um Trainings miteinander zu vergleichen.',
    ref: ['Ein eigener Wert der App, dafür gibt es keine Vergleichswerte.'] },
  trend: { t: 'Sprünge der letzten 7 Tage', get: null,
    what: 'Alle Sprünge der letzten 7 Tage, verglichen mit deinem Schnitt pro Woche in den 4 Wochen davor. So siehst du, ob du gerade mehr oder weniger springst als sonst. Der Vergleich erscheint, sobald du in mindestens 3 dieser 4 Wochen trainiert hast.',
    ref: ['Ein Vergleich mit dir selbst, dafür gibt es keine Vergleichswerte.', 'Viele Trainer steigern die Zahl der Sprünge lieber Woche für Woche in kleinen Schritten als auf einen Schlag.'] },
  asym: { t: 'Seitenunterschied', get: r => r.asym != null ? Math.abs(r.asym) : null, fmt: v => nf(v, 0) + ' %',
    what: 'Wie viel härter ein Fuß bei beidbeinigen Landungen aufkommt als der andere. Braucht mindestens 5 beidbeinige Landungen.',
    ref: ['Vergleichswerte für diese Messung am Schuh kennen wir nicht.'] }
};

function myAverage(key) {
  const info = INFO[key];
  if (!info.get) return null;
  const all = [...realSessions()]; if (session && !all.includes(session)) all.push(session);
  const vals = all.filter(x => x.jumps.length).map(x => info.get(analyze(x))).filter(v => v != null && isFinite(v));
  return vals.length ? { v: mean(vals), n: vals.length } : null;
}

function openInfo(key) {
  const info = INFO[key]; if (!info) return;
  const m = myAverage(key);
  $('infoBody').innerHTML =
    `<h3>${esc(info.t)}</h3><p>${esc(info.what)}</p>` +
    (info.get ? `<div class="mine"><div class="info">Dein Schnitt</div>${m
      ? `<b>${esc(info.fmt(m.v))}</b><div class="info">über ${m.n} ${m.n === 1 ? 'Training' : 'Trainings'}</div>`
      : '<div class="info">Noch keine Trainings.</div>'}</div>` : '') +
    `<h2 style="margin-top:4px">Vergleich</h2><ul>${info.ref.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` +
    (info.note ? `<p class="info">${esc(info.note)}</p>` : '') +
    (info.src ? `<div class="src">Quelle: ${esc(info.src)}</div>` : '');
  $('infoBg').hidden = false; document.body.style.overflow = 'hidden';
}
function closeInfo() { $('infoBg').hidden = true; document.body.style.overflow = ''; }

function renderLast(ses, flash) {
  const J = jumpsOf(ses);
  const last = J[J.length - 1];
  const el = $('lastH');
  const top = viewed && J.length ? J.reduce((a, j) => j.h > a.h ? j : a) : last;   // beim Ansehen: der beste Sprung
  heroJump = top;
  el.textContent = top ? Math.round(top.h) : '–';
  const best = J.length ? Math.max(...J.map(j => j.h)) : null;
  $('sessBest').textContent = best != null ? Math.round(best) : '–';
  // v0.40: neuer Bestwert über alle Trainings. Orange steht dann an der Leiter statt an der Uhr (höchstens einmal pro Bildschirm)
  const old = viewed || !last ? null : bestBefore(Infinity, session), prev = old == null ? null : Math.max(old, ...J.slice(0, -1).map(j => j.h)), pb = prev != null && last.h > prev;
  $('tabTrain').classList.toggle('pb', pb);
  drawLadder($('lvLadder'), top ? top.h : null, best, !!viewed || pb, pb && flash ? { old: prev, mark: () => haptic('light'),
    done: () => { haptic('success'); if (!RM.matches) el.animate([{ transform: 'none' }, { transform: 'scale(1.06)' }, { transform: 'none' }], { duration: 520, easing: EASE }); } } : null);
  if (last) {
    const a = last.app, parts = [FEET_TXT[last.feet]];
    if (a) parts.push(a.n ? `${a.n} ${a.n === 1 ? 'Schritt' : 'Schritte'} Anlauf` : 'ohne Anlauf');
    if (last.contact) parts.push(`${last.contact} ms Kontakt`);
    const best = J.length > 1 && last.h >= Math.max(...J.map(j => j.h));
    // v0.33: Einzelne Sprünge werden nicht grün oder rot bewertet (Poldi: nur die Rückblicke). Ohne Farbe:
    // über allen früheren Trainings = „neuer Bestwert“, sonst der beste Sprung dieses Trainings = „bester Sprung heute“.
    el.classList.toggle('best', best || pb);
    $('lastSub').innerHTML = viewed ? `Bester Sprung · ${J.length} ${J.length === 1 ? 'Sprung' : 'Sprünge'}` : pb ? `<b>neuer Bestwert</b> · vorher ${nf(prev)} cm` :
      parts.map(esc).join(' · ') + (best ? ' · <b>bester Sprung heute</b>' : '');
  } else { el.classList.remove('best'); $('lastSub').textContent = viewed ? 'Keine Sprünge' : 'Warte auf den ersten Sprung'; }
  if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); if (!pb || !RM.matches) haptic(!pb && el.classList.contains('best') ? 'success' : 'light'); }

  const tb = $('typeBtns'); tb.innerHTML = '';
  if (last) {
    TYPES.forEach(t => {
      const b = document.createElement('button');
      b.textContent = t;
      if (last.label === t) b.className = 'sel';
      else if (!last.label && last.pred === t) b.className = 'pred';
      b.onclick = () => setLabel(ses, last, last.label === t ? null : t);
      tb.appendChild(b);
    });
  }
  const T = trainingSet();
  $('clfInfo').textContent = !last ? '' :
    (last.app ? (T.X.length >= 10 && T.classes >= 2
      ? `Gestrichelt = Vorschlag · gelernt aus ${T.X.length} Sprüngen`
      : `Gestrichelt = Vorschlag · ${T.X.length}/10 markiert zum Lernen`)
      : 'Ohne Schrittdaten keine Vorschläge');
}

function renderTypeTable(ses) {
  const J = jumpsOf(ses);
  const groups = {};
  for (const j of J) (groups[typeOf(j)] ||= []).push(j);
  const keys = [...TYPES, '?'].filter(k => groups[k]);
  if (!keys.length) { $('typeTable').innerHTML = '<div class="empty">Noch keine Sprünge.</div>'; return; }
  let h = '';
  for (const k of keys) {
    const g = groups[k], hs = g.map(j => j.h);
    const ns = g.filter(j => j.app).map(j => j.app.n), cs = g.filter(j => j.contact >= 50).map(j => j.contact), rs = g.map(rsiOf).filter(x => x != null);
    const more = [`${g.length} ${g.length === 1 ? 'Sprung' : 'Sprünge'}`, 'Bester ' + nf(Math.max(...hs)) + ' cm'];
    if (ns.length) more.push('Anlauf ' + nf(mean(ns), 1) + ' Schr.');
    if (cs.length) more.push('Kontakt ' + nf(mean(cs), 0) + ' ms');
    if (rs.length) more.push('RSI ' + nf(mean(rs), 2));
    h += `<div class="trow"><span class="dot" style="background:${TYPE_COL[k]}"></span><div class="grow"><div class="name">${k === '?' ? 'unbekannt' : k}</div><div class="info">${more.join(' · ')}</div></div><div class="tv"><b>${nf(mean(hs))}</b><small> cm Schnitt</small></div></div>`;
  }
  $('typeTable').innerHTML = h;
}

function renderJumpRows(ses) {
  const J = ses ? ses.jumps : [];
  const rows = $('jumpRows'); rows.innerHTML = '';
  if (!rows.parentNode.open || !viewed) return;   // v0.40: erst beim Aufklappen bauen. Vorher entstanden nach jedem Sprung bis zu 300 unsichtbare Zeilen
  if (!J.length) { rows.innerHTML = '<div class="empty">Noch keine Sprünge.</div>'; return; }
  for (let i = J.length - 1; i >= 0 && i >= J.length - 300; i--) {
    const j = J[i], row = document.createElement('div');
    const feet = j.feet === 'B' && j.hL != null ? `beide (${nf(j.hL)}/${nf(j.hR)})` : FEET_TXT[j.feet];
    const opts = ['', ...TYPES].map(t => `<option value="${t}" ${!j.fake && j.label === t ? 'selected' : ''}>${esc(t || (j.pred ? j.pred + '?' : 'Art wählen'))}</option>`).join('')
      + `<option value="${FAKE}" ${j.fake ? 'selected' : ''}>${j.autoFake ? 'kein Sprung (Bein angehoben)' : 'kein Sprung'}</option>`;
    const more = [];
    if (j.app) more.push(j.app.n ? `${esc(j.app.n)} Schr. Anlauf` : 'ohne Anlauf');
    if (j.app && j.app.gaps && j.app.gaps.length) more.push('Rhythmus ' + esc(j.app.gaps.join('/')) + ' ms');
    if (j.contact) more.push(esc(j.contact) + ' ms Kontakt');
    if (rsiOf(j) != null) more.push('RSI ' + nf(rsiOf(j), 2));
    if (j.peak != null) more.push('Landung ' + nf(j.peak) + ' g' + (j.clipped ? '+' : ''));
    row.className = 'trow' + (j.fake ? ' fake' : '');
    row.innerHTML = `<div class="grow"><div class="name">${fmtTime(j.at)} · ${esc(feet)}</div><select aria-label="Sprungart">${opts}</select><div class="info">${more.join(' · ')}</div></div><div class="tv"><b>${nf(j.h)}</b><small> cm</small></div>`;
    row.querySelector('select').onchange = e => setLabel(ses, j, e.target.value);
    if (!j.fake) row.onclick = e => { if (!e.target.closest('select')) openJump(j); };
    rows.appendChild(row);
  }
}

function setupCanvas(c) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  return { g, w, h };
}

// v0.32: Diagramme sind Bilder (canvas). Für die Vorlesefunktion steht das Wichtigste als Text daneben.
function chartLabel(c, text) { if (c) c.setAttribute('aria-label', (c.dataset.title ? c.dataset.title + ': ' : '') + text); }
// v0.40: tips = Text je Balken („Wert|Beschriftung“) für den Finger auf dem Diagramm (motion.js)
function barChart(c, values, colors, step, avg = null, tips = []) {
  chartLabel(c, !values.length ? 'noch keine Daten' : `${values.length} Werte, höchster ${nf(Math.max(...values), Number.isInteger(Math.max(...values)) ? 0 : 1)}` + (avg != null ? `, Schnitt ${nf(avg)}` : ''));
  const { g, w, h } = setupCanvas(c);
  const padL = 30, padT = 10, padB = 8, plotW = w - padL - 6, plotH = h - padT - padB;
  const maxV = Math.max(step * 2, ...values) * 1.1;
  const cs = getComputedStyle(document.documentElement);
  g.strokeStyle = cs.getPropertyValue('--line').trim(); g.fillStyle = cs.getPropertyValue('--dim').trim(); g.font = '11px ' + cs.getPropertyValue('--mono'); g.lineWidth = 1;
  for (let v = 0; v <= maxV; v += step) {
    const y = Math.round(padT + plotH - v / maxV * plotH) + .5;
    g.beginPath(); g.moveTo(padL, y); g.lineTo(w - 6, y); g.stroke();
    g.fillText(v, 4, y + 4);
  }
  if (!values.length) return;
  const slot = plotW / values.length, bw = Math.max(2, Math.min(18, slot - 2));
  c._tips = tips.map((t, i) => ({ x: padL + i * slot + 1 + bw / 2, t }));
  values.forEach((v, i) => {
    const bh = v / maxV * plotH, x = padL + i * slot + 1, y = padT + plotH - bh;
    g.fillStyle = colors[i];
    // v0.33: Balken oben abgerundet (Apple HIG: runde Ecken wie in Apple Fitness/Health)
    const r = Math.min(bw / 2, 4, bh);
    if (g.roundRect && r > 0) { g.beginPath(); g.roundRect(x, y, bw, bh, [r, r, 0, 0]); g.fill(); } else g.fillRect(x, y, bw, bh);
  });
  // Schnitt als gestrichelte Linie mit Beschriftung
  if (avg != null && values.length > 1) {
    const y = Math.round(padT + plotH - avg / maxV * plotH) + .5, t2 = cs.getPropertyValue('--text2').trim();
    g.save(); g.setLineDash([3, 3]); g.strokeStyle = t2; g.globalAlpha = .7; g.beginPath(); g.moveTo(padL, y); g.lineTo(w - 6, y); g.stroke(); g.restore();
  }
}

const hhmm = t => new Date(t).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }), dmy = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' });
const nJ = n => `${n} ${n === 1 ? 'Sprung' : 'Sprünge'}`;
const pgWDL = i => new Date(2026, 11, 14 + i).toLocaleDateString(LOC, { weekday: 'long' });   // 14.12.2026 ist ein Montag
function renderCharts(ses) {
  const J = jumpsOf(ses);
  const shown = J.slice(-80);
  barChart($('chartH'), shown.map(j => j.h), shown.map(j => TYPE_COL[typeOf(j)]), 20, shown.length ? mean(shown.map(j => j.h)) : null,
    shown.map(j => `${nf(j.h)} cm|${typeOf(j) === '?' ? '' : typeOf(j) + ' · '}${hhmm(j.at)}`));
  const bins = [];
  if (ses) {
    const end = ses.end || Date.now(), nb = Math.max(1, Math.ceil((end - ses.start) / 300000));
    for (let i = 0; i < nb; i++) bins.push(0);
    for (const j of J) { const b = Math.min(nb - 1, Math.floor((j.at - ses.start) / 300000)); if (b >= 0) bins[b]++; }
  }
  // Sprünge pro 5 Minuten: neutral, im laufenden Training ist der aktuelle Abschnitt Amber
  const a2 = cssVar('--acc2'), neutral = cssVar('--chart'), fb = bins.slice(-60), live = !!session && ses === session;
  const f0 = ses ? ses.start + (bins.length - fb.length) * 300000 : 0;
  barChart($('chartF'), fb, fb.map((_, i) => live && i === fb.length - 1 ? a2 : neutral), 5, null, fb.map((n, i) => `${nJ(n)}|${hhmm(f0 + i * 300000)} – ${hhmm(f0 + (i + 1) * 300000)}`));
  $('legend').innerHTML = [...TYPES, '?'].filter(t => t !== '?' || shown.some(j => typeOf(j) === '?'))
    .map(t => `<span><i style="background:${TYPE_COL[t]}"></i>${t === '?' ? 'unbekannt' : t}</span>`).join('') +
    (shown.length > 1 ? `<span><i class="lg-dash"></i>Schnitt ${nf(mean(shown.map(j => j.h)))}</span>` : '');
}

function renderInsight(ses) {
  $('insight').innerHTML = jumpsOf(ses).length
    ? insight(ses).map(p => `<p>${esc(p)}</p>`).join('')
    : '<p class="empty">Noch keine Sprünge.</p>';
}

const CHEV = '<svg class="chev" viewBox="0 0 8 14"><path d="M1 1l6 6-6 6" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function histLine(ses) {
  const r = analyze(ses), d = new Date(ses.start);
  return { title: d.toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }) + (ses.demo ? ' · Demo' : ''),
           sub: `${fmtDur(durOf(ses))} · ${r.n} ${r.n === 1 ? 'Sprung' : 'Sprünge'} · Ø\u00a0${nf(r.avg)}\u00a0cm`, best: r.best };
}
// v0.40: Zurück führt dorthin, wo man herkam (bisher immer in den Verlauf)
const TAB_NAME = { train: 'Übersicht', go: 'Training', hist: 'Verlauf', prog: 'Fortschritt' };
let openedFrom = 'hist';
function openSaved(ses) {
  Nav.go(1, () => { if (!viewed) openedFrom = TAB_NAME[tab] ? tab : 'hist'; viewed = ses; $('btnBack').lastChild.data = TAB_NAME[openedFrom]; switchTab('train'); renderAll(); window.scrollTo(0, 0); });
}
const leaveSaved = () => Nav.go(-1, () => { viewed = null; renderAll(); switchTab(openedFrom); });
const openHist = (from, v) => Nav.go(1, () => {
  histFrom = from; if (viewed) { viewed = null; renderAll(); }
  if (v) { statView = v; saveLS('ft_statView2', v); } switchTab('hist');   // die Ansicht vorher setzen, sonst wird zweimal gezeichnet
});
const leaveHist = () => Nav.go(-1, () => switchTab(histFrom));

async function deleteSaved(ses) {
  await dbDelSession(ses.id); saved = saved.filter(s => s !== ses); allSaved = allSaved.filter(s => s !== ses);
  if (viewed === ses) viewed = null;
  trainCache = null; renderAll();
}

// Zeile im Verlauf: Antippen öffnet, nach links wischen zeigt „Löschen“
function swipeRow(front, onOpen) {
  let x0 = null, y0 = 0, dx = 0, open = false, moved = false;
  front.addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; dx = 0; moved = false; front.classList.add('drag'); });
  front.addEventListener('pointermove', e => {
    if (x0 == null) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!moved && Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { x0 = null; front.classList.remove('drag'); return; }
    if (Math.abs(mx) > 6) moved = true;
    dx = Math.max(-88, Math.min(0, (open ? -88 : 0) + mx));
    front.style.transform = `translateX(${dx}px)`; front.parentNode.classList.toggle('sw', dx < 0);
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null; front.classList.remove('drag');
    if (!moved) { if (open) { open = false; front.style.transform = ''; front.parentNode.classList.remove('sw'); } else onOpen(); return; }
    open = dx < -44; front.style.transform = open ? 'translateX(-88px)' : ''; front.parentNode.classList.toggle('sw', open);
  };
  front.addEventListener('pointerup', end); front.addEventListener('pointercancel', end);
  front.addEventListener('keydown', e => { if (e.key === 'Enter') onOpen(); });
}

// v0.32: Liste nur neu bauen, wenn sich ein Training geändert hat. renderAll läuft nach jedem Sprung,
// und bei 200 gespeicherten Trainings kostete der Neubau auf einem langsamen Handy spürbar Zeit.
let histKey = null;
function renderHistory() {
  const list = $('histList');
  const key = saved.map(s => { const J = jumpsOf(s); let h = 0; for (const j of J) h += j.h || 0;
    return s.id + ':' + (s.end || 0) + ':' + J.length + ':' + h.toFixed(2) + (s.demo ? 'd' : ''); }).join('|');
  if (key === histKey) return;
  histKey = key;
  $('histFoot').hidden = !saved.length;
  if (!saved.length) { list.innerHTML = '<div class="empty">Noch keine Trainings. Nach dem ersten Training steht es hier.</div>'; return; }
  list.innerHTML = '';
  saved.forEach(ses => {
    const h = histLine(ses);
    const row = document.createElement('div'); row.className = 'swrow';
    row.innerHTML = `<div class="swdel"><button aria-label="Training löschen">Löschen</button></div>
      <div class="cell swfront hist" tabindex="0" role="button"><div class="grow"><div class="name">${esc(h.title)}</div><div class="info">${esc(h.sub)}</div></div><span class="hb">${nf(h.best)}<small> cm</small></span>${CHEV}</div>`;
    swipeRow(row.querySelector('.swfront'), () => openSaved(ses));
    row.querySelector('.swdel button').onclick = () => deleteSaved(ses);
    list.appendChild(row);
  });
}

// ---------- Tabs ----------
let tab = 'train', histFrom = 'train';
// v0.33: Tab Training: starten, Sensoren, die letzten drei Trainings
function renderGo() {
  $('goStartT').textContent = session ? 'Training läuft' : 'Sprungtraining';
  $('goStart').setAttribute('aria-label', session ? 'Zum laufenden Training' : 'Sprungtraining starten');
  const st = ['L', 'R'].map(sideState), on = st.filter(x => x.cls === 'on').length;
  $('goSensV').textContent = on === 2 ? 'Sensoren da' : on ? '1 von 2 Sensoren' : 'Sensoren';
  // v0.34: Akku beider Tracker auf der Trainings-Seite
  const bL = battOf('L'), bR = battOf('R'), bs = b => b ? (b.chg ? 'lädt' : b.pct + ' %') : '–';
  if ($('goBatt')) { $('goBatt').hidden = !bL && !bR;
    setHTML($('goBatt'), ['L', 'R'].map(x => { const b = battOf(x); return `<span class="gb${b && !b.chg && battLevel(b.pct) !== 'ok' ? ' low' : ''}${b && !b.live ? ' stale' : ''}"><b>${x}</b>${b ? battIcon(b) : ''}${bs(b)}</span>`; }).join('') +
      `<span class="gbt">${bL && bL.live || bR && bR.live ? 'Akku der Tracker' : 'Akku beim letzten Verbinden'}</span>`); }
  const L = realSessions().slice().sort((a, b) => b.start - a.start).slice(0, 3);
  setHTML($('goList'), !L.length ? '<div class="empty">Noch keine Trainings.</div>' : L.map((s, i) => { const h = histLine(s);
    return `<button class="cell hist" data-i="${i}"><span class="grow"><span class="name">${esc(h.title)}</span><span class="info">${esc(h.sub)}</span></span><span class="hb">${nf(h.best)}<small> cm</small></span>${CHEV}</button>`; }).join(''));
  $('goList').onclick = e => { const b = e.target.closest('[data-i]'); if (b) openSaved(L[+b.dataset.i]); };
}
// ---------- Einstellungen: Unterseiten (Profil, Messung, KI, Daten, Datenschutz) ----------
function openSub(id) { $('setMain').hidden = true; document.querySelectorAll('#tabSet .sub').forEach(x => x.hidden = x.id !== id); window.scrollTo(0, 0); }
let subFrom = null;   // von einem anderen Tab direkt auf eine Unterseite: zurück dorthin
const goSub = id => Nav.go(1, () => { subFrom = tab !== 'set' ? tab : null; if (subFrom) switchTab('set'); $(id).querySelector('.navback').lastChild.data = subFrom ? 'Zurück' : 'Einstellungen'; openSub(id); });
const leaveSub = () => Nav.go(-1, () => { if (subFrom) { const t = subFrom; subFrom = null; switchTab(t); } else { closeSub(); window.scrollTo(0, 0); } });
function closeSub() { document.querySelectorAll('#tabSet .sub').forEach(x => x.hidden = true); $('setMain').hidden = false; }

// ---------- Verlauf: Trends, Kalender, Bestwerte, Trainings ----------
let statView = loadLS('ft_statView2', 'chart');   // v0.30.2: Trends zuerst
function setStatView(v) {
  statView = v; saveLS('ft_statView2', v); $('tabHist').dataset.v = v;
  document.querySelectorAll('#statView button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === v)));
  if (v !== 'list') renderStatsTab();   // Diagramme erst zeichnen, wenn sie sichtbar sind (sonst Breite 0)
  window.scrollTo(0, 0);
}

function switchTab(t) {
  tab = t;
  for (const [k, id] of [['train', 'tabTrain'], ['go', 'tabGo'], ['lab', 'tabLab'], ['hist', 'tabHist'], ['prog', 'tabProg'], ['rank', 'tabRank'], ['set', 'tabSet']]) $(id).hidden = k !== t;
  const from = t === 'train' && viewed ? openedFrom : t, cur = from === 'hist' ? histFrom : from === 'set' ? 'train' : from;   // v0.40: auf Unterseiten bleibt der Tab markiert, von dem man kam
  // v0.32: Tab-Leiste ist Navigation (aria-current), keine tablist: der Start-Knopf in der Mitte ist kein Tab
  document.querySelectorAll('.tabbar button[data-tab]').forEach(b => b.dataset.tab === cur ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (t === 'set') { fillSettings(); closeSub(); }
  if (t === 'hist') { $('tabHist').dataset.v = statView; $('histBack').lastChild.data = TAB_NAME[histFrom]; }
  if (t === 'hist') { renderStatsTab(); if (Nav.dir !== -1) countUp($('statTiles')); }
  if (t === 'rank') { renderRank(); rankSync(); }
  if (t === 'train') { renderHello(); if (!$('live').hidden) renderCharts(view()); }
  if (t === 'go') renderGo();
  if (t === 'lab' && window.renderLab) renderLab();
  if (t === 'prog' && window.renderProgress) { if (switchTab.last === 'prog') pgView = 'home'; renderProgress(); }   // v0.39
  switchTab.last = t;
  if (session) { document.querySelector('.tabbar').classList.toggle('running', liveOpen && t === 'train' && !viewed); renderRunBar(); }
  window.scrollTo(0, 0);
}

// ---------- Training beenden ----------
// v0.32: Sehr kurze Trainings (Apple HIG „Workouts“: nach wenigen Sekunden beendet → fragen, ob speichern).
// Das Training startet beim ersten Sprung von selbst, ein Hüpfer im Flur reicht also schon.
const isShortSession = ses => !!ses && jumpsOf(ses).length > 0 && jumpsOf(ses).length <= 2 && durOf(ses) < 120000;
function askEnd() {
  const n = session ? jumpsOf(session).length : 0, short = isShortSession(session);
  $('endTitle').textContent = short ? `Kurzes Training: ${n} ${n === 1 ? 'Sprung' : 'Sprünge'} in ${fmtDur(durOf(session))}. Speichern?`
    : n ? `Training mit ${n} ${n === 1 ? 'Sprung' : 'Sprüngen'} beenden und speichern?` : 'Training beenden? Ohne Sprünge wird nichts gespeichert.';
  $('endYes').textContent = short ? 'Speichern und beenden' : 'Training beenden';
  $('endDrop').hidden = !short;
  $('endBg').hidden = false;
}
async function dropEnd() {
  $('endBg').hidden = true;
  if (!session) return;
  if (pending) { clearTimeout(pending.timer); pending = null; }   // wartender Einzelfuß-Sprung gehört auch dazu
  session.jumps = [];                 // stopSession speichert ein Training ohne Sprünge nicht
  session.dropped = true;
  await stopSession();
}
async function confirmEnd() {
  $('endBg').hidden = true;
  const s = await stopSession();
  // v0.37: Trainingsbericht (report.js) statt des kleinen Fensters. Story oder Seite, je nach Einstellung.
  if (s) openReport(s);
}

// ---------- Einstieg ----------
// 1 Marke, 2 Höhe (Beispiel), 3 Trends (Beispiel), 4 Name (nur App), 5 Größe, 6 Gewicht, 7 Bluetooth. Aus den Einstellungen nur 1 bis 3.
let onbReplay = false;
function openIntro() { onbReplay = true; $('onb').hidden = false; document.body.style.overflow = 'hidden'; onbStep(1); }
function closeIntro() { onbReplay = false; $('onb').hidden = true; document.body.style.overflow = ''; }
function openOnb() { onbReplay = false; $('onb').hidden = false; document.body.style.overflow = 'hidden'; onbStep(1);
  const old = loadLS('vb_settings', {}); if (old.mass) $('oMass').value = old.mass; }
function onbStep(n) {
  for (let i = 1; i <= 7; i++) $('onb' + i).hidden = i !== n;
  if (n === 2) { $('oLadder')._key = null; drawLadder($('oLadder'), 44, 48, true); }
  if (n === 3) {
    setHTML($('oTrends'), trGrid([
      { l: 'Bester Sprung', pre: 'Ø ', u: 'cm', d: 1, now: 42.5, before: 38.2, dir: 1 }, { l: 'Schnitt', u: 'cm', d: 1, now: 36.1, before: 34.4, dir: 1 },
      { l: 'Sprünge', u: 'pro Woche', d: 0, now: 48, before: 45, dir: 0 }, { l: 'Trainings', u: 'pro Woche', d: 1, now: 1.3, before: 1.5, dir: -1 }]));
    $('oGo3').textContent = onbReplay ? 'Fertig' : 'Weiter';
  }
  if (n === 4) { onbCheck(); setTimeout(() => $('oName').focus(), 80); }
  if (n === 5) showRuler($('oHeight')); if (n === 6) showRuler($('oMass'));
  if (n === 7) {
    const w = [];
    if (!window.isSecureContext) w.push('Die Seite muss über https geöffnet werden, sonst gibt es kein Bluetooth.');
    else if (!navigator.bluetooth) w.push('Dieser Browser kann kein Web-Bluetooth. Öffne die App in Chrome auf Android. Mit den Demo-Sensoren kannst du sie trotzdem ausprobieren.');
    $('oBtWarn').textContent = w.join(' '); $('oBtWarn').hidden = !w.length; $('oBt').disabled = !!w.length;
    const noBt = !!w.length && DEMO;   // v0.32: wie auf der Sensoren-Seite: Demo als Hauptknopf statt gesperrtem Knopf
    $('oBt').hidden = noBt; $('oBtHow').hidden = noBt; $('oDemo').classList.toggle('tinted', !noBt);
    $('oSkip').hidden = true;
  }
}
const onbBack = n => onbStep(n === 5 && !NATIVE ? 3 : n - 1);
const onbVals = () => ({ name: $('oName').value.trim(), mass: +$('oMass').value, height: +$('oHeight').value });
function onbCheck() {
  const n = onbVals().name.toLowerCase(), da = profiles.some(p => p !== profile && p.name.toLowerCase() === n);
  $('oNameErr').hidden = !da; $('oGo4').disabled = !n || da;
  return !!n && !da;
}
async function onbCreate() {
  if (!NATIVE) return onbDemoProfile();
  if (!onbCheck()) return onbStep(4);
  const v = onbVals();
  // Nach „Zurück“ gibt es das Profil aus diesem Einstieg schon: anpassen statt ein zweites anlegen
  if (profile) {
    Object.assign(profile, v); if (!profile.stepMeasured) profile.stepLen = stepFromHeight(v.height);
    saveProfiles(); fillSettings(); renderProfileChip();
  } else if (!(await createProfileFrom(v.name, v.mass, v.height))) return;
  onbStep(7);
}
// Die Web-Version ist nur eine Demo: kein Name, keine Körperdaten. Die Regler sind dort nur zum Ausprobieren, gerechnet wird mit 75 kg und 185 cm.
async function onbDemoProfile() {
  if (!profile && !(await createProfileFrom('Demo', 75, 185))) return;
  onbStep(7);
}
// In der App fragt "Bluetooth erlauben" sofort beim System (iOS: Bluetooth, Android: Geräte in der Nähe)
// und wartet auf die Antwort. Erst danach geht es weiter. Abgelehnt oder aus: Satz, wo man es erlaubt,
// und "Weiter ohne Sensoren". iOS fragt pro Installation nur einmal, danach gilt die Antwort von damals.
async function onbBluetooth() {
  if (!NATIVE) return onbFinish(false);   // Web: Chrome zeigt beim Verbinden seine Liste
  const b = $('oBt'); b.disabled = true; b.textContent = 'Warte auf Antwort …'; $('oBtWarn').hidden = true;
  try { await FaltumNative.ble(); onbFinish(false); }
  catch (e) { $('oBtWarn').textContent = btMsg(e); $('oBtWarn').hidden = false; $('oSkip').hidden = false; }
  finally { b.disabled = false; b.textContent = 'Bluetooth erlauben'; }
}
function onbSkip() { $('onb').hidden = true; document.body.style.overflow = ''; renderAll(); }
function onbFinish(demo) {
  $('onb').hidden = true; document.body.style.overflow = '';
  openConnect(true);
  if (demo) startDemo(); else connectNew();
}


// v0.34: Während eines Trainings bleibt die App benutzbar. liveOpen = das laufende Training ist groß zu sehen.
// Sonst zeigt eine grüne Leiste über der Tab-Leiste, dass das Training läuft (antippen öffnet es wieder).
let liveOpen = true;
function renderRunBar() {
  const bar = $('runBar'); if (!bar) return;
  const show = !!session && !(liveOpen && tab === 'train') && !viewed;
  bar.hidden = !show;
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('withrun', show));
  const goBtn = document.querySelector('.tabbar button[data-tab="go"]'); if (goBtn) goBtn.classList.toggle('live', !!session);
  if (!show) return;
  const p = isPaused(session), n = jumpsOf(session).length;
  bar.classList.toggle('paused', p);
  $('runT').textContent = p ? 'Training pausiert' : 'Training läuft';
  $('runSub').textContent = `${fmtDur(durOf(session))} · ${n} ${n === 1 ? 'Sprung' : 'Sprünge'}`;
  setHTML($('runPause'), p ? ICON_PLAY : ICON_PAUSE);
  $('runPause').setAttribute('aria-label', p ? 'Weiter' : 'Pause');
}
function openLive() { Nav.go(0, () => { liveOpen = true; viewed = null; switchTab('train'); renderAll(); }); }
function minimizeLive() { Nav.go(0, () => { liveOpen = false; renderAll(); window.scrollTo(0, 0); }); }

// v0.40 Android: Das laufende Training steht auf dem Sperrbildschirm (FaltumScreenPlugin.training). Gefragt wird nur einmal.
function trainNotice() {
  if (!NATIVE || !FaltumNative.training) return;
  const J = session ? jumpsOf(session) : [], paused = isPaused(session), cm = h => Math.round(h) + ' cm';
  const n = J.length ? nJ(J.length) : 'Noch keine Sprünge', best = J.length ? 'Bester ' + cm(Math.max(...J.map(j => j.h))) : '';
  const o = !session ? { on: false } : { on: true, run: !paused, channel: T('Laufendes Training'),
    title: T(paused ? 'Training pausiert' : J.length ? `${n} · zuletzt ${cm(J[J.length - 1].h)}` : 'Training läuft'),
    text: T(paused ? [fmtDur(durOf(session)), n, best].filter(Boolean).join(' · ') : best || n) };
  const key = JSON.stringify(o) + (session ? session.start : ''); if (key === trainNotice.key) return;
  trainNotice.key = key;
  if (session) { o.ms = durOf(session); o.ask = !loadLS('ft_notice', false); saveLS('ft_notice', true); }
  FaltumNative.training(o);
}
function renderAll(flash = false) {
  trainNotice();
  const ses = view(), live = !!(viewed || (session && liveOpen));
  $('idle').hidden = live; $('live').hidden = !live;
  $('viewBanner').hidden = true; $('viewActions').hidden = !viewed;   // Datum steht schon als Label oben
  $('liveCtrl').hidden = !!viewed;
  $('liveMin').hidden = !!viewed || !session;   // v0.34
  $('detail').hidden = !viewed;
  $('btnBack').hidden = !viewed;
  $('liveClock').hidden = !session || !!viewed;
  $('hStart').hidden = !!session || !!viewed;
  $('pillL').hidden = !!viewed; $('btnMe').hidden = !!(session && !viewed) || !!viewed;
  setHTML($('btnMe'), esc(initials()));
  ['typeBtns', 'clfInfo', 'btnLearn2'].forEach(id => $(id).hidden = !!viewed);
  const dShort = t => new Date(t).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' });
  if (live) $('trainEyebrow').textContent = viewed ? new Date(viewed.start).toLocaleString(LOC, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  $('trainTitle').textContent = viewed ? dShort(viewed.start) : session ? 'Training läuft' : greeting();
  // Mitte-Knopf: ohne Training ein runder Start-Knopf. Im Training wird er so breit wie die Leiste (Home und Team sind dann weg):
  // tippen = Pause bzw. weiter, halten = beenden
  const ts = $('tabStart'), rec = !!session, paused = isPaused(session);
  document.querySelector('.tabbar').classList.toggle('running', rec && liveOpen && tab === 'train' && !viewed);
  // v0.32: Name beginnt mit dem sichtbaren Text (WCAG 2.5.3), damit Sprachsteuerung „Pause“ findet
  ts.setAttribute('aria-label', !rec ? 'Training starten' : (paused ? 'Weiter' : 'Pause') + ' Halten zum Beenden. Antippen ' + (paused ? 'setzt das Training fort' : 'pausiert das Training') + ', gedrückt halten beendet es');
  setHTML($('tsT'), (rec && !paused ? ICON_PAUSE : ICON_PLAY) + (rec ? `<b>${paused ? 'Weiter' : 'Pause'}</b> <span class="tsh">Halten zum Beenden</span>` : ''));
  $('liveClock').classList.toggle('paused', paused); $('sessPause').hidden = !paused;
  if (viewed) $('viewTitle').textContent = new Date(viewed.start).toLocaleString(LOC, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  $('sessCount').textContent = session ? jumpsOf(session).length : 0;
  renderLast(ses, flash); renderStats(ses); renderCharts(ses); renderTypeTable(ses); renderBattWarn();
  renderInsight(ses); renderJumpRows(ses); renderHistory(); renderLearn();
  if (!live) renderToday(); renderBackupInfo();
  if (tab === 'hist') renderStatsTab();
  if (tab === 'rank') renderRank();
  renderRunBar();
}
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
function initials() {
  const w = profile ? profile.name.trim().split(/\s+/) : [];
  return w.length ? (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() : '·';
}
// v0.33: Begrüßung nach Tageszeit
function hello() {
  const n = profile ? profile.name.trim().split(/\s+/)[0] : '', h = new Date().getHours();
  const g = h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  return n ? `${g}, ${n}` : g;
}
// v0.33: Wochenanzeige „Drei Leitern“ statt Ringe, in der Sprache der Höhenleiter:
// je Wert eine Leiter aus Sprossen, gefüllt von unten. Die Marke ist der Bezugswert
// (Trainings: Wochenziel, Sprünge: Wochenschnitt der 4 Wochen davor, Höhe: Bestwert).
// Weiß = auf dem Weg, Grün = Bezugswert erreicht. Sonst keine Farbe.
function renderGauges(list, best) {
  const w0 = startOfWeek(), wk = list.filter(s => s.start >= w0), wJ = wk.flatMap(jumpsOf);
  const prev = list.filter(s => s.start < w0 && s.start >= w0 - 28 * DAY), pj = prev.reduce((a, s) => a + jumpsOf(s).length, 0) / 4;
  const wTop = wJ.length ? Math.max(...wJ.map(j => j.h)) : 0, wg = weekGoal();
  const G = [
    { l: 'Trainings', v: String(wk.length), ref: `Ziel ${wg}`, p: wk.length / Math.max(1, wg) },
    { l: 'Sprünge', v: String(wJ.length), ref: pj ? `Ø ${Math.round(pj)}` : 'noch kein Ø', p: pj ? wJ.length / pj : null },
    { l: 'Höhe', v: wTop ? String(Math.round(wTop)) : '–', u: wTop ? 'cm' : '', ref: best != null ? `Best ${Math.round(best)}` : '', p: best ? wTop / best : null }
  ];
  const N = 18, was = $('hGauges')._html;
  setHTML($('hGauges'), G.map(g => {
    const p = g.p ?? 0, sc = Math.max(1, p), fill = Math.round(Math.min(1, p / sc) * N), mark = g.p == null ? -1 : Math.round(N / sc) - 1, ok = g.p != null && p >= 1;
    let rungs = '';
    for (let i = N - 1; i >= 0; i--) rungs += `<i class="${i < fill ? 'on' : ''}${i === mark ? ' mk' : ''}"></i>`;
    return `<div class="lad3${ok ? ' ok' : ''}"><div class="l3r" aria-hidden="true">${rungs}</div>` +
      `<div class="l3v"><span${+g.v ? ` data-n="${g.v}"` : ''}>${g.v}</span>${g.u ? `<small>${g.u}</small>` : ''}</div><div class="l3l">${g.l}</div><div class="l3ref">${esc(g.ref)}</div></div>`;
  }).join(''));
  if ($('hGauges')._html !== was) { countUp($('hGauges')); Nav.rungs($('hGauges')); }
  $('hGauges').setAttribute('aria-label', G.map(g => `${g.l} ${g.v} ${g.u || ''}, ${g.ref}`).join('; '));
  // Genauer: diese Woche gegen die Vorwoche bis zum selben Zeitpunkt
  const { J: pJ, ms: pMs } = lastWeekByNow(list);
  const avg = J => J.length ? mean(J.map(j => j.h)) : null, top = J => J.length ? Math.max(...J.map(j => j.h)) : null;
  const dur = L => L.reduce((a, s) => a + (s.end ? durOf(s) : 0), 0), mins = ms => ms ? `${Math.max(1, Math.round(ms / 60000))} min` : '–';
  // v0.33: als Kacheln mit kleinem Leiter-Diagramm je Wochentag (Mo bis So), Wert der Woche groß, Vorwoche klein
  const days = [...Array(7)].map((_, i) => wk.filter(s => startOfDay(s.start) === startOfDay(w0 + i * DAY + 3 * 3600000)));
  const per = f => days.map(L => { const J = L.flatMap(jumpsOf); return f(L, J); });
  const todayI = Math.floor((startOfDay() - w0) / DAY + .5);
  const T = [
    { l: 'Sprünge', v: String(wJ.length), u: '', a: wJ.length, b: pJ.length, pv: String(pJ.length), tol: 0, f: nJ, d: per((L, J) => J.length) },
    { l: 'Schnitt', v: avg(wJ) == null ? '–' : nf(avg(wJ)), u: 'cm', a: avg(wJ), b: avg(pJ), pv: avg(pJ) == null ? '–' : nf(avg(pJ)) + ' cm', tol: .5, d: per((L, J) => avg(J) || 0) },
    { l: 'Höhe', v: top(wJ) == null ? '–' : nf(top(wJ)), u: 'cm', a: top(wJ), b: top(pJ), pv: top(pJ) == null ? '–' : nf(top(pJ)) + ' cm', tol: .5, d: per((L, J) => top(J) || 0) },
    { l: 'Zeit', v: String(Math.round(dur(wk) / 60000)), u: 'min', a: dur(wk), b: pMs, pv: mins(pMs), tol: 60000, f: v => Math.round(v) + ' min', d: per(L => dur(L) / 60000) }
  ];
  const NR = 9, WD = LANG === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['M', 'D', 'M', 'D', 'F', 'S', 'S'];
  const colCls = i => `dcol${i === todayI ? ' now' : ''}${i > todayI ? ' fut' : ''}`;
  const dirOf = t => t.a != null && t.b != null && Math.abs(t.a - t.b) > t.tol ? (t.a > t.b ? 'up' : 'down') : '';
  // v0.35 (Poldi, 13.12.): jede Größe bekommt ihre eigene Form, damit man sie auf einen Blick unterscheidet.
  // Sprünge = volle Balken, Zeit = Ringe, Höhe = Leiter (nur dort).
  const tile = (t, kind) => {
    const mx = Math.max(...t.d, 0) || 1;
    const cols = t.d.map((v, i) => {
      let g;
      if (kind === 'ring') {
        const C = 2 * Math.PI * 9, f = v > 0 ? Math.max(.06, v / mx) : 0;
        g = `<svg class="dring" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" class="rb"/>${f ? `<circle cx="12" cy="12" r="9" class="rf" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg>`;
      } else g = `<div class="dbar"><i style="height:${v > 0 ? Math.max(8, Math.round(v / mx * 100)) : 0}%"></i></div>`;
      return `<div class="${colCls(i)}"${i > todayI ? '' : ` data-tip="${t.f(v)}|${pgWDL(i)}"`}>${g}<span>${WD[i]}</span></div>`; }).join('');
    return `<section class="otile dtile ${dirOf(t)}${catCls(t.l)}"><div class="ohead"><span class="lbl">${t.l}</span></div>` +
      `<div class="dval">${t.v}${t.u ? `<small>${t.u}</small>` : ''}</div>` +
      `<div class="dchart" data-scrub aria-hidden="true">${cols}</div><div class="dprev">Vorwoche bis jetzt ${t.pv}</div></section>`;
  };
  // v0.35 (Poldi, 13.12.): Sprünge und Zeit in einer Zeile, Schnitt und Höhe auf einer Leiter je Tag.
  // Leiter: gefüllt bis zum Schnitt, der Strich auf dem besten Sprung hell abgesetzt.
  const [tJ, tA, tH, tZ] = T, NH = 12, hMax = Math.max(...tH.d, 0) || 1;
  const hCols = tH.d.map((top, i) => { const av = tA.d[i];
    const nA = av > 0 ? Math.max(1, Math.round(av / hMax * NH)) : 0, nT = top > 0 ? Math.max(1, Math.round(top / hMax * NH)) : 0; let r = '';
    for (let k = NH - 1; k >= 0; k--) r += `<i class="${k < nA ? 'on' : ''}${k === nT - 1 ? ' top' : ''}"></i>`;
    return `<div class="${colCls(i)}"${i > todayI || !top ? '' : ` data-tip="Bester ${nf(top)} cm|Schnitt ${nf(av)} cm · ${pgWDL(i)}"`}><div class="drg tall">${r}</div><span>${WD[i]}</span></div>`; }).join('');
  const hTile = `<section class="otile dtile dwide"><div class="ohead"><span class="lbl">Höhe</span></div>` +
    `<div class="dpair"><div><div class="dval">${tH.v}${tH.u ? `<small>${tH.u}</small>` : ''}</div><div class="dkey"><i class="kt"></i>Bester Sprung</div></div>` +
    `<div><div class="dval">${tA.v}${tA.u ? `<small>${tA.u}</small>` : ''}</div><div class="dkey"><i class="ka"></i>Schnitt</div></div></div>` +
    `<div class="dchart" data-scrub aria-hidden="true">${hCols}</div><div class="dprev">Vorwoche bis jetzt ${tH.pv} · Schnitt ${tA.pv}</div></section>`;
  setHTML($('hDetail'), tile(tJ, 'bar') + tile(tZ, 'ring') + hTile);
}
function greeting() {
  const n = profile ? profile.name.trim().split(/\s+/)[0] : '';
  return n ? `Hallo, ${n}` : 'Hallo';
}

// ======================================================================
// v0.30.2: Höhenleiter, Heute, Halten zum Beenden, Sprung im Detail, Teilen-Karte
// ======================================================================
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = x => 1 - Math.pow(1 - x, 5);   // entspricht cubic-bezier(.22,1,.36,1)
// Höhenleiter: 1 Strich = 1 cm, 30–70 cm, nach oben erweitert, wenn jemand höher springt.
// Unter der Höhe weiß, auf der Höhe dicker (orange, wenn acc), darüber --s2. Bestwert gestrichelt, wenn höher.
// pb = { old, mark(), done() }: neuer Bestwert (v0.40). Die Leiter füllt sich bis zur alten Marke, hält kurz und geht dann darüber.
function drawLadder(el, h, best, acc, pb = null) {
  const lo = 30, hi = Math.max(70, Math.ceil(Math.max(h || 0, best || 0) / 10) * 10), n = hi - lo + 1;
  const key = [h, best, acc, n].join('|');
  if (el._key === key) return;   // unverändert: laufende Füllung nicht abbrechen
  el._key = key;
  if (el._n !== n) {
    el.innerHTML = Array.from({ length: n }, (_, k) => `<i${(lo + k) % 10 ? '' : ' class="maj"'}></i>`).join('') + '<b class="bestline" hidden></b>';
    el._n = n;
  }
  const ticks = el.querySelectorAll('i'), at = h == null ? -1 : Math.round(h) - lo;
  const bl = el.querySelector('.bestline'), kb = pb ? Math.round(pb.old) - lo : best == null ? -1 : Math.round(best) - lo;
  bl.hidden = pb ? kb < 0 || RM.matches : !(kb > at && kb >= 0);
  if (!bl.hidden) bl.style.bottom = `calc(${kb / (n - 1)} * (100% - 3px))`;
  const paint = upto => ticks.forEach((t, k) => {
    const on = k === at && upto > at;
    t.classList.toggle('on', k < at && k < upto); t.classList.toggle('at', on); t.classList.toggle('acc', on && acc);
  });
  cancelAnimationFrame(el._raf);
  if (RM.matches || at < 0) { if (pb) pb.done(); return paint(n); }
  const t0 = performance.now(), k0 = Math.max(0, Math.min(kb, at - 1) + 1); let stage = 0;
  const step = now => {
    const t = now - t0; let p = Math.min(1, t / 600);
    if (!pb) paint(Math.round(easeOut(p) * (at + 1)));
    else {
      p = Math.min(1, Math.max(0, t - 700) / 400);
      if (t >= 500 && !stage) { stage = 1; pb.mark(); }
      if (t >= 700 && stage === 1) { stage = 2; bl.hidden = true; pb.done(); }
      paint(t < 700 ? Math.round(easeOut(Math.min(1, t / 500)) * k0) : k0 + Math.round(easeOut(p) * (at + 1 - k0)));
    }
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  paint(0); el._raf = requestAnimationFrame(step);
}

// ---------- v0.33: Veränderung grün oder rot zeigen ----------
// Höchster Sprung vor dem Zeitpunkt t über alle Trainings (except = ein Training, das nicht zählt, z. B. das laufende)
function bestBefore(t, except) {
  let b = null;
  for (const s of realSessions()) { if (s === except) continue; for (const j of jumpsOf(s)) if (j.at < t && (b == null || j.h > b)) b = j.h; }
  return b;
}
const DP_ICON = { 1: '<path d="M6 10.5V1.5M2 5.5 6 1.5 10 5.5"/>', '-1': '<path d="M6 1.5v9M2 6.5 6 10.5 10 6.5"/>', 0: '<path d="M2 6h8"/>' };
const dirOf = (d, tol = .5) => Math.abs(d) < tol ? 0 : d > 0 ? 1 : -1;
// Pille mit Pfeil und Unterschied: „▲ 2,4 cm“ grün, „▼ 1,0 cm“ rot. pb = gefüllt grün (neuer Bestwert)
function dpill(d, { u = 'cm', dec = 1, pb = false, tol = .5 } = {}) {
  const dir = dirOf(d, tol), cls = pb ? 'pb' : dir === 1 ? 'up' : dir === -1 ? 'down' : 'eq';
  const word = dir === 1 ? 'plus' : dir === -1 ? 'minus' : '';
  return `<span class="dp ${cls}"><svg viewBox="0 0 12 12" aria-hidden="true">${DP_ICON[dir]}</svg><span class="vh">${word} </span>${nf(Math.abs(d), dec)}${u ? ' ' + u : ''}</span>`;
}

// ---------- Home: höchster Sprung des letzten Trainingstags, Trends, Liste mit allen Seiten ----------
let todayList = [];
// v0.34: Eine Zeile Fortschritt unter der Begrüßung, immer mit Beleg aus den eigenen Daten.
// Nur Tatsachen aus der Vergangenheit, keine Versprechen. Es wird der stärkste wahre Satz genommen.
function renderMotiv(list) {
  const box = $('hMotiv'); if (!box) return;
  const now = Date.now(), W = 7 * DAY, w0 = startOfWeek();
  const inR = (a, b) => list.filter(s => s.start >= a && s.start < b);
  const hsOf = L => L.flatMap(s => jumpsOf(s).map(j => j.h));
  const top5 = L => { const h = hsOf(L).sort((a, b) => b - a); return h.length >= 5 ? mean(h.slice(0, 5)) : null; };
  const c = [];
  // 1) Höhe: Top-5-Schnitt der letzten 4 Wochen gegen die 4 Wochen davor
  const r1 = v => v == null ? null : Math.round(v * 10) / 10;
  const a = r1(top5(inR(now - 28 * DAY, now + 1))), b = r1(top5(inR(now - 56 * DAY, now - 28 * DAY)));
  if (a != null && b != null && a - b >= 0.5) c.push({ w: 3 + (a - b), t: `Du springst höher als vor einem Monat.`,
    b: `Top 5: ${nf(a, 1)} cm, in den 4 Wochen davor ${nf(b, 1)} cm` });   // 17.12. kürzer: passt auf eine Zeile, Übersicht ohne Scrollen
  // 2) Bestwert in den letzten 14 Tagen
  const all = hsOf(list), best = all.length ? Math.max(...all) : null, bRec = hsOf(inR(now - 14 * DAY, now + 1)), bOld = hsOf(inR(0, now - 14 * DAY));
  if (best != null && bRec.length && bOld.length && Math.max(...bRec) >= best && best > Math.max(...bOld)) c.push({ w: 4, t: `Neuer Bestwert in den letzten zwei Wochen.`,
    b: `${nf(best, 1)} cm, vorher ${nf(Math.max(...bOld), 1)} cm` });
  // 3) Sprünge diese Woche gegen letzte Woche
  const jn = inR(w0, now + 1).reduce((x, s) => x + jumpsOf(s).length, 0), jl = inR(w0 - W, w0).reduce((x, s) => x + jumpsOf(s).length, 0);
  if (jn > jl && jl > 0) c.push({ w: 2 + Math.min(1, (jn - jl) / jl), t: `Diese Woche schon mehr Sprünge als letzte.`, b: `${nf(jn, 0)} Sprünge, letzte Woche ${nf(jl, 0)}` });
  // 4) Wochen in Folge mit Training
  let wk = 0, ws = w0; if (!inR(ws, now + 1).length) ws -= W;
  while (inR(ws, ws + W).length) { wk++; ws -= W; }
  if (wk >= 2) c.push({ w: 1.5 + wk / 10, t: `${wk} Wochen in Folge trainiert.`, b: `Jede Woche trainiert seit ${new Date(ws + W).toLocaleDateString(LOC, { day: 'numeric', month: 'long' })}` });
  // 5) Rückfall: Gesamtzahl als ehrlicher Beleg
  const tj = all.length;
  if (!c.length && list.length) c.push({ w: 0, t: `${nf(list.length, 0)} ${list.length === 1 ? 'Training' : 'Trainings'} mit dem Tracker.`, b: `${nf(tj, 0)} ${tj === 1 ? 'Sprung' : 'Sprünge'} gemessen${best != null ? ', Bestwert ' + nf(best, 1) + ' cm' : ''}` });
  if (!c.length) { box.hidden = true; return; }
  const m = c.sort((x, y) => y.w - x.w)[0];
  $('hMotivT').textContent = m.t; $('hMotivB').textContent = m.b;
  box.hidden = false;
}

// Ein langer Name bräche „Guten Abend, …“ auf zwei Zeilen um, dann scrollt die Übersicht: dafür das kürzere „Hallo, …“
function renderHello() {
  const el = $('hHello'); el.textContent = T(hello());
  if (el.offsetHeight > 1.5 * parseFloat(getComputedStyle(el).lineHeight)) el.textContent = T(greeting());
}
function renderToday() {
  const list = realSessions(), d0 = startOfDay();
  let day = list.filter(s => s.start >= d0);
  if (!day.length && list.length) {   // heute noch nichts: der letzte Trainingstag
    const d1 = startOfDay(Math.max(...list.map(s => s.start)));
    day = list.filter(s => startOfDay(s.start) === d1);
  }
  todayList = day.slice().sort((a, b) => a.start - b.start);
  const J = day.flatMap(jumpsOf), hs = J.map(j => j.h), top = hs.length ? Math.max(...hs) : null;
  const allH = list.flatMap(s => jumpsOf(s).map(j => j.h)), best = allH.length ? Math.max(...allH) : null;
  const isToday = !day.length || startOfDay(day[0].start) === d0;
  $('trainEyebrow').textContent = '';
  // v0.33: Übersicht beginnt mit einer Begrüßung (Tageszeit + Vorname) und dem heutigen Datum
  $('hDate').textContent = new Date().toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  renderHello();
  renderMotiv(list);   // v0.34
  $('tdWhen').textContent = isToday && day.length ? 'Heute' : 'Letztes Training';
  $('tdDate').hidden = isToday;   // 13.12.: oben steht das Datum schon
  $('tdDate').textContent = !day.length ? '' : new Date(day[0].start).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  const tn = $('tdNum'); tn.textContent = top != null ? Math.round(top) : '–';
  if (tn._v !== top) { tn._v = top; if (top != null) { tn.dataset.n = Math.round(top); countUp(tn.parentNode); } }   // v0.40: nur, wenn sich der Wert geändert hat
  drawLadder($('tdLadder'), top, best, true);
  // Eine Zeile zum letzten Trainingstag: Sprünge, Schnitt, Zeit
  const ms = day.reduce((a, s) => a + (s.end ? durOf(s) : 0), 0), min = Math.round(ms / 60000);
  const time = !ms ? '' : min < 60 ? `${Math.max(1, min)} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`;
  $('tdSub').textContent = !day.length ? 'Noch kein Training. Starten kannst du im Tab Training.'
    : [`${J.length} ${J.length === 1 ? 'Sprung' : 'Sprünge'}`, hs.length && `Schnitt ${Math.round(mean(hs))} cm`, time].filter(Boolean).join(' · ');
  // v0.33: Unter der Zahl die Veränderung. Neuer Bestwert: um wie viel über dem alten. Sonst: gegen den letzten Trainingstag davor.
  let dl = '', mood = '';
  if (top != null) {
    const d0s = Math.min(...day.map(s => s.start));
    // nur Trainings, die vor diesem Trainingstag begonnen haben (Sprünge können wenige ms vor dem Trainingsbeginn liegen)
    const pj = list.filter(s => s.start < d0s).flatMap(s => jumpsOf(s).map(j => j.h)), prevBest = pj.length ? Math.max(...pj) : null;
    if (prevBest != null && top > prevBest) {
      dl = dpill(top - prevBest, { pb: true, tol: .05 }) + `<span>neuer Bestwert · vorher ${nf(prevBest)} cm</span>`; mood = 'up';
    } else {
      const prev = list.filter(s => s.start < d0s && jumpsOf(s).length);
      if (prev.length) {
        const d1 = startOfDay(Math.max(...prev.map(s => s.start)));
        const pt = Math.max(...prev.filter(s => startOfDay(s.start) === d1).flatMap(s => jumpsOf(s).map(j => j.h)));
        const dir = dirOf(top - pt);
        dl = dpill(top - pt) + `<span>zum Training davor (${nf(pt)} cm)</span>`; mood = dir === 1 ? 'up' : dir === -1 ? 'down' : '';
      }
    }
  }
  setHTML($('tdDelta'), dl);
  $('idle').dataset.mood = mood;
  renderTrends();
  renderGauges(list, best);
  if (window.labNext) { const n = labNext(); $('hLabT').textContent = n.title; $('hLabM').textContent = `Als Nächstes · ${n.prog} · ${n.min} min`; }   // v0.34
  // Ist eine Sicherung fällig: Punkt an den Initialen (Einstellungen) und ein Wort in der Zeile „Daten und Sicherung“
  const b = backupState(), due = !!(list.length && b.due);
  $('btnMe').dataset.due = due ? '1' : '';
  $('btnMe').setAttribute('aria-label', 'Einstellungen' + (due ? ', Sicherung fällig' : ''));
  $('setDataDue').textContent = due ? (b.last ? 'fällig' : 'noch nie gesichert') : '';
}

// ---------- Trends wie in Apple Fitness: letzte 4 Wochen gegen die 12 Wochen davor ----------
// Pfeil hoch = höher als vorher, runter = niedriger, Strich = etwa gleich. Ohne Wertung durch Farbe.
const TR_NOW = 28, TR_BASE = 84;   // Tage
function trendStats(list, now = Date.now()) {
  const r0 = now - TR_NOW * DAY, b0 = r0 - TR_BASE * DAY;
  const R = list.filter(s => s.start >= r0 && s.start <= now), B = list.filter(s => s.start >= b0 && s.start < r0);
  const first = list.length ? Math.min(...list.map(s => s.start)) : now;
  const bWeeks = (r0 - Math.max(b0, first)) / (7 * DAY);   // nur die Wochen, in denen es schon Trainings gab
  const rWeeks = Math.min(4, Math.max(1, (now - Math.max(r0, first)) / (7 * DAY)));   // wer erst seit 1 Woche trainiert: pro Woche = diese Woche
  const best = L => { const x = L.map(jumpsOf).filter(j => j.length).map(j => Math.max(...j.map(y => y.h))); return x.length ? mean(x) : null; };
  const avg = L => { const x = L.flatMap(s => jumpsOf(s).map(j => j.h)); return x.length ? mean(x) : null; };
  const jumps = L => L.reduce((a, s) => a + jumpsOf(s).length, 0);
  const okH = R.length >= 1 && B.length >= 2, okW = B.length >= 2 && bWeeks >= 2;
  const rows = [
    { k: 'best', l: 'Bester Sprung', pre: 'Ø ', u: 'cm', d: 1, now: R.length ? best(R) : null, before: okH ? best(B) : null, tol: () => .5 },
    { k: 'avg', l: 'Schnitt', u: 'cm', d: 1, now: R.length ? avg(R) : null, before: okH ? avg(B) : null, tol: () => .5 },
    { k: 'jw', l: 'Sprünge', u: 'pro Woche', d: 0, now: R.length ? jumps(R) / rWeeks : null, before: okW ? jumps(B) / bWeeks : null, tol: b => Math.max(1, b * .1) },
    { k: 'tw', l: 'Trainings', u: 'pro Woche', d: 1, now: R.length ? R.length / rWeeks : null, before: okW ? B.length / bWeeks : null, tol: b => Math.max(.25, b * .1) }
  ];
  for (const r of rows) r.dir = r.now == null || r.before == null ? null : Math.abs(r.now - r.before) < r.tol(r.before) ? 0 : r.now > r.before ? 1 : -1;
  return rows;
}
const TR_ICON = { 1: '<path d="M6 11V1.5M1.5 6 6 1.5 10.5 6"/>', '-1': '<path d="M6 1v9.5M1.5 6 6 10.5 10.5 6"/>', 0: '<path d="M1 6h10"/>' };
// Ohne Vergleich (oder gleich geblieben) steht ein Strich im Kreis, nie ein leerer Kreis
const trIcon = dir => `<svg class="tar" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.5"/><g transform="translate(6 6)">${TR_ICON[dir ?? 0]}</g></svg>`;
const trCls = dir => dir === 1 ? 'up' : dir === -1 ? 'down' : dir === 0 ? 'eq' : 'na';
const trWord = dir => dir === 1 ? 'höher' : dir === -1 ? 'niedriger' : 'gleich';
function renderTrends() {
  const T = trendStats(realSessions()), ok = T.filter(r => r.dir != null);
  const cnt = d => ok.filter(r => r.dir === d).length;
  const sum = !ok.length ? 'Vergleich ab 2 Trainings vor mehr als 4 Wochen'
    : '4 Wochen gegen die 12 davor: ' + [[1, 'höher'], [0, 'gleich'], [-1, 'niedriger']].filter(([d]) => cnt(d)).map(([d, w]) => `${cnt(d)} ${w}`).join(', ');
  setHTML($('statTrends'), `<div class="tsum">${sum}</div>` + trGrid(T));
  // v0.32: kein aria-label mehr, das den sichtbaren Text ersetzt; die Richtung steht als unsichtbarer Text in jeder Kachel
}
// Bester Sprung (pre 'Ø') ist der Schnitt der besten Sprünge je Training: ein einzelner Ausreißer kippt den Trend nicht,
// und 12 Wochen haben nicht automatisch den höheren Höchstwert als 4. Deshalb weicht er von „Bestwerte“ ab.
// v0.35: jede Messgröße hat ihre Farbkarte (DESIGN.md, Erweiterung 13.12.). Farbe = Kategorie, nie gut oder schlecht.
const CAT = { 'Bester Sprung': 'hoehe', 'Höhe': 'hoehe', 'Schnitt': 'schnitt', 'Sprünge': 'spruenge', 'Trainings': 'trainings', 'Zeit': 'zeit' };
const catCls = () => '';   // 13.12. abends: Farbkarten auf Poldis Wunsch wieder raus, Karten wie v0.34
const trGrid = T => '<div class="tg">' + T.map(r => `<div class="tc ${trCls(r.dir)}${catCls(r.l)}">` +
  `<div class="lbl">${trIcon(r.dir)}${esc(r.l)}${r.dir == null ? '' : `<span class="vh">: ${trWord(r.dir)},</span>`}</div>` +
  `<div class="tv">${r.now == null ? '–' : (r.pre || '') + nf(r.now, r.d)}${r.u && r.now != null ? `<small>${r.u}</small>` : ''}</div>` +
  `<div class="tb">${r.before != null ? trDelta(r) + 'vorher ' + (r.pre || '') + nf(r.before, r.d) : r.now == null ? 'noch keine Daten' : 'noch kein Vergleich'}</div></div>`).join('') + '</div>';
// v0.33: Unterschied in Grün oder Rot vor dem alten Wert, z. B. „+3,9 · vorher Ø 46,2“
const trDelta = r => r.dir == null || r.now == null ? '' : `<span class="dd">${r.now - r.before >= 0 ? '+' : '−'}${nf(Math.abs(r.now - r.before), r.d)}</span> · `;

// ---------- Beenden nur per Halten (1,2 s), damit ein Stoß oder Wischer das Training nicht beendet ----------
// Striche wie auf der Höhenleiter laufen über den Knopf. Bewegung und Vibration gehen als fertiger Ablauf an Browser und System,
// darum ruckelt nichts, auch wenn die App gerade Sprünge rechnet.
// Losgelassen vor der Zeit: tap. Das entscheidet schon der Finger, denn nach einem langsamen Tipp (ab etwa 0,5 s) schickt Android keinen Klick.
// btn._up: Zeitpunkt der letzten Berührung, ein Klick gleich danach zählt nicht noch einmal
function holdTo(btn, ms, done, tap, active = () => true) {
  const N = 32, TIP = 7, LEAD = .07, step = ms / (1 - LEAD) / (N + TIP);   // TIP: so viele Striche wachsen gleichzeitig. LEAD: steht beim Aufsetzen sofort da
  const fill = btn.querySelector('.fill'); fill.innerHTML = '<i></i>'.repeat(N); const bars = [...fill.children];
  let t0 = 0, timers = [];
  const run = (el, frames, duration, delay) => { el.getAnimations().forEach(a => a.cancel()); el.animate(frames, { duration, delay, fill: 'both' }); };
  const off = () => { timers.forEach(clearTimeout); timers = []; btn.classList.remove('end'); };
  // losgelassen: Die Striche ziehen sich von vorn nach hinten zurück
  const reset = () => { off(); FaltumNative.hold(0);
    const at = bars.map(b => getComputedStyle(b).transform), n = at.filter(m => !/^matrix\(0, 0, 0, 0/.test(m)).length;
    bars.forEach((b, k) => run(b, [{ transform: at[k] }, { transform: 'scale(0)' }], 140, 160 * Math.max(0, n - 1 - k) / Math.max(1, n))); };
  const finish = () => { off(); haptic('heavy'); done(); bars.forEach(b => b.getAnimations().forEach(a => a.cancel())); };
  btn.addEventListener('pointerdown', e => {
    if (!active()) return;
    e.preventDefault(); t0 = e.timeStamp; FaltumNative.hold(ms);
    bars.forEach((b, k) => run(b, [{ transform: 'scale(0)' }, { transform: 'scale(.16, .25)', offset: .02 }, { transform: 'scale(1)' }], TIP * step, k * step - LEAD * ms / (1 - LEAD)));
    timers = [setTimeout(() => btn.classList.add('end'), 250), setTimeout(finish, ms)];
  });
  btn.addEventListener('pointerup', e => { btn._up = performance.now(); if (!timers.length) return; if (e.timeStamp - t0 >= ms) finish(); else { reset(); tap(); } });   // hakt die App kurz, zählt die Zeit des Fingers
  ['pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, () => { if (timers.length) reset(); }));
  btn.addEventListener('contextmenu', e => e.preventDefault());
}

// ---------- Ein Sprung im Detail: Höhe, Flugkurve, Flugzeit, Absprung, zuerst gelandet ----------
let heroJump = null, jdJump = null;
// Flugzeit eines Fußes aus seiner Sensorhöhe (der Sensor rechnet h = g·t²/8)
const footFlight = h => h != null && h > 0 ? Math.sqrt(8 * (h / 100) / G) * 1000 : null;
function jumpFacts(j) {
  const both = j.feet === 'B' && j.toL != null && j.toR != null;
  const order = (a, b) => Math.abs(a - b) <= 10 ? ['L+R', 'gleich'] : a < b ? ['L', `${Math.round(b - a)} ms früher`] : ['R', `${Math.round(a - b)} ms früher`];
  const off = both ? order(j.toL, j.toR) : j.feet === 'L' || j.feet === 'R' ? [j.feet, 'ein Fuß'] : ['–', ''];
  const fL = footFlight(j.hLRaw ?? j.hL), fR = footFlight(j.hRRaw ?? j.hR);
  const land = both && fL && fR ? order(j.toL + fL, j.toR + fR) : ['–', ''];
  return { off, land };
}
function openJump(j) {
  if (!j) return;
  jdJump = j;
  $('jdLabel').textContent = new Date(j.at).toLocaleString(LOC, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + (j.label ? ' · ' + j.label : '');
  $('jdNum').textContent = nf(j.h);
  const f = jumpFacts(j), drop = settings.landDrop || 0, free = G * (j.flight / 1000) ** 2 / 8 * 100;
  setHTML($('jdTrio'), [['Flugzeit', j.flight, 'ms'], ['Absprung', ...f.off], ['Zuerst gelandet', ...f.land]]
    .map(([l, v, u]) => `<div><div class="lbl">${l}</div><div class="v2">${esc(v)}</div>${u ? `<div class="u">${esc(u)}</div>` : ''}</div>`).join(''));
  $('jdNote').textContent = `Aus ${j.flight} ms Flugzeit: h = g·t²/8 = ${nf(free)} cm.` +
    (drop ? ` Eingerechnet: Landung ${nf(drop, 0)} cm tiefer als der Absprung, das ergibt ${nf(j.h)} cm.` : '') +
    (f.land[0] !== '–' ? ' Landung je Fuß aus der Sensorhöhe berechnet.' : '');
  $('jdet').hidden = false; document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => drawCurve($('jdCurve'), j));
}
function closeJump() { $('jdet').hidden = true; document.body.style.overflow = ''; }
// Flugkurve: Wurfparabel aus Höhe und Flugzeit. Steigen sqrt(2h/g), der Rest ist Fallen bis zur Landung.
function drawCurve(c, j) {
  const { g, w, h } = setupCanvas(c), cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  const T = j.flight / 1000, H = j.h / 100, up = Math.min(T, Math.sqrt(2 * H / G)), v0 = G * up;
  const yEnd = v0 * T - G * T * T / 2;           // Landehöhe gegenüber dem Absprung (negativ = tiefer)
  const pad = T * .18, x = t => (t + pad) / (T + 2 * pad) * w;
  const lo = Math.min(0, yEnd), top = 18, bot = h - 22, y = m => bot - (m - lo) / (H - lo) * (bot - top);
  g.fillStyle = v('--s1'); g.fillRect(x(0), 0, x(T) - x(0), h);      // Flugphase etwas heller
  g.strokeStyle = v('--hair'); g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, Math.round(y(0)) + .5); g.lineTo(w, Math.round(y(0)) + .5); g.stroke();
  g.strokeStyle = v('--t'); g.lineWidth = 2; g.beginPath();
  g.moveTo(0, y(0)); g.lineTo(x(0), y(0));
  for (let k = 0; k <= 60; k++) { const t = T * k / 60; g.lineTo(x(t), y(v0 * t - G * t * t / 2)); }
  g.lineTo(w, y(yEnd)); g.stroke();
  g.fillStyle = v('--acc-o'); g.beginPath(); g.arc(x(up), y(H), 5, 0, 7); g.fill();
  g.fillStyle = v('--t3'); g.font = '600 10px ' + v('--font');
  g.textAlign = 'left'; g.fillText('ABSPRUNG', x(0) + 4, h - 6);
  g.textAlign = 'right'; g.fillText('LANDUNG', x(T) - 4, h - 6);
}

// ---------- Teilen-Karte: 1080 × 1920, schwarz, Leiter links, Zahl rechts ----------
const PROTOTYP = true;   // solange der Sensor ein Prototyp ist, steht "Testwert · Prototyp" auf der Karte
let shareBlob = null;
async function openShare(j) {
  if (!j) return;
  await document.fonts.load('200 100px Inter').catch(() => {});
  const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), F = 'Inter, -apple-system, system-ui, sans-serif', sp = px => { if ('letterSpacing' in g) g.letterSpacing = px + 'px'; };
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(680, 1120, 0, 680, 1120, 640);
  glow.addColorStop(0, 'rgba(255,255,255,.07)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.save(); g.translate(96, 110); g.scale(1.05, 1.05); g.translate(-12.97, 1); g.fillStyle = '#fff'; MARK_D.forEach(d => g.fill(new Path2D(d))); g.restore();
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; sp(-1);
  g.font = `300 76px ${F}`; g.fillText('How high do you', 96, 400); g.fillText('really jump?', 96, 490);
  // Leiter: 30–70 cm (oder höher), der Strich auf der Höhe orange
  const lo = 30, hi = Math.max(70, Math.ceil(j.h / 10) * 10), y0 = 1540, y1 = 700, at = Math.round(j.h) - lo;
  for (let k = 0; k <= hi - lo; k++) {
    const yy = y0 - k * (y0 - y1) / (hi - lo), maj = (lo + k) % 10 === 0;
    g.fillStyle = k === at ? '#ff6a2b' : k < at ? '#fff' : '#1a1a1a';
    g.fillRect(96, Math.round(yy) - (k === at ? 4 : 2), k === at || maj ? 150 : 90, k === at ? 8 : 4);
  }
  g.textAlign = 'right'; sp(-10); g.fillStyle = '#fff';
  g.font = `200 520px ${F}`; g.fillText(String(Math.round(j.h)), 1000, 1360);
  sp(0); g.font = `500 52px ${F}`; g.fillStyle = 'rgba(255,255,255,.62)'; g.fillText('cm', 1000, 1450);
  g.font = `600 30px ${F}`; sp(4); g.fillStyle = 'rgba(255,255,255,.5)';
  g.fillText(new Date(j.at).toLocaleDateString(LOC, { day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase(), 1000, 860);
  g.textAlign = 'left';
  if (PROTOTYP) g.fillText('TESTWERT · PROTOTYP', 96, 1660);
  sp(0); g.fillStyle = '#fff'; g.font = `500 48px ${F}`; g.fillText('Faltum', 96, 1810);
  g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,.62)'; g.font = `400 40px ${F}`; g.fillText('faltumtracker.de', 984, 1810);
  shareBlob = await new Promise(r => c.toBlob(r, 'image/png'));
  if (!shareBlob) return toast('Das Bild ließ sich nicht erstellen. Noch einmal versuchen.', 4000);
  const img = $('shImg'); if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(shareBlob);
  const f = new File([shareBlob], 'faltum-sprung.png', { type: 'image/png' });
  const canFile = NATIVE || (navigator.canShare && navigator.canShare({ files: [f] }));
  $('shGo').textContent = canFile ? 'Teilen' : 'Bild speichern';
  $('shHint').textContent = PROTOTYP ? 'Mit Prototyp-Sensor gemessen, deshalb steht „Testwert“ auf dem Bild.' : '';
  $('shareBg').hidden = false; document.body.style.overflow = 'hidden';
}
function closeShare() { $('shareBg').hidden = true; document.body.style.overflow = $('jdet').hidden ? '' : 'hidden'; }
async function doShare() {
  if (!shareBlob) return;
  const name = 'faltum-sprung.png', f = new File([shareBlob], name, { type: 'image/png' });
  try {
    if (NATIVE) {
      const b64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(shareBlob); });
      return await FaltumNative.shareImage(name, b64, 'Sprung teilen');
    }
    if (navigator.canShare && navigator.canShare({ files: [f] })) return await navigator.share({ files: [f] });
    const a = document.createElement('a'); a.href = $('shImg').src; a.download = name; a.click();
  } catch (e) { if (e.name !== 'AbortError') toast('Teilen ging nicht: ' + (e.message || e), 5000); }
}

// ---------- Wischen: auf Home nach links zum Verlauf, im Verlauf nach rechts zurück ----------
function swipeNav(el, dir, ok, go) {
  let x0 = null, y0 = 0;
  el.addEventListener('touchstart', e => {
    const t = e.touches[0];
    x0 = e.touches.length === 1 && ok() && !e.target.closest('.swrow, canvas, input, select, .seg, .mcal') ? t.clientX : null; y0 = t.clientY;
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) / 2 && Math.sign(dx) === dir) go();
  }, { passive: true });
}

// ======================================================================
// Lernmodus: jeder erkannte Sprung wird nacheinander zum Bestätigen angezeigt
// ======================================================================
let learnOpen = false;
let learnUndo = [];          // zuletzt markierte Sprünge, für "Rückgängig"

const learnQueue = () => !session || !session.learnFrom ? []
  : session.jumps.filter(j => j.at >= session.learnFrom && !j.label && !j.fake && !j.skip);

function openLearn() {
  viewed = null; learnOpen = true; $('learn').hidden = false;
  if (session && !session.learnFrom) { session.learnFrom = Date.now(); markDirty(true); }
  renderLearn();
}
function closeLearn() { learnOpen = false; $('learn').hidden = true; renderAll(); }

function learnStart() {
  if (!session) startSession();
  session.learnFrom = Date.now();
  learnUndo = [];
  markDirty(true); renderLearn();
}

// Markiert wird immer der Sprung, der gerade angezeigt wird (nicht eine Stelle in der Liste:
// nachgeladene ältere Sprünge schieben sich sonst davor).
function learnMark(j, label) {
  if (!session || !j) return;
  if (label !== FAKE && j.pred) j.hit = j.pred === label;   // Trefferquote der Erkennung
  setLabel(session, j, label);
  learnUndo.push(j);
  renderLearn();
}

function learnSkip(j) { if (!j) return; j.skip = true; learnUndo.push(j); markDirty(true); renderLearn(); }

function learnUndoLast() {
  const j = learnUndo.pop();
  if (!j || !session || !session.jumps.includes(j)) return;
  j.skip = false; delete j.hit;
  setLabel(session, j, null);
  j.manual = false; checkSingle(j);
  renderLearn();
}

// Sensoranzeige im Lernmodus (läuft jede Sekunde, darum ohne die Knöpfe)
function renderLearnSensors() {
  if (!learnOpen) return;
  setHTML($('lDots'), markSvg());
  $('lSensorHint').textContent = sensors.size ? (sensors.size === 1 ? '1 Sensor verbunden.' : `${sensors.size} Sensoren verbunden.`) : 'Noch kein Sensor verbunden.';
}

function renderLearn() {
  if (!learnOpen) return;
  renderLearnSensors();
  const running = !!(session && session.learnFrom);
  $('lStart').hidden = running; $('lRun').hidden = !running;
  if (!running) {
    $('lBtnStart').textContent = session ? 'Lernen im laufenden Training starten' : 'Training starten';
    return;
  }
  const q = learnQueue(), j = q[0] || null;
  const grid = $('lGrid');
  if (!grid.children.length) for (const t of [...TYPES, FAKE]) {   // Knöpfe einmal anlegen, danach nur auffrischen
    const b = document.createElement('button');
    b.dataset.t = t; b.textContent = t === FAKE ? 'Kein Sprung (Fehlerkennung)' : t;
    if (t === FAKE) b.classList.add('wide');
    b.onclick = () => learnMark(grid.j, t);
    grid.appendChild(b);
  }
  grid.j = j;
  for (const b of grid.children) {
    const pred = !!j && j.pred === b.dataset.t;
    b.classList.toggle('pred', pred);
    b.disabled = !j;
  }
  if (j) {
    $('lHead').textContent = `Sprung um ${fmtTime(j.at)}` + (q.length > 1 ? ` · noch ${q.length - 1} weitere offen` : '');
    $('lNum').className = 'num'; $('lNum').textContent = nf(j.h) + ' cm';
    const a = j.app, parts = [FEET_TXT[j.feet]];
    if (a) {
      parts.push(a.n ? `${a.n} ${a.n === 1 ? 'Anlaufschritt' : 'Anlaufschritte'}` : 'ohne Anlauf');
      if (a.gaps && a.gaps.length) parts.push(`Rhythmus ${a.gaps.join(' / ')} ms`);
      if (a.rest != null) parts.push(a.rest >= 30000 ? 'vorher lange Ruhe' : `${nf(a.rest / 1000)} s Ruhe davor`);
      if (a.lat != null) parts.push(a.lat >= 0.5 ? 'eher seitlich' : 'eher vorwärts');
    }
    if (j.contact) parts.push(`Kontakt ${j.contact} ms` + (rsiOf(j) ? ` · RSI ${nf(rsiOf(j), 2)}` : ''));
    $('lSub').textContent = parts.join(' · ');
  } else {
    $('lHead').textContent = '';
    $('lNum').className = 'num wait'; $('lNum').textContent = 'Warte auf die nächste Bewegung …';
    $('lSub').textContent = '';
  }
  $('lSkip').disabled = !j;
  $('lUndo').disabled = !learnUndo.length;
  // Fortschritt
  const marked = session.jumps.filter(x => x.at >= session.learnFrom && (x.label || x.fake));
  const hits = marked.filter(x => x.hit != null).slice(-20);
  const T = trainingSet();
  $('lStats').textContent = `${marked.length} markiert in diesem Training · ` +
    (hits.length ? `Tipp war ${hits.filter(x => x.hit).length} von ${hits.length} Mal richtig (letzte 20) · ` : '') +
    (T.X.length >= 10 && T.classes >= 2 ? `Erkennung gelernt aus ${T.X.length} Sprüngen` : `feste Regeln, lernt ab 10 markierten (${T.X.length}/10)`);
  $('lTime').textContent = fmtDur(durOf(session));
}

// ======================================================================
// Export
// ======================================================================
// Ergebnis: false, wenn das Teilen in der App abgebrochen wurde oder scheiterte.
async function download(name, text, type) {
  if (NATIVE) return FaltumNative.shareFile(name, text, name).catch(e => { toast('Teilen ging nicht: ' + (e.message || e), 5000); return false; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

function exportCsv(ses) {
  const n = v => v == null ? '' : String(Math.round(v * 100) / 100).replace('.', ',');
  const lines = ['zeit;art;markiert;fuss;hoehe_cm;hoehe_roh_cm;flug_ms;landung_g;anschlag;kontakt_ms;rsi;anlaufschritte;rhythmus_ms;anlauf_ms;seitlich;hoehe_L;hoehe_R;landung_L;landung_R;kontakt_L;kontakt_R;stemm_ms'];
  for (const j of ses.jumps) {
    const a = j.app || {};
    lines.push([new Date(j.at).toISOString(), typeOf(j), (j.label || j.fake) ? 'ja' : 'nein', FEET_TXT[j.feet], n(j.h), n(j.hRaw), j.flight, n(j.peak),
                j.clipped ? 'ja' : '', j.contact || '', n(rsiOf(j)), a.n ?? '', (a.gaps || []).join(' '), a.dur || '', n(a.lat),
                n(j.hL), n(j.hR), n(j.peakL), n(j.peakR), j.contactL || '', j.contactR || '', plantGapOf(j) ?? ''].join(';'));
  }
  const stamp = new Date(ses.start).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  download(`training-${stamp}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}

function exportBackup() {
  const slug = (profile ? profile.name : 'profil').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-');
  // Ob die Datei danach wirklich irgendwo liegt, sieht die App nicht. Gezählt wird ein Download oder ein nicht abgebrochenes Teilen.
  download(`faltumtracker-${slug}.json`, JSON.stringify({ exportiert: new Date().toISOString(), profil: profile ? profile.name : null, trainings: saved }), 'application/json')
    .then(ok => { if (ok && profile) { saveLS(backupKey(), Date.now()); renderAll(); } });
}
const backupKey = () => 'ft_backup:' + (profile ? profile.id : 'none');
// Die Trainings liegen nur auf dem Handy: nach 30 Tagen ohne Sicherung und mit neuen Trainings erinnern.
function backupState() {
  const last = loadLS(backupKey(), null), real = saved.filter(s => !s.demo);
  return { last, real: real.length, due: real.length >= 3 && Date.now() - (last || 0) > 30 * DAY && real[0].start > (last || 0) };
}
function renderBackupInfo() {
  const b = backupState();
  $('backupInfo').textContent = !b.real ? '' : (b.last ? `Zuletzt gesichert ${agoText(b.last)}.` : 'Noch nie gesichert.') +
    ' Leg die Datei ab und zu woanders ab, z. B. in deiner Cloud.';
}

// ======================================================================
// Demo ohne Hardware: erzeugt Schritte und Sprünge wie die Firmware v2
// ======================================================================
// Die Demo-Sensoren verhalten sich wie die Firmware v3: Puffer, Zeitsignal, Nachliefern.
// demoOffline(true/false) simuliert einen Verbindungsabbruch (z. B. Bildschirm aus).
const u16b = v => [v & 255, (v >> 8) & 255], u32b = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];

function makeDemoSensor(side, t0) {
  const s = newSensor('demo-' + side, 'VB-Schuh-' + side, true);
  s.status = 'verbunden'; s.needReplay = true;
  const ring = [];
  const deliver = bytes => { if (!s.offline && sensors.has(s.key)) s.onEvent({ target: { value: new DataView(new Uint8Array(bytes).buffer) } }); };
  s.fwNow = () => Date.now() - t0;
  s.emit = bytes => { ring.push(bytes); if (ring.length > 6000) ring.shift(); deliver(bytes); };
  s.ctrl = { writeValue: async u8 => {
    if (u8[0] === 5) return demoCal(s, deliver);
    if (u8[0] === 8) { if (s.calTimers) s.calTimers.forEach(clearTimeout); deliver([9, 6, 5]); return; }
    if (u8[0] !== 2) return;
    const from = new DataView(u8.buffer).getUint32(1, true);
    const snap = ring.slice(), endT = snap.length ? new DataView(new Uint8Array(snap[snap.length - 1]).buffer).getUint32(1, true) : 0;
    let n = 0;
    for (const rec of snap) {
      if (new DataView(new Uint8Array(rec).buffer).getUint32(1, true) < from) continue;
      const c = rec.slice(); c[c.length - 1] |= 0x80;
      setTimeout(() => deliver(c), n * 4); n++;
    }
    setTimeout(() => deliver([8, ...u32b(endT), ...u16b(n)]), n * 4 + 5);
  } };
  const rssi = () => (-58 - Math.round(Math.random() * 20)) & 255;
  const t0b = Date.now();
  const batt = () => {                                         // simulierter Akku
    const sec = (Date.now() - t0b) / 1000;
    if (side === 'L') return sec < 15 ? { chg: 1, pct: 74, mv: 4160 } : { chg: 0, pct: Math.max(0, 74 - Math.floor((sec - 15) / 60)), mv: 3980 - Math.floor(sec / 10) };
    // v0.33: Demo-Akku bleibt im grünen Bereich (vorher fiel rechts von 19 % ab, die Demo zeigte immer „Akku fast leer“)
    const pct = Math.max(60, 86 - Math.floor(sec / 120));
    return { chg: 0, pct, mv: 4050 - Math.min(150, Math.floor(sec / 20)) };
  };
  s.hasBatt = true;
  s.syncTimer = setInterval(() => {
    if (!sensors.has(s.key)) { clearInterval(s.syncTimer); return; }
    const b = batt();
    const i16 = v => u16b(Math.round(v * 10000) & 0xffff);
    deliver([7, ...u32b(s.fwNow()), 0, 0, rssi(), b.chg | 2, b.pct, ...u16b(b.mv), ...i16(0), ...i16(0), ...i16(1), 2]);
    if (!b.chg && b.pct !== s.demoPct) { s.demoPct = b.pct; onBattLevel(s, b.pct); }
  }, 1000);
  setTimeout(() => deliver([7, ...u32b(s.fwNow())]), 50);
  return s;
}

function demoOffline(off) {
  for (const s of sensors.values()) if (s.demo) {
    s.offline = off;
    if (off) { s.status = 'getrennt'; s.replaying = false; }
    else { s.status = 'verbunden'; s.offs = []; s.needReplay = true; s.liveMax = 0; }
  }
  renderSensors();
}

function startDemo() {
  if (!DEMO) return;
  if (session && !session.demo) { session.demo = true; markDirty(true); }   // gemischte Daten zählen nicht in der Rangliste
  const t0 = Date.now() - 5000;                                   // Sensoruhr läuft "seit dem Einschalten"
  for (const side of ['L', 'R']) if (!sensors.has('demo-' + side)) sensors.set('demo-' + side, makeDemoSensor(side, t0));
  renderSensors();
  const L = sensors.get('demo-L'), R = sensors.get('demo-R');
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sendStep = (s, at, sideways) => {
    const g = sideways ? [rnd(150, 300), rnd(120, 260), rnd(150, 300)] : [rnd(80, 200), rnd(500, 900), rnd(80, 200)];
    s.emit([5, ...u32b(at - t0), ...u16b(Math.round(rnd(2, 5) * 100)), ...u16b(400), ...g.map(x => Math.round(x / 10)), 0]);
  };
  const sendJump = (s, landAt, flight, h, peak, contact) => {
    s.emit([6, ...u32b(landAt - t0), ...u16b(flight), ...u16b(Math.round(h * 10)),
      ...u16b(Math.round(peak * 100)), ...u16b(contact), peak >= 15.8 ? 1 : 0]);
  };
  const tick = () => {
    if (!sensors.has('demo-L')) return;
    // v0.36: Während eines Workouts erzeugt workout.js passende Bewegungen, hier keine Volleyball-Sprünge
    if (window.FaltumWorkout && FaltumWorkout.active() && tab === 'lab') { L.demoTimer = setTimeout(tick, 2000); return; }
    const kind = Math.random();
    const now = Date.now();
    let steps = [], h, sideways = false;
    if (kind < 0.5 || kind >= 0.8) {          // Angriff oder Aufschlag: 3-4 Schritte, letzter schnell
      const serve = kind >= 0.8;
      let t = now;
      if (serve) t += 4500;                   // Aufschlag: vorher ruhig stehen
      else { steps.push(t, t + 350); t += 1350; }   // Angriff: vorher in Bewegung (Lösen vom Netz)
      const n = Math.random() < 0.5 ? 3 : 4;
      const gaps = [];
      for (let i = 0; i < n - 1; i++) gaps.push(i === n - 2 ? rnd(90, 220) : rnd(350, 550));
      const lastGap = gaps[gaps.length - 1];
      for (let i = 0; i < n; i++) { steps.push(t); t += gaps[i] || 0; }
      h = (serve ? 32 : 38) + (220 - lastGap) * 0.06 + rnd(-5, 5);   // kürzerer Schlussschritt -> höher (für die Auswertung)
    } else {                                  // Block: 0-2 seitliche Schritte
      const n = Math.floor(rnd(0, 3)); let t = now;
      for (let i = 0; i < n; i++) { steps.push(t); t += rnd(250, 400); }
      h = rnd(22, 34); sideways = true;
    }
    steps.forEach((t, i) => setTimeout(() => sendStep(i % 2 ? R : L, t, sideways), Math.max(0, t - now) + 35));
    const lastStep = steps.length ? steps[steps.length - 1] : now;
    const contact = steps.length ? Math.round(rnd(180, 320)) : 0;
    const stem = sideways ? rnd(-25, 25) : rnd(80, 180);   // Angriff/Aufschlag: rechts setzt vorher auf
    const takeoff = lastStep + (contact || 300);
    const flight = Math.round(Math.sqrt(8 * h / 100 / G) * 1000);
    const land = takeoff + flight, peak = rnd(4, 11);
    const landR = land + Math.round(rnd(5, 60));
    setTimeout(() => sendJump(L, land, flight, h, peak, contact), land - now + 85);
    setTimeout(() => sendJump(R, landR, flight + Math.round(rnd(-10, 10)), h + rnd(-1, 1), peak * rnd(0.8, 1.2),
                              contact ? contact + Math.round(stem + (landR - land)) : 0), landR - now + 85);
    // ein paar Schritte zwischendurch (Laufen)
    for (let i = 0; i < 6; i++) { const t = land + 900 + i * 380; setTimeout(() => sendStep(i % 2 ? R : L, t, Math.random() < 0.3), t - now + 35); }
    L.demoTimer = setTimeout(tick, land - now + rnd(3500, 6000));
  };
  tick();
}

// ======================================================================
// Einstellungen und Schrittlänge messen
// ======================================================================
// Startwert der Schrittlänge aus der Körpergröße (Faustregel: etwa 0,415 × Größe)
const stepFromHeight = cm => Math.round(cm * 0.415) / 100;

// Dezimalzahlen in den Einstellungen mit Komma anzeigen und annehmen
const fmtIn = v => v == null || v === '' ? '' : String(v).replace('.', ',');
const numIn = v => parseFloat(String(v).replace(',', '.'));
function fillSettings() {
  $('inMass').value = fmtIn(settings.mass); $('inStep').value = fmtIn(settings.stepLen); $('inDrop').value = fmtIn(settings.landDrop ?? 5);
  $('inName').value = profile ? profile.name : '';
  $('inHeight').value = profile && profile.height ? profile.height : '';
  $('inWeekGoal').value = weekGoal();
  $('inPos').value = profile && profile.pos || ''; $('inGoal').value = profile && profile.goal || ''; $('inDays').value = profile && profile.days || '';
}

function initSettings() {
  fillSettings();
  $('lookSeg').onclick = e => {
    const b = e.target.closest('[data-look]'); if (!b) return;
    try { localStorage.setItem('ft_look', b.dataset.look); } catch {}
    haptic('light'); applyTheme(); renderAll();
  };
  // v0.35: Sprache (i18n.js). Neu laden, damit alle Texte und Datumsformate in der neuen Sprache stehen.
  document.querySelectorAll('#langSeg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.lang === LANG_PREF)));
  $('langSeg').onclick = e => {
    const b = e.target.closest('[data-lang]'); if (!b || b.dataset.lang === LANG_PREF) return;
    if (session) { toast('Beende erst das laufende Training.'); return; }
    try { localStorage.setItem('ft_lang', b.dataset.lang); } catch {}
    haptic('light'); location.reload();
  };
  $('inPos').onchange = e => { if (profile) { profile.pos = e.target.value; saveProfiles(); } };
  $('inWeekGoal').onchange = e => { const v = Math.round(numIn(e.target.value)); if (profile && v >= 1 && v <= 14) { profile.weekGoal = v; saveProfiles(); renderAll(); } else fillSettings(); };
  $('inGoal').onchange = e => { if (profile) { profile.goal = e.target.value.trim(); saveProfiles(); } };
  $('inDays').onchange = e => { if (profile) { profile.days = e.target.value.trim(); saveProfiles(); } };
  $('inName').onchange = e => {
    const v = e.target.value.trim();
    if (profiles.some(p => p !== profile && p.name.toLowerCase() === v.toLowerCase())) { toast('Diesen Namen gibt es schon.'); fillSettings(); return; }
    if (profile && v) { profile.name = v; saveProfiles(); renderProfileChip(); } else fillSettings();
  };
  $('inMass').onchange = e => { const v = numIn(e.target.value); if (v >= 30 && v <= 200) { settings.mass = v; saveProfiles(); renderAll(); } else fillSettings(); };
  $('inHeight').onchange = e => {
    const v = parseFloat(e.target.value);
    if (!(v >= 120 && v <= 230)) { toast('Bitte eine Größe zwischen 120 und 230 cm eingeben.'); fillSettings(); return; }
    profile.height = v;
    if (!profile.stepMeasured) { settings.stepLen = stepFromHeight(v); }
    saveProfiles(); fillSettings(); renderAll();
  };
  $('inStep').onchange = e => { const v = numIn(e.target.value); if (v > 0 && v <= 2) { settings.stepLen = v; settings.stepMeasured = true; saveProfiles(); fillSettings(); renderAll(); } else fillSettings(); };
  $('inDrop').onchange = e => { const v = numIn(e.target.value); if (v >= 0 && v <= 20) { settings.landDrop = v; saveProfiles(); recorrectAll(); } else fillSettings(); };
  $('btnCalib').onclick = () => {
    if (!calib) { calib = { count: 0, sides: new Set() }; $('btnCalib').textContent = 'Fertig (0 Schritte)'; return; }
    const c = calib; calib = null; $('btnCalib').textContent = 'Schrittlänge messen';
    const steps = c.count * (c.sides.size === 1 ? 2 : 1);
    if (steps < 6) { toast(`Nur ${steps} Schritte erkannt, mindestens 6 nötig. Noch einmal messen und dabei normal gehen.`, 5000); return; }
    const d = parseFloat(String(prompt(`${steps} Schritte erkannt. Wie viele Meter bist du gelaufen?`, '18')).replace(',', '.'));
    if (!(d > 0)) return;
    settings.stepLen = Math.round(d / steps * 100) / 100; settings.stepMeasured = true;
    $('inStep').value = fmtIn(settings.stepLen); saveProfiles();
    renderAll();
  };
}

// ======================================================================
// Profile und Farbschema
// ======================================================================
// 13.12.2026: Erscheinungsbild Automatisch (wie das Handy), Hell oder Dunkel. Gilt für das Gerät, nicht je Profil.
// profile.theme (Sensorfarbe) bleibt gespeichert (Rangliste), wirkt aber nicht auf die Farben.
const LOOK_MQ = matchMedia('(prefers-color-scheme: light)');
const lookPref = () => { try { return localStorage.getItem('ft_look') || 'auto'; } catch { return 'auto'; } };
function applyTheme() {
  const k = lookPref(), light = k === 'light' || (k === 'auto' && LOOK_MQ.matches), bg = light ? '#f2f2f7' : '#000000';
  document.documentElement.classList.toggle('light', light);
  readTypeCols();
  document.querySelector('meta[name="theme-color"]').content = bg;
  if (NATIVE) FaltumNative.setBars(light, bg);
  document.querySelectorAll('#lookSeg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.look === k)));
}
applyTheme();   // sofort, damit ein heller Start nicht erst schwarz aufblitzt
LOOK_MQ.addEventListener('change', () => { if (lookPref() === 'auto') { applyTheme(); if (profile) renderAll(); } });

function renderThemes() {
  $('themes').innerHTML = Object.entries(THEMES).map(([k, t]) =>
    `<button class="th" data-k="${k}"><span class="sw" style="background:${t.body}"><i style="background:${t.logo}"></i></span>${t.name}</button>`).join('');
  $('themes').querySelectorAll('.th').forEach(b => b.onclick = () => {
    if (!profile) return;
    profile.theme = b.dataset.k; saveProfiles(); applyTheme(profile.theme); renderCharts(view());
  });
}

function renderProfileChip() {
  $('btnProfile').hidden = !profile;
  if (!profile) return;
  $('profAv').textContent = profile.name.trim().charAt(0).toUpperCase() || '?';
  $('profName').textContent = profile.name;
}

// Trainings eines Profils vorbereiten: Höhenkorrektur nachholen, alte Sprungarten entfernen
async function prepareSessions(list) {
  for (const ses of list) {
    if (ses.jumps.some(j => j.hRaw == null)) {
      ses.jumps.forEach(correctHeight);
      if (ses !== session) { try { await dbPutSession(ses); } catch {} }
    }
    for (const j of ses.jumps) {
      if (j.label && !TYPES.includes(j.label)) j.label = null;
      if (j.pred && !TYPES.includes(j.pred)) j.pred = null;
    }
  }
  // Erkennung v0.16 (Stemmschritt): Anlauf und Vorschlag neu berechnen, Markierungen bleiben
  trainCache = null;
  for (const ses of list) {
    if (ses.clsVer === 13) continue;
    for (const j of ses.jumps) {
      if (j.to == null) j.to = j.at - j.flight;
      if (ses.steps && ses.steps.length && (j.v2 || ses.v2)) j.app = analyzeApproach(ses.steps, j.to);
    }
    ses.clsVer = 13;
  }
  for (const ses of list) {
    for (const j of ses.jumps) if (!j.label) j.pred = classify(j);
    if (ses !== session) { try { await dbPutSession(ses); } catch {} }
  }
}

async function activateProfile(id) {
  const p = profiles.find(x => x.id === id);
  if (!p) return;
  if (session && profile && profile.id !== id) { toast('Beende erst das laufende Training.'); return; }
  if (pending) { clearTimeout(pending.timer); pending = null; }
  if (p.landDrop == null) p.landDrop = 5;
  profile = p; settings = p;
  saveLS('vb_activeProfile', id);
  viewed = null; trainCache = null; pitchCache.clear();
  saved = allSaved.filter(s => s.profileId === id).sort((a, b) => b.start - a.start);
  session = null;
  try { session = (await dbGetKV(curKey())) || null; } catch {}
  await prepareSessions([...saved, session].filter(Boolean));
  if (session) requestWakeLock();
  applyTheme(p.theme); fillSettings(); renderProfileChip(); renderAll(); renderProfiles();
  rankErr = null; rankLastSync = 0; setTimeout(() => rankSync(), 1500);
}

async function createProfile() {
  const name = $('pNewName').value.trim();
  const mass = parseFloat(String($('pNewMass').value).replace(',', '.'));
  const height = parseFloat(String($('pNewHeight').value).replace(',', '.'));
  if (await createProfileFrom(name, mass, height, true)) { $('pNewName').value = ''; $('pNewMass').value = ''; $('pNewHeight').value = ''; closeProfiles(); }
}
async function createProfileFrom(name, mass, height, fromList = false) {
  if (!name) { toast('Gib einen Namen ein.'); return false; }
  if (!(mass >= 30 && mass <= 200)) { toast('Wie viel wiegst du? Bitte zwischen 30 und 200 kg.'); return false; }
  if (!(height >= 120 && height <= 230)) { toast('Wie groß bist du? Bitte zwischen 120 und 230 cm.'); return false; }
  if (profiles.some(p => p.name.toLowerCase() === name.toLowerCase())) { toast('Diesen Namen gibt es schon.'); return false; }
  if (session) { toast('Beende erst das laufende Training.'); return false; }
  const first = !profiles.length;
  const old = first ? loadLS('vb_settings', {}) : {};
  const p = { id: 'p' + Date.now().toString(36), name, mass, height,
              stepLen: old.stepLen || stepFromHeight(height), stepMeasured: !!old.stepLen, landDrop: old.landDrop ?? 5,
              theme: profile ? profile.theme : 'onyx', created: Date.now() };
  profiles.push(p); saveProfiles();
  if (first) {   // Daten aus Versionen ohne Profil gehören dem ersten Profil
    const orphans = allSaved.filter(s => !s.profileId);
    for (const s of orphans) { s.profileId = p.id; try { await dbPutSession(s); } catch {} }
    try {
      const cur = await dbGetKV('current');
      if (cur) { cur.profileId = p.id; await dbSetKV('current:' + p.id, cur); await dbSetKV('current', null); }
    } catch {}
    try { localStorage.removeItem('vb_settings'); } catch {}
  }
  await activateProfile(p.id);
  return true;
}

async function deleteProfile(p) {
  if (session && profile && profile.id === p.id) { toast('Beende erst das laufende Training.'); return; }
  const mine = allSaved.filter(s => s.profileId === p.id), token = p.rank && p.rank.token;
  if (!confirm(`Profil „${p.name}“ mit ${mine.length} ${mine.length === 1 ? 'Training' : 'Trainings'} endgültig löschen?` +
    (token ? ' Sein Ranglisten-Konto wird auf dem Server mitgelöscht.' : '') + ' Das lässt sich nicht rückgängig machen.')) return;
  // Ranglisten-Konto zuerst auf dem Server löschen. Sonst bliebe es dort, bis es nach 12 Monaten ohne Nutzung verfällt.
  if (token) {
    try { await api('deleteAccount', { token }, false); }
    catch (e) {
      if (e.code !== 'auth' && !confirm(apiMsg(e) + ' Profil trotzdem löschen? Das Ranglisten-Konto bleibt dann auf dem Server, bis es nach 12 Monaten ohne Nutzung von selbst gelöscht wird.')) return;
    }
  }
  for (const s of mine) { try { await dbDelSession(s.id); } catch {} }
  try { await dbSetKV('current:' + p.id, null); } catch {}
  allSaved = allSaved.filter(s => s.profileId !== p.id);
  profiles = profiles.filter(x => x !== p); saveProfiles();
  if (profile === p) {
    profile = null; settings = { mass: 75, stepLen: 0.6, landDrop: 5 };
    if (profiles.length) await activateProfile(profiles[0].id);
    else { saved = []; session = null; renderProfileChip(); renderAll(); $('profiles').hidden = true; openOnb(); }
  }
  renderProfiles();
}

function renderProfiles() {
  const list = $('pList');
  if (!profiles.length) { list.innerHTML = '<div class="empty">Noch kein Profil.</div>'; return; }
  list.innerHTML = '';
  for (const p of profiles) {
    const n = allSaved.filter(s => s.profileId === p.id).length;
    const t = THEMES.onyx;
    const row = document.createElement('div');
    row.className = 'prof' + (profile === p ? ' active' : '');
    row.innerHTML = `<span class="av" style="background:${t.acc};color:${t.ink}">${esc(p.name.charAt(0).toUpperCase())}</span>
      <div class="grow"><div class="name">${esc(p.name)}</div><div class="info">${n} ${n === 1 ? 'Training' : 'Trainings'} · ${nf(p.mass, 0)} kg${p.height ? ' · ' + p.height + ' cm' : ''}</div></div>
      ${profile === p ? '' : '<button class="small" data-a="use">Wählen</button>'}
      <button class="ghost small" data-a="del">Löschen</button>`;
    const u = row.querySelector('[data-a=use]');
    if (u) u.onclick = async () => { await activateProfile(p.id); if (profile === p) closeProfiles(); };
    row.querySelector('[data-a=del]').onclick = () => deleteProfile(p);
    list.appendChild(row);
  }
}

function openProfiles(force = false) {
  renderProfiles();
  $('profiles').hidden = false; document.body.style.overflow = 'hidden';
  $('pClose').hidden = force || !profile;
  $('pIntro').textContent = profiles.length
    ? 'Jedes Profil hat eigene Trainings, eigene Einstellungen und eine eigene Sprungerkennung. Nichts wird zwischen Profilen gemischt.'
    : 'Willkommen bei Faltum. Leg zuerst ein Profil an. Unter diesem Profil werden deine Trainings gespeichert.';
  if (!profiles.length) {
    const old = loadLS('vb_settings', {});
    if (old.mass && !$('pNewMass').value) $('pNewMass').value = old.mass;
    setTimeout(() => $('pNewName').focus(), 50);
  }
}
function closeProfiles() { if (!profile) return; $('profiles').hidden = true; document.body.style.overflow = ''; }



// ======================================================================
// Home: Sensor-Karte und Wochenübersicht
// ======================================================================
const DAY = 86400000;
// Statistik, Rekorde, Erkennung, KI-Text: Demo-Trainings zählen nur, solange es noch kein echtes gibt (zum Ausprobieren)
const realSessions = () => saved.some(s => !s.demo) ? saved.filter(s => !s.demo) : saved;
const rankSessions = () => saved.filter(s => !s.demo);    // Rangliste: nur echte Sensoren
// v0.40: Die Vorwoche bis zum selben Zeitpunkt, also bis genau 7 Tage vor jetzt. Gegen die ganze Vorwoche war bis zum
// Wochenende fast alles rot. Ein Training, das damals gerade lief, zählt bis zu diesem Moment.
function lastWeekByNow(list, now = Date.now()) {
  const cut = now - 7 * DAY, a = startOfWeek(now) - 7 * DAY, L = list.filter(s => s.start >= a && s.start < cut);
  return { J: L.flatMap(jumpsOf).filter(j => j.at <= cut), ms: L.reduce((x, s) => x + (s.end ? durOf({ ...s, end: Math.min(s.end, cut) }) : 0), 0) };
}
function startOfWeek(t = Date.now()) {          // Montag 0:00
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  return d.getTime() - ((d.getDay() + 6) % 7) * DAY;
}
function sumRange(list, from, to = Infinity) {
  const L = list.filter(s => s.start >= from && s.start < to);
  const hs = L.flatMap(s => jumpsOf(s).map(j => j.h));
  return { trainings: L.length, jumps: hs.length, best: hs.length ? Math.max(...hs) : null, avg: hs.length ? mean(hs) : null, list: L };
}

// Sensorkarte auf Home: Beschriftung, Zustand als große Zahl, Akkus in Mono, rechts der Sensor in der Gehäusefarbe
function renderSensorCard(el) {
  if (!el) return;
  const on = ['L', 'R'].filter(x => sideState(x).cls === 'on').length;
  const part = side => { const v = sideTxt(side); return `<span>${side} <b class="${v.c}">${v.t}</b></span>`; };
  const big = on === 2 ? 'Bereit' : on === 1 ? '1 von 2' : 'Nicht verbunden';
  const line = on ? `<span><i class="ok-dot"></i>${part('L')}</span>${part('R')}` : '<span>Antippen zum Verbinden</span>';
  el.className = 'sensorcard' + (on ? '' : ' none');
  setHTML(el, `<div class="sc"><span class="lbl">Sensoren</span><span class="big">${big}</span><span class="sline">${line}</span></div><i class="obj" aria-hidden="true"></i>`);
  el.setAttribute('aria-label', 'Sensoren: ' + markLabel());
}

// Änderung zur Vorwoche: "+4 vs Vorw." (grün, wenn mehr), "−2 vs Vorw.", "= Vorw."
function deltaHtml(now, before, unit, d = 0) {
  if (before == null || now == null) return '<div class="delta">&nbsp;</div>';
  const diff = Math.round((now - before) * 10 ** d) / 10 ** d;
  if (!diff) return '<div class="delta"><b>=</b> Vorwoche</div>';
  const txt = (diff > 0 ? '+' : '−') + nf(Math.abs(diff), d) + unit;
  return `<div class="delta ${diff > 0 ? 'up' : 'down'}"><b>${txt}</b> vs Vorw.</div>`;
}

const weekGoal = () => (profile && profile.weekGoal) || 3;
// Wochen in Folge mit mindestens einem Training. Die laufende Woche ohne Training bricht die Serie noch nicht.
function weekStreak(list) {
  let n = 0, w = startOfWeek();
  if (!sumRange(list, w).trainings) w = startOfWeek(w - DAY);
  while (sumRange(list, w, w + 7 * DAY).trainings) { n++; w = startOfWeek(w - DAY); }
  return n;
}
const FLAME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 3.5 5 5.6 5 10.5A5 5 0 0 1 12 18a5 5 0 0 1-5-5.5c0-2 1-3.5 2-4.5.2 1.6 1 2.6 2 3 .3-3.4 1-6.3 1-9Zm0 20a7 7 0 0 1-7-7h2a5 5 0 0 0 10 0h2a7 7 0 0 1-7 7Z"/></svg>';
// Sprünge der letzten 7 Tage gegen den Wochenschnitt der 4 Wochen davor. Erst ab 3 Wochen mit Training, sonst sagt der Schnitt nichts.
function jumpTrend(list, now = Date.now()) {
  const weeks = [1, 2, 3, 4].map(k => sumRange(list, now - (k + 1) * 7 * DAY, now - k * 7 * DAY).jumps);
  if (weeks.filter(n => n > 0).length < 3) return null;
  const acute = sumRange(list, now - 7 * DAY).jumps, base = mean(weeks), pct = (acute / base - 1) * 100;
  if (!acute) return null;   // eine Woche Pause zeigen schon die Kacheln oben
  return { acute, base, txt: pct >= 30 ? `${nf(pct, 0)} % mehr als` : pct <= -30 ? `${nf(-pct, 0)} % weniger als` : 'etwa so viele wie' };
}

// ======================================================================
// Statistik: Zeitraum, Kacheln, Trend, Wochen, Sprungarten, Rekorde
// ======================================================================
let statRange = loadLS('ft_statRange', 30);

function statSessions() {
  const list = realSessions();
  return statRange ? list.filter(s => s.start >= Date.now() - statRange * DAY) : list;
}

// Kurve ohne Überschwinger durch die Punkte (monotone kubische Interpolation nach Fritsch-Carlson)
function smoothPath(g, pts, start = true) {
  const n = pts.length; if (!n) return;
  if (start) g.moveTo(pts[0][0], pts[0][1]); else g.lineTo(pts[0][0], pts[0][1]);
  if (n === 1) return;
  if (n === 2) { g.lineTo(pts[1][0], pts[1][1]); return; }
  const dx = [], dy = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6; dy[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
  m[0] = dy[0]; m[n - 1] = dy[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = dy[i - 1] * dy[i] <= 0 ? 0 : (dy[i - 1] + dy[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (dy[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / dy[i], b = m[i + 1] / dy[i], q = a * a + b * b;
    if (q > 9) { const t = 3 / Math.sqrt(q); m[i] = t * a * dy[i]; m[i + 1] = t * b * dy[i]; }
  }
  for (let i = 0; i < n - 1; i++) {
    const k = dx[i] / 3;
    g.bezierCurveTo(pts[i][0] + k, pts[i][1] + m[i] * k, pts[i + 1][0] - k, pts[i + 1][1] - m[i + 1] * k, pts[i + 1][0], pts[i + 1][1]);
  }
}
const hexA = (c, a) => {   // Farbe (#rgb, #rrggbb oder rgb/rgba) mit neuer Deckkraft
  if (c.startsWith('rgb')) { const m = c.match(/[\d.]+/g); return `rgba(${m[0]},${m[1]},${m[2]},${a})`; }
  let h = c.replace('#', ''); if (h.length === 3) h = h.replace(/./g, x => x + x);
  const n = parseInt(h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
};

// Statistik: oben Sprunghöhe pro Training (bester Sprung in Amber mit Verlauf, Schnitt hell),
// gespiegelt darunter die Zahl der Sprünge pro Training (neutral). Älteste links.
function trendChart(c, best, avg, counts, labels) {
  { const b = best.filter(x => x != null);
    chartLabel(c, !b.length ? 'noch keine Daten' : `${b.length} Trainings von ${labels[0]} bis ${labels[labels.length - 1]}, bester Sprung je Training zwischen ${nf(Math.min(...b))} und ${nf(Math.max(...b))} cm`); }
  const { g, w, h } = setupCanvas(c);
  const cs = getComputedStyle(document.documentElement), v = k => cs.getPropertyValue(k).trim();
  const padL = 32, padR = 10, padT = 8, padB = 22, gap = 18;
  const plotW = w - padL - padR, inner = h - padT - padB - gap, topH = Math.round(inner * .64), botH = inner - topH;
  const base = padT + topH, base2 = base + gap, n = best.length;
  const hs = [...best, ...avg].filter(x => x != null);
  // v0.32: Achse nicht ab 0, sondern knapp unter dem kleinsten Wert (wie die Höhenleiter ab 30 cm). Sonst liegen
  // alle Linien eng oben und man sieht keine Veränderung. Raster alle 10 cm.
  const minH = hs.length ? Math.max(0, Math.floor((Math.min(...hs) - 3) / 10) * 10) : 0;
  const maxH = Math.max(minH + 20, Math.ceil(Math.max(0, ...hs) * 1.04 / 10) * 10);
  const mc = Math.max(0, ...counts), stepC = mc > 200 ? 100 : mc > 100 ? 50 : mc > 40 ? 20 : 10, maxC = Math.max(stepC, Math.ceil(mc / stepC) * stepC);
  const X = i => padL + 4 + (n === 1 ? (plotW - 8) / 2 : i / (n - 1) * (plotW - 8));
  const Y = x => base - (x - minH) / (maxH - minH) * topH, Y2 = x => base2 + x / maxC * botH;
  g.font = '11px ' + v('--mono'); g.lineWidth = 1;
  const grid = (y, t) => { y = Math.round(y) + .5; g.strokeStyle = v('--line'); g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke(); g.fillStyle = v('--dim'); g.fillText(t, 0, y + 4); };
  const stepH = maxH - minH > 40 ? 20 : 10;
  for (let t = minH; t <= maxH; t += stepH) grid(Y(t), t);
  // Sprünge unten: nur eine Linie, beschriftet mit Einheit, damit sie nicht wie eine Höhe aussieht
  { const y = Math.round(Y2(maxC)) + .5; g.strokeStyle = v('--line'); g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
    const t = 'Sprünge bis ' + maxC; g.fillStyle = v('--dim'); g.fillText(t, w - padR - g.measureText(t).width, base2 - 4); }
  c._tips = best.map((x, i) => x == null ? null : { x: X(i), t: `Bester ${nf(x)} cm|Schnitt ${nf(avg[i])} cm · ${labels[i]}` }).filter(Boolean);
  if (!n) return;
  const pts = arr => arr.map((x, i) => x == null ? null : [X(i), x]).filter(Boolean);
  // Sprünge, gespiegelt
  const pc = pts(counts.map(x => Y2(x)));
  if (pc.length) {
    g.beginPath(); g.moveTo(pc[0][0], base2); smoothPath(g, pc, false); g.lineTo(pc[pc.length - 1][0], base2); g.closePath();
    g.fillStyle = hexA(v('--chart'), .28); g.fill();
    g.beginPath(); smoothPath(g, pc); g.strokeStyle = v('--chart'); g.lineWidth = 1.5; g.stroke();
  }
  // Schnitt
  const pa = pts(avg.map(x => x == null ? null : Y(x)));
  g.beginPath(); smoothPath(g, pa); g.strokeStyle = v('--text2'); g.globalAlpha = .7; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
  // Bester Sprung: Linie grün, wenn er über die gezeigten Trainings steigt, rot, wenn er fällt (Ausgleichsgerade, Toleranz 0,5 cm wie bei den Trends)
  const tb = best.map((y, i) => [i, y]).filter(q => q[1] != null);
  let dir = 0;
  if (tb.length >= 3) {
    const mx = mean(tb.map(q => q[0])), my = mean(tb.map(q => q[1]));
    const k = tb.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / tb.reduce((a, [x]) => a + (x - mx) ** 2, 0);
    const change = k * (tb[tb.length - 1][0] - tb[0][0]);
    dir = Math.abs(change) < .5 ? 0 : Math.sign(change);
  }
  const pb = pts(best.map(x => x == null ? null : Y(x))), acc = dir > 0 ? v('--up') : v('--acc2');   // fällt: weiß bleiben, grau ist schon die Schnitt-Linie
  const lg = c.parentElement.querySelector('.lg-best'); if (lg) lg.style.background = acc;   // Legende in derselben Farbe
  g.beginPath(); smoothPath(g, pb); g.strokeStyle = acc; g.lineWidth = 2; g.stroke();
  if (pb.length) {   // letzter Wert als Punkt
    const [lx, ly] = pb[pb.length - 1];
    g.beginPath(); g.arc(lx, ly, 3, 0, Math.PI * 2); g.fillStyle = acc; g.fill();
  }
  // Datum unter der Achse: erstes, mittleres, letztes Training
  g.fillStyle = v('--dim');
  const idx = n === 1 ? [0] : n === 2 ? [0, 1] : [0, Math.floor((n - 1) / 2), n - 1];
  for (const i of idx) {
    const t = labels[i], tw = g.measureText(t).width;
    g.fillText(t, Math.min(Math.max(X(i) - tw / 2, padL), w - padR - tw), h - 4);
  }
}

function lineChart(c, series, step) {
  // series: [{ values, color, width }] – gleiche Länge, null = Lücke
  const { g, w, h } = setupCanvas(c);
  const padL = 30, padT = 10, padB = 8, plotW = w - padL - 10, plotH = h - padT - padB;
  const all = series.flatMap(s => s.values).filter(v => v != null);
  const cs = getComputedStyle(document.documentElement);
  const maxV = Math.max(step * 2, ...all) * 1.1;
  g.strokeStyle = cs.getPropertyValue('--line').trim(); g.fillStyle = cs.getPropertyValue('--dim').trim(); g.font = '12px ' + cs.getPropertyValue('--font'); g.lineWidth = 1;
  for (let v = 0; v <= maxV; v += step) {
    const y = padT + plotH - v / maxV * plotH;
    g.beginPath(); g.moveTo(padL, y); g.lineTo(w - 6, y); g.stroke(); g.fillText(v, 4, y + 4);
  }
  const n = series[0] ? series[0].values.length : 0;
  if (!n) return;
  const x = i => padL + 4 + (n === 1 ? plotW / 2 : i / (n - 1) * (plotW - 8));
  const y = v => padT + plotH - v / maxV * plotH;
  for (const s of series) {
    g.strokeStyle = s.color; g.fillStyle = s.color; g.lineWidth = s.width || 2; g.lineJoin = 'round';
    g.beginPath(); let started = false;
    s.values.forEach((v, i) => { if (v == null) { started = false; return; } started ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)); started = true; });
    g.stroke();
    if (n <= 40) s.values.forEach((v, i) => { if (v != null) { g.beginPath(); g.arc(x(i), y(v), s.dot || 3, 0, Math.PI * 2); g.fill(); } });
  }
}

// Bestwerte, immer über alle Trainings (auch wenn im gewählten Zeitraum keins liegt)
function renderRecords(all) {
  const recs = [];
  const fmtD = t => new Date(t).toLocaleDateString(LOC, { day: 'numeric', month: 'short', year: 'numeric' });
  let bestJ = null, bestJS = null;
  for (const s of all) for (const j of jumpsOf(s)) if (!bestJ || j.h > bestJ.h) { bestJ = j; bestJS = s; }
  if (bestJ) {   // v0.33: um wie viel der Rekord über dem davor liegt
    const pj = all.filter(s => s.start < bestJS.start).flatMap(s => jumpsOf(s).map(j => j.h)), prev = pj.length ? Math.max(...pj) : null;
    recs.push(['Höchster Sprung', nf(bestJ.h) + ' cm', fmtD(bestJ.at) + ' · ' + typeOf(bestJ), bestJS, prev != null && bestJ.h > prev ? `+${nf(bestJ.h - prev)} cm` : '']);
  }
  for (const t of TYPES) {
    let bj = null, bs = null;
    for (const s of all) for (const j of jumpsOf(s)) if (typeOf(j) === t && (!bj || j.h > bj.h)) { bj = j; bs = s; }
    if (bj && bj !== bestJ) recs.push(['Höchster ' + t, nf(bj.h) + ' cm', fmtD(bj.at), bs]);
  }
  const most = all.reduce((m, s) => !m || jumpsOf(s).length > jumpsOf(m).length ? s : m, null);
  if (most) recs.push(['Meiste Sprünge', jumpsOf(most).length + '', fmtD(most.start), most]);
  const bestAvg = all.filter(s => jumpsOf(s).length >= 10).map(s => [s, analyze(s).avg]).sort((a, b) => b[1] - a[1])[0];
  if (bestAvg) recs.push(['Bester Schnitt (ab 10 Sprüngen)', nf(bestAvg[1]) + ' cm', fmtD(bestAvg[0].start), bestAvg[0]]);
  const el = $('statRecords');
  el.innerHTML = recs.map(([l, v, i, , dd], k) => `<button class="cell rec" data-k="${k}"><span class="grow"><span>${esc(l)}</span><br><span class="info">${esc(i)}${dd ? ` · <span class="dd">${esc(dd)}</span>` : ''}</span></span><span class="v">${esc(v)}</span>${CHEV}</button>`).join('')
    || '<div class="empty">Noch keine Bestwerte. Nach dem ersten Training stehen sie hier.</div>';
  el.querySelectorAll('button').forEach(b => b.onclick = () => openSaved(recs[+b.dataset.k][3]));
}

function renderStatsTab() {
  if (!$('statTiles')) return;
  document.querySelectorAll('#statRange button').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.r === statRange)));
  document.querySelectorAll('#statView button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === statView)));
  const L = statSessions(), all = realSessions();
  const J = L.flatMap(s => jumpsOf(s));
  const hs = J.map(j => j.h);
  $('statCharts').hidden = $('statTypesWrap').hidden = !L.length;
  renderRecords(all);
  $('statCalWrap').hidden = $('statStreak').hidden = !all.length;
  renderStreak(all); renderCal(all);
  renderTrends();
  if (!L.length) {
    $('statTiles').innerHTML = `<div class="tile" style="grid-column:1/-1"><div class="lbl">${all.length ? 'In diesem Zeitraum kein Training' : 'Noch keine Trainings'}</div>
      <div class="hint" style="margin-top:4px">${all.length ? 'Wähl oben einen längeren Zeitraum.' : 'Nach deinem ersten Training stehen hier Trends, Bestwerte und alle Trainings.'}</div></div>`;
    return;
  }
  // vier Werte des Zeitraums unter dem Kalender (2 x 2)
  $('statTiles').innerHTML = [
    ['Trainings', `<span data-n="${L.length}">${L.length}</span>`],
    ['Sprünge', `<span data-n="${J.length}">${J.length}</span>`],
    ['Bester', nf(Math.max(...hs)) + '<small> cm</small>'],
    ['Schnitt', nf(mean(hs)) + '<small> cm</small>']
  ].map(([l, v]) => `<div class="tile"><div class="lbl">${l}</div><div class="val">${v}</div></div>`).join('');

  // Trend: pro Training bester Sprung und Schnitt (älteste links)
  requestAnimationFrame(() => {
    const SL = [...L].reverse().slice(-40), T = SL.map(s => analyze(s));
    const cs = getComputedStyle(document.documentElement);
    trendChart($('chartTrend'), T.map(r => r.best ?? null), T.map(r => r.avg ?? null), T.map(r => r.n || 0),
      SL.map(s => new Date(s.start).toLocaleDateString(LOC, { day: 'numeric', month: 'numeric' })));
    // Sprünge pro Woche (bis 12 Wochen, aktuelle Woche rechts)
    const w0 = startOfWeek(), weeks = statRange === 7 ? 2 : statRange === 30 ? 5 : 12, bins = [];
    for (let i = weeks - 1; i >= 0; i--) bins.push(sumRange(all, w0 - i * 7 * DAY, w0 - (i - 1) * 7 * DAY).jumps);
    // Sprünge pro Woche: neutral, die aktuelle Woche (rechts) in Amber
    const a2 = cs.getPropertyValue('--acc2').trim(), neutral = cs.getPropertyValue('--chart').trim();
    // v0.32: höchstens drei Rasterlinien, sonst stehen die Zahlen in dem flachen Diagramm übereinander
    const maxB = Math.max(...bins), stepW = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find(x => x >= maxB / 2) || 5000;
    barChart($('chartWeek'), bins, bins.map((_, i) => i === bins.length - 1 ? a2 : neutral), stepW, null, bins.map((n, i) => `${nJ(n)}|Woche ab ${dmy(w0 - (weeks - 1 - i) * 7 * DAY)}`));
  });

  // Sprungarten
  const rows = [...TYPES, '?'].map(t => {
    const x = J.filter(j => typeOf(j) === t).map(j => j.h);
    return x.length ? `<div class="trow"><span class="dot" style="background:${TYPE_COL[t]}"></span><div class="grow"><div class="name">${t === '?' ? 'unbekannt' : t}</div><div class="info">${x.length} ${x.length === 1 ? 'Sprung' : 'Sprünge'} · Bester ${nf(Math.max(...x))} cm</div></div><div class="tv"><b>${nf(mean(x))}</b><small> cm Schnitt</small></div></div>` : '';
  }).join('');
  $('statTypes').innerHTML = rows;
}

// Serie wie bei Duolingo: Wochen in Folge, Flamme, die sieben Tage dieser Woche
const dayOf = (t, i) => { const d = new Date(t); d.setDate(d.getDate() + i); return d.getTime(); };
function renderStreak(list) {
  const el = $('statStreak'); if (!el) return;
  const n = weekStreak(list), goal = weekGoal(), w0 = startOfWeek(), today = startOfDay();
  const trained = new Set(list.map(s => startOfDay(s.start))), cur = sumRange(list, w0).trainings;
  const dots = [...(LANG === 'en' ? 'MTWTFSS' : 'MDMDFSS')].map((l, i) => { const t = dayOf(w0, i);
    return `<div><span>${l}</span><i class="${trained.has(t) ? 'on' : t > today ? 'fut' : ''}${t === today ? ' today' : ''}">${trained.has(t) ? ICON_CHECK : ''}</i></div>`; }).join('');
  const foot = cur >= goal ? `Wochenziel geschafft: ${cur} von ${goal} Trainings`
    : cur ? `Diese Woche ${cur} von ${goal} Trainings`
    : n ? 'Trainier bis Sonntag, dann hält die Serie.' : 'Ein Training diese Woche startet die Serie.';
  setHTML(el, `<div class="sk-top"><div><div class="sk-n num${n ? '' : ' off'}">${n}</div><div class="sk-l">${n === 1 ? 'Woche' : 'Wochen'} in Folge</div></div>` +
    `<span class="sk-flame${cur ? '' : ' off'}">${FLAME}</span></div><div class="sk-week">${dots}</div><div class="sk-foot">${foot}</div>`);
}

// Monatskalender: Trainingstage als volle Kreise, Tage in Folge verbunden. Antippen öffnet das Training.
let calMonth = null, calDays = new Map();   // angezeigter Monat (null = aktueller), Tag -> Trainings
function renderCal(list) {
  const now = new Date(), m = calMonth ? new Date(calMonth) : new Date(now.getFullYear(), now.getMonth(), 1);
  const y = m.getFullYear(), mo = m.getMonth(), lead = (new Date(y, mo, 1).getDay() + 6) % 7, len = new Date(y, mo + 1, 0).getDate();
  calDays = new Map();
  for (const s of [...list].sort((a, b) => a.start - b.start)) { const k = startOfDay(s.start); calDays.has(k) ? calDays.get(k).push(s) : calDays.set(k, [s]); }
  const today = startOfDay(), first = list.length ? Math.min(...list.map(s => s.start)) : Date.now();
  let cells = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<span class="wd">${d}</span>`).join('') + '<span></span>'.repeat(lead), days = 0;
  for (let d = 1; d <= len; d++) {
    const t = new Date(y, mo, d).getTime(), col = (lead + d - 1) % 7, L = calDays.get(t);
    if (!L) { cells += `<span class="d${t === today ? ' today' : t > today ? ' fut' : ''}">${d}</span>`; continue; }
    days++;
    const jl = col > 0 && d > 1 && calDays.has(new Date(y, mo, d - 1).getTime()), jr = col < 6 && d < len && calDays.has(new Date(y, mo, d + 1).getTime());
    cells += `<button class="d${jl ? ' jl' : ''}${jr ? ' jr' : ''}" data-t="${t}" aria-label="${d}. ${MONTHS[mo]}: ${L.length} ${L.length === 1 ? 'Training' : 'Trainings'}">${d}</button>`;
  }
  const isNow = y === now.getFullYear() && mo === now.getMonth(), f = new Date(first), isFirst = y < f.getFullYear() || (y === f.getFullYear() && mo <= f.getMonth());
  setHTML($('statCal'), `<div class="mh"><button data-m="-1" aria-label="Voriger Monat"${isFirst ? ' disabled' : ''}>‹</button><b>${MONTHS[mo]} ${y}</b>` +
    `<button data-m="1" aria-label="Nächster Monat"${isNow ? ' disabled' : ''}>›</button></div><div class="mg">${cells}</div>` +
    `<div class="mf">${days ? `${days} ${days === 1 ? 'Trainingstag' : 'Trainingstage'} · antippen zum Ansehen` : 'In diesem Monat kein Training'}</div>`);
}
const MONTHS = LANG === 'en' ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  : ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function onCalTap(e) {
  const mb = e.target.closest('[data-m]');
  if (mb) { const now = new Date(), m = calMonth ? new Date(calMonth) : new Date(now.getFullYear(), now.getMonth(), 1);
    calMonth = new Date(m.getFullYear(), m.getMonth() + +mb.dataset.m, 1).getTime(); haptic('light'); renderCal(realSessions()); return; }
  const db = e.target.closest('[data-t]'); if (!db) return;
  const L = calDays.get(+db.dataset.t) || [];
  if (L.length === 1) openSaved(L[0]); else if (L.length) openDay(L);
}
// mehrere Trainings an einem Tag: kurze Auswahl
function openDay(L) {
  $('infoBody').innerHTML = `<h3>${esc(new Date(L[0].start).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3><div class="group">` +
    L.map((ses, i) => { const h = histLine(ses);
      return `<button class="cell hist" data-i="${i}"><span class="grow"><span class="name">${esc(h.title)}</span><br><span class="info">${esc(h.sub)}</span></span><span class="hb">${nf(h.best)}<small> cm</small></span>${CHEV}</button>`; }).join('') + '</div>';
  $('infoBody').querySelectorAll('[data-i]').forEach(b => b.onclick = () => { closeInfo(); openSaved(L[+b.dataset.i]); });
  $('infoBg').hidden = false; document.body.style.overflow = 'hidden';
}

// ======================================================================
// Trainings aus JSON übernehmen (z. B. aus der Web-App)
// ======================================================================
// Eine JSON-Datei kann von überall kommen (Mail, Messenger, Download) und ist deshalb nicht vertrauenswürdig.
// Übernommen werden nur einfache Werte: endliche Zahlen, true/false und kurze Texte ohne HTML-Zeichen.
// Objekte, Funktionen und lange oder verdächtige Texte fallen weg. Was die App daraus berechnet
// (Anlauf, Vorschlag der Sprungart), rechnet sie selbst neu.
const IMPORT_MAX = { jumps: 10000, steps: 200000, fields: 60 };
const plainVal = v => v === null || typeof v === 'boolean'
  || (typeof v === 'number' && isFinite(v))
  || (typeof v === 'string' && v.length <= 40 && !/[<>&"'`\\]/.test(v));
function plainFields(o) {
  const r = {};
  for (const [k, v] of Object.entries(o).slice(0, IMPORT_MAX.fields)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(k)) continue;   // auch kein __proto__
    if (plainVal(v)) r[k] = v;
    else if (Array.isArray(v) && v.length <= 4 && v.every(plainVal)) r[k] = v.slice();
  }
  return r;
}
// Schritte: Zeitpunkte oder kurze Zahlenreihen (Zeit, Seite, Messwerte)
const plainSteps = st => !Array.isArray(st) ? [] : st.slice(0, IMPORT_MAX.steps).filter(x =>
  (typeof x === 'number' && isFinite(x)) ||
  (Array.isArray(x) && x.length <= 16 && x.every(v => typeof v === 'boolean' || (typeof v === 'number' && isFinite(v))))
).map(x => Array.isArray(x) ? x.slice() : x);

async function importBackup(file) {
  if (!file) return;
  if (!profile) { toast('Leg zuerst ein Profil an.'); return; }
  if (session) { toast('Beende erst das laufende Training.'); return; }
  if (file.size > 30 * 1024 * 1024) { toast('Die Datei ist zu groß.'); return; }
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('Das ist keine gültige JSON-Datei.'); return; }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.trainings) ? data.trainings : null;
  if (!list) { toast('In der Datei sind keine Trainings.'); return; }
  const num = v => typeof v === 'number' && isFinite(v);
  const have = new Set(allSaved.map(s => s.start));
  const fresh = [];
  for (const s of list) {
    if (!s || typeof s !== 'object' || !num(s.start) || !Array.isArray(s.jumps)) continue;
    if (have.has(s.start)) continue;
    const jumps = s.jumps.slice(0, IMPORT_MAX.jumps).filter(j => j && typeof j === 'object' && num(j.h) && num(j.at))
      .map(j => ({ ...plainFields(j), label: TYPES.includes(j.label) ? j.label : null, pred: null, app: null }));
    if (!jumps.length) continue;
    // v0.39: Antworten aus dem Bericht (Gesicht 1–5, Anstrengung 1–10)
    const fl = s.feel && typeof s.feel === 'object' ? s.feel : null;
    const feel = fl && ((Number.isInteger(fl.mood) && fl.mood >= 1 && fl.mood <= 5) || (Number.isInteger(fl.rpe) && fl.rpe >= 1 && fl.rpe <= 10))
      ? { mood: Number.isInteger(fl.mood) && fl.mood >= 1 && fl.mood <= 5 ? fl.mood : null, rpe: Number.isInteger(fl.rpe) && fl.rpe >= 1 && fl.rpe <= 10 ? fl.rpe : null, at: num(fl.at) ? fl.at : s.start } : undefined;
    fresh.push({ ...plainFields(s), ...(feel ? { feel } : {}), id: num(s.id) ? s.id : s.start, profileId: profile.id, end: num(s.end) ? s.end : s.start, jumps, steps: plainSteps(s.steps), clsVer: 0,
                 pauses: Array.isArray(s.pauses) ? s.pauses.slice(0, 500).filter(q => Array.isArray(q) && num(q[0]) && num(q[1]) && q[1] >= q[0]).map(q => [q[0], q[1]]) : [] });
    have.add(s.start);
  }
  if (!fresh.length) { toast('Keine neuen Trainings in der Datei.'); return; }
  // gleiche id darf es nicht zweimal geben
  const ids = new Set(allSaved.map(s => s.id));
  for (const s of fresh) { while (ids.has(s.id)) s.id++; ids.add(s.id); }
  await prepareSessions(fresh);
  for (const s of fresh) { try { await dbPutSession(s); } catch {} }
  allSaved.push(...fresh);
  saved = allSaved.filter(s => s.profileId === profile.id).sort((a, b) => b.start - a.start);
  trainCache = null; renderAll();
}

// ======================================================================
// Rangliste über den Faltum-Server: Freunde und Teams, gleicht sich selbst ab
// Hochgeladen werden nur Name, Farbschema, Rekord, Top 5 (30 Tage) und Sprünge (7 Tage).
// Jedes Profil hat sein eigenes Konto (geheimer Schlüssel in profile.rank.token).
// ======================================================================
const API_URL = 'https://faltumtracker.de/api/index.php';
let rankMetric = loadLS('ft_rankMetric', 'best');
let rankBusy = false, rankLastSync = 0, rankErr = null;
const METRIC = {
  best: { unit: 'cm', d: 1, hint: 'Höchster Sprung, den der Sensor gemessen hat.' },
  top5: { unit: 'cm', d: 1, hint: 'Schnitt der fünf höchsten Sprünge in 30 Tagen.' },
  j7:   { unit: '', d: 0, hint: 'Sprünge in den letzten 7 Tagen.' }
};
const API_ERR = {
  rate_limited: 'Zu viele Versuche. Probier es in einer Stunde nochmal.',
  not_found: 'Diesen Code gibt es nicht. Prüf ihn noch einmal.',
  self: 'Das ist dein eigener Code.',
  full: 'Du hast das Limit erreicht (200 Freunde, 10 Teams).',
  team_full: 'Das Team ist voll (100 Leute).',
  code: 'Ein Code hat 8 Zeichen, z. B. K7Q2-M9XD.',
  name: 'Bitte einen Namen eingeben (höchstens 30 Zeichen, bei Teams 40).',
  auth: 'Dein Ranglisten-Konto gibt es auf dem Server nicht mehr.',
  network: 'Keine Internetverbindung. Die Rangliste gleicht sich ab, sobald du wieder online bist.'
};
// Kommt keine Antwort, obwohl das Handy online ist, liegt es am Server (z. B. Wartung), nicht an der Verbindung.
const apiMsg = e => e && e.code === 'network' && navigator.onLine !== false
  ? 'Der Ranglisten-Server ist gerade nicht erreichbar. Probier es später nochmal.'
  : API_ERR[e && e.code] || 'Der Server hat gerade ein Problem. Probier es später nochmal.';

function myRankStats(src) {
  const all = src || rankSessions(), now = Date.now();
  const hsAll = all.flatMap(s => jumpsOf(s).map(j => j.h));
  const hs30 = all.filter(s => s.start >= now - 30 * DAY).flatMap(s => jumpsOf(s).map(j => j.h)).sort((a, b) => b - a);
  const j7 = all.filter(s => s.start >= now - 7 * DAY).reduce((a, s) => a + jumpsOf(s).length, 0);
  const r1 = v => v == null ? null : Math.round(v * 10) / 10;
  return { best: hsAll.length ? r1(Math.max(...hsAll)) : null, top5: hs30.length ? r1(mean(hs30.slice(0, 5))) : null, j7 };
}

const rankToken = () => profile && profile.rank && profile.rank.token || null;
const boardKey = () => 'ft_board:' + (profile ? profile.id : 'none');

async function api(action, data = {}, withToken = true) {
  const body = { action, ...data };
  if (withToken) { const t = rankToken(); if (!t) { const e = new Error('auth'); e.code = 'auth'; throw e; } body.token = t; }
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
  let res, json;
  try {
    res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store', credentials: 'omit' });
    json = await res.json();
  } catch { const e = new Error('network'); e.code = 'network'; throw e; }
  finally { clearTimeout(timer); }
  if (!res.ok || json.ok === false) { const e = new Error(json && json.error || 'server'); e.code = json && json.error || 'server'; throw e; }
  return json;
}

function applyBoard(b) {
  if (!b || !b.me) return;
  saveLS(boardKey(), { ...b, fetched: Date.now() });
  rankErr = null;
}
function onApiError(e) {
  if (e.code === 'auth' && profile && profile.rank) {   // Konto wurde gelöscht oder Schlüssel ungültig
    delete profile.rank; saveProfiles(); localStorage.removeItem(boardKey());
  }
  rankErr = e;
}

// Werte hochladen und Rangliste holen. Ohne force höchstens einmal pro Minute.
async function rankSync(force = false) {
  return;   // v0.34: Rangliste ist vorerst nur eine Vorschau, kein Abgleich mit dem Server
  if (!rankToken() || rankBusy) return;
  if (!force && Date.now() - rankLastSync < 60000) return;
  rankBusy = true; rankLastSync = Date.now();
  if (tab === 'rank') renderRank();
  try {
    const m = myRankStats();
    applyBoard(await api('sync', { name: profile.name, theme: profile.theme || 'onyx', best: m.best, top5: m.top5, j7: m.j7 }));
  } catch (e) { onApiError(e); }
  rankBusy = false;
  if (tab === 'rank') renderRank();
}

async function rankJoin() {
  if (!profile || rankBusy) return;
  rankBusy = true; renderRank();
  try {
    const b = await api('register', { name: profile.name, theme: profile.theme || 'onyx' }, false);
    profile.rank = { token: b.token, since: Date.now() }; saveProfiles();
    applyBoard(b);
    rankBusy = false;
    await rankSync(true);
  } catch (e) { rankBusy = false; toast(apiMsg(e), 5000); }
  renderRank();
}

const fmtCode = c => c ? c.slice(0, 4) + '-' + c.slice(4) : '';
const fmtAgo = t => {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'gerade eben'; if (m < 60) return 'vor ' + m + ' Min.';
  const h = Math.floor(m / 60); if (h < 24) return 'vor ' + h + ' Std.';
  const d = Math.floor(h / 24); return d === 1 ? 'gestern' : 'vor ' + d + ' Tagen';
};

function rankRows(list, removable) {
  const M = METRIC[rankMetric];
  const rows = [...list].sort((a, b) => (b[rankMetric] ?? -1) - (a[rankMetric] ?? -1));
  let pos = 0, lastV;
  return rows.map((r, i) => {
    const v = r[rankMetric];
    if (v !== lastV) pos = i + 1; lastV = v;
    const t = { body: '#000', logo: '#fff' };
    const sub = r.me ? 'Du' : fmtAgo(r.at);
    return `<div class="rk${r.me ? ' me' : ''}${v != null && pos <= 3 ? ' p' + pos : ''}">
      <span class="pos">${v == null ? '–' : pos}</span>
      <span class="av" style="background:${t.body};color:${t.logo};box-shadow:0 0 0 1px var(--line2)">${esc((r.name || '?').charAt(0).toUpperCase())}</span>
      <span class="grow" style="min-width:0"><div class="name">${esc(r.name)}</div><div class="info">${esc(sub)}</div></span>
      <span class="v">${v == null ? '–' : nf(v, M.d) + (M.unit ? '<small> ' + M.unit + '</small>' : '')}</span>
      ${removable && !r.me ? `<button class="del" data-id="${esc(r.id)}" data-name="${esc(r.name)}" aria-label="${esc(r.name)} entfernen">${ICON_X}</button>` : '<span class="del" aria-hidden="true"></span>'}
    </div>`;
  }).join('');
}

// v0.34: Beispielfreunde für die Web-Demo (ausgedacht)
const RANK_DEMO = [
  { name: 'Lena', best: 61.2, top5: 56.8, j7: 240, at: Date.now() - 3 * 3600e3 },
  { name: 'Jonas', best: 58.9, top5: 55.1, j7: 310, at: Date.now() - 26 * 3600e3 },
  { name: 'Mia', best: 54.3, top5: 51.0, j7: 180, at: Date.now() - 50 * 3600e3 },
  { name: 'Tom', best: 63.5, top5: 59.4, j7: 150, at: Date.now() - 5 * 3600e3 },
  { name: 'Ben', best: 49.7, top5: 46.2, j7: 95, at: Date.now() - 4 * 86400e3 }
];
// v0.34: Rangliste als Höhenleiter. Jede Person steht auf ihrer Höhe, Namen rutschen bei engen Werten auseinander.
function rankLadder(list) {
  const el = $('rankLadder'); if (!el) return;
  const M = METRIC[rankMetric], rows = list.filter(r => r[rankMetric] != null).sort((a, b) => b[rankMetric] - a[rankMetric]).slice(0, 6);
  if (!rows.length) { el.hidden = true; return; } el.hidden = false;
  const vs = rows.map(r => r[rankMetric]), step = M.unit ? 5 : 50;
  const lo = Math.floor((Math.min(...vs) - step * .6) / step) * step, hi = Math.ceil((Math.max(...vs) + step * .3) / step) * step;
  const H = 280, T = 26, B = 26, y = v => T + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - T - B);
  let html = '<div class="rail"></div>';
  for (let v = lo; v <= hi; v += step / (M.unit ? 5 : 5)) html += `<div class="rg" style="top:${y(v).toFixed(1)}px"></div>`;
  for (let v = lo; v <= hi; v += step) html += `<div class="sc" style="top:${y(v).toFixed(1)}px">${nf(v, 0)}${M.unit ? ' cm' : ''}</div>`;
  let last = -1e9;
  rows.forEach((r, i) => { let t = y(r[rankMetric]); if (t - last < 30) t = last + 30; last = t;
    html += `<div class="pin${r.me ? ' me' : ''}${i === 0 ? ' p1' : ''}" style="top:${t.toFixed(1)}px"><span class="bar"></span>` +
      `<span class="cn"><b>${i + 1}</b><span>${esc(r.me ? 'Du' : r.name)}</span></span><span class="cv">${nf(r[rankMetric], M.d)}</span></div>`; });
  el.innerHTML = html;
}
function renderRank() {
  if (!$('rankList') || !profile) return;
  // Web-Demo: Demo-Trainings zählen nicht, und ohne Namen gibt es keine Rangliste
  // v0.34: vorerst überall nur eine Vorschau mit Beispielfreunden. Die echte Rangliste (Server, Anmeldung mit Sensorpaar) kommt später.
  const RANK_PREVIEW = true;
  $('rankWeb').hidden = !RANK_PREVIEW;
  $('rankMain').classList.toggle('demo', RANK_PREVIEW);
  if (RANK_PREVIEW) {
    $('rankJoin').hidden = true; $('rankMain').hidden = false;
    document.querySelectorAll('#rankMetric button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.m === rankMetric)));
    $('rankHint').textContent = METRIC[rankMetric].hint;
    const L = [{ ...myRankStats(realSessions()), name: profile.name, me: true }, ...RANK_DEMO];   // Vorschau: auch Demo-Trainings zählen
    $('rankList').innerHTML = rankRows(L, false); rankLadder(L);
    $('rankTeams').innerHTML = ''; $('rankFoot').textContent = ''; $('rankStatus').textContent = '';
    return;
  }
  const joined = !!rankToken();
  $('rankJoin').hidden = joined; $('rankMain').hidden = !joined;
  $('rankJoinBtn').disabled = rankBusy;
  $('rankJoinBtn').textContent = rankBusy && !joined ? 'Verbinde …' : 'Mitmachen';
  if (!joined) { $('rankJoinErr').textContent = rankErr && rankErr.code === 'auth' ? apiMsg(rankErr) + ' Du kannst neu mitmachen.' : ''; return; }

  document.querySelectorAll('#rankMetric button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.m === rankMetric)));
  $('rankHint').textContent = METRIC[rankMetric].hint;
  const b = loadLS(boardKey(), null);
  // eigene Werte immer frisch vom Gerät anzeigen
  const meLocal = { ...(b && b.me || {}), ...myRankStats(), name: profile.name, theme: profile.theme || 'onyx', me: true };

  $('rankList').innerHTML = rankRows([meLocal, ...(b ? b.friends : [])], true);
  rankLadder([meLocal, ...(b ? b.friends : [])]);
  $('rankFoot').textContent = b && b.friends.length ? '' : 'Noch keine Freunde. Teil deinen Freundescode oder füg den Code eines Freundes ein.';
  $('rankList').querySelectorAll('button.del').forEach(x => x.onclick = () => removeFriend(x.dataset.id, x.dataset.name));

  $('rankTeams').innerHTML = (b ? b.teams : []).map(t => `
    <h2 class="teamh"><span>${esc(t.name)}</span><span class="teamact"><button class="link" data-share="${esc(t.id)}">Code ${esc(fmtCode(t.code))}</button><button class="link destr" data-leave="${esc(t.id)}">Verlassen</button></span></h2>
    <div class="group">${rankRows(t.members.map(m => m.me ? { ...m, ...meLocal } : m), false)}</div>`).join('');
  $('rankTeams').querySelectorAll('[data-share]').forEach(x => x.onclick = () => { const t = b.teams.find(y => y.id === x.dataset.share); if (t) showCode('Team „' + t.name + '“', 'Wer diesen Code in der App unter Rangliste → Team beitreten eingibt, ist im Team.', fmtCode(t.code), `Komm in unser Team „${t.name}“ in der Faltum-App. Code: ${fmtCode(t.code)}`); });
  $('rankTeams').querySelectorAll('[data-leave]').forEach(x => x.onclick = () => leaveTeam(x.dataset.leave));

  $('myFriendCode').textContent = b && b.me ? fmtCode(b.me.friendCode) : '…';
  $('rankStatus').textContent = rankBusy ? 'Gleiche ab …'
    : rankErr ? apiMsg(rankErr) + (b ? ' Angezeigt wird der Stand von ' + fmtAgo(b.fetched) + '.' : '')
    : b ? 'Aktualisiert ' + fmtAgo(b.fetched) + '. Zum Aktualisieren hier tippen.' : '';
}

async function rankAction(action, data) {
  try { const b = await api(action, data); applyBoard(b); renderRank(); return b; }
  catch (e) { if (e.code === 'auth' || e.code === 'network') onApiError(e); renderRank(); throw new Error(apiMsg(e)); }
}
function removeFriend(id, name) {
  if (!confirm(name + ' aus deiner Freundesliste entfernen? Du verschwindest dann auch aus ' + name + 's Liste.')) return;
  rankAction('removeFriend', { id }).catch(e => toast(e.message, 5000));
}
function leaveTeam(id) {
  const b = loadLS(boardKey(), null), t = b && b.teams.find(x => x.id === id);
  if (!t || !confirm('Team „' + t.name + '“ verlassen?')) return;
  rankAction('leaveTeam', { id }).catch(e => toast(e.message, 5000));
}
async function leaveRank() {
  if (!confirm('Aus der Rangliste austreten? Dein Konto auf dem Server wird gelöscht, mit allen Freunden und Teams. Deine Trainings auf dem Handy bleiben.')) return;
  try { await api('deleteAccount'); } catch (e) { if (e.code !== 'auth') { toast(apiMsg(e), 5000); return; } }
  delete profile.rank; saveProfiles(); localStorage.removeItem(boardKey()); rankErr = null;
  renderRank();
}

// ---------- Fenster: Code zeigen ----------
let showShareText = '';
function showCode(title, text, code, shareText) {
  $('codeHead').textContent = title; $('codeCard').innerHTML = `<p class="foot" style="margin:0">${esc(text)}</p>`;
  $('codeText').value = code; showShareText = shareText || code;
  $('codeText').classList.toggle('big', code.length <= 12);
  $('codeBg').hidden = false; document.body.style.overflow = 'hidden';
}
function closeMyCode() { $('codeBg').hidden = true; document.body.style.overflow = ''; }
async function copyCode() {
  const t = $('codeText').value;
  try { await navigator.clipboard.writeText(t); }
  catch { $('codeText').select(); document.execCommand && document.execCommand('copy'); toast('Markiert. Falls nötig, lange drücken und kopieren.'); }
}
function shareCode() {
  if (NATIVE) FaltumNative.shareText(showShareText, 'Faltum').catch(e => toast('Teilen ging nicht: ' + (e.message || e), 5000));
  else if (navigator.share) navigator.share({ text: showShareText }).catch(() => {});
  else copyCode();
}

// ---------- Fenster: Code oder Namen eingeben ----------
let inputSubmit = null;
function openInput(title, text, placeholder, button, onSubmit, opts = {}) {
  $('friendHead').textContent = title; $('friendIntro').textContent = text;
  $('friendText').value = ''; $('friendText').placeholder = placeholder; $('friendText').maxLength = opts.max || 80;
  $('friendText').classList.toggle('one', !opts.multi); $('friendPaste').hidden = !!opts.noPaste;
  $('friendAdd').textContent = button; $('friendErr').hidden = true; inputSubmit = onSubmit;
  $('friendBg').hidden = false; document.body.style.overflow = 'hidden';
  setTimeout(() => $('friendText').focus(), 50);
}
function closeAddFriend() { $('friendBg').hidden = true; document.body.style.overflow = ''; inputSubmit = null; }
async function pasteFriend() {
  try { const t = await navigator.clipboard.readText(); if (t) $('friendText').value = t.trim(); }
  catch { toast('Lange in das Feld drücken und „Einfügen“ wählen.'); $('friendText').focus(); }
}
async function submitInput() {
  if (!inputSubmit) return;
  const btn = $('friendAdd'); btn.disabled = true;
  try { await inputSubmit($('friendText').value.trim()); closeAddFriend(); }
  catch (e) { $('friendErr').textContent = e.message; $('friendErr').hidden = false; }
  btn.disabled = false;
}
// Codes aus geteilten Texten herausfischen ("Code: K7Q2-M9XD")
const pickCode = v => { const m = String(v).toUpperCase().match(/\b([2-9A-HJKMNP-Z]{4})[\s-]?([2-9A-HJKMNP-Z]{4})\b/); return m ? m[1] + m[2] : String(v); };

function addFriendDlg() {
  openInput('Freund hinzufügen', 'Gib den Freundescode ein, den dir dein Freund geschickt hat. Ihr seht euch danach gegenseitig.', 'z. B. K7Q2-M9XD', 'Hinzufügen',
    v => rankAction('addFriend', { code: pickCode(v) }));
}
function joinTeamDlg() {
  openInput('Team beitreten', 'Gib den Team-Code ein. Alle im Team sehen sich gegenseitig in der Rangliste.', 'z. B. 96RG-EX5S', 'Beitreten',
    v => rankAction('joinTeam', { code: pickCode(v) }));
}
function createTeamDlg() {
  openInput('Team erstellen', 'Wie heißt dein Team? Danach bekommst du einen Code, den du an dein Team schickst.', 'z. B. SVN Herren 1', 'Erstellen',
    async v => { if (!v) throw new Error('Bitte einen Namen eingeben.'); await rankAction('createTeam', { name: v.slice(0, 40) }); },
    { noPaste: true, max: 40 });
}
function showFriendCode() {
  const b = loadLS(boardKey(), null);
  if (!b || !b.me) return;
  const c = fmtCode(b.me.friendCode);
  showCode('Dein Freundescode', 'Wer diesen Code in der App unter Rangliste → Freund hinzufügen eingibt, sieht deine Werte und du seine.', c,
    `Vergleich deine Sprünge mit mir in der Faltum-App. Mein Freundescode: ${c}`);
}
function showRecovery() {
  const t = rankToken(); if (!t) return;
  showCode('Wiederherstellungscode', 'Mit diesem Code holst du dein Ranglisten-Konto auf ein neues Handy. Er ist geheim wie ein Passwort: nicht weitergeben.',
    t.match(/.{1,8}/g).join(' '), 'Faltum-Wiederherstellungscode: ' + t);
}
function restoreDlg() {
  openInput('Konto wiederherstellen', 'Füg deinen Wiederherstellungscode ein (64 Zeichen). Er steht auf deinem alten Handy unter Rangliste.', '', 'Wiederherstellen',
    async v => {
      const t = v.toLowerCase().replace(/[^a-f0-9]/g, '');
      if (t.length !== 64) throw new Error('Der Code hat 64 Zeichen (Ziffern und a–f).');
      const old = profile.rank;
      profile.rank = { token: t, since: Date.now() };
      try { const b = await api('board'); applyBoard(b); saveProfiles(); await rankSync(true); }
      catch (e) { profile.rank = old; throw new Error(apiMsg(e)); }
      renderRank();
    }, { multi: true });
}

// ======================================================================
// Kalibrierung der Einbaulage (Firmware v3.5)
// Ablauf: einmal stampfen, 1,5 s still stehen, mit jeder Fußspitze hinter sich auftippen.
// Der Sensor berechnet daraus eine Drehmatrix. Die App speichert sie pro Sensor und schickt sie
// nach jedem Verbinden zurück (der Sensor vergisst sie beim Schlafen).
// ======================================================================
let calStore = loadLS('ft_cal', {});                 // { 'VB-Schuh-L': { m: [9], u: [3], at } }
const calKey = s => (s.demo ? 'demo:' : '') + s.name;
const CAL_MAX_DEG = 10;                               // so weit darf die Lage abweichen, ohne dass die App fragt
const CAL_FAIL = { 1: 'Kein Stampfen erkannt.', 2: 'Du hast nicht lange genug still gestanden.', 3: 'Kein Tippen erkannt.', 4: 'Das Tippen war nicht eindeutig. Tipp mit der Fußspitze gerade hinter dir auf.', 5: 'Abgebrochen.' };
let calRun = null;                                    // { sides: { L: {...}, R: {...} }, next, doneT }

function calSensors() {                               // verbundene Sensoren, die kalibrieren können
  return [...sensors.values()].filter(s => s.status === 'verbunden' && s.calCap && s.ctrl && (s.side === 'L' || s.side === 'R'));
}
function calAngle(u, v) {
  const d = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  return Math.acos(d) * 180 / Math.PI;
}
// Braucht ein Sensor eine (neue) Kalibrierung?
function calNeeded(s) {
  const c = calStore[calKey(s)];
  if (!c) return true;
  if (s.restU && calAngle(s.restU, c.u) > CAL_MAX_DEG) return true;
  return false;
}
async function calWrite(s, bytes) { try { await s.ctrl.writeValue(new Uint8Array(bytes)); return true; } catch { return false; } }
function calMatrixBytes(m) {
  const b = [6];
  for (const v of m) { const x = Math.round(v * 10000) & 0xffff; b.push(x & 255, x >> 8); }
  return b;
}
// nach dem Verbinden: gespeicherte Kalibrierung an den Sensor schicken
function calRestore(s) {
  if (s.calSent || !s.calCap || !s.ctrl) return;
  const c = calStore[calKey(s)];
  s.calSent = true;
  if (c) calWrite(s, calMatrixBytes(c.m));
}

// Vor dem Training: nur fragen, wenn nötig. next() startet danach das Training.
function withCalibration(next) {
  const list = calSensors();
  if (!list.length || !list.some(calNeeded)) return next();
  openCalib(next);
}

function openCalib(next) {
  const list = calSensors();
  if (!list.length) { toast('Kalibrieren geht erst mit verbundenen Sensoren ab Firmware v3.5.', 5000); if (next) next(); return; }
  calRun = { sides: {}, next: next || null, doneT: null };
  for (const x of ['L', 'R']) {
    const s = list.find(y => y.side === x);
    calRun.sides[x] = s ? { s, phase: 1, pct: 0, fail: 0 } : null;
  }
  for (const x of ['L', 'R']) { const st = calRun.sides[x]; if (st) calWrite(st.s, [5]); }
  $('calib').hidden = false; document.body.style.overflow = 'hidden';
  renderCalib();
}
function closeCalib(ok) {
  if (!calRun) return;
  const run = calRun; calRun = null;
  clearTimeout(run.doneT);
  if (!ok) for (const st of Object.values(run.sides)) if (st && st.phase < 5) calWrite(st.s, [8]);
  $('calib').hidden = true; document.body.style.overflow = '';
  if (run.next) run.next();
}
function retryCalib() { const next = calRun && calRun.next; calRun = null; openCalib(next); }

// Ereignis Typ 9 vom Sensor
function onCalEvent(s, dv) {
  const phase = dv.getUint8(1), val = dv.byteLength >= 3 ? dv.getUint8(2) : 0;
  if (phase === 5 && dv.byteLength >= 20) {
    const m = []; for (let i = 0; i < 9; i++) m.push(dv.getInt16(2 + 2 * i, true) / 10000);
    calStore[calKey(s)] = { m, u: [m[6], m[7], m[8]], at: Date.now() };
    s.restU = [m[6], m[7], m[8]];
    saveLS('ft_cal', Object.fromEntries(Object.entries(calStore).filter(([k]) => !k.startsWith('demo:'))));
  }
  const st = calRun && calRun.sides[s.side];
  if (!st || st.s !== s) return;
  st.phase = phase;
  if (phase === 3) st.pct = val;
  if (phase === 6) st.fail = val;
  renderCalib();
}

function renderCalib() {
  if (!calRun) return;
  const sides = Object.values(calRun.sides).filter(Boolean);
  const ph = x => { const st = calRun.sides[x]; return st ? st.phase : null; };
  // Ringe: Stampfen = 15 %, Stillstehen bis 75 %, Tippen = 100 %
  for (const x of ['L', 'R']) {
    const st = calRun.sides[x], box = $('calRing' + x);
    const frac = !st ? 0 : st.phase >= 5 && st.phase !== 6 ? 1 : st.phase === 4 ? .75 : st.phase === 3 ? .15 + .6 * st.pct / 100 : st.phase === 2 ? .15 : 0;
    box.querySelector('.rfg').style.strokeDashoffset = String(326.7 * (1 - frac));
    box.classList.toggle('done', !!st && st.phase === 5);
    box.classList.toggle('fail', !!st && st.phase === 6);
    box.classList.toggle('off', !st);
    box.querySelector('.rlbl').innerHTML = st && st.phase === 5 ? ICON_CHECK : x;
    const waitL = x === 'R' && ph('L') === 4;          // rechts ist erst nach links dran
    box.querySelector('.rsub').textContent = !st ? 'nicht verbunden' : st.phase === 5 ? 'fertig' : st.phase === 4 ? (waitL ? 'gleich' : 'jetzt tippen') : '';
  }
  const failed = sides.find(st => st.phase === 6);
  let text, hint = '';
  if (failed) {
    text = 'Hat nicht geklappt';
    hint = (CAL_FAIL[failed.fail] || '') + ' Probier es nochmal.';
  } else if (sides.some(st => st.phase === 1)) {
    text = 'Stampf einmal leicht auf';
    hint = 'Mit beiden Füßen gleichzeitig. Das Handy kannst du weglegen.';
  } else if (sides.some(st => st.phase === 2 || st.phase === 3)) {
    text = 'Jetzt still stehen';
    hint = 'Füße nebeneinander, nicht bewegen.';
  } else if (ph('L') === 4) {
    text = 'Links mit der Fußspitze hinter dir auftippen';
    hint = 'Fuß nach hinten nehmen, Zehen kurz auf den Boden, wieder zurück.';
  } else if (ph('R') === 4) {
    text = 'Jetzt rechts auftippen';
    hint = 'Genauso mit dem rechten Fuß.';
  } else {
    text = 'Fertig';
    hint = 'Die App weiß jetzt, wie deine Sensoren sitzen.';
    if (!calRun.doneT) calRun.doneT = setTimeout(() => closeCalib(true), 1100);
  }
  $('calText').textContent = text; $('calHint').textContent = hint;
  $('calRetry').hidden = !failed;
  $('calSkip').textContent = failed ? 'Ohne weiter' : 'Überspringen';
}

// Demo-Sensoren spielen den Ablauf nach (links tippt nach 1,2 s, rechts nach 2,6 s)
function demoCal(s, deliver) {
  const T = [];
  const at = (ms, bytes) => T.push(setTimeout(() => deliver(bytes), ms));
  if (s.calTimers) s.calTimers.forEach(clearTimeout);
  at(0, [9, 1, 0]);
  at(1400, [9, 2, 0]);
  for (let p = 0; p <= 100; p += 10) at(1900 + p * 15, [9, 3, p]);
  at(3500, [9, 4, 0]);
  const m = [1, 0, 0, 0, 1, 0, 0, 0, 1], res = [9, 5];
  for (const v of m) { const x = Math.round(v * 10000) & 0xffff; res.push(x & 255, x >> 8); }
  at(s.side === 'L' ? 4700 : 6100, res);
  s.calTimers = T;
}

// ======================================================================
// Beim Öffnen: gleich Home. Die App sucht still nach Sensoren, die noch nicht verbunden sind.
// ======================================================================
let startOnConnect = false;
function scanOnOpen() {
  if (!NATIVE) return;
  setTimeout(() => {
    if (!session && $('onb').hidden && !(sideState('L').cls === 'on' && sideState('R').cls === 'on')) connectScan(true);
  }, [...sensors.values()].some(x => !x.demo) ? 3000 : 400);
}
function startOfDay(t = Date.now()) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
// Start-Knöpfe (Home, Mitte der Tab-Leiste): läuft schon ein Training, dorthin.
// Sonst starten, wenn beide Sensoren verbunden sind, und vorher die Sensoren verbinden lassen.
function goTrain() {
  viewed = null; liveOpen = true; switchTab('train');
  if (session) { renderAll(); return; }
  if (sideState('L').cls === 'on' && sideState('R').cls === 'on') { withCalibration(() => { if (!session) startSession(); }); return; }
  startOnConnect = true; openConnect(true);
}

// ======================================================================
// Zurück-Taste (Android): oberste Ebene schließen, sonst zu Home, sonst App in den Hintergrund
// ======================================================================
function handleBack() {
  const open = id => $(id) && !$(id).hidden;
  if (tab === 'lab' && !OVERLAYS.some(open) && window.labBack && labBack()) return;   // v0.34: JumpersLab eine Ebene zurück
  if (tab === 'prog' && !OVERLAYS.some(open) && pgView !== 'home') return pgOpen('home');   // v0.39: Detailseite zurück zu Fortschritt
  if (session && liveOpen && tab === 'train' && !viewed && !OVERLAYS.some(open)) return minimizeLive();   // v0.34: Training läuft weiter, App bleibt benutzbar
  if (open('infoBg')) return closeInfo();
  if (open('exportBg')) return closeExport();
  if (open('codeBg')) return closeMyCode();
  if (open('friendBg')) return closeAddFriend();
  if (open('endBg')) { $('endBg').hidden = true; return; }
  if (open('againBg')) return declineRestart();
  if (open('detBg')) { $('detBg').hidden = true; return; }
  if (open('shareBg')) return closeShare();
  if (open('jdet')) return closeJump();
  if (open('rstory') || open('rpage')) return closeReport();
  if (open('learn')) return closeLearn();
  if (open('profiles') && profile) return closeProfiles();
  if (open('calib')) return closeCalib(false);
  if (open('connect')) return closeConnect();
  if (open('onb')) {
    const step = [7, 6, 5, 4, 3, 2].find(n => !$('onb' + n).hidden);
    if (step) return onbBack(step);
    return onbReplay ? closeIntro() : FaltumNative.minimize();
  }
  if (tab === 'set' && $('setMain').hidden) return leaveSub();
  if (viewed) return leaveSaved();
  if (tab === 'hist') return leaveHist();
  if (tab !== 'train') return Nav.go(tab === 'set' ? -1 : 0, () => switchTab('train'));
  FaltumNative.minimize();
}

// ---------- v0.32: große Systemschrift (Android) ----------
// Die Android-WebView übernimmt die Schriftgröße aus den Android-Einstellungen (Textzoom). Fließtext soll
// mitwachsen, die riesigen Zahlen aber nicht: Bei 130 % liefe die 176-px-Zahl über den Rand. Gemessen wird
// mit einem unsichtbaren 100-px-Zeichen. Ist es größer als 100 px, bekommen die großen Zahlen zoom = 1/Faktor
// (CSS :root[data-tz]). Im Browser und auf dem iPhone ist der Faktor 1, dann ändert sich nichts.
function measureTextZoom() {
  const p = document.createElement('span'); p.className = 'tzprobe'; p.textContent = '0'; p.setAttribute('aria-hidden', 'true');
  document.body.appendChild(p);
  const tz = p.getBoundingClientRect().height / 100; p.remove();
  const r = document.documentElement;
  if (tz > 1.04 && tz < 4) { r.style.setProperty('--tzi', (1 / tz).toFixed(3)); r.dataset.tz = tz.toFixed(2); }
  else { r.style.removeProperty('--tzi'); delete r.dataset.tz; }
}

// ---------- v0.32: Fenster und Blätter für Tastatur und Vorlesefunktion ----------
// Öffnet sich ein Blatt oder eine Vollbild-Seite, springt der Fokus hinein (sonst liest VoiceOver/TalkBack
// weiter die Seite darunter vor). Beim Schließen kommt er dorthin zurück, wo er vorher war.
// Escape schließt wie die Android-Zurück-Taste (handleBack), aber nur Blätter und Unterseiten, nie die App.
const OVERLAYS = ['infoBg', 'exportBg', 'codeBg', 'friendBg', 'endBg', 'againBg', 'detBg', 'shareBg', 'jdet', 'learn', 'profiles', 'calib', 'connect', 'onb'];
function initOverlayFocus() {
  const prev = new Map();
  const focusable = el => [...el.querySelectorAll('button, [href]')]   // keine Eingabefelder: sonst springt die Tastatur auf
    .find(x => !x.disabled && !x.closest('[hidden]') && x.offsetParent !== null);
  const mo = new MutationObserver(recs => {
    for (const r of recs) {
      const el = r.target;
      if (el.hidden) {
        const p = prev.get(el); prev.delete(el);
        if (p && p.isConnected && !p.closest('[hidden]') && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement))) {
          try { p.focus({ preventScroll: true }); } catch {}
        }
      } else if (!prev.has(el)) {
        prev.set(el, document.activeElement);
        requestAnimationFrame(() => {
          if (el.hidden || el.contains(document.activeElement)) return;
          const f = el.querySelector('[role="dialog"]') ? focusable(el) : null;
          // Vollbild-Seiten: Fokus auf die Überschrift (liest den Titel vor), Blätter: auf den ersten Knopf
          const h = !f && el.querySelector('h1:not([hidden]), h2:not([hidden])');
          const t = f || h;
          if (!t) return;
          if (h && !h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
          try { t.focus({ preventScroll: true }); } catch {}
        });
      }
    }
  });
  for (const id of OVERLAYS) { const el = $(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('onb').hidden || (!$('profiles').hidden && !profile)) return;   // Einführung und erstes Profil: kein Zurück per Escape
    const any = OVERLAYS.some(id => $(id) && !$(id).hidden) || (tab === 'set' && $('setMain').hidden) || viewed;
    if (any) { e.preventDefault(); handleBack(); }
  });
}

// ======================================================================
// Start
// ======================================================================
function checkSupport() {
  const w = $('warn'), msgs = [];
  if (!window.isSecureContext) msgs.push('Die Seite muss über https geöffnet werden, sonst gibt es kein Bluetooth.');
  if (!navigator.bluetooth) msgs.push('Dieser Browser kann kein Web-Bluetooth. Auf Android Chrome verwenden.');
  if (msgs.length) {
    w.textContent = msgs.join(' ') + ' Die Demo funktioniert trotzdem.'; w.hidden = false; $('btnConnect').disabled = true;
    // v0.32: Ohne Bluetooth kein grauer, gesperrter Hauptknopf. Die Demo wird zum Hauptknopf (z. B. Safari auf dem iPhone).
    if (DEMO) { $('btnConnect').hidden = true; $('btnDemo').classList.remove('tinted'); }
  }
  else if (navigator.bluetooth.getAvailability) {
    navigator.bluetooth.getAvailability().then(ok => {
      if (!ok) { w.textContent = NATIVE && FaltumNative.ios ? 'Bluetooth ist aus oder nicht erlaubt. Bluetooth im Kontrollzentrum einschalten.' : 'Bluetooth ist aus oder nicht vorhanden. Bluetooth und Standort einschalten.'; w.hidden = false; }
    });
  }
}

async function init() {
  measureTextZoom(); checkSupport(); initSettings(); initOverlayFocus();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') measureTextZoom(); });
  $('btnConnect').onclick = connectNew;
  for (const id of ['btnDemo', 'lBtnDemo', 'oDemo']) $(id).hidden = !DEMO;
  if (NATIVE && DEMO) document.querySelector('.ver').textContent += ' · Demo';
  $('btnDemo').onclick = startDemo;
  $('btnSyncTest').onclick = startSyncTest; $('btnSyncApply').onclick = applySyncBias;
  $('btnMe').onclick = () => Nav.go(1, () => switchTab('set'));
  document.querySelectorAll('.toToday').forEach(b => b.onclick = () => Nav.go(-1, () => switchTab('train')));
  $('histBack').onclick = leaveHist;
  // v0.40: Die ganze Karte ist antippbar (motion.js), sie löst den Pfeil oben rechts aus
  $('idle').addEventListener('click', e => {
    const a = (e.target.closest('[data-arrow]') || {}).dataset?.arrow; if (!a) return;
    haptic('light');
    if (a === 'go') return Nav.go(0, () => { viewed = null; switchTab('go'); });
    if (a === 'lab') return Nav.go(0, () => { viewed = null; if (window.labOpenNext) labOpenNext(); switchTab('lab'); });
    openHist('train', 'chart');   // 13.12.: Woche und Trends liegen im Verlauf, nicht mehr auf Home
  });
  $('goStart').onclick = $('hStart').onclick = () => { haptic('medium'); goTrain(); };
  $('goSens').onclick = () => openConnect(false);
  $('goCal').onclick = () => openCalib(null);
  $('goAll').onclick = () => openHist('go', 'list');
  $('lastH').parentElement.onclick = () => openJump(heroJump);
  $('jdBack').onclick = closeJump; $('jdShare').onclick = () => openShare(jdJump);
  $('shClose').onclick = closeShare; $('shGo').onclick = doShare;
  swipeNav($('tabTrain'), -1, () => !session && !viewed, () => openHist('train'));   // zurück: motion.js
  $('btnCalSensors').onclick = () => openCalib(null);
  $('calSkip').onclick = () => closeCalib(false); $('calRetry').onclick = retryCalib;
  $('btnLearn2').onclick = openLearn;
  $('endYes').onclick = confirmEnd; $('endDrop').onclick = dropEnd;
  $('endNo').onclick = () => { $('endBg').hidden = true; };
  $('endBg').addEventListener('click', e => { if (e.target === $('endBg')) $('endBg').hidden = true; });
  $('btnCsv').onclick = () => viewed && exportCsv(viewed);
  $('jumpRows').parentNode.ontoggle = () => renderJumpRows(view());
  document.querySelectorAll('.tabbar button[data-tab]').forEach(b => b.onclick = () => { haptic('light');
    if (session && b.dataset.tab === 'go') { openLive(); return; }   // v0.34: Training-Tab führt zum laufenden Training
    Nav.go(0, () => {
      if (session && b.dataset.tab === 'train' && liveOpen) { liveOpen = false; viewed = null; switchTab('train'); renderAll(); return; }
      if (b.dataset.tab === tab && tab === 'train' && viewed) { viewed = null; renderAll(); } switchTab(b.dataset.tab); }); });
  $('runOpen').onclick = () => { haptic('light'); openLive(); };
  $('runPause').onclick = () => { haptic('medium'); if (!session) return; if (isPaused(session)) resumeSession(); else pauseSession(); renderAll(); };
  $('liveMin').onclick = () => { haptic('light'); minimizeLive(); };
  // Mitte-Knopf: ohne Training starten; im Training tippen = Pause oder weiter, halten = beenden
  holdTo($('tabStart'), 1200, () => isShortSession(session) ? askEnd() : confirmEnd(),
    () => { haptic('medium'); if (isPaused(session)) resumeSession(); else pauseSession(); }, () => !!session);
  $('tabStart').onclick = () => {
    if (performance.now() - ($('tabStart')._up || -1e9) < 800) return;
    if (session) askEnd(); else { haptic('medium'); goTrain(); }   // ohne Berührung (Tastatur, Vorlesefunktion): Beenden mit Rückfrage
  };
  $('btnBattLog').onclick = exportBattLog;
  $('cDetails').onclick = () => { $('detBg').hidden = false; };
  $('detClose').onclick = () => { $('detBg').hidden = true; };
  $('detBg').addEventListener('click', e => { if (e.target === $('detBg')) $('detBg').hidden = true; });
  $('oGo1').onclick = () => onbStep(2);
  for (let n = 2; n <= 7; n++) $('oBack' + n).onclick = () => onbBack(n);
  $('oGo2').onclick = () => onbStep(3);
  $('oGo3').onclick = () => onbReplay ? closeIntro() : onbStep(NATIVE ? 4 : 5);
  $('oGo4').onclick = () => { if (onbCheck()) onbStep(5); };
  $('oGo5').onclick = () => onbStep(6);
  $('oGo6').onclick = onbCreate;
  $('btnIntro').onclick = openIntro;
  $('oName').oninput = onbCheck;
  $('oName').onkeydown = e => { if (e.key === 'Enter') $('oGo4').click(); };
  ['oHeight', 'oMass'].forEach(id => ruler($(id)));
  if (!NATIVE) $('oFoot').textContent = 'Nur zum Ausprobieren: Die Web-Demo speichert deine Angaben nicht.';
  $('oBt').onclick = onbBluetooth;
  $('oSkip').onclick = onbSkip;
  $('oDemo').onclick = () => onbFinish(true);
  $('btnBackup').onclick = exportBackup;
  $('btnImport').onclick = () => $('fileImport').click();
  $('fileImport').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importBackup(f); };
  $('againYes').onclick = acceptRestart; $('againNo').onclick = declineRestart;
  $('againBg').addEventListener('click', e => { if (e.target === $('againBg')) declineRestart(); });
  document.querySelectorAll('#statView button').forEach(b => b.onclick = () => { if (b.dataset.v === statView) return; setStatView(b.dataset.v); document.querySelectorAll('#tabHist > [data-view]').forEach(x => x.offsetParent && Nav.step(x)); });
  $('statCal').addEventListener('click', onCalTap);
  document.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => goSub(b.dataset.sub));
  $('legalNotice').hidden = !(NATIVE && FaltumNative.training);
  document.querySelectorAll('#tabSet .sub .navback').forEach(b => b.onclick = leaveSub);
  document.querySelectorAll('#statRange button').forEach(b => b.onclick = () => { statRange = +b.dataset.r; saveLS('ft_statRange', statRange); renderStatsTab(); });
  document.querySelectorAll('#rankMetric button').forEach(b => b.onclick = () => { rankMetric = b.dataset.m; saveLS('ft_rankMetric', rankMetric); renderRank(); });
  $('codeClose').onclick = closeMyCode; $('codeCopy').onclick = copyCode; $('codeShare').onclick = shareCode;
  $('rankJoinBtn').onclick = rankJoin; $('rankRestore').onclick = restoreDlg;
  $('btnMyCode').onclick = showFriendCode; $('btnCreateTeam').onclick = createTeamDlg; $('btnJoinTeam').onclick = joinTeamDlg;
  $('btnRecovery').onclick = showRecovery; $('btnLeaveRank').onclick = leaveRank;
  $('rankStatus').onclick = () => rankSync(true);
  $('rankStatus').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rankSync(true); } };
  $('codeBg').addEventListener('click', e => { if (e.target === $('codeBg')) closeMyCode(); });
  $('btnAddFriend').onclick = addFriendDlg; $('friendClose').onclick = closeAddFriend; $('friendPaste').onclick = pasteFriend; $('friendAdd').onclick = submitInput;
  $('friendText').onkeydown = e => { if (e.key === 'Enter' && $('friendText').classList.contains('one')) { e.preventDefault(); submitInput(); } };
  $('friendBg').addEventListener('click', e => { if (e.target === $('friendBg')) closeAddFriend(); });
  if (NATIVE) {
    FaltumNative.onBack(handleBack);
    $('oBtHow').textContent = FaltumNative.ios
      ? 'Die App findet beide Sensoren von selbst. Das iPhone fragt einmal nach Bluetooth: Tipp auf „Erlauben“.'
      : 'Die App findet beide Sensoren von selbst. Android fragt einmal nach Geräten in der Nähe: Tipp auf „Zulassen“.';
    renderScanBtn();
  }
  $('btnBack').onclick = leaveSaved;
  $('lClose').onclick = closeLearn;
  $('lBtnStart').onclick = learnStart;
  $('lBtnConnect').onclick = connectNew;
  $('lBtnDemo').onclick = startDemo;
  $('lStop').onclick = askEnd;
  $('lSkip').onclick = () => learnSkip($('lGrid').j);
  $('lUndo').onclick = learnUndoLast;
  $('cGo').onclick = closeConnect;
  $('pillL').onclick = $('pillR').onclick = () => openConnect(false);
  $('btnExport').onclick = openExport;
  $('exportClose').onclick = closeExport;
  $('exportCopy').onclick = copyExport;
  $('exportShare').onclick = () => NATIVE ? FaltumNative.shareText($('exportText').value, 'Trainingsdaten').catch(e => toast('Teilen ging nicht: ' + (e.message || e), 5000)) : navigator.share({ text: $('exportText').value }).catch(() => {});
  $('exportBg').addEventListener('click', e => { if (e.target === $('exportBg')) closeExport(); });
  $('stats').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) openInfo(b.dataset.k); });
  $('infoClose').onclick = closeInfo;
  $('infoBg').addEventListener('click', e => { if (e.target === $('infoBg')) closeInfo(); });
  $('btnProfile').onclick = () => openProfiles();
  $('pClose').onclick = closeProfiles;
  $('pCreate').onclick = createProfile;
  ['pNewName', 'pNewMass', 'pNewHeight'].forEach(id => $(id).onkeydown = e => { if (e.key === 'Enter') createProfile(); });
  $('lBtnConnect').disabled = $('btnConnect').disabled;
  $('btnSensors').onclick = () => openConnect(false);
  document.fonts.load('700 34px Inter').then(renderHello, () => {});   // mit der echten Schriftbreite nachmessen
  window.addEventListener('resize', () => { renderCharts(view()); if (tab === 'hist') renderStatsTab(); });
  setInterval(() => {
    $('sessTime').textContent = session ? fmtDur(durOf(session)) : '00:00';
    renderRunBar();
    watchdog(); renderSensors();
    if (learnOpen && session) $('lTime').textContent = fmtDur(durOf(session));
    if (dirty) saveCurrent();
    if (session && !viewed && session.steps.length !== renderAll.lastSteps) {   // neue Schritte -> Kacheln auffrischen
      renderAll.lastSteps = session.steps.length; renderStats(session);
    }
  }, 1000);

  try {
    db = await idbOpen();
    // Übernahme aus v0.1 (localStorage)
    const old = loadLS('vb_sessions', null);
    if (old && old.length) {
      for (const s of old) { s.steps = s.steps || []; s.jumps.forEach(j => { j.app = null; j.label = null; j.pred = null; j.contact = 0; }); await dbPutSession(s); }
      localStorage.removeItem('vb_sessions'); localStorage.removeItem('vb_current');
    }
    allSaved = await dbAllSessions();
    // Ohne diese Bitte darf der Browser die Trainings löschen, wenn der Speicher knapp wird. Gibt es keine Erlaubnis, ändert sich nichts.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // Web-App auch ohne Netz starten (sw.js). Die Android- und iPhone-App haben ihre Dateien ohnehin auf dem Gerät.
    if (!NATIVE && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  } catch (e) {
    toast('Speicher nicht verfügbar: ' + e.message, 6000);
  }
  renderThemes();
  autoConnect();
  const last = loadLS('vb_activeProfile', null);
  if (profiles.length) { await activateProfile(profiles.some(p => p.id === last) ? last : profiles[0].id); scanOnOpen(); }
  else { applyTheme('onyx'); openOnb(); }
  renderSensors(); renderAll();
}
init();
