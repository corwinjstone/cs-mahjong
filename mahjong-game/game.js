// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// game.js — classic Mahjong rules engine. Pure functions over one plain-JSON table state,
// so the same code runs a practice game in memory and an online game stored in the artifact database.
// Variants live in sibling modules with the same exports: a table whose variant is 'american' is played by
// american.js, and one whose variant is 'rummy' by rummy.js (every exported action below hands it over).
import * as AM from './american.js';
import * as RR from './rummy.js';
const am = st => !!st && st.variant === 'american', rr = st => !!st && st.variant === 'rummy';
const mod = st => (am(st) ? AM : rr(st) ? RR : null);

export const CLAIM_MS = 15000;   // how long a player who can call a discard has to decide
export const WINDS = ['East', 'South', 'West', 'North'];
const SUITS = ['Dot', 'Bam', 'Crak'];
const HONORS = ['East', 'South', 'West', 'North', 'Red dragon', 'Green dragon', 'White dragon'];

// 144 tiles: ids 0-135 are four copies of 34 kinds, ids 136-143 are the 8 flowers/seasons.
// kinds: 0-8 dots, 9-17 bams, 18-26 craks, 27-30 winds E S W N, 31-33 dragons R G W, 34-41 bonus.
// American and Rummy Rules tables add 8 jokers, ids 144-151, kind 42.
export const kindOf = id => (id < 136 ? id >> 2 : id < 144 ? 34 + (id - 136) : 42);
export const kindName = k => (k < 27 ? `${(k % 9) + 1} ${SUITS[(k / 9) | 0]}` : k < 34 ? HONORS[k - 27] : k === 42 ? 'Joker' : `Flower ${k - 33}`);
export const VARIANTS = { classic: 'Classic', american: 'American', rummy: 'Rummy Rules' };

export function newTable(code, host, variant = 'classic') {
  return {
    code, host, variant: VARIANTS[variant] ? variant : 'classic', phase: 'lobby', n: 0, handNo: 0, dealer: 0,
    seats: { 0: null, 1: null, 2: null, 3: null },
    scores: { 0: 0, 1: 0, 2: 0, 3: 0 },
  };
}

export const nextSeat = (st, s) => st.active[(st.active.indexOf(s) + 1) % st.active.length];
export const windOf = (st, s) => {
  const a = st.active, len = a.length;
  return (a.indexOf(s) - a.indexOf(st.dealer) + len) % len;
};

function counts(ids) {
  const c = new Array(34).fill(0);
  for (const id of ids) c[kindOf(id)]++;
  return c;
}

function drawFor(st, s) {
  while (st.wall.length) {
    const id = st.wall.pop();
    if (kindOf(id) >= 34) { st.flowers[s].push(id); continue; }
    st.hands[s].push(id);
    st.drawn = id;
    return true;
  }
  st.drawn = null;
  return false;
}

function exhaust(st) {
  st.phase = 'over';
  st.winner = -1;
  st.result = { draw: true };
  st.call = { seat: -1, type: 'draw', n: st.n };
  st.history = [...(st.history || []), { h: st.handNo, w: -1, draw: true }].slice(-40);
}

function startHandC(st, rand = Math.random) {
  const active = [0, 1, 2, 3].filter(i => st.seats[i]);
  if (active.length < 2) return false;
  const ids = Array.from({ length: 144 }, (_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  st.active = active;
  if (!active.includes(st.dealer)) st.dealer = active[0];
  st.wall = ids;
  st.hands = {}; st.melds = {}; st.flowers = {}; st.discards = {};
  for (let i = 0; i < 4; i++) { st.hands[i] = []; st.melds[i] = []; st.flowers[i] = []; st.discards[i] = []; }
  for (const s of active) {
    while (st.hands[s].length < 13 && st.wall.length) {
      const id = st.wall.pop();
      (kindOf(id) >= 34 ? st.flowers[s] : st.hands[s]).push(id);
    }
  }
  st.turn = st.dealer; st.phase = 'play'; st.last = null; st.claims = {}; st.elig = {};
  st.winner = null; st.result = null; st.handNo++; st.n++;
  st.call = { seat: st.dealer, type: 'deal', n: st.n };
  drawFor(st, st.dealer);
  return true;
}

// ---- winning shapes -------------------------------------------------------
function sets(c, n, chow, pung) {
  let i = 0;
  while (i < 34 && c[i] === 0) i++;
  if (i === 34) return n === 0;
  if (n === 0) return false;
  if (pung && c[i] >= 3) {
    c[i] -= 3; const r = sets(c, n - 1, chow, pung); c[i] += 3;
    if (r) return true;
  }
  if (chow && i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    const r = sets(c, n - 1, chow, pung);
    c[i]++; c[i + 1]++; c[i + 2]++;
    if (r) return true;
  }
  return false;
}
function standard(c, need, chow = true, pung = true) {
  for (let p = 0; p < 34; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2; const r = sets(c, need, chow, pung); c[p] += 2;
    if (r) return true;
  }
  return false;
}
const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const sevenPairs = c => c.every(x => x === 0 || x === 2 || x === 4);
const thirteen = c => ORPHANS.every(k => c[k] >= 1) && c.every((x, k) => x === 0 || ORPHANS.includes(k));

export function isWinning(ids, meldCount) {
  const need = 4 - meldCount;
  if (ids.length !== need * 3 + 2) return false;
  const c = counts(ids);
  if (standard(c, need)) return true;
  return meldCount === 0 && (sevenPairs(c) || thirteen(c));
}

// ---- what a seat may do ---------------------------------------------------
function selfOptionsC(st, s) {
  if (st.phase !== 'play' || st.turn !== s) return null;
  const hand = st.hands[s], c = counts(hand), o = { win: false, kongs: [] };
  if (st.drawn == null) return o;
  o.win = isWinning(hand, st.melds[s].length);
  if (st.wall.length) {
    for (let k = 0; k < 34; k++) if (c[k] === 4) o.kongs.push(k);
    for (const m of st.melds[s]) if (m.type === 'pung' && c[kindOf(m.tiles[0])] >= 1) o.kongs.push(kindOf(m.tiles[0]));
  }
  return o;
}

function claimOptionsC(st, s) {
  if (st.phase !== 'claim' || !st.last || s === st.last.seat || !st.active.includes(s)) return null;
  const k = kindOf(st.last.tile), hand = st.hands[s], c = counts(hand);
  const o = { win: isWinning([...hand, st.last.tile], st.melds[s].length), pung: c[k] >= 2, kong: c[k] >= 3 && st.wall.length > 0, chows: [] };
  if (s === nextSeat(st, st.last.seat) && k < 27) {
    const r = k % 9, find = kk => hand.find(id => kindOf(id) === kk);
    for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
      if (r + a < 0 || r + b > 8) continue;
      const x = find(k + a), y = find(k + b);
      if (x != null && y != null) o.chows.push([x, y]);
    }
  }
  return o.win || o.pung || o.kong || o.chows.length ? o : null;
}

// ---- turn actions ---------------------------------------------------------
function advance(st, s) {
  st.turn = s; st.phase = 'play'; st.claims = {}; st.elig = {};
  if (!drawFor(st, s)) exhaust(st);
}

function discardC(st, s, id) {
  if (st.phase !== 'play' || st.turn !== s) return false;
  const i = st.hands[s].indexOf(id);
  if (i < 0) return false;
  st.hands[s].splice(i, 1);
  st.discards[s].push(id);
  st.last = { seat: s, tile: id };
  st.drawn = null;
  st.n++;
  st.call = { seat: s, type: 'discard', n: st.n };
  st.phase = 'claim'; st.claims = {}; st.elig = {};
  for (const o of st.active) if (o !== s && claimOptionsC(st, o)) st.elig[o] = true;
  if (!Object.keys(st.elig).length) advance(st, nextSeat(st, s));
  return true;
}

function selfKongC(st, s, k) {
  const o = selfOptionsC(st, s);
  if (!o || !o.kongs.includes(k)) return false;
  const hand = st.hands[s], mine = hand.filter(id => kindOf(id) === k);
  if (mine.length === 4) {
    st.hands[s] = hand.filter(id => kindOf(id) !== k);
    st.melds[s].push({ type: 'ckong', tiles: mine });
  } else {
    const m = st.melds[s].find(m => m.type === 'pung' && kindOf(m.tiles[0]) === k);
    hand.splice(hand.indexOf(mine[0]), 1);
    m.type = 'kong'; m.tiles.push(mine[0]);
  }
  st.n++;
  st.call = { seat: s, type: 'kong', n: st.n };
  if (!drawFor(st, s)) exhaust(st);
  return true;
}

function selfWinC(st, s) {
  const o = selfOptionsC(st, s);
  if (!o || !o.win) return false;
  finish(st, s, true, -1);
  return true;
}

// Settle a discard once every eligible human has answered or run out of time.
// decide(st, seat, options) answers for bots.
function resolveClaimsC(st, decide) {
  if (st.phase !== 'claim') return false;
  const d = st.last.seat, tile = st.last.tile, k = kindOf(tile);
  let best = null, bestRank = 0;
  for (let s = nextSeat(st, d); s !== d; s = nextSeat(st, s)) {
    const o = claimOptionsC(st, s);
    if (!o) continue;
    const saved = st.claims && st.claims[s];
    const c = st.seats[s].bot ? decide(st, s, o) : saved && saved.n === st.n ? saved : null;
    if (!c || c.type === 'pass') continue;
    let ok = false, tiles = null;
    if (c.type === 'win') ok = o.win;
    else if (c.type === 'kong') ok = o.kong;
    else if (c.type === 'pung') ok = o.pung;
    else if (c.type === 'chow') {
      const m = o.chows.find(p => c.tiles && p[0] === c.tiles[0] && p[1] === c.tiles[1]);
      ok = !!m; tiles = m;
    }
    if (!ok) continue;
    const r = c.type === 'win' ? 3 : c.type === 'chow' ? 1 : 2;
    if (r > bestRank) { bestRank = r; best = { s, type: c.type, tiles }; }
  }
  st.n++;
  if (!best) { advance(st, nextSeat(st, d)); return true; }
  const s = best.s;
  st.call = { seat: s, type: best.type, n: st.n };
  st.claims = {}; st.elig = {};
  if (best.type === 'win') {
    st.discards[d].pop();
    st.hands[s].push(tile);
    finish(st, s, false, d);
    return true;
  }
  st.discards[d].pop();
  const take = n => {
    const got = st.hands[s].filter(id => kindOf(id) === k).slice(0, n);
    st.hands[s] = st.hands[s].filter(id => !got.includes(id));
    return got;
  };
  st.turn = s; st.phase = 'play'; st.drawn = null;
  if (best.type === 'pung') st.melds[s].push({ type: 'pung', tiles: [...take(2), tile], from: d });
  else if (best.type === 'kong') {
    st.melds[s].push({ type: 'kong', tiles: [...take(3), tile], from: d });
    if (!drawFor(st, s)) exhaust(st);
  } else {
    st.hands[s] = st.hands[s].filter(id => !best.tiles.includes(id));
    st.melds[s].push({ type: 'chow', tiles: [...best.tiles, tile].sort((a, b) => kindOf(a) - kindOf(b)), from: d });
  }
  return true;
}

// ---- scoring (simplified Hong Kong style: fan doubles the points) ---------
function finish(st, s, self, from) {
  const melds = st.melds[s], hand = st.hands[s], c = counts(hand), need = 4 - melds.length;
  const all = [...hand, ...melds.flatMap(m => m.tiles)].map(kindOf);
  const items = [];
  const add = (label, fan) => items.push({ label, fan });
  const std = standard(c, need);
  if (!std && melds.length === 0 && thirteen(c)) add('Thirteen orphans', 13);
  else if (!std && melds.length === 0 && sevenPairs(c)) add('Seven pairs', 4);
  if (self) add('Self-drawn', 1);
  if (!self && melds.every(m => m.type === 'ckong')) add('Concealed hand', 1);
  const suits = new Set(all.filter(k => k < 27).map(k => (k / 9) | 0)), honors = all.some(k => k >= 27);
  if (suits.size === 0) add('All honors', 10);
  else if (suits.size === 1) add(honors ? 'Half flush' : 'Full flush', honors ? 3 : 7);
  if (std) {
    if (melds.every(m => m.type !== 'chow') && standard(c, need, false, true)) add('All pungs', 3);
    else if (!honors && melds.every(m => m.type === 'chow') && standard(c, need, true, false)) add('All chows', 1);
  }
  const triple = k => c[k] >= 3 || melds.some(m => m.type !== 'chow' && kindOf(m.tiles[0]) === k);
  ['Red', 'Green', 'White'].forEach((nm, i) => { if (triple(31 + i)) add(`${nm} dragon pung`, 1); });
  const w = windOf(st, s);
  if (triple(27 + w)) add(`Seat wind (${WINDS[w]})`, 1);
  if (st.flowers[s].length === 0) add('No flowers', 1);
  const fan = items.reduce((a, b) => a + b.fan, 0);
  const pts = Math.pow(2, Math.min(fan, 8));
  const pay = {};
  for (const o of st.active) pay[o] = 0;
  if (self) for (const o of st.active) { if (o !== s) { pay[o] -= pts; pay[s] += pts; } }
  else { pay[from] -= pts * 2; pay[s] += pts * 2; }
  for (const o of st.active) st.scores[o] = (st.scores[o] || 0) + pay[o];
  st.phase = 'over'; st.winner = s; st.n++;
  st.result = { self, from, fan, pts, items, pay, dealer: st.dealer };
  // the hand-by-hand scorecard everyone at the table sees
  st.history = [...(st.history || []), { h: st.handNo, w: s, self, from: self ? -1 : from, fan, pts, pay: { ...pay }, items: items.map(i => i.label) }].slice(-40);
  st.call = { seat: s, type: 'win', n: st.n };
  if (s !== st.dealer) st.dealer = nextSeat(st, st.dealer);
}

// ---- bots -----------------------------------------------------------------
// Four strengths, set per table (st.botLvl) or per seat (seat.lvl): 1 Apprentice, 2 Club Player, 3 Master, 4 Grandmaster.
//   Apprentice   makes plain mistakes: tosses a useful tile now and then, often lets claims go by.
//   Club Player  the original House Player: keeps tiles that sit near each other, claims every pung.
//   Master       counts how far its hand is from ready (shanten) and keeps the discards that leave the most ways in.
//   Grandmaster  plays like a Master, and when an opponent looks close to winning it throws tiles that opponent can't use.
export const botLevel = (st, s) => Math.max(1, Math.min(4, (st.seats && st.seats[s] && st.seats[s].lvl) || st.botLvl || 2));

// shanten: how many tiles away from ready a hand is (0 = ready, -1 = complete), for `sets` more sets plus a pair
function shantenStd(c, sets) {
  let best = 8;
  const go = (i, m, t, pair) => {
    while (i < 34 && !c[i]) i++;
    if (i >= 34) { const tt = Math.min(t, sets - m); const v = 2 * (sets - m) - tt - (pair ? 1 : 0); if (v < best) best = v; return; }
    if (c[i] >= 3 && m < sets) { c[i] -= 3; go(i, m + 1, t, pair); c[i] += 3; }
    const r = i % 9, suit = i < 27;
    if (suit && r <= 6 && c[i + 1] && c[i + 2] && m < sets) { c[i]--; c[i + 1]--; c[i + 2]--; go(i, m + 1, t, pair); c[i]++; c[i + 1]++; c[i + 2]++; }
    if (c[i] >= 2) {
      if (!pair) { c[i] -= 2; go(i, m, t, true); c[i] += 2; }
      if (m + t < sets) { c[i] -= 2; go(i, m, t + 1, pair); c[i] += 2; }
    }
    if (m + t < sets) {
      if (suit && r <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; go(i, m, t + 1, pair); c[i]++; c[i + 1]++; }
      if (suit && r <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; go(i, m, t + 1, pair); c[i]++; c[i + 2]++; }
    }
    c[i]--; go(i, m, t, pair); c[i]++;
  };
  go(0, 0, 0, false);
  return best;
}
export function shanten(c, melds) {
  let v = shantenStd(c, 4 - melds);
  if (melds === 0) {
    let pairs = 0, kinds = 0;
    for (let k = 0; k < 34; k++) if (c[k]) { kinds++; if (c[k] >= 2) pairs++; }
    v = Math.min(v, 6 - pairs + Math.max(0, 7 - kinds));
    const ends = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    let have = 0, dup = 0;
    for (const k of ends) if (c[k]) { have++; if (c[k] >= 2) dup = 1; }
    v = Math.min(v, 13 - have - dup);
  }
  return v;
}
// what this seat can see: its hand, every discard and every exposed tile
function seenCounts(st, s) {
  const c = counts(st.hands[s]);
  for (const o of st.active) {
    for (const id of st.discards[o] || []) { const k = kindOf(id); if (k < 34) c[k]++; }
    for (const m of st.melds[o] || []) for (const id of m.tiles) { const k = kindOf(id); if (k < 34) c[k]++; }
  }
  return c;
}
// tiles still to come that would bring this hand closer
function ukeire(c, melds, seen) {
  const base = shanten(c, melds);
  let n = 0;
  for (let k = 0; k < 34; k++) {
    if (seen[k] >= 4) continue;
    c[k]++;
    if (shanten(c, melds) < base) n += 4 - seen[k];
    c[k]--;
  }
  return n;
}
// an opponent who has shown three sets, or is near the end of a long hand, may be one tile away
function threats(st, s) {
  return st.active.filter(o => o !== s && ((st.melds[o] || []).length >= 3 || ((st.melds[o] || []).length >= 2 && st.wall.length < 24)));
}
// how safe a tile is against those threats: 0 safest
function danger(st, s, k, who, seen) {
  let d = 0;
  for (const o of who) {
    if ((st.discards[o] || []).some(id => kindOf(id) === k)) continue;   // they threw it themselves: they can't win on it
    if (k >= 27) d += seen[k] >= 3 ? 0.2 : seen[k] === 2 ? 1 : 2.5;
    else { const r = k % 9; d += (r === 0 || r === 8 ? 2 : r === 1 || r === 7 ? 3 : 4) - Math.min(2, seen[k]) * 0.6; }
  }
  return d;
}
function mediumDiscard(hand) {
  const c = counts(hand);
  let best = hand[0], bv = Infinity;
  for (const id of hand) {
    const k = kindOf(id);
    let v = (c[k] - 1) * 4 + (id % 7) * 0.01;
    if (k < 27) {
      const r = k % 9, g = d => (r + d >= 0 && r + d <= 8 && c[k + d] ? 1 : 0);
      v += (g(-1) + g(1)) * 3 + (g(-2) + g(2)) * 1.5 - (r === 0 || r === 8 ? 0.3 : 0);
    } else v -= 0.5;
    if (v < bv) { bv = v; best = id; }
  }
  return best;
}
function smartDiscard(st, s, lvl) {
  const hand = st.hands[s], melds = st.melds[s].length, c = counts(hand), seen = seenCounts(st, s);
  const who = lvl >= 4 ? threats(st, s) : [];
  const tried = new Map();
  for (const id of hand) {
    const k = kindOf(id);
    if (tried.has(k)) continue;
    c[k]--;
    const sh = shanten(c, melds), uk = sh <= 3 ? ukeire(c, melds, seen) : 0;
    c[k]++;
    // honours and terminals are worth a little less to keep; then shanten first, ways in second
    let v = sh * 100 - uk - (k >= 27 ? 0.5 : (k % 9 === 0 || k % 9 === 8) ? 0.3 : 0);
    // Grandmaster: when someone looks close and our own hand is still far, safety comes first
    if (who.length && sh >= 1) v += danger(st, s, k, who, seen) * (sh >= 3 ? 60 : sh === 2 ? 25 : 4);
    tried.set(k, { id, v });
  }
  let best = null;
  for (const t of tried.values()) if (!best || t.v < best.v) best = t;
  return best.id;
}
function botTurnC(st, s) {
  const lvl = botLevel(st, s), o = selfOptionsC(st, s);
  if (o && o.win) return { type: 'win' };
  if (o && o.kongs.length && (lvl !== 1 || Math.random() < 0.5)) {
    if (lvl < 3) return { type: 'kong', kind: o.kongs[0] };
    // Masters and up: a kong only when it doesn't set the hand back
    const hand = st.hands[s], c = counts(hand), k = o.kongs[0], before = shanten(c, st.melds[s].length);
    const n = Math.min(c[k], 4); c[k] -= n;
    const after = shanten(c, st.melds[s].length + 1); c[k] += n;
    if (after <= before) return { type: 'kong', kind: k };
  }
  const hand = st.hands[s];
  if (lvl === 1 && Math.random() < 0.35) {
    // an easy bot's slip: any tile that isn't part of a pair or a run
    const c = counts(hand), loose = hand.filter(id => { const k = kindOf(id); return c[k] === 1 && !(k < 27 && ((k % 9 > 0 && c[k - 1]) || (k % 9 < 8 && c[k + 1]))); });
    const pool = loose.length ? loose : hand;
    return { type: 'discard', id: pool[Math.floor(Math.random() * pool.length)] };
  }
  return { type: 'discard', id: lvl >= 3 ? smartDiscard(st, s, lvl) : mediumDiscard(hand) };
}
function botClaimC(st, s, o) {
  if (o.win) return { type: 'win' };
  const lvl = botLevel(st, s);
  if (lvl === 1) {
    if (o.kong && Math.random() < 0.5) return { type: 'kong' };
    if (o.pung && Math.random() < 0.5) return { type: 'pung' };
    if (o.chows.length && Math.random() < 0.2) return { type: 'chow', tiles: o.chows[0] };
    return { type: 'pass' };
  }
  if (lvl === 2) {
    if (o.kong) return { type: 'kong' };
    if (o.pung) return { type: 'pung' };
    if (o.chows.length && (st.n + s) % 2 === 0) return { type: 'chow', tiles: o.chows[0] };
    return { type: 'pass' };
  }
  // Masters and up: claim only when the hand gets closer (after the discard that follows the claim)
  const hand = st.hands[s], melds = st.melds[s].length, t = st.last.tile, k = kindOf(t), c = counts(hand);
  const before = shanten(c, melds);
  const bestAfter = used => {
    for (const id of used) c[kindOf(id)]--;
    let b = 99;
    for (let j = 0; j < 34; j++) if (c[j]) { c[j]--; b = Math.min(b, shanten(c, melds + 1)); c[j]++; }
    for (const id of used) c[kindOf(id)]++;
    return b;
  };
  const opts = [];
  if (o.kong) { const ids = hand.filter(id => kindOf(id) === k).slice(0, 3); for (const id of ids) c[kindOf(id)]--; const v = shanten(c, melds + 1); for (const id of ids) c[kindOf(id)]++; opts.push({ a: { type: 'kong' }, v: v - 0.2 }); }
  if (o.pung) opts.push({ a: { type: 'pung' }, v: bestAfter(hand.filter(id => kindOf(id) === k).slice(0, 2)) });
  for (const ch of o.chows) opts.push({ a: { type: 'chow', tiles: ch }, v: bestAfter(ch) + 0.1 });
  opts.sort((x, y) => x.v - y.v);
  // (a Grandmaster used to stay concealed early; that cost more than it saved)
  const need = 0;
  return opts.length && opts[0].v < before - need ? opts[0].a : { type: 'pass' };
}
function actC(st, s, a) {
  if (a.type === 'win') return selfWinC(st, s);
  if (a.type === 'kong') return selfKongC(st, s, a.kind);
  return discardC(st, s, a.id);
}

// ---- the variant switch ---------------------------------------------------
// a variant chosen mid-game (st.nextVariant) takes over at the next deal
export function startHand(st, rand) {
  if (st.nextVariant && VARIANTS[st.nextVariant]) { st.variant = st.nextVariant; delete st.nextVariant; }
  if (!am(st)) delete st.ch;
  return mod(st) ? mod(st).startHand(st, rand) : startHandC(st, rand);
}
export const selfOptions = (st, s) => (mod(st) ? mod(st).selfOptions(st, s) : selfOptionsC(st, s));
export const claimOptions = (st, s) => (mod(st) ? mod(st).claimOptions(st, s) : claimOptionsC(st, s));
export const discard = (st, s, id) => (mod(st) ? mod(st).discard(st, s, id) : discardC(st, s, id));
export const selfKong = (st, s, k) => (mod(st) ? mod(st).selfKong(st, s, k) : selfKongC(st, s, k));
export const selfWin = (st, s) => (mod(st) ? mod(st).selfWin(st, s) : selfWinC(st, s));
export const resolveClaims = (st, decide) => (mod(st) ? mod(st).resolveClaims(st, decide) : resolveClaimsC(st, decide));
// Are all the answers that could matter in? Once someone has called, a player who could only make a lower call (or an
// equal one from further round the table) can't get the tile any more, so nobody waits for them.
export function callsIn(st) {
  const rank = rr(st) ? RR.RANK : { win: 3, quint: 2, kong: 2, pung: 2, chow: 1 }, said = s => st.claims && st.claims[s] && st.claims[s].n === st.n ? st.claims[s].type : null;
  const order = []; for (let s = nextSeat(st, st.last.seat); s !== st.last.seat; s = nextSeat(st, s)) order.push(s);
  let top = 0, at = 99; order.forEach((s, i) => { const r = rank[said(s)] || 0; if (r > top) { top = r; at = i; } });
  return order.every((s, i) => {
    if (!(st.elig && st.elig[s]) || !st.seats[s] || st.seats[s].bot || said(s)) return true;
    const o = claimOptions(st, s); if (!o) return true;
    const best = Math.max(0, o.win ? rank.win : 0, o.quint ? rank.quint : 0, o.kong ? rank.kong : 0, o.pung ? rank.pung : 0, o.chows && o.chows.length ? rank.chow : 0, ...(o.sets || []).map(x => rank[x.type] || 0));
    return best < top || (best === top && i > at);
  });
}
export const botTurn = (st, s) => (mod(st) ? mod(st).botTurn(st, s) : botTurnC(st, s));
export const botClaim = (st, s, o) => (mod(st) ? mod(st).botClaim(st, s, o) : botClaimC(st, s, o));
export const act = (st, s, a) => (mod(st) ? mod(st).act(st, s, a) : actC(st, s, a));
// American only: the Charleston. Joker swaps: American and Rummy Rules. Laying a set from the hand: Rummy Rules
export const charlestonPass = (st, s, ids) => am(st) && AM.charlestonPass(st, s, ids);
export const charlestonVote = (st, s, yes) => am(st) && AM.charlestonVote(st, s, yes);
export const botCharleston = (st, s) => AM.botCharleston(st, s);
export const swapJoker = (st, s, owner, mi) => !!mod(st) && mod(st).swapJoker(st, s, owner, mi);
export const laySet = (st, s, type, use, mi) => rr(st) && RR.laySet(st, s, type, use, mi);
export const passDir = st => (am(st) ? AM.passDir(st) : null);
export const isAmerican = am;
export const isRummy = rr;
export const claimMs = st => (rr(st) ? RR.CLAIM_MS : CLAIM_MS);
