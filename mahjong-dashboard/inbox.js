// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// Inbox for Jade Table Studio: messages from the website's Contact us form, laid out like a mail app.
//
// Firestore: messages/{id}       name, email, phone, subject, text, at, read, starred, folder (inbox, archive, trash)
//            messages/{id}/log   at, by, kind note|reply|forward, text, to   (entries are never edited)
// The website can only add messages. The inbox is shared: read, starred and moved are the same for the whole team.
// New messages arrive by themselves while the Studio is open.
import { rulesCard } from './feedback.js';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null && k !== false) e.append(k); return e; };
const ms = v => v && v.toMillis ? v.toMillis() : typeof v === 'number' ? v : Date.now();
const full = t => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
// like a mail list: the time today, then the day, then the full date once it's most of a year old
const short = t => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : n - d < 300 * 864e5 ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.toLocaleDateString([], { month: 'numeric', day: 'numeric', year: '2-digit' }); };
const ICON = {
  archive: 'M4 5h16v4H4zM5.500 9v10h13V9M10 13h4', inbox: 'M4 13l2.500-8h11L20 13v6H4zM4 13h5l1 2.500h4l1-2.500h5', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500',
  unread: 'M3.500 6h17v12h-17zM3.500 7l8.500 6.500L20.500 7', read: 'M3.500 10l8.500-6 8.500 6v10h-17zM3.500 10.500l8.500 5.500 8.500-5.500', star: 'M12 4l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z',
  back: 'M15 5l-7 7 7 7', reply: 'M10 6l-6 5.500L10 17v-3.500c5 0 8 1.500 10 4.500-.5-5-3.500-8.500-10-8.500z', forward: 'M14 6l6 5.500L14 17v-3.500c-5 0-8 1.500-10 4.500.5-5 3.500-8.500 10-8.500z', note: 'M5 4h14v11l-5 5H5zM14 20v-5h5',
};
const svg = k => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`; return t.content.firstChild; };
const FOLDERS = [['inbox', 'Inbox'], ['unread', 'Unread'], ['starred', 'Starred'], ['archive', 'Archived'], ['trash', 'Trash']];
const MAILBOX = 'mahjong.at.jadetable@gmail.com';   // customers are answered from this account
const SIGN = `Mahjong at the Jade Table\n${MAILBOX}\nhttps://www.playjadetable.com`;
const KIND = { note: 'Note', reply: 'Reply started', forward: 'Forward started' };

let C = null, list = [], view = 'inbox', query = '', cur = null, form = '', blocked = false, stop = null, first = true, failed = '';
const picked = new Set(), logs = new Map(), drafts = new Map();

export async function initInbox(ctx) {
  C = ctx; if (stop) { stop(); stop = null; }
  blocked = false; failed = ''; first = true;
  if (C.demo) { if (!list.length) { list = sample(); logs.set('m3', [{ kind: 'note', by: 'support@jadetable.example', text: 'Sent to the owner to answer.', to: '', at: Date.now() - 20 * 36e5 }]); } render(); return; }
  const { fs, store } = C.fb;
  await new Promise(done => {
    stop = fs.onSnapshot(fs.query(fs.collection(store, 'messages'), fs.orderBy('at', 'desc'), fs.limit(500)), snap => {
      const had = new Set(list.map(x => x.id));
      list = snap.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name || '', email: x.email || '', phone: x.phone || '', subject: x.subject || '', text: x.text || '', read: !!x.read, starred: !!x.starred, folder: x.folder || 'inbox', at: ms(x.at) }; });
      if (first) { first = false; render(); done(); return; }
      const fresh = list.filter(x => !had.has(x.id) && !x.read && x.folder === 'inbox' && Date.now() - x.at < 6e5);
      refresh(); if (fresh.length) announce(fresh);
    }, e => { if (/permission/i.test(e.code + ' ' + e.message)) blocked = true; else failed = e.message || e.code; render(); done(); });
  });
}
export const stopInbox = () => { if (stop) stop(); stop = null; list = []; badge(); };
export function openMessage(id) { const x = list.find(y => y.id === id); if (!x) return; view = x.folder === 'inbox' ? 'inbox' : x.folder; query = ''; render(); open(x); }

// ---------------------------------------------------------------- notifications
const unread = () => list.filter(x => !x.read && x.folder === 'inbox').length;
const TITLE = document.title;
function badge() {
  const n = unread(), b = $('inboxNew'), setUp = blocked && C && C.owner; b.hidden = !n && !setUp; b.textContent = setUp ? '!' : n > 99 ? '99+' : String(n);
  b.setAttribute('aria-label', setUp ? 'needs one setup step' : n + ' unread'); document.title = (n ? `(${n}) ` : '') + TITLE;
  if (!C || C.demo || !navigator.setAppBadge) return; (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
async function announce(fresh) {
  const x = fresh[0], title = fresh.length > 1 ? `${fresh.length} new messages` : x.name, body = fresh.length > 1 ? fresh.map(y => y.name).slice(0, 4).join(', ') : x.subject;
  toast(fresh.length > 1 ? title : `New message from ${x.name}`, 'Open', () => { C.show(); openMessage(x.id); });
  if (!('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return;
  const o = { body, icon: 'icon192.png', tag: 'msg-' + x.id, data: { id: x.id } };
  try { const reg = 'serviceWorker' in navigator && await navigator.serviceWorker.getRegistration(); if (reg) await reg.showNotification(title, o); else new Notification(title, o).onclick = () => { focus(); C.show(); openMessage(x.id); }; } catch (e) { /* the badge and the list still show it */ }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.openMessage && C) { C.show(); openMessage(e.data.openMessage); } });

let toastT = 0;
function toast(words, label, fn) {
  const t = $('toast'); clearTimeout(toastT);
  t.replaceChildren(h('span', { textContent: words }), ...(label ? [h('button', { type: 'button', textContent: label, onclick: () => { t.hidden = true; fn(); } })] : [])); t.hidden = false;
  toastT = setTimeout(() => { t.hidden = true; }, 7000);
}

// ---------------------------------------------------------------- the list
const matches = x => !query || [x.name, x.email, x.phone, x.subject, x.text].join(' ').toLowerCase().includes(query);
const inView = x => view === 'starred' ? x.starred && x.folder !== 'trash' : view === 'unread' ? x.folder === 'inbox' && (!x.read || x.id === cur) : x.folder === view;
const rows = () => list.filter(x => inView(x) && matches(x)).sort((a, b) => b.at - a.at);
const current = () => list.find(x => x.id === cur) || null;
const icon = (k, label, fn, cls = '') => { const b = h('button', { type: 'button', className: 'ib ' + cls, title: label, onclick: fn }, svg(k)); b.setAttribute('aria-label', label); return b; };
const btn = (label, fn, cls = '', k) => h('button', { type: 'button', className: 'btn ' + cls, onclick: fn }, [k ? svg(k) : null, label]);

function render() {
  const root = $('inboxView'); badge();
  if (blocked) { root.replaceChildren(h('div', { className: 'grid' }, h('div', { className: 'card w12' }, rulesCard('One step to switch on the inbox', 'Firebase needs the updated rules before the website’s Contact us form can send messages and your team can read them.', C, () => initInbox(C))))); return; }
  if (failed) { root.replaceChildren(h('div', { className: 'empty' }, ['Couldn’t load the inbox: ' + failed + ' ', btn('Try again', () => initInbox(C))])); return; }
  const search = h('input', { type: 'search', id: 'mailSearch', className: 'search', placeholder: 'Search messages', value: query }); search.setAttribute('aria-label', 'Search messages');
  search.oninput = () => { query = search.value.trim().toLowerCase(); picked.clear(); drawList(); };
  const tabs = h('div', { className: 'seg', role: 'group', id: 'mailTabs' }, FOLDERS.map(([v, l]) => h('button', { type: 'button', textContent: l, onclick: () => { view = v; cur = null; form = ''; picked.clear(); drawTabs(); drawList(); drawPane(); } })));
  tabs.setAttribute('aria-label', 'Folders');
  const ask = 'Notification' in window && Notification.permission === 'default' && !C.demo ? btn('Turn on notifications', async e => { const b = e.currentTarget, r = await Notification.requestPermission(); if (r !== 'default') b.remove(); toast(r === 'granted' ? 'You’ll get a notification when a message arrives while the Studio is open.' : 'Notifications are off. You can allow them in your browser’s settings.'); }) : null;
  root.replaceChildren(h('div', { className: 'toolbar mailbar' }, [tabs, search, ask]),
    h('div', { className: 'mail', id: 'mail' }, [h('div', { className: 'mlist' }, [h('div', { className: 'mtools', id: 'mailTools' }), h('div', { className: 'mrows', id: 'mailRows', role: 'list' })]), h('section', { className: 'mpane', id: 'mailPane' })]));
  $('mailPane').setAttribute('aria-label', 'Message');
  drawTabs(); drawList(); drawPane();
}
const drawTabs = () => FOLDERS.forEach(([v], i) => $('mailTabs').children[i].setAttribute('aria-pressed', String(v === view)));
let paneKey = '';
const keyOf = x => x ? [x.id, x.read, x.starred, x.folder].join() : '';
function refresh() {
  badge(); if (!$('mailRows')) return;
  for (const id of [...picked]) if (!list.some(x => x.id === id)) picked.delete(id);
  if (cur && !current()) { cur = null; form = ''; }
  drawList(); if (keyOf(current()) !== paneKey && !form) drawPane();
}

function drawList() {
  const el = $('mailRows'); if (!el) return; const r = rows(), top = el.scrollTop;
  for (const id of [...picked]) if (!r.some(x => x.id === id)) picked.delete(id);
  const all = h('input', { type: 'checkbox', checked: r.length > 0 && picked.size === r.length, disabled: !r.length, onchange: e => { picked.clear(); if (e.target.checked) r.forEach(x => picked.add(x.id)); drawList(); } });
  all.indeterminate = picked.size > 0 && picked.size < r.length; all.setAttribute('aria-label', 'Select all');
  const sel = r.filter(x => picked.has(x.id)), n = r.filter(x => !x.read).length;
  $('mailTools').replaceChildren(h('label', { className: 'ck' }, all), ...(sel.length ? [h('span', { className: 'meta', textContent: sel.length + ' selected' }), h('span', { className: 'sp' }), ...moves(sel)] : [h('span', { className: 'meta', textContent: `${r.length} message${r.length === 1 ? '' : 's'}${n ? `, ${n} unread` : ''}` })]));
  if (!r.length) { el.replaceChildren(h('div', { className: 'empty', textContent: query ? 'No messages match.' : { inbox: list.length ? 'You’re all caught up.' : 'No messages yet. They’ll appear here when someone uses Contact us.', unread: 'Nothing unread.', starred: 'Star a message to keep it handy here.', archive: 'Archived messages are kept here.', trash: 'Trash is empty.' }[view] })); return; }
  el.replaceChildren(...r.map(x => {
    const ck = h('input', { type: 'checkbox', checked: picked.has(x.id), onchange: e => { e.target.checked ? picked.add(x.id) : picked.delete(x.id); drawList(); } }); ck.setAttribute('aria-label', 'Select message from ' + x.name);
    const row = h('div', { className: 'mrow' + (x.read ? '' : ' unread') + (x.id === cur ? ' on' : '') + (picked.has(x.id) ? ' picked' : ''), role: 'listitem' }, [h('label', { className: 'ck' }, ck), star(x),
      h('button', { type: 'button', className: 'mopen', onclick: () => open(x) }, [
        h('span', { className: 'l1' }, [x.read ? null : h('span', { className: 'vh', textContent: 'Unread. ' }), h('span', { className: 'from', textContent: x.name }), h('time', { textContent: short(x.at) })]),
        h('span', { className: 'sub', textContent: x.subject }), h('span', { className: 'snip', textContent: x.text.replace(/\s+/g, ' ').slice(0, 160) })])]);
    if (x.id === cur) row.querySelector('.mopen').setAttribute('aria-current', 'true');
    return row;
  })); el.scrollTop = top;
}
const star = x => { const b = icon('star', x.starred ? 'Remove star' : 'Star', () => patch([x], { starred: !x.starred }), 'star'); b.setAttribute('aria-pressed', String(x.starred)); return b; };
// the same few actions for one open message or a selection
function moves(xs) {
  const inTrash = xs.every(x => x.folder === 'trash'), anyRead = xs.some(x => x.read), stay = xs.every(x => x.folder === 'inbox');
  return [stay ? icon('archive', 'Archive', () => move(xs, 'archive')) : icon('inbox', 'Move to inbox', () => move(xs, 'inbox')),
    anyRead ? icon('unread', 'Mark as unread', () => { patch(xs, { read: false }); if (xs.some(x => x.id === cur)) close(); }) : icon('read', 'Mark as read', () => patch(xs, { read: true })),
    !inTrash ? icon('trash', 'Move to trash', () => move(xs, 'trash')) : C.role === 'admin' ? btn('Delete forever', () => wipe(xs), 'danger') : null].filter(Boolean);
}

// ---------------------------------------------------------------- the message
function open(x) { cur = x.id; form = ''; if (!x.read) patch([x], { read: true }); else drawList(); drawPane(); $('mailPane').scrollTop = 0; if (innerWidth <= 1000) { scrollTo(0, 0); $('mailPane').querySelector('.mback').focus({ preventScroll: true }); } }
function close() { cur = null; form = ''; drawList(); drawPane(); }

function drawPane() {
  const el = $('mailPane'), x = current(); if (!el) return; paneKey = keyOf(x); $('mail').classList.toggle('reading', !!x);
  if (!x) { el.replaceChildren(h('div', { className: 'mnone' }, [svg('unread'), h('p', { textContent: 'Select a message to read it' })])); return; }
  const tel = x.phone.replace(/[^\d+]/g, ''), log = h('div', { className: 'notes' });
  el.replaceChildren(
    h('div', { className: 'mtools' }, [icon('back', 'Back to the list', close, 'mback'), ...moves([x]), h('span', { className: 'sp' }), star(x)]),
    h('div', { className: 'mbody' }, [
      h('h2', { textContent: x.subject }),
      h('div', { className: 'mfrom' }, [h('span', { className: 'ava', textContent: (x.name.trim()[0] || '?').toUpperCase() }),
        h('div', { className: 'who' }, [h('b', { textContent: x.name }), h('a', { href: 'mailto:' + encodeURIComponent(x.email).replace('%40', '@'), textContent: x.email }), x.phone ? (tel ? h('a', { href: 'tel:' + tel, textContent: x.phone }) : h('span', { textContent: x.phone })) : h('span', { className: 'meta', textContent: 'No phone number given' })]),
        h('time', { className: 'meta', textContent: full(x.at) })]),
      h('p', { className: 'mtext', textContent: x.text }),
      form ? composer(x) : h('div', { className: 'actions' }, [btn('Reply', () => compose('reply'), 'primary', 'reply'), btn('Forward', () => compose('forward'), '', 'forward'), btn('Add note', () => compose('note'), '', 'note')]),
      log]));
  loadLog(x).then(rows => { if (!rows.length) return; log.replaceChildren(h('h3', { textContent: 'Team notes and replies' }), ...rows.map(l => h('div', { className: 'notei' }, [h('div', { className: 'meta', textContent: `${KIND[l.kind] || l.kind}${l.to ? ' to ' + l.to : ''} · ${l.by} · ${full(l.at)}` }), l.text ? h('div', { className: 'ltext', textContent: l.text }) : null]))); })
    .catch(() => log.replaceChildren(h('div', { className: 'meta', textContent: 'Couldn’t load the team’s notes.' })));
}
const compose = kind => { form = kind; drawPane(); const f = $('mailPane').querySelector('[data-first]'); if (f) f.focus(); };

const need = el => { el.focus(); el.setAttribute('aria-invalid', 'true'); el.addEventListener('input', () => el.removeAttribute('aria-invalid'), { once: true }); };
function composer(x) {
  const key = x.id + form, kind = form, t = h('textarea', { className: 'note', rows: kind === 'note' ? 3 : 7, maxLength: 1000, value: drafts.get(key) || '', placeholder: { reply: 'Write your reply', forward: 'Message for them (optional)', note: 'Only your team sees this' }[kind] });
  t.setAttribute('aria-label', { reply: 'Your reply', forward: 'Message', note: 'Note' }[kind]); t.oninput = () => drafts.set(key, t.value);
  const to = kind === 'forward' ? h('input', { type: 'email', className: 'search', placeholder: 'Teammate’s email', autocomplete: 'off' }) : null;
  if (to) { to.setAttribute('aria-label', 'Teammate’s email'); to.setAttribute('list', 'mailTeam'); to.dataset.first = ''; } else t.dataset.first = '';
  const team = to ? h('datalist', { id: 'mailTeam' }, [...new Set((C.team ? C.team() : []).map(e => e.toLowerCase()))].map(e => h('option', { value: e }))) : null;
  const cancel = btn('Cancel', () => { form = ''; drawPane(); });
  const finish = () => { drafts.delete(key); form = ''; drawPane(); };
  if (kind === 'note') return h('div', { className: 'fform' }, [h('h4', { textContent: 'Add a note' }), t, h('div', { className: 'actions' }, [btn('Save note', e => { const text = t.value.trim(); if (!text) return need(t); act(e.currentTarget, async () => { await addLog(x, { kind: 'note', text, to: '' }); finish(); }); }, 'primary'), cancel])]);
  const send = gmail => e => {
    const text = t.value.trim(), addr = to ? to.value.trim().toLowerCase() : x.email;
    if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return need(to); if (!to && !text) return need(t);
    const quote = x.text.length > 1200 ? x.text.slice(0, 1200) + '…' : x.text;
    const subject = (to ? 'Fwd: ' : /^re:/i.test(x.subject) ? '' : 'Re: ') + x.subject;
    const body = to ? `${text ? text + '\n\n' : ''}---------- Forwarded message ----------\nFrom: ${x.name} <${x.email}>${x.phone ? '\nPhone: ' + x.phone : ''}\nDate: ${full(x.at)}\nSubject: ${x.subject}\n\n${quote}` : `${text}\n\n${SIGN}\n\nOn ${full(x.at)}, ${x.name} wrote:\n${quote.replace(/^/gm, '> ')}`;
    const tab = gmail && !C.demo ? window.open('about:blank', '_blank') : null;   // opened now, or the browser blocks it after saving
    act(e.currentTarget, async () => {
      let ok = false; try { await addLog(x, { kind, text, to: addr }); ok = true; } finally { if (!ok && tab) tab.close(); }
      finish(); if (C.demo) { toast('With real messages, this opens your email, ready to send.'); return; }
      const q = `${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (gmail) { const go = `https://mail.google.com/mail/?authuser=${encodeURIComponent(MAILBOX)}&view=cm&fs=1&to=${encodeURIComponent(addr)}&su=${q}`; if (tab) { tab.opener = null; tab.location.replace(go); } else location.href = go; }
      else location.href = `mailto:${encodeURIComponent(addr).replace('%40', '@')}?subject=${q}`;
    });
  };
  return h('div', { className: 'fform' }, [h('h4', { textContent: to ? 'Forward this message' : 'Reply to ' + x.name }), h('div', { className: 'mfromline' }, [h('span', { textContent: 'From' }), h('b', { textContent: MAILBOX })]), to, team, t,
    h('div', { className: 'hint', textContent: 'This keeps a copy here, then opens Gmail as ' + MAILBOX + ' with everything filled in' + (to ? '' : ', including your signature') + '. Press send there. Another mail app uses whichever address it’s set up with.' }),
    h('div', { className: 'actions' }, [btn('Open in Gmail', send(true), 'primary'), btn('Other mail app', send(false)), cancel])]);
}

// ---------------------------------------------------------------- saving
async function act(b, fn) { b.disabled = true; try { await fn(); } catch (e) { toast('That didn’t save: ' + (e.message || e.code)); } b.disabled = false; }
// shown at once, and put back if Firebase refuses
async function patch(xs, up) {
  const was = xs.map(x => [x.id, Object.fromEntries(Object.keys(up).map(k => [k, x[k]]))]);
  xs.forEach(x => Object.assign(x, up)); refresh();
  if (C.demo) return true;
  try { const { fs, store } = C.fb, b = fs.writeBatch(store); xs.slice(0, 450).forEach(x => b.update(fs.doc(store, 'messages', x.id), up)); await b.commit(); return true; }
  catch (e) { for (const [id, o] of was) { const x = list.find(y => y.id === id); if (x) Object.assign(x, o); } refresh(); toast('That didn’t save: ' + (e.message || e.code)); return false; }
}
async function move(xs, folder) {
  const was = xs.map(x => [x.id, x.folder]), n = xs.length; if (xs.some(x => x.id === cur)) { cur = null; form = ''; drawPane(); } picked.clear();
  if (!await patch(xs, { folder })) return;
  toast(`${n === 1 ? 'Message' : n + ' messages'} ${{ archive: 'archived', inbox: 'moved to the inbox', trash: 'moved to trash' }[folder]}`, 'Undo', () => { for (const f of new Set(was.map(w => w[1]))) patch(list.filter(x => was.some(w => w[0] === x.id && w[1] === f)), { folder: f }); });
}
async function wipe(xs) {
  if (!confirm(`Delete ${xs.length === 1 ? 'this message' : xs.length + ' messages'} forever, with any notes? This can’t be undone.`)) return;
  try {
    if (!C.demo) for (const x of xs) {
      const { fs, store } = C.fb, ref = fs.doc(store, 'messages', x.id), old = await fs.getDocs(fs.collection(ref, 'log')), b = fs.writeBatch(store);
      old.docs.slice(0, 400).forEach(d => b.delete(d.ref)); b.delete(ref); await b.commit();
    }
    list = list.filter(x => !xs.some(y => y.id === x.id)); picked.clear(); refresh(); drawPane();
  } catch (e) { toast('That didn’t delete: ' + (e.message || e.code)); }
}
async function loadLog(x) {
  if (logs.has(x.id) || C.demo) return logs.get(x.id) || [];
  const { fs, store } = C.fb, s = await fs.getDocs(fs.query(fs.collection(fs.doc(store, 'messages', x.id), 'log'), fs.orderBy('at', 'asc'), fs.limit(200)));
  logs.set(x.id, s.docs.map(d => ({ ...d.data(), at: ms(d.data().at) }))); return logs.get(x.id);
}
async function addLog(x, e) {
  const row = { by: C.me, kind: e.kind, text: e.text, to: e.to };
  await loadLog(x).catch(() => {});
  if (!C.demo) { const { fs, store } = C.fb; await fs.addDoc(fs.collection(fs.doc(store, 'messages', x.id), 'log'), { ...row, at: fs.serverTimestamp() }); }
  logs.set(x.id, [...(logs.get(x.id) || []), { ...row, at: Date.now() }]);
}

function sample() {
  const now = Date.now(), H = 36e5, m = (id, n, subject, text, ago, more = {}) => ({ id, name: 'Sample Player ' + n, email: `player.${n.toLowerCase()}@example.com`, phone: '', subject, text, read: false, starred: false, folder: 'inbox', at: now - ago * H, ...more });
  return [
    m('m1', 'E', 'Playing with my mother in another state', 'Hello! My mother and I live far apart and would love to play together on Sundays.\n\nCan we keep the same table every week, or do I send her a new link each time?\n\nThank you.', .4, { phone: '(555) 010-0142' }),
    m('m2', 'F', 'Mahjong club of 24 people', 'We run a club at our community center and would like to try Rummy Rules with the group. Do you have anything for larger groups?', 5, { starred: true, phone: '(555) 010-0177' }),
    m('m3', 'G', 'Can I use a screenshot in our newsletter?', 'I write a small neighborhood newsletter and would like to mention your game with one picture. Is that all right?', 28, { read: true }),
    m('m4', 'H', 'The link didn’t open on my tablet', 'The link opened on my phone but not on my older tablet. What do I need?', 75, { read: true }),
    m('m5', 'J', 'Thank you', 'Just wanted to say the tiles are lovely.', 200, { read: true, folder: 'archive' }),
  ];
}
