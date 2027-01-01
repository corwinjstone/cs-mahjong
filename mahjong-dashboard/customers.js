// Customers and Staff for Jade Table Studio.
// Card details never come here: Stripe keeps the card. Each customer record holds only name, email, the names
// they've used at the table, their plan, Stripe's customer reference, the card's brand and last four digits, and
// a copy of each receipt (date, amount, status). Payments are written by the billing server, never by staff.
//
// Firestore layout
//   customers/{uid}                 name, email, gameNames[], plan{status,name,price (cents),interval month|year,started,renews}, stripeId,
//                                   card{brand,last4,exp}, blocked, createdAt, lastSeen, updatedAt
//   customers/{uid}/payments/{id}   at, amount (cents), currency, status paid|refunded|failed, invoice, receiptUrl, card{brand,last4}
//   customers/{uid}/notes/{id}      at, by, text
//   staff/{email}                   role admin|agent, name, addedBy, at
//   audit/{id}                      at, by, role, action, customer, detail
//   billing/{id}                    requests for the billing server (refund, cancel, free month) — once Stripe is connected

const $ = id => document.getElementById(id);
const h = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null && k !== false) e.append(k); return e; };
const money = (c, cur = 'usd') => (c / 100).toLocaleString([], { style: 'currency', currency: cur.toUpperCase() });
const day = t => t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '–';
const when = t => t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–';
const ms = v => v && v.toMillis ? v.toMillis() : v || 0;
// a plan's price as Stripe describes it: per month or per year
const perMonth = p => p.interval === 'year' ? (p.price || 0) / 12 : (p.price || 0);
const planText = p => p.name ? `${p.name} · ${money(p.price || 0)} / ${p.interval === 'year' ? 'year' : 'month'}` : '–';
const STATUS = { active: 'Active', trialing: 'Trial', past_due: 'Past due', canceled: 'Canceled', none: 'No plan' };
const STATUS_CLS = { active: 'good', trialing: 'info', past_due: 'warn', canceled: 'muted', none: 'muted' };

let C = null;              // context from app.js: { fb, demo, role, me, events() }
let list = [], filter = 'all', query = '', openId = null, staff = [], audit = [];
const BILLING_LIVE = false;   // becomes true once the Stripe billing server is set up

export const canRefund = () => C.role === 'admin';
export const canManageStaff = () => C.role === 'admin';
// the team, for forwarding feedback (only admins may list staff; an agent types the address)
export const teamEmails = () => C && canManageStaff() ? [C.owner, ...staff.map(s => s.email)].filter(Boolean) : [];

export async function initCustomers(ctx) {
  C = ctx;
  if (C.demo) { if (!list.length) { list = demoCustomers(); staff = demoStaff(C.me); audit = []; } }
  else await loadLive();
  renderCustomers(); renderStaff();
}

// ---------------------------------------------------------------- live data
async function loadLive() {
  const { fs, store } = C.fb;
  const snap = await fs.getDocs(fs.query(fs.collection(store, 'customers'), fs.orderBy('updatedAt', 'desc'), fs.limit(1000))).catch(e => { if (/permission/i.test(e.message)) return null; throw e; });
  list = snap ? snap.docs.map(d => normalize(d.id, d.data())) : [];
  if (canManageStaff()) {
    const ss = await fs.getDocs(fs.collection(store, 'staff')).catch(() => null);
    staff = ss ? ss.docs.map(d => ({ email: d.id, ...d.data(), at: ms(d.data().at) })) : [];
    const as = await fs.getDocs(fs.query(fs.collection(store, 'audit'), fs.orderBy('at', 'desc'), fs.limit(200))).catch(() => null);
    audit = as ? as.docs.map(d => ({ id: d.id, ...d.data(), at: ms(d.data().at) })) : [];
  }
}
function normalize(id, x) {
  return { id, name: x.name || '', email: x.email || '', gameNames: x.gameNames || [], plan: { status: 'none', ...(x.plan || {}), started: ms(x.plan && x.plan.started), renews: ms(x.plan && x.plan.renews) },
    stripeId: x.stripeId || '', card: x.card || null, blocked: !!x.blocked, createdAt: ms(x.createdAt), lastSeen: ms(x.lastSeen), payments: null, notes: null };
}
async function loadDetail(c) {
  if (C.demo || c.payments) return;
  const { fs, store } = C.fb;
  const [p, n] = await Promise.all([
    fs.getDocs(fs.query(fs.collection(store, 'customers', c.id, 'payments'), fs.orderBy('at', 'desc'), fs.limit(100))),
    fs.getDocs(fs.query(fs.collection(store, 'customers', c.id, 'notes'), fs.orderBy('at', 'desc'), fs.limit(100))),
  ]);
  c.payments = p.docs.map(d => ({ id: d.id, ...d.data(), at: ms(d.data().at) }));
  c.notes = n.docs.map(d => ({ id: d.id, ...d.data(), at: ms(d.data().at) }));
  // their play: sessions and errors from the anonymous statistics, matched by their player id
  const ev = await fs.getDocs(fs.query(fs.collection(store, 'events'), fs.where('uid', '==', c.id), fs.limit(200))).catch(() => null);
  c.activity = ev ? ev.docs.map(d => ({ ...d.data(), at: ms(d.data().at) })).sort((a, b) => b.at - a.at) : [];
}

// every staff action is written to the audit trail
async function logAction(action, c, detail = '') {
  const row = { at: Date.now(), by: C.me, role: C.role, action, customer: c ? c.id : '', customerName: c ? c.name : '', detail };
  audit.unshift({ id: 'a' + audit.length, ...row });
  if (!C.demo) { const { fs, store } = C.fb; await fs.addDoc(fs.collection(store, 'audit'), { ...row, at: fs.serverTimestamp() }).catch(() => {}); }
}

// ---------------------------------------------------------------- list
function matches(c) {
  if (filter === 'blocked' ? !c.blocked : filter !== 'all' && c.plan.status !== filter) return false;
  if (!query) return true;
  const q = query.toLowerCase();
  return c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q) || c.gameNames.some(g => g.toLowerCase().includes(q)) || (c.card && c.card.last4 === q) || c.id.toLowerCase() === q;
}

export function renderCustomers() {
  const root = $('customersView'); if (!root) return;
  const active = list.filter(c => c.plan.status === 'active'), trial = list.filter(c => c.plan.status === 'trialing'), due = list.filter(c => c.plan.status === 'past_due');
  const mrr = active.reduce((a, c) => a + perMonth(c.plan), 0);
  const monthAgo = Date.now() - 30 * 864e5, churned = list.filter(c => c.plan.status === 'canceled' && c.plan.endedAt && c.plan.endedAt > monthAgo).length;
  const k = (l, v, d, cls) => h('div', { className: 'kpi' }, [h('div', { className: 'l', textContent: l }), h('div', { className: 'v', textContent: v }), h('div', { className: 'd ' + (cls || ''), textContent: d || '' })]);
  root.replaceChildren();
  if (!C.demo && !list.length) {
    root.append(h('div', { className: 'banner' }, [h('span', { textContent: '●' }), h('div', {}, [h('b', { textContent: 'No customers yet. ' }), 'Customers appear here once subscriptions are switched on and someone signs up. Use ', h('b', { textContent: 'Preview with sample data' }), ' on the sign-in screen to try this view now.'])]));
  }
  root.append(h('div', { className: 'kpis' }, [
    k('Paying subscribers', String(active.length), `${trial.length} on trial`),
    k('Monthly revenue', money(mrr), 'from active plans'),
    k('Past due', String(due.length), due.length ? 'payment failed, retrying' : 'none', due.length ? 'down' : 'up'),
    k('Canceled', String(churned), 'in the last 30 days'),
    k('Customers', String(list.length), `${list.filter(c => c.blocked).length} blocked`),
  ]));

  const bar = h('div', { className: 'toolbar' });
  const search = h('input', { type: 'search', placeholder: 'Search name, email, game name or last four', value: query, className: 'search', 'aria-label': 'Search customers' });
  search.oninput = () => { query = search.value.trim(); drawTable(); };
  const chips = h('div', { className: 'seg', role: 'group', 'aria-label': 'Filter by status' }, [['all', 'All'], ['active', 'Active'], ['trialing', 'Trial'], ['past_due', 'Past due'], ['canceled', 'Canceled'], ['blocked', 'Blocked']].map(([v, l]) => {
    const b = h('button', { textContent: l, type: 'button' }); b.setAttribute('aria-pressed', String(filter === v));
    b.onclick = () => { filter = v; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === b)); drawTable(); }; return b;
  }));
  bar.append(search, chips);
  const card = h('div', { className: 'card w12', style: 'margin-top:14px' }, [bar, h('div', { id: 'custTable' })]);
  root.append(h('div', { className: 'grid' }, card));
  drawTable();
  if (openId) openCustomer(openId, true);
}

function pill(status, blocked) {
  return h('span', {}, [h('span', { className: 'pill ' + STATUS_CLS[status], textContent: STATUS[status] || status }), blocked ? h('span', { className: 'pill bad', textContent: 'Blocked', style: 'margin-left:4px' }) : null]);
}
function drawTable() {
  const el = $('custTable'); if (!el) return;
  const rows = list.filter(matches).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  el.replaceChildren(h('div', { className: 'hint', textContent: `${rows.length} of ${list.length} customers · tap a row to open` }));
  if (!rows.length) { el.append(h('div', { className: 'empty', textContent: list.length ? 'No customers match.' : 'No customers yet.' })); return; }
  const t = h('table', { className: 'data clickable' });
  t.append(h('thead', {}, h('tr', {}, ['Customer', 'Status', 'Plan', 'Card', 'Game names', 'Last seen'].map(c => h('th', { textContent: c })))));
  t.append(h('tbody', {}, rows.slice(0, 300).map(c => {
    const tr = h('tr', { tabIndex: 0 }, [
      h('td', {}, [h('b', { textContent: c.name || '(no name)' }), h('div', { className: 'sub2', textContent: c.email })]),
      h('td', {}, pill(c.plan.status, c.blocked)),
      h('td', { textContent: planText(c.plan) }),
      h('td', { textContent: c.card ? `${c.card.brand} •••• ${c.card.last4}` : '–' }),
      h('td', { textContent: c.gameNames.join(', ') || '–' }),
      h('td', { textContent: day(c.lastSeen) }),
    ]);
    tr.onclick = () => openCustomer(c.id); tr.onkeydown = e => { if (e.key === 'Enter') openCustomer(c.id); };
    return tr;
  })));
  el.append(h('div', { className: 'scroll tall' }, t));
}

// ---------------------------------------------------------------- one customer
async function openCustomer(id, keep) {
  const c = list.find(x => x.id === id); if (!c) return;
  openId = id;
  const panel = $('drawer'); panel.hidden = false; document.body.classList.add('drawer-open');
  if (!keep) panel.scrollTop = 0;
  panel.replaceChildren(h('div', { className: 'empty', textContent: 'Loading…' }));
  try { await loadDetail(c); } catch (e) { panel.replaceChildren(h('div', { className: 'empty', textContent: 'Couldn’t load this customer: ' + e.message })); return; }
  drawCustomer(c);
}
export function closeCustomer() { openId = null; $('drawer').hidden = true; document.body.classList.remove('drawer-open'); }

function section(title, kids, extra) { return h('section', { className: 'dsec' }, [h('div', { className: 'dhead' }, [h('h4', { textContent: title }), extra || null]), ...[].concat(kids)]); }
function field(label, value) { return h('div', { className: 'field' }, [h('span', { textContent: label }), h('b', { textContent: value || '–' })]); }

function drawCustomer(c) {
  const panel = $('drawer');
  const close = h('button', { className: 'btn', textContent: 'Close', type: 'button' }); close.onclick = closeCustomer;
  const top = h('div', { className: 'dtop' }, [
    h('div', {}, [h('h3', { textContent: c.name || '(no name)' }), h('div', { className: 'sub2', textContent: c.email }), h('div', { style: 'margin-top:8px' }, pill(c.plan.status, c.blocked))]),
    close,
  ]);
  const p = c.plan;
  const plan = section('Subscription', h('div', { className: 'fields' }, [
    field('Plan', p.name ? planText(p) : 'None'),
    field('Status', STATUS[p.status] || p.status),
    field('Customer since', day(c.createdAt)),
    field(p.status === 'canceled' ? 'Ended' : 'Renews', day(p.status === 'canceled' ? p.endedAt : p.renews)),
    field('Card on file', c.card ? `${c.card.brand} •••• ${c.card.last4}${c.card.exp ? ' · exp ' + c.card.exp : ''}` : 'None'),
    field('Stripe reference', c.stripeId || 'Not linked'),
  ]));

  // actions
  const act = (label, fn, opts = {}) => {
    const b = h('button', { className: 'btn' + (opts.danger ? ' danger' : ''), textContent: label, type: 'button', disabled: !!opts.off, title: opts.why || '' });
    b.onclick = fn; return b;
  };
  const billingOff = !C.demo && !BILLING_LIVE, why = 'Available once Stripe billing is connected';
  const actions = section('Actions', [
    h('div', { className: 'actions' }, [
      act('Edit name or email', () => editContact(c)),
      act('Give a free month', () => freeMonth(c), { off: billingOff || p.status === 'none' || p.status === 'canceled', why }),
      act('Cancel subscription', () => cancelSub(c), { off: billingOff || !['active', 'trialing', 'past_due'].includes(p.status), why, danger: true }),
      act(c.blocked ? 'Unblock' : 'Block from online play', () => toggleBlock(c), { danger: !c.blocked }),
    ]),
    billingOff ? h('div', { className: 'hint', textContent: 'Billing actions switch on once Stripe is connected. Refunds are on each payment below (admins only).' })
      : h('div', { className: 'hint', textContent: canRefund() ? 'Refunds are on each payment below.' : 'Refunds are handled by an admin.' }),
  ]);

  // payments: evidence of payment only
  const pays = c.payments || [];
  const payTable = h('table', { className: 'data' });
  payTable.append(h('thead', {}, h('tr', {}, ['Date', 'Amount', 'Status', 'Card', 'Receipt', ''].map((x, i) => h('th', { textContent: x, className: i === 1 ? 'n' : '' })))));
  payTable.append(h('tbody', {}, pays.map(py => h('tr', {}, [
    h('td', { textContent: day(py.at) }),
    h('td', { className: 'n', textContent: money(py.amount, py.currency) }),
    h('td', {}, h('span', { className: 'pill ' + (py.status === 'paid' ? 'good' : py.status === 'failed' ? 'bad' : 'muted'), textContent: py.status === 'paid' ? 'Paid' : py.status === 'failed' ? 'Failed' : 'Refunded' })),
    h('td', { textContent: py.card ? `${py.card.brand} •••• ${py.card.last4}` : '–' }),
    h('td', {}, py.receiptUrl ? h('a', { href: py.receiptUrl, target: '_blank', rel: 'noopener', textContent: py.invoice || 'View' }) : (py.invoice || '–')),
    h('td', {}, py.status === 'paid' && canRefund() ? act('Refund', () => refund(c, py), { off: billingOff, why }) : null),
  ]))));
  const payments = section('Payment history', pays.length ? h('div', { className: 'scroll' }, payTable) : h('div', { className: 'empty', textContent: 'No payments yet.' }),
    h('span', { className: 'meta', textContent: pays.length ? `${money(pays.filter(x => x.status === 'paid').reduce((a, b) => a + b.amount, 0))} paid in total` : '' }));

  const names = section('Game names', h('div', { className: 'tags' }, c.gameNames.length ? c.gameNames.map(n => h('span', { className: 'tag', textContent: n })) : h('span', { className: 'meta', textContent: 'None recorded' })));

  // troubleshooting: their devices and recent play from the statistics
  const acts = c.activity || [];
  const sessions = acts.filter(e => e.t === 'session'), errors = acts.filter(e => e.t === 'error');
  const devs = [...new Set(sessions.map(e => `${e.d.os} · ${e.d.browser}${e.d.app ? ' · app' : ''}`))];
  const lastPerf = acts.find(e => e.t === 'perf');
  const trouble = section('Troubleshooting', [
    h('div', { className: 'fields' }, [
      field('Last seen', when(c.lastSeen)),
      field('Visits (recent)', String(sessions.length)),
      field('Devices', devs.join(', ') || 'None recorded'),
      field('Frame rate', lastPerf ? `${lastPerf.d.fps} fps on ${lastPerf.d.os}` : '–'),
      field('Load time', sessions[0] ? (sessions[0].d.loadMs / 1000).toFixed(1) + ' s' : '–'),
      field('Player id', c.id),
    ]),
    errors.length ? h('div', {}, [h('div', { className: 'hint', textContent: 'Recent errors on their devices' }),
      h('ul', { className: 'errs' }, errors.slice(0, 6).map(e => h('li', {}, [h('b', { textContent: e.d.msg }), ` · ${e.d.where || ''} · ${when(e.at)}`])))]) : h('div', { className: 'hint', textContent: 'No errors recorded on their devices.' }),
  ]);

  // notes
  const notes = c.notes || [];
  const ta = h('textarea', { placeholder: 'Add a note about this customer (what they asked, what you did)…', rows: 3, className: 'note' });
  const add = act('Add note', async () => {
    const text = ta.value.trim(); if (!text) return;
    const row = { at: Date.now(), by: C.me, text };
    if (!C.demo) { const { fs, store } = C.fb; await fs.addDoc(fs.collection(store, 'customers', c.id, 'notes'), { ...row, at: fs.serverTimestamp() }); }
    c.notes = [row, ...notes]; await logAction('note', c, text.slice(0, 80)); drawCustomer(c);
  });
  const notesSec = section('Notes', [h('div', {}, [ta, h('div', { style: 'margin-top:8px' }, add)]),
    h('div', { className: 'notes' }, notes.map(n => h('div', { className: 'notei' }, [h('div', { className: 'meta', textContent: `${n.by} · ${when(n.at)}` }), h('div', { textContent: n.text })])))]);

  const trail = audit.filter(a => a.customer === c.id);
  const auditSec = trail.length ? section('Activity by staff', h('div', { className: 'notes' }, trail.map(a => h('div', { className: 'notei' }, [h('div', { className: 'meta', textContent: `${a.by} (${a.role}) · ${when(a.at)}` }), h('div', { textContent: actionLabel(a) })])))) : null;

  panel.replaceChildren(top, plan, actions, payments, names, trouble, notesSec, auditSec);
}
const actionLabel = a => ({ note: 'Added a note', edit: 'Edited contact details', block: 'Blocked from online play', unblock: 'Unblocked', refund: 'Refunded a payment', cancel: 'Canceled the subscription', free: 'Gave a free month', staff_add: 'Added staff', staff_remove: 'Removed staff' }[a.action] || a.action) + (a.detail ? ': ' + a.detail : '');

// ---------------------------------------------------------------- actions
async function editContact(c) {
  const name = prompt('Name', c.name); if (name == null) return;
  const email = prompt('Email', c.email); if (email == null) return;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { alert('That email doesn’t look right.'); return; }
  const before = `${c.name} <${c.email}>`;
  if (!C.demo) { const { fs, store } = C.fb; await fs.updateDoc(fs.doc(store, 'customers', c.id), { name: name.trim(), email: email.trim(), updatedAt: fs.serverTimestamp() }); }
  c.name = name.trim(); c.email = email.trim();
  await logAction('edit', c, `${before} → ${c.name} <${c.email}>`); drawCustomer(c); drawTable();
}
async function toggleBlock(c) {
  if (!c.blocked && !confirm(`Block ${c.name || c.email} from online play? They can still be unblocked later.`)) return;
  if (!C.demo) { const { fs, store } = C.fb; await fs.updateDoc(fs.doc(store, 'customers', c.id), { blocked: !c.blocked, updatedAt: fs.serverTimestamp() }); }
  c.blocked = !c.blocked; await logAction(c.blocked ? 'block' : 'unblock', c); drawCustomer(c); drawTable(); renderKpisOnly();
}
// billing actions: in sample mode they change the sample record; with Stripe connected they become requests
// the billing server carries out at Stripe (and Stripe then updates the customer record)
async function billing(kind, c, extra) {
  if (!C.demo) { const { fs, store } = C.fb; await fs.addDoc(fs.collection(store, 'billing'), { kind, customer: c.id, stripeId: c.stripeId, by: C.me, at: fs.serverTimestamp(), status: 'requested', ...extra }); }
}
async function freeMonth(c) {
  if (!confirm(`Give ${c.name || c.email} a free month? Their next charge moves back one month.`)) return;
  await billing('free_month', c);
  if (C.demo) c.plan.renews = (c.plan.renews || Date.now()) + 30 * 864e5;
  await logAction('free', c, 'next charge ' + day(c.plan.renews)); drawCustomer(c);
}
async function cancelSub(c) {
  if (!confirm(`Cancel ${c.name || c.email}'s subscription? They keep access until ${day(c.plan.renews)}, then won't be charged again.`)) return;
  await billing('cancel', c);
  if (C.demo) { c.plan.status = 'canceled'; c.plan.endedAt = c.plan.renews || Date.now(); }
  await logAction('cancel', c); drawCustomer(c); drawTable(); renderKpisOnly();
}
async function refund(c, py) {
  if (!canRefund()) return;
  if (!confirm(`Refund ${money(py.amount, py.currency)} from ${day(py.at)} to ${py.card ? py.card.brand + ' •••• ' + py.card.last4 : 'their card'}? This can't be undone.`)) return;
  await billing('refund', c, { payment: py.id, amount: py.amount });
  if (C.demo) py.status = 'refunded';
  await logAction('refund', c, `${money(py.amount, py.currency)} from ${day(py.at)}`); drawCustomer(c);
}
function renderKpisOnly() { const keep = openId; renderCustomers(); if (keep) openId = keep; }

// ---------------------------------------------------------------- staff
export function renderStaff() {
  const root = $('staffView'); if (!root) return;
  root.replaceChildren();
  if (!canManageStaff()) { root.append(h('div', { className: 'empty', textContent: 'Only admins can manage staff.' })); return; }
  const email = h('input', { type: 'email', placeholder: 'their Google email', className: 'search', 'aria-label': 'Staff email' });
  const role = h('select', { className: 'search', 'aria-label': 'Role' }, [h('option', { value: 'agent', textContent: 'Agent' }), h('option', { value: 'admin', textContent: 'Admin' })]);
  const addBtn = h('button', { className: 'btn primary', textContent: 'Add staff', type: 'button' });
  addBtn.onclick = async () => {
    const e = email.value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { email.focus(); return; }
    const row = { email: e, role: role.value, addedBy: C.me, at: Date.now() };
    if (!C.demo) { const { fs, store } = C.fb; await fs.setDoc(fs.doc(store, 'staff', e), { role: row.role, addedBy: C.me, at: fs.serverTimestamp() }); }
    staff = [...staff.filter(s => s.email !== e), row]; await logAction('staff_add', null, `${e} as ${row.role}`); renderStaff();
  };
  const rolesInfo = h('div', { className: 'grid' }, [
    h('div', { className: 'card w6' }, [h('h3', { textContent: 'Agent' }), h('ul', { className: 'perm' }, ['See and search every customer, their payments and game names', 'Add notes, fix a name or email', 'Give a free month or cancel a subscription', 'Block or unblock online play', 'See the play statistics'].map(t => h('li', { textContent: t })))]),
    h('div', { className: 'card w6' }, [h('h3', { textContent: 'Admin' }), h('ul', { className: 'perm' }, ['Everything an agent can do', 'Refund payments', 'Add and remove staff', 'See the full staff activity log'].map(t => h('li', { textContent: t })))]),
  ]);
  const t = h('table', { className: 'data' });
  t.append(h('thead', {}, h('tr', {}, ['Staff', 'Role', 'Added', ''].map(x => h('th', { textContent: x })))));
  t.append(h('tbody', {}, [
    h('tr', {}, [h('td', { textContent: C.owner + ' (owner)' }), h('td', { textContent: 'Admin' }), h('td', { textContent: '–' }), h('td')]),
    ...staff.filter(s => s.email !== C.owner).map(s => {
      const rm = h('button', { className: 'btn danger', textContent: 'Remove', type: 'button' });
      rm.onclick = async () => {
        if (!confirm(`Remove ${s.email}? They lose access straight away.`)) return;
        if (!C.demo) { const { fs, store } = C.fb; await fs.deleteDoc(fs.doc(store, 'staff', s.email)); }
        staff = staff.filter(x => x.email !== s.email); await logAction('staff_remove', null, s.email); renderStaff();
      };
      return h('tr', {}, [h('td', { textContent: s.email }), h('td', { textContent: s.role === 'admin' ? 'Admin' : 'Agent' }), h('td', { textContent: day(s.at) + (s.addedBy ? ' by ' + s.addedBy : '') }), h('td', {}, rm)]);
    }),
  ]));
  const log = h('table', { className: 'data' });
  log.append(h('thead', {}, h('tr', {}, ['When', 'Who', 'What', 'Customer'].map(x => h('th', { textContent: x })))));
  log.append(h('tbody', {}, audit.slice(0, 100).map(a => h('tr', {}, [h('td', { textContent: when(a.at) }), h('td', { textContent: `${a.by} (${a.role})` }), h('td', { textContent: actionLabel(a) }), h('td', { textContent: a.customerName || '–' })]))));
  root.append(
    h('div', { className: 'grid' }, [
      h('div', { className: 'card w12' }, [h('h3', { textContent: 'Team' }), h('div', { className: 'hint', textContent: 'Staff sign in at this page with Google, using the email you add here.' }),
        h('div', { className: 'toolbar' }, [email, role, addBtn]), h('div', { className: 'scroll' }, t)]),
    ]),
    rolesInfo,
    h('div', { className: 'grid' }, h('div', { className: 'card w12' }, [h('h3', { textContent: 'Staff activity' }), h('div', { className: 'hint', textContent: 'Every change staff make to a customer or the team' }),
      audit.length ? h('div', { className: 'scroll' }, log) : h('div', { className: 'empty', textContent: 'Nothing yet.' })])),
  );
}

// ---------------------------------------------------------------- sample data
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function demoCustomers() {
  const r = rng(7), now = Date.now();
  const first = ['Avery', 'Jordan', 'Mei', 'Priya', 'Luis', 'Grace', 'Omar', 'Hana', 'Diego', 'Nora', 'Kenji', 'Amara', 'Sofia', 'Tariq', 'Lena', 'Marcus', 'Iris', 'Ravi', 'Chloe', 'Ade', 'Wen', 'Elena', 'Sam', 'Yuki', 'Malik', 'Rosa', 'Theo', 'Zara', 'Ben', 'Lucia', 'Kai', 'Nia', 'Felix', 'Ana', 'Hugo', 'Maya'];
  const last = ['Chen', 'Patel', 'Nguyen', 'Garcia', 'Okafor', 'Kim', 'Rossi', 'Haddad', 'Silva', 'Novak', 'Tanaka', 'Mensah', 'Ortiz', 'Khan', 'Weber', 'Brooks', 'Lin', 'Shah', 'Dubois', 'Adeyemi'];
  const nick = ['Lucky Dragon', 'JadeQueen', 'TileTamer', 'Bamboo', 'Nana', 'Grandpa Lou', 'RedDragon', 'Plum', 'EastWind', 'Lotus', 'Sparrow', 'Mochi', 'Pearl', 'Kong King', 'Ginger'];
  const brands = ['Visa', 'Mastercard', 'Amex', 'Discover'];
  return first.map((f, i) => {
    const l = last[Math.floor(r() * last.length)], since = now - (15 + r() * 330) * 864e5;
    const status = r() < 0.62 ? 'active' : r() < 0.35 ? 'trialing' : r() < 0.4 ? 'past_due' : 'canceled';
    const yearly = r() >= 0.75, price = yearly ? 4900 : 499, planName = yearly ? 'Annual' : 'Monthly';
    const card = { brand: brands[Math.floor(r() * 4)], last4: String(1000 + Math.floor(r() * 9000)), exp: `${1 + Math.floor(r() * 12)}/${28 + Math.floor(r() * 4)}` };
    const months = Math.max(1, Math.floor((now - since) / (30 * 864e5)));
    const pays = [];
    if (status !== 'trialing') for (let m = 0; m < months; m++) {
      const at = since + 7 * 864e5 + m * 30 * 864e5; if (at > now) break;
      const failed = status === 'past_due' && m === months - 1;
      pays.push({ id: `in_${i}_${m}`, at, amount: price, currency: 'usd', status: failed ? 'failed' : r() < 0.03 ? 'refunded' : 'paid', invoice: `JT-${(2026 * 100 + i * 7 + m).toString(36).toUpperCase()}`, receiptUrl: '', card: { brand: card.brand, last4: card.last4 } });
      if (yearly) break;
    }
    const id = 'u' + (i * 7919).toString(36) + Math.floor(r() * 1e5).toString(36);
    const n = [nick[Math.floor(r() * nick.length)]]; if (r() < 0.3) n.push(f);
    const lastSeen = status === 'canceled' ? since + r() * (now - since) * 0.7 : now - r() * 12 * 864e5;
    const activity = [];
    const os = ['iPhone', 'iPad', 'Mac', 'Android', 'Windows'][Math.floor(r() * 5)], browser = os === 'iPhone' || os === 'iPad' ? 'Safari' : 'Chrome';
    for (let k = 0; k < 6; k++) activity.push({ t: 'session', at: lastSeen - k * 2.3 * 864e5, d: { os, browser, app: r() < 0.5, loadMs: 1200 + r() * 2400 } });
    activity.splice(1, 0, { t: 'perf', at: lastSeen - 3e5, d: { fps: Math.round(38 + r() * 22), os } });
    if (r() < 0.2) activity.splice(2, 0, { t: 'error', at: lastSeen - 6e5, d: { msg: 'WebGL context lost', where: 'scene.js:512' } });
    const notes = r() < 0.25 ? [{ at: lastSeen - 864e5, by: 'support@jadetable.example', text: 'Asked how to invite family to a table. Sent the share-link steps.' }] : [];
    return { id, name: `${f} ${l}`, email: `${f}.${l}`.toLowerCase() + ['@gmail.com', '@icloud.com', '@outlook.com', '@yahoo.com'][Math.floor(r() * 4)], gameNames: n,
      plan: { status, name: planName, price, interval: yearly ? 'year' : 'month', started: since, renews: status === 'canceled' ? 0 : now + r() * 30 * 864e5, endedAt: status === 'canceled' ? now - r() * 40 * 864e5 : 0 },
      stripeId: 'cus_' + Math.floor(r() * 1e12).toString(36), card: status === 'trialing' && r() < 0.5 ? null : card, blocked: r() < 0.04, createdAt: since, lastSeen,
      payments: pays.reverse(), notes, activity };
  });
}
function demoStaff(me) { return [{ email: 'support@jadetable.example', role: 'agent', addedBy: me, at: Date.now() - 20 * 864e5 }, { email: 'ops@jadetable.example', role: 'admin', addedBy: me, at: Date.now() - 40 * 864e5 }]; }
