// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// rummy.js — Rummy Rules, Corwin's own game for the Jade Table. Same table state and the same exports as the classic
// rules in game.js, which hands every table whose variant is 'rummy' to the functions here.
//
// How Rummy Rules differs from Classic:
//  • 152 tiles: the 144 classic tiles plus 8 jokers (ids 144-151). There is no Charleston.
//  • Flowers are ordinary tiles: they stay in the hand, any flower matches any other, and they make sets and pairs.
//  • Anyone may call a discard for any set it completes, a run included, not only the player before the next turn.
//  • Sets: a run of 3 or 4 in one suit, a Pong (3 alike), a Kong (4) or a Quint (5).
//  • N-E-W-S, one of each wind, is a set of four as well. It may hold one joker, like a run.
//  • A set of 4 draws one extra tile and a set of 5 draws two, so a hand always comes out at four sets and a pair.
//  • Jokers fill any set, at most one in a run or N-E-W-S, never the pair, and every set holds at least one real tile.
//    A discarded joker can be called too, and stands for whatever the caller needs.
//  • On your turn you may take a joker from any set on the table by giving the real tile it stands for.
//  • Scored like Classic (each fan doubles the points), with fan for Quints, for N-E-W-S and for winning without jokers.
import { WINDS, kindOf, kindName, nextSeat, windOf } from './game.js';

export const isJoker = id => id >= 144;
// counting kinds: 0-33 as classic, every flower is the same kind (34), jokers are 35
const rk = id => (id < 136 ? id >> 2 : id < 144 ? 34 : 35);
const F = 34, J = 35, NK = 35;
export const CLAIM_MS = 15000;
const copies = k => (k === F ? 8 : 4);
const suited = k => k < 27;
export const nameOfKind = k => (k === F ? 'Flower' : kindName(k));
// sets on the table: { type, tiles, as, from, hid }. `as` is the kind each tile stands for, so a joker always has a
// meaning; `hid` marks a set laid down from the player's own hand.
const NEWS = [30, 27, 29, 28];   // the kinds of North, East, West and South, in the order the set lies
const SIZE = { chow: 3, run4: 4, news: 4, pung: 3, kong: 4, quint: 5 };
const extra = type => SIZE[type] - 3;
const isRun = type => type === 'chow' || type === 'run4';

const countsR = ids => { const c = new Array(36).fill(0); for (const id of ids) c[rk(id)]++; return c; };

// ---------------------------------------------------------------- winning shapes
// every way to split these tiles into `need` sets and a pair. A set is [kind, 0] for three alike or [start, 1] for a run.
function splits(c, need, limit = 400) {
  const out = [];
  const go = (n, jk, acc, pair) => {
    if (out.length >= limit) return;
    let i = 0; while (i < NK && !c[i]) i++;
    if (i === NK) { if (n === 0 && jk === 0) out.push({ sets: acc, pair }); return; }
    if (n === 0) return;
    // the lowest real tile left is in some set: three alike, with up to two jokers…
    for (let a = Math.min(3, c[i]); a >= 1; a--) {
      if (3 - a > jk) break;
      c[i] -= a; go(n - 1, jk - (3 - a), [...acc, [i, 0]], pair); c[i] += a;
    }
    // …or a run, with at most one joker (which may stand below it, inside it or above it)
    if (suited(i)) for (const s of [i, i - 1]) {
      if (s < 0 || ((s / 9) | 0) !== ((i / 9) | 0) || s % 9 > 6) continue;
      const ks = [s, s + 1, s + 2], real = ks.filter(k => k >= i && c[k] > 0), miss = 3 - real.length;
      // a joker can also take the place of a tile that is held, when that tile is wanted elsewhere
      for (const drop of miss === 0 ? [null, ...ks.filter(k => k !== i)] : miss === 1 ? [null] : []) {
        const use = real.filter(k => k !== drop), j = 3 - use.length;
        if (j > 1 || j > jk) continue;
        for (const k of use) c[k]--; go(n - 1, jk - j, [...acc, [s, 1]], pair); for (const k of use) c[k]++;
      }
    }
  };
  for (let p = 0; p < NK; p++) { if (c[p] < 2) continue; c[p] -= 2; go(need, c[J], [], p); c[p] += 2; }
  return out;
}
export function isWinning(ids, melds) {
  const need = 4 - melds;
  return ids.length === need * 3 + 2 && splits(countsR(ids), need, 1).length > 0;
}

// how many tiles this hand still needs (0 = four sets and a pair)
const memo = new Map();
export function away(c, sets) {
  const key = c.join('') + '|' + sets, hit = memo.get(key); if (hit !== undefined) return hit;
  let best = 99; const jk = c[J];
  const go = (i, m, t, pair) => {
    // the most the rest could still do for us: every set complete and the pair found
    while (i < NK && !c[i]) i++;
    if (i >= NK) { const miss = 2 * (sets - m) - t, v = Math.max(0, miss - jk) + (pair ? 0 : 1); if (v < best) best = v; return; }
    if (best === 0) return;
    const r = i % 9, suit = suited(i);
    if (c[i] >= 3 && m + t < sets) { c[i] -= 3; go(i, m + 1, t, pair); c[i] += 3; }
    if (suit && r <= 6 && c[i + 1] && c[i + 2] && m + t < sets) { c[i]--; c[i + 1]--; c[i + 2]--; go(i, m + 1, t, pair); c[i]++; c[i + 1]++; c[i + 2]++; }
    if (c[i] >= 2) {
      if (!pair) { c[i] -= 2; go(i, m, t, true); c[i] += 2; }
      if (m + t < sets) { c[i] -= 2; go(i, m, t + 1, pair); c[i] += 2; }
    }
    if (suit && m + t < sets) {
      if (r <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; go(i, m, t + 1, pair); c[i]++; c[i + 1]++; }
      if (r <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; go(i, m, t + 1, pair); c[i]++; c[i + 2]++; }
    }
    if ((i === 27 || i === 28) && m + t < sets) {                  // N-E-W-S: all four winds, or three of them waiting for one
      const w = [27, 28, 29, 30].filter(k => k >= i && c[k]), take = (ks, a, b) => { for (const k of ks) c[k]--; go(i, a, b, pair); for (const k of ks) c[k]++; };
      if (w.length === 4) { take(w, m + 1, t); for (const d of [28, 29, 30]) take(w.filter(k => k !== d), m, t + 1); }
      else if (w.length === 3) take(w, m, t + 1);
    }
    const n = c[i]; c[i] = 0; go(i + 1, m, t, pair); c[i] = n;     // the rest of this kind is loose
  };
  go(0, 0, 0, false);
  if (memo.size > 60000) memo.clear();
  memo.set(key, best); return best;
}

// ---------------------------------------------------------------- dealing
export function startHand(st, rand = Math.random) {
  const active = [0, 1, 2, 3].filter(i => st.seats[i]);
  if (active.length < 2) return false;
  const ids = Array.from({ length: 152 }, (_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  st.active = active;
  if (!active.includes(st.dealer)) st.dealer = active[0];
  st.wall = ids;
  st.hands = {}; st.melds = {}; st.flowers = {}; st.discards = {};
  for (let i = 0; i < 4; i++) { st.hands[i] = []; st.melds[i] = []; st.flowers[i] = []; st.discards[i] = []; }
  for (const s of active) while (st.hands[s].length < 13) st.hands[s].push(st.wall.pop());
  st.turn = st.dealer; st.phase = 'play'; st.last = null; st.claims = {}; st.elig = {};
  st.winner = null; st.result = null; st.handNo++; st.n++;
  st.call = { seat: st.dealer, type: 'deal', n: st.n };
  draw(st, st.dealer);
  return true;
}
function draw(st, s, n = 1) {
  for (let i = 0; i < n; i++) {
    if (!st.wall.length) { st.drawn = null; return false; }
    const id = st.wall.pop(); st.hands[s].push(id); st.drawn = id;
  }
  return true;
}
function exhaust(st) {
  st.phase = 'over'; st.winner = -1; st.result = { draw: true, rr: true };
  st.call = { seat: -1, type: 'draw', n: st.n };
  st.history = [...(st.history || []), { h: st.handNo, w: -1, draw: true }].slice(-40);
}
function advance(st, s) { st.turn = s; st.phase = 'play'; st.claims = {}; st.elig = {}; if (!draw(st, s)) exhaust(st); }

// ---------------------------------------------------------------- the sets a player can make
// Each choice is { type, use, as, text }: `use` is what leaves the hand, in the order the set will lie, with null
// where the called tile goes; `as` is the kind each place stands for.
const ORDER = ['quint', 'kong', 'pung', 'news', 'run4', 'chow'];
const runText = (ks, tiles) => ks.map((k, i) => (isJoker(tiles[i]) ? 'J' : (k % 9) + 1)).join('-') + ' ' + ['Dots', 'Bams', 'Craks'][(ks[0] / 9) | 0];
function alike(hand, k, n, called) {
  // n of kind k, real tiles first, then jokers; the called tile (if any) is one of them
  const need = n - (called == null ? 0 : 1), real = hand.filter(id => rk(id) === k).slice(0, need), jk = hand.filter(isJoker).slice(0, need - real.length);
  if (real.length + jk.length < need) return null;
  if (!real.length && (called == null || isJoker(called))) return null;     // at least one real tile
  const use = called == null ? [...real, ...jk] : isJoker(called) ? [...real, ...jk, null] : [...real, null, ...jk];
  return { type: n === 3 ? 'pung' : n === 4 ? 'kong' : 'quint', use, as: new Array(n).fill(k), text: nameOfKind(k) };
}
function runs(hand, called, L) {
  const out = [], jk = hand.find(isJoker), by = {};
  for (const id of hand) if (rk(id) < 27 && !(rk(id) in by)) by[rk(id)] = id;
  const ck = called == null ? null : rk(called), wild = ck === J;
  if (ck != null && !wild && !suited(ck)) return out;
  for (let suit = 0; suit < 3; suit++) for (let r = 0; r + L <= 9; r++) {
    const ks = Array.from({ length: L }, (_, i) => suit * 9 + r + i);
    if (ck != null && !wild && !ks.includes(ck)) continue;
    const miss = ks.filter(k => k !== ck && !(k in by));
    if (wild) { if (miss.length === 1) out.push({ ks, use: ks.map(k => (k === miss[0] ? null : by[k])) }); continue; }
    if (miss.length === 0) out.push({ ks, use: ks.map(k => (k === ck ? null : by[k])) });
    else if (miss.length === 1 && jk != null) out.push({ ks, use: ks.map(k => (k === ck ? null : k === miss[0] ? jk : by[k])), joker: true });
  }
  // keep the choices few: a joker is offered only when no run of this length can be made from real tiles, and runs
  // that take the same tiles from the hand are one choice (a joker at either end comes to the same thing)
  const real = out.filter(x => !x.joker), seen = new Set();
  const few = (real.length ? real : out).filter(x => { const key = held(x.use).sort((a, b) => a - b).join(); if (seen.has(key)) return false; seen.add(key); return true; });
  return few.map(x => ({ type: L === 3 ? 'chow' : 'run4', use: x.use, as: x.ks, joker: !!x.joker, text: runText(x.ks, x.use.map(id => (id == null ? called : id))) }));
}
// one of each wind, with at most one joker; a called joker stands for the wind that is missing
function news(hand, called) {
  const jk = hand.find(isJoker), ck = called == null ? null : rk(called), wild = ck === J;
  if (ck != null && !wild && !NEWS.includes(ck)) return null;
  const have = NEWS.map(k => (k === ck ? null : hand.find(id => rk(id) === k))), gap = have.filter(id => id === undefined).length;
  if (wild ? gap !== 1 : gap > 1 || (gap && jk == null)) return null;
  return { type: 'news', use: have.map(id => (id !== undefined ? id : wild ? null : jk)), as: [...NEWS], joker: gap > 0 && !wild, text: '' };
}
const held = use => use.filter(id => id != null), noJokers = use => !use.some(id => id != null && isJoker(id));

export function claimOptions(st, s) {
  if (st.phase !== 'claim' || !st.last || s === st.last.seat || !st.active.includes(s)) return null;
  const t = st.last.tile, hand = st.hands[s], left = st.wall.length, room = st.melds[s].length < 4;
  const win = isWinning([...hand, t], st.melds[s].length), sets = [];
  if (room) {
    const kinds = isJoker(t) ? [...new Set(hand.filter(id => !isJoker(id)).map(rk))].sort((a, b) => a - b) : [rk(t)];
    for (const n of [5, 4, 3]) if (left >= n - 3) for (const k of kinds) {
      const o = alike(hand, k, n, t); if (o) sets.push(o);
    }
    const nw = left ? news(hand, t) : null; if (nw) sets.push(nw);
    for (const L of [4, 3]) if (left >= L - 3) sets.push(...runs(hand, t, L).sort((a, b) => a.joker - b.joker));
  }
  // `pung`, `kong`, `quint` and `chows` are what Classic and American report; here every choice is in `sets`
  return win || sets.length ? { win, sets, chows: [] } : null;
}
// on your own turn: sets you can lay from your hand, and tiles you can add to a set you have shown. Only sets of 4
// or 5 are laid this way (they draw a replacement); threes stay hidden in the hand. `quiet` ones spend a joker, so
// they are offered in the buttons but never pop up by themselves.
function laysFor(st, s) {
  const hand = st.hands[s], out = [], left = st.wall.length, c = countsR(hand);
  (st.melds[s] || []).forEach((m, mi) => {
    if (SIZE[m.type] >= 5 || m.type === 'run4' || m.type === 'news' || !left) return;
    if (isRun(m.type)) {
      const a = m.as[0], jok = m.tiles.some(isJoker), ends = [];
      if (a % 9 > 0) ends.push([a - 1, 0]);
      if (a % 9 < 6) ends.push([a + 3, 1]);
      for (const [k, end] of ends) {
        const id = hand.find(x => rk(x) === k) ?? (jok ? null : hand.find(isJoker)); if (id == null) continue;
        const as = end ? [...m.as, k] : [k, ...m.as], tiles = end ? [...m.tiles, id] : [id, ...m.tiles];
        out.push({ type: 'run4', mi, use: [id], as, tiles, text: runText(as, tiles), quiet: isJoker(id) });
      }
    } else {
      const k = m.as[0], id = hand.find(x => rk(x) === k) ?? hand.find(isJoker); if (id == null) return;
      out.push({ type: m.type === 'pung' ? 'kong' : 'quint', mi, use: [id], as: [...m.as, k], tiles: [...m.tiles, id], text: nameOfKind(k), quiet: isJoker(id) && m.type === 'pung' });
    }
  });
  if (st.melds[s].length < 4) {
    for (let k = 0; k < NK; k++) for (const n of [5, 4]) {
      if (left < n - 3 || c[k] < n - 1 || c[k] + c[J] < n) continue;
      const o = alike(hand, k, n); if (o) out.push({ ...o, tiles: o.use, quiet: n === 4 && !noJokers(o.use) });
    }
    const nw = left ? news(hand, null) : null; if (nw) out.push({ ...nw, tiles: nw.use, quiet: nw.joker });
    if (left) for (const o of runs(hand, null, 4)) out.push({ ...o, tiles: o.use, quiet: o.joker });
  }
  return out;
}
// jokers you could take: any set holding a joker whose tile you have
function swapsFor(st, s) {
  const out = [];
  for (const o of st.active) (st.melds[o] || []).forEach((m, mi) => {
    const at = m.tiles.findIndex((id, i) => isJoker(id) && st.hands[s].some(x => rk(x) === m.as[i])); if (at < 0) return;
    const mine = st.hands[s].find(x => rk(x) === m.as[at]);
    out.push({ owner: o, mi, at, id: mine, kind: kindOf(mine) });
  });
  return out;
}
export function selfOptions(st, s) {
  if (st.phase !== 'play' || st.turn !== s) return null;
  return { win: isWinning(st.hands[s], st.melds[s].length), kongs: [], swaps: swapsFor(st, s), lays: laysFor(st, s) };
}

// ---------------------------------------------------------------- play
export function discard(st, s, id) {
  if (st.phase !== 'play' || st.turn !== s) return false;
  const i = st.hands[s].indexOf(id); if (i < 0) return false;
  st.hands[s].splice(i, 1); st.discards[s].push(id);
  st.last = { seat: s, tile: id }; st.drawn = null; st.n++;
  st.call = { seat: s, type: 'discard', n: st.n };
  st.phase = 'claim'; st.claims = {}; st.elig = {};
  for (const o of st.active) if (o !== s && claimOptions(st, o)) st.elig[o] = true;
  if (!Object.keys(st.elig).length) advance(st, nextSeat(st, s));
  return true;
}
const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
export function laySet(st, s, type, use, mi = null) {
  const o = selfOptions(st, s); if (!o) return false;
  const l = o.lays.find(x => x.type === type && (x.mi ?? null) === (mi ?? null) && same(x.use, use)); if (!l) return false;
  st.hands[s] = st.hands[s].filter(id => !l.use.includes(id));
  let n = extra(type);
  if (l.mi != null) { const m = st.melds[s][l.mi]; m.type = type; m.tiles = l.tiles; m.as = l.as; n = 1; }
  else st.melds[s].push({ type, tiles: l.tiles, as: l.as, hid: true });
  st.n++; st.call = { seat: s, type, mi: l.mi ?? st.melds[s].length - 1, n: st.n };
  if (!draw(st, s, n)) exhaust(st);
  return true;
}
export function swapJoker(st, s, owner, mi) {
  if (st.phase !== 'play' || st.turn !== s) return false;
  const sw = swapsFor(st, s).find(x => x.owner === owner && x.mi === mi); if (!sw) return false;
  const m = st.melds[owner][mi], j = m.tiles[sw.at];
  m.tiles[sw.at] = sw.id;
  st.hands[s].splice(st.hands[s].indexOf(sw.id), 1); st.hands[s].push(j);
  if (st.drawn === sw.id) st.drawn = j;
  st.n++; st.call = { seat: s, type: 'swap', owner, n: st.n };
  return true;
}
export const selfKong = () => false;
export function selfWin(st, s) {
  const o = selfOptions(st, s); if (!o || !o.win) return false;
  finish(st, s, true, -1); return true;
}
// which call wins when several players want the tile: Mahjong, Quint, Kong, Pong, N-E-W-S, then runs (four before three).
// Equal calls go to whoever is next in turn.
export const RANK = { win: 7, quint: 6, kong: 5, pung: 4, news: 3, run4: 2, chow: 1 };
export function resolveClaims(st, decide) {
  if (st.phase !== 'claim') return false;
  const d = st.last.seat, tile = st.last.tile;
  let best = null, top = 0;
  for (let s = nextSeat(st, d); s !== d; s = nextSeat(st, s)) {
    const o = claimOptions(st, s); if (!o) continue;
    const saved = st.claims && st.claims[s];
    const c = st.seats[s].bot ? decide(st, s, o) : saved && saved.n === st.n ? saved : null;
    if (!c || c.type === 'pass') continue;
    const set = c.type === 'win' ? null : o.sets.find(x => x.type === c.type && same(held(x.use), c.tiles));
    if (c.type === 'win' ? !o.win : !set) continue;
    if (RANK[c.type] > top) { top = RANK[c.type]; best = { s, type: c.type, set }; }
  }
  st.n++;
  if (!best) { advance(st, nextSeat(st, d)); return true; }
  const { s, type, set } = best;
  st.call = { seat: s, type, n: st.n }; st.claims = {}; st.elig = {};
  st.discards[d].pop();
  if (type === 'win') { st.hands[s].push(tile); finish(st, s, false, d); return true; }
  st.hands[s] = st.hands[s].filter(id => !set.use.includes(id));
  st.melds[s].push({ type, tiles: set.use.map(id => (id == null ? tile : id)), as: set.as, from: d });
  st.turn = s; st.phase = 'play'; st.drawn = null;
  if (!draw(st, s, extra(type))) exhaust(st);
  return true;
}

// ---------------------------------------------------------------- scoring (Classic's fan, plus Quints and no jokers)
function fanOf(st, s, self, split) {
  const melds = st.melds[s], items = [], add = (label, fan) => items.push({ label, fan });
  const tiles = [...st.hands[s], ...melds.flatMap(m => m.tiles)];
  const sets = [...split.sets.map(([k, run]) => ({ k, run: !!run, n: 3 })), ...melds.map(m => ({ k: m.as[0], run: isRun(m.type), news: m.type === 'news', n: SIZE[m.type] }))];
  const kinds = [...sets.map(x => x.k), split.pair], alikeOf = k => sets.some(x => !x.run && !x.news && x.k === k);
  if (self) add('Self-drawn', 1);
  if (!self && melds.every(m => m.hid)) add('Concealed hand', 1);
  const suits = new Set(kinds.filter(suited).map(k => (k / 9) | 0));
  if (!suits.size) add('No number tiles', 10);
  else if (suits.size === 1) { if (kinds.every(suited)) add('Full flush', 7); else add('Half flush', 3); }
  if (sets.every(x => !x.run && !x.news)) add('All Pongs', 3);
  else if (sets.every(x => x.run)) add('All runs', 1);
  const q = sets.filter(x => x.n === 5).length; if (q) add(q > 1 ? q + ' Quints' : 'Quint', 2 * q);
  const nw = sets.filter(x => x.news).length; if (nw) add(nw > 1 ? nw + ' N-E-W-S sets' : 'N-E-W-S', 2 * nw);
  ['Red', 'Green', 'White'].forEach((nm, i) => { if (alikeOf(31 + i)) add(nm + ' dragon set', 1); });
  const w = windOf(st, s); if (alikeOf(27 + w)) add(`Seat wind (${WINDS[w]})`, 1);
  if (alikeOf(F)) add('Flower set', 1);
  if (!tiles.some(isJoker)) add('No jokers', 2);
  return { items, fan: items.reduce((a, b) => a + b.fan, 0) };
}
function finish(st, s, self, from) {
  // jokers can often be read more than one way: the best-scoring reading counts
  const ways = splits(countsR(st.hands[s]), 4 - st.melds[s].length).map(x => fanOf(st, s, self, x)).sort((a, b) => b.fan - a.fan);
  const { items, fan } = ways[0], pts = Math.pow(2, Math.min(fan, 8)), pay = {};
  for (const o of st.active) pay[o] = 0;
  if (self) { for (const o of st.active) if (o !== s) { pay[o] -= pts; pay[s] += pts; } }
  else { pay[from] -= pts * 2; pay[s] += pts * 2; }
  for (const o of st.active) st.scores[o] = (st.scores[o] || 0) + pay[o];
  st.phase = 'over'; st.winner = s; st.n++;
  st.result = { rr: true, self, from, fan, pts, items, pay, dealer: st.dealer };
  st.history = [...(st.history || []), { h: st.handNo, w: s, self, from: self ? -1 : from, fan, pts, pay: { ...pay }, items: items.map(i => i.label) }].slice(-40);
  st.call = { seat: s, type: 'win', n: st.n };
  if (s !== st.dealer) st.dealer = nextSeat(st, st.dealer);
}

// ---------------------------------------------------------------- House Players
// Strength per table or seat, as in Classic: 1 Apprentice, 2 Club Player, 3 Master, 4 Grandmaster.
//   Apprentice   throws a useful tile now and then and lets many calls go by.
//   Club Player  keeps what brings its hand closer, and calls when a call helps.
//   Master       also weighs how many tiles could still help before throwing one.
//   Grandmaster  plays like a Master, and holds back tiles a player close to winning may want.
const lvlOf = (st, s) => Math.max(1, Math.min(4, (st.seats && st.seats[s] && st.seats[s].lvl) || st.botLvl || 2));
function seenBy(st, s) {
  const c = countsR(st.hands[s]);
  for (const o of st.active) { for (const id of st.discards[o] || []) c[rk(id)]++; for (const m of st.melds[o] || []) for (const id of m.tiles) c[rk(id)]++; }
  return c;
}
function waysIn(c, sets, seen) {
  const base = away(c, sets); let n = 0;
  for (let k = 0; k < NK; k++) { const left = copies(k) - seen[k]; if (left <= 0) continue; c[k]++; if (away(c, sets) < base) n += left; c[k]--; }
  return n;
}
function loose(c, k) {   // how connected a tile is, for breaking ties: lower is easier to let go
  if (!suited(k)) return (c[k] - 1) * 4 - 0.5;
  const r = k % 9, g = d => (r + d >= 0 && r + d <= 8 && c[k + d] ? 1 : 0);
  return (c[k] - 1) * 4 + (g(-1) + g(1)) * 3 + (g(-2) + g(2)) * 1.5 - (r === 0 || r === 8 ? 0.3 : 0);
}
function pickDiscard(st, s, lvl) {
  const hand = st.hands[s], sets = 4 - st.melds[s].length, c = countsR(hand), seen = lvl >= 3 ? seenBy(st, s) : null, tried = new Set();
  const close = lvl >= 4 ? st.active.filter(o => o !== s && (st.melds[o] || []).length >= 3) : [];
  const rows = [];
  for (const id of hand) {
    const k = rk(id); if (k === J || tried.has(k)) continue; tried.add(k);
    c[k]--; const d = away(c, sets); c[k]++;
    rows.push({ id, k, d, v: d * 100 + loose(c, k) * 0.5 + (id % 7) * 0.01 });
  }
  if (!rows.length) return hand[0];                          // nothing but jokers left
  if (lvl >= 3) {
    const near = Math.min(...rows.map(x => x.d));
    for (const x of rows) {
      if (x.d === near && near <= 4) { c[x.k]--; x.v -= waysIn(c, sets, seen); c[x.k]++; }
      for (const o of close) if (!(st.discards[o] || []).some(id => rk(id) === x.k)) x.v += (suited(x.k) ? 3 : seen[x.k] >= 3 ? 0.3 : 2) * (near >= 2 ? 22 : 3);
    }
  }
  return rows.sort((a, b) => a.v - b.v)[0].id;
}
export function botTurn(st, s) {
  const lvl = lvlOf(st, s), o = selfOptions(st, s), hand = st.hands[s], sets = 4 - st.melds[s].length;
  if (o && o.win) return { type: 'win' };
  const c = countsR(hand), now = away(c, sets);
  if (o && o.swaps.length && (lvl > 1 || Math.random() < 0.3)) {
    for (const w of o.swaps) { const k = rk(w.id); c[k]--; c[J]++; const d = away(c, sets); c[k]++; c[J]--; if (d <= now) return { type: 'swap', owner: w.owner, mi: w.mi }; }
  }
  if (o && (lvl > 1 || Math.random() < 0.5)) for (const l of o.lays) {
    if (l.quiet) continue;
    for (const id of l.use) c[rk(id)]--; const d = away(c, l.mi != null ? sets : sets - 1); for (const id of l.use) c[rk(id)]++;
    if (d <= now) return { type: 'lay', set: l.type, use: l.use, mi: l.mi ?? null };
  }
  if (lvl === 1 && Math.random() < 0.3) { const pool = hand.filter(id => !isJoker(id)); if (pool.length) return { type: 'discard', id: pool[Math.floor(Math.random() * pool.length)] }; }
  return { type: 'discard', id: pickDiscard(st, s, lvl) };
}
export function botClaim(st, s, o) {
  if (o.win) return { type: 'win' };
  const lvl = lvlOf(st, s); if (!o.sets.length || (lvl === 1 && Math.random() < 0.6)) return { type: 'pass' };
  const c = countsR(st.hands[s]), sets = 4 - st.melds[s].length, now = away(c, sets);
  let best = null;
  for (const x of o.sets) {
    const use = held(x.use); for (const id of use) c[rk(id)]--;
    let d = 99;
    if (extra(x.type)) d = away(c, sets - 1);               // it draws before it discards
    else for (let k = 0; k < NK; k++) if (c[k]) { c[k]--; d = Math.min(d, away(c, sets - 1)); c[k]++; }
    for (const id of use) c[rk(id)]++;
    // a joker laid down is a joker gone: prefer sets of real tiles, and the extra draw of a four
    const v = d + use.filter(isJoker).length * 0.3 - extra(x.type) * 0.15;
    if (d < now && (!best || v < best.v)) best = { v, a: { type: x.type, tiles: use } };
  }
  return best ? best.a : { type: 'pass' };
}
export function act(st, s, a) {
  if (a.type === 'win') return selfWin(st, s);
  if (a.type === 'swap') return swapJoker(st, s, a.owner, a.mi);
  if (a.type === 'lay') return laySet(st, s, a.set, a.use, a.mi);
  return discard(st, s, a.id);
}
export { held, ORDER };
