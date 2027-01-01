// Jade Table Studio — the dashboard for the game's designer and developer.
// Signs in with Google, reads the anonymous play statistics the game writes to Firestore (stats.js in the game),
// and draws them. "Preview with sample data" shows the same dashboard with made-up numbers.

const $ = id => document.getElementById(id);
const V = '10.12.2', BASE = `https://www.gstatic.com/firebasejs/${V}/`;
const h = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null) e.append(k); return e; };
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, kids = []) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of [].concat(kids)) if (k != null) e.append(k); return e; };
const C = { 1: 'var(--series-1)', 2: 'var(--series-2)', 3: 'var(--series-3)', 4: 'var(--series-4)' };
const fmt = n => n == null || isNaN(n) ? '–' : n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : Math.round(n).toLocaleString();
const pct = (a, b) => b ? Math.round((a / b) * 100) + '%' : '–';
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const esc = t => String(t ?? '');

import * as CU from './customers.js';
import * as FB from './feedback.js';
import * as IN from './inbox.js';
let fb = null, rangeDays = 7, demo = false, liveTimer = null, events = [], live = [];
let role = 'admin', me = '', owner = '', view = 'stats';

// ---------------------------------------------------------------- sign-in
async function startFirebase() {
  if (fb) return fb;
  const cfg = (await import('../mahjong/firebase-config.js')).default;
  const [{ initializeApp }, auth, fs] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js')]);
  const app = initializeApp(cfg, 'studio');
  fb = { auth, fs, a: auth.getAuth(app), store: fs.getFirestore(app) };
  return fb;
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

async function signIn() {
  $('gateNote').textContent = 'Opening Google…';
  try {
    const { auth, a } = await startFirebase();
    const p = new auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    // an installed app can't always open pop-ups, so it goes to Google and comes back
    if (standalone()) await auth.signInWithRedirect(a, p); else await auth.signInWithPopup(a, p);
  } catch (e) {
    $('gateNote').textContent = e.code === 'auth/operation-not-allowed' || e.code === 'auth/configuration-not-found'
      ? 'Google sign-in is switched off in Firebase. Turn it on under Authentication → Sign-in method → Google, then try again.'
      : e.code === 'auth/unauthorized-domain' ? 'Add this address under Firebase → Authentication → Settings → Authorized domains, then try again.'
      : e.code === 'auth/popup-closed-by-user' ? '' : 'Sign-in didn’t finish: ' + (e.message || e.code);
  }
}

function rulesFor(email) {
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

// game tables (unchanged from the game's original rules): signed-in players read and play; a new table needs a
// four-letter code and its creator as host; tables are never deleted
match /tables/{code} {
  allow read: if request.auth != null;
  allow create: if request.auth != null
                && code.matches('^[A-Z]{4}$')
                && request.resource.data.host == request.auth.uid;
  allow update: if request.auth != null;
  allow delete: if false;
}

// ---- Jade Table Studio ----
function isOwner() {
  return request.auth != null && request.auth.token.email == '${email}' && request.auth.token.email_verified == true;
}
function staffDoc() { return /databases/$(database)/documents/staff/$(request.auth.token.email); }
function isStaff() {
  return isOwner() || (request.auth != null && request.auth.token.email_verified == true && exists(staffDoc()));
}
function isAdmin() { return isOwner() || (isStaff() && get(staffDoc()).data.role == 'admin'); }

// play statistics written by the game (anonymous)
match /events/{id} {
  allow create: if request.auth != null && request.resource.data.uid == request.auth.uid
                && request.resource.data.keys().hasOnly(['t', 'uid', 'sid', 'v', 'd', 'at'])
                && request.resource.data.at == request.time;
  allow read: if isStaff();
  allow delete: if isAdmin();
}
// one small note per open game, for Live now
match /live/{sid} {
  allow create, update: if request.auth != null && request.resource.data.uid == request.auth.uid;
  allow delete: if (request.auth != null && resource.data.uid == request.auth.uid) || isAdmin();
  allow read: if isStaff();
}
// feedback from players: anyone playing can send a note and only staff can read it. Staff can change its status and who
// has it, never the player's words, and each action is added to its log for good
match /feedback/{id} {
  allow create: if request.auth != null
                && request.resource.data.keys().hasOnly(['name', 'email', 'text', 'status', 'at'])
                && request.resource.data.name is string && request.resource.data.name.size() > 0 && request.resource.data.name.size() <= 60
                && request.resource.data.email is string && request.resource.data.email.size() <= 120
                && request.resource.data.email.matches('^[^@ ]+@[^@ ]+[.][^@ ]+$')
                && request.resource.data.text is string && request.resource.data.text.size() > 0 && request.resource.data.text.size() <= 200
                && request.resource.data.status == 'new'
                && request.resource.data.at == request.time;
  allow read: if isStaff();
  allow update: if isStaff() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'doneBy', 'doneAt', 'assignee'])
                && request.resource.data.status in ['new', 'open', 'forwarded', 'claude', 'reviewed'];
  allow delete: if isAdmin();
  match /log/{entry} {
    allow read: if isStaff();
    allow create: if isStaff() && request.resource.data.keys().hasOnly(['at', 'by', 'kind', 'text', 'to'])
                  && request.resource.data.by == request.auth.token.email && request.resource.data.at == request.time
                  && request.resource.data.kind in ['note', 'forward', 'claude', 'close', 'reopen']
                  && request.resource.data.text is string && request.resource.data.text.size() <= 1000
                  && request.resource.data.to is string && request.resource.data.to.size() <= 120;
    allow delete: if isAdmin();
  }
}
// messages from the website's Contact us form: anyone can send one and only staff can read it. Staff can mark it read,
// star it or move it, never change the sender's words; only admins can delete one for good
match /messages/{id} {
  allow create: if request.auth != null
                && request.resource.data.keys().hasOnly(['name', 'email', 'phone', 'subject', 'text', 'read', 'starred', 'folder', 'at'])
                && request.resource.data.name is string && request.resource.data.name.size() > 0 && request.resource.data.name.size() <= 60
                && request.resource.data.email is string && request.resource.data.email.size() <= 120
                && request.resource.data.email.matches('^[^@ ]+@[^@ ]+[.][^@ ]+$')
                && request.resource.data.phone is string && request.resource.data.phone.size() <= 30
                && request.resource.data.subject is string && request.resource.data.subject.size() > 0 && request.resource.data.subject.size() <= 120
                && request.resource.data.text is string && request.resource.data.text.size() > 0 && request.resource.data.text.size() <= 2000
                && request.resource.data.read == false && request.resource.data.starred == false && request.resource.data.folder == 'inbox'
                && request.resource.data.at == request.time;
  allow read: if isStaff();
  allow update: if isStaff() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['read', 'starred', 'folder'])
                && request.resource.data.read is bool && request.resource.data.starred is bool
                && request.resource.data.folder in ['inbox', 'archive', 'trash'];
  allow delete: if isAdmin();
  match /log/{entry} {
    allow read: if isStaff();
    allow create: if isStaff() && request.resource.data.keys().hasOnly(['at', 'by', 'kind', 'text', 'to'])
                  && request.resource.data.by == request.auth.token.email && request.resource.data.at == request.time
                  && request.resource.data.kind in ['note', 'reply', 'forward']
                  && request.resource.data.text is string && request.resource.data.text.size() <= 1000
                  && request.resource.data.to is string && request.resource.data.to.size() <= 120;
    allow delete: if isAdmin();
  }
}
// customers: plan, card brand + last four and payments are written only by the billing server
match /customers/{uid} {
  allow get: if request.auth != null && request.auth.uid == uid;   // a player can see their own record
  allow read: if isStaff();
  allow update: if isStaff() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['name', 'email', 'blocked', 'updatedAt']);
  match /payments/{id} { allow read: if isStaff(); }
  match /notes/{id} {
    allow read: if isStaff();
    allow create: if isStaff() && request.resource.data.by == request.auth.token.email;
  }
}
// staff: admins manage the team; everyone can see their own entry
match /staff/{email} {
  allow get: if request.auth != null && request.auth.token.email == email;
  allow read, write: if isAdmin();
}
// every staff action
match /audit/{id} {
  allow create: if isStaff() && request.resource.data.by == request.auth.token.email;
  allow read: if isAdmin();
}
// billing requests for the server (refunds by admins only)
match /billing/{id} {
  allow create: if isStaff() && request.resource.data.by == request.auth.token.email
                && (request.resource.data.kind != 'refund' || isAdmin());
  allow read: if isAdmin();
}

  }
}`;
}

// who is this? staff entry first; otherwise, if the statistics open, it's the owner named in the rules
async function whoAmI(user) {
  me = user.email;
  const { fs, store } = fb;
  const st = await fs.getDoc(fs.doc(store, 'staff', user.email.toLowerCase())).catch(() => null) || await fs.getDoc(fs.doc(store, 'staff', user.email)).catch(() => null);
  if (st && st.exists()) { role = st.data().role === 'admin' ? 'admin' : 'agent'; owner = ''; return; }
  role = 'admin'; owner = user.email;
}

async function afterSignIn(user) {
  $('gateNote').textContent = 'Loading…';
  try { await whoAmI(user); await load(); enterApp(); }
  catch (e) {
    if (e.code === 'permission-denied' || /permission/i.test(e.message || '')) {
      $('gateMsg').hidden = true; $('setup').hidden = false; $('gateBtns').hidden = true; $('setupStaff').hidden = false;
      $('who').textContent = user.email; $('rules').textContent = rulesFor(user.email); $('gateNote').textContent = '';
    } else $('gateNote').textContent = 'Couldn’t load the statistics: ' + (e.message || e.code);
  }
}

// ---------------------------------------------------------------- data
async function load() {
  if (demo) { events = demoEvents(rangeDays); live = demoLive(); return; }
  const { fs, store } = fb;
  const since = fs.Timestamp.fromMillis(Date.now() - rangeDays * 864e5);
  // Firestore hands out at most 10,000 at a time, so read in pages (up to 30,000 events)
  const docs = []; let after = null;
  for (let page = 0; page < 6; page++) {
    const parts = [fs.collection(store, 'events'), fs.where('at', '>=', since), fs.orderBy('at', 'desc')];
    if (after) parts.push(fs.startAfter(after));
    parts.push(fs.limit(5000));
    const snap = await fs.getDocs(fs.query(...parts));
    docs.push(...snap.docs);
    if (snap.docs.length < 5000) break;
    after = snap.docs[snap.docs.length - 1];
  }
  events = docs.map(d => { const x = d.data(); return { ...x, at: x.at ? x.at.toMillis() : Date.now() }; });
  await loadLive();
}
async function loadLive() {
  if (demo) { live = demoLive(); return; }
  const { fs, store } = fb;
  const snap = await fs.getDocs(fs.query(fs.collection(store, 'live'), fs.where('at', '>=', fs.Timestamp.fromMillis(Date.now() - 180e3))));
  live = snap.docs.map(d => { const x = d.data(); return { ...x, at: x.at ? x.at.toMillis() : Date.now() }; });
}

async function enterApp() {
  $('gate').hidden = true; $('app').hidden = false; $('demoBanner').hidden = !demo;
  $('staffTab').hidden = role !== 'admin';
  draw();
  await CU.initCustomers({ fb, demo, role, me: me || 'you@studio', owner: owner || (demo ? (me || 'you@studio') : ''), events: () => events }).catch(e => { $('customersView').textContent = 'Couldn’t load customers: ' + e.message; });
  await startFeedback(); await startInbox();
  setView(view);
  clearInterval(liveTimer);
  liveTimer = setInterval(async () => { try { await loadLive(); drawLive(); } catch (e) { /* next time */ } }, 30000);
}

const startFeedback = () => FB.initFeedback({ fb, demo, role, me: me || 'you@studio', owner: !!owner || demo, team: () => CU.teamEmails(), rules: () => rulesFor(owner || me) }).catch(e => { $('feedbackView').textContent = 'Couldn’t load feedback: ' + e.message; });

const startInbox = () => IN.initInbox({ fb, demo, role, me: me || 'you@studio', owner: !!owner || demo, team: () => CU.teamEmails(), rules: () => rulesFor(owner || me), show: () => setView('inbox') }).catch(e => { $('inboxView').textContent = 'Couldn’t load the inbox: ' + e.message; });

// ---------------------------------------------------------------- buckets
function buckets() {
  const hourly = rangeDays <= 1, out = [], now = new Date();
  if (hourly) {
    const start = new Date(now); start.setMinutes(0, 0, 0); start.setHours(start.getHours() - 23);
    for (let i = 0; i < 24; i++) { const d = new Date(start.getTime() + i * 36e5); out.push({ t0: +d, t1: +d + 36e5, label: d.toLocaleTimeString([], { hour: 'numeric' }) }); }
  } else {
    const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - (rangeDays - 1));
    for (let i = 0; i < rangeDays; i++) { const d = new Date(start); d.setDate(start.getDate() + i); const e = new Date(d); e.setDate(d.getDate() + 1); out.push({ t0: +d, t1: +e, label: d.toLocaleDateString([], { month: 'short', day: 'numeric' }) }); }
  }
  return out;
}
const bucketOf = (bs, t) => { for (let i = bs.length - 1; i >= 0; i--) if (t >= bs[i].t0) return t < bs[i].t1 ? i : -1; return -1; };

// ---------------------------------------------------------------- charts
const tip = $('tip');
function showTip(e, html) { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
const hideTip = () => { tip.hidden = true; };

// every card: title, hint, an optional legend, the chart, and a "Table" switch showing the same numbers
function card(el, { title, hint, legend, table }, chart) {
  el.replaceChildren();
  el.append(h('h3', { textContent: title }));
  if (hint) el.append(h('div', { className: 'hint', textContent: hint }));
  if (legend && legend.length > 1) el.append(h('div', { className: 'legend' }, legend.map(l => h('span', {}, [h('i', { style: `background:${l.color}` }), l.name]))));
  const body = h('div'); el.append(body);
  if (chart == null) { body.append(h('div', { className: 'empty', textContent: 'No data in this period yet.' })); return; }
  body.append(chart);
  if (table) {
    const btn = h('button', { textContent: 'Table', type: 'button' }), tools = h('div', { className: 'tools' }, btn);
    el.append(tools);
    let on = false;
    btn.onclick = () => { on = !on; btn.textContent = on ? 'Chart' : 'Table'; body.replaceChildren(on ? dataTable(table.cols, table.rows) : chart); };
  }
}
function dataTable(cols, rows) {
  const t = h('table', { className: 'data' });
  // numbers line up on the right; words stay on the left
  const num = v => typeof v === 'number' || /^[−\-]?[\d.,]+( ?(s|fps|%|s ago))?$|^–$/.test(String(v));
  const right = cols.map((c, i) => i > 0 && rows.length && rows.every(r => num(r[i])));
  t.append(h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', { className: right[i] ? 'n' : '', textContent: c })))));
  t.append(h('tbody', {}, rows.map(r => h('tr', {}, r.map((v, i) => h('td', { className: right[i] ? 'n' : '', textContent: esc(v) }))))));
  return h('div', { className: 'scroll' }, t);
}
// drawn at about the size it's shown, so the lettering stays readable on a phone
const chartW = () => Math.max(320, Math.min(760, innerWidth - 70));
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

// time series as lines (several series) with a crosshair tooltip
function lineChart(labels, series, unit = '') {
  const W = chartW(), H = W < 500 ? 200 : 240, L = 36, R = 12, T = 10, B = 26, iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(1, ...series.flatMap(x => x.values)));
  const X = i => L + (labels.length < 2 ? iw / 2 : (i * iw) / (labels.length - 1)), Y = v => T + ih - (v / max) * ih;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const g = s('g', { class: 'grid' });
  const dv = [5, 4, 2].find(d => Number.isInteger(max / d)) || 4;
  for (let k = 0; k <= dv; k++) { const v = (max * k) / dv, y = Y(v); g.append(s('line', { x1: L, x2: W - R, y1: y, y2: y })); svg.append(s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, fmt(v))); }
  svg.prepend(g);
  const every = Math.ceil(labels.length / (chartW() < 500 ? 4 : 8));
  labels.forEach((l, i) => { if (i % every === 0 || i === labels.length - 1) svg.append(s('text', { x: X(i), y: H - 6, 'text-anchor': 'middle' }, l)); });
  for (const se of series) {
    const d = se.values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    svg.append(s('path', { d, fill: 'none', stroke: se.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const i = se.values.length - 1; svg.append(s('circle', { cx: X(i), cy: Y(se.values[i]), r: 4, fill: se.color, stroke: 'var(--surface-1)', 'stroke-width': 2 }));
  }
  const cross = s('line', { y1: T, y2: T + ih, stroke: 'var(--line-2)', visibility: 'hidden' }); svg.append(cross);
  const dots = series.map(se => { const c = s('circle', { r: 5, fill: se.color, stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' }); svg.append(c); return c; });
  const hit = s('rect', { x: L, y: T, width: iw, height: ih, class: 'hit' }); svg.append(hit);
  hit.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(labels.length - 1, Math.round(((x - L) / iw) * (labels.length - 1))));
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    dots.forEach((c, k) => { c.setAttribute('cx', X(i)); c.setAttribute('cy', Y(series[k].values[i])); c.setAttribute('visibility', 'visible'); });
    showTip(e, `<b>${labels[i]}</b>` + series.map(se => `<div><i style="background:${se.color}"></i>${se.name}: <b style="display:inline">${fmt(se.values[i])}${unit}</b></div>`).join(''));
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); dots.forEach(c => c.setAttribute('visibility', 'hidden')); hideTip(); });
  return svg;
}

// vertical bars over time, one series
function columnChart(labels, values, color, unit = '') {
  const W = chartW(), H = W < 500 ? 200 : 240, L = 36, R = 12, T = 10, B = 26, iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(1, ...values)), n = labels.length, slot = iw / n, bw = Math.max(3, Math.min(34, slot - 2));
  const Y = v => T + ih - (v / max) * ih;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const g = s('g', { class: 'grid' });
  const dv = [5, 4, 2].find(d => Number.isInteger(max / d)) || 4;
  for (let k = 0; k <= dv; k++) { const v = (max * k) / dv, y = Y(v); g.append(s('line', { x1: L, x2: W - R, y1: y, y2: y })); svg.append(s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, fmt(v))); }
  svg.prepend(g);
  const every = Math.ceil(n / (chartW() < 500 ? 4 : 8));
  values.forEach((v, i) => {
    const x = L + i * slot + (slot - bw) / 2, y = Y(v), hgt = T + ih - y, r = Math.min(4, bw / 2, hgt);
    if (v > 0) svg.append(s('path', { d: `M${x},${T + ih}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${T + ih}Z`, fill: color }));
    if (i % every === 0 || i === n - 1) svg.append(s('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle' }, labels[i]));
    const hit = s('rect', { x: L + i * slot, y: T, width: slot, height: ih, class: 'hit' });
    hit.addEventListener('pointermove', e => showTip(e, `<b>${labels[i]}</b>${fmt(v)}${unit}`)); hit.addEventListener('pointerleave', hideTip);
    svg.append(hit);
  });
  return svg;
}

// horizontal bars for categories, with the value written at the end of each bar
function barList(rows, color = C[1], show = r => fmt(r.value), maxV) {
  if (!rows.length) return null;
  const W = Math.min(400, Math.max(300, innerWidth - 70)), rowH = 30, L = W < 360 ? 112 : 132, R = 70, H = rows.length * rowH + 4, iw = W - L - R;
  const max = maxV || Math.max(1, ...rows.map(r => r.value));
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart bars', role: 'img' });
  rows.forEach((r, i) => {
    const y = i * rowH + 6, w = Math.max(r.value > 0 ? 4 : 0, (r.value / max) * iw);
    svg.append(s('text', { x: L - 8, y: y + 13, 'text-anchor': 'end', class: 'lab' }, r.label.length > 20 ? r.label.slice(0, 19) + '…' : r.label));
    svg.append(s('rect', { x: L, y, width: iw, height: 18, rx: 4, fill: 'rgba(232,224,200,.05)' }));
    if (w) svg.append(s('rect', { x: L, y, width: w, height: 18, rx: 4, fill: r.color || color }));
    svg.append(s('text', { x: L + w + 6, y: y + 13, class: 'val' }, show(r)));
    const hit = s('rect', { x: 0, y: y - 4, width: W, height: rowH, class: 'hit' });
    hit.addEventListener('pointermove', e => showTip(e, `<b>${r.label}</b>${show(r)}${r.note ? '<br>' + r.note : ''}`)); hit.addEventListener('pointerleave', hideTip);
    svg.append(hit);
  });
  return svg;
}
const countBy = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x); if (k == null || k === '') continue; m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([label, value]) => ({ label: String(label), value })).sort((a, b) => b.value - a.value); };
const top = (rows, n = 6) => rows.length <= n ? rows : [...rows.slice(0, n - 1), { label: 'Other', value: rows.slice(n - 1).reduce((a, b) => a + b.value, 0) }];
const share = rows => { const t = rows.reduce((a, b) => a + b.value, 0); return r => `${fmt(r.value)} · ${pct(r.value, t)}`; };

// ---------------------------------------------------------------- the dashboard
function draw() {
  const bs = buckets(), by = t => events.filter(e => e.t === t);
  const sessions = by('session'), hands = by('hand'), games = by('game'), perf = by('perf'), errors = by('error'), installs = by('install');
  const players = new Set(sessions.map(e => e.uid)), newPlayers = new Set(sessions.filter(e => e.d && e.d.newUser).map(e => e.uid));
  // the period before, for the change arrows
  const half = events.length && rangeDays;
  $('updated').textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const loadMed = median(sessions.map(e => e.d && e.d.loadMs).filter(Boolean)), fpsMed = median(perf.map(e => e.d && e.d.fps).filter(Boolean));
  const appShare = pct(sessions.filter(e => e.d && e.d.app).length, sessions.length);
  const k = (l, v, d, cls) => h('div', { className: 'kpi' }, [h('div', { className: 'l', textContent: l }), h('div', { className: 'v', textContent: v }), h('div', { className: 'd ' + (cls || ''), textContent: d || '' })]);
  $('kpis').replaceChildren(
    k('Players', fmt(players.size), `${fmt(newPlayers.size)} new`),
    k('Visits', fmt(sessions.length), players.size ? (sessions.length / players.size).toFixed(1) + ' per player' : ''),
    k('Games', fmt(games.length), `${pct(games.filter(g => g.d.online).length, games.length)} with friends`),
    k('Hands played', fmt(hands.length), games.length ? (hands.length / games.length).toFixed(1) + ' per game' : ''),
    k('Playing as app', appShare, 'installed to Home Screen'),
    k('Load time', loadMed ? (loadMed / 1000).toFixed(1) + ' s' : '–', 'median', loadMed > 4000 ? 'down' : loadMed ? 'up' : ''),
    k('Frame rate', fpsMed ? Math.round(fpsMed) + ' fps' : '–', 'median during play', fpsMed && fpsMed < 30 ? 'down' : fpsMed ? 'up' : ''),
    k('Errors', fmt(errors.length), errors.length ? `${new Set(errors.map(e => e.d.msg)).size} different` : 'none', errors.length ? 'down' : 'up'),
  );
  drawLive();

  // players per day / hour
  const dau = bs.map(() => new Set()), nu = bs.map(() => new Set());
  for (const e of sessions) { const i = bucketOf(bs, e.at); if (i < 0) continue; dau[i].add(e.uid); if (e.d.newUser) nu[i].add(e.uid); }
  const labels = bs.map(b => b.label), per = rangeDays <= 1 ? 'hour' : 'day';
  card($('cDaily'), { title: `Players per ${per}`, hint: 'Different devices that opened the game', legend: [{ name: 'All players', color: C[1] }, { name: 'New players', color: C[2] }],
    table: { cols: [per === 'hour' ? 'Hour' : 'Day', 'Players', 'New'], rows: labels.map((l, i) => [l, dau[i].size, nu[i].size]) } },
    sessions.length ? lineChart(labels, [{ name: 'All players', color: C[1], values: dau.map(x => x.size) }, { name: 'New players', color: C[2], values: nu.map(x => x.size) }]) : null);

  const ret = [...players].filter(u => !newPlayers.has(u)).length;
  const nr = [{ label: 'Returning', value: ret }, { label: 'New', value: newPlayers.size }];
  card($('cNewRet'), { title: 'New and returning', hint: 'Players in this period', table: { cols: ['', 'Players'], rows: nr.map(r => [r.label, r.value]) } }, players.size ? barList(nr, C[1], share(nr)) : null);

  const perPlayer = f => { const m = new Map(); for (const e of sessions) if (!m.has(e.uid)) m.set(e.uid, e); return countBy([...m.values()], f); };
  const simple = (id, title, hint, rows) => card($(id), { title, hint, table: { cols: ['', 'Players'], rows: rows.map(r => [r.label, r.value]) } }, rows.length ? barList(rows, C[1], share(rows)) : null);
  const kindName = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };
  simple('cKind', 'Devices', 'Players by device type', perPlayer(e => kindName[e.d.kind] || e.d.kind));
  simple('cOs', 'Systems', 'Players by operating system', top(perPlayer(e => e.d.os)));
  simple('cBrowser', 'Browsers', 'Players by browser', top(perPlayer(e => e.d.browser)));
  const appRows = countBy(sessions, e => e.d.app ? 'Installed app' : 'Browser tab');
  card($('cApp'), { title: 'App or browser', hint: 'How visits were opened', table: { cols: ['', 'Visits'], rows: appRows.map(r => [r.label, r.value]) } }, appRows.length ? barList(appRows, C[1], share(appRows)) : null);
  const roomName = { cafe: 'Café', kitchen: 'Kitchen', backyard: 'Backyard' };
  const rooms = countBy(sessions, e => roomName[e.d.room] || e.d.room);
  card($('cRoom'), { title: 'Rooms', hint: 'Room chosen when the visit began', table: { cols: ['', 'Visits'], rows: rooms.map(r => [r.label, r.value]) } }, rooms.length ? barList(rooms, C[1], share(rooms)) : null);
  const insName = { banner: 'Saw install banner', accepted: 'Tapped Install', declined: 'Said not now', installed: 'Installed' };
  const ins = ['banner', 'accepted', 'declined', 'installed'].map(w => ({ label: insName[w], value: installs.filter(e => e.d.what === w).length }));
  card($('cInstall'), { title: 'Home Screen installs', hint: 'From the game’s install banner', table: { cols: ['', 'Times'], rows: ins.map(r => [r.label, r.value]) } }, installs.length ? barList(ins, C[1]) : null);

  // gameplay
  const hpd = bs.map(() => 0); for (const e of hands) { const i = bucketOf(bs, e.at); if (i >= 0) hpd[i]++; }
  card($('cHands'), { title: `Hands per ${per}`, hint: 'Finished hands, wins and draws', table: { cols: [per === 'hour' ? 'Hour' : 'Day', 'Hands'], rows: labels.map((l, i) => [l, hpd[i]]) } }, hands.length ? columnChart(labels, hpd, C[1], ' hands') : null);
  const win = [{ label: 'Player won', value: hands.filter(e => e.d.winner === 'human').length }, { label: 'House Player won', value: hands.filter(e => e.d.winner === 'bot').length }, { label: 'Draw', value: hands.filter(e => e.d.draw).length }];
  card($('cWinner'), { title: 'Who wins', hint: 'Share of finished hands', table: { cols: ['', 'Hands'], rows: win.map(r => [r.label, r.value]) } }, hands.length ? barList(win, C[1], share(win)) : null);
  const tbl = countBy(games, e => e.d.online ? `Friends (${e.d.humans}) ${e.d.bots ? '+ House Players' : ''}`.trim() : `Solo vs ${e.d.bots} House Player${e.d.bots === 1 ? '' : 's'}`);
  card($('cTable'), { title: 'Tables', hint: 'Who sat down to each game', table: { cols: ['', 'Games'], rows: tbl.map(r => [r.label, r.value]) } }, games.length ? barList(top(tbl), C[1], share(tbl)) : null);
  const sum = k2 => hands.reduce((a, e) => a + (e.d[k2] || 0), 0);
  const calls = [{ label: 'Chow (run)', value: sum('chow') }, { label: 'Pung (3 of a kind)', value: sum('pung') }, { label: 'Kong (4 of a kind)', value: sum('kong') }];
  card($('cCalls'), { title: 'Sets called', hint: hands.length ? `${(calls.reduce((a, b) => a + b.value, 0) / hands.length).toFixed(1)} per hand` : '', table: { cols: ['', 'Calls'], rows: calls.map(r => [r.label, r.value]) } }, hands.length ? barList(calls, C[1]) : null);
  const wins = hands.filter(e => !e.d.draw);
  const fanRows = countBy(wins, e => (e.d.fan >= 6 ? '6+' : e.d.fan) + ' fan').sort((a, b) => parseInt(a.label) - parseInt(b.label));
  card($('cFan'), { title: 'Winning hand value', hint: wins.length ? `Self-drawn ${pct(wins.filter(e => e.d.self).length, wins.length)} · average ${avg(wins.map(e => e.d.pts)).toFixed(0)} points` : '', table: { cols: ['', 'Wins'], rows: fanRows.map(r => [r.label, r.value]) } }, wins.length ? barList(fanRows, C[1], share(fanRows)) : null);
  const items = countBy(wins.flatMap(e => (e.d.items || []).map(x => ({ x }))), o => o.x);
  card($('cItems'), { title: 'Scoring patterns', hint: 'How winning hands scored', table: { cols: ['Pattern', 'Wins'], rows: items.map(r => [r.label, r.value]) } }, items.length ? barList(top(items, 8), C[1], share(items)) : null);
  const lenRows = [['Under 2 min', 0, 120], ['2–4 min', 120, 240], ['4–6 min', 240, 360], ['6–10 min', 360, 600], ['Over 10 min', 600, 1e9]].map(([label, a, b]) => ({ label, value: hands.filter(e => e.d.secs >= a && e.d.secs < b).length }));
  card($('cLen'), { title: 'Hand length', hint: hands.length ? `Median ${Math.round(median(hands.map(e => e.d.secs)) / 6) / 10} minutes` : '', table: { cols: ['', 'Hands'], rows: lenRows.map(r => [r.label, r.value]) } }, hands.length ? barList(lenRows, C[1], share(lenRows)) : null);

  // performance
  const kinds = ['phone', 'tablet', 'computer'];
  const loadRows = kinds.map(kd => { const v = sessions.filter(e => e.d.kind === kd).map(e => e.d.loadMs).filter(Boolean); return { label: kindName[kd], value: median(v) || 0, n: v.length }; }).filter(r => r.n);
  const loadColor = ms => ms > 5000 ? 'var(--bad)' : ms > 3000 ? 'var(--warn)' : 'var(--good)';
  card($('cLoad'), { title: 'Load time by device', hint: 'Median seconds · green under 3 s, amber under 5 s, red over 5 s', table: { cols: ['Device', 'Median (s)', 'Visits'], rows: loadRows.map(r => [r.label, (r.value / 1000).toFixed(1), r.n]) } },
    loadRows.length ? barList(loadRows.map(r => ({ ...r, color: loadColor(r.value), note: `${r.n} visits` })), C[1], r => (r.value / 1000).toFixed(1) + ' s') : null);
  const osK = [...new Set(perf.map(e => e.d.os))];
  const fpsRows = osK.map(o => { const v = perf.filter(e => e.d.os === o).map(e => e.d.fps); return { label: o, value: median(v) || 0, n: v.length, slow: v.filter(x => x < 30).length }; }).filter(r => r.n).sort((a, b) => a.value - b.value);
  const fpsColor = f => f < 30 ? 'var(--bad)' : f < 50 ? 'var(--warn)' : 'var(--good)';
  card($('cFps'), { title: 'Frame rate by system', hint: 'Median during play · green 50+, amber 30–50, red under 30', table: { cols: ['System', 'Median fps', 'Samples', 'Under 30'], rows: fpsRows.map(r => [r.label, Math.round(r.value), r.n, r.slow]) } },
    fpsRows.length ? barList(fpsRows.map(r => ({ ...r, color: fpsColor(r.value), note: `${r.n} samples · ${r.slow} under 30 fps` })), C[1], r => Math.round(r.value) + ' fps', 60) : null);
  const errMap = new Map();
  for (const e of errors) { const k2 = e.d.msg; const m = errMap.get(k2) || { msg: k2, where: e.d.where, n: 0, users: new Set(), last: 0, sys: new Set(), v: e.v }; m.n++; m.users.add(e.uid); m.last = Math.max(m.last, e.at); errMap.set(k2, m); }
  for (const e of errors) { const ses = sessions.find(x => x.sid === e.sid); if (ses) errMap.get(e.d.msg).sys.add(`${ses.d.os} ${ses.d.browser}`); }
  const errRows = [...errMap.values()].sort((a, b) => b.n - a.n);
  const ec = $('cErrors'); ec.replaceChildren(h('h3', { textContent: 'Errors' }), h('div', { className: 'hint', textContent: 'Grouped by message, most frequent first' }));
  if (!errRows.length) ec.append(h('div', { className: 'empty', textContent: 'No errors in this period.' }));
  else ec.append(dataTable(['Message', 'Times', 'Players', 'Where', 'Systems', 'Last seen'], errRows.map(r => [r.msg, r.n, r.users.size, r.where || '', [...r.sys].join(', '), new Date(r.last).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })])));

  // recent events
  const rc = $('cRecent'); rc.replaceChildren(h('h3', { textContent: 'Event log' }), h('div', { className: 'hint', textContent: 'Player ids are shortened Firebase ids, not names' }));
  const recent = [...events].sort((a, b) => b.at - a.at).slice(0, 60);
  const summary = e => { const d = e.d || {}; switch (e.t) {
    case 'session': return `${d.kind} · ${d.os} ${d.browser}${d.app ? ' · app' : ''} · ${d.newUser ? 'new' : 'visit ' + d.visits} · ${(d.loadMs / 1000).toFixed(1)} s load`;
    case 'game': return d.online ? `${d.humans} friends${d.bots ? ' + ' + d.bots + ' House Players' : ''}` : `solo vs ${d.bots} House Players`;
    case 'hand': return d.draw ? `draw · ${d.secs}s` : `${d.winner} won · ${d.fan} fan · ${d.pts} pts${d.self ? ' · self-drawn' : ''} · ${d.secs}s`;
    case 'perf': return `${d.fps} fps (low ${d.low}) · ${d.os} ${d.browser}`;
    case 'error': return `${d.msg} @ ${d.where}`;
    case 'install': return d.what;
    default: return JSON.stringify(d).slice(0, 90);
  } };
  if (!recent.length) rc.append(h('div', { className: 'empty', textContent: 'No events in this period yet.' }));
  else rc.append(dataTable(['Time', 'Event', 'Player', 'Details', 'Version'], recent.map(e => [new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }), e.t, (e.uid || '').slice(0, 6), summary(e), e.v || ''])));
}

function drawLive() {
  const el = $('liveCard'), fresh = live.filter(x => Date.now() - x.at < 180e3);
  const tables = fresh.filter(x => x.host), people = new Set(fresh.map(x => x.uid));
  el.replaceChildren(h('h3', {}, [h('span', { className: 'dot' }), `${people.size} ${people.size === 1 ? 'person' : 'people'} in the game · ${tables.length} ${tables.length === 1 ? 'table' : 'tables'} playing`]));
  el.append(h('div', { className: 'hint', textContent: 'Each row is one table, reported by its host' }));
  if (!tables.length) { el.append(h('div', { className: 'empty', textContent: 'Nobody is playing right now.' })); return; }
  const phase = { lobby: 'Seating', play: 'Playing', claim: 'Calling', over: 'Hand over' };
  el.append(dataTable(['Table', 'Status', 'Players', 'House Players', 'Hand', 'Tiles left', 'Seen'],
    tables.sort((a, b) => b.at - a.at).map((x, i) => ['Table ' + (i + 1), phase[x.phase] || x.phase, x.humans, x.bots, x.hand || '–', x.phase === 'lobby' ? '–' : x.wall, Math.max(0, Math.round((Date.now() - x.at) / 1000)) + 's ago'])));
}

// ---------------------------------------------------------------- sample data
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function demoEvents(days) {
  const r = rng(42 + days), out = [], now = Date.now(), N = Math.max(40, days * 26);
  const pick = (arr, w) => { let x = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < arr.length; i++) { x -= w[i]; if (x < 0) return arr[i]; } return arr[0]; };
  const users = Array.from({ length: Math.round(N * 0.42) }, (_, i) => {
    const os = pick(['iPhone', 'Android', 'iPad', 'Mac', 'Windows'], [42, 18, 12, 18, 10]);
    const kind = os === 'iPhone' || os === 'Android' ? 'phone' : os === 'iPad' ? 'tablet' : 'computer';
    const browser = os === 'iPhone' || os === 'iPad' ? pick(['Safari', 'Chrome'], [7, 3]) : os === 'Mac' ? pick(['Safari', 'Chrome'], [5, 5]) : pick(['Chrome', 'Edge', 'Firefox'], [7, 2, 1]);
    return { uid: 'u' + i.toString(36) + Math.floor(r() * 1e6).toString(36), os, kind, browser, first: now - r() * days * 864e5, app: r() < 0.35 };
  });
  for (let i = 0; i < N; i++) {
    const u = users[Math.floor(Math.pow(r(), 1.6) * users.length)];
    const t = Math.max(u.first, now - Math.pow(r(), 0.85) * days * 864e5), sid = 's' + i;
    const isNew = Math.abs(t - u.first) < 3e5 || r() < 0.08;
    const loadMs = (u.kind === 'phone' ? 2300 : u.kind === 'tablet' ? 1900 : 1300) * (0.6 + r() * 1.1);
    out.push({ t: 'session', uid: u.uid, sid, v: '62899d1a0c4f', at: t, d: { os: u.os, browser: u.browser, kind: u.kind, app: u.app, room: pick(['cafe', 'kitchen', 'backyard'], [5, 3, 3]), loadMs, visits: isNew ? 1 : 2 + Math.floor(r() * 12), newUser: isNew } });
    if (r() < 0.82) {
      const online = r() < 0.3, humans = online ? 2 + Math.floor(r() * 3) : 1, bots = online ? (r() < 0.4 ? 4 - humans : 0) : 3;
      out.push({ t: 'game', uid: u.uid, sid, v: '62899d1a0c4f', at: t + 60e3, d: { humans, bots, online } });
      const nh = 1 + Math.floor(r() * 5);
      for (let k = 0; k < nh; k++) {
        const draw = r() < 0.09, human = r() < (online ? 0.75 : 0.34), fan = 1 + Math.floor(Math.pow(r(), 1.8) * 7);
        const secs = Math.round(150 + r() * 330 + (online ? 120 : 0));
        out.push({ t: 'hand', uid: u.uid, sid, v: '62899d1a0c4f', at: t + 90e3 + k * secs * 1000, d: { humans, bots, online, hand: k + 1, secs, draw, winner: draw ? null : human ? 'human' : 'bot', self: draw ? null : r() < 0.3, fan: draw ? null : fan, pts: draw ? null : Math.pow(2, fan), items: draw ? [] : [pick(['All chows', 'All pungs', 'Mixed one suit', 'Pure one suit', 'Dragon pung', 'Seat wind', 'Self-drawn', 'Flowers'], [9, 4, 3, 1, 4, 3, 3, 6])], chow: Math.floor(r() * 3), pung: Math.floor(r() * 3), kong: r() < 0.25 ? 1 : 0, wallLeft: draw ? 0 : Math.floor(r() * 60) } });
      }
      const base = u.kind === 'computer' ? 60 : u.os === 'iPhone' ? 56 : u.os === 'Android' ? 41 : 52;
      const fps = Math.max(12, Math.min(60, Math.round(base - r() * 14)));
      out.push({ t: 'perf', uid: u.uid, sid, v: '62899d1a0c4f', at: t + 120e3, d: { fps, low: Math.max(5, fps - 8 - Math.floor(r() * 20)), os: u.os, browser: u.browser, kind: u.kind } });
    }
    if (!u.app && r() < 0.12) out.push({ t: 'install', uid: u.uid, sid, v: '', at: t + 30e3, d: { what: pick(['banner', 'accepted', 'declined', 'installed'], [6, 2, 3, 2]) } });
    if (r() < 0.03) out.push({ t: 'error', uid: u.uid, sid, v: '62899d1a0c4f', at: t + 200e3, d: { msg: pick(['WebGL context lost', 'Cannot read properties of null (reading \'state\')', 'Failed to fetch'], [3, 2, 2]), where: pick(['scene.js:512', 'main.js:140', 'promise'], [3, 2, 2]), phase: 'play' } });
  }
  return out.filter(e => e.at <= now);
}
function demoLive() {
  const now = Date.now();
  return [
    { uid: 'a1', host: true, phase: 'play', humans: 3, bots: 1, hand: 4, wall: 61, at: now - 20e3 }, { uid: 'a2', host: false, phase: 'play', at: now - 25e3 }, { uid: 'a3', host: false, phase: 'play', at: now - 18e3 },
    { uid: 'b1', host: true, phase: 'play', humans: 1, bots: 3, hand: 2, wall: 88, at: now - 40e3 },
    { uid: 'c1', host: true, phase: 'lobby', humans: 1, bots: 0, hand: 0, wall: 0, at: now - 70e3 },
  ];
}

// ---------------------------------------------------------------- views
function setView(v) {
  if (v === 'staff' && role !== 'admin') v = 'stats';
  view = v;
  for (const b of $('views').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
  $('statsView').hidden = v !== 'stats'; $('customersView').hidden = v !== 'customers'; $('staffView').hidden = v !== 'staff'; $('feedbackView').hidden = v !== 'feedback'; $('inboxView').hidden = v !== 'inbox';
  $('range').hidden = v !== 'stats';
  if (v !== 'customers') CU.closeCustomer();
  scrollTo(0, 0);
}
for (const b of $('views').querySelectorAll('button')) b.onclick = () => setView(b.dataset.v);
for (const b of $('asRole').querySelectorAll('button')) b.onclick = async () => {
  for (const x of $('asRole').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  role = b.dataset.r; $('staffTab').hidden = role !== 'admin';
  await CU.initCustomers({ fb, demo, role, me: me || 'you@studio', owner: me || 'you@studio', events: () => events });
  await startFeedback(); await startInbox();
  setView(view);
};
addEventListener('keydown', e => { if (e.key === 'Escape') CU.closeCustomer(); });
document.addEventListener('click', e => { const d = $('drawer'); if (e.target.isConnected && !d.hidden && !d.contains(e.target) && !e.target.closest('table.clickable')) CU.closeCustomer(); });

// ---------------------------------------------------------------- controls
$('demoBtn').onclick = async () => { demo = true; await load(); enterApp(); };
$('signIn').onclick = signIn;
$('retry').onclick = async () => { $('gateNote').textContent = 'Checking…'; try { const u = fb.a.currentUser; if (u) await whoAmI(u); await load(); enterApp(); } catch (e) { $('gateNote').textContent = 'Still not allowed. Check that the rules were published.'; } };
$('copyRules').onclick = () => navigator.clipboard.writeText($('rules').textContent).then(() => { $('copyRules').textContent = 'Copied'; });
$('refresh').onclick = async () => { $('refresh').disabled = true; try { await load(); draw(); if (!demo) { await CU.initCustomers({ fb, demo, role, me, owner, events: () => events }); await startFeedback(); await startInbox(); } } finally { $('refresh').disabled = false; } };
$('signOut').onclick = async () => { clearInterval(liveTimer); IN.stopInbox(); if (demo) { demo = false; } else if (fb) await fb.auth.signOut(fb.a); location.reload(); };
for (const b of $('range').querySelectorAll('button')) b.onclick = async () => {
  for (const x of $('range').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
  rangeDays = +b.dataset.d; try { await load(); draw(); } catch (e) { /* keep the last view */ }
};
if (new URLSearchParams(location.search).has('demo')) $('demoBtn').click();

// already signed in? (also brings you back from Google in the installed app)
(async () => {
  if (new URLSearchParams(location.search).has('demo')) return;
  try {
    const { auth, a } = await startFirebase();
    await auth.getRedirectResult(a).catch(() => null);
    auth.onAuthStateChanged(a, u => { if (u && !u.isAnonymous && !demo) afterSignIn(u); });
  } catch (e) { $('gateNote').textContent = 'Couldn’t reach Firebase just now. Sample data still works.'; }
})();

let rz = 0, lastW = innerWidth;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (Math.abs(innerWidth - lastW) > 40 && !$('app').hidden) { lastW = innerWidth; draw(); } }, 250); });

// installable as its own app
let deferred = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('install').hidden = false; });
$('install').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; $('install').hidden = true; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
