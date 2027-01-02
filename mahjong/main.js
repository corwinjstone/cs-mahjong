// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// main.js — screens, input, and the shared table. A table is one JSON document (see game.js):
// online it lives in the artifact database at tables/<CODE>; in practice mode it lives in memory.
import * as G from './game.js';
import * as AMH from './american.js';
import { faceCanvas } from './tiles.js';
import * as PR from './progress.js';
import * as JR from './journey.js';

const $ = id => document.getElementById(id);
const clone = o => JSON.parse(JSON.stringify(o));
const store = {
  get(k) { try { return localStorage.getItem('mj.' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('mj.' + k, v); } catch (e) { /* private mode */ } },
};
function h(tag, props, ...kids) {
  const el = Object.assign(document.createElement(tag), props || {});
  for (const k of kids) el.append(k);
  return el;
}
let toastTimer = 0;
// every message goes to the top bar, never over the table: a passing note shows there for a few seconds, then
// the bar goes back to saying whose turn it is
let topWords = [], topNote = '';
function showTop() {
  const el = document.getElementById('topMsg'); if (!el) return;
  el.classList.toggle('note', !!topNote);
  if (topNote) el.textContent = topNote; else el.replaceChildren(...topWords.flatMap((e, i) => (i ? [' ', e] : [e])));
}
function toast(msg) {
  topNote = msg; showTop();
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { topNote = ''; showTop(); }, 4200);
}

// ---------- 3D stage ----------
const sc = await import('./scene.js').catch(() => null);
let stage = null;
// 2D or 3D: the 2D view looks straight down on the table, with your hand big in the rack at the bottom
// 2D is suspended for now: the switch is hidden and every device plays in 3D. Set VIEW_2D to true to bring it back.
const VIEW_2D = false;
var view2d = VIEW_2D && store.get('view') === '2d';
if (sc) { try { stage = new sc.Stage($('stage')); } catch (e) { stage = null; } }
if (!stage) toast('The 3D table could not start in this browser.');

let myOrder = [];
var callLog = [], logSeen = 0, logKeys = new Set();
var NET = 'claude';
var sendPiece = null;  // sends one piece of a picture or video with it
var revive = null;    // drops a stalled live connection and opens a new one (website only)
var sendNote = null;   // sends feedback to the studio's dashboard; set once the website is connected to Firebase
var STATS = null;   // play statistics for the dashboard, website only (stats.js)
var whoOpen = new Set(), whoTimers = {};   // 'claude' inside Claude; 'firebase' on the public website
var AV = { room: null, roomName: '', joining: false, stream: null, cam: false, mic: false, seat: -1, st: null,
  frames: {}, lastFrame: {}, talkUntil: {}, avEls: {}, ctl: null, vTimer: 0, actx: null, pctx: null, proc: null, next: {}, hang: 0 };
const heardCalls = new Set(); let heardHand = '', heardMax = -1;
let db = null, canWrite = true, table = null, sel = null, chSel = [], lastCall = -1, lastN = -1, nAt = 0, pendingCode = null;
let uid = store.get('uid') || 'p' + Math.random().toString(36).slice(2, 10);
store.set('uid', uid);

const demo = (() => {
  for (let tries = 0; tries < 6; tries++) {
    const st = G.newTable('DEMO', '');
    for (let i = 0; i < 4; i++) st.seats[i] = { uid: 'b' + i, name: '', bot: true };
    G.startHand(st);
    for (let i = 0; i < 80 && st.phase !== 'over'; i++) {
      if (st.phase === 'play') { if (st.turn === 0 && st.discards[0].length >= 5) break; G.act(st, st.turn, G.botTurn(st, st.turn)); }
      else G.resolveClaims(st, G.botClaim);
    }
    if (st.phase !== 'over') return st;
  }
  return null;
})();

// ---------- the table document ----------
function merge(d, o) {
  for (const k in o) {
    if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) && d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) merge(d[k], o[k]);
    else d[k] = o[k];
  }
}
const writeErr = () => toast('That did not save. Check your connection and that you may contribute to this page.');

function closeTable() {
  document.body.classList.remove('won');
  if (typeof closeCard === 'function') { cardOpen = false; $('lastCard').hidden = true; syncPlayView(); }
  if (table && table.unsub) table.unsub();
  table = null; sel = null;
}
function openTable(ref, initial) {
  closeTable();
  const t = (table = { ref, state: initial || null, local: !ref, q: Promise.resolve(), unsub: null });
  lastCall = initial && initial.call ? initial.call.n : -1; lastN = -1;
  if (ref) {
    const slow = setTimeout(() => { if (table === t && !t.state) toast('Still trying to reach that table…'); }, 10000);
    t.unsub = ref.onSnapshot(snap => {
      if (table !== t) return;
      if (!snap.exists) {
        if (!snap.metadata.fromCache && !t.state) { clearTimeout(slow); toast('There is no table with that code.'); closeTable(); render(); }
        return;
      }
      clearTimeout(slow);
      t.heard = performance.now();
      const d = snap.data();
      if ((d.n || 0) >= (t.feedN || 0)) { t.feedN = d.n || 0; if (t.feedN >= (t.seenN || 0)) t.feedBad = false; }
      if (t.state && (d.n || 0) < (t.state.n || 0)) return; // an older copy than the move we just made
      if (!t.state && d.call) lastCall = d.call.n;
      t.state = keepNotes(d, t.state);
      store.set('code', d.code || '');
      render();
    }, () => { clearTimeout(slow); if (table === t) toast('Lost the connection to this table. Reload the game, then join again with the table code.'); });
  }
  render();
}
// ---------- catching up when the live feed goes quiet ----------
// A phone that sat in the lobby with its screen dimmed, or that left the game to send the invite, can take 20 or
// 30 seconds to reconnect its live feed, so the deal (or a move) seems never to arrive. While waiting in the lobby
// the game asks the database directly every second or so, during play whenever nothing has arrived for 4 seconds
// on someone else's turn, and at once whenever the game comes back to the screen or the network returns.
// A phone whose feed has stalled is found out when the direct question brings a newer table than the feed did: its
// connection is then opened afresh, and until the feed is back the table is asked for about once a second.
let catchingUp = false, revivedAt = -1e9;
function reviveFeed(t, why) {
  if (!revive || t.local || t.saving || performance.now() - revivedAt < 15000) return;
  revivedAt = performance.now(); lagNote({ what: 'feed', why }); revive().catch(() => {});
}
async function catchUp(force) {
  const t = table, st = t && t.state;
  if (!t || t.local || !t.ref || !st || catchingUp || document.hidden) return;
  const quiet = performance.now() - (t.heard || 0);
  const me = mySeat(st);
  const waiting = st.phase === 'lobby' || t.feedBad ? quiet > 1200 : st.phase === 'over' ? quiet > 4000 : (quiet > 3500 && !(st.phase === 'play' && st.turn === me));
  if (!force && !waiting) return;
  catchingUp = true; const savesThen = t.saves || 0, saving = t.saving;
  try {
    const snap = await (t.ref.fetch || t.ref.get)();
    if (table !== t || !snap || !snap.exists) return;
    t.heard = performance.now();
    const d = snap.data();
    // newer than anything the feed brought, and the feed still hasn't brought it a moment later: the feed has stalled
    if (revive && (d.n || 0) > (t.feedN || 0)) { t.seenN = Math.max(t.seenN || 0, d.n || 0); setTimeout(() => { if (table === t && (t.feedN || 0) < t.seenN) { t.feedBad = true; reviveFeed(t, 'quiet'); } }, 1500); }
    // this phone is ahead of the table with nothing left to send: its last move never arrived, so show the real table
    if (t.state && (d.n || 0) < (t.state.n || 0) && revive && !saving && !t.saving && savesThen === (t.saves || 0)) { t.state = d; render(); toast('Your last move didn’t go through. Please play it again.'); return; }
    if (t.state && (d.n || 0) <= (t.state.n || 0) && d.phase === t.state.phase && JSON.stringify(d.seats) === JSON.stringify(t.state.seats) && d.variant === t.state.variant) return;
    if (t.state && (d.n || 0) < (t.state.n || 0)) return;
    t.state = keepNotes(d, t.state); render();
  } catch (e) { /* the live feed will bring it */ }
  finally { catchingUp = false; }
}
setInterval(() => catchUp(false), 600);
let hidAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hidAt = performance.now(); return; }
  catchUp(true); if (table && hidAt && performance.now() - hidAt > 5000) reviveFeed(table, 'came back');   // phones cut the connection of a game they put away
});
window.addEventListener('online', () => { catchUp(true); if (table) reviveFeed(table, 'network'); });
window.addEventListener('focus', () => catchUp(true));
// a same-move copy from the database can arrive without a call or Charleston note that the live room already brought:
// keep those notes until the database catches up
function keepNotes(d, old) {
  if (!old || (d.n || 0) !== (old.n || 0)) return d;
  let out = null;
  const keep = (f, ok) => { const o = old[f] || {}; for (const s in o) if (ok(o[s]) && !(d[f] && d[f][s])) { out = out || clone(d); out[f] = out[f] || {}; out[f][s] = o[s]; } };
  keep('claims', c => c && c.n === d.n);
  if (d.ch) { keep('chp', p => p && p.k === chKey(d)); keep('chv', v => v && v.k === chKey(d)); }
  return out || d;
}
// replace the whole table (a move by whoever's turn it is, or the host settling calls)
function commit(fn) {
  const t = table;
  if (!t || !t.state) return;
  const d = clone(t.state), base = t.state.n || 0;
  if (fn(d) === false) return;
  t.state = d; render();
  if (!t.ref) return;
  fastSend({ k: 's', d });
  // on the website the move is re-applied to the table as the database has it, so a call or move someone else
  // saved a moment ago is never written over; Claude's database has no transactions, so there it is saved as is
  if (t.ref.tx) queueSave(t, () => sendMove(t, base, fn));
  else t.q = t.q.then(() => t.ref.set(d)).catch(writeErr);
}
// Every move is sent until the table has it. A weak signal can lose a request or leave it hanging, and before this a
// lost move showed as played on this phone while everyone else went on waiting for it.
const inTime = (p, ms) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(Object.assign(new Error('no answer'), { code: 'slow' })), ms))]);
const pause = ms => new Promise(r => setTimeout(r, ms));
let lagN = 0;
function lagNote(d) { if (STATS && STATS.log && lagN++ < 12) try { STATS.log('lag', d); } catch (e) { /* only for the dashboard */ } }
function queueSave(t, job) { t.saving = (t.saving || 0) + 1; t.saves = (t.saves || 0) + 1; t.q = t.q.then(job).catch(writeErr).then(() => { t.saving--; }); }
async function sendMove(t, base, fn) {
  const t0 = performance.now(); let why = '';
  for (let k = 0; k < 7 && table === t; k++) {
    try {
      // a second try only counts if the table hasn't moved since: the first one may have arrived after all
      const saved = await inTime(t.ref.tx(k ? d => ((d.n || 0) !== base ? false : fn(d)) : fn), k ? 6000 : 4000);
      const ms = Math.round(performance.now() - t0); if (k || ms > 2500) lagNote({ what: 'save', ms, tries: k + 1, why });
      if (table !== t) return;
      if (saved) { if (t.state && (saved.n || 0) >= (t.state.n || 0)) { t.state = keepNotes(saved, t.state); render(); } return; }
      // someone else moved first, or this move had already arrived: take the table as it really is
      const snap = await (t.ref.fetch || t.ref.get)(); if (table === t && snap.exists) { t.state = keepNotes(snap.data(), t.state); render(); }
      return;
    } catch (e) {
      why = String(e.code || e.message || 'error').slice(0, 40); if (/permission/i.test(why)) break;
      if (k === 1) toast('Weak connection. Sending your move again…');
      await pause([150, 400, 900, 1500, 2500, 4000, 0][k]);
    }
  }
  if (table !== t) return;
  lagNote({ what: 'lost', ms: Math.round(performance.now() - t0), why });
  if (/exhausted/.test(why)) { toast('Online tables have reached today’s limit. Please try again tomorrow.'); return; }
  const snap = await (t.ref.fetch || t.ref.get)(); if (table === t && snap.exists) { t.state = snap.data(); render(); toast('That move didn’t go through. Please play it again.'); }
}
// an answer to a call, a seat, a Charleston note: sent the quick way first, then the sure way if that gets no answer
async function sendFields(t, base, o) {
  try { await inTime(t.ref.update(o), 2500); return; }
  catch (e) { if (!t.ref.tx || /permission/i.test(e.code || '')) throw e; lagNote({ what: 'answer', why: String(e.code || '').slice(0, 40) }); }
  await sendMove(t, base, d => { if ((d.n || 0) !== base) return false; merge(d, clone(o)); });
}
// merge a few fields (taking a seat, answering a call) so players never overwrite each other
function patch(o) {
  const t = table;
  if (!t || !t.state) return;
  const base = t.state.n || 0, d = clone(t.state); merge(d, o);
  t.state = d; render();
  if (t.ref) { fastSend({ k: 'p', n: base, o }); if (t.ref.tx) queueSave(t, () => sendFields(t, base, o)); else t.q = t.q.then(() => t.ref.update(o)).catch(writeErr); }
}

// ---------- the fast lane: inside Claude, every move also goes straight to the others at the table ----------
// The shared database can take many seconds to show one player's move to the others. Everyone at an online table
// also joins the table's live room, and each move is sent there the moment it is made. The database stays the
// record (it catches up anyone who joined late or missed a message); the room only makes moves show up at once.
const FAST = { room: null, name: '', joining: false };
function fastSend(m) {
  const t = table, r = FAST.room;
  if (!r || !t || !t.state || FAST.name !== fastName(t.state)) return;
  let out = { c: String(t.state.code), ...m };
  // a message carries at most 4 KB: a bigger table just tells the others to fetch the new move now
  if (new Blob([JSON.stringify(out)]).size > 3900) out = { c: out.c, k: 'n', n: m.k === 's' ? m.d.n : (t.state.n || 0) };
  try { r.emit('mv', out).catch(() => {}); } catch (e) { /* the database still carries it */ }
}
const fastName = st => (st && st.code ? 'mjt-' + String(st.code).toLowerCase() : '');
function fastHear(msg) {
  if (msg.sameTab) return;
  const t = table, m = msg.data;
  if (!t || !t.state || t.local || !m || typeof m !== 'object' || String(m.c) !== String(t.state.code)) return;
  // only people seated at this table (or its host) may move it
  const st = t.state, by = msg.by;
  if (!by || !(st.host === by || [0, 1, 2, 3].some(i => st.seats[i] && st.seats[i].uid === by))) return;
  if (m.k === 's' && m.d && typeof m.d === 'object' && Array.isArray(m.d.hands) && (m.d.n || 0) > (st.n || 0) && String(m.d.code) === String(st.code)) {
    t.state = m.d; render();
  } else if (m.k === 'p' && m.o && typeof m.o === 'object' && (m.n || 0) === (st.n || 0)) {
    const d = clone(st); merge(d, m.o); t.state = d; render();
  } else if (m.k === 'n' && t.ref && t.ref.get) {
    t.ref.get().then(snap => {
      if (table !== t || !snap || !snap.exists) return;
      const d = snap.data(); if ((d.n || 0) >= (t.state.n || 0)) { t.state = d; render(); }
    }).catch(() => {});
  }
}
async function fastSync() {
  const t = table, want = t && !t.local && t.state && NET === 'claude' ? fastName(t.state) : '';
  if (want === FAST.name || FAST.joining) return;
  if (FAST.room) { try { FAST.room.leave(); } catch (e) {} FAST.room = null; }
  FAST.name = want; if (!want) return;
  FAST.joining = true;
  try {
    const lobby = window.claude && window.claude.use ? await window.claude.use('room') : null;
    if (lobby && FAST.name === want) {
      const r = await lobby.join(want);
      if (FAST.name !== want) { r.leave(); return; }
      FAST.room = r;
      r.on('mv', fastHear, () => { if (FAST.room === r) { FAST.room = null; FAST.name = ''; } });
    }
  } catch (e) { FAST.name = ''; /* no live room: the database alone carries the moves */ }
  finally { FAST.joining = false; }
}
setInterval(fastSync, 1000);

const nick = () => $('nick').value.trim().slice(0, 16) || 'Player';
const mySeat = st => (table.local ? 0 : [0, 1, 2, 3].find(i => st.seats[i] && st.seats[i].uid === uid) ?? -1);
const isHost = st => table.local || st.host === uid;
const nameOf = (st, s) => { const p = st.seats[s]; return p ? p.name || (p.bot ? 'House Player' : 'Player') : 'Empty'; };

// ---------- rendering ----------
let actSig = '', resSig = '', lobbySig = '';
// one part of the screen failing must never keep your turn or your calls from showing; the error is still reported
const safely = f => { try { f(); } catch (e) { setTimeout(() => { throw e; }); } };
function render() {
  const st = table && table.state;
  if (STATS) try { STATS.watchTable(st, { code: st ? curCode() : '', host: st ? isHost(st) : false, me: st ? mySeat(st) : -1 }); } catch (e) { /* stats never break the game */ }
  const inGame = !!st && st.phase !== 'lobby';
  if (inGame) { callAlert(st); preloadWinLogo(); }
  // American: as soon as the tiles are dealt, lean in to your rack so you can pick tiles for the Charleston
  if (inGame && stage && G.isAmerican(st) && st.phase === 'charleston' && mySeat(st) >= 0 && chZoomHand !== st.code + '|' + st.handNo) {
    chZoomHand = st.code + '|' + st.handNo;
    if (stage.focused) stage.unfocus();
    stage.setZoom(1);
  }
  renderVersion(st || null);
  $('viewTog').hidden = !VIEW_2D || !stage || !inGame;
  if (!!table !== $('intro').hidden) { $('home').hidden = !!table; $('intro').hidden = !!table; if (!table) playLogo(); }
  $('lobby').hidden = !(st && st.phase === 'lobby');
  $('leaveBtn').hidden = !table || !!(st && st.phase === 'lobby');   // on the start screen you're already setting up a new game
  $('wallChip').hidden = !inGame; if (inGame) { { const n = String(st.wall.length); const b = h('b', { textContent: n }); b.dataset.len = n.length; $('wallChip').replaceChildren(b); } $('wallChip').setAttribute('aria-label', st.wall.length + ' tiles left in the wall'); }
  if (!inGame) {
    if (stage && demo) { stage.setFlat(false); stage.show(sc.layoutState(demo, 0, null, false), []); }
    for (let v = 0; v < 4; v++) $('who' + v).hidden = true;
    $('actions').replaceChildren(); topWords = []; showTop(); actSig = ''; $('result').hidden = true; resSig = ''; endReview();
    if (st) renderLobby(st);
    return;
  }
  const me = mySeat(st), view = me >= 0 ? me : st.active[0];
  if (sel != null && !(me >= 0 && st.hands[me].includes(sel))) sel = null;
  if (me >= 0) syncOrder(st.hands[me]); else myOrder = [];
  if (st.phase !== 'charleston') chSel = []; else chSel = chSel.filter(id => me >= 0 && st.hands[me].includes(id));
  if (stage) safely(() => { stage.setFlat(view2d); stage.show(sc.layoutState(st, view, st.phase === 'charleston' ? chSel : sel, me < 0, myOrder, view2d), me >= 0 && st.phase !== 'over' ? st.hands[me] : []); });
  if (st.call && (st.call.type === 'win' || st.call.type === 'draw') && st.call.n !== lastCall && st.phase === 'over') { const hold = st.call.type === 'win' ? WIN_TOUR : DRAW_HOLD; tourUntil = performance.now() + hold; setTimeout(render, hold + 50); }
  syncRotate(st); maybeTut(st, me);
  if (!$('log').hidden && logTab === 'scores') renderScores();
  for (const part of [() => avSync(st, me), () => renderWho(st, view, me), () => renderCoach(st, me), () => renderDock(me), () => renderActions(st, me), () => renderRack(st, me), () => renderResult(st, me), () => renderReview(st, me), () => renderChance(st, me)]) safely(part);
  if (cardOpen && cardSig && !cardSig.startsWith(st.n + '|') && !(me >= 0 && G.claimOptions(st, me))) closeCard();
  renderCard(st);
  syncPlayView();
  // each call is announced (callout, sound, camera flight) once. A copy of the table that arrives late, or a
  // move that is undone and redone while devices agree on it, can bring the same call back several times; it
  // is never played again, and a call older than the newest one already shown is never played at all
  if (st.call && st.call.n !== lastCall) {
    lastCall = st.call.n;
    const key = st.code + '|' + st.handNo + '|' + st.call.n + '|' + st.call.type + '|' + st.call.seat;
    const hk = st.code + '|' + st.handNo;
    if (!heardCalls.has(key) && !(hk === heardHand && st.call.n < heardMax)) {
      heardCalls.add(key); if (heardCalls.size > 400) heardCalls.clear();
      if (hk !== heardHand) { heardHand = hk; heardMax = -1; }
      heardMax = Math.max(heardMax, st.call.n);
      announce(st);
    }
  }
  seedLog(st);
  if (st.n !== lastN) { lastN = st.n; nAt = performance.now(); }
}

// your own arrangement of your hand: kept on this device only
function syncOrder(hand) {
  const have = new Set(hand);
  const kept = myOrder.filter(id => have.has(id));
  const fresh = hand.filter(id => !kept.includes(id)).sort((a, b) => G.kindOf(a) - G.kindOf(b) || a - b);
  myOrder = kept.length ? [...kept, ...fresh] : fresh;
}
function sortHand() { myOrder = []; render(); }

// The discard card: the last discarded tile shown large. While you may claim it, it opens by itself
// with the calls you can make; tap the tile on the table (or the middle of the table, or press L) to open it any time.
let cardOpen = false, cardSig = '', cardTimer = 0, cardManual = false, cardShownAt = 0, cardClaimable = false;
function openCard() {
  const st = table && table.state;
  if (!st || st.phase === 'lobby' || !st.last) { toast('Nothing has been discarded yet.'); return; }
  cardOpen = true; cardManual = true; cardSig = ''; renderCard(st); syncPlayView();
}
function closeCard() { cardOpen = false; cardManual = false; cardSig = ''; clearTimeout(cardTimer); $('lastCard').hidden = true; syncPlayView(); }
function whyNot(st, me) {
  const k = G.kindOf(st.last.tile), have = st.hands[me].filter(id => G.kindOf(id) === k).length;
  if (st.last.seat === me) return 'This is your own discard.';
  if (st.phase !== 'claim') return 'Claims close as soon as the next player draws, so this tile can no longer be taken.';
  if (G.isAmerican(st)) {
    if (k === 42) return 'A discarded joker can’t be called.';
    const j = st.hands[me].filter(id => G.kindOf(id) === 42).length;
    return `To expose a group you need at least two more ${G.kindName(k)} or jokers; you have ${have + j}. It doesn’t complete a hand on the card either.`;
  }
  if (G.isRummy(st)) return k === 42 ? 'You have nothing this joker could finish.' : `It doesn’t finish a ${k < 27 ? 'run, ' : ''}Pong, Kong or Quint with the tiles and jokers you hold, or a winning hand.`;
  const bits = [];
  bits.push(have >= 2 ? '' : `A pung needs two ${G.kindName(k)} in your hand; you have ${have}.`);
  if (k < 27) bits.push(G.nextSeat(st, st.last.seat) === me ? 'No chow fits: you need the two neighbouring tiles of this suit.' : 'Chow is only allowed from the player before you.');
  bits.push('It doesn’t complete a winning hand.');
  return bits.filter(Boolean).join(' ');
}
function renderCard(st) {
  const card = $('lastCard');
  if (!st || !st.last || st.phase === 'lobby') { card.hidden = true; return; }
  const me = mySeat(st), o = me >= 0 ? G.claimOptions(st, me) : null;
  const answered = me >= 0 && st.claims && st.claims[me] && st.claims[me].n === st.n ? st.claims[me].type : null;
  // The card has two uses, kept strictly apart:
  //  1. your chance to claim: it opens by itself while the discard can be claimed and you haven't answered,
  //     and it closes the moment you answer or the chance passes; it never shows a "waiting" state
  //  2. a quick look you asked for (tap the last discard or the middle of the table): it closes by itself after 4 s
  const claimable = !!o && !answered && st.phase === 'claim';
  // while the call is yours to answer the card is always up: nothing but your answer, or the chance passing, closes it
  if (claimable) { cardOpen = true; cardManual = false; }
  if (!claimable && cardOpen && !cardManual) { closeCard(); return; }
  if (!cardOpen) { card.hidden = true; return; }
  const sig = [st.n, st.phase, me, claimable, cardManual].join('|');
  if (sig === cardSig) return;
  cardSig = sig;
  const { tile, seat } = st.last, k = G.kindOf(tile);
  const still = st.discards[seat][st.discards[seat].length - 1] === tile;
  const taker = still ? null : st.active.find(s => st.melds[s].some(m => m.tiles.includes(tile)) || (st.phase === 'over' && st.winner === s));
  const kids = [faceCanvas(k),
    h('div', { className: 'nm', textContent: G.kindName(k) }),
    h('div', { className: 'by', textContent: 'Discarded by ' + nameOf(st, seat) + (taker != null ? ' · taken by ' + nameOf(st, taker) : '') })];
  clearTimeout(cardTimer);
  if (claimable) {
    const call = (type, tiles) => () => { closeCard(); patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } }); };
    const row = h('div', { className: 'calls' });
    if (o.win) row.append(btn('Mahjong', 'hot', call('win')));
    if (o.quint) row.append(btn('Quint', 'go', call('quint')));
    if (o.kong) row.append(btn('Kong', 'go', call('kong')));
    if (o.pung) row.append(btn('Pung', 'go', call('pung')));
    if (o.sets) setButtons(row, o.sets, s => call(s.type, heldOf(s))(), [btn('Pass', '', call('pass'))], k === 42);
    for (const p of o.chows) {
      const ranks = [...p.map(G.kindOf), k].sort((a, b) => a - b).map(x => (x % 9) + 1).join('-');
      row.append(btn('Chow ' + ranks, 'go', call('chow', p)));
    }
    if (!o.sets) row.append(btn('Pass', '', call('pass')));
    // tapping anywhere on the card but Pass takes the tile with the best call (Mahjong, then Quint, Kong, Pung, or
    // the only Chow); with a choice of Chows only, the buttons decide
    const best = o.win ? ['win', 'Mahjong'] : o.quint ? ['quint', 'Quint'] : o.kong ? ['kong', 'Kong'] : o.pung ? ['pung', 'Pung'] : o.chows.length === 1 ? ['chow', 'Chow'] : o.sets && o.sets.length === 1 ? [o.sets[0].type, setWord(st, o.sets[0].type)] : null;
    cardTake = best ? call(best[0], best[0] === 'win' ? undefined : best[0] === 'chow' && !o.sets ? o.chows[0] : o.sets ? heldOf(o.sets[0]) : undefined) : null;
    kids.push(row, h('div', { className: 'by' }, best ? 'Tap the tile to take it for ' + (best[0] === 'win' || best[0] === 'news' ? '' : 'a ') + best[1] + ' · ' : '', 'Time to call: ', h('span', { className: 't', id: 'count2', textContent: '' })));
  } else {
    if (me >= 0 && st.phase !== 'over' && !answered) kids.push(h('div', { className: 'why', textContent: whyNot(st, me) }));
    cardTimer = setTimeout(closeCard, 4000);
  }
  if (!claimable) cardTake = null;
  card.replaceChildren(...kids);
  card.classList.toggle('takes', !!cardTake); card.classList.toggle('mine', claimable);
  card.setAttribute('role', cardTake ? 'button' : 'dialog');
  card.hidden = false; cardShownAt = Date.now(); cardClaimable = claimable;
}
// watchdog: whatever happens, a card that isn't offering you a claim right now is gone within 5 seconds,
// and a claim card goes the moment the claim is no longer yours to make
setInterval(() => {
  const card = $('lastCard'); if (card.hidden) return;
  const st = table && table.state, me = st ? mySeat(st) : -1;
  const still = !!(st && st.phase === 'claim' && me >= 0 && G.claimOptions(st, me) && !(st.claims && st.claims[me] && st.claims[me].n === st.n));
  if ((cardClaimable && !still) || (!still && Date.now() - cardShownAt > 5000)) closeCard();
}, 500);
var cardTake = null;
$('lastCard').addEventListener('click', e => {
  if (e.target.closest('button')) return;
  const st = table && table.state, me = st ? mySeat(st) : -1;
  if (st && me >= 0 && G.claimOptions(st, me) && !(st.claims && st.claims[me] && st.claims[me].n === st.n)) { if (cardTake) { const f = cardTake; cardTake = null; f(); } }
  else closeCard();
});

var chanceTake = null;
$('chance').addEventListener('click', e => { if (e.target.closest('button') || !chanceTake) return; const f = chanceTake; chanceTake = null; f(); });
// your own big moment: the tile you drew wins, or completes a kong. Shown large in the centre.
let chanceSig = '', chanceDismissed = -1, chanceNo = new Set();   // chanceNo (Rummy Rules): offers you passed on don't pop up again this hand
function renderChance(st, me) {
  const el = $('chance');
  const o = me >= 0 ? G.selfOptions(st, me) : null;
  const rummy = G.isRummy(st), no = x => rummy && chanceNo.has(x), layKey = l => st.handNo + 'L' + l.type + l.tiles.join('.'), swapKey = w => st.handNo + 'S' + w.owner + '.' + w.mi + '.' + w.id;
  const swaps = ((o && o.swaps) || []).filter(w => !no(swapKey(w)));
  const lays = ((o && o.lays) || []).filter(l => !l.quiet && !no(layKey(l)))
    .filter((l, i, all) => !(l.type === 'kong' && all.some(x => x.type === 'quint' && x.as[0] === l.as[0])));   // the Quint says it all; the Kong stays in the buttons below
  const show = o && (o.win || o.kongs.length || swaps.length || lays.length) && chanceDismissed !== st.n;
  if (!show) { el.hidden = true; chanceSig = ''; return; }
  const sig = st.n + '|' + o.win + '|' + o.kongs.join(',') + '|' + swaps.map(w => w.owner + '.' + w.mi).join(',') + '|' + lays.map(layKey).join(',');
  if (sig === chanceSig) return;
  chanceSig = sig;
  const done = () => { chanceDismissed = st.n; };
  const layIt = l => () => { done(); commit(d => G.laySet(d, me, l.type, l.use, l.mi ?? null)); };
  const takeJoker = w => () => { done(); commit(d => G.swapJoker(d, me, w.owner, w.mi)); };
  let kids;
  if (lays.length && !o.win) {
    const l = lays[0], w = setWord(st, l.type);
    kids = [h('div', { className: 'layset' }, ...l.tiles.map(id => faceCanvas(G.kindOf(id)))),
      h('div', { className: 'nm', textContent: 'You can lay ' + (l.type === 'news' ? '' : 'a ') + w }),
      h('div', { className: 'by', textContent: (l.mi != null ? 'Add to the set you’ve shown' : 'Lay it face up') + ' and draw ' + (l.type === 'quint' && l.mi == null ? 'two extra tiles.' : 'an extra tile.') })];
  } else if (o.win || o.kongs.length) {
    const tile = st.drawn != null ? st.drawn : st.hands[me][st.hands[me].length - 1];
    kids = [faceCanvas(G.kindOf(tile)),
      h('div', { className: 'nm', textContent: o.win ? 'This tile completes your hand' : 'You can declare a Kong' }),
      h('div', { className: 'by', textContent: 'You drew ' + G.kindName(G.kindOf(tile)) + '.' })];
  } else {
    // American: a joker in someone's exposed group stands for a tile you hold. Swap it in and take the joker.
    const w = swaps[0], who = w.owner === me ? 'your own' : nameOf(st, w.owner) + '’s';
    kids = [h('div', { className: 'jswap' }, faceCanvas(w.kind), h('span', { className: 'arrow', textContent: '⇄' }), faceCanvas(42)),
      h('div', { className: 'nm', textContent: 'Swap for a joker' }),
      h('div', { className: 'by', textContent: 'Give your ' + G.kindName(w.kind) + ' for the joker in ' + who + ' exposed ' + (rummy ? 'set.' : G.kindName(w.kind) + ' group.') })];
  }
  const row = h('div', { className: 'calls' });
  if (o.win) row.append(btn('Mahjong!', 'hot', () => { done(); commit(d => G.selfWin(d, me)); }));
  for (const k of o.kongs) row.append(btn('Kong ' + G.kindName(k), 'go', () => { done(); commit(d => G.selfKong(d, me, k)); }));
  if (!o.win) for (const l of lays.slice(0, 3)) row.append(btn(('Lay ' + setWord(st, l.type).replace('Run of four', 'Run') + ' ' + l.text).trim(), 'go', layIt(l)));
  if (!o.win) for (const w of swaps) row.append(btn('Take joker' + (swaps.length > 1 ? ' from ' + (w.owner === me ? 'you' : nameOf(st, w.owner)) : ''), 'go', takeJoker(w)));
  row.append(btn('Keep playing', '', () => { if (rummy) { lays.forEach(l => chanceNo.add(layKey(l))); swaps.forEach(w => chanceNo.add(swapKey(w))); } done(); el.hidden = true; chanceSig = ''; syncPlayView(); }));
  // tapping the card (not Keep playing) takes the obvious choice: Mahjong, the only Kong, or the first joker swap
  chanceTake = o.win ? () => { done(); commit(d => G.selfWin(d, me)); }
    : o.kongs.length === 1 ? () => { done(); commit(d => G.selfKong(d, me, o.kongs[0])); }
    : lays.length === 1 ? layIt(lays[0]) : lays.length ? null : swaps.length ? takeJoker(swaps[0]) : null;
  if (chanceTake) kids.push(h('div', { className: 'by', textContent: 'Tap the card to ' + (o.win ? 'declare Mahjong' : o.kongs.length ? 'declare the Kong' : lays.length ? 'lay the set' : 'take the joker') + '.' }));
  el.classList.toggle('takes', !!chanceTake);
  kids.push(row);
  el.replaceChildren(...kids);
  el.hidden = false;
}

function renderWho(st, view, me) {
  const act = st.active, len = act.length, vi = Math.max(0, act.indexOf(view));
  for (let v = 0; v < 4; v++) $('who' + v).hidden = true;
  const plates = [];
  for (const s of act) {
    const k = (act.indexOf(s) - vi + len) % len, v = len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k;
    const el = $('who' + v);
    el.hidden = s === me;   // your own name isn't shown to you at the table
    el.dataset.seat = s;
    el.className = 'who plq' + (st.phase === 'play' && st.turn === s ? ' turn' : '') + (whoOpen.has(s) ? '' : ' mini');
    el.title = whoOpen.has(s) ? '' : nameOf(st, s) + ' · tap for details';
    plates.push({ v, seat: s, name: nameOf(st, s), wind: G.WINDS[G.windOf(st, s)], score: st.scores[s] || 0,
      turn: st.phase === 'play' && st.turn === s, av: avatarFor(s, false), title: s === me && st.code !== 'DEMO' ? safeTitle() : '', ...(s === me && st.code !== 'DEMO' ? myPlateLook() : {}) });
    el.replaceChildren(
      avatarFor(s, s === me),
      h('span', { className: 'ini', 'aria-hidden': 'true', textContent: (nameOf(st, s).trim()[0] || '?').toUpperCase() }),
      h('span', { className: 'w', title: G.WINDS[G.windOf(st, s)] + ' wind', textContent: G.WINDS[G.windOf(st, s)][0] }),
      h('b', {}, nameOf(st, s), ...(s === me ? [h('i', { textContent: 'YOU' })] : [])),
      h('span', { className: 's', textContent: String(st.scores[s] || 0).replace('-', '−') }),
    );
  }
  // the floating name tags are gone: names now sit on the table as flat plates (double-tap one to read it)
  if (stage) stage.setPlates(st.phase === 'lobby' ? [] : plates);
  // the seat winds on the mat, one in front of every rack
  if (stage && st.phase === 'lobby') stage.setWinds([]);
  else if (stage) {
    // all four winds are part of the board whatever the number of players: seated players show their own
    // wind, and any empty sides take the winds left over, in turn order
    const sideOf = s => { const k = (act.indexOf(s) - vi + len) % len; return len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k; };
    const winds = {}; for (const s of act) winds[sideOf(s)] = G.WINDS[G.windOf(st, s)];
    const left = G.WINDS.filter(w => !Object.values(winds).includes(w));
    for (let v = 0; v < 4; v++) if (!winds[v]) winds[v] = left.shift();
    stage.setWinds([0, 1, 2, 3].map(v => ({ v, wind: winds[v] })));
  }
}

function btn(label, cls, fn, disabled) {
  // the kind follows what the button does (see "Buttons" in index.html): plays and calls wear the framed plaque, Mahjong glows,
  // confirms are mint, everything quieter is outlined
  const main = cls === 'play' || /^(Mahjong|Kong|Pung|Pong|Quint|N-E-W-S|Chow|Run|Lay |Take joker|Discard|Pass 3 |Second Charleston)/.test(label);
  const kind = main ? 'b-main' + (/^Mahjong/.test(label) ? ' b-win' : '') : cls === 'go' ? 'b-conf' : 'b-sec';
  const b = h('button', { textContent: label, className: kind, disabled: !!disabled });
  b.addEventListener('click', fn);
  return b;
}
// Rummy Rules: one button for each kind of set a tile can make. When a kind can be made more than one way, its button
// opens the choices in place, with Back. `pick` is called with the chosen set.
function setButtons(row, sets, pick, tail = [], wild = false) {
  const kinds = [['Quint', s => s.type === 'quint'], ['Kong', s => s.type === 'kong'], ['Pong', s => s.type === 'pung'], ['N-E-W-S', s => s.type === 'news'], ['Run', s => s.type === 'run4' || s.type === 'chow']];
  const all = [];
  for (const [word, is] of kinds) {
    const some = sets.filter(is); if (!some.length) continue;
    // the called tile is on show, so its name is left out; a called joker can be several things, so then it's spelled out
    const short = s => (wild ? s.text : s.text.replace(/ \w+$/, '')), name = s => ((!wild && word !== 'Run') || !s.text ? word : word + ' ' + short(s));
    if (some.length === 1) { all.push(btn(name(some[0]), 'go', () => pick(some[0]))); continue; }
    all.push(btn(word + ' · ' + some.length + ' ways', 'go', () => { row.classList.add('many'); row.replaceChildren(...some.map(s => btn(short(s), 'play', () => pick(s))), btn('Back', '', () => { row.classList.remove('many'); row.replaceChildren(...lead, ...all, ...tail); })); row.querySelector('button').focus({ preventScroll: true }); }));
  }
  const lead = [...row.children];
  row.append(...all, ...tail);
  return all;
}
function layBar(st, me, lays) {
  const row = h('div', { className: 'setbar' }), lay = s => commit(d => G.laySet(d, me, s.type, s.use, s.mi ?? null)), word = s => ('Lay ' + setWord(st, s.type).replace('Run of four', 'Run') + ' ' + s.text).trim();
  if (lays.length <= 2) row.append(...lays.map(s => btn(word(s), 'go', () => lay(s))));
  else { const first = btn('Lay a set · ' + lays.length + ' ways', 'go', () => row.replaceChildren(...lays.map(s => btn(word(s), 'go', () => lay(s))), btn('Back', '', () => row.replaceChildren(first)))); row.append(first); }
  return row;
}
const heldOf = s => s.use.filter(id => id != null);
function renderActions(st, me) {
  const mine = me >= 0 && st.claims && st.claims[me] && st.claims[me].n === st.n;
  const sig = [st.phase, st.n, st.turn, sel, me, mine, nameOf(st, st.turn), chSel.join(','), coachOn()].join('|');
  if (sig === actSig) return;
  actSig = sig;
  const out = [], msg = t => out.push(h('span', { className: 'msg', textContent: t }));
  if (st.phase === 'over') { /* the result card speaks */ }
  else if (me < 0) msg('You are watching this table.');
  else if (st.phase === 'charleston') charlestonBar(st, me, out, msg);
  else if (st.phase === 'play' && st.turn === me) {
    const o = G.selfOptions(st, me);
    if (o.win) out.push(btn('Mahjong', 'hot', () => commit(d => G.selfWin(d, me))));
    for (const k of o.kongs) out.push(btn('Kong ' + G.kindName(k), '', () => commit(d => G.selfKong(d, me, k))));
    // Rummy Rules: lay a set of four or five, or add to one you've shown
    if (o.lays && o.lays.length) out.push(layBar(st, me, o.lays));
    // take a joker from an exposed group by giving the tile it stands for
    for (const w of o.swaps || []) out.push(btn('Take joker · give ' + G.kindName(w.kind), '', () => commit(d => G.swapJoker(d, me, w.owner, w.mi))));
    if (sel == null) msg('Your turn. Tap a tile, then tap it again to discard.');
    else out.push(btn('Discard ' + G.kindName(G.kindOf(sel)), 'go', () => doDiscard(sel)));
  } else if (st.phase === 'play') msg('Waiting for ' + nameOf(st, st.turn));
  else {
    const o = G.claimOptions(st, me);
    if (o && !mine) {
      // answering closes the card straight away; the result shows on the table (and in the call card if you won the tile)
    const call = (type, tiles) => () => { patch({ claims: { [me]: tiles ? { n: st.n, type, tiles } : { n: st.n, type } } }); closeCard(); };
      const last = G.kindOf(st.last.tile);
      msg(G.kindName(last) + ' discarded.');
      if (o.win) out.push(btn('Mahjong', 'hot', call('win')));
      if (o.quint) out.push(btn('Quint', 'go', call('quint')));
      if (o.kong) out.push(btn('Kong', 'go', call('kong')));
      if (o.pung) out.push(btn('Pung', 'go', call('pung')));
      let bar = null;
      if (o.sets) { bar = h('div', { className: 'setbar' }); if (o.win) bar.append(out.pop()); setButtons(bar, o.sets, s => call(s.type, heldOf(s))(), [btn('Pass', '', call('pass'))], last === 42); out.push(bar); }
      for (const p of o.chows) {
        const ranks = [...p.map(G.kindOf), last].sort((a, b) => a - b).map(k => (k % 9) + 1).join('-');
        out.push(btn('Chow ' + ranks, 'go', call('chow', p)));
      }
      if (!bar) out.push(btn('Pass', '', call('pass')));
      out.push(h('span', { className: 't', id: 'count', textContent: '' }));
    } else { msg('Waiting for calls…'); out.push(h('span', { className: 't', id: 'count3', textContent: '' })); }
  }
  // words (whose turn, who we're waiting for, the call timer) go to the top bar; buttons stay at the bottom
  const words = out.filter(e => e.tagName === 'SPAN'), btns = out.filter(e => e.tagName !== 'SPAN');
  topWords = words; showTop();
  $('actions').replaceChildren(...btns);
}
function doDiscard(id) {
  const st = table.state, me = mySeat(st);
  if (me < 0 || st.phase !== 'play' || st.turn !== me) return;
  commit(d => G.discard(d, me, id));
}

// ---------- progress (Phase 1): every finished hand counts once toward Games played, Mastery points and Level ----------
// Counted when the score card opens, for the person sitting at the table (never the demo game behind the menus).
function safeTitle() { try { return PR.myTitle(); } catch (e) { return ''; } }
function myPlateLook() { try { const p = PR.load(); return { realm: PR.rung(p.level || 1).realm, gold: PR.unlocked(p, 'gold') }; } catch (e) { return {}; } }
// The game's own drop-down. The <select> stays in the page, hidden, as the place that holds the value (its 'change' event still
// drives everything); this draws the button and the list. An option written "Name · Level" and disabled shows as locked.
function dropdown(sel) {
  const icon = (d, c) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', c); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const name = sel.getAttribute('aria-label') || '', val = h('span', { className: 'ddv' });
  const face = h('div', { className: 'ddb', id: sel.id + 'Dd', tabIndex: 0, role: 'combobox', ariaLabel: name, ariaExpanded: 'false', ariaHasPopup: 'listbox' }, val, icon('M6 9l6 6 6-6', 'chev'));
  const list = h('div', { className: 'ddl', id: sel.id + 'List', role: 'listbox', ariaLabel: name, hidden: true });
  const box = h('div', { className: 'dd' }, face, list);
  face.setAttribute('aria-controls', list.id);
  let at = 0;
  const rows = () => [...list.children];
  const mark = i => { const r = rows(); at = Math.max(0, Math.min(r.length - 1, i)); r.forEach((x, k) => x.classList.toggle('at', k === at)); if (r[at]) { face.setAttribute('aria-activedescendant', r[at].id); r[at].scrollIntoView({ block: 'nearest' }); } };
  const sync = () => {
    const o = sel.selectedOptions[0]; val.textContent = o ? o.textContent : '';
    list.replaceChildren(...[...sel.options].map((q, i) => {
      const [n, lv] = q.textContent.split(' · ');
      const r = h('div', { className: 'ddo', id: sel.id + 'O' + i, role: 'option', ariaSelected: String(q.selected), ariaDisabled: String(q.disabled) }, h('span', { textContent: n }));
      if (q.disabled) r.append(h('small', { textContent: lv || '' }), icon('M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z', 'lock'));
      else if (q.selected) r.append(icon('M5 12.5l4.5 4.5L19 7.5', 'tick'));
      r.addEventListener('pointermove', () => { if (at !== i) mark(i); });
      r.addEventListener('click', () => pick(i));
      return r;
    }));
  };
  const open = on => { if (on) { sync(); document.querySelectorAll('.ddl:not([hidden])').forEach(l => { if (l !== list) { l.hidden = true; l.previousSibling.setAttribute('aria-expanded', 'false'); } }); }
    list.hidden = !on; face.setAttribute('aria-expanded', String(on)); if (on) { list.scrollIntoView({ block: 'nearest' }); mark(sel.selectedIndex); } else face.removeAttribute('aria-activedescendant'); };
  const pick = i => {
    const o = sel.options[i]; if (!o) return;
    if (o.disabled) { const [n, lv] = o.textContent.split(' · '); toast(n + ' opens at the ' + lv + ' level.'); return; }
    if (sel.selectedIndex !== i) { sel.selectedIndex = i; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    sync(); open(false); face.focus({ preventScroll: true });
  };
  face.addEventListener('click', () => open(list.hidden));
  face.addEventListener('keydown', e => {
    const shut = list.hidden, k = e.key;
    if (k === 'Enter' || k === ' ') { if (shut) open(true); else pick(at); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') { if (shut) open(true); else mark(at + (k === 'ArrowDown' ? 1 : -1)); }
    else if (k === 'Home' && !shut) mark(0); else if (k === 'End' && !shut) mark(99);
    else if (k === 'Escape' && !shut) open(false);
    else if (k === 'Tab') { open(false); return; } else return;
    e.preventDefault(); e.stopPropagation();
  });
  document.addEventListener('pointerdown', e => { if (!list.hidden && !box.contains(e.target)) open(false); }, true);
  sel.hidden = true; sel.after(box); sel.ddSync = sync; sync();
}
// tile backs unlocked by Level, picked in the menu (locked ones show the level that opens them)
function fillBacks() {
  const sel = $('backSel'); if (!sel) return;
  const p = PR.load(), cur = PR.unlocked(p, store.get('back') || 'jade') ? (store.get('back') || 'jade') : 'jade';
  sel.replaceChildren(...PR.UNLOCKS.filter(u => u.kind === 'back').map(u => h('option', { value: u.id, disabled: !PR.unlocked(p, u.id), textContent: u.name.replace(' tile back', '') + (PR.unlocked(p, u.id) ? '' : ' · ' + PR.rung(u.at).title) })));
  sel.value = cur;
  if (sel.ddSync) sel.ddSync();
  return cur;
}
function applyBack() { const cur = fillBacks(); try { if (stage && stage.setBack) stage.setBack(cur || 'jade'); } catch (e) { /* the 3D view may not be ready */ } }
function progressInfo(st, me) {
  const r = st.result || {}, won = !r.draw && st.winner === me;
  const melds = (st.melds && st.melds[me]) || [];
  const vsBots = [0, 1, 2, 3].some(i => st.seats[i] && st.seats[i].bot);
  let hand = null;
  if (won) {
    if (r.am) hand = 'am:' + r.hand;
    else { const top = (r.items || []).slice().sort((a, b) => (b.fan || 0) - (a.fan || 0))[0]; hand = (r.rr ? 'rr:' : 'cl:') + (top ? top.label : 'Mahjong'); }
  }
  // first or second this game: a win, a draw, or no more than one player finished ahead (ties share a place)
  const pay = r.pay || {}, mine = pay[me] || 0;
  const top2 = won || !!r.draw || Object.keys(pay).filter(k => Number(k) !== me && (pay[k] || 0) > mine).length <= 1;
  return { won, tier: vsBots ? (st.botLvl || 2) : 0, concealed: won && melds.every(m => m.type === 'ckong' || m.hid), fromCall: won && !r.self, hand, top2, test: st.test ? st.test.id : null, variant: st.variant };
}
// a table with other people at it: tests are never pushed there (only the badge dot)
const othersHere = st => [0, 1, 2, 3].some(i => st.seats[i] && !st.seats[i].bot && st.seats[i].uid !== uid);
// what the "Your progress" panel says, on the score card and on My journey
function progressBody(p, got) {
  const step = PR.nextStep(p), title = PR.titleOf(p);
  // level emblem: the owner's mini badge in the jade frame
  const lv = PR.rung(p.level || 1);
  const med = h('div', { className: 'med' }, h('div', { className: 'oct' }, h('img', { src: PR.levelArt(lv.n, true), alt: '' })), h('b', { textContent: title }), h('small', { textContent: 'Level ' + lv.n + ' · ' + lv.realm }));
  // beside the emblem: label and count on one line, the bar under them, then the points this game earned.
  // My journey has no game to report, so the pill is there but invisible: the panel keeps the same shape on both screens.
  const pct = step ? Math.round(100 * Math.min(1, p.games / step.gamesNeed)) : 100;
  const count = !step ? [p.games + ' games played'] : step.gamesLeft ? [`${p.games} / ${step.gamesNeed}`, h('span', { className: 'gw', textContent: ' games' }), h('i', { textContent: ` (${pct}%)` })]
    : [step.testDone ? 'Ready for ' + step.rung.title : step.status];
  const body = [med, h('div', { className: 'pr' },
    h('div', { className: 'ph' }, h('span', { className: 'cap', textContent: step ? 'Level progression' : 'Top of the ladder' }), h('span', { className: 'cnt' }, ...count)),
    h('div', { className: 'bar', role: 'progressbar', ariaLabel: 'Level progression', ariaValueNow: pct }, h('i', { style: 'width:' + pct + '%' })),
    got ? h('div', { className: 'mp', title: got.newHand ? 'Includes a bonus for a hand you had not won before' : '' }, '+' + got.earned + ' ', h('span', { className: 'mw', textContent: 'Mastery ' }), 'points' + (got.newHand ? ' ★' : ''))
      : h('div', { className: 'mp none', ariaHidden: 'true', textContent: '+0 Mastery points' }))];
  // the ladder as ten jade diamonds, lit up to the level reached
  body.push(h('div', { className: 'track full', title: 'Level ' + lv.n + ' of 10' }, ...PR.LADDER.map(r => h('i', { className: r.n < lv.n ? 'on' : r.n === lv.n ? 'on now' : '' }))));
  if (step) body.push(h('div', { className: 'next full', textContent: 'Next: ' + step.rung.title + (step.gamesLeft ? ` · ${step.gamesLeft} game${step.gamesLeft === 1 ? '' : 's'} remaining` : ' · ' + step.rung.test) }));
  return body;
}
function renderProgress(st, me) {
  const el = $('resProg');
  if (!el) return;
  if (me < 0 || st.code === 'DEMO') { $('resProgPan').hidden = true; return; }
  const key = st.code + '|' + (st.born || '') + '|' + st.handNo + '|' + (st.code === 'SOLO' && !st.born ? st.n : '');
  const got = PR.record(key, progressInfo(st, me));
  const p = got ? got.p : PR.load(), step = PR.nextStep(p), title = PR.titleOf(p);
  const kids = [];
  // a test table: how the series stands, and how it ended
  const sr = got && got.series;
  if (sr) {
    const word = sr.count === 'top2' ? 'top-two finishes' : 'wins';
    if (sr.passed) kids.push(h('div', { className: 'lvup' }, h('b', { textContent: sr.id === 'skill' ? 'Skill check passed: Ranked Eligible!' : sr.title + ' passed!' })));
    else if (sr.over) kids.push(h('div', { className: 'tst over', textContent: `${sr.title} over: ${sr.got} of ${sr.need} ${word}. Try again after ${PR.RETRY_GAMES} more games.` }));
    else kids.push(h('div', { className: 'tst', textContent: `${sr.title}: ${sr.got} of ${sr.need} ${word} · ${sr.left} game${sr.left === 1 ? '' : 's'} left` }));
    if (sr.over && st.test) { delete st.test; if (table && table.state === st) delete table.state.test; }   // the next deal is an ordinary game
  }
  if (got && got.levelUp) kids.push(h('div', { className: 'lvup', textContent: 'New level: ' + got.levelUp.title + '!' }));
  if (got && got.levelUp) levelUpSoon(got.levelUp, got.unlocks);
  if (got && got.unlocks.length) applyBack();
  if (got && got.unlocks.length) kids.push(h('div', { className: 'unl', textContent: 'Unlocked: ' + got.unlocks.map(u => u.name).join(', ') }));
  const body = progressBody(p, got);
  for (const k of kids) k.classList.add('full');
  kids.unshift(...body);
  // the offer: a ribbon at the natural pause after a game, never at a table with other people, never at a test table
  const offer = !st.test && !othersHere(st) && PR.offerableTest(p);
  if (offer && !PR.snoozed(p, offer.id)) {
    kids.push(h('div', { className: 'offer full' }, h('span', { textContent: offer.title }),
      h('button', { className: 'b-conf', onclick: () => startTest(offer) }, document.createTextNode('Take it')),
      h('button', { className: 'b-sec', textContent: 'Later', onclick: e => { PR.snooze(offer.id); e.target.closest('.offer').remove(); refreshOffers(); } })));
  }
  el.replaceChildren(...kids);
  $('resProgPan').hidden = false;
  refreshOffers();
}

// ---------- House Player tiers and test tables ----------
const tierPick = () => Math.max(1, Math.min(4, Number(store.get('tier')) || 1));
function setTierPick(n) {
  store.set('tier', String(n));
  for (const b of document.querySelectorAll('.tpick button')) b.setAttribute('aria-checked', String(Number(b.dataset.t) === n));
}
// a test table: three House Players at the test's tier; its games count toward that series
function startTest(t) {
  if (table && table.state && !table.local && table.state.phase !== 'over' && table.state.phase !== 'lobby') { toast('Finish this game first: tests start between games.'); return; }
  const series = PR.startSeries(t);
  closeTable();
  for (const id of ['journey', 'result', 'menu']) { const e = $(id); if (e) e.hidden = true; }
  const st = G.newTable('SOLO', uid, variant());
  st.born = Date.now();
  st.botLvl = t.tier; st.test = { id: t.id, title: t.title };
  st.seats[0] = { uid, name: nick(), bot: false };
  for (const i of [1, 2, 3]) st.seats[i] = { uid: 'bot' + i, name: botName(st), bot: true };
  G.startHand(st);
  openTable(null, st);
  render();
  const played = series.res.length, won = series.res.filter(Boolean).length;
  toast(`${t.title} against ${PR.tierPlural(t.tier)} · game ${played + 1} of ${PR.SERIES_LEN}` + (played ? ` · ${won} so far` : ''));
}
// the home screen card and the badge dot on the menu: shown while a test waits to be taken
function refreshOffers() {
  const p = PR.load(), t = PR.offerableTest(p), live = p.series;
  const card = $('testCard');
  if (card) {
    card.hidden = !(t || live);
    card.textContent = live ? `Continue your ${live.title} (${live.res.length} of ${PR.SERIES_LEN} played)` : t ? `Ready for your ${t.title}` : '';
  }
  const dot = !!(t || live);
  for (const id of ['menuBtn', 'journeyBtn']) { const b = $(id); if (b) b.classList.toggle('dot', dot); }
}
function takeWaitingTest() {
  const p = PR.load(), live = p.series;
  if (live) startTest({ id: live.id, n: live.n, title: live.title, tier: live.tier, need: live.need, count: live.count });
  else { const t = PR.offerableTest(p); if (t) startTest(t); }
}

function renderResult(st, me) {
  const show = st.phase === 'over' && performance.now() >= tourUntil - 50 && reviewN !== st.n;
  // still admiring the winning hand: come back when the tour ends. (The tour can start a few frames after the
  // win, so a timer set at the win could fire too early and leave the score card waiting for a tap.)
  if (st.phase === 'over' && !show && reviewN !== st.n && !resWait) resWait = setTimeout(() => { resWait = 0; render(); }, Math.max(60, tourUntil - performance.now() + 30));
  $('result').hidden = !show; document.body.classList.toggle('won', show);
  if (lvUp.on && st.phase === 'play' && st.turn === me) closeLevelUp();   // your turn in the next hand comes first
  if (!show) { resSig = ''; return; }
  $('pip').classList.remove('on');
  const sig = st.n + '|' + me;
  if (sig === resSig) return;
  resSig = sig;
  const r = st.result, row = (a, b, cls) => h('tr', { className: cls || '' }, h('td', { textContent: a }), h('td', { textContent: b }));
  try { renderProgress(st, me); } catch (e) { const el = $('resProgPan'); if (el) el.hidden = true; }   // progress never stops the score card
  $('resPts').hidden = !!r.draw;
  if (r.draw) {
    $('resKick').textContent = 'Wall exhausted';
    $('resTitle').textContent = 'No winner';
    $('resSub').textContent = 'The wall ran out before anyone went Mahjong.';
    $('resItems').replaceChildren();
  } else {
    $('resKick').textContent = r.self ? 'Self-drawn Mahjong' : 'Mahjong';
    $('resTitle').textContent = nameOf(st, st.winner) + (st.winner === me ? ' (you)' : '');
    $('resSub').textContent = r.self ? 'wins by self-draw' : 'wins on ' + nameOf(st, r.from) + '’s discard';
    if (r.am) {
      $('resItems').replaceChildren(...r.items.map(i => row(i.label, typeof i.val === 'number' ? i.val + ' points' : i.val)));
      $('resPtsN').textContent = String(r.pts); $('resPtsU').textContent = r.pts === 1 ? 'point' : 'points';
      $('resPtsL').textContent = 'American' + (r.jokerFree ? ' · no jokers, doubled' : '');
    } else {
    $('resItems').replaceChildren(...(r.items.length ? r.items.map(i => row(i.label, '+' + i.fan + ' fan')) : [row('No scoring patterns', '0 fan')]));
    $('resPtsN').textContent = String(r.pts); $('resPtsU').textContent = r.pts === 1 ? 'point' : 'points';
    $('resPtsL').textContent = (r.rr ? 'Rummy Rules' : 'Classic') + ' · ' + r.fan + ' fan';
    }
  }
  const w = st.winner, hand = $('resHand');
  hand.hidden = !!r.draw || w == null || w < 0;
  if (!hand.hidden) {
    const own = [...st.hands[w]].sort((a, b) => G.kindOf(a) - G.kindOf(b));
    const hi = !r.self && st.last && own.includes(st.last.tile) ? st.last.tile : null;
    // stacked: the declared sets on top, the tiles still in hand below, flowers at the end of that row
    const sets = (st.melds[w] || []).map(x => ({ tiles: x.tiles, tag: setWord(st, x.type) }));
    const rest = [{ tiles: own, tag: hi != null ? 'In hand · winning tile lit' : 'In hand' }];
    if ((st.flowers[w] || []).length) rest.push({ tiles: st.flowers[w], tag: 'Flowers' });
    hand.replaceChildren(...(sets.length ? [tileRow(sets, hi)] : []), tileRow(rest, hi));
  }
  const cell = (t, cls) => h('td', { textContent: t, className: cls || '' });
  const sign = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  $('resScores').replaceChildren(
    h('tr', { className: 'hd' }, cell('Player'), cell('This hand'), cell('Total')),
    ...st.active.map(s => {
      const d = r.pay ? (r.pay[s] || 0) : 0;
      const won = !r.draw && s === st.winner;
      const laurel = cls => { const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); sv.setAttribute('class', 'laurel ' + cls); sv.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#laurel'); sv.append(u); return sv; };
      const name = h('td', {}, ...(won ? [laurel('l')] : []), nameOf(st, s), ...(s === me ? [h('i', { textContent: 'YOU' })] : []), ...(won ? [h('span', { className: 'medal', 'aria-hidden': 'true', textContent: '★' })] : []));
      const tot = st.scores[s] || 0, last = cell(String(tot).replace('-', '−'), tot < 0 ? 'neg' : '');
      if (won) last.append(laurel('r'));
      return h('tr', { className: (won ? 'win ' : '') + (s === me ? 'me' : '') }, name, cell(sign(d), d > 0 ? 'pos' : d < 0 ? 'neg' : ''), last);
    }));
  $('nextBtn').hidden = !isHost(st);
  $('resNote').textContent = isHost(st) ? '' : 'Waiting for the host to deal the next hand.';
  requestAnimationFrame(fitResult);
}
// After a hand: close the card to look over the table, where every player's tiles lie face up. A bar along the
// bottom flies the camera to the whole table or one player, brings the card back, or deals the next hand.
let reviewN = -1, reviewSig = '', reviewAt = 'all';
function lookAt(who) {
  const st = table && table.state; if (!st) return;
  reviewAt = who;
  for (const b of $('revSeats').children) b.setAttribute('aria-pressed', String(b.dataset.who === String(who)));
  if (!stage) return;
  if (who === 'all') stage.overview();
  else stage.tourTiles([...st.hands[who], ...st.melds[who].flatMap(m => m.tiles), ...st.flowers[who]], 0);
}
function openReview() {
  const st = table && table.state; if (!st || st.phase !== 'over') return;
  reviewN = st.n; $('callout').classList.remove('on'); render();
  requestAnimationFrame(() => { lookAt('all'); $('revCard').focus({ preventScroll: true }); });
}
function closeReview() { reviewN = -1; render(); $('resClose').focus({ preventScroll: true }); }
function endReview() {
  if ($('review').hidden) return;
  $('review').hidden = true; reviewN = -1; reviewSig = '';
  if (stage) stage.unfocus();          // the next hand: back to your own seat
}
function renderReview(st, me) {
  if (st.phase !== 'over') { endReview(); return; }
  if (reviewN !== st.n) { $('review').hidden = true; return; }
  $('review').hidden = false;
  const sig = [st.n, me, isHost(st), ...st.active.map(s => nameOf(st, s))].join('|');
  if (sig === reviewSig) return;
  reviewSig = sig;
  const chip = (who, label, cls) => { const b = h('button', { textContent: label, className: cls || '' }); b.dataset.who = who; b.setAttribute('aria-pressed', String(String(who) === String(reviewAt))); b.addEventListener('click', () => lookAt(who)); return b; };
  $('revSeats').replaceChildren(chip('all', 'Whole table'), ...st.active.map(s => chip(s, s === me ? 'You' : nameOf(st, s), !st.result.draw && s === st.winner ? 'win' : '')));
  $('revDeal').hidden = !isHost(st); $('revWait').hidden = isHost(st);
}
$('resClose').addEventListener('click', openReview); $('resSee').addEventListener('click', openReview);
$('revCard').addEventListener('click', closeReview); $('revDeal').addEventListener('click', () => $('nextBtn').click());
window.addEventListener('resize', () => { if (stage && !$('review').hidden && reviewAt === 'all') requestAnimationFrame(() => requestAnimationFrame(() => stage.overview())); });
window.addEventListener('keydown', e => {
  const st = table && table.state;
  if (e.key !== 'Escape' || !st || st.phase !== 'over') return;
  if (!$('result').hidden) openReview(); else if (!$('review').hidden) closeReview();
});
// the score card always fills 90% of the screen; the winning tiles grow as large as the card allows (the whole
// card, Deal button included, still fits without scrolling). On narrow phones the card scrolls rather than
// shrinking the tiles below a readable size.
const SHORT = matchMedia('(max-height:500px) and (orientation:landscape)');
const NARROW = matchMedia('(max-width:899px), (max-aspect-ratio:5/4)');
function fitResult() {
  const box = $('result'), inn = box.querySelector('.in'), hand = $('resHand');
  if (box.hidden) return;
  const colR = box.querySelector('.colR');
  // sideways phones: the deal button moves under the tiles; everywhere else it closes the score column
  const next = $('nextBtn'), low = matchMedia('(max-height:560px)').matches, spot = low ? box.querySelector('.colL') : box.querySelector('.pgame');
  if (next.parentNode !== spot) spot.insertBefore(next, low ? null : $('resNote'));
  // the score column: compact text only if the normal size doesn't fit its 35%
  const pans = [...colR.querySelectorAll('.pan')];
  for (const q of pans) q.style.zoom = '';
  inn.classList.remove('tight');
  if (colR.scrollHeight > colR.clientHeight + 1) inn.classList.add('tight');
  // side by side with the tiles, the two panels must fit the card's height: scale them down together if they don't
  // (stacked under the tiles on a tall screen the column simply scrolls)
  if (getComputedStyle(inn).gridTemplateColumns.split(' ').length > 1) {
    for (let pass = 0, z = 1; pass < 6 && colR.scrollHeight > colR.clientHeight + 1; pass++) {
      z = Math.max(0.6, z * (colR.clientHeight / colR.scrollHeight) - 0.01);
      for (const q of pans) q.style.zoom = z;
    }
  }
  // the winning tiles: the largest size that fits the bottom two thirds of the left side
  const set = tw => hand.style.setProperty('--tw', tw + 'px', 'important');
  const over = () => hand.scrollHeight > hand.clientHeight + 1 || hand.scrollWidth > hand.clientWidth + 1;
  const top = Math.max(16, Math.min(300, Math.floor(hand.clientHeight / 1.3), Math.floor((hand.clientWidth - 12) / 3.4)));
  let lo = 12, hi = top, ok = 12;
  while (lo <= hi) { const m = (lo + hi) >> 1; set(m); if (!over()) { ok = m; lo = m + 1; } else hi = m - 1; }
  set(ok);
}
addEventListener('resize', () => requestAnimationFrame(fitResult));

function renderLobby(st) {
  const sig = JSON.stringify([st.seats, st.host, uid, canWrite, st.botLvl]);
  if (sig === lobbySig) return;
  lobbySig = sig;
  $('lobbyCode').textContent = st.code;
  const host = isHost(st), rows = [];
  const seated = [0, 1, 2, 3].some(j => st.seats[j] && st.seats[j].uid === uid);
  for (let i = 0; i < 4; i++) {
    const p = st.seats[i], meHere = p && p.uid === uid;
    const r = h('div', { className: 'cell' + (meHere ? ' me' : '') });
    const who = h('span', { className: 'who2' });
    if (p) who.append(h('span', { className: 'nml' }, h('span', { className: 'nm', textContent: nameOf(st, i) }), ...(meHere ? [h('i', { className: 'you', textContent: 'YOU' })] : [])));
    r.append(h('span', { className: 'no', textContent: String(i + 1) }));
    if (p) r.append(who); else { r.classList.add('empty'); r.setAttribute('role', 'group'); r.setAttribute('aria-label', 'Seat ' + (i + 1) + ', open'); }
    const acts = h('span', { className: 'acts' });
    if (!p && canWrite && !seated) acts.append(btn('Sit here', 'go', () => sit(i)));
    if (!p && seated) acts.append(btn('Invite a player', 'go', () => drawer.invite()));
    if (!p && host) acts.append(btn('Add House Player', '', () => patch({ seats: { [i]: { uid: 'bot' + i, name: botName(st), bot: true } } })));
    if (p && p.bot && host) acts.append(btn('Remove', '', () => patch({ seats: { [i]: null } })));
    if (meHere) acts.append(btn('Stand up', '', () => patch({ seats: { [i]: null } })));
    if (acts.children.length) r.append(acts);
    rows.push(r);
  }
  $('seats').replaceChildren(...rows);
  const filled = [0, 1, 2, 3].filter(i => st.seats[i]).length;
  $('startBtn').hidden = !host; $('startBtn').disabled = filled < 2;
  $('lobbyNote').textContent = host ? '' : 'Waiting for the host to deal.'; $('lobbyNote').hidden = host;
  const tier = st.botLvl || 2;
  for (const b of document.querySelectorAll('#lobTier button')) { b.setAttribute('aria-checked', String(Number(b.dataset.t) === tier)); b.disabled = !host; }
  drawer.paint();
}

async function sit(i) {
  const t = table, ref = t.ref;
  const mineElsewhere = st => { const o = {}; for (let j = 0; j < 4; j++) if (j !== i && st.seats[j] && st.seats[j].uid === uid) o[j] = null; return o; };
  if (!ref) return;
  if (ref.claimSeat) {
    try { const ok = await ref.claimSeat(i, { uid, name: nick(), bot: false }); if (!ok) toast('That seat was just taken.'); }
    catch (e) { writeErr(); }
    return;
  }
  try {
    // short lease so two people cannot take the same seat at the same moment
    const lease = await ref.acquire({ holder: uid, ttlMs: 4000 });
    if (!lease.acquired) { toast('Someone else is choosing a seat. Try again in a moment.'); return; }
    const snap = await ref.get(), st = snap.data();
    if (!st || st.seats[i]) { toast('That seat was just taken.'); return; }
    if (table === t) patch({ seats: { ...mineElsewhere(st), [i]: { uid, name: nick(), bot: false } } });
  } catch (e) { writeErr(); }
}

// ---------- callouts and sound ----------
let audio = null, muted = store.get('muted') === '1';
window.addEventListener('pointerdown', () => { if (audio && audio.state === 'suspended') audio.resume().catch(() => {}); if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } } }, { passive: true });
function clack() {
  if (!audio || muted) return;
  const n = audio.sampleRate * 0.05, buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.2; g.gain.value = 0.5;
  src.connect(f); f.connect(g); g.connect(audio.destination); src.start();
}
function chime(win) {
  if (!audio || muted) return;
  (win ? [523, 659, 784, 1047] : [660, 880]).forEach((fq, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * 0.11;
    o.type = 'sine'; o.frequency.value = fq;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.16, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    o.connect(g); g.connect(audio.destination); o.start(t0); o.stop(t0 + 0.55);
  });
}
let callTimer = 0;

// ---------- the call alert: a bright little jade-bell tune when a discard is yours to call ----------
// Calls get three rising bell notes; Mahjong gets a longer sparkle over a soft gong. It plays once per chance,
// for you only (never for bots or other players), and phones give a short buzz too.
let alertKey = '';
function callAlert(st) {
  const me = mySeat(st);
  if (me < 0) return;
  let kind = '', key = '';
  if (st.phase === 'claim' && st.elig && st.elig[me] && !(st.claims && st.claims[me] && st.claims[me].n === st.n)) {
    const o = G.claimOptions(st, me);
    if (o && (o.win || o.pung || o.kong || o.quint || (o.sets && o.sets.length) || (o.chows && o.chows.length))) { kind = o.win ? 'win' : 'call'; key = 'c' + st.handNo + '.' + st.n; }
  } else if (st.phase === 'play' && st.turn === me) {
    const o = G.selfOptions(st, me);
    if (o && o.win) { kind = 'win'; key = 'w' + st.handNo + '.' + st.n; }
    else if (o && o.swaps && o.swaps.length) { kind = 'call'; key = 'j' + st.handNo + '.' + st.n; }
  }
  if (!key || key === alertKey) return;
  alertKey = key;
  callSound(kind === 'win');
  if (navigator.vibrate && !muted) try { navigator.vibrate(kind === 'win' ? [40, 60, 40, 60, 90] : [35, 50, 35]); } catch (e) {}
}
function callSound(win) {
  if (!audio || muted) return;
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  const ac = audio, now = ac.currentTime + 0.02;
  const out = ac.createGain(); out.gain.value = 1.3; out.connect(ac.destination);
  // a short shimmer tail, like a struck bell in a quiet room
  const dl = ac.createDelay(1), fb = ac.createGain(), wet = ac.createGain();
  dl.delayTime.value = 0.13; fb.gain.value = 0.28; wet.gain.value = 0.22;
  dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(out);
  // one bell: a pure tone plus a quieter, slightly inharmonic overtone that fades faster
  const bell = (f, t, peak, len) => {
    [[1, peak, len], [2.76, peak * 0.32, len * 0.45], [5.4, peak * 0.1, len * 0.22]].forEach(([m, a, l]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = f * m;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + l);
      o.connect(g); g.connect(out); g.connect(dl); o.start(t); o.stop(t + l + 0.05);
    });
  };
  if (!win) {
    // G5, A5, D6: three steps up the pentatonic scale, quick and light
    [[784, 0], [880, 0.09], [1175, 0.18]].forEach(([f, d], i) => bell(f, now + d, i === 2 ? 0.2 : 0.15, i === 2 ? 1.1 : 0.6));
  } else {
    // a soft low gong under a five-note sparkle that lands on a bright high E
    const g = ac.createOscillator(), gg = ac.createGain();
    g.type = 'sine'; g.frequency.setValueAtTime(196, now); g.frequency.exponentialRampToValueAtTime(188, now + 1.8);
    gg.gain.setValueAtTime(0, now); gg.gain.linearRampToValueAtTime(0.16, now + 0.03); gg.gain.exponentialRampToValueAtTime(0.0008, now + 1.9);
    g.connect(gg); gg.connect(out); g.start(now); g.stop(now + 2);
    [[784, 0], [988, 0.08], [1175, 0.16], [1568, 0.24], [2637, 0.36]].forEach(([f, d], i) => bell(f, now + d, i === 4 ? 0.18 : 0.14, i === 4 ? 1.6 : 0.7));
  }
}

// a row of tiles grouped into sets, for the scoreboard and the picture in picture
function tileRow(groups, hi) {
  const row = h('div', { className: 'mts' });
  for (const g of groups) {
    const box = h('div', {}), grp = h('div', { className: 'grp' });
    for (const id of g.tiles) { const c = faceCanvas(G.kindOf(id)); if (id === hi) c.className = 'hi'; grp.append(c); }
    box.append(grp);
    if (g.tag) box.append(h('div', { className: 'tag', textContent: g.tag }));
    row.append(box);
  }
  return row;
}
var MELD_TAG = { pung: 'Pung', kong: 'Kong', quint: 'Quint', ckong: 'Concealed kong', chow: 'Chow' };
// Rummy Rules uses its own words for the same sets
var RUMMY_TAG = { pung: 'Pong', kong: 'Kong', quint: 'Quint', chow: 'Run', run4: 'Run of four', news: 'N-E-W-S' };
const setWord = (st, type) => (G.isRummy(st) ? RUMMY_TAG : MELD_TAG)[type];
const setFrom = (st, m) => (m.type === 'ckong' ? 'Concealed, from their own hand' : m.hid ? 'Laid down from their own hand' : m.from != null ? 'Called from ' + nameOf(st, m.from) + '’s discard' : 'Added to their Pung');
var pipTimer = 0, tourUntil = 0, resWait = 0;
var DRAW_HOLD = 2200;  // a hand with no winner: the title shows this long before the score card
var WIN_TOUR = 4000;   // the fireworks run this long before the score card   // how long the camera admires a winning hand before the score card
// bots get a playful single name; the * marks them as bots
const BOT_NAMES = ['Mochi', 'Pip', 'Ziggy', 'Biscuit', 'Juniper', 'Noodle', 'Pepper', 'Dumpling', 'Clover', 'Bao', 'Marmalade', 'Waffles', 'Sunny', 'Tofu', 'Pickles', 'Ginger', 'Lychee', 'Nutmeg', 'Boba', 'Kiwi'];
function botName(st, taken = []) {
  const used = new Set([...taken, ...[0, 1, 2, 3].map(i => st.seats[i] && st.seats[i].name)].filter(Boolean).map(n => String(n).replace(/\*$/, '')));
  const free = BOT_NAMES.filter(n => !used.has(n));
  return (free.length ? free[Math.floor(Math.random() * free.length)] : 'House Player ' + (used.size + 1)) + '*';
}
// the camera flies over to whoever just completed a set (or won), you included, and looks down on it,
// with the picture slid aside so the set isn't hidden under the call card
let lastTour = { key: '', at: 0 };
function tourTo(st, s, ids, hold) {
  if (!stage) return;
  const tk = [...ids].sort((a, b) => a - b).join(',');
  if (tk === lastTour.key && performance.now() - lastTour.at < hold + 2500) return;
  lastTour = { key: tk, at: performance.now() };
  if (document.body.classList.contains('playing-call')) return;   // you have a play to make
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const W = innerWidth, H = innerHeight, pip = $('pip').getBoundingClientRect();
    let shift = null;
    if ($('pip').classList.contains('on') && pip.width) {
      // card on the right: move the set left into the free space; card at the bottom: move it up
      if (pip.left > W * 0.35) shift = { x: Math.round((W - pip.left + 12) / 2), y: 0 };
      else shift = { x: 0, y: Math.round((H - pip.top + 12) / 2) };
    }
    if (stage.tourTiles(ids, hold, shift)) tourUntil = Math.max(tourUntil, performance.now() + hold);
  }));
}
function showPip(st, c) {
  const melds = st.melds[c.seat] || [];
  let m = melds[c.mi != null ? c.mi : melds.length - 1];
  if (c.type === 'kong' && !(m && /kong/.test(m.type))) m = [...melds].reverse().find(x => /kong/.test(x.type));
  if (!m) return false;
  const word = setWord(st, c.type), from = setFrom(st, m);
  $('pipIn').replaceChildren(
    h('span', { className: 'rec', textContent: 'LIVE' }),
    h('div', { className: 'word', textContent: word }),
    h('div', { className: 'who2' }, h('span', { className: 'w', textContent: G.WINDS[G.windOf(st, c.seat)][0] }), nameOf(st, c.seat)),
    h('div', { className: 'from', textContent: from }),
    tileRow([{ tiles: m.tiles }]));
  logCall(st, word, c.seat, m.tiles, from, false);
  const cam = AV.avEls[c.seat];
  if (cam && !cam.hidden) $('pipIn').querySelector('.who2').prepend(h('img', { className: 'face', alt: '', src: cam.querySelector('img').src }));
  tourTo(st, c.seat, m.tiles, c.seat === mySeat(st) ? 2400 : 3200);
  $('pip').classList.add('on');
  clearTimeout(pipTimer); pipTimer = setTimeout(() => $('pip').classList.remove('on'), 3200);
  return true;
}

function announce(st) {
  const c = st.call, word = { win: 'Mahjong', draw: 'Draw', swap: 'Joker!' }[c.type] || setWord(st, c.type);
  if (c.type === 'pass' && st.ch && st.ch.last) {
    const me = mySeat(st), got = me >= 0 && st.ch.last.got[me];
    clack(); if (got) toast('Charleston: you passed ' + c.dir + ' and received ' + got.map(id => G.kindName(G.kindOf(id))).join(', ') + '.');
    return;
  }
  if (c.type === 'play' && G.isAmerican(st)) { toast('The Charleston is done. ' + nameOf(st, st.dealer) + ' (East) discards first.'); clack(); return; }
  if (c.type === 'deal' && G.isAmerican(st)) { toast('American Mahjong: first, the Charleston. Choose 3 tiles to pass.'); }
  if (c.type === 'deal' && G.isRummy(st)) toast('Rummy Rules: call any discard that makes a run, Pong, Kong or Quint. Jokers are wild.');
  if (!word) { clack(); return; }
  chime(c.type === 'win');
  if (c.type === 'win' && c.seat >= 0) tourTo(st, c.seat, [...(st.hands[c.seat] || []), ...(st.melds[c.seat] || []).flatMap(x => x.tiles)], WIN_TOUR);
  if (c.type === 'win' && c.seat >= 0) logCall(st, 'Mahjong', c.seat, null, st.result && st.result.self ? 'Won by self-draw' : st.result && st.result.from != null ? 'Won on ' + nameOf(st, st.result.from) + '’s discard' : 'Won the hand', true);
  if (c.type !== 'win' && c.type !== 'draw' && showPip(st, c)) return;
  if (c.type === 'win' || c.type === 'draw') { winTitle(st, c); return; }
  const el = $('callout');
  el.replaceChildren(word, h('small', { textContent: c.seat >= 0 ? nameOf(st, c.seat) : 'the wall is empty' }));
  el.classList.add('on');
  clearTimeout(callTimer); callTimer = setTimeout(() => el.classList.remove('on'), 1500);
}

// ---------- the win: a big title in the middle of the screen, Chinese fireworks and firecrackers ----------
// Everyone at the table sees it; the winner's own screen gets the bigger show. A hand that ends with the wall
// empty gets the same big title, saying nobody won, with no fireworks.
let winTitleT = 0;
let chZoomHand = '';
let winLogoReady = false;
function preloadWinLogo() { if (winLogoReady) return; winLogoReady = true; for (const f of ['base', 'dragons', 'logo', 'T0', 'T1', 'T2', 'T3']) { const i = new Image(); i.src = 'brand/winlogo/' + f + '.webp'; } }
function winTitle(st, c) {
  const el = $('winTitle'), me = mySeat(st), win = c.type === 'win', mine = win && c.seat === me;
  const r = st.result || {};
  el.querySelector('.wt-han').textContent = win ? '和' : '流';
  el.querySelector('.wt-word').textContent = win ? 'Mahjong!' : 'No winner';
  el.querySelector('.wt-who').textContent = !win ? 'The wall is empty' : mine ? 'You win the hand' : nameOf(st, c.seat) + ' wins the hand';
  el.querySelector('.wt-how').textContent = !win ? 'A draw: nobody scores' : r.self ? 'Self-drawn' : r.from != null ? 'On ' + (r.from === me ? 'your' : nameOf(st, r.from) + '’s') + ' discard' : '';
  el.classList.toggle('logo', win);   // a win shows the animated logo; no winner keeps the 流 title
  el.classList.remove('on', 'out'); el.hidden = false; void el.offsetWidth; el.classList.add('on');
  document.body.classList.add('celebrating');
  clearTimeout(winTitleT);
  const hold = win ? WIN_TOUR : DRAW_HOLD;
  winTitleT = setTimeout(() => { el.classList.add('out'); document.body.classList.remove('celebrating'); winTitleT = setTimeout(() => { el.hidden = true; el.classList.remove('on', 'out'); }, 460); }, hold - 150);
  if (win) fireworks(mine ? 14 : 8, mine);
}

// ---------- a new level: the level's own figure makes its entrance (levels.js, the same ones as on the website) ----------
// The score card lands first and is there to be read; then this opens over it, names the level with fireworks, and goes
// away again to the score card. A tap moves it along. It waits for nobody: only the player who reached the level sees it.
const lvUp = { on: false, told: false, next: null, fx: undefined, t: 0, at: 0 };
const LV_WAIT = 1700, LV_HOLD = 4600;
function levelUpSoon(rung, unlocks = []) {
  lvUp.next = { rung, unlocks };
  const i = new Image(); i.src = PR.levelArt(rung.n); import('./levels.js').catch(() => {});   // ready before it's needed
  clearTimeout(lvUp.t); lvUp.t = setTimeout(openLevelUp, LV_WAIT);
}
async function openLevelUp() {
  clearTimeout(lvUp.t); const go = lvUp.next; if (!go) return; lvUp.next = null;
  const el = $('levelUp'), pic = $('lvPic'), { rung: r, unlocks } = go;
  lvUp.on = true; lvUp.told = false; lvUp.at = performance.now();
  $('lvName').textContent = r.title; $('lvLine').textContent = 'Level ' + r.n + ' of 10 · ' + r.realm;
  $('lvGift').textContent = unlocks.length ? 'Unlocked: ' + unlocks.map(u => u.name).join(', ') : ''; $('lvGift').hidden = !unlocks.length;
  pic.src = PR.levelArt(r.n); pic.alt = r.title; pic.style.visibility = 'hidden';
  el.classList.remove('told', 'out'); el.hidden = false; document.body.classList.add('levelup'); el.focus({ preventScroll: true });
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (lvUp.fx === undefined && !calm) try { lvUp.fx = (await import('./levels.js')).makeEntrances(el, pic); } catch (e) { lvUp.fx = null; }
  if (!lvUp.on) return;
  if (calm || !lvUp.fx) { pic.style.visibility = ''; lvUp.t = setTimeout(tellLevelUp, 500); return; }
  lvUp.t = setTimeout(tellLevelUp, 9500);   // named even if the phone stops drawing
  lvUp.fx.play(PR.levelArt(r.n).split('/').pop().replace('.webp', ''), tellLevelUp);
}
function tellLevelUp() {
  if (!lvUp.on || lvUp.told) return; lvUp.told = true;
  $('levelUp').classList.add('told'); callSound(true); fireworks(12, true);
  clearTimeout(lvUp.t); lvUp.t = setTimeout(closeLevelUp, LV_HOLD);
}
function closeLevelUp() {
  if (!lvUp.on) return; lvUp.on = false; clearTimeout(lvUp.t);
  const el = $('levelUp'); el.classList.add('out'); FW.rockets = FW.rockets.filter(r => performance.now() > r.at); FW.crackers = [];
  lvUp.t = setTimeout(() => { el.hidden = true; el.classList.remove('told', 'out'); document.body.classList.remove('levelup'); if (lvUp.fx) lvUp.fx.stop(); if (lvUp.next) lvUp.t = setTimeout(openLevelUp, 300); }, 520);
}
// a tap: first it skips to the name, then it goes back to the score card
function nudgeLevelUp() {
  if (!lvUp.on || performance.now() - lvUp.at < 900) return;
  if (!lvUp.told) { if (lvUp.fx) lvUp.fx.stop(); $('lvPic').style.visibility = ''; tellLevelUp(); lvUp.at = performance.now() - 200; } else closeLevelUp();
}
$('levelUp').addEventListener('click', nudgeLevelUp);
addEventListener('keydown', e => { if (lvUp.on && ['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); nudgeLevelUp(); } }, true);
addEventListener('resize', () => { if (lvUp.on && !lvUp.told && lvUp.fx) { lvUp.fx.stop(); $('lvPic').style.visibility = ''; tellLevelUp(); } });
// a quick tap on "Next hand" doesn't lose the moment: it opens now, and the button works again after it
$('nextBtn').addEventListener('click', e => { if (lvUp.next) { e.stopImmediatePropagation(); e.preventDefault(); openLevelUp(); } }, true);
// for a look at any level without playing up to it: add ?celebrate=7 to the game's address
{ const n = Number(new URLSearchParams(location.search).get('celebrate')); if (n >= 2 && n <= 10) setTimeout(() => levelUpSoon(PR.rung(n), PR.UNLOCKS.filter(u => u.at === n)), 1500); }

// fireworks: rockets with sparking trails that burst into red-and-gold peonies, golden willows that droop and
// fade, and strings of firecrackers popping along the bottom corners, with booms and crackle to match
const FW = { run: false, parts: [], rockets: [], crackers: [], t0: 0, raf: 0 };
function fireworks(bursts, big) {
  const cv = $('fireworks'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!cv || reduce) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = innerWidth, H = innerHeight, now = performance.now();
  const PAL = [['#ff3b30', '#ffd479'], ['#ffcf5a', '#fff3c4'], ['#ff5a3c', '#ffb347'], ['#e8283a', '#ffe08a'], ['#ffd479', '#ff7a45'], ['#7fe0b0', '#ffe9a8']];
  for (let i = 0; i < bursts; i++) {
    const at = now + 150 + i * ((WIN_TOUR - 900) / bursts) + Math.random() * 120;   // spread over the whole show
    const x = W * (0.12 + Math.random() * 0.76), y = H * (0.12 + Math.random() * 0.34);
    FW.rockets.push({ at, x0: x + (Math.random() - 0.5) * 80, x, y, y0: H + 10, dur: 520 + Math.random() * 220, pal: PAL[i % PAL.length], kind: i % 3 === 2 ? 'willow' : 'peony', boomed: false, lastTrail: 0 });
  }
  // firecracker strings: rapid pops climbing up from both bottom corners
  const pops = big ? 46 : 26;
  for (let i = 0; i < pops; i++) {
    const side = i % 2, k = Math.floor(i / 2);
    FW.crackers.push({ at: now + 60 + k * ((WIN_TOUR - 700) / (pops / 2)) + Math.random() * 40, x: side ? W - 26 - Math.random() * 30 : 26 + Math.random() * 30, y: H - 30 - k * (H * 0.5 / (pops / 2)) - Math.random() * 10, done: false });
  }
  crackle(pops, big);
  if (FW.run) return;
  FW.run = true;
  const spark = (x, y, vx, vy, c, life, size, drag, grav, trail) => FW.parts.push({ x, y, vx, vy, c, life, max: life, size, drag, grav, trail, px: x, py: y });
  const step = t => {
    const dt = Math.min(0.05, (t - (FW.last || t)) / 1000); FW.last = t;
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    // rockets climbing, then bursting
    for (const r of FW.rockets) {
      if (r.boomed || t < r.at) continue;
      const k = Math.min(1, (t - r.at) / r.dur), e = 1 - Math.pow(1 - k, 3);
      const x = r.x0 + (r.x - r.x0) * e, y = r.y0 + (r.y - r.y0) * e;
      if (t - r.lastTrail > 16) { r.lastTrail = t; spark(x, y, (Math.random() - 0.5) * 30, 40 + Math.random() * 40, '#ffd9a0', 0.45, 1.6, 0.9, 60, false); }
      if (k >= 1) {
        r.boomed = true; boom(r.kind === 'willow');
        const n = r.kind === 'willow' ? 70 : 90, sp = r.kind === 'willow' ? 190 : 260;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + Math.random() * 0.08, v = sp * (0.55 + Math.random() * 0.5);
          spark(x, y, Math.cos(a) * v, Math.sin(a) * v, i % 3 ? r.pal[0] : r.pal[1], r.kind === 'willow' ? 2.1 : 1.35, r.kind === 'willow' ? 1.8 : 2.2, r.kind === 'willow' ? 0.975 : 0.955, r.kind === 'willow' ? 70 : 110, true);
        }
        for (let i = 0; i < 14; i++) spark(x, y, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, '#fffbe6', 0.35, 3.2, 0.9, 0, false);
      }
    }
    // firecrackers: a white flash and a scatter of red paper and sparks
    for (const f of FW.crackers) {
      if (f.done || t < f.at) continue;
      f.done = true;
      for (let i = 0; i < 9; i++) { const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 140; spark(f.x, f.y, Math.cos(a) * v, Math.sin(a) * v, i < 3 ? '#fff6d8' : i < 6 ? '#ffcf5a' : '#e8283a', 0.35 + Math.random() * 0.4, 2, 0.92, 200, false); }
      spark(f.x, f.y, 0, 0, '#ffffff', 0.12, 9, 1, 0, false);
    }
    for (let i = FW.parts.length - 1; i >= 0; i--) {
      const p = FW.parts[i];
      p.life -= dt; if (p.life <= 0) { FW.parts.splice(i, 1); continue; }
      p.px = p.x; p.py = p.y;
      p.vx *= Math.pow(p.drag, dt * 60); p.vy = p.vy * Math.pow(p.drag, dt * 60) + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const a = Math.max(0, p.life / p.max), tw = p.trail ? 0.75 + 0.25 * Math.sin(t / 40 + i) : 1;
      ctx.globalAlpha = Math.min(1, a * 1.4) * tw;
      if (p.trail) { ctx.strokeStyle = p.c; ctx.lineWidth = p.size * a + 0.4; ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const pending = FW.rockets.some(r => !r.boomed) || FW.crackers.some(f => !f.done);
    if (FW.parts.length || pending) FW.raf = requestAnimationFrame(step);
    else { FW.run = false; FW.rockets = []; FW.crackers = []; FW.last = 0; ctx.clearRect(0, 0, W, H); }
  };
  FW.raf = requestAnimationFrame(step);
}
// sounds: a deep boom with a sparkling tail for each burst, a rattle of firecrackers underneath
function noiseBuf() {
  if (FW.nb) return FW.nb;
  const b = audio.createBuffer(1, audio.sampleRate * 0.6, audio.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (FW.nb = b);
}
function boom(soft) {
  if (!audio || muted) return;
  const t = audio.currentTime, src = audio.createBufferSource(), lp = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = noiseBuf(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(soft ? 500 : 900, t); lp.frequency.exponentialRampToValueAtTime(90, t + 0.5);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(soft ? 0.35 : 0.55, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  src.connect(lp); lp.connect(g); g.connect(audio.destination); src.start(t); src.stop(t + 0.6);
  const o = audio.createOscillator(), og = audio.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.35);
  og.gain.setValueAtTime(0.3, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  o.connect(og); og.connect(audio.destination); o.start(t); o.stop(t + 0.42);
  // the sparkle as the stars fall
  for (let i = 0; i < 10; i++) {
    const s = audio.createBufferSource(), hp = audio.createBiquadFilter(), sg = audio.createGain(), at = t + 0.15 + Math.random() * 0.9;
    s.buffer = noiseBuf(); hp.type = 'highpass'; hp.frequency.value = 5000;
    sg.gain.setValueAtTime(0.0001, at); sg.gain.exponentialRampToValueAtTime(0.05, at + 0.003); sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.04);
    s.connect(hp); hp.connect(sg); sg.connect(audio.destination); s.start(at, Math.random() * 0.4); s.stop(at + 0.05);
  }
}
function crackle(n, big) {
  if (!audio || muted) return;
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  const t0 = audio.currentTime + 0.06;
  for (let i = 0; i < n * 2; i++) {
    const at = t0 + (i / 2) * ((WIN_TOUR - 700) / 1000 / n) + Math.random() * 0.04, s = audio.createBufferSource(), bp = audio.createBiquadFilter(), g = audio.createGain();
    s.buffer = noiseBuf(); bp.type = 'bandpass'; bp.frequency.value = 1400 + Math.random() * 2400; bp.Q.value = 0.8;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(big ? 0.32 : 0.22, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
    s.connect(bp); bp.connect(g); g.connect(audio.destination); s.start(at, Math.random() * 0.5); s.stop(at + 0.07);
  }
}

// ---------- versions: Classic, American and Rummy Rules ----------
const variant = () => (G.VARIANTS[store.get('variant')] ? store.get('variant') : 'classic');
function setVariantPick(v) {
  store.set('variant', v);
  for (const b of document.querySelectorAll('.vpick:not(.tpick) button')) b.setAttribute('aria-checked', String(b.dataset.v === v));
}
for (const b of document.querySelectorAll('#homeVer button')) b.addEventListener('click', () => setVariantPick(b.dataset.v));
setVariantPick(variant());
// the lobby, the menu and the table all show which version this table plays, and the host can change it
let verSig = '';
function renderVersion(st) {
  const host = st && isHost(st), cur = st ? (st.nextVariant || st.variant || 'classic') : variant();
  const sig = [st ? st.phase : '-', host, st && st.variant, st && st.nextVariant].join('|');
  if (sig === verSig) return;
  verSig = sig;
  for (const b of document.querySelectorAll('#lobVer button, #menuVer button')) { b.setAttribute('aria-checked', String(b.dataset.v === cur)); b.disabled = !!st && !host; }
  $('menuVerNote').textContent = !st ? 'Used for your next game.' : !host ? 'The host chooses the version.'
    : st.phase === 'lobby' ? '' : st.nextVariant && st.nextVariant !== st.variant ? (G.VARIANTS[st.nextVariant] + ' starts with the next deal.') : 'A change starts with the next deal.';
  $('lobVerNote').textContent = st && !host ? 'The host chooses the version.' : '';
  $('cardBtn').hidden = !(st ? G.isAmerican(st) || st.nextVariant === 'american' : variant() === 'american');
}
function chooseVersion(v) {
  const st = table && table.state;
  setVariantPick(v);
  if (!st) { verSig = ''; renderVersion(null); return; }
  if (!isHost(st)) return;
  if (st.phase === 'lobby') patch({ variant: v, nextVariant: null });
  else if (v === st.variant) patch({ nextVariant: null });
  else { patch({ nextVariant: v }); toast(G.VARIANTS[v] + (v === 'rummy' ? ' starts' : ' Mahjong starts') + ' with the next deal.'); }
}
for (const b of document.querySelectorAll('#lobVer button, #menuVer button')) b.addEventListener('click', () => chooseVersion(b.dataset.v));
// House Player tier: picked on the start screen for the next table; the host can change it in the lobby
function chooseTier(n) {
  setTierPick(n);
  const st = table && table.state;
  if (st && st.phase === 'lobby' && isHost(st) && !st.test) patch({ botLvl: n });
}
for (const b of document.querySelectorAll('.tpick button')) b.addEventListener('click', () => chooseTier(Number(b.dataset.t)));
setTierPick(tierPick());
// what each level is like to play against: the card behind the "i" on the start screen, and the same words in Rules
const TIER_NOTES = [
  ['Apprentice', 'Makes mistakes and lets some calls go by. Best for learning.'],
  ['Club Player', 'Plays a steady, simple game and rarely misses a call.'],
  ['Master', 'Weighs every discard to finish its hand sooner.'],
  ['Grandmaster', 'Plays like a Master, and avoids discards that could help you win.'],
];
for (const u of document.querySelectorAll('.tierNotes')) u.replaceChildren(...TIER_NOTES.map(([n, t]) => h('li', {}, h('b', { textContent: n + ': ' }), t)));
// The drawer inside the start screen's panel. On a sideways phone it covers the right panel only, so the level switch stays in view.
const drawer = (() => {
  const lob = $('lobby'), d = $('tierInfo'), from = $('tierInfoBtn');
  if (!d) return { paint() {}, invite() {} };
  let timer = 0, opener = from;
  const side = () => matchMedia('(max-height:500px) and (orientation:landscape)').matches;
  const isOpen = () => lob.classList.contains('drawn');
  // what the drawer covers can't be reached until it closes
  const cover = on => { for (const e of lob.children) if (e !== d) e.inert = on && (!side() || e.id === 'seats' || e.classList.contains('row')); };
  const page = rules => { d.classList.toggle('rules', rules); $('dpLevels').inert = $('dpInvite').inert = rules; $('dpRules').inert = !rules; };
  const paint = () => {
    const st = table && table.state, now = (st && st.botLvl) || tierPick(), can = !st || isHost(st);
    const had = $('tierList').contains(document.activeElement);
    $('tierList').replaceChildren(...TIER_NOTES.map(([n, t], i) => h('button', { type: 'button', className: 'cell', role: 'radio', ariaChecked: String(i + 1 === now), disabled: !can, onclick: () => { chooseTier(i + 1); } },
      h('span', { className: 'no', textContent: String(i + 1) }), h('span', { className: 'tx' }, h('span', { className: 'nm', textContent: n }), t), ...(i + 1 === now ? [h('i', { className: 'you', textContent: 'SELECTED' })] : []))));
    if (had) $('tierList').children[now - 1]?.focus({ preventScroll: true });
  };
  const place = () => { d.style.top = lob.scrollTop + 'px'; d.style.height = lob.clientHeight + 'px'; };
  const open = what => {
    const inv = what === 'invite';
    clearTimeout(timer); paint(); page(false);
    $('dpLevels').hidden = inv; $('dpInvite').hidden = !inv; $('dInvNote').textContent = ''; d.setAttribute('aria-labelledby', inv ? 'dInvH' : 'tiH');
    d.hidden = false; place(); $('dpLevels').scrollTop = 0; void d.offsetWidth;
    opener = inv ? null : from;
    lob.classList.add('drawn'); from.setAttribute('aria-expanded', String(!inv)); cover(true); $(inv ? 'dInvBack' : 'tierInfoClose').focus({ preventScroll: true });
  };
  const close = back => {
    if (!isOpen()) return;
    lob.classList.remove('drawn'); from.setAttribute('aria-expanded', 'false'); cover(false);
    clearTimeout(timer); timer = setTimeout(() => { d.hidden = true; }, 360);
    if (back) { const e = opener || $('seats').querySelector('.empty .b-conf') || $('startBtn'); e.focus({ preventScroll: true }); }
  };
  const rules = () => {
    // the version chosen for this table comes first
    const st = table && table.state, v = (st && st.variant) || variant(), body = $('rulesBody').cloneNode(true); body.removeAttribute('id');
    for (const e of body.querySelectorAll('details')) e.open = false;
    const first = body.querySelector('[data-v="' + v + '"]'); if (first) body.prepend(first);
    $('dRulesBody').replaceChildren(body); $('dpRules').scrollTop = 0; page(true); $('dRulesBack').focus({ preventScroll: true });
  };
  from.addEventListener('click', () => (isOpen() && !$('dpLevels').hidden ? close(true) : open('levels')));
  $('dInvBack').addEventListener('click', () => close(true));
  $('tierInfoClose').addEventListener('click', () => close(true));
  $('tierRules').addEventListener('click', rules);
  $('dRulesBack').addEventListener('click', () => { page(false); $('tierRules').focus({ preventScroll: true }); });
  addEventListener('resize', () => { if (isOpen()) { place(); cover(true); } });
  // leaving the start screen puts the drawer away
  new MutationObserver(() => { if (lob.hidden && isOpen()) { close(false); d.hidden = true; } }).observe(lob, { attributes: true, attributeFilter: ['hidden'] });
  // Escape steps back one level: rules, then the drawer; only then does it leave the start screen
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('rules').hidden) $('rules').hidden = true;
    else if (!lob.hidden && isOpen()) { if (d.classList.contains('rules')) $('dRulesBack').click(); else close(true); }
    else return;
    e.stopImmediatePropagation();
  }, true);
  return { paint: () => { if (isOpen()) paint(); }, invite: () => open('invite') };
})();

// the Charleston: choose three tiles, pass them; then vote on a second Charleston
const DIR_WORD = { right: 'right', across: 'across', left: 'left' };
// Online, two people often pass at the same moment. Each pass is written as that player's own note (chp / chv,
// one field per seat, so writes never overwrite each other) and the host's device then moves the tiles.
const chKey = st => st.handNo + '.' + st.ch.round + '.' + st.ch.step + '.' + st.ch.stage;
const chPick = (st, s) => st.ch.picks[s] || (st.chp && st.chp[s] && st.chp[s].k === chKey(st) ? st.chp[s].ids : null);
const chVoted = (st, s) => (s in st.ch.votes) || !!(st.chv && st.chv[s] && st.chv[s].k === chKey(st));
function chPass(st, me, ids) {
  if (table.local) commit(d => G.charlestonPass(d, me, ids));
  else patch({ chp: { [me]: { k: chKey(st), ids } } });
}
function chVote(st, me, yes) {
  if (table.local) commit(d => G.charlestonVote(d, me, yes));
  else patch({ chv: { [me]: { k: chKey(st), yes } } });
}
// fold the players' notes into the table (host, or anyone if the host has gone quiet)
function chApply(d) {
  let any = false;
  for (const s of d.active) {
    if (d.phase !== 'charleston') break;
    const p = d.chp && d.chp[s], v = d.chv && d.chv[s];
    if (d.ch.stage === 'pass' && !d.ch.picks[s] && p && p.k === chKey(d)) any = G.charlestonPass(d, s, p.ids) || any;
    else if (d.ch.stage === 'vote' && !(s in d.ch.votes) && v && v.k === chKey(d)) any = G.charlestonVote(d, s, v.yes) || any;
  }
  return any;
}
function charlestonBar(st, me, out, msg) {
  const ch = st.ch, round = ch.round === 2 ? 'Second Charleston' : 'Charleston';
  const waiting = () => st.active.filter(s => (ch.stage === 'pass' ? !chPick(st, s) : !chVoted(st, s))).map(s => nameOf(st, s));
  if (ch.stage === 'vote') {
    if (chVoted(st, me)) { msg('Waiting for ' + waiting().join(', ') + '…'); return; }
    msg('First Charleston done. Pass again?');
    out.push(btn('Second Charleston', 'go', () => chVote(st, me, true)));
    out.push(btn('Stop and play', '', () => chVote(st, me, false)));
  } else {
    const dir = G.passDir(st);
    if (chPick(st, me)) { msg(round + ': passed ' + dir + '. Waiting for ' + waiting().join(', ') + '…'); return; }
    msg(round + ' · choose 3 tiles to pass ' + DIR_WORD[dir] + ' (' + chSel.length + ' of 3)');
    out.push(btn('Pass 3 ' + dir, 'go', () => { const ids = chSel; chSel = []; chPass(st, me, ids); }, chSel.length !== 3));
  }
  if (!coachOn()) out.push(btn('The card', '', openCardSheet));   // with the coach on, The card is in its drawer
}

// the card: every hand that wins, and the ones your tiles are nearest to
function openCardSheet() { $('menu').hidden = true; renderCardSheet(); $('cardSheet').hidden = false; $('cardClose').focus({ preventScroll: true }); }
$('cardClose').addEventListener('click', () => { $('cardSheet').hidden = true; });
$('cardX').addEventListener('click', () => { $('cardSheet').hidden = true; });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('cardSheet').hidden) $('cardSheet').hidden = true; });
$('cardBtn').addEventListener('click', openCardSheet);
// a hand as real tiles, group by group, each group named underneath (Pair, Pung…); tiles can be marked
// 'need' (faint) when the hand is matched against your own tiles
function cardTileRow(groups) {
  const row = h('div', { className: 'tr' });
  for (const gr of groups) {
    const g = h('div', { className: 'tg' + (gr.color >= 0 ? ' s' + gr.color : '') });
    const ts = h('div', { className: 'tts' });
    for (const sl of gr.slots) { const c = faceCanvas(sl.id != null ? G.kindOf(sl.id) : AMH.faceOfKind(gr.k)); c.className = 'mt' + (sl.need ? ' need' : '') + (sl.joker ? ' jk' : ''); ts.append(c); }
    g.append(ts, h('div', { className: 'tn', textContent: gr.name }));
    row.append(g);
  }
  return row;
}
const handNote = hd => [/\/c/.test(hd.h) ? 'any 3 suits' : /\/b/.test(hd.h) ? 'any 2 suits' : /\/a/.test(hd.h) ? 'any suit' : '',
  /[yzuvw]/.test(hd.h) ? 'any numbers in a row' : /x/.test(hd.h) ? 'any one number' : /[pqr]/.test(hd.h) ? 'any numbers' : '', hd.nj && 'no jokers'].filter(Boolean).join(' · ');
function renderCardSheet() {
  const st = table && table.state, me = st ? mySeat(st) : -1;
  const near = st && G.isAmerican(st) && me >= 0 && st.phase !== 'lobby' ? AMH.bestFits(st.hands[me], st.melds[me], 60) : [];
  const best = new Map(); for (const f of near) if (!best.has(f.cc.hi)) best.set(f.cc.hi, f);
  const top3 = [...best.values()].slice(0, 3);
  const out = [];
  const fret = c => h('span', { className: 'hf ' + c, innerHTML: '<svg viewBox="0 0 40 40"><path d="M2 38V2h36M8 38V8h30M14 32V14h16v10h-8v-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>', 'aria-hidden': 'true' });
  // the points medallion: a gold ring with the value, and a Concealed ribbon beneath when it applies
  const badge = hd => h('div', { className: 'vb' + (hd.C ? ' conc' : '') }, h('div', { className: 'ring' }, h('b', { textContent: String(hd.v) }), h('span', { textContent: 'pts' })), ...(hd.C ? [h('div', { className: 'rib', textContent: 'Concealed', title: 'No calling discards, except for Mahjong' })] : []));
  const section = t => h('div', { className: 'cs' }, h('i'), h('span', { textContent: t }), h('i'));
  const card = (cls, hd, title, sub, row) => h('div', { className: 'ch' + cls }, fret('tl'), fret('tr'), fret('bl'), fret('br'), badge(hd),
    h('div', { className: 'cb' }, h('div', { className: 'cn' }, ...title), ...(sub ? [h('div', { className: 'csub', textContent: sub })] : []), row));
  if (top3.length) {
    out.push(section('Nearest to your tiles'));
    for (const f of top3) {
      const p = AMH.plan(st.hands[me], st.melds[me], f.cc), hd = p.hand;
      const groups = p.groups.map(gr => ({ ...gr, slots: gr.slots.map(sl => ({ id: sl.id, need: sl.id == null, joker: sl.joker })) }));
      out.push(card(' near', hd, [hd.cat + ' · ', h('em', { textContent: f.d ? f.d + (f.d === 1 ? ' tile' : ' tiles') + ' away' : 'complete' })], '', cardTileRow(groups)));
    }
  }
  let cat = '';
  for (const hd of AMH.HANDS) {
    if (hd.cat !== cat) { cat = hd.cat; out.push(section(cat)); }
    const ex = AMH.exampleOf(hd.i), p = AMH.plan([], [], ex);
    const groups = p.groups.map(gr => ({ ...gr, slots: gr.slots.map(() => ({ id: null })) }));
    const note = handNote(hd);
    const title = [h('b', { textContent: hd.id }), ' ' + (hd.hint || hd.cat)];
    out.push(card(best.has(hd.i) && best.get(hd.i).d <= 3 ? ' close' : '', hd, title, note ? 'Example shown: ' + note : '', cardTileRow(groups)));
  }
  $('cardList').replaceChildren(...out);
}

// ---------- the hand coach (American): which card hands your tiles are heading for, lit like piano keys ----------
// The tiles a hand uses glow on the felt in the colour of their group (suit colours as on the card; gold for
// flowers, winds and the white dragon as zero). Unlit tiles aren't used by that hand: good ones to pass or throw.
const COACH_CLR = ['#58a0ff', '#45d08a', '#ff6b5a'], COACH_GOLD = '#ffd36e', COACH_HINT = '#ff8a5c';
const coachOn = () => store.get('coach') !== '0';
let coachSig = '', coachPick = 0, coachHand = -1, coachPlan = null;
function renderCoach(st, me) {
  const box = $('coach');
  const live = st && G.isAmerican(st) && me >= 0 && ['charleston', 'play', 'claim'].includes(st.phase);
  const clear = () => { coachSig = ''; if (stage) { stage.setHints(null); stage.setCoachGhost(null); } };
  // one bar at the bottom: the word Coach while it's off; tap it and it opens, with the ghost tiles on the felt
  box.hidden = !live; box.classList.toggle('on', !!live && coachOn());
  if (!live || !coachOn()) { clear(); return; }
  const hand = st.hands[me], melds = st.melds[me];
  const myTurn = st.phase === 'play' && st.turn === me, passing = st.phase === 'charleston' && st.ch.stage === 'pass' && !chPick(st, me);
  const sig = [myOrder.join(','), melds.length, coachPick, myTurn, passing].join('|');
  if (sig === coachSig) return;
  coachSig = sig;
  // the three nearest different hands on the card; ‹ › steps through them
  const seen = new Set(), opts = [];
  for (const f of AMH.bestFits(hand, melds, 60)) { if (seen.has(f.cc.hi)) continue; seen.add(f.cc.hi); opts.push(f); if (opts.length === 3) break; }
  if (!opts.length) { box.hidden = true; clear(); return; }
  const i = Math.min(coachPick, opts.length - 1);
  const dead = !!opts[i].dead;
  const p = coachPlan = AMH.plan(hand, dead ? [] : melds, opts[i].cc), hd = p.hand;
  box.hidden = false;
  $('coIdx').textContent = (i + 1) + ' / ' + opts.length;
  $('coTitle').textContent = p.need ? hd.cat : 'Mahjong!';
  $('coAway').textContent = (p.need ? ' · ' + p.need + ' away' : ' · complete') + ' · ' + hd.v + ' pts' + (hd.C ? ' · concealed' : '');
  trickCtx = { phase: st.phase, passing, myTurn, jokers: hand.some(id => G.kindOf(id) === 42), shown: melds.length > 0, conc: !!hd.C, dead, need: p.need };

  // a short tip; the suggestion is only shown, never chosen for the player
  const names = ids => ids.map(id => G.kindName(G.kindOf(id))).join(', ');
  let sug = [];
  const and = a => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '');
  // one short line for the player: what to do right now
  const nm = ids => and(ids.map(id => G.kindName(G.kindOf(id))));
  let nudge = '';
  if (dead) nudge = 'Your shown sets can’t win together. Play it safe.';
  else if (passing) { sug = AMH.suggest(hand, melds, 3); nudge = 'Pass ' + nm(sug) + '.'; }
  else if (myTurn && p.need) { sug = AMH.suggest(hand, melds, 1); nudge = 'Throw ' + nm(sug) + '.'; }
  else if (myTurn) nudge = 'You have it. Press Mahjong!';
  else {
    const need = new Map(); for (const gr of p.groups) for (const sl of gr.slots) if (sl.id == null) need.set(gr.k, (need.get(gr.k) || 0) + 1);
    const want = [...need].slice(0, 4).map(([k, n]) => (n > 1 ? n + ' × ' : '') + G.kindName(AMH.faceOfKind(k)));
    nudge = need.size ? 'Watch for ' + and(want.slice(0, 3)) + '.' : 'Your hand is complete.';
  }
  coachNudge = nudge; $('coNudge').textContent = nudge;
  if (stage) {
    // the felt mirrors your rack tile for tile; your tiles that fit are lit in their group's colour
    stage.setCoachGhost(ghostOn() ? mirrorEntries(p) : null);
    const lit = new Map();
    for (const gr of p.groups) if (!gr.exposed) for (const sl of gr.slots) if (sl.id != null) lit.set(sl.id, sl.joker ? COACH_GOLD : gr.color >= 0 ? COACH_CLR[gr.color] : COACH_GOLD);
    for (const id of sug) lit.set(id, COACH_HINT);
    stage.setHints(lit);
  }
}
// which group each rack tile belongs to, and for each unused tile the needed tile it could become
function mirrorPairs(p) {
  const role = new Map(), needs = [];
  p.groups.forEach((gr, g) => { if (gr.exposed) return; for (const sl of gr.slots) if (sl.id != null) role.set(sl.id, { g, k: G.kindOf(sl.id), state: sl.joker ? 'joker' : 'have' }); else needs.push({ g, k: AMH.faceOfKind(gr.k) }); });
  return { role, needs };
}
function mirrorEntries(p) {
  const { role, needs } = mirrorPairs(p), q = [...needs], out = [];
  const meta = g => ({ color: p.groups[g].color >= 0 ? COACH_CLR[p.groups[g].color] : COACH_GOLD, label: p.groups[g].name });
  for (const id of myOrder) {
    const r = role.get(id);
    if (r) out.push({ id, ...r, ...meta(r.g) });
    else { const n = q.shift(); out.push(n ? { id, k: n.k, state: 'need', g: n.g, ...meta(n.g) } : { id, k: G.kindOf(id), state: 'need', g: -1, color: '#8a9a90', label: 'spare' }); }
  }
  for (const n of q) out.push({ id: null, k: n.k, state: 'need', g: n.g, ...meta(n.g) });   // still needed beyond your rack
  return out;
}
// one tap puts your rack in the hand's order: each group together, with a tile to swap where a gap is
function arrangeToCoach() {
  if (!coachPlan) return;
  const { role, needs } = mirrorPairs(coachPlan), unused = myOrder.filter(id => !role.has(id)), order = [];
  coachPlan.groups.forEach((gr, g) => {
    if (gr.exposed) return;
    for (const sl of gr.slots) if (sl.id != null) order.push(sl.id);
    for (let i = needs.filter(n => n.g === g).length; i > 0 && unused.length; i--) order.push(unused.shift());
  });
  myOrder = [...order, ...unused]; coachSig = ''; render();
}
// stepping to another hand on the card re-arranges your rack to match it (American)
function stepCoach(d) {
  coachPick = (coachPick + d) % 3; coachSig = ''; render();
  if (table && table.state && G.isAmerican(table.state)) arrangeToCoach();
}
$('coPrev').addEventListener('click', () => stepCoach(2));
$('coNext').addEventListener('click', () => stepCoach(1));
$('coSort').addEventListener('click', arrangeToCoach);
// the Coach button sits just above your tiles, centred; the coach tab sits on the very bottom edge. Both step aside
// while a card, call, message or panel is up. While the coach is open, the table lifts by its height, and the
// bottom bar's buttons sit just above the tab.
function placeCoach() {
  const box = $('coach');
  const busy = !$('cardSheet').hidden || !$('rules').hidden || !$('menu').hidden || !$('log').hidden || !$('result').hidden
    || !$('lastCard').hidden || !$('chance').hidden || !$('tut').hidden;
  box.classList.toggle('away', busy);
  const shown = !box.hidden && !busy;
  document.body.classList.toggle('coach-dock', shown);
  document.documentElement.style.setProperty('--dockH', (shown ? box.offsetHeight : 0) + 'px');
  if (stage && stage.setCoachLift) stage.setCoachLift(shown ? Math.round(box.offsetHeight * (box.classList.contains('on') ? 0.9 : 0.5)) : 0);
}
setInterval(placeCoach, 150);
$('coCard').addEventListener('click', () => openCardSheet());
// Coach opens the bar and lays the ghost tiles on the felt; the close button (or the bar's words) puts both away
const setCoach = on => { store.set('coach', on ? '1' : '0'); coachSig = ''; syncCoachBtn(); render(); placeCoach(); setTimeout(placeCoach, 320); };
$('coOpen').addEventListener('click', () => setCoach(true));
$('coClose').addEventListener('click', () => setCoach(false));
$('coLine').addEventListener('click', () => setCoach(false));
const ghostOn = () => true;
// tips: the coach's one line says what to do now; tap it for a short tip, which shows for a few seconds. Tips are
// picked for the moment (passing, holding jokers, sets shown, a concealed hand) and mixed with general ones.
let trickCtx = {}, trickI = 0, coachNudge = '', tipShowing = false, tipT = 0;
const TRICKS = {
  pass: ['Keep flowers. Many hands use them.', 'Keep pairs. They can grow into a Pung.', 'Jokers never get passed.'],
  joker: ['Jokers fill Pungs and Kongs, never pairs.', 'Save jokers for the big groups.'],
  shown: ['On your turn, swap a real tile for a joker.', 'Don’t throw others the tiles they need.'],
  conc: ['Concealed: call a discard only to win.'],
  dead: ['Throw tiles nobody else seems to want.'],
  general: ['Three of a tile gone? Stop waiting for it.', 'Watch what others pick up.', 'Easy hands still win games.', 'Open The card to see every hand.'],
};
function showTip() {
  const c = trickCtx;
  const pool = [...(c.passing ? TRICKS.pass : []), ...(c.jokers ? TRICKS.joker : []), ...(c.shown ? TRICKS.shown : []), ...(c.conc ? TRICKS.conc : []), ...(c.dead ? TRICKS.dead : []), ...TRICKS.general];
  $('coLine').textContent = 'Tip: ' + pool[trickI++ % pool.length]; tipShowing = true;
  clearTimeout(tipT); tipT = setTimeout(() => { tipShowing = false; $('coLine').textContent = coachNudge; }, 6000);
}
function syncCoachBtn() { $('coachBtn').setAttribute('aria-pressed', String(coachOn())); }
$('coachBtn').addEventListener('click', () => { store.set('coach', coachOn() ? '0' : '1'); coachSig = ''; syncCoachBtn(); render(); });
syncCoachBtn();

// ---------- the driver: bots and settling calls run on the host's device ----------
// When the host's phone sleeps or the game is in a background tab, its timers slow to a crawl, so if nothing has
// moved for a moment any seated player moves the bots and settles the calls instead. Two devices doing it at once
// is harmless: each move only applies to the table it was made from.
const TAKEOVER = 2500;
document.addEventListener('visibilitychange', () => { if (!document.hidden) drive(); });
function drive() {
  const t = table, st = t && t.state;
  if (!st || st.phase === 'lobby' || st.phase === 'over') return;
  const el = performance.now() - nAt, me = mySeat(st), host = isHost(st);
  // one thing at a time: the next House Player move waits for the tiles from the last one to land, so flights
  // never pile up (lighter on the device). Never more than 3 s, and not at all when the page can't draw.
  const calm = el > 3000 || document.hidden || !stage || !stage.busy || stage.busy() !== true;
  if (st.phase === 'play') {
    const p = st.seats[st.turn];
    // if the host has gone quiet for 9 s, any seated player moves the bot instead
    if (p && p.bot && !document.body.classList.contains('upright') && !document.body.classList.contains('touring') && ((host && el > 900 && calm && performance.now() > tourUntil) || (me >= 0 && el > TAKEOVER))) {
      const n = st.n;
      commit(d => (d.n !== n || d.phase !== 'play' ? false : G.act(d, d.turn, G.botTurn(d, d.turn))));
    }
  } else if (st.phase === 'charleston') {
    const ch = st.ch, notes = st.active.some(s => !st.seats[s].bot && (ch.stage === 'pass' ? !ch.picks[s] && chPick(st, s) : !(s in ch.votes) && chVoted(st, s)));
    if (notes && (host || (me >= 0 && el > 1200))) { const n = st.n; commit(d => (d.n !== n ? false : chApply(d))); return; }
    if (!(host && el > 700 && calm) && !(me >= 0 && el > TAKEOVER)) return;
    const bot = st.active.find(s => st.seats[s].bot && (ch.stage === 'pass' ? !ch.picks[s] : !(s in ch.votes)));
    if (bot == null) return;
    const n = st.n;
    commit(d => {
      if (d.n !== n || d.phase !== 'charleston') return false;
      const a = G.botCharleston(d, bot);
      return a.type === 'pass' ? G.charlestonPass(d, bot, a.ids) : G.charlestonVote(d, bot, a.yes);
    });
  } else {
    const humans = Object.keys(st.elig || {}).filter(s => st.seats[s] && !st.seats[s].bot);
    const answered = s => st.claims && st.claims[s] && st.claims[s].n === st.n;
    const allIn = humans.every(answered) || G.callsIn(st);
    const wait = humans.length ? G.claimMs(st) : 900;
    if ((host && calm && ((allIn && el > (humans.length ? 350 : 900)) || el > wait + 500)) || (!host && me >= 0 && ((allIn && el > 1500) || el > wait + 2000))) {
      const n = st.n; commit(d => (d.n !== n ? false : G.resolveClaims(d, G.botClaim)));
    }
    const left = Math.max(0, Math.ceil((G.claimMs(st) - el) / 1000)) + ' s';
    for (const id of ['count', 'count2', 'count3']) { const c = $(id); if (c) c.textContent = left; }
  }
}
setInterval(drive, 150);   // checked often so the wait for tiles to land adds almost nothing to the pace

// ---------- controls ----------
if (stage) stage.freeRect = () => {
  const W = innerWidth, H = innerHeight, bar = $('bar').getBoundingClientRect();
  let x0 = 0, x1 = W, y0 = Math.max(0, bar.bottom + 4), y1 = H;
  if (!$('review').hidden) y1 = Math.min(y1, $('review').getBoundingClientRect().top);
  else if (document.body.classList.contains('rackon') && !$('rack').hidden) y1 = Math.min(y1, $('rack').getBoundingClientRect().top);
  else { const a = $('actions').getBoundingClientRect(); if (a.height) y1 = Math.min(y1, a.top + a.height * 0.4); }
  const pip = $('pip');
  if (pip.classList.contains('on')) {
    const r = pip.getBoundingClientRect();
    if (r.width && r.left > W * 0.35) x1 = Math.min(x1, r.left); else if (r.height && r.top > H * 0.3) y1 = Math.min(y1, r.top);
  }
  return y1 - y0 > 80 && x1 - x0 > 80 ? { x0, x1, y0, y1 } : null;
};
// tap a tile in your hand to choose it; tap it again on your turn to discard it (3D table and the close-up rack)
function pickTile(id) {
  const st = table && table.state;
  if (!st || st.phase === 'lobby') return;
  const me = mySeat(st);
  if (me < 0 || !st.hands[me].includes(id)) return;
  if (st.phase === 'charleston') {
    if (!st.ch || st.ch.stage !== 'pass' || chPick(st, me)) return;
    if (G.kindOf(id) === 42) { toast('Jokers are never passed. Keep them!'); return; }
    if (chSel.includes(id)) chSel = chSel.filter(x => x !== id);
    else if (chSel.length < 3) chSel = [...chSel, id];
    else toast('You’ve chosen three. Tap one to put it back first.');
    actSig = ''; render(); return;
  }
  if (sel === id && st.phase === 'play' && st.turn === me) { doDiscard(id); return; }
  sel = sel === id ? null : id;
  render();
}
if (stage) {
  stage.onPick = pickTile;
  stage.onDrag = (id, x) => {
    const n = myOrder.length, from = myOrder.indexOf(id);
    if (from < 0) return;
    const to = Math.max(0, Math.min(n - 1, Math.round((x + (n * sc.P) / 2 - sc.P / 2) / sc.P)));
    if (to === from) return;
    myOrder.splice(from, 1); myOrder.splice(to, 0, id);
    render();
  };
  stage.onDrop = () => render();
  stage.onCenter = (id, centre) => {
    const st = table && table.state;
    if (st && st.last && (centre || id === st.last.tile)) { if (cardOpen && cardClaimable && !$('lastCard').hidden) return; if (cardOpen) closeCard(); else openCard(); }
  };
  let focusHinted = false;
  stage.onFocus = on => { if (on && !focusHinted) { focusHinted = true; toast('Drag to look around. Double-tap bare felt to return to your hand.'); } };
  stage.onZoom = z => $('zoomBtn').setAttribute('aria-pressed', String(z > 0.5));
  $('zoomBtn').addEventListener('click', () => stage.setZoom(stage.zoomT > 0.5 ? 0 : 1));
  $('recenterBtn').addEventListener('click', () => { stage.recenter(); if (stage.focused) stage.unfocus(); });
  $('sortBtn').addEventListener('click', sortHand);
  // 2D / 3D: the switch in the top bar (shown once a hand is dealt) and the same choice in the menu
  const setView = (v, quiet) => {
    view2d = v === '2d'; store.set('view', view2d ? '2d' : '3d');
    for (const b of document.querySelectorAll('#viewTog button, #menuView button')) b.setAttribute('aria-checked', String(b.dataset.view === (view2d ? '2d' : '3d')));
    document.body.classList.toggle('v2d', view2d);
    if (!quiet) { rackSig = ''; render(); }
  };
  for (const b of document.querySelectorAll('#viewTog button, #menuView button')) b.addEventListener('click', () => setView(b.dataset.view));
  setView(view2d ? '2d' : '3d', true);
  $('menuView').hidden = !VIEW_2D;
  const env = store.get('env') || 'cafe';
  $('envSel').value = env;
  stage.setEnv($('envSel').value);
  $('envSel').addEventListener('change', e => { stage.setEnv(e.target.value); store.set('env', e.target.value); });
  applyBack();
  if ($('backSel')) $('backSel').addEventListener('change', e => { store.set('back', e.target.value); applyBack(); });
  for (const id of ['envSel', 'backSel']) if ($(id)) dropdown($(id));
}
// keyboard: left and right arrows walk the hand, Enter discards the chosen tile
window.addEventListener('keydown', e => {
  const st = table && table.state;
  if (!st || st.phase === 'lobby' || st.phase === 'over' || /INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) return;
  const me = mySeat(st);
  if (me < 0) return;
  if (e.key === 'Escape' && stage && stage.focused) { stage.unfocus(); return; }
  if (e.key === 'l' || e.key === 'L') { if (cardOpen && cardClaimable && !$('lastCard').hidden) return; if (cardOpen) closeCard(); else openCard(); return; }
  if ((e.key === 'z' || e.key === 'Z') && stage) { stage.setZoom(stage.zoomT > 0.5 ? 0 : 1); return; }
  const hand = myOrder.length === st.hands[me].length ? myOrder : [...st.hands[me]].sort((a, b) => G.kindOf(a) - G.kindOf(b) || a - b);
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const i = hand.indexOf(sel), n = hand.length;
    sel = hand[i < 0 ? (e.key === 'ArrowLeft' ? n - 1 : 0) : (i + (e.key === 'ArrowLeft' ? n - 1 : 1)) % n];
    render(); e.preventDefault();
  } else if (e.key === 'Enter' && sel != null) { doDiscard(sel); e.preventDefault(); }
});
$('nick').value = store.get('nick') || '';
$('nick').addEventListener('input', () => store.set('nick', $('nick').value));
$('code').value = store.get('code') || '';

$('practiceBtn').addEventListener('click', () => {
  const st = G.newTable('SOLO', uid, variant()), bots = Number($('botsN').value) || 3;
  st.born = Date.now();   // tells one solo table's hands apart from the next one's, for progress
  st.botLvl = tierPick();
  st.seats[0] = { uid, name: nick(), bot: false };
  const spots = bots === 1 ? [2] : bots === 2 ? [1, 3] : [1, 2, 3];
  for (const i of spots) st.seats[i] = { uid: 'bot' + i, name: botName(st), bot: true };
  G.startHand(st);
  openTable(null, st);
});
// an invite link fills in its table once: Let's play joins it, and after that the start screen goes back
// to making a brand-new table (a fresh code) every time
var invite = '';
function setInvite(code) {
  invite = code; $('code').value = code;
  $('createBtn').textContent = $('leaveBtn').textContent = $('newYes').textContent = 'Join table ' + code; $('newWhy').textContent = 'Joining another table ends the game you’re playing now.'; $('newBtn').hidden = false;
  $('netNote').textContent = 'You’re invited to table ' + code + '. Type your name, then join.';
}
// an invitation that arrives while the installed game is already open (install.js)
addEventListener('mj:invite', e => {
  if (table && !table.local && table.state && table.state.code === e.detail) return;
  setInvite(e.detail);
  if (!$('intro').hidden) return;
  toast('You’re invited to table ' + e.detail + ($('lobby').hidden ? '. To join it, open the menu and tap Join table.' : '. Tap Back to join it.'));
});
function clearInvite() {
  invite = ''; $('code').value = '';
  $('createBtn').textContent = 'Let’s play'; $('leaveBtn').textContent = $('newYes').textContent = 'Start new game'; $('newWhy').textContent = 'Starting a new game ends the one you’re playing now.'; $('newBtn').hidden = true;
  if (/[?&]table=/.test(location.search) || /^#table-/i.test(location.hash)) {
    const u = new URL(location.href); u.searchParams.delete('table'); if (/^#table-/i.test(u.hash)) u.hash = '';
    try { history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {}
  }
  if (/invited to table/.test($('netNote').textContent)) $('netNote').textContent = '';
}
async function newGame() {
  if (!db) { $('practiceBtn').click(); return; }
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
  const st = G.newTable(code, uid, variant());
  st.born = Date.now();
  st.botLvl = tierPick();
  st.seats[0] = { uid, name: nick(), bot: false };
  try { const ref = db.doc('tables/' + code); await ref.set(st); openTable(ref, st); }
  catch (e) { toast('Could not create a table. You need permission to contribute to this page.'); }
}
$('createBtn').addEventListener('click', () => {
  if (db && invite) { const c = invite; clearInvite(); openTable(db.doc('tables/' + c)); return; }
  newGame();
});
$('newBtn').addEventListener('click', () => { clearInvite(); newGame(); });
$('joinBtn').addEventListener('click', () => {
  const code = $('code').value.trim().toUpperCase();
  if (!db) return;
  if (!/^[A-Z]{4}$/.test(code)) { toast('Enter the four-letter table code.'); return; }
  clearInvite(); openTable(db.doc('tables/' + code));
});
function goHome() {
  const st = table && table.state;
  if (st && !table.local && st.phase === 'lobby') { const me = mySeat(st); if (me >= 0) patch({ seats: { [me]: null } }); }
  closeTable(); render();
}
// Start new game, in the menu, asks first (#mpNew, with Keep playing); then it goes straight to a fresh start screen, which still has Back to the front page. If an
// invitation came in during the game the button says Join table instead, and leads to the front page to join it.
$('newYes').addEventListener('click', async () => {
  if (db && invite) { goHome(); return; }
  const b = $('newYes'); if (b.disabled) return;
  b.disabled = true; try { await newGame(); } finally { b.disabled = false; }
});
$('startBtn').addEventListener('click', () => commit(d => (d.phase === 'lobby' ? G.startHand(d) : false)));
// back from the lobby to the front page (gives up your seat)
$('lobBack').addEventListener('click', goHome);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('lobby').hidden && $('menu').hidden && $('invite').hidden && !document.querySelector('#tut:not([hidden]), #namePanel:not([hidden])')) goHome(); });
$('nextBtn').addEventListener('click', () => commit(d => (d.phase === 'over' ? G.startHand(d) : false)));
$('rulesBtn').addEventListener('click', () => { $('rules').hidden = !$('rules').hidden; $('rules').scrollTop = 0; });
// My journey: the ladder, where you stand, and what the next level asks for
function renderJourney() {
  // the same patterns as the Studio dashboard: KPI tiles, cards on a grid (journey.js), on a card framed like the score card
  const between = !table || !table.state || ['over', 'lobby'].includes(table.state.phase);
  // the frame and the progress panel are the score card's own
  const frame = [...document.querySelectorAll('#result > .fret, #result > .jw')].map(e => e.cloneNode(true));
  const panel = $('resProgPan').cloneNode(true); for (const a of ['id', 'role', 'tabindex', 'aria-label']) panel.removeAttribute(a);
  panel.classList.remove('link'); panel.hidden = false;
  const prog = panel.querySelector('.prog'); prog.removeAttribute('id'); prog.replaceChildren(...progressBody(PR.load(), null));
  const x = $('resClose').querySelector('svg').cloneNode(true);
  JR.renderJourney($('journey'), { frame, panel, x, between, onTest: t => startTest(t), onContinue: takeWaitingTest, onClose: () => { $('journey').hidden = true; } });
}
// (guarded: a page whose markup is a version behind must never lose the rest of the game over a missing button)
if ($('journeyBtn') && $('journey')) {
  $('journeyBtn').addEventListener('click', () => { try { renderJourney(); } catch (e) { /* keep the menu working */ } $('journey').hidden = !$('journey').hidden; });
  // the score card's progress panel opens My journey on top; closing it comes back to the score card
  const pan = $('resProgPan'), openJ = () => { try { renderJourney(); } catch (e) { return; } $('journey').hidden = false; $('journeyClose')?.focus({ preventScroll: true }); };
  if (pan) {
    pan.addEventListener('click', e => { if (!e.target.closest('button')) openJ(); });   // (the test offer's own buttons still work)
    pan.addEventListener('keydown', e => { if (e.target === pan && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openJ(); } });
  }
  if ($('testCard')) $('testCard').addEventListener('click', takeWaitingTest);
  refreshOffers();
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('journey').hidden) $('journey').hidden = true; });
}
{
  const root = document.documentElement, fsBtn = $('fsBtn');
  const req = root.requestFullscreen || root.webkitRequestFullscreen, exit = document.exitFullscreen || document.webkitExitFullscreen;
  // iPhones don't allow pages to go full screen: there the button switches to a focus mode that tucks away the top bar
  const native = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const isFs = () => native() || document.body.classList.contains('focusmode');
  const sync = () => { const on = isFs(); fsBtn.setAttribute('aria-pressed', String(on)); fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen'); fsBtn.title = on ? 'Exit full screen' : 'Full screen';
    $('fsIcon').setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'); };
  const iPhone = /iPhone|iPod/.test(navigator.userAgent);
  // opened from the Home Screen: already full screen, so the button isn't needed
  const installed = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches);
  if (installed) fsBtn.hidden = true;
  const mac = /Mac/.test(navigator.platform || navigator.userAgent) && !iPhone;
  let tipShown = false;
  const focusMode = (on, why) => {
    document.body.classList.toggle('focusmode', on);
    if (on && !tipShown) {
      tipShown = true;
      toast(iPhone ? (NET === 'firebase'
          ? 'iPhone browsers don’t allow full screen. For full screen, tap Share, then Add to Home Screen, and open Mahjong from there. For now the extras are tucked away.'
          : 'iPhone browsers don’t allow full screen, so the extras are tucked away. For true full screen, open the website version and add it to your Home Screen.')
        : 'This window didn’t allow full screen, so the extras are tucked away. For true full screen use your browser’s own: ' + (mac ? 'Control-Command-F' : 'F11') + '.');
    }
  };
  fsBtn.addEventListener('click', async () => {
    if (document.body.classList.contains('focusmode')) { focusMode(false); sync(); return; }
    if (native()) { try { await exit.call(document); } catch (e) {} sync(); return; }
    const allowed = document.fullscreenEnabled !== false || document.webkitFullscreenEnabled === true;
    if (!req || !allowed || iPhone) { focusMode(true); sync(); return; }
    try { const p = req.call(root, { navigationUI: 'hide' }); if (p && p.then) await p; } catch (e) { /* checked below */ }
    // some browsers refuse silently: if nothing changed shortly after, fall back
    setTimeout(() => { if (!native()) focusMode(true); sync(); }, 450);
    sync();
  });
  document.addEventListener('fullscreenchange', sync); document.addEventListener('webkitfullscreenchange', sync);
}
$('rulesClose').addEventListener('click', () => { $('rules').hidden = true; });
$('soundBtn').setAttribute('aria-pressed', String(!muted));
$('soundBtn').addEventListener('click', () => { muted = !muted; store.set('muted', muted ? '1' : '0'); $('soundBtn').setAttribute('aria-pressed', String(!muted)); });

// tilt-to-look: the phone's orientation moves the viewpoint, like looking through a window
const permsP = window.claude && window.claude.use ? window.claude.use('permissions').catch(() => null) : Promise.resolve(null);
let tiltOff = null;
$('tiltBtn').addEventListener('click', async () => {
  if (!stage) return;
  const b = $('tiltBtn');
  const stop = () => { stage.tilt = false; stage.setHead(0, 0); b.setAttribute('aria-pressed', 'false'); if (tiltOff) tiltOff(); tiltOff = null; };
  if (stage.tilt) { stop(); return; }
  const no = () => { stop(); toast('Tilt is not available on this device or in this app. Drag or move the mouse to look around.'); };
  try {
    const perms = await Promise.race([permsP, new Promise(r => setTimeout(() => r(null), 1200))]);
    if (perms && perms.request) await perms.request(['motion']);
  } catch (e) { /* fall through to the browser's own prompt */ }
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') { no(); return; }
    }
  } catch (e) { no(); return; }
  let got = false, base = null;
  const onTilt = e => {
    if (e.gamma == null || e.beta == null) return;
    got = true;
    if (!base) base = { g: e.gamma, b: e.beta };
    stage.setHead((e.gamma - base.g) / 22, -(e.beta - base.b) / 22);
  };
  window.addEventListener('deviceorientation', onTilt);
  tiltOff = () => window.removeEventListener('deviceorientation', onTilt);
  stage.tilt = true; b.setAttribute('aria-pressed', 'true');
  setTimeout(() => { if (!got && stage.tilt) no(); }, 1500);
});

// ---------- start: keep a game across a republish, then connect to online tables ----------
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ code: table && !table.local && table.state ? table.state.code : null, local: table && table.local ? table.state : null }));
function start(data) {
  if (data && data.local && data.local.phase) openTable(null, data.local);
  else if (data && data.code) pendingCode = data.code;
  render();
}
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});

(async () => {
  const c = window.claude;
  const offline = () => { $('netNote').textContent = 'Let’s play starts a game against House Players.'; };
  if (!c || !c.use) {
    import('./install.js').then(x => x.setupInstall()).catch(() => {});
    // the public website: Firebase, if this copy of the site has been given its setup keys
    const cfg = await import('./firebase-config.js').then(x => x.default).catch(() => null);
    if (!cfg || !cfg.apiKey) { $('netNote').textContent = 'Let’s play starts a game against House Players.'; return; }
    try {
      const { startFirebase } = await import('./net-firebase.js');
      const fb = await startFirebase(cfg);
      db = fb.db; uid = fb.uid; canWrite = true; NET = 'firebase'; revive = fb.revive; sendNote = d => fb.log('feedback', d); sendPiece = fb.piece;
      import('./stats.js').then(S => { STATS = S; S.startStats(fb, { uid, room: store.get('env') || 'cafe' }); }).catch(() => {});
    } catch (e) { $('netNote').textContent = 'Couldn’t reach online tables just now. Practice works, and you can reload to try again.'; return; }
    // an account the studio has blocked keeps practice games but not online tables
    const me2 = await db.doc('customers/' + uid).get().catch(() => null);
    if (me2 && me2.exists && me2.data() && me2.data().blocked) {
      db = null; canWrite = false; NET = 'claude';
      $('netNote').textContent = 'Online tables aren’t available on this account. Practice games still work. Please contact support.'; return;
    }
    $('joinBtn').disabled = false;
    const invited = (new URLSearchParams(location.search).get('table') || '').toUpperCase();
    if (/^[A-Z]{4}$/.test(invited)) setInvite(invited); else $('netNote').textContent = '';
    if (pendingCode && !table) openTable(db.doc('tables/' + pendingCode)); else render();
    return;
  }
  let d = null, u = null;
  try { [d, u] = await Promise.all([c.use('db'), c.use('user')]); } catch (e) { /* treated as offline */ }
  if (u) {
    try {
      const id = await u.id(); if (id) uid = id;
      if ((await u.can('data.write')) === false) canWrite = false;
    } catch (e) { /* keep the local id */ }
  }
  db = d;
  if (!db) { offline(); return; }
  $('joinBtn').disabled = false;
  const hashCode = (location.hash.match(/^#table-([a-z]{4})$/i) || [])[1];
  if (hashCode) setInvite(hashCode.toUpperCase());
  else $('netNote').textContent = canWrite ? '' : 'You can watch tables. To play, ask the owner for permission to contribute.';
  if (pendingCode && !table) openTable(db.doc('tables/' + pendingCode));
  else render();
})();

// ---------- the menu: every control lives behind the button by the logo ----------
{
  const menu = $('menu'), mb = $('menuBtn');
  const pages = [...menu.querySelectorAll('.mpg')], main = $('mpMain');
  // the rows say what is chosen now, so nobody has to open a page to find out
  const values = () => {
    const st = table && table.state, room = $('envSel').selectedOptions[0];
    $('mSetupVal').textContent = [G.VARIANTS[(st && st.variant) || variant()], room && room.textContent].filter(Boolean).join(' · ');
    try { $('mJourneyVal').textContent = 'Level ' + (PR.load().level || 1); } catch (e) { $('mJourneyVal').textContent = ''; }
  };
  let from = null;
  const show = (pg, how) => {
    for (const p of pages) { p.hidden = p !== pg; p.classList.remove('in', 'out'); }
    if (how) { pg.classList.add(how); pg.addEventListener('animationend', () => pg.classList.remove(how), { once: true }); }
    menu.scrollTop = 0; if (pg === main) values();
  };
  const back = () => { show(main, 'out'); if (from) from.focus({ preventScroll: true }); };
  const setOpen = open => { if (open) show(main); menu.hidden = !open; mb.setAttribute('aria-expanded', String(open)); };
  mb.addEventListener('click', e => { e.stopPropagation(); setOpen(menu.hidden); });
  // actions close the menu; pages, switches and on/off rows keep it open
  menu.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.page) { from = b; const pg = $(b.dataset.page); show(pg, 'in'); pg.querySelector('.mback, #keepBtn').focus({ preventScroll: true }); return; }
    if (b.classList.contains('mback')) { back(); return; }
    if (b.closest('.vpick, form') || (b.hasAttribute('aria-pressed') && !b.closest('.mq'))) return;
    setTimeout(() => setOpen(false), 120);
  });
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !mb.contains(e.target)) setOpen(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { if (main.hidden) back(); else { setOpen(false); mb.focus(); } } });
}

// ---------- feedback: name, email and a short comment, sent to the studio's dashboard (Firestore 'feedback', staff only) ----------
if ($('feedForm')) {
  const form = $('feedForm'), name = $('fbName'), email = $('fbEmail'), text = $('fbText'), err = $('fbErr'), send = $('fbSend'), done = $('fbDone');
  const count = () => { $('fbCount').textContent = text.value.length + ' of 200 characters'; };
  const fail = (el, words) => { err.textContent = words; for (const x of [name, email, text]) x.toggleAttribute('aria-invalid', false); if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); } };
  text.addEventListener('input', count);
  // screenshots and videos: picked from the phone, shown as small pictures, each with a remove button
  let files = [], AT = null; const pick = $('fbPick'), add = $('fbAdd'), box = $('fbFiles'), extra = $('fbNote');
  const drawFiles = () => {
    box.replaceChildren(...files.map((f, i) => {
      const li = document.createElement('li'), m = document.createElement(f.video ? 'video' : 'img'); m.src = f.url + (f.video ? '#t=0.1' : ''); if (f.video) { m.muted = true; m.playsInline = true; m.preload = 'metadata'; } else m.alt = f.name;
      const x = document.createElement('button'); x.type = 'button'; x.className = 'fbx'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + f.name); x.onclick = e => { e.stopPropagation();   /* this button is about to go, and the menu would take that for a tap outside it */ URL.revokeObjectURL(f.url); files.splice(i, 1); drawFiles(); add.focus({ preventScroll: true }); };
      li.append(m); if (f.video) li.insertAdjacentHTML('beforeend', '<svg class="play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>'); li.append(x); return li;
    }));
    add.hidden = files.length >= 3; add.textContent = files.length ? 'Add another' : 'Add a screenshot or video';
  };
  add.addEventListener('click', () => { fail(null, ''); pick.click(); });
  pick.addEventListener('change', async () => {
    const got = [...pick.files]; pick.value = ''; if (!got.length) return; add.disabled = true; add.textContent = 'Adding…'; let words = '';
    try {
      AT = AT || await import('./attach.js');
      for (const g of got) { if (files.length >= AT.MAX_FILES) { words = 'You can add up to 3.'; break; } try { const f = await AT.prepare(g); files.push({ ...f, url: URL.createObjectURL(f.blob) }); } catch (x) { words = x.message; } }
    } catch (x) { words = 'Couldn’t add that just now. Check your connection and try again.'; }
    add.disabled = false; drawFiles(); if (words) err.textContent = words; box.scrollIntoView({ block: 'nearest' });
  });
  form.addEventListener('input', e => { e.target.removeAttribute('aria-invalid'); err.textContent = ''; });
  form.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });   // typing never reaches the game's own keys
  // opening the page again after a thank-you starts a fresh note, with the name and email kept
  document.querySelector('[data-page=mpFeed]').addEventListener('click', () => { if (!done.hidden) { done.hidden = true; extra.hidden = true; form.hidden = false; text.value = ''; count(); } fail(null, ''); });
  form.addEventListener('submit', async e => {
    e.preventDefault(); if (send.disabled) return;
    const d = { name: name.value.trim(), email: email.value.trim(), text: text.value.trim().slice(0, 200), status: 'new' };
    if (!d.name) { fail(name, 'Please add your name.'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { fail(email, d.email ? 'That email doesn’t look right. Check it and try again.' : 'Please add your email.'); return; }
    if (!d.text) { fail(text, 'Please write a comment.'); return; }
    if (!sendNote) { fail(null, NET === 'claude' && window.claude ? 'This preview can’t send feedback. It works in the game at playjadetable.com.' : 'Couldn’t send your feedback. Check your connection, reload the game and try again.'); return; }
    if (!navigator.onLine) { fail(null, 'You’re offline. Your note is still here, so try again once you’re connected.'); return; }
    send.disabled = true; send.textContent = 'Sending…'; fail(null, '');
    try {
      const soon = p => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('slow')), 15000))]);
      let ref = null, lost = false;
      // the words always get through: if Firebase doesn't take attachments yet, the note goes without them
      if (files.length && sendPiece) { try { ref = await soon(sendNote({ ...d, files: files.length })); } catch (x) { if (!/permission/i.test(x.code + ' ' + x.message)) throw x; lost = true; } }
      if (!ref) ref = await soon(sendNote(d));
      if (files.length && !lost) { send.textContent = 'Sending 0%'; try { await AT.upload(sendPiece, ref.id, files, p => { send.textContent = `Sending ${Math.round(p * 100)}%`; }); } catch (x) { lost = true; } }
      extra.hidden = !lost; extra.textContent = lost ? `Your comment was sent, but ${files.length > 1 ? 'the pictures or videos' : files[0].video ? 'the video' : 'the picture'} didn’t get through.` : '';
      files.forEach(f => URL.revokeObjectURL(f.url)); files = []; drawFiles();
      form.hidden = true; done.hidden = false; done.focus({ preventScroll: true }); $('menu').scrollTop = 0;
    } catch (x) { fail(null, 'Couldn’t send your feedback just now. Your note is still here, so please try again in a moment.'); }
    send.disabled = false; send.textContent = 'Send feedback';
  });
}

// ---------- Claude's Share and Comments, offered from the menu (and the invite panel) instead of the top bar ----------
var shareCtl = null, shareState = null;
function openShare() { if (shareCtl && shareState) shareCtl.set({ open: !shareState.open }); }
(async () => {
  try {
    const ui = window.claude && window.claude.use ? await window.claude.use('ui') : null;
    if (!ui) return;
    shareCtl = await ui.share({ at: $('menuBtn'), change(x) { shareState = x; for (const id of ['invShare', 'lobShare']) $(id).hidden = !x; } });
    const b = $('commentBtn'); let cs = null;
    const cc = await ui.comment({ at: $('menuBtn'), change(x) { cs = x; b.hidden = !x; } });
    b.addEventListener('click', () => { if (cs && cc) cc.set({ open: !cs.open }); });
  } catch (e) { /* not offered here */ }
})();

// ---------- call history: every Pung, Chow, Kong and Mahjong this game, opened from the bell in the corner ----------
function logCall(st, word, seat, tiles, from, win) {
  const key = st.handNo + '|' + seat + '|' + word + '|' + (tiles ? tiles.join(',') : 'w');
  if (logKeys.has(key)) return;
  logKeys.add(key);
  callLog.push({ hand: st.handNo, word, name: nameOf(st, seat), wind: G.WINDS[G.windOf(st, seat)][0], tiles: tiles ? [...tiles] : null, from, win });
  renderLog();
}
// anyone joining mid-hand still sees the sets already on the table
function seedLog(st) {
  if (!st || !st.melds || st.phase === 'lobby') return;
  for (const s of st.active || []) for (const x of st.melds[s] || []) {
    const word = x.type === 'ckong' ? 'Kong' : setWord(st, x.type);
    const key = st.handNo + '|' + s + '|' + word + '|' + x.tiles.join(',');
    if (!logKeys.has(key)) logCall(st, word, s, x.tiles, setFrom(st, x), false);
  }
}
// which side of the panel is showing: the calls, or the scorecard
let logTab = store.get('logTab') === 'scores' ? 'scores' : 'calls';
function setLogTab(t) {
  logTab = t; store.set('logTab', t);
  $('tabCalls').setAttribute('aria-selected', String(t === 'calls')); $('tabScores').setAttribute('aria-selected', String(t === 'scores'));
  $('logList').hidden = t !== 'calls'; $('scoreList').hidden = t !== 'scores';
  renderLog();
}
function renderScores() {
  const st = table && table.state, box = $('scoreList');
  if (!st || st.phase === 'lobby') { box.replaceChildren(h('div', { className: 'empty', textContent: 'Scores appear here once the first hand is dealt.' })); return; }
  const me = mySeat(st), seats = st.active.slice().sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0));
  const top = st.scores[seats[0]] || 0, anyPts = seats.some(s => st.scores[s]);
  const stand = h('table', { className: 'stand' }, h('tbody', {}, ...seats.map((s, i) => h('tr', { className: anyPts && (st.scores[s] || 0) === top ? 'lead' : '' },
    h('td', { textContent: String(i + 1) }),
    h('td', {}, h('span', { className: 'w', textContent: G.WINDS[G.windOf(st, s)][0] }), nameOf(st, s), ...(s === me ? [h('span', { className: 'you', textContent: 'YOU' })] : [])),
    h('td', { textContent: String(st.scores[s] || 0).replace('-', '−') })))));
  const hist = (st.history || []).slice().reverse();
  const out = [h('div', { className: 'hn', textContent: 'Standings · hand ' + (st.handNo || 1) }), stand, h('div', { className: 'hn', textContent: 'Hand by hand' })];
  if (!hist.length) out.push(h('div', { className: 'empty', textContent: 'No hands finished yet. Each win (or a hand nobody wins) is added here.' }));
  for (const e of hist) {
    if (e.draw) { out.push(h('div', { className: 'hand draw' }, h('span', { className: 'no', textContent: 'Hand ' + e.h }), h('span', { className: 'wn', textContent: 'Nobody won · the wall ran out' }), h('span', { className: 'pts', textContent: '' }))); continue; }
    const gain = e.pay && e.pay[e.w] != null ? e.pay[e.w] : 0;
    out.push(h('div', { className: 'hand' },
      h('span', { className: 'no', textContent: 'Hand ' + e.h }),
      h('span', { className: 'wn', textContent: nameOf(st, e.w) + ' won' }),
      h('span', { className: 'pts', textContent: '+' + gain }),
      h('span', { className: 'how', textContent: (e.self ? 'Drew the winning tile' : 'On ' + nameOf(st, e.from) + '’s discard') + (e.am ? ' · ' + (e.items || []).join(', ') + ' · ' + e.pts + ' points' : ' · ' + e.fan + ' fan' + (e.items && e.items.length ? ' · ' + e.items.join(', ') : '')) })));
  }
  box.replaceChildren(...out);
}
function renderLog() {
  const open = !$('log').hidden;
  if (open && logTab === 'scores') renderScores();
  if (open) logSeen = callLog.length;
  const unseen = callLog.length - logSeen;
  $('logBadge').hidden = unseen <= 0; $('logBadge').textContent = unseen > 9 ? '9+' : String(unseen);
  if (!open) return;
  const list = $('logList');
  if (!callLog.length) { list.replaceChildren(h('div', { className: 'empty', textContent: 'No calls yet. Pungs, Chows, Kongs and wins will appear here.' })); return; }
  const out = []; let hand = null;
  for (let i = callLog.length - 1; i >= 0; i--) {
    const e = callLog[i];
    if (e.hand !== hand) { hand = e.hand; out.push(h('div', { className: 'hn', textContent: 'Hand ' + e.hand })); }
    out.push(h('div', { className: 'ent' + (e.win ? ' win' : '') },
      h('span', { className: 'word', textContent: e.word }),
      h('span', { className: 'nm' }, h('span', { className: 'w', textContent: e.wind }), e.name),
      h('div', { className: 'fr', textContent: e.from }),
      ...(e.tiles ? [tileRow([{ tiles: e.tiles }])] : [])));
  }
  list.replaceChildren(...out);
}
{
  const lg = $('log'), lb = $('logBtn');
  const setOpen = open => { lg.hidden = !open; lb.setAttribute('aria-expanded', String(open)); if (open) { $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); } renderLog(); };
  lb.addEventListener('click', e => { e.stopPropagation(); setOpen(lg.hidden); });
  $('logClose').addEventListener('click', () => setOpen(false));
  $('tabCalls').addEventListener('click', () => setLogTab('calls')); $('tabScores').addEventListener('click', () => setLogTab('scores'));
  setLogTab(logTab);
  document.addEventListener('pointerdown', e => { if (!lg.hidden && !lg.contains(e.target) && !lb.contains(e.target)) setOpen(false); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !lg.hidden) { setOpen(false); lb.focus(); } });
  renderLog();
}

// ---------- whenever you have a play to make, bring your whole hand into view under the card ----------
var playView = null;   // the view you had before, restored when the moment passes
function syncPlayView() {
  if (!stage) return;
  const lc = $('lastCard'), ch = $('chance');
  const moment = (!lc.hidden && !!lc.querySelector('.calls')) || !ch.hidden;
  document.body.classList.toggle('playing-call', moment);
  // the camera only moves for a moment that holds: a card that opens and closes again within a fraction of a
  // second (a copy of the table arriving late) doesn't swing the view in and out
  clearTimeout(playViewT);
  if (moment !== !!playView) { playViewT = setTimeout(applyPlayView, moment ? 180 : 350); return; }
}
var playViewT = 0;
function applyPlayView() {
  const lc = $('lastCard'), ch = $('chance');
  const moment = (!lc.hidden && !!lc.querySelector('.calls')) || !ch.hidden;
  if (moment && !playView) {
    playView = { zoom: stage.zoomT };
    if (stage.focused) stage.unfocus();
    stage.setZoom(1); stage.setPlay(true);
  } else if (!moment && playView) {
    const z = playView.zoom; playView = null;
    stage.setPlay(false);
    if (!stage.focused) stage.setZoom(z);
  }
}

// copy the invite code (clipboard writes are allowed from a click)
$('copyCode').addEventListener('click', () => shareInvite($('dInvNote')));

// keep the name and its pencil centred in the plaque: the field is sized to the name it holds
{
  const nk = $('nick'), meas = document.createElement('span');
  meas.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;left:-9999px;top:0';
  document.body.append(meas);
  const fit = () => {
    nk.classList.toggle('empty', !nk.value);
    nk.style.fontSize = '';
    const cs = getComputedStyle(nk); meas.style.font = cs.font; meas.style.letterSpacing = cs.letterSpacing;
    meas.textContent = nk.value || nk.placeholder;
    // a long name shrinks just enough to stay inside the plaque
    const row = nk.parentElement, room = row.clientWidth * .96 - row.firstElementChild.offsetWidth - parseFloat(getComputedStyle(row).columnGap || 0) - 4;
    let w = meas.getBoundingClientRect().width;
    if (room > 0 && w > room) { nk.style.fontSize = parseFloat(cs.fontSize) * room / w + 'px'; w = room; }
    nk.style.width = Math.ceil(w + 4) + 'px';
  };
  nk.addEventListener('input', fit); window.addEventListener('resize', fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  fit();
}

// the opening: the room fades up and the crest fades in large, then settles; replayed each time; tap to skip
function playLogo() {
  const it = $('intro'); if (!it) return;
  it.classList.remove('play'); void it.offsetWidth; it.classList.add('play');
}
function skipIntro() {
  const it = $('intro'); if (!it || !it.classList.contains('play')) return;
  for (const a of it.getAnimations({ subtree: true })) { const t = a.effect && a.effect.getComputedTiming(); if (t && t.iterations !== Infinity) a.finish(); }
}
$('intro').addEventListener('pointerdown', skipIntro);
document.addEventListener('keydown', e => { if (!$('intro').hidden && e.key !== 'Tab') skipIntro(); });
$('haveCode').addEventListener('click', () => { const r = $('codeRow'), open = r.hidden; r.hidden = !open; $('haveCode').setAttribute('aria-expanded', String(open)); if (open) { $('code').focus(); keepAboveKeyboard(); } });
// The start screen doesn't scroll, so when the phone's keyboard opens we slide its content up just enough
// that the box you're typing in (and its Join button) sits clear above the keyboard, then slide back after.
function keepAboveKeyboard() {
  const col = document.querySelector('#intro .scol'), el = document.activeElement;
  if (!col) return;
  if (!el || !el.matches || !el.matches('#intro input')) { col.style.transform = ''; return; }
  const vv = window.visualViewport, visBottom = vv ? vv.offsetTop + vv.height : innerHeight;
  const cur = parseFloat((col.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
  const target = el.id === 'code' ? $('codeRow') : el.closest('.plaque') || el;
  const bottom = target.getBoundingClientRect().bottom - cur;      // where it sits with no slide
  const need = Math.max(0, bottom + 16 - visBottom);
  col.style.transform = need ? `translateY(${-Math.round(need)}px)` : '';
}
for (const id of ['code', 'nick']) {
  $(id).addEventListener('focus', () => { keepAboveKeyboard(); setTimeout(keepAboveKeyboard, 350); setTimeout(keepAboveKeyboard, 800); });
  $(id).addEventListener('blur', () => setTimeout(keepAboveKeyboard, 50));
}
if (window.visualViewport) { visualViewport.addEventListener('resize', keepAboveKeyboard); visualViewport.addEventListener('scroll', keepAboveKeyboard); }
playLogo();

// ---------- live camera and voice at the table ----------
// Switched off for now (not ready): no camera or mic buttons, no permission prompts, no live pictures.
// Set to true to bring it back.
const AV_ON = false;
// Inside Claude the table's live channel is the platform's room; on the website it's direct WebRTC links between players (net-rtc.js).
// Either way each player's camera is sent as small JPEG frames (about 4 a second)
// and their voice as 8 kHz telephone-quality audio in third-of-a-second packets, over the table's live channel.
// Everything is matched to a seat by the sender's account id stamped by the platform, never by what a message claims.
const avOnline = () => !!(table && !table.local && AV.room);
function avatarFor(s, mine) {
  let el = AV.avEls[s];
  if (!el) { el = AV.avEls[s] = h('span', { className: 'av', hidden: true }, h('img', { alt: '' }), h('i', { className: 'live', textContent: 'LIVE' })); }
  const fresh = AV.lastFrame[s] && performance.now() - AV.lastFrame[s] < 3500;
  el.hidden = !fresh; el.classList.toggle('me', !!mine);
  el.querySelector('.live').hidden = !mine;
  el.classList.toggle('talk', (AV.talkUntil[s] || 0) > performance.now());
  return el;
}
function avControls() {
  if (!AV.ctl) {
    const cam = h('button', { className: 'avb cam b-rnd', title: 'Camera' }), mic = h('button', { className: 'avb mic b-rnd', title: 'Microphone' });
    cam.setAttribute('aria-label', 'Camera'); mic.setAttribute('aria-label', 'Microphone');
    cam.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 10l5-3v10l-5-3M3 7h12v10H3z"/></svg>';
    mic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    cam.addEventListener('click', e => { e.stopPropagation(); avToggle('cam'); });
    mic.addEventListener('click', e => { e.stopPropagation(); avToggle('mic'); });
    AV.ctl = h('span', { className: 'avc' }, cam, mic);
  }
  AV.camB = AV.camB || AV.ctl.children[0]; AV.micB = AV.micB || AV.ctl.children[1];
  AV.camB.setAttribute('aria-pressed', String(AV.cam)); AV.micB.setAttribute('aria-pressed', String(AV.mic));
  AV.camB.title = AV.cam ? 'Turn camera off' : 'Turn camera on'; AV.micB.title = AV.mic ? 'Mute' : 'Unmute';
  return { children: [AV.camB, AV.micB] };
}
// join the table's own live room while seated at an online table; leave it otherwise
async function avSync(st, me) {
  if (!AV_ON) return;
  AV.st = st; AV.seat = me;
  const want = table && !table.local && st && st.code ? 'mj-' + String(st.code).toLowerCase() : '';
  // on the website, keep a direct connection to each other seated person at the table
  const people = () => [0, 1, 2, 3].map(i => st.seats[i]).filter(p => p && !p.bot).map(p => p.uid);
  if (want === AV.roomName && AV.room && AV.room.setPeers) AV.room.setPeers(me >= 0 ? people() : []);
  if (want === AV.roomName || AV.joining) return;
  if (AV.room) { try { AV.room.leave(); } catch (e) {} AV.room = null; avStop(); }
  AV.roomName = want; if (!want) return;
  AV.joining = true;
  try {
    let lobby = window.claude && window.claude.use ? await window.claude.use('room') : null;
    if (!lobby && NET === 'firebase' && window.RTCPeerConnection) {
      const { rtcRoom } = await import('./net-rtc.js');
      lobby = { join: async () => { const r = rtcRoom(db, String(st.code), uid); r.setPeers(me >= 0 ? people() : []); return r; } };
    }
    if (lobby && AV.roomName === want) {
      const r = await lobby.join(want);
      if (AV.roomName !== want) { r.leave(); return; }
      AV.room = r;
      r.on('av', avHear, () => { AV.room = null; render(); });
      r.onPeers(c => { for (const p of c.left) for (const s in AV.frames) if (AV.frames[s] === p.peer) { delete AV.lastFrame[s]; } render(); });
      render();
      if (store.get('avWanted') === '1') avStart(true).catch(() => {});
    }
  } catch (e) { /* live room unavailable: the game plays without camera and voice */ }
  finally { AV.joining = false; }
}
function seatOfSender(msg) {
  const st = AV.st; if (!st || !st.seats) return -1;
  if (msg.by) { const s = [0, 1, 2, 3].find(i => st.seats[i] && st.seats[i].uid === msg.by); return s ?? -1; }
  return -1;
}
// ---- receiving ----
function avHear(msg) {
  if (msg.sameTab) return;
  const s = seatOfSender(msg), d = msg.data; if (s < 0 || !d || typeof d !== 'object') return;
  if (d.k === 'v' && typeof d.d === 'string' && d.d.startsWith('data:image/jpeg;base64,')) {
    const el = avatarFor(s, false); el.querySelector('img').src = d.d; AV.lastFrame[s] = performance.now(); AV.frames[s] = msg.peer;
    if (el.hidden) render();
  } else if (d.k === 'a' && typeof d.d === 'string') playChunk(s, d.d);
  else if (d.k === 'off') { delete AV.lastFrame[s]; render(); }
}
const ULAW = (() => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) { const u = ~i & 255, sign = u & 128, e = (u >> 4) & 7, m = u & 15; let x = ((m << 3) + 132) << e; x -= 132; t[i] = (sign ? -x : x) / 32768; } return t; })();
function playChunk(s, b64) {
  if (!AV.pctx) { try { AV.pctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
  const ctx = AV.pctx; if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  let bin; try { bin = atob(b64); } catch (e) { return; }
  const n = bin.length, buf = ctx.createBuffer(1, n, 8000), ch = buf.getChannelData(0); let e2 = 0;
  for (let i = 0; i < n; i++) { const v = ULAW[bin.charCodeAt(i)]; ch[i] = v; e2 += v * v; }
  const now = ctx.currentTime; let t = AV.next[s] || 0;
  if (t < now + 0.12 || t > now + 1.2) t = now + 0.18;   // keep the delay short: drop any backlog
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start(t);
  AV.next[s] = t + buf.duration;
  if (Math.sqrt(e2 / n) > 0.02) { AV.talkUntil[s] = performance.now() + 450; const el = AV.avEls[s]; if (el) { el.classList.add('talk'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('talk'), 460); } }
}
// browsers only play sound after a tap: wake the speaker on the first one
document.addEventListener('pointerdown', () => { if (AV.pctx && AV.pctx.state === 'suspended') AV.pctx.resume().catch(() => {}); }, true);
// ---- sending ----
async function avToggle(kind) {
  if (!AV.stream) { store.set('avWanted', '1'); try { await avStart(false); } catch (e) {} return; }
  if (kind === 'cam') AV.cam = !AV.cam; else AV.mic = !AV.mic;
  AV.stream.getVideoTracks().forEach(t => (t.enabled = AV.cam)); AV.stream.getAudioTracks().forEach(t => (t.enabled = AV.mic));
  if (!AV.cam && AV.room) { AV.room.emit('av', { k: 'off' }).catch(() => {}); delete AV.lastFrame[AV.seat]; }
  if (!AV.cam && !AV.mic) { avStop(); store.set('avWanted', '0'); }
  render();
}
async function avStart(quiet) {
  if (!AV_ON) return;
  if (AV.stream || !avOnline()) return;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' }, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    if (!quiet) toast(e && e.name === 'NotFoundError' ? 'No camera or microphone was found on this device.' : 'Camera and microphone aren’t available here. Allow them when asked, or open the game in a web browser rather than the Claude app.');
    return;
  }
  AV.stream = stream; AV.cam = stream.getVideoTracks().length > 0; AV.mic = stream.getAudioTracks().length > 0;
  // video: a hidden element feeds a square canvas, sent as small JPEG frames
  const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.srcObject = stream; vid.play().catch(() => {});
  const cv = document.createElement('canvas'); cv.width = cv.height = 112; const cx = cv.getContext('2d');
  clearInterval(AV.vTimer);
  AV.vTimer = setInterval(() => {
    if (!AV.cam || !AV.room || !vid.videoWidth) return;
    const w = vid.videoWidth, hh = vid.videoHeight, side = Math.min(w, hh);
    cx.save(); cx.translate(112, 0); cx.scale(-1, 1); cx.drawImage(vid, (w - side) / 2, (hh - side) / 2, side, side, 0, 0, 112, 112); cx.restore();
    let q = 0.62, url = cv.toDataURL('image/jpeg', q);
    while (url.length > 3700 && q > 0.25) { q -= 0.08; url = cv.toDataURL('image/jpeg', q); }
    if (url.length > 3900) return;
    AV.room.emit('av', { k: 'v', d: url }).catch(() => {});
    if (AV.seat >= 0) { const el = avatarFor(AV.seat, true); el.querySelector('img').src = url; const was = el.hidden; AV.lastFrame[AV.seat] = performance.now(); if (was) render(); }
  }, 250);
  // voice: 8 kHz mu-law, about a third of a second per packet, only while you're talking
  try {
    const ctx = AV.actx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream), proc = AV.proc = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain();
    mute.gain.value = 0; src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    const ratio = ctx.sampleRate / 8000; let acc = [], pos = 0;
    proc.onaudioprocess = ev => {
      const inp = ev.inputBuffer.getChannelData(0);
      for (; pos < inp.length; pos += ratio) { const a = Math.floor(pos), b = Math.min(inp.length - 1, Math.floor(pos + ratio)); let sum = 0; for (let i = a; i <= b; i++) sum += inp[i]; acc.push(sum / (b - a + 1)); }
      pos -= inp.length;
      while (acc.length >= 2600) {
        const chunk = acc.splice(0, 2600); let e2 = 0; for (const v of chunk) e2 += v * v; const rms = Math.sqrt(e2 / chunk.length);
        if (rms > 0.012) AV.hang = 3; else AV.hang = Math.max(0, AV.hang - 1);
        if (!AV.mic || !AV.room || AV.hang === 0) continue;
        let str = ''; for (const v of chunk) str += String.fromCharCode(linToUlaw(v));
        AV.room.emit('av', { k: 'a', d: btoa(str) }).catch(() => {});
        if (AV.seat >= 0 && rms > 0.02) { const el = AV.avEls[AV.seat]; if (el) { el.classList.add('talk'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('talk'), 460); } }
      }
    };
  } catch (e) { /* no voice on this browser; camera still works */ }
  store.set('avWanted', '1');
  render();
}
function linToUlaw(x) {
  let s = Math.max(-1, Math.min(1, x)) * 32767 | 0; const sign = s < 0 ? 0x80 : 0; if (sign) s = -s;
  s = Math.min(s + 132, 32635); let e = 7; for (let m = 0x4000; (s & m) === 0 && e > 0; m >>= 1) e--;
  return ~(sign | (e << 4) | ((s >> (e + 3)) & 15)) & 255;
}
function avStop() {
  clearInterval(AV.vTimer);
  if (AV.stream) AV.stream.getTracks().forEach(t => t.stop());
  if (AV.proc) { AV.proc.onaudioprocess = null; try { AV.proc.disconnect(); } catch (e) {} }
  if (AV.actx) AV.actx.close().catch(() => {});
  if (AV.room) AV.room.emit('av', { k: 'off' }).catch(() => {});
  AV.stream = null; AV.actx = null; AV.proc = null; AV.cam = AV.mic = false;
  if (AV.seat >= 0) delete AV.lastFrame[AV.seat];
}
// hide a player's picture a few seconds after their frames stop arriving
setInterval(() => { const now = performance.now(); for (const s in AV.avEls) { const el = AV.avEls[s]; if (!el.hidden && !(AV.lastFrame[s] && now - AV.lastFrame[s] < 3500)) { el.hidden = true; } } }, 1000);

// ---------- inviting players: the table code, Claude's Share for access, and a ready-to-send invitation ----------
const GAME_URL = 'https://claude.ai/artifact/7GnL5oD3MgYifSUMsWGyYK';
const gameLink = () => NET === 'firebase' ? location.origin + location.pathname + '?table=' + curCode() : GAME_URL + '#table-' + curCode().toLowerCase();
const curCode = () => (table && !table.local && table.state && table.state.code) || '';
async function copyLink(noteEl, quick = false) {
  const link = gameLink();
  try { await navigator.clipboard.writeText(link); toast(quick ? 'Link copied. Text it to a friend.' : 'Invite link copied. Paste it into a text or email.'); if (noteEl) noteEl.textContent = noteEl === $('dInvNote') ? 'Link copied.' : ''; }
  catch (e) {
    if (quick && noteEl !== $('dInvNote')) { openInvite(); return; }    // copying isn't allowed here: show the link so it can be copied by hand
    if (noteEl) noteEl.textContent = link; toast('Copy isn’t available here. The link is shown so you can copy it.');
  }
}
var invSeat = -1;
function openInvite(seat) {
  const c = curCode(); if (!c) { toast('Create a table first, then invite players to it.'); return; }
  if (typeof seat !== 'number' && !$('lobby').hidden) { $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); drawer.invite(); return; }   // on the start screen it is the drawer
  invSeat = typeof seat === 'number' ? seat : -1;
  const st = table && table.state;
  $('invBot').hidden = !(invSeat >= 0 && st && isHost(st) && st.phase === 'lobby' && !st.seats[invSeat]);
  $('invCode').textContent = c; $('invNote').textContent = ''; $('invite').hidden = false;
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false');
}
$('invBot').addEventListener('click', () => { if (invSeat >= 0) patch({ seats: { [invSeat]: { uid: 'bot' + invSeat, name: botName(table.state), bot: true } } }); $('invite').hidden = true; });
$('invClose').addEventListener('click', () => { $('invite').hidden = true; });
$('invShare').addEventListener('click', openShare); $('lobShare').addEventListener('click', openShare);
$('invCopy').addEventListener('click', () => shareInvite($('invNote')));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('invite').hidden) $('invite').hidden = true; });


// tap a player's avatar to open their name and score; it folds away again after a few seconds
for (let v = 0; v < 4; v++) $('who' + v).addEventListener('click', () => {
  const s = +$('who' + v).dataset.seat; if (Number.isNaN(s)) return;
  if (whoOpen.has(s)) whoOpen.delete(s); else { whoOpen.add(s); clearTimeout(whoTimers[s]); whoTimers[s] = setTimeout(() => { whoOpen.delete(s); render(); }, 5000); }
  render();
});
// your own camera picture and the camera / mic buttons, tucked into a small dock at the lower left
function renderDock(me) {
  if (!AV_ON) { $('avDock').hidden = true; return; }
  const d = $('avDock'), show = avOnline() && me >= 0 && !!(table && table.state && table.state.phase !== 'lobby');
  d.hidden = !show; if (!show) return;
  const mine = avatarFor(me, true), live = !mine.hidden;
  let pic = d.querySelector('.me'); if (!pic) { pic = h('span', { className: 'me' }, h('img', { alt: 'Your camera' })); }
  pic.hidden = !live; if (live) pic.querySelector('img').src = mine.querySelector('img').src;
  pic.classList.toggle('talk', mine.classList.contains('talk'));
  const [cam, mic] = avControls().children;
  if (d.children[0] !== pic || d.children[1] !== cam || d.children[2] !== mic) d.replaceChildren(pic, cam, mic);
}

// change your name at any time: it updates the start screen, and your seat if you're at a table
function openName() {
  $('nmIn').value = $('nick').value.trim(); $('nmErr').textContent = ''; $('namePanel').hidden = false;
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); $('nmIn').focus(); $('nmIn').select();
}
$('nameBtn').addEventListener('click', openName);
$('nmClose').addEventListener('click', () => { $('namePanel').hidden = true; });
$('nmIn').addEventListener('input', () => { $('nmErr').textContent = ''; });
$('nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const n = $('nmIn').value.trim().slice(0, 16);
  if (!n) { $('nmErr').textContent = 'Type a name first.'; $('nmIn').focus(); return; }
  $('nick').value = n; store.set('nick', n); $('nick').dispatchEvent(new Event('input'));
  const st = table && table.state, me = st ? mySeat(st) : -1;
  if (st && me >= 0 && st.seats[me]) {
    if (table.local) commit(d => { d.seats[me].name = n; });
    else patch({ seats: { [me]: { ...st.seats[me], name: n } } });
  }
  $('namePanel').hidden = true; toast('You’re now ' + n + ' at the table.');
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('namePanel').hidden) $('namePanel').hidden = true; });

// ---------- close-up rack (upright phones) ----------
// The empty lower part of an upright phone shows your hand again, large: tap to choose, tap again to discard,
// drag a tile sideways to move it in your hand, exactly as on the table.
var rackSig = '', rackDrag = null;
const UPRIGHT = matchMedia('(orientation:portrait) and (max-width:600px)');
function renderRack(st, me) {
  const rack = $('rack'), on = !!stage && (UPRIGHT.matches || view2d) && me >= 0 && st && ['play', 'claim', 'charleston'].includes(st.phase) && myOrder.length > 0;
  document.body.classList.toggle('rackon', on);
  if (!on) { rack.hidden = true; rackSig = ''; if (stage) stage.setLift(0); return; }
  rack.hidden = false;
  const rb = (document.body.classList.contains('playing-call') ? 0 : $('actions').offsetHeight);
  rack.style.bottom = rb + 'px'; document.documentElement.style.setProperty('--rackB', rb + 'px');
  document.documentElement.style.setProperty('--rackTop', rack.offsetHeight + 'px');
  const myTurn = st.phase === 'play' && st.turn === me;
  const picked = id => (st.phase === 'charleston' ? chSel.includes(id) : id === sel);
  const sig = [myOrder.join(','), sel, chSel.join(','), myTurn].join('|');
  if (sig === rackSig) return;
  rackSig = sig;
  rack.classList.toggle('turn', myTurn);
  const row = $('rackTiles');
  row.replaceChildren(...myOrder.map(id => {
    const c = faceCanvas(G.kindOf(id)); c.dataset.id = id; c.className = picked(id) ? 'sel' : '';
    c.setAttribute('role', 'button'); c.setAttribute('aria-label', G.kindName(G.kindOf(id)) + (picked(id) ? ', chosen' : ''));
    return c;
  }));
  requestAnimationFrame(() => {
    document.documentElement.style.setProperty('--rackTop', rack.offsetHeight + 'px');
    // move the table up so it sits in the space above the rack
    if (stage) stage.setLift(Math.round((rack.offsetHeight + rb) * 0.5));
  });
  if (rackDrag && rackDrag.moved) liftDragged();
}
// the tile you're dragging lifts off the rack and follows your finger
function liftDragged() {
  const c = document.querySelector('#rackTiles canvas[data-id="' + rackDrag.id + '"]'); if (!c) return;
  c.classList.add('drag'); c.style.transform = '';
  const r = c.getBoundingClientRect();
  c.style.transform = `translate(${rackDrag.cx - (r.left + r.width / 2)}px, ${rackDrag.cy - (r.top + r.height / 2) - 14}px) scale(1.12)`;
}
UPRIGHT.addEventListener('change', () => render());
(() => {
  const row = $('rackTiles');
  row.addEventListener('pointerdown', e => {
    const c = e.target.closest('canvas'); if (!c) return;
    rackDrag = { id: +c.dataset.id, x: e.clientX, y: e.clientY, moved: false };
    row.setPointerCapture(e.pointerId);
  });
  row.addEventListener('pointermove', e => {
    if (!rackDrag) return;
    if (!rackDrag.moved && Math.hypot(e.clientX - rackDrag.x, e.clientY - rackDrag.y) < 10) return;
    rackDrag.moved = true; rackDrag.cx = e.clientX; rackDrag.cy = e.clientY;
    const me = document.querySelector('#rackTiles canvas.drag');
    if (me) me.style.visibility = 'hidden';           // look past the lifted tile to the one underneath
    const over = document.elementFromPoint(e.clientX, e.clientY), c = over && over.closest && over.closest('#rackTiles canvas');
    if (me) me.style.visibility = '';
    liftDragged();
    if (!c) return;
    const to = myOrder.indexOf(+c.dataset.id), from = myOrder.indexOf(rackDrag.id);
    if (to < 0 || from < 0 || to === from) return;
    myOrder.splice(from, 1); myOrder.splice(to, 0, rackDrag.id);
    render();
  });
  const end = () => {
    const d = rackDrag; rackDrag = null;
    if (d && !d.moved) pickTile(d.id);
    else if (d) { const c = document.querySelector('#rackTiles canvas.drag'); if (c) { c.classList.remove('drag'); c.style.transform = ''; } }
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', () => { rackDrag = null; const c = document.querySelector('#rackTiles canvas.drag'); if (c) { c.classList.remove('drag'); c.style.transform = ''; } });
})();

// ---------- phones play sideways ----------
// Once the hand is dealt, an upright phone shows a "turn your phone" screen over the table; play continues
// as soon as it's turned. Where the browser allows it, the screen is also locked to landscape.
const PHONE_UPRIGHT = matchMedia('(orientation:portrait) and (max-width:600px)');
function syncRotate(st) {
  const s = st || (table && table.state);
  const show = !!s && matchMedia('(orientation:portrait) and (max-width:600px)').matches && ['play', 'claim', 'over', 'charleston'].includes(s.phase);
  $('rotate').hidden = !show;
  document.body.classList.toggle('upright', show);
}
PHONE_UPRIGHT.addEventListener('change', () => { syncRotate(); render(); });
function tryLandscape() { try { const p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
for (const id of ['createBtn', 'newBtn', 'joinBtn', 'startBtn', 'nextBtn', 'revDeal']) { const b = $(id); if (b) b.addEventListener('click', tryLandscape); }

// ---------- quick tour ----------
// Shown once on each device when the first hand is dealt (bots wait until it's closed), and any time from the menu.
const G1 = '#e2c27a', G2 = '#9fe1cb', IV = '#f6efd9';
const tileSvg = (x, y, w, lift = 0, glow = false, label = '') => `<g transform="translate(${x},${y - lift})">${glow ? `<rect x="-4" y="-4" width="${w + 8}" height="${w * 1.3 + 8}" rx="9" fill="none" stroke="${G1}" stroke-width="2.5"/>` : ''}<rect width="${w}" height="${w * 1.3}" rx="6" fill="${IV}"/><rect y="${w * 1.3 - 6}" width="${w}" height="8" rx="3" fill="#2a8a62"/>${label ? `<text x="${w / 2}" y="${w * 0.82}" text-anchor="middle" font-size="${w * 0.55}" font-family="Georgia,serif" fill="#8b1d1d">${label}</text>` : ''}</g>`;
const finger = (x, y) => `<g transform="translate(${x},${y})"><circle r="15" fill="rgba(159,225,203,.18)" stroke="${G2}" stroke-width="2"><animate attributeName="r" values="12;18;12" dur="1.4s" repeatCount="indefinite"/></circle><circle r="5" fill="${G2}"/></g>`;
const TUT = [
  { t: 'Choose, then discard', p: 'Tap a tile to lift it. Tap it again to discard it. Drag a tile sideways to move it around your hand.',
    a: `<svg viewBox="0 0 260 130">${[0, 1, 2, 3, 4].map(i => tileSvg(20 + i * 46, 46, 40, i === 2 ? 16 : 0, i === 2, ['一', '二', '三', '四', '五'][i])).join('')}${finger(132, 92)}</svg>` },
  { t: '15 seconds to call', p: 'When someone throws a tile you can use, a card offers Pung, Chow, Kong or Mahjong. You have 15 seconds to tap one, or tap Pass.',
    a: `<svg viewBox="0 0 260 130"><circle cx="60" cy="65" r="44" fill="none" stroke="rgba(226,194,122,.25)" stroke-width="8"/><circle cx="60" cy="65" r="44" fill="none" stroke="${G1}" stroke-width="8" stroke-linecap="round" stroke-dasharray="276" stroke-dashoffset="70" transform="rotate(-90 60 65)"/><text x="60" y="76" text-anchor="middle" font-size="32" font-family="Georgia,serif" fill="${G1}">15</text><rect x="128" y="30" width="112" height="34" rx="17" fill="#1f7a56" stroke="${G1}"/><text x="184" y="53" text-anchor="middle" font-size="15" font-weight="700" font-family="sans-serif" fill="${IV}">PUNG</text><rect x="128" y="74" width="112" height="34" rx="17" fill="none" stroke="rgba(226,194,122,.6)"/><text x="184" y="97" text-anchor="middle" font-size="15" font-family="sans-serif" fill="${G1}">PASS</text></svg>` },
  { t: 'Look around the table', p: 'Double-tap any tiles to lean in, and again to go closer. Double-tap the bare felt to come back to your hand. Pinch to zoom.',
    a: `<svg viewBox="0 0 260 130"><path d="M30 110 L70 30 L190 30 L230 110 Z" fill="#0f5a41" stroke="${G1}" stroke-width="2"/>${[0, 1, 2].map(i => tileSvg(104 + i * 18, 60, 16)).join('')}<circle cx="130" cy="70" r="34" fill="none" stroke="${G2}" stroke-width="2.5" stroke-dasharray="5 5"><animate attributeName="r" values="26;38;26" dur="2s" repeatCount="indefinite"/></circle>${finger(200, 98)}${finger(60, 98)}</svg>` },
  { t: 'Who’s at the table', p: 'Each player’s name sits on the table in front of their rack, and glows on their turn. Double-tap a name to read it.',
    a: `<svg viewBox="0 0 260 130"><g transform="translate(40,38)"><path d="M14 0 H166 L180 14 V40 L166 54 H14 L0 40 V14 Z" fill="#0f5a41" stroke="${G1}" stroke-width="2.5"><animate attributeName="stroke-opacity" values="1;.4;1" dur="1.6s" repeatCount="indefinite"/></path><circle cx="30" cy="27" r="16" fill="${G1}"/><text x="30" y="34" text-anchor="middle" font-size="18" font-family="Georgia,serif" fill="#1a1205">E</text><text x="56" y="26" font-size="20" font-family="Georgia,serif" fill="${IV}">Mochi*</text><text x="57" y="44" font-size="10" letter-spacing="2" font-family="sans-serif" fill="${G1}">EAST · 12 PTS</text></g></svg>` },
];
let tutI = 0, tutOpen = false;
function showTut(i) {
  tutI = Math.max(0, Math.min(TUT.length - 1, i));
  const s = TUT[tutI];
  $('tutN').textContent = tutI + 1; $('tutT').textContent = s.t; $('tutP').textContent = s.p; $('tutArt').innerHTML = s.a;
  $('tutDots').replaceChildren(...TUT.map((_, j) => h('i', { className: j === tutI ? 'on' : '' })));
  $('tutBack').hidden = tutI === 0; $('tutNext').textContent = tutI === TUT.length - 1 ? 'Let’s play' : 'Next';
}
function openTut() {
  tutOpen = true; document.body.classList.add('touring'); $('tut').hidden = false; showTut(0);
  $('menu').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); $('tutNext').focus();
}
function closeTut() { tutOpen = false; document.body.classList.remove('touring'); $('tut').hidden = true; store.set('tourSeen', '1'); }
$('tutNext').addEventListener('click', () => { if (tutI === TUT.length - 1) closeTut(); else { showTut(tutI + 1); $('tutNext').focus(); } });
$('tutBack').addEventListener('click', () => { showTut(tutI - 1); $('tutNext').focus(); });
$('tutSkip').addEventListener('click', closeTut);
$('tutBtn').addEventListener('click', openTut);
document.addEventListener('keydown', e => { if (!tutOpen) return; if (e.key === 'Escape') closeTut(); else if (e.key === 'ArrowRight') showTut(tutI + 1); else if (e.key === 'ArrowLeft') showTut(tutI - 1); });
function maybeTut(st, me) {
  if (tutOpen || me < 0 || !st || st.phase !== 'play' || store.get('tourSeen')) return;
  openTut();
}

// ---------- inviting: the phone's own share sheet ----------
// Where the browser offers it (phones, tablets, Safari and Edge on computers), Invite a player and the invite
// button open the device's own share sheet: Messages, Mail, AirDrop, WhatsApp and so on. Elsewhere, or if the
// share sheet isn't allowed (for example inside another app's frame), the link is copied instead.
const canNativeShare = () => !!(navigator.share && (!navigator.canShare || navigator.canShare({ url: gameLink() })));
async function shareInvite(noteEl) {
  const url = gameLink(), code = curCode();
  if (canNativeShare()) {
    try {
      await navigator.share({ title: 'Mahjong at the Jade Table', text: 'Come play ' + (table && table.state && G.isAmerican(table.state) ? 'American ' : table && table.state && G.isRummy(table.state) ? 'Rummy Rules ' : '') + 'Mahjong with me' + (code ? ' (table ' + code + ')' : '') + '.', url });
      return;
    } catch (e) { if (e && e.name === 'AbortError') return; }   // closed the share sheet: nothing more to do
  }
  copyLink(noteEl, true);
}
if (canNativeShare()) { $('copyCode').textContent = 'Share invite link'; $('invCopy').textContent = 'Share invite link'; }

// ---------- players' names in bold ----------
// Wherever a message names a player (waiting line, claim card, call card, calls list, scorecard, win card,
// toasts), the name is set in bold so you can see who did what at a glance.
function playerNames() {
  const st = table && table.state, out = new Set();
  if (st && st.seats) for (const i of [0, 1, 2, 3]) { const p = st.seats[i]; if (p && p.name) out.add(String(p.name)); }
  return [...out].filter(n => n.length > 1).sort((a, b) => b.length - a.length);
}
function boldNames(root) {
  if (!root) return;
  const names = playerNames(); if (!names.length) return;
  const re = new RegExp('(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), todo = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (!p || p.closest('b.pn, button, input, .tabs, canvas, svg, #scoreList .stand, #resProgPan, .nm, .who2')) continue;
    if (re.test(n.nodeValue)) todo.push(n);
  }
  for (const n of todo) {
    const parts = n.nodeValue.split(re), frag = document.createDocumentFragment();
    parts.forEach((t, i) => { if (!t) return; if (i % 2) { const b = document.createElement('b'); b.className = 'pn'; b.textContent = t; frag.append(b); } else frag.append(t); });
    n.replaceWith(frag);
  }
}
const boldObs = new MutationObserver(muts => {
  for (const mu of muts) { const el = mu.target.nodeType === 1 ? mu.target : mu.target.parentElement; if (el) boldNames(el); }
});
// only the panels that carry messages are watched
for (const id of ['actions', 'topMsg', 'lastCard', 'pip', 'log', 'result', 'toast', 'chance']) { const el = $(id); if (el) boldObs.observe(el, { childList: true, subtree: true, characterData: true }); }
