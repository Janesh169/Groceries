// Data layer. Two interchangeable backends with the same API:
//  - FirestoreStore: live sync between phones (used when firebase-config.js is filled in)
//  - LocalStore:     data kept on this device only (demo mode / before Firebase is set up)
//
// State shape given to listeners: { items: [], bills: [], activity: [], meta: {}, ready: bool }
// Writes go through apply(ops): ops = [{ op: 'set'|'merge'|'delete', col, id, data }]
// and are atomic in both backends.

const COLS = ['items', 'bills', 'activity', 'meta'];

export function newId(len = 20) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

function toState(raw) {
  const list = (col) => Object.entries(raw[col] || {}).map(([id, d]) => ({ id, ...d }));
  return {
    items: list('items'),
    bills: list('bills'),
    activity: list('activity').sort((a, b) => b.at - a.at).slice(0, 80),
    meta: (raw.meta && raw.meta.state) || {},
  };
}

/* ---------------- Local (this device only) ---------------- */

export class LocalStore {
  constructor(familyKey) {
    this.key = 'maligai:local:' + familyKey;
    this.listeners = new Set();
    this.mode = 'local';
    window.addEventListener('storage', (e) => { if (e.key === this.key) this._emit(); });
  }
  _read() {
    try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch { return {}; }
  }
  _emit() {
    const s = { ...toState(this._read()), ready: true };
    this.listeners.forEach((cb) => cb(s));
  }
  subscribe(cb) {
    this.listeners.add(cb);
    queueMicrotask(() => this._emit());
    return () => this.listeners.delete(cb);
  }
  async exists() { return !!this._read().meta; }
  async apply(ops) {
    const raw = this._read();
    for (const o of ops) {
      raw[o.col] = raw[o.col] || {};
      if (o.op === 'delete') delete raw[o.col][o.id];
      else if (o.op === 'merge') raw[o.col][o.id] = { ...(raw[o.col][o.id] || {}), ...o.data };
      else raw[o.col][o.id] = { ...o.data };
    }
    localStorage.setItem(this.key, JSON.stringify(raw));
    this._emit();
  }
}

/* ---------------- Firestore (live sync) ---------------- */

let sharedInit = null; // one Firebase app per page

export class FirestoreStore {
  constructor(familyKey, config, { emulator = false } = {}) {
    this.familyKey = familyKey;
    this.config = config;
    this.emulator = emulator;
    this.mode = 'cloud';
    this.listeners = new Set();
    this.raw = { items: {}, bills: {}, activity: {}, meta: {} };
    this.loaded = new Set();
    this.unsubs = [];
    this.pending = false;
    this.fb = null;
  }

  async _init() {
    if (this.fb) return;
    if (!sharedInit) {
      sharedInit = (async () => {
        const fb = await import('../vendor/firebase.js');
        const app = fb.initializeApp(this.config);
        let cache;
        try { cache = fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }); }
        catch { cache = fb.memoryLocalCache(); }
        const db = fb.initializeFirestore(app, { localCache: cache });
        if (this.emulator) fb.connectFirestoreEmulator(db, location.hostname, 8080);
        return { fb, db };
      })();
    }
    const { fb, db } = await sharedInit;
    this.db = db;
    this.fb = fb;
  }

  _col(name) { return this.fb.collection(this.db, 'families', this.familyKey, name); }
  _doc(col, id) { return this.fb.doc(this.db, 'families', this.familyKey, col, id); }

  _emit() {
    const s = { ...toState(this.raw), ready: COLS.every((c) => this.loaded.has(c)), pending: this.pending };
    this.listeners.forEach((cb) => cb(s));
  }

  subscribe(cb) {
    this.listeners.add(cb);
    if (this.unsubs.length === 0) this._listen();
    return () => this.listeners.delete(cb);
  }

  async _listen() {
    await this._init();
    const fb = this.fb;
    const watch = (name, ref) => {
      const un = fb.onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
        const out = {};
        snap.forEach((d) => { out[d.id] = d.data(); });
        this.raw[name] = out;
        this.loaded.add(name);
        this.pending = snap.metadata.hasPendingWrites;
        this._emit();
      }, (err) => {
        console.error('Sync error', name, err);
        this.loaded.add(name);
        this.error = err;
        this._emit();
      });
      this.unsubs.push(un);
    };
    watch('items', this._col('items'));
    watch('bills', this._col('bills'));
    watch('meta', this._col('meta'));
    watch('activity', fb.query(this._col('activity'), fb.orderBy('at', 'desc'), fb.limit(80)));
  }

  async exists() {
    await this._init();
    try {
      const snap = await this.fb.getDoc(this._doc('meta', 'state'));
      return snap.exists();
    } catch (e) {
      console.warn('Could not check family (offline?)', e);
      return true; // assume yes when offline; data will appear once online
    }
  }

  async apply(ops) {
    await this._init();
    const b = this.fb.writeBatch(this.db);
    for (const o of ops) {
      const ref = this._doc(o.col, o.id);
      if (o.op === 'delete') b.delete(ref);
      else if (o.op === 'merge') b.set(ref, o.data, { merge: true });
      else b.set(ref, o.data);
    }
    // Don't await the server: with offline cache the write is applied locally
    // immediately and synced when the phone is back online.
    b.commit().catch((e) => { console.error('Write failed', e); this.onError && this.onError(e); });
  }
}
