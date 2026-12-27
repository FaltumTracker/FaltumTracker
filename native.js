'use strict';
// ======================================================================
// FaltumNative: Brücke zwischen der App-Oberfläche und Android bzw. iOS.
// Im Browser passiert hier nichts, dort gilt weiter Web-Bluetooth von Chrome.
// In der App (Capacitor) ersetzt diese Datei navigator.bluetooth durch das
// Bluetooth-Plugin, damit der restliche Code unverändert bleibt.
// ======================================================================
(function () {
  const C = window.Capacitor;
  const isNative = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());
  const N = window.FaltumNative = { isNative, platform: isNative ? C.getPlatform() : 'web' };
  // Haptik: kurzes Feedback bei Start, Ende, Bestwert und Tab-Wechsel. 'light' | 'medium' | 'heavy' | 'success'.
  // Im Browser nur über navigator.vibrate (Android-Chrome); Safari auf dem iPhone kann das nicht.
  const VIB = { light: 8, medium: 18, heavy: 30, success: [20, 60, 30] };
  // Chrome blockt vibrate() vor dem ersten Tippen und meldet das als Fehler, also erst danach
  N.haptic = kind => { try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(VIB[kind] || 12); } catch {} };
  // Halten zum Beenden: 16 Impulse am Stück, immer länger. 0 bricht ab. Den Takt hält das System, nicht die Seite.
  N.hold = ms => { try { if (navigator.vibrate) navigator.vibrate(ms ? Array.from({ length: 31 }, (_, i) => i % 2 ? Math.round(ms / 16) - 6 - (i - 1) / 2 : 6 + i / 2) : 0); } catch {} };
  if (!isNative) return;
  const IOS = N.platform === 'ios';
  N.ios = IOS;
  document.documentElement.classList.add('native', 'platform-' + N.platform);

  const loadScript = src => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Datei fehlt: ' + src));
    document.head.appendChild(s);
  });

  // Capacitor-Kern und Bluetooth-Plugin liegen nach "npm run build" in www/vendor/
  N.ready = loadScript('vendor/capacitor.js')
    .then(() => loadScript('vendor/bluetooth-le.js'))
    .then(() => {
      const reg = window.capacitorExports.registerPlugin;
      N.plugins = {
        App: reg('App'), Filesystem: reg('Filesystem'), Share: reg('Share'), Screen: reg('FaltumScreen'),
        KeepAwake: reg('KeepAwake'), StatusBar: reg('StatusBar'), Keyboard: reg('Keyboard'),   // nur iOS
        Haptics: reg('Haptics')
      };
      // iOS: Die Leiste über der Tastatur (Pfeile zum nächsten Feld, Fertig) bleibt. Die Zahlentastatur
      // hat keine Eingabetaste, ohne die Leiste käme man nicht ins nächste Feld.
      if (IOS) N.plugins.Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => {});
      return window.capacitorCommunityBluetoothLe.BleClient;
    });
  N.ready.catch(e => console.error(e));

  // Lizenztexte der mitgelieferten Pakete (scripts/copy-vendor.mjs), erst beim Aufklappen geladen
  const liz = document.getElementById('fdLizenz');
  liz.hidden = false;
  liz.addEventListener('toggle', () => loadScript('vendor/lizenzen.js'), { once: true });
  // v0.35 Android: Abstände der System-Leisten als CSS-Variablen (Rand zu Rand, siehe FaltumScreenPlugin)
  if (!IOS) N.ready.then(() => N.plugins.Screen.insets()).then(r => {
    const st = document.documentElement.style;
    if (r && r.top > 0) { st.setProperty('--sat', r.top + 'px'); st.setProperty('--sab', r.bottom + 'px'); st.setProperty('--sal', r.left + 'px'); st.setProperty('--sar', r.right + 'px'); }
  }).catch(() => {});

  // Plugin-Methode aufrufen, sobald die Plugins geladen sind.
  // Wichtig: Ein Plugin-Objekt nie aus einem Promise zurückgeben (also kein "async () => plugin").
  // Capacitor beantwortet jede Eigenschaft mit einer Plugin-Methode, auch "then". Das Promise hält
  // das Objekt dann für ein Promise, wartet auf dessen "then" und wird nie fertig. So kam bis v0.25
  // kein Aufruf von Teilen, Bildschirm, Leisten und Zurück-Taste bei Android oder iOS an.
  const call = async (name, method, ...args) => { await N.ready; return N.plugins[name][method](...args); };

  // ---------------- Bildschirm und Systemleisten ----------------
  // Android: eigenes Plugin FaltumScreen. iOS: fertige Plugins KeepAwake und StatusBar.
  // Auf dem iPhone gibt es keine Navigationsleiste, nur die Schriftfarbe der Statusleiste
  // (DARK = helle Schrift für dunkle Farbschemata, LIGHT = dunkle Schrift für Kreide).
  N.keepScreenOn = on => (IOS
    ? call('KeepAwake', on ? 'keepAwake' : 'allowSleep')
    : call('Screen', 'keepOn', { on: !!on })).catch(() => {});
  if (!IOS) N.training = o => call('Screen', 'training', o).catch(() => {});   // v0.40: Benachrichtigung auf dem Sperrbildschirm
  N.setBars = (light, color) => (IOS
    ? call('StatusBar', 'setStyle', { style: light ? 'LIGHT' : 'DARK' })
    : call('Screen', 'setBars', { light: !!light, color: color || (light ? '#f2f2f7' : '#000000') })).catch(() => {});

  // ---------------- Haptik (Plugin @capacitor/haptics) ----------------
  N.haptic = kind => (kind === 'success'
    ? call('Haptics', 'notification', { type: 'SUCCESS' })
    : call('Haptics', 'impact', { style: kind === 'heavy' ? 'HEAVY' : kind === 'medium' ? 'MEDIUM' : 'LIGHT' })).catch(() => {});

  N.hold = ms => IOS ? ms && N.haptic('light') : call('Screen', 'hold', { ms }).catch(() => {});

  // ---------------- Dateien teilen (CSV, JSON) ----------------
  // Schließt man das Teilen-Fenster ohne Auswahl, meldet das Plugin "canceled". Das ist kein Fehler.
  // true = geteilt, false = abgebrochen (kein Fehler, keine Meldung)
  const share = opts => call('Share', 'share', opts).then(() => true, e => {
    if (/cancel/i.test(String(e && e.message || e))) return false;
    throw e;
  });
  N.shareFile = async (name, text, title) => {
    const r = await call('Filesystem', 'writeFile', { path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    return share({ title: title || name, files: [r.uri], dialogTitle: title || name });
  };
  N.shareImage = async (name, b64, title) => {   // Bild (PNG) als base64
    const r = await call('Filesystem', 'writeFile', { path: name, data: b64, directory: 'CACHE' });
    return share({ title: title || name, files: [r.uri], dialogTitle: title || name });
  };
  N.shareText = (text, title) => share({ title: title || 'Faltum', text, dialogTitle: title || 'Teilen' });

  // ---------------- Zurück-Taste ----------------
  // Nur Android: MainActivity ruft faltumBack(0 bis 1) während der Geste, null beim Abbruch, 'los' zum Zurückgehen
  N.onBack = (peek, back) => { window.faltumBack = x => x === 'los' ? back() : peek(x); };
  N.minimize = () => call('App', 'minimizeApp').catch(() => {});

  // ---------------- Bluetooth ----------------
  const BATT_SVC = '0000180f-0000-1000-8000-00805f9b34fb';
  const BATT_LVL = '00002a19-0000-1000-8000-00805f9b34fb';
  const norm = u => u === 'battery_service' ? BATT_SVC : u === 'battery_level' ? BATT_LVL : String(u).toLowerCase();
  const notFound = what => { const e = new Error(what + ' nicht gefunden'); e.name = 'NotFoundError'; return e; };

  // Fehler des Plugins in verständliche Meldungen übersetzen. name 'BtOff' heißt für app.js:
  // Meldung so anzeigen, wie sie ist.
  const btErr = msg => { const e = new Error(msg); e.name = 'BtOff'; return e; };
  const BT_OFF_MSG = IOS ? 'Bluetooth ist aus. Schalte es im Kontrollzentrum ein.'
                         : 'Bluetooth ist aus. Schalte es in den Schnelleinstellungen ein.';

  // iOS fragt beim ersten initialize() nach der Bluetooth-Erlaubnis. Damit das nicht schon beim
  // Öffnen der App passiert, sondern erst beim ersten "Sensoren suchen", merkt sich die App,
  // ob schon gefragt wurde.
  const ASKED = 'ft_bt_asked';
  const asked = () => { try { return !!localStorage.getItem(ASKED); } catch { return true; } };

  let blePromise = null;
  const ble = () => blePromise || (blePromise = N.ready.then(async B => {
    try { localStorage.setItem(ASKED, '1'); } catch {}
    try {
      await B.initialize({ androidNeverForLocation: true });   // fragt beim ersten Mal nach "Geräte in der Nähe" bzw. Bluetooth
    } catch (e) {
      const m = String(e && e.message || e);
      if (/permission|unauthori/i.test(m)) throw btErr(IOS
        ? 'Faltum darf kein Bluetooth verwenden. Erlaube es unter Einstellungen → Apps → Faltum → Bluetooth.'
        : 'Faltum darf kein Bluetooth verwenden. Erlaube „Geräte in der Nähe“ in den App-Einstellungen.');
      if (/unsupported/i.test(m)) throw btErr('Dieses Gerät kann kein Bluetooth LE.' + (window.FALTUM_VARIANT === 'demo' ? ' Im Simulator gehen nur die Demo-Sensoren.' : ''));
      throw e;
    }
    return B;
  }).catch(e => { blePromise = null; throw e; }));
  N.ble = ble;

  // Sensoren, die schon einmal verbunden waren, merkt sich die App (für das automatische Verbinden beim Start)
  const KNOWN = 'ft_known_sensors';
  const known = () => { try { return JSON.parse(localStorage.getItem(KNOWN)) || []; } catch { return []; } };
  const remember = (id, name) => {
    const list = known().filter(d => d.id !== id && d.name !== name);
    list.push({ id, name });
    try { localStorage.setItem(KNOWN, JSON.stringify(list.slice(-6))); } catch {}
  };
  N.forgetSensors = () => { try { localStorage.removeItem(KNOWN); } catch {} };

  class Chr extends EventTarget {
    constructor(dev, svc, c) { super(); this.dev = dev; this.svc = svc; this.uuid = c.uuid; this.props = c.properties || {}; this.value = null; }
    async startNotifications() {
      const B = await ble();
      await B.startNotifications(this.dev.id, this.svc, this.uuid, dv => {
        this.value = dv; this.dispatchEvent(new Event('characteristicvaluechanged'));
      });
      return this;
    }
    async readValue() { const B = await ble(); this.value = await B.read(this.dev.id, this.svc, this.uuid); return this.value; }
    async writeValue(buf) {
      const B = await ble();
      const u8 = buf instanceof DataView ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
      const dv = new DataView(u8.slice().buffer);
      if (!this.props.write && this.props.writeWithoutResponse) await B.writeWithoutResponse(this.dev.id, this.svc, this.uuid, dv);
      else await B.write(this.dev.id, this.svc, this.uuid, dv);
    }
  }
  class Svc {
    constructor(dev, s) { this.dev = dev; this.uuid = s.uuid; this.chars = s.characteristics || []; }
    async getCharacteristic(u) {
      const id = norm(u), c = this.chars.find(x => String(x.uuid).toLowerCase() === id);
      if (!c) throw notFound('Merkmal ' + u);
      return new Chr(this.dev, this.uuid, c);
    }
  }
  class Gatt {
    constructor(dev) { this.device = dev; this.connected = false; this.services = []; }
    async connect() {
      const B = await ble(), dev = this.device;
      const onLost = () => { this.connected = false; dev.dispatchEvent(new Event('gattserverdisconnected')); };
      try { await B.connect(dev.id, onLost, { timeout: 12000 }); }
      catch (e) {
        // Bekanntes Android-Problem (Anleitung des Bluetooth-Plugins, „Troubleshooting“): connect() scheitert
        // bei einem Gerät, das schon einmal verbunden war, obwohl es gerade nicht verbunden ist. Abhilfe laut
        // Anleitung: erst disconnect(), dann noch einmal connect(). Nur ein zweiter Versuch, nur auf Android.
        if (IOS || /time ?out/i.test(String(e && e.message || e))) throw e;   // Sensor nicht in Reichweite: nicht doppelt warten
        try { await B.disconnect(dev.id); } catch {}
        await B.connect(dev.id, onLost, { timeout: 12000 });
      }
      this.connected = true;
      try { this.services = await B.getServices(dev.id); } catch { this.services = []; }
      remember(dev.id, dev.name);
      return this;
    }
    disconnect() { this.connected = false; ble().then(B => B.disconnect(this.device.id)).catch(() => {}); }
    async getPrimaryService(u) {
      const id = norm(u), s = this.services.find(x => String(x.uuid).toLowerCase() === id);
      if (!s) throw notFound('Dienst ' + u);
      return new Svc(this.device, s);
    }
  }
  class Dev extends EventTarget {
    constructor(id, name) { super(); this.id = id; this.name = name || 'Sensor'; this.gatt = new Gatt(this); }
  }
  const devs = new Map();
  const devOf = (id, name) => { let d = devs.get(id); if (!d) { d = new Dev(id, name); devs.set(id, d); } else if (name) d.name = name; return d; };

  // Sucht ein paar Sekunden nach Sensoren (Name beginnt mit VB-), ohne Auswahlliste.
  // Hört früher auf, sobald links und rechts gefunden sind.
  N.scanSensors = async (ms = 6000) => {
    const B = await ble();
    if (!(await B.isEnabled())) throw btErr(BT_OFF_MSG);
    const found = new Map();
    let done;
    const finished = new Promise(r => { done = r; });
    const timer = setTimeout(() => done(), ms);
    await B.requestLEScan({ namePrefix: 'VB-' }, r => {
      const name = (r.device && r.device.name) || r.localName || '';
      if (!/^VB-/.test(name)) return;
      found.set(r.device.deviceId, devOf(r.device.deviceId, name));
      const names = [...found.values()].map(d => d.name);
      if (names.some(n => /-L\b/i.test(n)) && names.some(n => /-R\b/i.test(n))) done();
    });
    await finished;
    clearTimeout(timer);
    try { await B.stopLEScan(); } catch {}
    // v0.32: Anleitung des Plugins („Troubleshooting“): Ist der Standortdienst aus, findet Android keine Geräte.
    // Ab Android 12 braucht die App den Standort nicht (neverForLocation), deshalb nur bis Android 11 darauf hinweisen.
    if (!found.size && !IOS) {
      const v = +((navigator.userAgent.match(/Android (\d+)/) || [])[1] || 99);
      let loc = true;
      if (v < 12) { try { loc = await B.isLocationEnabled(); } catch {} }
      if (!loc) throw btErr('Kein Sensor gefunden. Auf diesem Android findet die Suche nur mit eingeschaltetem Standort etwas. Standort in den Schnelleinstellungen einschalten und noch einmal suchen.');
    }
    return [...found.values()];
  };

  const bluetooth = {
    async requestDevice() {
      const B = await ble();
      try {
        const d = await B.requestDevice({ namePrefix: 'VB-', optionalServices: [norm('a1b20000-5c1d-4e8b-9f00-766f6c6c6579'), BATT_SVC] });
        return devOf(d.deviceId, d.name);
      } catch (e) {
        if (/cancel/i.test(String(e && e.message))) throw notFound('Gerät');
        throw e;
      }
    },
    async getDevices() {
      const list = known();
      // iOS kennt ein Gerät erst, wenn die App es beim System abgefragt hat (retrievePeripherals).
      // Ohne diesen Schritt scheitert connect() mit "Device not found". Android verbindet direkt über die Adresse.
      if (IOS && list.length) { try { const B = await ble(); await B.getDevices(list.map(d => d.id)); } catch { return []; } }
      return list.map(d => devOf(d.id, d.name));
    },
    async getAvailability() {
      if (!asked()) return true;   // noch nicht nach Bluetooth gefragt: nicht schon beim Öffnen fragen (iOS und Android)
      try { const B = await ble(); return await B.isEnabled(); } catch { return false; }
    }
  };
  try { Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true }); }
  catch { window.__ftBluetooth = bluetooth; }
})();
