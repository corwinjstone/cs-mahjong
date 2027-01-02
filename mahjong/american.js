// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// american.js — American Mahjong for the Jade Table. Same table state and the same exports as the classic
// rules in game.js, which hands every table whose variant is 'american' to the functions here.
//
// How American play differs from classic:
//  • 152 tiles: the 144 classic tiles plus 8 jokers (ids 144-151). Flowers stay in the hand and are used in hands.
//  • Before play, the Charleston: everyone passes 3 tiles right, across, then left; then, if nobody stops it,
//    left, across, right again. Jokers are never passed.
//  • You win only with a hand from the card (CARD below). The official league card is copyrighted and changes
//    every year, so this is the Jade Table's own card: Corwin's Jade Table Practice Card (2027 Edition), kept in
//    his "Jade Table - American Mahjong Practice Card Configs" sheet. Each line keeps the sheet's Hand_ID, hint
//    and bot weight; a sheet row allowing "1 or 2 suits" is two lines here with the same id.
//  • Discards can only be called to complete a group of 3, 4 or 5 identical tiles (exposed face up), or for Mahjong.
//    Jokers stand in for any tile in a group of 3 or more, never in a single or a pair.
//  • On your turn you may take a joker from any exposed group by giving the real tile it stands for.
//  • A hand pays its value from the card: double from the discarder (others pay once), double from everyone on a
//    self-drawn win, and double again with no jokers (except Singles and Pairs, where jokers can't be used).
import { CLAIM_MS, WINDS, kindOf, nextSeat, windOf } from './game.js';

export const JOKER = 42;              // the joker's kind number (face 42)
export const isJoker = id => id >= 144;
// American counting kinds: 0-33 as classic, every flower is the same kind (34), jokers are 35
const ak = id => (id < 136 ? id >> 2 : id < 144 ? 34 : 35);
const F = 34, J = 35, SOAP = 33;
const DRAGON_OF = [33, 32, 31];        // dots: white (soap), bams: green, craks: red
const SUIT_NAME = ['Dot', 'Bam', 'Crak'];

// ---------------------------------------------------------------- the card
// Each hand is written in tiles: F flower, 0 soap (white dragon used as zero), E S W N winds, D a dragon,
// 1-9 numbers, x y z u v w six numbers in a row (x, x+1, …), p q r three numbers that can each be anything
// (all different). "/a" "/b" "/c" give the suit: different letters are
// different suits, and a dragon follows the suit of its letter (dots-soap, bams-green, craks-red).
// A token of one repeated tile is a group; jokers can fill groups of 3 or more. C = concealed (no calling to expose).
export const CARD_YEAR = 2027;
export const CARD_NAME = 'Jade Table Practice Card (2027 Edition)';
export const CARD = [
  // 2027
  { id: 'YR-01', cat: '2027', h: 'FF 2027/a 2222/b 7777/b', v: 25, w: 1.2, hint: 'Two Flowers, 2-0-2-7 in one suit, plus a Kong of 2s and a Kong of 7s in a second suit.' },
  { id: 'YR-02', cat: '2027', h: '222/a 000 2222/b 7777/c', v: 25, w: 1.2, hint: 'Pung of 2s, Pung of White Dragons (0s), Kong of 2s, and Kong of 7s.' },
  { id: 'YR-03', cat: '2027', h: 'FF 2027/a 2027/b 0000', v: 50, C: true, nj: true, w: 0.6, hint: 'Two Flowers, two matching 2-0-2-7 sequences in separate suits, and a Kong of White Dragons.' },
  { id: 'YR-04', cat: '2027', h: '2027/a NNNN EEEE WW', v: 30, w: 1.0, hint: '2-0-2-7 in one suit, Kong of Norths, Kong of Easts, and a pair of Wests.' },
  // even numbers
  { id: 'EV-01', cat: 'Even numbers', h: '222/a 444/a 6666/a 8888/a', v: 25, w: 1.3, hint: 'Pung of 2s, Pung of 4s, Kong of 6s, and Kong of 8s, all in one suit.' },
  { id: 'EV-01', cat: 'Even numbers', h: '222/a 444/a 6666/b 8888/b', v: 25, w: 1.3, hint: 'Pung of 2s, Pung of 4s, Kong of 6s, and Kong of 8s, in two suits.' },
  { id: 'EV-02', cat: 'Even numbers', h: 'FF 222/a 444/a 666/b 888/b', v: 25, w: 1.3, hint: 'Two Flowers plus Pungs of 2, 4, 6, and 8 split across two suits.' },
  { id: 'EV-03', cat: 'Even numbers', h: '22/a 44/a 666/b 888/b DDDD/c', v: 30, w: 1.0, hint: 'Pairs of 2 and 4, Pungs of 6 and 8, and a Kong of any Dragon.' },
  { id: 'EV-04', cat: 'Even numbers', h: '2222/a 44/a 66/a 8888/a FF', v: 30, w: 1.0, hint: 'Kongs of 2 and 8, pairs of 4 and 6, plus two Flowers, all in one suit.' },
  { id: 'EV-05', cat: 'Even numbers', h: 'FF 2222/a 4444/b 6666/c', v: 25, w: 1.2, hint: 'Two Flowers and Kongs of 2, 4, and 6 (one rank per suit).' },
  // odd numbers
  { id: 'OD-01', cat: 'Odd numbers', h: '111/a 333/a 5555/a 7777/a', v: 25, w: 1.3, hint: 'Pungs of 1 and 3, Kongs of 5 and 7, all in one suit.' },
  { id: 'OD-01', cat: 'Odd numbers', h: '111/a 333/a 5555/b 7777/b', v: 25, w: 1.3, hint: 'Pungs of 1 and 3, Kongs of 5 and 7, in two suits.' },
  { id: 'OD-02', cat: 'Odd numbers', h: 'FF 111/a 333/a 555/b 999/b', v: 25, w: 1.3, hint: 'Two Flowers plus Pungs of 1, 3, 5, and 9 across two suits.' },
  { id: 'OD-03', cat: 'Odd numbers', h: '11/a 33/a 555/b 777/b 9999/b', v: 30, w: 1.0, hint: 'Pairs of 1 and 3, Pungs of 5 and 7, and a Kong of 9.' },
  { id: 'OD-04', cat: 'Odd numbers', h: '3333/a 55/a 77/a 9999/a FF', v: 30, w: 1.0, hint: 'Kongs of 3 and 9, pairs of 5 and 7, and two Flowers, all in one suit.' },
  { id: 'OD-05', cat: 'Odd numbers', h: '1111/a 55/b 5555/c 9999/a', v: 45, C: true, nj: true, w: 0.7, hint: 'Kongs of 1 and 9, plus a Kong and pair of 5s across three suits.' },
  // like numbers
  { id: 'LK-01', cat: 'Like numbers', h: 'FF xxxx/a xxxx/b xxxx/c', v: 25, w: 1.2, hint: 'Two Flowers and a Kong of the same number in all three suits.' },
  { id: 'LK-02', cat: 'Like numbers', h: 'FF xxxx/a xxx/b xxx/c DD/a', v: 30, w: 1.0, hint: 'Two Flowers, Kong and two Pungs of the same number across 3 suits, plus a Dragon pair.' },
  { id: 'LK-03', cat: 'Like numbers', h: 'xxx/a xxxx/b xxx/c DDDD/b', v: 30, w: 1.0, hint: 'Pung, Kong, and Pung of the same number across all 3 suits, plus a matching Dragon Kong.' },
  { id: 'LK-04', cat: 'Like numbers', h: 'FF xx/a xxx/b xxxx/c DDD/c', v: 50, C: true, nj: true, w: 0.6, hint: 'Two Flowers, pair/Pung/Kong of the same number across 3 suits, plus a Dragon Pung.' },
  // in a row
  { id: 'CR-01', cat: 'In a row', h: 'xxx/a yyy/a zzzz/a uuuu/a', v: 25, w: 1.3, hint: 'Any 4 consecutive numbers in one suit: Pungs of the first two, Kongs of the last two.' },
  { id: 'CR-01', cat: 'In a row', h: 'xxx/a yyy/a zzzz/b uuuu/b', v: 25, w: 1.3, hint: 'Any 4 consecutive numbers in two suits: Pungs of the first two, Kongs of the last two.' },
  { id: 'CR-02', cat: 'In a row', h: 'FF xxx/a yyy/a zzz/b uuu/b', v: 25, w: 1.3, hint: 'Two Flowers plus Pungs of any 4 consecutive numbers across two suits.' },
  { id: 'CR-03', cat: 'In a row', h: 'xx/a yy/a zzz/a uuu/a vvvv/a', v: 30, w: 1.0, hint: 'Any 5 consecutive numbers in one suit: pairs of the first two, Pungs of 3rd & 4th, Kong of 5th.' },
  { id: 'CR-04', cat: 'In a row', h: 'xxxx/a yy/a zz/a uuuu/a FF', v: 30, w: 1.0, hint: 'Any 4 consecutive numbers in one suit: Kongs on the ends, pairs in the middle, plus two Flowers.' },
  { id: 'CR-05', cat: 'In a row', h: 'xxx/a yyy/a zzz/a uuu/a vv/a', v: 45, C: true, nj: true, w: 0.7, hint: 'Any 5 consecutive numbers in one suit: four Pungs and a pair.' },
  { id: 'CR-06', cat: 'In a row', h: 'FF xyzu/a vvvv/a wwww/a', v: 30, w: 1.0, hint: 'Two Flowers, a 4-tile straight run, plus Kongs of the next two consecutive numbers.' },
  // winds and dragons
  { id: 'WD-01', cat: 'Winds and dragons', h: 'NNNN EEEE WWWW SS', v: 25, w: 1.2, hint: 'Kongs of North, East, and West plus a pair of Souths.' },
  { id: 'WD-02', cat: 'Winds and dragons', h: 'FF NNN EEE WWW SSS', v: 25, w: 1.2, hint: 'Two Flowers and a Pung of each Wind.' },
  { id: 'WD-03', cat: 'Winds and dragons', h: 'FF DDDD/a DDDD/b DDDD/c', v: 30, w: 1.0, hint: 'Two Flowers and a Kong of Red, Green, and White Dragons.' },
  { id: 'WD-04', cat: 'Winds and dragons', h: 'NN EE WW SS DDD/a DDD/b', v: 35, w: 0.9, hint: 'A pair of all four Winds plus Pungs of any two Dragons.' },
  // quints
  { id: 'QT-01', cat: 'Quints', h: 'FF xxxxx/a yyyyy/a zz/a', v: 40, w: 0.8, hint: 'Two Flowers, Quints of any two consecutive numbers, and a pair of the third.' },
  { id: 'QT-02', cat: 'Quints', h: 'ppppp/a qqqq/b rrrrr/c', v: 40, w: 0.8, hint: 'Quint, Kong, and Quint of any three numbers across three suits.' },
  { id: 'QT-03', cat: 'Quints', h: 'FF NNNNN SSSSS DD/a', v: 45, w: 0.7, hint: 'Two Flowers, Quint of Norths, Quint of Souths, and a Dragon pair.' },
  { id: 'QT-04', cat: 'Quints', h: 'xxxxx/a yy/a zz/a uuuuu/a', v: 45, w: 0.7, hint: 'Quints on the ends (1st & 4th) and pairs in the middle (2nd & 3rd) of 4 consecutive numbers.' },
  // singles and pairs
  { id: 'SP-01', cat: 'Singles and pairs', h: 'FF 22/a 44/a 66/a 88/a 22/b 44/b', v: 60, C: true, nj: true, w: 0.5, hint: 'Two Flowers plus six pairs of even numbers (four in one suit, two in another).' },
  { id: 'SP-02', cat: 'Singles and pairs', h: '11/a 33/a 55/a 77/a 99/a NN SS', v: 65, C: true, nj: true, w: 0.5, hint: 'Odd number pairs 1-3-5-7-9 in one suit plus pairs of North and South.' },
  { id: 'SP-03', cat: 'Singles and pairs', h: 'FF 123456/a 123456/b', v: 75, C: true, nj: true, w: 0.4, hint: 'Two Flowers plus two matching 1-to-6 straight runs in two different suits.' },
  { id: 'SP-04', cat: 'Singles and pairs', h: 'NN EE WW SS DD/a DD/b DD/c', v: 75, C: true, nj: true, w: 0.4, hint: 'One pair of every Wind and one pair of every Dragon (no Jokers allowed).' },
];

// parse each hand into groups { n, ch, sv }
function parse(h) {
  const groups = [];
  for (const tok of h.split(' ')) {
    const [body, sv = ''] = tok.split('/');
    if ([...body].every(c => c === body[0])) groups.push({ n: body.length, ch: body[0], sv });
    else for (const c of body) groups.push({ n: 1, ch: c, sv });
  }
  return groups;
}
const OFF = { x: 0, y: 1, z: 2, u: 3, v: 4, w: 5 };
const IND = ['p', 'q', 'r'];   // numbers that can each be anything (all different)
// every way to give the free numbers p q r distinct ranks 1-9
function freeRanks(chs) { if (!chs.length) return [{}]; const out = []; const go = (i, used, cur) => { if (i === chs.length) { out.push({ ...cur }); return; } for (let r = 1; r <= 9; r++) if (!used.has(r)) { used.add(r); cur[chs[i]] = r; go(i + 1, used, cur); used.delete(r); } }; go(0, new Set(), {}); return out; }
// the tile kind one group of a concrete hand needs
function groupKind(g, cc) {
  const s = cc.sv[g.sv];
  return g.ch === 'F' ? F : g.ch === '0' ? SOAP : g.ch in WIND_K ? WIND_K[g.ch] : g.ch === 'D' ? DRAGON_OF[s]
    : g.ch in OFF ? s * 9 + (cc.x + OFF[g.ch]) - 1 : IND.includes(g.ch) ? s * 9 + cc.r[g.ch] - 1 : s * 9 + (+g.ch) - 1;
}
const WIND_K = { E: 27, S: 28, W: 29, N: 30 };
function perms(a) { return a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])); }

// every concrete way to make every hand: { hand index, req: { kind: { small, big } }, jokerable }
export const HANDS = CARD.map((c, i) => ({ ...c, i, groups: parse(c.h) }));
const CONCRETE = [];
for (const hd of HANDS) {
  const vars = [...new Set(hd.groups.filter(g => g.sv).map(g => g.sv))].sort();
  const maxOff = Math.max(-1, ...hd.groups.filter(g => g.ch in OFF).map(g => OFF[g.ch]));
  const xs = maxOff < 0 ? [0] : Array.from({ length: 9 - maxOff }, (_, i) => i + 1);
  const seen = new Set();
  for (const p of perms([0, 1, 2]).map(p => p.slice(0, vars.length))) {
    const sv = Object.fromEntries(vars.map((v, i) => [v, p[i]]));
    const frees = freeRanks(IND.filter(c => hd.groups.some(g => g.ch === c)));
    for (const x of xs) for (const fr of frees) {
      const req = {}; let ok = true;
      for (const g of hd.groups) {
        const k = groupKind(g, { sv, x, r: fr });
        const r = req[k] || (req[k] = { small: 0, big: 0 });
        if (g.n >= 3) { if (r.big) ok = false; r.big = g.n; } else r.small += g.n;
      }
      if (!ok) continue;
      const key = JSON.stringify(Object.entries(req).sort());
      if (seen.has(key)) continue;   // a suit swap that changes nothing (e.g. only one suit letter)
      seen.add(key);
      CONCRETE.push({ hi: hd.i, req, x, sv, r: fr });
    }
  }
}

function countsA(ids) { const c = new Array(36).fill(0); for (const id of ids) c[ak(id)]++; return c; }
const meldKind = m => ak(m.tiles.find(t => !isJoker(t)) ?? m.tiles[0]);

// how a concrete hand fits: missing tiles (0 = complete), or Infinity if the exposed groups can't belong to it
function fit(cc, c, melds, total) {
  const hd = HANDS[cc.hi];
  if (hd.C && melds.length) return Infinity;
  const used = new Set();
  for (const m of melds) {
    const k = meldKind(m), r = cc.req[k];
    if (!r || r.big !== m.tiles.length || used.has(k)) return Infinity;
    used.add(k);
  }
  let missing = 0, deficit = 0, extra = 0;
  for (const key in cc.req) {
    const k = +key, r = cc.req[k], have = c[k];
    const big = used.has(k) ? 0 : r.big;
    if (have < r.small) { missing += r.small - have; deficit += big; continue; }
    const left = have - r.small;
    if (left > big) extra += left - big;
    deficit += Math.max(0, big - left);
  }
  for (let k = 0; k < 35; k++) if (c[k] && !(k in cc.req)) extra += c[k];
  // a hand marked nj (Jokers_Allowed = No on the card) takes no jokers at all: any joker held is a tile to lose
  const jokers = hd.nj ? 0 : c[J];
  if (hd.nj && c[J]) { if (total) return Infinity; extra += c[J]; }
  // a complete hand uses every tile exactly: jokers fill the groups' gaps
  if (total) return missing === 0 && extra === 0 && deficit === jokers ? 0 : Infinity;
  return missing + Math.max(0, deficit - jokers);
}
// the best fits for a set of tiles (sorted, nearest first)
export function bestFits(ids, melds, n = 5) {
  const c = countsA(ids), out = [];
  for (const cc of CONCRETE) { const d = fit(cc, c, melds, false); if (d < Infinity) out.push({ d, cc }); }
  // shown sets that no single card hand can hold (a dead hand): still point at the nearest hands for the tiles
  // in the rack, so the coach never goes dark; the caller is told it can't win
  if (!out.length && melds.length) {
    for (const cc of CONCRETE) { if (HANDS[cc.hi].C) continue; const d = fit(cc, c, [], false); if (d < Infinity) out.push({ d, cc, dead: true }); }
  }
  out.sort((a, b) => a.d - b.d || HANDS[b.cc.hi].v - HANDS[a.cc.hi].v);
  return out.slice(0, n);
}
// the winning hand these 14 tiles make, if any (the most valuable when several fit)
export function winningHand(ids, melds) {
  const total = ids.length + melds.reduce((a, m) => a + m.tiles.length, 0);
  if (total !== 14) return null;
  const c = countsA(ids);
  let best = null;
  for (const cc of CONCRETE) if (fit(cc, c, melds, true) === 0 && (!best || HANDS[cc.hi].v > HANDS[best.hi].v)) best = cc;
  return best;
}
// describe a concrete hand in real tiles, e.g. "FF 2027 (Dots) 2222 Bams 7777 Craks"
export function describe(cc) {
  const hd = HANDS[cc.hi];
  return hd.h.split(' ').map(tok => {
    const [body, sv] = tok.split('/');
    const s = sv ? cc.sv[sv] : null;
    const shown = [...body].map(ch => (ch in OFF ? String(cc.x + OFF[ch]) : IND.includes(ch) ? String(cc.r[ch]) : ch === '0' ? '0' : ch)).join('');
    return s != null && /[0-9xyzuvwpqr]/.test(body) ? `${shown} ${SUIT_NAME[s]}${shown.length > 1 ? 's' : ''}` : s != null && body.includes('D') ? `${shown} (${['Soap', 'Green', 'Red'][s]})` : shown;
  }).join(' · ');
}

// ---------------------------------------------------------------- dealing and the Charleston
const DIRS = { right: 1, across: 2, left: -1 };
const FIRST = ['right', 'across', 'left'], SECOND = ['left', 'across', 'right'];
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
  st.hands[st.dealer].push(st.wall.pop());   // East starts with 14 and discards first
  st.turn = st.dealer; st.last = null; st.claims = {}; st.elig = {}; st.drawn = null;
  st.winner = null; st.result = null; st.handNo++; st.n++;
  st.ch = { round: 1, step: 0, picks: {}, votes: {}, stage: 'pass' };
  st.phase = 'charleston';
  st.call = { seat: st.dealer, type: 'deal', n: st.n };
  return true;
}
// where this pass goes, for this many players (3 players skip "across"; 2 players always pass to each other)
export function passDir(st) {
  const ch = st.ch; if (!ch || ch.stage !== 'pass') return null;
  return (ch.round === 1 ? FIRST : SECOND)[ch.step];
}
function target(st, s, dir) {
  const a = st.active, i = a.indexOf(s), len = a.length;
  if (len === 2) return a[(i + 1) % 2];
  const d = DIRS[dir];
  return a[(i + (len === 3 && dir === 'across' ? 1 : d) + len * 2) % len];
}
function skipAcrossIfThree(st) {
  if (st.active.length === 3 && passDir(st) === 'across') st.ch.step++;
}
// a player chooses their three tiles (never jokers); when everyone has, the tiles move
export function charlestonPass(st, s, ids) {
  if (st.phase !== 'charleston' || st.ch.stage !== 'pass' || st.ch.picks[s]) return false;
  if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3) return false;
  if (ids.some(id => isJoker(id) || !st.hands[s].includes(id))) return false;
  st.ch.picks[s] = ids;
  st.n++;
  if (st.active.every(o => st.ch.picks[o])) movePasses(st);
  return true;
}
function movePasses(st) {
  const dir = passDir(st), give = {};
  for (const s of st.active) { const t = target(st, s, dir); give[t] = st.ch.picks[s]; st.hands[s] = st.hands[s].filter(id => !st.ch.picks[s].includes(id)); }
  for (const s of st.active) st.hands[s].push(...give[s]);
  st.ch.last = { dir, got: give };
  st.ch.picks = {}; st.ch.step++;
  st.call = { seat: -1, type: 'pass', dir, n: st.n };
  skipAcrossIfThree(st);
  if (st.ch.step >= 3) {
    if (st.ch.round === 1) { st.ch.stage = 'vote'; st.ch.votes = {}; }
    else beginPlay(st);
  }
}
// after the first Charleston everyone says whether to do the second; any "stop" ends it
export function charlestonVote(st, s, yes) {
  if (st.phase !== 'charleston' || st.ch.stage !== 'vote' || s in st.ch.votes) return false;
  st.ch.votes[s] = !!yes; st.n++;
  if (!yes) { beginPlay(st); return true; }
  if (st.active.every(o => o in st.ch.votes)) { st.ch.round = 2; st.ch.step = 0; st.ch.stage = 'pass'; skipAcrossIfThree(st); }
  return true;
}
function beginPlay(st) {
  st.phase = 'play'; st.turn = st.dealer; st.ch.stage = 'done';
  const h = st.hands[st.dealer]; st.drawn = h[h.length - 1];
  st.n++; st.call = { seat: st.dealer, type: 'play', n: st.n };
}

// ---------------------------------------------------------------- play
function drawFor(st, s) {
  if (!st.wall.length) { st.drawn = null; return false; }
  const id = st.wall.pop(); st.hands[s].push(id); st.drawn = id; return true;
}
function exhaust(st) {
  st.phase = 'over'; st.winner = -1; st.result = { draw: true, am: true };
  st.call = { seat: -1, type: 'draw', n: st.n };
  st.history = [...(st.history || []), { h: st.handNo, w: -1, draw: true }].slice(-40);
}
function advance(st, s) { st.turn = s; st.phase = 'play'; st.claims = {}; st.elig = {}; if (!drawFor(st, s)) exhaust(st); }

// jokers you could take: any exposed group holding a joker whose tile you have
function swapsFor(st, s) {
  const out = [];
  for (const o of st.active) (st.melds[o] || []).forEach((m, mi) => {
    if (!m.tiles.some(isJoker)) return;
    const k = meldKind(m), mine = st.hands[s].find(id => !isJoker(id) && ak(id) === k);
    if (mine != null) out.push({ owner: o, mi, id: mine, kind: kindOf(mine) });
  });
  return out;
}
export function selfOptions(st, s) {
  if (st.phase !== 'play' || st.turn !== s) return null;
  return { win: !!winningHand(st.hands[s], st.melds[s]), kongs: [], swaps: swapsFor(st, s) };
}
export function claimOptions(st, s) {
  if (st.phase !== 'claim' || !st.last || s === st.last.seat || !st.active.includes(s)) return null;
  const t = st.last.tile; if (isJoker(t)) return null;
  const k = ak(t), hand = st.hands[s], c = countsA(hand), have = c[k] + c[J];
  const win = !!winningHand([...hand, t], st.melds[s]);
  // an exposure has to belong to a hand on the card, together with the sets already shown: offer only the
  // Pung, Kong or Quint that still leave at least one hand you can make
  const fitsCard = n => { const m = [...st.melds[s], { tiles: new Array(n).fill(t) }]; return CONCRETE.some(cc => fit(cc, c, m, false) < Infinity); };
  const o = { win, pung: have >= 2 && fitsCard(3), kong: have >= 3 && fitsCard(4), quint: have >= 4 && fitsCard(5), chows: [] };
  return o.win || o.pung || o.kong || o.quint ? o : null;
}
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
export function swapJoker(st, s, owner, mi) {
  if (st.phase !== 'play' || st.turn !== s) return false;
  const sw = swapsFor(st, s).find(x => x.owner === owner && x.mi === mi); if (!sw) return false;
  const m = st.melds[owner][mi], j = m.tiles.find(isJoker);
  m.tiles[m.tiles.indexOf(j)] = sw.id;
  st.hands[s].splice(st.hands[s].indexOf(sw.id), 1); st.hands[s].push(j);
  st.n++; st.call = { seat: s, type: 'swap', owner, n: st.n };
  return true;
}
export const selfKong = () => false;
export function selfWin(st, s) {
  const o = selfOptions(st, s); if (!o || !o.win) return false;
  finish(st, s, true, -1); return true;
}
const SIZE = { pung: 3, kong: 4, quint: 5 };
export function resolveClaims(st, decide) {
  if (st.phase !== 'claim') return false;
  const d = st.last.seat, tile = st.last.tile, k = ak(tile);
  let best = null, bestRank = 0;
  for (let s = nextSeat(st, d); s !== d; s = nextSeat(st, s)) {
    const o = claimOptions(st, s); if (!o) continue;
    const saved = st.claims && st.claims[s];
    const c = st.seats[s].bot ? decide(st, s, o) : saved && saved.n === st.n ? saved : null;
    if (!c || c.type === 'pass') continue;
    const ok = c.type === 'win' ? o.win : !!o[c.type] && c.type in SIZE;
    if (!ok) continue;
    const r = c.type === 'win' ? 2 : 1;
    if (r > bestRank) { bestRank = r; best = { s, type: c.type }; }
  }
  st.n++;
  if (!best) { advance(st, nextSeat(st, d)); return true; }
  const s = best.s;
  st.call = { seat: s, type: best.type, n: st.n }; st.claims = {}; st.elig = {};
  st.discards[d].pop();
  if (best.type === 'win') { st.hands[s].push(tile); finish(st, s, false, d); return true; }
  // expose: the called tile, matching tiles first, then jokers
  const need = SIZE[best.type] - 1, hand = st.hands[s];
  const real = hand.filter(id => !isJoker(id) && ak(id) === k).slice(0, need);
  const jokers = hand.filter(isJoker).slice(0, need - real.length);
  const used = [...real, ...jokers];
  st.hands[s] = hand.filter(id => !used.includes(id));
  st.melds[s].push({ type: best.type, tiles: [...used, tile], from: d });
  st.turn = s; st.phase = 'play'; st.drawn = null;
  return true;
}

// ---------------------------------------------------------------- scoring
function finish(st, s, self, from) {
  const cc = winningHand(st.hands[s], st.melds[s]), hd = HANDS[cc.hi];
  const all = [...st.hands[s], ...st.melds[s].flatMap(m => m.tiles)];
  const jokerFree = !all.some(isJoker) && !hd.nj && hd.cat !== 'Singles and pairs';
  const value = hd.v * (jokerFree ? 2 : 1);
  const items = [{ label: `${hd.cat}: ${describe(cc)}`, val: hd.v }];
  if (jokerFree) items.push({ label: 'No jokers', val: 'double' });
  if (self) items.push({ label: 'Self-drawn', val: 'everyone pays double' });
  else items.push({ label: 'On a discard', val: 'discarder pays double' });
  const pay = {};
  for (const o of st.active) pay[o] = 0;
  for (const o of st.active) {
    if (o === s) continue;
    const amt = self ? value * 2 : o === from ? value * 2 : value;
    pay[o] -= amt; pay[s] += amt;
  }
  for (const o of st.active) st.scores[o] = (st.scores[o] || 0) + pay[o];
  st.phase = 'over'; st.winner = s; st.n++;
  st.result = { am: true, self, from, fan: hd.v, pts: value, items, pay, dealer: st.dealer, hand: hd.i, jokerFree };
  st.history = [...(st.history || []), { h: st.handNo, w: s, self, from: self ? -1 : from, fan: hd.v, pts: value, am: true, pay: { ...pay }, items: [hd.cat] }].slice(-40);
  st.call = { seat: s, type: 'win', n: st.n };
  if (s !== st.dealer) st.dealer = nextSeat(st, st.dealer);
}

// ---------------------------------------------------------------- bots
// Strength per table or seat, as in Classic: 1 Apprentice, 2 Club Player, 3 Master, 4 Grandmaster.
//   Apprentice   slips now and then (throws a tile its hand wanted), rarely swaps for jokers or calls.
//   Club Player  the original House Player: aims at the card hands nearest its tiles.
//   Master       weighs more possible hands before letting a tile go, and takes jokers more often.
//   Grandmaster  plays like a Master and won't feed a player with three exposures the tiles they're showing.
const lvlOf = (st, s) => Math.max(1, Math.min(4, (st.seats && st.seats[s] && st.seats[s].lvl) || st.botLvl || 2));
// a bot aims at the card hands its tiles are nearest to, and keeps what those hands use
function keepScore(ids, melds, wide = 4) {
  const fits = bestFits(ids, melds, wide);
  // the card's bot weight: a bot leans toward the hands Corwin marked as good to chase early
  return fits.length ? fits.reduce((a, f, i) => a + (f.d / (HANDS[f.cc.hi].w || 1)) * (i ? 0.25 : 1), 0) : 99;
}
function worstTiles(ids, melds, n, banned = isJoker, wide = 4, extra = null) {
  const out = [], pool = [...ids];
  for (let r = 0; r < n; r++) {
    let best = null, bv = Infinity;
    const tried = new Set();
    for (const id of pool) {
      if (banned(id) || tried.has(ak(id))) continue;
      tried.add(ak(id));
      const rest = pool.filter(x => x !== id), v = keepScore(rest, melds, wide) + (id % 5) * 0.001 + (extra ? extra(id) : 0);
      if (v < bv) { bv = v; best = id; }
    }
    if (best == null) break;
    out.push(best); pool.splice(pool.indexOf(best), 1);
  }
  return out;
}
// Grandmaster: a tile is risky to throw when a player with three or more exposures is showing that kind
function feedRisk(st, s) {
  const hot = new Set();
  for (const o of st.active) if (o !== s && (st.melds[o] || []).length >= 3) for (const m of st.melds[o]) for (const id of m.tiles) if (!isJoker(id)) hot.add(ak(id));
  return hot.size ? id => (hot.has(ak(id)) ? 1.5 : 0) : null;
}
export function botCharleston(st, s) {
  if (st.ch.stage === 'vote') return { type: 'vote', yes: true };
  const lvl = lvlOf(st, s);
  if (lvl === 1 && Math.random() < 0.15) {
    const pool = st.hands[s].filter(id => !isJoker(id)).sort(() => Math.random() - 0.5);
    return { type: 'pass', ids: pool.slice(0, 3) };
  }
  return { type: 'pass', ids: worstTiles(st.hands[s], st.melds[s], 3, isJoker, lvl >= 3 ? 6 : 4) };
}
export function botTurn(st, s) {
  const lvl = lvlOf(st, s), o = selfOptions(st, s), hand = st.hands[s], melds = st.melds[s], wide = lvl >= 3 ? 6 : 4;
  if (o && o.win) return { type: 'win' };
  if (o && o.swaps.length && (lvl > 1 || Math.random() < 0.3)) {
    const sw = o.swaps[0];
    // take a joker when giving that tile doesn't hurt the hand being built (Masters and up accept a little more)
    const slack = lvl >= 3 ? 1 : 0.5;
    if (keepScore(hand.filter(x => x !== sw.id), melds, wide) <= keepScore(hand, melds, wide) + slack) return { type: 'swap', owner: sw.owner, mi: sw.mi };
  }
  if (lvl === 1 && Math.random() < 0.12) {
    const pool = hand.filter(id => !isJoker(id));
    if (pool.length) return { type: 'discard', id: pool[Math.floor(Math.random() * pool.length)] };
  }
  const risk = lvl >= 4 ? feedRisk(st, s) : null;
  return { type: 'discard', id: worstTiles(hand, melds, 1, isJoker, wide, risk)[0] ?? hand[0] };
}
export function botClaim(st, s, o) {
  if (o.win) return { type: 'win' };
  const lvl = lvlOf(st, s);
  if (lvl === 1 && Math.random() < 0.4) return { type: 'pass' };
  const t = st.last.tile, k = ak(t), hand = st.hands[s], melds = st.melds[s];
  const before = bestFits(hand, melds, 1)[0];
  if (!before || HANDS[before.cc.hi].C) return { type: 'pass' };
  const r = before.cc.req[k];
  if (!r || r.big < 3) return { type: 'pass' };
  const type = { 3: 'pung', 4: 'kong', 5: 'quint' }[r.big];
  if (!type || !o[type]) return { type: 'pass' };
  // try it: does exposing this group bring the hand closer?
  const need = r.big - 1, real = hand.filter(id => !isJoker(id) && ak(id) === k).slice(0, need);
  const jokers = hand.filter(isJoker).slice(0, need - real.length), used = [...real, ...jokers];
  const after = bestFits(hand.filter(id => !used.includes(id)), [...melds, { type, tiles: [...used, t] }], 1)[0];
  return after && after.d < before.d ? { type } : { type: 'pass' };
}
export function act(st, s, a) {
  if (a.type === 'win') return selfWin(st, s);
  if (a.type === 'swap') return swapJoker(st, s, a.owner, a.mi);
  if (a.type === 'pass') return charlestonPass(st, s, a.ids);
  if (a.type === 'vote') return charlestonVote(st, s, a.yes);
  return discard(st, s, a.id);
}
export { CLAIM_MS, WINDS, windOf };

// ---------------------------------------------------------------- the coach
// For a hand on the card, where each of your tiles goes: every group with its slots filled by your tiles,
// jokers or still empty, plus the tiles that hand doesn't use. Used to light up tiles like piano keys.
const GROUP_NAME = { 1: 'Single', 2: 'Pair', 3: 'Pung', 4: 'Kong', 5: 'Quint' };
export function plan(ids, melds, cc) {
  const hd = HANDS[cc.hi], pool = [...ids], groups = [];
  const take = (pred, n) => { const out = []; for (let i = 0; i < pool.length && out.length < n; i++) if (pred(pool[i])) { out.push(pool[i]); pool.splice(i--, 1); } return out; };
  const order = [...new Set(hd.groups.filter(g => g.sv).map(g => g.sv))];
  for (const g of hd.groups) {
    const k = groupKind(g, cc);
    groups.push({ n: g.n, k, name: GROUP_NAME[g.n] || g.n + ' alike', color: /[0-9xyzuvwpqrD]/.test(g.ch) && g.ch !== '0' ? order.indexOf(g.sv) : -1, slots: [], exposed: false });
  }
  // exposed groups first, then singles and pairs (real tiles only), then the bigger groups, then jokers
  for (const m of melds) { const k = meldKind(m), gr = groups.find(x => x.k === k && x.n === m.tiles.length && !x.exposed); if (gr) { gr.exposed = true; gr.slots = m.tiles.map(id => ({ id, joker: isJoker(id) })); } }
  for (const gr of groups) if (!gr.exposed && gr.n < 3) gr.slots = take(id => ak(id) === gr.k, gr.n).map(id => ({ id, joker: false }));
  for (const gr of groups) if (!gr.exposed && gr.n >= 3) gr.slots = take(id => ak(id) === gr.k, gr.n).map(id => ({ id, joker: false }));
  if (!hd.nj) for (const gr of groups) if (!gr.exposed && gr.n >= 3) gr.slots.push(...take(isJoker, gr.n - gr.slots.length).map(id => ({ id, joker: true })));
  for (const gr of groups) while (gr.slots.length < gr.n) gr.slots.push({ id: null, joker: false });
  const need = groups.reduce((a, gr) => a + gr.slots.filter(x => x.id == null).length, 0);
  return { hand: hd, cc, groups, unused: pool, need, text: describe(cc) };
}
// the tile kind a group needs, as a face number for drawing (flowers show the first flower)
export const faceOfKind = k => (k === F ? 34 : k);
// the tiles a bot would let go: 3 for a Charleston pass, 1 for a discard
export function suggest(ids, melds, n) { return worstTiles(ids, melds, n); }

// a hand shown in real tiles for the card: the first suit as Dots, the second Bams, the third Craks, and the
// numbers that can be anything starting from 1
export function exampleOf(hi) {
  return CONCRETE.find(cc => cc.hi === hi && Object.entries(cc.sv).every(([v, s]) => s === 'abc'.indexOf(v)) && (cc.x === 0 || cc.x === 1) && Object.entries(cc.r).every(([c, r]) => r === IND.indexOf(c) * 3 + 2))
    || CONCRETE.find(cc => cc.hi === hi);
}
