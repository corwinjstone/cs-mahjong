// progress.js — Phase 1 of the progression plan: Level, Games played and Mastery points, saved on this device.
// (Accounts that carry progress between devices come in Phase 3.)
//
// One finished hand = one game. Abandoned hands never reach the end, so they never count.
// Level = the highest rung whose running game total is reached AND whose promotion test is passed.
// Milestone tests tick off in ordinary play; challenge-series tests need the bot levels and test tables of Phase 2,
// so until then a player who reaches one waits at the rung below it. Today's bots count as Easy.

export const LADDER = [
  { n: 1, title: 'Coin', realm: 'Earth', games: 0, test: 'Starting level' },
  { n: 2, title: 'Bamboo', realm: 'Earth', games: 20, test: 'Win 3 games against Easy bots', kind: 'milestone', done: p => p.botWins >= 3, goal: p => [Math.min(p.botWins, 3), 3] },
  { n: 3, title: 'Blossom', realm: 'Earth', games: 50, test: 'Win 5 games against Easy bots', kind: 'milestone', done: p => p.botWins >= 5, goal: p => [Math.min(p.botWins, 5), 5] },
  { n: 4, title: 'Sparrow', realm: 'Animal', games: 100, test: 'Win 3 of 5 games against Medium bots', kind: 'series' },
  { n: 5, title: 'Crane', realm: 'Animal', games: 175, test: 'Win a concealed hand', kind: 'milestone', done: p => p.concealedWins >= 1, goal: p => [Math.min(p.concealedWins, 1), 1] },
  { n: 6, title: 'Peacock', realm: 'Animal', games: 275, test: 'Win 10 different hands', kind: 'milestone', done: p => p.hands.length >= 10, goal: p => [Math.min(p.hands.length, 10), 10] },
  { n: 7, title: 'Tiger', realm: 'Animal', games: 425, test: 'Finish first or second in 3 of 5 games against Hard bots', kind: 'series' },
  { n: 8, title: 'White Dragon', realm: 'Mystical', games: 650, test: 'Win 3 games against Expert bots', kind: 'milestone', needsBots: true, done: p => (p.expertWins || 0) >= 3, goal: p => [Math.min(p.expertWins || 0, 3), 3] },
  { n: 9, title: 'Red Dragon', realm: 'Mystical', games: 1000, test: 'Win 5 games against Expert bots, one from a called tile', kind: 'milestone', needsBots: true, done: p => (p.expertWins || 0) >= 5 && (p.expertCallWins || 0) >= 1, goal: p => [Math.min(p.expertWins || 0, 5), 5] },
  { n: 10, title: 'Jade Dragon', realm: 'Mystical', games: 1600, test: 'A graded series against Expert bots, plus a coach-reviewed game', kind: 'series' },
];

// Mastery points: every finished game earns some, a win earns more, and a first win with a new hand earns a bonus.
export const MP = { game: 10, win: 25, newHand: 40 };

const KEY = 'mj.progress';
const fresh = () => ({ v: 1, games: 0, mp: 0, wins: 0, botWins: 0, concealedWins: 0, callWins: 0, hands: [], level: 1, seen: [] });

let cache = null;   // read once per visit; record() keeps it current (the table redraws often)
export function load() {
  if (cache) return JSON.parse(JSON.stringify(cache));
  cache = fresh();
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p && p.v === 1) cache = Object.assign(fresh(), p); } catch (e) { /* private mode */ }
  return JSON.parse(JSON.stringify(cache));
}
function save(p) { cache = p; try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode: progress lasts this visit */ } }

// the rung a player stands on: climb while the next rung's game total is reached and its test is passed
export function levelOf(p) {
  let lv = 1;
  for (const r of LADDER.slice(1)) {
    if (p.games < r.games) break;
    if (r.kind !== 'milestone' || !r.done(p)) break;
    lv = r.n;
  }
  return lv;
}
export const rung = n => LADDER[Math.max(1, Math.min(10, n)) - 1];
export const titleOf = p => rung(p.level || levelOf(p)).title;
export const myTitle = () => (cache ? rung(cache.level || 1).title : titleOf(load()));

// what stands between the player and the next rung, for the score card and the Journey page
export function nextStep(p) {
  const lv = p.level || levelOf(p);
  if (lv >= 10) return null;
  const r = rung(lv + 1), gamesLeft = Math.max(0, r.games - p.games);
  const testDone = r.kind === 'milestone' && r.done(p);
  const goal = r.kind === 'milestone' ? r.goal(p) : null;
  const status = r.kind === 'series' || r.needsBots ? 'Arrives with bot levels' : testDone ? 'Passed' : `${goal[0]} of ${goal[1]}`;
  return { rung: r, gamesLeft, gamesNeed: r.games, testDone, status, waiting: gamesLeft === 0 && !testDone };
}

// Count one finished hand. `key` makes it count once (a reload or a late copy of the table never counts it twice).
// info: { won, vsBots, concealed, fromCall, hand (a name for the winning hand or pattern) }
export function record(key, info) {
  const p = load();
  if (p.seen.includes(key)) return null;
  p.seen.push(key); if (p.seen.length > 60) p.seen = p.seen.slice(-60);
  const before = p.level || 1;
  let earned = MP.game, newHand = false;
  p.games++;
  if (info.won) {
    p.wins++; earned += MP.win;
    if (info.vsBots) p.botWins++;
    if (info.concealed) p.concealedWins++;
    if (info.fromCall) p.callWins++;
    if (info.hand && !p.hands.includes(info.hand)) { p.hands.push(info.hand); earned += MP.newHand; newHand = true; }
  }
  p.mp += earned;
  p.level = Math.max(before, levelOf(p));   // levels never drop
  save(p);
  return { p, earned, newHand, levelUp: p.level > before ? rung(p.level) : null };
}
