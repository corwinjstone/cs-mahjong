// Feedback for Jade Table Studio: the notes players send from the game's menu.
//
// Firestore: feedback/{id}   name, email, text (200 characters at most), status new|reviewed, at, doneBy, doneAt
// The game can only add a note. Staff read them and mark them reviewed; admins can also delete one.

const $ = id => document.getElementById(id);
const h = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null && k !== false) e.append(k); return e; };
const ms = v => v && v.toMillis ? v.toMillis() : v || 0;
const when = t => t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–';

let C = null, list = [], filter = 'new', query = '', blocked = false;

export async function initFeedback(ctx) {
  C = ctx; blocked = false;
  if (C.demo) { if (!list.length) list = sample(); }
  else {
    const { fs, store } = C.fb;
    try {
      const snap = await fs.getDocs(fs.query(fs.collection(store, 'feedback'), fs.orderBy('at', 'desc'), fs.limit(500)));
      list = snap.docs.map(d => { const x = d.data(); return { id: d.id, name: x.name || '', email: x.email || '', text: x.text || '', status: x.status || 'new', at: ms(x.at), doneBy: x.doneBy || '', doneAt: ms(x.doneAt) }; });
    } catch (e) { list = []; if (/permission/i.test(e.code + ' ' + e.message)) blocked = true; else throw e; }
  }
  render();
}

function badge() { const n = list.filter(x => x.status === 'new').length, b = $('feedNew'); b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); }

function render() {
  const root = $('feedbackView'); badge(); root.replaceChildren();
  if (blocked) { root.append(setup()); return; }
  const search = h('input', { type: 'search', placeholder: 'Search name, email or comment', value: query, className: 'search', ariaLabel: 'Search feedback' });
  search.oninput = () => { query = search.value.trim().toLowerCase(); draw(); };
  const chips = h('div', { className: 'seg', role: 'group', ariaLabel: 'Filter feedback' }, [['new', 'New'], ['reviewed', 'Reviewed'], ['all', 'All']].map(([v, l]) => {
    const b = h('button', { textContent: l, type: 'button' }); b.setAttribute('aria-pressed', String(filter === v));
    b.onclick = () => { filter = v; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === b)); draw(); }; return b;
  }));
  root.append(h('div', { className: 'grid' }, h('div', { className: 'card w12' }, [
    h('h3', { textContent: 'Feedback from players' }), h('div', { className: 'hint', textContent: 'Sent from Feedback in the game’s menu, newest first' }),
    h('div', { className: 'toolbar' }, [search, chips]), h('div', { className: 'feeds', id: 'feeds' }),
  ])));
  draw();
}

function draw() {
  const el = $('feeds'); if (!el) return;
  const rows = list.filter(x => (filter === 'all' || x.status === filter) && (!query || (x.name + ' ' + x.email + ' ' + x.text).toLowerCase().includes(query)));
  if (!rows.length) { el.replaceChildren(h('div', { className: 'empty', textContent: !list.length ? 'No feedback yet.' : query ? 'No feedback matches.' : filter === 'new' ? 'Nothing new. Everything has been reviewed.' : 'Nothing here yet.' })); return; }
  el.replaceChildren(...rows.map(x => {
    const isNew = x.status === 'new';
    const mark = h('button', { className: 'btn', type: 'button', textContent: isNew ? 'Mark reviewed' : 'Mark as new' });
    mark.onclick = () => act(mark, async () => {
      const up = isNew ? { status: 'reviewed', doneBy: C.me, doneAt: Date.now() } : { status: 'new', doneBy: '', doneAt: 0 };
      if (!C.demo) { const { fs, store } = C.fb; await fs.updateDoc(fs.doc(store, 'feedback', x.id), { ...up, doneAt: isNew ? fs.serverTimestamp() : null }); }
      Object.assign(x, up); badge(); draw();
    });
    const del = C.role === 'admin' && h('button', { className: 'btn danger', type: 'button', textContent: 'Delete' });
    if (del) del.onclick = () => { if (!confirm(`Delete this note from ${x.name}? This can't be undone.`)) return; act(del, async () => {
      if (!C.demo) { const { fs, store } = C.fb; await fs.deleteDoc(fs.doc(store, 'feedback', x.id)); }
      list = list.filter(y => y !== x); badge(); draw();
    }); };
    return h('article', { className: 'feed' + (isNew ? ' new' : '') }, [
      h('div', { className: 'top' }, [h('b', { textContent: x.name }), h('a', { href: 'mailto:' + encodeURIComponent(x.email).replace('%40', '@'), textContent: x.email }), h('span', { className: 'meta', textContent: when(x.at) })]),
      h('p', { textContent: x.text }),
      h('div', { className: 'actions' }, [h('span', { className: 'pill ' + (isNew ? 'warn' : 'good'), textContent: isNew ? 'New' : 'Reviewed' }), mark, del, !isNew && x.doneBy ? h('span', { className: 'meta', textContent: `by ${x.doneBy}, ${when(x.doneAt)}` }) : null]),
    ]);
  }));
}
async function act(btn, fn) { btn.disabled = true; try { await fn(); } catch (e) { btn.disabled = false; alert('That didn’t save: ' + (e.message || e.code)); } }

// Firebase hasn't been told about feedback yet: the owner copies the new rules once
function setup() {
  const copy = h('button', { className: 'btn primary', type: 'button', textContent: 'Copy rules' });
  copy.onclick = () => navigator.clipboard.writeText(C.rules()).then(() => { copy.textContent = 'Copied'; });
  const again = h('button', { className: 'btn', type: 'button', textContent: 'Try again' });
  again.onclick = () => initFeedback(C);
  const link = h('a', { href: 'https://console.firebase.google.com/project/cs-mahjong/firestore/rules', target: '_blank', rel: 'noopener', textContent: 'Firestore rules for cs-mahjong', style: 'color:var(--gold)' });
  return h('div', { className: 'grid' }, h('div', { className: 'card w12' }, [h('h3', { textContent: 'One step to switch on feedback' }),
    h('p', { textContent: C.role === 'admin' ? 'Firebase needs the updated rules before players can send feedback and your team can read it.' : 'Feedback isn’t switched on yet. Ask the owner to open this page and follow the steps.' }),
    C.role === 'admin' ? h('ol', {}, [h('li', { textContent: 'Press Copy rules.' }), h('li', {}, ['Open the ', link, ', select everything in the box, and paste over it.']), h('li', { textContent: 'Press Publish, wait a few seconds, then come back and press Try again.' })]) : null,
    h('div', { className: 'row' }, [C.role === 'admin' ? copy : null, again])]));
}

function sample() {
  const now = Date.now(), H = 36e5;
  return [
    { id: 'f1', name: 'Sample Player A', email: 'player.a@example.com', text: 'Love the café room. Could the hand coach explain why it suggests a hand?', status: 'new', at: now - 2 * H },
    { id: 'f2', name: 'Sample Player B', email: 'player.b@example.com', text: 'On my phone the discard pile is hard to read when the wall gets low.', status: 'new', at: now - 20 * H },
    { id: 'f3', name: 'Sample Player C', email: 'player.c@example.com', text: 'Please add a slower pace option for the House Players.', status: 'reviewed', at: now - 70 * H, doneBy: 'support@jadetable.example', doneAt: now - 50 * H },
  ];
}
