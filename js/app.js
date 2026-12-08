import { PEOPLE, CATEGORIES, seedItems, QTY_CHIPS } from './seed.js';
import { LocalStore, FirestoreStore, newId } from './store.js';
import { firebaseConfig } from './firebase-config.js';
import { I } from './icons.js';

/* ============================================================
   Helpers
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('maligai:' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('maligai:' + k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem('maligai:' + k); },
};

const params = new URLSearchParams(location.search);
const EMU = params.has('emu'); // local Firebase emulator (testing only)
const EMU_CONFIG = { apiKey: 'demo-key', projectId: 'demo-maligai', appId: '1:1:web:1' };
const CLOUD = EMU || !!firebaseConfig.apiKey;
const LIST_KINDS = ['add', 'edit', 'remove'];

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = (n) => inr.format(Math.round(n || 0));
const kMoney = (n) => (n >= 100000 ? '₹' + (n / 100000).toFixed(1).replace(/\.0$/, '') + 'L'
  : n >= 1000 ? '₹' + (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : '₹' + Math.round(n));

const fmtDay = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
function fmtWhen(ts) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today, ' + fmtTime(ts);
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday, ' + fmtTime(ts);
  return fmtDay(ts) + ', ' + fmtTime(ts);
}
function todayISO() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
const isoDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const monthKeyShift = (key, delta) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthName = (key, style = 'long') => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', style === 'long' ? { month: 'long', year: 'numeric' } : { month: 'short' }); };

const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
let actx;
function chime() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime;
    [784, 1175].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const s = t + i * 0.16;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.22, s + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.4);
      o.connect(g).connect(actx.destination); o.start(s); o.stop(s + 0.45);
    });
  } catch {}
}

/* ============================================================
   App state
   ============================================================ */
const app = {
  key: null, me: null, store: null,
  S: { items: [], bills: [], activity: [], meta: {}, ready: false },
  tab: LS.get('tab', 'shop'),
  shopFilter: 'all', search: '',
  lastSeen: 0, alerted: new Set(),
  chartRange: 6, chartSel: null,
};

const cats = () => (app.S.meta.categories && app.S.meta.categories.length ? app.S.meta.categories : CATEGORIES);
const catOf = (id) => { const c = cats(); return c.find((x) => x.id === id) || c.find((x) => x.id === 'other') || c[c.length - 1]; };
const person = (n) => PEOPLE.find((p) => p.name === n) || { name: n || 'Someone', color: '#64748B', emoji: '🙂' };
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const familyLink = () => `${location.origin}${location.pathname}?k=${app.key}`;

function act(kind, name, detail = '') {
  return { op: 'set', col: 'activity', id: newId(), data: { at: Date.now(), by: app.me, kind, name, detail } };
}

/* ============================================================
   Boot / onboarding
   ============================================================ */
function makeStore(key) {
  const s = CLOUD
    ? new FirestoreStore(key, EMU ? EMU_CONFIG : firebaseConfig, { emulator: EMU })
    : new LocalStore(key);
  s.onError = (e) => toast(e && e.code === 'permission-denied'
    ? 'Not allowed to save. Check the Firebase rules.'
    : "Couldn't save just now. It will retry when online.");
  return s;
}

function keyIntoUrl() {
  const u = new URL(location.href);
  if (u.searchParams.get('k') !== app.key || u.hash) {
    u.searchParams.set('k', app.key); u.hash = '';
    history.replaceState(history.state, '', u);
  }
}

function parseKey(text) {
  const v = (text || '').trim();
  try {
    const u = new URL(v);
    return u.searchParams.get('k') || new URLSearchParams(u.hash.slice(1)).get('k');
  } catch {}
  return /^[A-Za-z0-9]{16,64}$/.test(v) ? v : null;
}

function boot() {
  registerSW();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); app.installEvt = e; });
  window.addEventListener('popstate', onPopState);

  const fromUrl = params.get('k') || new URLSearchParams(location.hash.slice(1)).get('k');
  if (fromUrl && fromUrl !== LS.get('key')) { LS.set('key', fromUrl); }
  app.key = fromUrl || LS.get('key');
  app.me = LS.get('me');
  if (!app.key) return showWelcome();
  keyIntoUrl();
  app.store = makeStore(app.key);
  if (!app.me || !PEOPLE.some((p) => p.name === app.me)) return showWho(startApp);
  startApp();
}

function showWelcome() {
  document.body.className = 'onboard';
  $('#app').innerHTML = `
  <main class="onb">
    <div class="onb-hero">
      <div class="logo big">ம</div>
      <h1>Maligai</h1>
      <p class="onb-tag">The family grocery list<br><span>மளிகை பட்டியல்</span></p>
    </div>
    <section class="card onb-card">
      <h2>New here?</h2>
      <p class="muted">Start your family's list. It comes loaded with the 38-item monthly list, and you'll get a link to send to Amma and Appa.</p>
      <button class="btn primary big block" data-act="create">${I.plus} Create our family list</button>
    </section>
    <section class="card onb-card">
      <h2>Got a link from family?</h2>
      <p class="muted">Paste it here, or just open the link on this phone.</p>
      <input id="joinInput" class="input" placeholder="Paste the link here" autocomplete="off" autocapitalize="off" spellcheck="false">
      <p class="err" id="joinErr" role="alert"></p>
      <button class="btn big block" data-act="join">Open the list</button>
    </section>
    ${CLOUD ? '' : '<p class="demo-note">Demo mode: Firebase isn\'t connected yet, so the list is saved only on this phone.</p>'}
  </main>`;
  $('#app').onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'create') {
      app.key = newId(24);
      LS.set('key', app.key); keyIntoUrl();
      app.store = makeStore(app.key);
      showWho(async () => {
        const now = Date.now();
        const ops = [{ op: 'set', col: 'meta', id: 'state', data: { categories: CATEGORIES, createdAt: now, createdBy: app.me, tripStartedAt: now, tripStartedBy: app.me } }];
        for (const it of seedItems()) {
          ops.push({ op: 'set', col: 'items', id: newId(), data: { ...it, extra: false, ticked: false, createdAt: now, createdBy: app.me, updatedAt: now, updatedBy: app.me } });
        }
        ops.push(act('create', 'the family list'));
        await app.store.apply(ops);
        startApp();
        setTimeout(() => openInvite(true), 400);
      });
    } else {
      const key = parseKey($('#joinInput').value);
      const err = $('#joinErr');
      if (!key) { err.textContent = "That doesn't look like a Maligai link. Copy the whole link and try again."; return; }
      b.disabled = true; b.textContent = 'Checking…';
      const st = makeStore(key);
      const ok = await st.exists();
      b.disabled = false; b.textContent = 'Open the list';
      if (!ok) { err.textContent = "Couldn't find that list. Check the link and try again."; return; }
      app.key = key; app.store = st; LS.set('key', key); keyIntoUrl();
      showWho(startApp);
    }
  };
}

function whoButtons(current) {
  return PEOPLE.map((p) => `
    <button class="who-btn${p.name === current ? ' on' : ''}" data-who="${esc(p.name)}" style="--c:${p.color}">
      <span class="who-emoji">${p.emoji}</span>
      <span class="who-name">${esc(p.name)}</span>
      ${p.tamil ? `<span class="who-ta">${esc(p.tamil)}</span>` : ''}
    </button>`).join('');
}

function chooseMe(name) {
  app.me = name; LS.set('me', name);
  if (!LS.get('seen:' + app.key)) LS.set('seen:' + app.key, Date.now());
}

function showWho(done) {
  document.body.className = 'onboard';
  $('#app').innerHTML = `
  <main class="onb">
    <div class="onb-hero small">
      <div class="logo">ம</div>
      <h1>Who's using this phone?</h1>
      <p class="muted">So everyone can see who changed what. You can change this later.</p>
    </div>
    <div class="who-grid">${whoButtons()}</div>
  </main>`;
  $('#app').onclick = (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    chooseMe(b.dataset.who);
    $('#app').onclick = null;
    done();
  };
}

/* ============================================================
   Main shell
   ============================================================ */
function startApp() {
  document.body.className = '';
  app.lastSeen = LS.get('seen:' + app.key, Date.now());
  $('#app').onclick = null;
  $('#app').innerHTML = `
  <header class="top">
    <div class="brand"><span class="logo">ம</span><div><b>Maligai</b><small>மளிகை</small></div></div>
    <div class="top-right">
      <span id="sync" class="sync"></span>
      <button class="me-btn" data-action="settings" aria-label="Settings">
        <span class="me-emoji">${person(app.me).emoji}</span><span>${esc(app.me)}</span>${I.gear}
      </button>
    </div>
  </header>
  <main id="view" class="view"></main>
  <div id="fab"></div>
  <nav class="tabs" id="tabs">
    <button data-tab="shop">${I.cart}<span>Shop</span><i class="dot"></i></button>
    <button data-tab="list">${I.list}<span>List</span></button>
    <button data-tab="bills">${I.rupee}<span>Bills</span></button>
  </nav>`;
  $('#app').addEventListener('click', onClick);
  $('#app').addEventListener('input', onInput);
  window.addEventListener('online', renderSync);
  window.addEventListener('offline', renderSync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderView(); });
  renderView();
  app.store.subscribe((s) => {
    const firstReady = !app.S.ready && s.ready;
    app.S = s;
    onData(firstReady);
  });
}

function unseenChanges() {
  return app.S.activity
    .filter((a) => a.at > app.lastSeen && a.by !== app.me && LIST_KINDS.includes(a.kind))
    .sort((a, b) => a.at - b.at);
}

function onData(firstReady) {
  const unseen = unseenChanges();
  if (firstReady) unseen.forEach((a) => app.alerted.add(a.id));
  else if (app.S.ready) {
    const fresh = unseen.filter((a) => !app.alerted.has(a.id));
    fresh.forEach((a) => app.alerted.add(a.id));
    if (fresh.length) {
      const who = [...new Set(fresh.map((a) => a.by))].join(' & ');
      vibrate([200, 90, 200]); chime();
      toast(`${I.bell} ${esc(who)} just changed the list`, { action: 'See', onAction: showChanges, ms: 7000 });
    }
  }
  const n = unseen.length;
  document.title = n ? `(${n}) Maligai` : 'Maligai';
  try { n ? navigator.setAppBadge && navigator.setAppBadge(n) : navigator.clearAppBadge && navigator.clearAppBadge(); } catch {}
  renderView();
}

function renderSync() {
  const el = $('#sync');
  if (!el) return;
  let cls, txt;
  if (!CLOUD) { cls = 'demo'; txt = 'Demo'; }
  else if (!navigator.onLine) { cls = 'off'; txt = 'Offline'; }
  else if (app.S.pending) { cls = 'saving'; txt = 'Saving'; }
  else { cls = 'live'; txt = 'Live'; }
  el.className = 'sync ' + cls;
  el.innerHTML = `<i></i>${txt}`;
  el.title = cls === 'off' ? 'No internet. Changes are saved and will sync later.' : cls === 'demo' ? 'Saved on this phone only' : 'Synced with family';
}

function setTab(t) {
  if (app.tab === t) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  app.tab = t; LS.set('tab', t);
  $('#view').innerHTML = '';
  renderView();
  scrollTo(0, 0);
}

function renderView() {
  const v = $('#view');
  if (!v) return;
  renderSync();
  $('#tabs').querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === app.tab));
  $('#tabs [data-tab="shop"]').classList.toggle('has-dot', unseenChanges().length > 0);
  if (!app.S.ready) {
    v.innerHTML = `<div class="loading"><div class="spinner"></div><p>Loading your list…</p></div>`;
    $('#fab').innerHTML = '';
    return;
  }
  if (app.tab === 'list') {
    if (!$('#listBody')) v.innerHTML = listShellHTML();
    $('#listBody').innerHTML = listBodyHTML();
  } else if (app.tab === 'bills') {
    v.innerHTML = billsHTML();
  } else {
    v.innerHTML = shopHTML();
  }
  const fab = { shop: ['add-extra', 'Extra item', I.plus], list: ['add-item', 'Add item', I.plus], bills: ['add-bill', 'Add bill', I.plus] }[app.tab];
  $('#fab').innerHTML = `<button class="fab" data-action="${fab[0]}">${fab[2]}<span>${fab[1]}</span></button>`;
}

/* ============================================================
   Shop tab
   ============================================================ */
function itemBadge(it) {
  if ((it.createdAt || 0) > app.lastSeen && it.createdBy !== app.me) return '<span class="badge new">NEW</span>';
  if ((it.updatedAt || 0) > app.lastSeen && it.updatedBy !== app.me) return '<span class="badge chg">CHANGED</span>';
  return '';
}

function groupByCat(items) {
  return cats().map((c) => [c, items.filter((i) => catOf(i.cat).id === c.id)]).filter(([, l]) => l.length);
}

function changeText(a) {
  const n = `<b>${esc(a.name)}</b>`;
  const d = a.detail ? ` <span class="muted">· ${esc(a.detail)}</span>` : '';
  switch (a.kind) {
    case 'add': return `Added ${n}${d}`;
    case 'edit': return `Changed ${n}${d}`;
    case 'remove': return `Removed ${n}`;
    case 'bill': return `Added a bill: ${n}${d}`;
    case 'reset': return 'Started a new shopping trip';
    case 'create': return 'Created the family list';
    case 'cats': return 'Updated the sections';
    default: return n;
  }
}

function changeBannerHTML() {
  const ch = unseenChanges();
  if (!ch.length) return '';
  const who = [...new Set(ch.map((a) => a.by))];
  const shown = ch.slice(-6);
  return `
  <section class="alert" role="status">
    <div class="alert-head">
      <span class="alert-ico">${I.bell}</span>
      <div><b>${esc(who.join(' & '))} changed the list</b>
      <small>${ch.length} change${ch.length > 1 ? 's' : ''} · ${fmtWhen(ch[ch.length - 1].at)}</small></div>
    </div>
    <ul class="alert-list">
      ${ch.length > shown.length ? `<li class="muted">…and ${ch.length - shown.length} earlier</li>` : ''}
      ${shown.map((a) => `<li class="k-${a.kind}"><span class="k-ico">${a.kind === 'add' ? '+' : a.kind === 'remove' ? '−' : '✎'}</span><span>${changeText(a)}</span></li>`).join('')}
    </ul>
    <button class="btn dark block" data-action="ack">${I.check} OK, got it</button>
  </section>`;
}

function shopRow(it) {
  const warn = it.ticked && (it.updatedAt || 0) > (it.tickedAt || 0) && it.updatedBy !== it.tickedBy;
  return `
  <button class="row${it.ticked ? ' done' : ''}" data-action="tick" data-id="${it.id}" aria-pressed="${!!it.ticked}">
    <span class="check">${I.check}</span>
    <span class="row-main">
      <span class="row-name">${esc(it.name)}${itemBadge(it)}</span>
      ${it.alt ? `<span class="row-alt">${esc(it.alt)}</span>` : ''}
      ${it.note ? `<span class="row-note">${esc(it.note)}</span>` : ''}
      ${warn ? `<span class="row-warn">${I.alert}${esc(it.updatedBy)} changed this after it was ticked. Please check.</span>` : ''}
    </span>
    ${it.qty ? `<span class="qty">${esc(it.qty)}</span>` : ''}
  </button>`;
}

function installHintHTML() {
  if (isStandalone() || LS.get('installHintOff')) return '';
  return `
  <section class="hint-card">
    <span class="hint-ico">${I.phone}</span>
    <div><b>Add to home screen</b><small>Open it like an app, even without internet.</small></div>
    <button class="btn small" data-action="install">How?</button>
    <button class="icon-btn" data-action="install-off" aria-label="Hide">${I.close}</button>
  </section>`;
}

function shopHTML() {
  const items = [...app.S.items].sort(byOrder);
  const extras = items.filter((i) => i.extra);
  const monthly = items.filter((i) => !i.extra);
  const total = items.length;
  const done = items.filter((i) => i.ticked).length;
  const left = total - done;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const m = app.S.meta;
  const billedThisTrip = app.S.bills.some((b) => b.type === 'monthly' && (b.createdAt || 0) >= (m.tripStartedAt || 0));

  if (!total) {
    return `${changeBannerHTML()}
    <div class="empty"><div class="empty-art">🧺</div><h2>The list is empty</h2>
    <p class="muted">Add items on the List tab.</p>
    <button class="btn primary big" data-action="add-item">${I.plus} Add item</button></div>`;
  }

  const f = app.shopFilter;
  const vis = (i) => (f === 'all' ? true : f === 'todo' ? !i.ticked : i.ticked);
  const section = (title, icon, list, cls = '', color = '') => {
    const shown = list.filter(vis);
    if (!shown.length) return '';
    const l = list.filter((i) => !i.ticked).length;
    return `
    <section class="sec ${cls}" ${color ? `style="--cat:${color}"` : ''}>
      <h3 class="sec-h"><span class="sec-ico">${icon}</span><span class="sec-name">${esc(title)}</span>
        <span class="sec-count ${l ? '' : 'all-done'}">${l ? `${l} left` : `${I.check} done`}</span></h3>
      <div class="rows">${shown.map(shopRow).join('')}</div>
    </section>`;
  };

  let body = '';
  if (extras.length) body += section('Extra · only this time', '⭐', extras, 'sec-extra', '#D99A0B');
  for (const [c, list] of groupByCat(monthly)) body += section(c.name, c.icon, list, '', c.color);
  if (!body) body = `<div class="empty small"><p class="muted">${f === 'todo' ? 'Nothing left to buy 🎉' : 'Nothing ticked yet.'}</p></div>`;

  const allDone = left === 0;
  return `
  ${installHintHTML()}
  <section class="trip card${allDone ? ' complete' : ''}">
    <div class="trip-top">
      <div class="trip-info">
        <span class="eyebrow">Shopping trip</span>
        <h2>${allDone ? 'All bought! 🎉' : left === total ? `${total} items to buy` : `${left} more to buy`}</h2>
        <small>Started ${m.tripStartedAt ? fmtDay(m.tripStartedAt) : '—'}${m.tripStartedBy ? ` by ${esc(m.tripStartedBy)}` : ''}</small>
      </div>
      <div class="ring" style="--p:${pct}"><div><b>${done}</b><span>of ${total}</span></div></div>
    </div>
    ${billedThisTrip ? `<p class="trip-note">${I.check}<span>Bill added for this trip. When it's time for next month's shopping, tap <b>Start new trip</b>.</span></p>` : ''}
    <div class="trip-actions">
      <button class="btn ${billedThisTrip ? '' : 'primary'}" data-action="add-bill">₹ Add bill</button>
      <button class="btn ${billedThisTrip ? 'primary' : 'ghost'}" data-action="new-trip">${I.refresh} Start new trip</button>
    </div>
  </section>
  ${changeBannerHTML()}
  <div class="seg-tabs" role="tablist">
    ${[['all', 'All', total], ['todo', 'To buy', left], ['done', 'Bought', done]].map(([k, t, n]) =>
      `<button class="${f === k ? 'on' : ''}" data-action="filter" data-f="${k}">${t} <span>${n}</span></button>`).join('')}
  </div>
  ${body}
  <div class="bottom-space"></div>`;
}

function toggleTick(id) {
  const it = app.S.items.find((i) => i.id === id);
  if (!it) return;
  const t = !it.ticked;
  vibrate(t ? 15 : 8);
  app.store.apply([{ op: 'merge', col: 'items', id, data: t
    ? { ticked: true, tickedBy: app.me, tickedAt: Date.now() }
    : { ticked: false, tickedBy: null, tickedAt: null } }]);
}

function showChanges() {
  if (app.tab !== 'shop') setTab('shop');
  requestAnimationFrame(() => {
    const el = $('.alert');
    if (el) scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 70), behavior: 'smooth' });
  });
}

function ackChanges() {
  const ch = unseenChanges();
  app.lastSeen = Math.max(Date.now(), ...ch.map((a) => a.at));
  LS.set('seen:' + app.key, app.lastSeen);
  onData(false);
}

async function newTrip() {
  const ticked = app.S.items.filter((i) => i.ticked);
  const boughtExtras = ticked.filter((i) => i.extra);
  const ok = await confirmSheet({
    title: 'Start a new shopping trip?',
    body: `Everything on the list will be unticked so it's ready for the next shop.${boughtExtras.length ? ` The ${boughtExtras.length} bought extra item${boughtExtras.length > 1 ? 's' : ''} will be removed.` : ''}`,
    ok: 'Start new trip',
  });
  if (!ok) return;
  const now = Date.now();
  const ops = [];
  for (const it of ticked) {
    if (it.extra) ops.push({ op: 'delete', col: 'items', id: it.id });
    else ops.push({ op: 'merge', col: 'items', id: it.id, data: { ticked: false, tickedBy: null, tickedAt: null } });
  }
  ops.push({ op: 'merge', col: 'meta', id: 'state', data: { tripStartedAt: now, tripStartedBy: app.me } });
  ops.push(act('reset', 'new trip'));
  await app.store.apply(ops);
  app.shopFilter = 'all';
  if (app.tab !== 'shop') setTab('shop');
  toast(`${I.check} New trip started. Happy shopping!`);
}

/* ============================================================
   List tab
   ============================================================ */
function listShellHTML() {
  return `
  <div class="list-head">
    <label class="search">${I.search}<input id="search" type="search" placeholder="Search items" value="${esc(app.search)}" autocomplete="off"></label>
  </div>
  <div id="listBody"></div>`;
}

function listRow(it) {
  const edited = (it.updatedAt || 0) - (it.createdAt || 0) > 1000;
  const addedLater = (it.createdAt || 0) > (app.S.meta.createdAt || 0) + 60000;
  const meta = edited ? `Edited by ${esc(it.updatedBy)} · ${fmtDay(it.updatedAt)}`
    : addedLater ? `Added by ${esc(it.createdBy)} · ${fmtDay(it.createdAt)}` : '';
  return `
  <button class="row lrow" data-action="edit-item" data-id="${it.id}">
    <span class="row-main">
      <span class="row-name">${esc(it.name)}${itemBadge(it)}</span>
      ${it.alt ? `<span class="row-alt">${esc(it.alt)}</span>` : ''}
      ${it.note ? `<span class="row-note">${esc(it.note)}</span>` : ''}
      ${meta ? `<span class="row-meta">${meta}</span>` : ''}
    </span>
    ${it.qty ? `<span class="qty">${esc(it.qty)}</span>` : ''}
    <span class="chev">${I.chevron}</span>
  </button>`;
}

function listBodyHTML() {
  const q = app.search.trim().toLowerCase();
  const all = [...app.S.items].sort(byOrder);
  const items = q ? all.filter((i) => [i.name, i.alt, i.note, i.qty].some((t) => (t || '').toLowerCase().includes(q))) : all;
  const extras = items.filter((i) => i.extra);
  const monthly = items.filter((i) => !i.extra);
  const nMonthly = all.filter((i) => !i.extra).length;
  const nExtra = all.length - nMonthly;

  let html = '';
  if (!q) {
    html += `<p class="list-summary"><b>${nMonthly}</b> items every month${nExtra ? ` · <b>${nExtra}</b> only this time` : ''}</p>`;
  }
  if (q && !items.length) {
    html += `<div class="empty small"><p class="muted">No item called “${esc(app.search.trim())}”.</p>
      <button class="btn primary" data-action="add-item" data-prefill="${esc(app.search.trim())}">${I.plus} Add “${esc(app.search.trim())}”</button></div>`;
  }
  if (extras.length) {
    html += `<section class="sec sec-extra" style="--cat:#D99A0B"><h3 class="sec-h"><span class="sec-ico">⭐</span><span class="sec-name">Only this time</span><span class="sec-count">${extras.length}</span></h3>
      <div class="rows">${extras.map(listRow).join('')}</div></section>`;
  }
  for (const [c, list] of groupByCat(monthly)) {
    html += `<section class="sec" style="--cat:${c.color}"><h3 class="sec-h"><span class="sec-ico">${c.icon}</span><span class="sec-name">${esc(c.name)}</span><span class="sec-count">${list.length}</span></h3>
      <div class="rows">${list.map(listRow).join('')}</div></section>`;
  }
  if (!q) {
    html += `
    <section class="tools">
      <button class="tool" data-action="new-trip"><span class="tool-ico">${I.refresh}</span><span><b>Start new trip</b><small>Untick everything for the next shop</small></span></button>
      <button class="tool" data-action="share-list"><span class="tool-ico wa">${I.whatsapp}</span><span><b>Send list on WhatsApp</b><small>Items still to buy, as a message</small></span></button>
      <button class="tool" data-action="activity"><span class="tool-ico">${I.clock}</span><span><b>Recent changes</b><small>Who changed what, and when</small></span></button>
      <button class="tool" data-action="cats"><span class="tool-ico">${I.list}</span><span><b>Edit sections</b><small>Rename or add sections like “Dairy”</small></span></button>
    </section>`;
  }
  return html + '<div class="bottom-space"></div>';
}

function openItemSheet({ item = null, extra = false, prefill = '' } = {}) {
  const isNew = !item;
  const v = item || { name: prefill, alt: '', qty: '', note: '', cat: LS.get('lastCat', 'other'), extra };
  const s = openSheet(`
    <div class="sheet-head"><h3>${isNew ? (extra ? 'Add an extra item' : 'Add item') : 'Edit item'}</h3>
      <button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <form class="form" id="itemForm" autocomplete="off">
      <label class="lbl" for="f-name">Item name</label>
      <input class="input big" id="f-name" name="name" required value="${esc(v.name)}" placeholder="e.g. உளுத்தம் பருப்பு or Urad dal">
      <p class="hint warn" id="dupHint"></p>
      <label class="lbl" for="f-alt">Other name <span class="opt">optional</span></label>
      <input class="input" id="f-alt" name="alt" value="${esc(v.alt)}" placeholder="Same item in Tamil or English">
      <label class="lbl" for="f-qty">How much?</label>
      <input class="input" id="f-qty" name="qty" value="${esc(v.qty)}" placeholder="e.g. 1 kg, 2 packets">
      <div class="chips">${QTY_CHIPS.map((q) => `<button type="button" class="chip" data-qty="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <label class="lbl">Section</label>
      <div class="cat-pick">${cats().map((c) => `
        <label class="catopt" style="--cat:${c.color}"><input type="radio" name="cat" value="${c.id}" ${catOf(v.cat).id === c.id ? 'checked' : ''}><span>${c.icon} ${esc(c.name)}</span></label>`).join('')}
      </div>
      <label class="lbl" for="f-note">Note <span class="opt">optional</span></label>
      <input class="input" id="f-note" name="note" value="${esc(v.note)}" placeholder="e.g. Aashirvaad brand, small packet">
      <label class="lbl">Keep on the list</label>
      <div class="seg">
        <label><input type="radio" name="keep" value="monthly" ${!v.extra ? 'checked' : ''}><span>Every month</span></label>
        <label><input type="radio" name="keep" value="extra" ${v.extra ? 'checked' : ''}><span>Only this time</span></label>
      </div>
      <div class="form-actions">
        ${isNew ? '' : `<button type="button" class="btn danger-ghost" data-del>${I.trash} Delete</button>`}
        <button class="btn primary big grow" type="submit">${I.check} Save</button>
      </div>
      ${isNew ? '' : `<div class="reorder"><span class="muted">Position in section</span>
        <button type="button" class="btn small" data-move="-1">${I.up} Up</button>
        <button type="button" class="btn small" data-move="1">${I.down} Down</button></div>`}
    </form>`, { tall: true });

  const form = $('#itemForm', s.el);
  const nameEl = form.elements.name;
  const dup = () => {
    const n = nameEl.value.trim().toLowerCase();
    const hit = n && app.S.items.find((i) => i.id !== item?.id && (i.name.toLowerCase() === n || (i.alt || '').toLowerCase() === n));
    $('#dupHint', s.el).textContent = hit ? `Already on the list: ${hit.name}${hit.qty ? ' · ' + hit.qty : ''}` : '';
  };
  nameEl.addEventListener('input', dup); dup();
  if (isNew) setTimeout(() => nameEl.focus(), 250);

  s.el.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-qty]');
    if (chip) { form.elements.qty.value = chip.dataset.qty; return; }
    const mv = e.target.closest('[data-move]');
    if (mv && item) { moveItem(item.id, Number(mv.dataset.move)); return; }
    if (e.target.closest('[data-del]') && item) {
      const ok = await confirmSheet({ title: `Delete “${item.name}”?`, body: 'It will be removed from the list for everyone.', ok: 'Delete', danger: true });
      if (!ok) return;
      app.store.apply([{ op: 'delete', col: 'items', id: item.id }, act('remove', item.name)]);
      s.close();
      toast(`${I.trash} Deleted ${esc(item.name)}`);
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = {
      name: nameEl.value.trim(),
      alt: form.elements.alt.value.trim(),
      qty: form.elements.qty.value.trim(),
      note: form.elements.note.value.trim(),
      cat: form.elements.cat.value || 'other',
      extra: form.elements.keep.value === 'extra',
    };
    if (!d.name) { nameEl.focus(); return; }
    LS.set('lastCat', d.cat);
    const now = Date.now();
    if (isNew) {
      const order = Math.max(0, ...app.S.items.map((i) => i.order || 0)) + 10;
      app.store.apply([
        { op: 'set', col: 'items', id: newId(), data: { ...d, order, ticked: false, createdAt: now, createdBy: app.me, updatedAt: now, updatedBy: app.me } },
        act('add', d.name, [d.qty, d.extra ? 'only this time' : ''].filter(Boolean).join(' · ')),
      ]);
      toast(`${I.check} Added ${esc(d.name)}`);
    } else {
      const ch = [];
      if (d.name !== item.name) ch.push(`renamed from “${item.name}”`);
      if (d.qty !== (item.qty || '')) ch.push(`${item.qty || 'no qty'} → ${d.qty || 'no qty'}`);
      if (d.note !== (item.note || '')) ch.push(d.note ? `note: “${d.note}”` : 'note removed');
      if (d.alt !== (item.alt || '')) ch.push('other name updated');
      if (catOf(d.cat).id !== catOf(item.cat).id) ch.push(`moved to ${catOf(d.cat).name}`);
      if (d.extra !== !!item.extra) ch.push(d.extra ? 'now only this time' : 'now every month');
      if (ch.length) {
        app.store.apply([
          { op: 'merge', col: 'items', id: item.id, data: { ...d, updatedAt: now, updatedBy: app.me } },
          act('edit', d.name, ch.join(', ')),
        ]);
        toast(`${I.check} Saved`);
      }
    }
    s.close();
  });
}

function moveItem(id, dir) {
  const it = app.S.items.find((i) => i.id === id);
  if (!it) return;
  const peers = app.S.items.filter((i) => !!i.extra === !!it.extra && catOf(i.cat).id === catOf(it.cat).id).sort(byOrder);
  const idx = peers.findIndex((i) => i.id === id);
  const other = peers[idx + dir];
  if (!other) { toast(dir < 0 ? 'Already at the top' : 'Already at the bottom'); return; }
  let a = it.order ?? 0, b = other.order ?? 0;
  if (a === b) b = a + dir;
  app.store.apply([
    { op: 'merge', col: 'items', id: it.id, data: { order: b } },
    { op: 'merge', col: 'items', id: other.id, data: { order: a } },
  ]);
  vibrate(8);
}

function listAsText() {
  const items = [...app.S.items].sort(byOrder).filter((i) => !i.ticked);
  const line = (i) => `• ${i.name}${i.alt ? ` (${i.alt})` : ''}${i.qty ? ` – ${i.qty}` : ''}${i.note ? ` [${i.note}]` : ''}`;
  let t = `🛒 Grocery list – ${fmtDay(Date.now())}\n`;
  const extras = items.filter((i) => i.extra);
  if (extras.length) t += `\n⭐ Extra this time\n${extras.map(line).join('\n')}\n`;
  for (const [c, list] of groupByCat(items.filter((i) => !i.extra))) t += `\n${c.icon} ${c.name}\n${list.map(line).join('\n')}\n`;
  return t + `\n(${items.length} items)`;
}

async function shareList() {
  const text = listAsText();
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  location.href = 'https://wa.me/?text=' + encodeURIComponent(text);
}

/* ============================================================
   Bills tab
   ============================================================ */
const TYPE = { monthly: 'Monthly shop', small: 'Small trip' };
const SERIES = { monthly: '#178A5C', small: '#D99A0B' };

function monthTotals() {
  const m = {};
  for (const b of app.S.bills) {
    const k = (b.date || '').slice(0, 7);
    if (!k) continue;
    m[k] = m[k] || { monthly: 0, small: 0, n: 0, nSmall: 0 };
    m[k][b.type === 'monthly' ? 'monthly' : 'small'] += Number(b.amount) || 0;
    m[k].n++;
    if (b.type !== 'monthly') m[k].nSmall++;
  }
  return m;
}
const tot = (t) => (t ? t.monthly + t.small : 0);

function deltaHTML(diff, base, suffix = '') {
  if (!base) return '';
  if (Math.round(diff) === 0) return `<span class="delta same">= same${suffix}</span>`;
  const up = diff > 0;
  const pct = Math.abs((diff / base) * 100);
  return `<span class="delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${money(Math.abs(diff))} (${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%)${suffix}</span>`;
}

function chartHTML(totals) {
  const n = app.chartRange;
  const cur = todayISO().slice(0, 7);
  const keys = Array.from({ length: n }, (_, i) => monthKeyShift(cur, i - n + 1));
  const sel = app.chartSel && keys.includes(app.chartSel) ? app.chartSel : cur;
  const W = 340, H = 200, pl = 38, pr = 6, pt = 22, pb = 26;
  const cw = W - pl - pr, ch = H - pt - pb;
  const maxV = Math.max(1, ...keys.map((k) => tot(totals[k])));
  const step = [500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000].find((s) => s * 4 >= maxV) || Math.ceil(maxV / 4 / 1000) * 1000;
  const top = step * Math.max(1, Math.ceil(maxV / step));
  const y = (v) => pt + ch - (v / top) * ch;
  const slot = cw / n;
  const bw = Math.min(26, slot * 0.56);
  const rTop = (x, yy, w, h, r) => {
    r = Math.min(r, h, w / 2);
    return `M${x},${yy + h}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + w - r}Q${x + w},${yy} ${x + w},${yy + r}V${yy + h}Z`;
  };
  let grid = '';
  for (let v = 0; v <= top; v += step) {
    grid += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'base' : 'grid'}"/>`;
    grid += `<text x="${pl - 6}" y="${y(v) + 4}" class="ylab">${v === 0 ? '0' : kMoney(v)}</text>`;
  }
  let bars = '';
  keys.forEach((k, i) => {
    const t = totals[k] || { monthly: 0, small: 0 };
    const cx = pl + slot * i + slot / 2;
    const x = cx - bw / 2;
    const isSel = k === sel;
    bars += `<rect x="${pl + slot * i}" y="${pt - 18}" width="${slot}" height="${ch + 18}" class="col${isSel ? ' sel' : ''}" rx="8"/>`;
    const hm = (t.monthly / top) * ch, hs = (t.small / top) * ch;
    const gap = hm > 0 && hs > 0 ? 2 : 0;
    if (hm > 0) bars += hs > 0
      ? `<rect x="${x}" y="${y(t.monthly)}" width="${bw}" height="${hm}" fill="${SERIES.monthly}"/>`
      : `<path d="${rTop(x, y(t.monthly), bw, hm, 4)}" fill="${SERIES.monthly}"/>`;
    if (hs > 0) bars += `<path d="${rTop(x, y(t.monthly) - hs - gap, bw, Math.max(hs, 1), 4)}" fill="${SERIES.small}"/>`;
    const tv = tot(t);
    if (tv > 0) bars += `<text x="${cx}" y="${y(tv) - (hs > 0 && hm > 0 ? 2 : 0) - 6}" class="vlab${isSel ? ' sel' : ''}">${kMoney(tv)}</text>`;
    bars += `<text x="${cx}" y="${H - 8}" class="xlab${isSel ? ' sel' : ''}">${monthName(k, 'short')}</text>`;
    bars += `<rect x="${pl + slot * i}" y="0" width="${slot}" height="${H}" fill="transparent" data-action="chart-sel" data-m="${k}" style="cursor:pointer"><title>${monthName(k)}: ${money(tv)}</title></rect>`;
  });
  const t = totals[sel] || { monthly: 0, small: 0, n: 0, nSmall: 0 };
  return `
  <section class="card chart-card">
    <div class="chart-head">
      <h3>Spending by month</h3>
      <div class="mini-seg">${[6, 12].map((r) => `<button class="${app.chartRange === r ? 'on' : ''}" data-action="chart-range" data-r="${r}">${r === 6 ? '6 months' : '1 year'}</button>`).join('')}</div>
    </div>
    <div class="legend"><span><i style="background:${SERIES.monthly}"></i>Monthly shop</span><span><i style="background:${SERIES.small}"></i>Small trips</span></div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of grocery spending per month">${grid}${bars}</svg>
    <div class="chart-detail">
      <b>${monthName(sel)}</b>
      <div class="cd-row"><span><i style="background:${SERIES.monthly}"></i>Monthly shop</span><span>${money(t.monthly)}</span></div>
      <div class="cd-row"><span><i style="background:${SERIES.small}"></i>Small trips${t.nSmall ? ` (${t.nSmall})` : ''}</span><span>${money(t.small)}</span></div>
      <div class="cd-row total"><span>Total</span><span>${money(tot(t))}</span></div>
    </div>
  </section>`;
}

function billsHTML() {
  const bills = [...app.S.bills].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  if (!bills.length) {
    return `<div class="empty"><div class="empty-art">🧾</div><h2>No bills yet</h2>
      <p class="muted">After shopping, add the bill total here. You'll see how spending changes month to month.</p>
      <button class="btn primary big" data-action="add-bill">₹ Add first bill</button></div>`;
  }
  const totals = monthTotals();
  const cur = todayISO().slice(0, 7), prev = monthKeyShift(cur, -1);
  const monthlyAsc = bills.filter((b) => b.type === 'monthly').sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
  const prevOf = {};
  monthlyAsc.forEach((b, i) => { if (i > 0) prevOf[b.id] = monthlyAsc[i - 1]; });
  const lastM = monthlyAsc[monthlyAsc.length - 1];
  const lastKeys = Array.from({ length: 6 }, (_, i) => monthKeyShift(cur, -i)).filter((k) => totals[k]);
  const avg = lastKeys.length ? lastKeys.reduce((s, k) => s + tot(totals[k]), 0) / lastKeys.length : 0;

  let hero = '';
  if (lastM) {
    const p = prevOf[lastM.id];
    hero = `
    <section class="card hero">
      <span class="eyebrow">Latest monthly shop · ${fmtDay(isoDate(lastM.date))}</span>
      <div class="hero-num">${money(lastM.amount)}</div>
      ${p ? `<div class="hero-sub">${deltaHTML(lastM.amount - p.amount, p.amount)} <span class="muted">vs ${fmtDay(isoDate(p.date))} (${money(p.amount)})</span></div>`
        : '<div class="hero-sub muted">The next monthly bill will show how much it changed.</div>'}
    </section>`;
  }
  const tiles = `
  <div class="tiles">
    <div class="tile"><span>This month</span><b>${money(tot(totals[cur]))}</b>${totals[prev] && totals[cur] ? deltaHTML(tot(totals[cur]) - tot(totals[prev]), tot(totals[prev])) : '<small class="muted">so far</small>'}</div>
    <div class="tile"><span>Last month</span><b>${money(tot(totals[prev]))}</b><small class="muted">${monthName(prev, 'short')}</small></div>
    <div class="tile"><span>Average</span><b>${money(avg)}</b><small class="muted">per month</small></div>
  </div>`;

  let list = '', curMonth = '';
  for (const b of bills) {
    const k = (b.date || '').slice(0, 7);
    if (k !== curMonth) {
      if (curMonth) list += '</div>';
      curMonth = k;
      list += `<h3 class="month-h"><span>${monthName(k)}</span><span>${money(tot(totals[k]))}</span></h3><div class="bill-list">`;
    }
    const d = isoDate(b.date);
    const p = prevOf[b.id];
    list += `
    <button class="bill" data-action="edit-bill" data-id="${b.id}">
      <span class="bill-date"><b>${d.getDate()}</b><small>${d.toLocaleDateString('en-IN', { month: 'short' })}</small></span>
      <span class="bill-main">
        <span class="pill ${b.type === 'monthly' ? 'p-monthly' : 'p-small'}">${TYPE[b.type] || 'Small trip'}</span>
        <small>by ${esc(b.by)}${b.note ? ` · ${esc(b.note)}` : ''}</small>
      </span>
      <span class="bill-amt"><b>${money(b.amount)}</b>${p ? deltaHTML(b.amount - p.amount, p.amount) : ''}</span>
    </button>`;
  }
  if (curMonth) list += '</div>';

  return `${hero}${tiles}${chartHTML(totals)}
  <div class="bills-wrap">${list}</div>
  <button class="link-btn" data-action="export">${I.download} Download all bills (CSV)</button>
  <div class="bottom-space"></div>`;
}

function openBillSheet(bill = null) {
  const isNew = !bill;
  const m = app.S.meta;
  const billedThisTrip = app.S.bills.some((b) => b.type === 'monthly' && (b.createdAt || 0) >= (m.tripStartedAt || 0));
  const defType = bill ? bill.type : (billedThisTrip ? 'small' : 'monthly');
  const boughtExtras = app.S.items.filter((i) => i.extra && i.ticked);
  const lastMonthly = [...app.S.bills].filter((b) => b.type === 'monthly' && b.id !== bill?.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
  const s = openSheet(`
    <div class="sheet-head"><h3>${isNew ? 'Add bill' : 'Edit bill'}</h3>
      <button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <form class="form" id="billForm" autocomplete="off">
      <label class="lbl" for="b-amt">Bill total</label>
      <div class="money-input"><span>₹</span><input id="b-amt" name="amount" inputmode="decimal" placeholder="0" required value="${bill ? esc(bill.amount) : ''}"></div>
      ${lastMonthly ? `<p class="hint">Last monthly shop: <b>${money(lastMonthly.amount)}</b> on ${fmtDay(isoDate(lastMonthly.date))}</p>` : ''}
      <label class="lbl">What kind of shopping?</label>
      <div class="seg">
        <label><input type="radio" name="type" value="monthly" ${defType === 'monthly' ? 'checked' : ''}><span>🛒 Monthly shop</span></label>
        <label><input type="radio" name="type" value="small" ${defType !== 'monthly' ? 'checked' : ''}><span>🛍️ Small trip</span></label>
      </div>
      <label class="lbl" for="b-date">Date</label>
      <input class="input" type="date" id="b-date" name="date" value="${bill ? esc(bill.date) : todayISO()}" max="${todayISO()}" required>
      <label class="lbl" for="b-note">Note <span class="opt">optional</span></label>
      <input class="input" id="b-note" name="note" value="${bill ? esc(bill.note || '') : ''}" placeholder="e.g. shop name">
      ${isNew && boughtExtras.length ? `<p class="hint">The ${boughtExtras.length} extra item${boughtExtras.length > 1 ? 's' : ''} you bought will be cleared from the list.</p>` : ''}
      <div class="form-actions">
        ${isNew ? '' : `<button type="button" class="btn danger-ghost" data-del>${I.trash} Delete</button>`}
        <button class="btn primary big grow" type="submit">${I.check} Save bill</button>
      </div>
    </form>`);
  const form = $('#billForm', s.el);
  if (isNew) setTimeout(() => form.elements.amount.focus(), 250);
  s.el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-del]') && bill) {
      const ok = await confirmSheet({ title: 'Delete this bill?', body: `${money(bill.amount)} on ${fmtDay(isoDate(bill.date))}`, ok: 'Delete', danger: true });
      if (!ok) return;
      app.store.apply([{ op: 'delete', col: 'bills', id: bill.id }]);
      s.close(); toast('Bill deleted');
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number(String(form.elements.amount.value).replace(/[₹,\s]/g, ''));
    if (!(amount > 0)) { form.elements.amount.focus(); toast('Enter the bill amount'); return; }
    const d = { amount: Math.round(amount * 100) / 100, type: form.elements.type.value, date: form.elements.date.value || todayISO(), note: form.elements.note.value.trim() };
    const now = Date.now();
    if (isNew) {
      const ops = [{ op: 'set', col: 'bills', id: newId(), data: { ...d, by: app.me, createdAt: now, updatedAt: now } }];
      boughtExtras.forEach((i) => ops.push({ op: 'delete', col: 'items', id: i.id }));
      ops.push(act('bill', money(d.amount), TYPE[d.type]));
      app.store.apply(ops);
      toast(`${I.check} Bill of ${money(d.amount)} saved`);
    } else {
      app.store.apply([{ op: 'merge', col: 'bills', id: bill.id, data: { ...d, updatedAt: now, updatedBy: app.me } }]);
      toast(`${I.check} Bill updated`);
    }
    s.close();
  });
}

async function exportCSV() {
  const rows = [['Date', 'Type', 'Amount (INR)', 'Entered by', 'Note']];
  [...app.S.bills].sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach((b) => rows.push([b.date, TYPE[b.type] || b.type, b.amount, b.by, b.note || '']));
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const file = new File([csv], `maligai-bills-${todayISO()}.csv`, { type: 'text/csv' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Grocery bills' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ============================================================
   Settings, invite, sections, activity
   ============================================================ */
function openSettings() {
  const s = openSheet(`
    <div class="sheet-head"><h3>Settings</h3><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <div class="set-group">
      <h4>Who's using this phone?</h4>
      <div class="who-grid compact">${whoButtons(app.me)}</div>
    </div>
    <div class="set-group">
      <h4>Family</h4>
      <button class="tool" data-s="invite"><span class="tool-ico wa">${I.whatsapp}</span><span><b>Send the app to family</b><small>Share the link with Amma and Appa</small></span></button>
      <button class="tool" data-s="install"><span class="tool-ico">${I.phone}</span><span><b>Add to home screen</b><small>Steps for Android and iPhone</small></span></button>
      <button class="tool" data-s="cats"><span class="tool-ico">${I.list}</span><span><b>Edit sections</b><small>Rename or add list sections</small></span></button>
      <button class="tool" data-s="activity"><span class="tool-ico">${I.clock}</span><span><b>Recent changes</b><small>Who changed what, and when</small></span></button>
      <button class="tool" data-s="export"><span class="tool-ico">${I.download}</span><span><b>Download bills</b><small>All bills as a spreadsheet (CSV)</small></span></button>
    </div>
    <div class="set-group">
      <h4>Sync</h4>
      <p class="muted">${CLOUD ? '✅ Live sync is on. Changes appear on everyone\'s phone, and work offline too.' : '⚠️ Demo mode: Firebase isn\'t connected, so this list is saved only on this phone.'}</p>
      <button class="link-btn danger" data-s="leave">Use a different family list on this phone</button>
    </div>`, { tall: true });
  s.el.addEventListener('click', async (e) => {
    const w = e.target.closest('[data-who]');
    if (w) {
      chooseMe(w.dataset.who);
      s.el.querySelectorAll('[data-who]').forEach((b) => b.classList.toggle('on', b === w));
      $('.me-btn').innerHTML = `<span class="me-emoji">${person(app.me).emoji}</span><span>${esc(app.me)}</span>${I.gear}`;
      renderView();
      toast(`This phone is now ${esc(app.me)}'s`);
      return;
    }
    const b = e.target.closest('[data-s]');
    if (!b) return;
    const k = b.dataset.s;
    if (k === 'export') return exportCSV();
    if (k === 'leave') {
      const ok = await confirmSheet({ title: 'Switch family list?', body: 'This phone will forget the current list (nothing is deleted for others). You will need the family link to come back.', ok: 'Switch', danger: true });
      if (!ok) return;
      LS.del('key');
      location.href = location.pathname;
      return;
    }
    s.close();
    setTimeout(() => ({ invite: () => openInvite(), install: openInstall, cats: openCats, activity: openActivity }[k])(), 60);
  });
}

function openInvite(fresh = false) {
  const link = familyLink();
  const msg = `🛒 Our family grocery list app (Maligai)\n\nOpen this link on your phone:\n${link}\n\nThen add it to your home screen so it opens like an app.`;
  const s = openSheet(`
    <div class="sheet-head"><h3>${fresh ? 'Your list is ready! 🎉' : 'Send the app to family'}</h3><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <p class="muted">${fresh ? 'Now send this link to Amma and Appa. ' : ''}Anyone with this link can see and edit the list, so share it only with family.</p>
    <div class="link-box">${I.link}<span>${esc(link)}</span></div>
    <div class="form-actions col">
      <a class="btn wa big block" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${I.whatsapp} Send on WhatsApp</a>
      <button class="btn big block" data-copy>${I.link} Copy link</button>
    </div>`);
  s.el.querySelector('[data-copy]').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast(`${I.check} Link copied`); }
    catch { prompt('Copy this link:', link); }
  };
}

function openInstall() {
  const s = openSheet(`
    <div class="sheet-head"><h3>Add to home screen</h3><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    ${app.installEvt ? `<button class="btn primary big block" data-inst>${I.download} Install Maligai</button>` : ''}
    <div class="steps">
      <h4>🤖 Android (Chrome)</h4>
      <ol><li>Open the link in <b>Chrome</b>.</li><li>Tap the <b>⋮</b> menu (top right).</li><li>Tap <b>Add to home screen</b> or <b>Install app</b>.</li></ol>
      <h4>🍎 iPhone (Safari)</h4>
      <ol><li>Open the link in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with arrow ↑).</li><li>Scroll and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
      <p class="muted">The Maligai icon will appear with the other apps.</p>
    </div>`);
  const b = s.el.querySelector('[data-inst]');
  if (b) b.onclick = async () => { app.installEvt.prompt(); await app.installEvt.userChoice; app.installEvt = null; s.close(); };
}

const CAT_ICONS = ['🌾', '🥣', '🥜', '🌶️', '🧴', '🥬', '🛒', '🥛', '🍪', '🧂', '🫙', '🍎', '🧼', '🍞', '🥚', '☕', '🧹', '💊'];
function openCats() {
  let list = cats().map((c) => ({ ...c }));
  const palette = ['#B7791F', '#C05621', '#8B5E3C', '#C53030', '#2B6CB0', '#2F855A', '#4A5568', '#6B46C1', '#B83280', '#2C7A7B'];
  const s = openSheet(`
    <div class="sheet-head"><h3>Edit sections</h3><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <div id="catRows"></div>
    <button class="btn block" data-addcat>${I.plus} Add a section</button>
    <div class="form-actions"><button class="btn primary big grow" data-savecat>${I.check} Save sections</button></div>`, { tall: true });
  const rows = $('#catRows', s.el);
  const draw = () => {
    rows.innerHTML = list.map((c, i) => {
      const used = app.S.items.filter((it) => catOf(it.cat).id === c.id).length;
      return `<div class="cat-row" data-i="${i}">
        <select class="emoji-sel" data-f="icon">${CAT_ICONS.concat(CAT_ICONS.includes(c.icon) ? [] : [c.icon]).map((e) => `<option ${e === c.icon ? 'selected' : ''}>${e}</option>`).join('')}</select>
        <input class="input" data-f="name" value="${esc(c.name)}" placeholder="Section name">
        <button class="icon-btn" data-delcat ${used || c.id === 'other' ? 'disabled' : ''} title="${used ? `${used} items in this section` : 'Delete'}">${I.trash}</button>
      </div>`;
    }).join('') + '<p class="hint">A section with items in it can\'t be deleted. Move its items first.</p>';
  };
  draw();
  rows.addEventListener('input', (e) => {
    const r = e.target.closest('[data-i]'); if (!r) return;
    list[Number(r.dataset.i)][e.target.dataset.f] = e.target.value;
  });
  s.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-addcat]')) {
      list.splice(list.length - (list[list.length - 1]?.id === 'other' ? 1 : 0), 0, { id: 'c' + newId(6), name: '', icon: '🛒', color: palette[list.length % palette.length] });
      draw(); const ins = rows.querySelectorAll('input'); ins[ins.length - 2]?.focus?.(); return;
    }
    const d = e.target.closest('[data-delcat]');
    if (d && !d.disabled) { list.splice(Number(d.closest('[data-i]').dataset.i), 1); draw(); return; }
    if (e.target.closest('[data-savecat]')) {
      list = list.filter((c) => c.name.trim()).map((c) => ({ ...c, name: c.name.trim() }));
      app.store.apply([{ op: 'merge', col: 'meta', id: 'state', data: { categories: list } }, act('cats', 'sections')]);
      s.close(); toast(`${I.check} Sections saved`);
    }
  });
}

function openActivity() {
  const acts = app.S.activity.slice(0, 60);
  openSheet(`
    <div class="sheet-head"><h3>Recent changes</h3><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    ${acts.length ? `<ul class="feed">${acts.map((a) => {
      const p = person(a.by);
      return `<li><span class="feed-av" style="--c:${p.color}">${p.emoji}</span><div><p><b>${esc(a.by)}</b> ${changeText(a).replace(/^./, (c) => c.toLowerCase())}</p><small>${fmtWhen(a.at)}</small></div></li>`;
    }).join('')}</ul>` : '<p class="muted">No changes yet.</p>'}`, { tall: true });
}

/* ============================================================
   Events
   ============================================================ */
function onClick(e) {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) return setTab(tabBtn.dataset.tab);
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  switch (a) {
    case 'tick': return toggleTick(id);
    case 'ack': return ackChanges();
    case 'filter': app.shopFilter = el.dataset.f; return renderView();
    case 'add-bill': return openBillSheet();
    case 'edit-bill': return openBillSheet(app.S.bills.find((b) => b.id === id));
    case 'new-trip': return newTrip();
    case 'add-extra': return openItemSheet({ extra: true });
    case 'add-item': return openItemSheet({ prefill: el.dataset.prefill || '' });
    case 'edit-item': { const it = app.S.items.find((i) => i.id === id); return it && openItemSheet({ item: it }); }
    case 'share-list': return shareList();
    case 'activity': return openActivity();
    case 'cats': return openCats();
    case 'settings': return openSettings();
    case 'install': return openInstall();
    case 'install-off': LS.set('installHintOff', true); return renderView();
    case 'chart-range': app.chartRange = Number(el.dataset.r); return renderView();
    case 'chart-sel': app.chartSel = el.dataset.m; return renderView();
    case 'export': return exportCSV();
  }
}

function onInput(e) {
  if (e.target.id === 'search') {
    app.search = e.target.value;
    const lb = $('#listBody');
    if (lb) lb.innerHTML = listBodyHTML();
  }
}

/* ============================================================
   Sheets, confirm, toast
   ============================================================ */
const sheets = [];
let ignorePop = 0;

function openSheet(html, { tall = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div><div class="sheet${tall ? ' tall' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  const s = { el: wrap.querySelector('.sheet'), closed: false, onClose: null };
  s.close = (fromPop = false) => {
    if (s.closed) return;
    s.closed = true;
    sheets.splice(sheets.indexOf(s), 1);
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 250);
    if (!sheets.length) {
      document.body.classList.remove('no-scroll');
      if (!fromPop && history.state && history.state.sheet) { ignorePop++; history.back(); }
    }
    s.onClose && s.onClose();
  };
  wrap.querySelector('.sheet-bg').addEventListener('click', () => s.close());
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) s.close(); });
  if (!sheets.length && !(history.state && history.state.sheet)) history.pushState({ sheet: 1 }, '');
  sheets.push(s);
  return s;
}

function onPopState() {
  if (ignorePop > 0) {
    ignorePop--;
    if (sheets.length && !(history.state && history.state.sheet)) history.pushState({ sheet: 1 }, '');
    return;
  }
  const top = sheets[sheets.length - 1];
  if (top) {
    top.close(true);
    if (sheets.length) history.pushState({ sheet: 1 }, '');
  }
}

function confirmSheet({ title, body = '', ok = 'OK', danger = false }) {
  return new Promise((resolve) => {
    const s = openSheet(`
      <div class="confirm">
        <h3>${esc(title)}</h3>
        ${body ? `<p class="muted">${esc(body)}</p>` : ''}
        <div class="form-actions">
          <button class="btn big grow" data-close>Cancel</button>
          <button class="btn big grow ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>
        </div>
      </div>`);
    s.el.querySelector('[data-ok]').addEventListener('click', () => { s.result = true; s.close(); });
    s.onClose = () => resolve(!!s.result);
  });
}

let toastTimer;
function toast(html, { action, onAction, ms = 2800 } = {}) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.innerHTML = `<span class="toast-msg">${html}</span>${action ? `<button class="toast-act">${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('.toast-act').onclick = () => { t.classList.remove('show'); onAction && onAction(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ============================================================
   Service worker
   ============================================================ */
function registerSW() {
  if (!('serviceWorker' in navigator) || EMU || params.has('nosw')) return;
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW failed', e));
}

boot();
