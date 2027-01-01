// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// progress.js — the player's Level, Games played and Mastery points, saved on this device.
// (Free accounts that carry progress between devices come in Phase 3.)
//
// One completed game = one game. Abandoned games never reach the end, so they never count.
// Games played gates each promotion test (the running totals below); Mastery points track lifetime skill and effort.
// Level = the highest rung whose game total is reached AND whose promotion test is passed. Levels never drop.
//
// House Players come in four tiers (st.botLvl): 1 Apprentice, 2 Club Player, 3 Master, 4 Grandmaster.

export const TIERS = ['Apprentice', 'Club Player', 'Master', 'Grandmaster'];
export const tierName = n => TIERS[Math.max(1, Math.min(4, n || 1)) - 1];
export const tierPlural = n => ['Apprentices', 'Club Players', 'Masters', 'Grandmasters'][Math.max(1, Math.min(4, n || 1)) - 1];

// wins against House Players of at least this tier
const winsAtLeast = (p, t) => [1, 2, 3, 4].filter(x => x >= t).reduce((a, x) => a + (p.winsBy[x] || 0), 0);

export const LADDER = [
  { n: 1, title: 'Coin', realm: 'Earth', games: 0, test: 'Starting level' },
  { n: 2, title: 'Bamboo', realm: 'Earth', games: 20, test: 'Win 3 games against Apprentices', kind: 'milestone', done: p => winsAtLeast(p, 1) >= 3, goal: p => [Math.min(winsAtLeast(p, 1), 3), 3] },
  { n: 3, title: 'Blossom', realm: 'Earth', games: 50, test: 'Win 5 games against Apprentices', kind: 'milestone', done: p => winsAtLeast(p, 1) >= 5, goal: p => [Math.min(winsAtLeast(p, 1), 5), 5] },
  { n: 4, title: 'Sparrow', realm: 'Animal', games: 100, test: 'Win 3 of 5 games against Club Players', kind: 'series', tier: 2, need: 3, count: 'win' },
  { n: 5, title: 'Crane', realm: 'Animal', games: 175, test: 'Win a concealed hand (American) or a fully concealed hand with no exposed melds (Classic)', kind: 'milestone', done: p => p.concealedWins >= 1, goal: p => [Math.min(p.concealedWins, 1), 1] },
  { n: 6, title: 'Peacock', realm: 'Animal', games: 275, test: 'Win 10 different hands from the card (American) or 10 distinct winning patterns (Classic or Rummy Rules)', kind: 'milestone', done: p => p.hands.length >= 10, goal: p => [Math.min(p.hands.length, 10), 10] },
  { n: 7, title: 'Tiger', realm: 'Animal', games: 425, test: 'Finish first or second in 3 of 5 games against Masters', kind: 'series', tier: 3, need: 3, count: 'top2' },
  { n: 8, title: 'White Dragon', realm: 'Mystical', games: 650, test: 'Win 3 games against Grandmasters', kind: 'milestone', done: p => (p.winsBy[4] || 0) >= 3, goal: p => [Math.min(p.winsBy[4] || 0, 3), 3] },
  { n: 9, title: 'Red Dragon', realm: 'Mystical', games: 1000, test: 'Win 5 games against Grandmasters, one from a called tile (American) or a claimed discard (Classic)', kind: 'milestone', done: p => (p.winsBy[4] || 0) >= 5 && p.gmCallWins >= 1, goal: p => [Math.min(p.winsBy[4] || 0, 5), 5] },
  { n: 10, title: 'Jade Dragon', realm: 'Mystical', games: 1600, test: 'A graded series against Grandmasters: win 3 of 5', kind: 'series', tier: 4, need: 3, count: 'win' },
];
// the one-time Skill check: opens ranked play without raising Level (ranked play itself comes with Jade Club)
export const SKILL = { title: 'Skill check', test: 'Win 3 of 5 games against Masters', tier: 3, need: 3, count: 'win' };
export const SERIES_LEN = 5, RETRY_GAMES = 10, STAR_GAMES = 400;

// Mastery points: every game earns some, harder House Players pay more, a win more again,
// and the first win with a new hand or pattern earns a bonus. Index = House Player tier (0 = none at the table).
export const MP = { game: [10, 10, 12, 14, 16], win: [30, 25, 35, 45, 60], newHand: 40 };

// cosmetics unlocked by Level: tile backs tint the jade back; the gold nameplate is the top prize
export const UNLOCKS = [
  { at: 1, kind: 'back', id: 'jade', name: 'Jade tile back' },
  { at: 3, kind: 'back', id: 'rose', name: 'Rose quartz tile back' },
  { at: 4, kind: 'medal', id: 'earth', name: 'Earth realm medal' },
  { at: 5, kind: 'back', id: 'lapis', name: 'Lapis tile back' },
  { at: 7, kind: 'back', id: 'onyx', name: 'Onyx tile back' },
  { at: 8, kind: 'medal', id: 'animal', name: 'Animal realm medal' },
  { at: 9, kind: 'back', id: 'cinnabar', name: 'Cinnabar tile back' },
  { at: 10, kind: 'back', id: 'imperial', name: 'Imperial jade tile back' },
  { at: 10, kind: 'plate', id: 'gold', name: 'Gold nameplate' },
  { at: 10, kind: 'medal', id: 'mystical', name: 'Mystical realm medal' },
];
export const unlocked = (p, id) => UNLOCKS.some(u => u.id === id && (p.level || 1) >= u.at);

const KEY = 'mj.progress';
const fresh = () => ({ v: 2, games: 0, mp: 0, wins: 0, winsBy: {}, concealedWins: 0, callWins: 0, gmCallWins: 0, hands: [], level: 1, passed: [], series: null, retryAt: {}, snooze: {}, rankedEligible: false, seen: [], log: [] });
function migrate(p) {
  if (!p || typeof p !== 'object') return fresh();
  if (p.v === 1) {   // Phase 1 counted every House Player as an Apprentice
    p.winsBy = { 1: p.botWins || 0 };
    delete p.botWins; delete p.expertWins; delete p.expertCallWins;
    p.v = 2;
  }
  return p.v === 2 ? Object.assign(fresh(), p) : fresh();
}

let cache = null;   // read once per visit; record() keeps it current (the table redraws often)
const copy = o => JSON.parse(JSON.stringify(o));
export function load() {
  if (!cache) { cache = fresh(); try { cache = migrate(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { /* private mode */ } }
  return copy(cache);
}
function save(p) { cache = p; try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode: progress lasts this visit */ } }

const testDone = (p, r) => (r.kind === 'milestone' ? r.done(p) : r.kind === 'series' ? p.passed.includes(r.n) : true);
// the rung a player stands on: climb while the next rung's game total is reached and its test is passed
export function levelOf(p) {
  let lv = 1;
  for (const r of LADDER.slice(1)) {
    if (p.games < r.games || !testDone(p, r)) break;
    lv = r.n;
  }
  return lv;
}
export const rung = n => LADDER[Math.max(1, Math.min(10, n)) - 1];
export const starsOf = p => ((p.level || 1) >= 10 ? Math.max(0, Math.floor((p.games - 1600) / STAR_GAMES)) : 0);
export const titleOf = p => rung(p.level || levelOf(p)).title + (starsOf(p) ? ' ' + '★'.repeat(Math.min(5, starsOf(p))) : '');
export const myTitle = () => titleOf(cache || load());

// a challenge-series test the player can take now
export function offerableTest(p) {
  const lv = p.level || 1;
  if (lv >= 10) return null;
  const r = rung(lv + 1);
  if (r.kind !== 'series' || p.passed.includes(r.n) || p.games < r.games || p.games < (p.retryAt[r.n] || 0)) return null;
  return { id: 'r' + r.n, n: r.n, title: r.title + ' test', test: r.test, tier: r.tier, need: r.need, count: r.count };
}
export function skillOffer(p) {
  if (p.rankedEligible || (p.level || 1) >= 4 || p.games < (p.retryAt.skill || 0)) return null;
  return { id: 'skill', n: 0, title: SKILL.title, test: SKILL.test, tier: SKILL.tier, need: SKILL.need, count: SKILL.count };
}
// starting a test again (after leaving its table) picks up the series where it stopped
export function startSeries(t) {
  const p = load();
  if (!p.series || p.series.id !== t.id) p.series = { id: t.id, n: t.n, title: t.title, tier: t.tier, need: t.need, count: t.count, res: [] };
  save(p);
  return copy(p.series);
}
export function snooze(id) { const p = load(); p.snooze[id] = p.games + 5; save(p); }
export const snoozed = (p, id) => p.games < (p.snooze[id] || 0);

// what stands between the player and the next rung, for the score card and the Journey page
export function nextStep(p) {
  const lv = p.level || 1;
  if (lv >= 10) return null;
  const r = rung(lv + 1), gamesLeft = Math.max(0, r.games - p.games), done = testDone(p, r);
  let status;
  if (done) status = 'Passed';
  else if (r.kind === 'milestone') { const g = r.goal(p); status = `${g[0]} of ${g[1]}`; }
  else if (p.series && p.series.id === 'r' + r.n) status = `In progress: ${p.series.res.filter(Boolean).length} of ${r.need}, game ${p.series.res.length + 1} of ${SERIES_LEN} next`;
  else if (gamesLeft) status = 'Opens at ' + r.games + ' games';
  else if (p.games < (p.retryAt[r.n] || 0)) status = `Try again in ${p.retryAt[r.n] - p.games} games`;
  else status = 'Ready to take';
  return { rung: r, gamesLeft, gamesNeed: r.games, testDone: done, status };
}

// Count one completed game. `key` makes it count once (a reload or a late copy of the table never counts it twice).
// info: { won, tier (House Player tier at the table, 0 if none), concealed, fromCall, hand, top2, test (series id or null), variant }
export function record(key, info) {
  const p = load();
  if (p.seen.includes(key)) return null;
  p.seen.push(key); if (p.seen.length > 60) p.seen = p.seen.slice(-60);
  const before = p.level || 1, t = info.tier || 0;
  let earned = MP.game[t], newHand = false;
  p.games++;
  if (info.won) {
    p.wins++; earned += MP.win[t];
    if (t) p.winsBy[t] = (p.winsBy[t] || 0) + 1;
    if (info.concealed) p.concealedWins++;
    if (info.fromCall) { p.callWins++; if (t === 4) p.gmCallWins++; }
    if (info.hand && !p.hands.includes(info.hand)) { p.hands.push(info.hand); earned += MP.newHand; newHand = true; }
  }
  p.mp += earned;
  p.log = (p.log || []).concat({ n: p.games, mp: earned, won: !!info.won, tier: t, v: info.variant || '', test: !!info.test }).slice(-40);
  // a game at a test table counts toward the series that table was set up for
  let series = null;
  const s = p.series;
  if (s && info.test === s.id && s.res.length < SERIES_LEN) {
    s.res.push(s.count === 'top2' ? !!info.top2 : !!info.won);
    const got = s.res.filter(Boolean).length, left = SERIES_LEN - s.res.length;
    series = { ...copy(s), got, left, over: false, passed: false };
    if (got >= s.need) {   // passed: the series ends as soon as the target is reached
      series.over = series.passed = true;
      if (s.id === 'skill') p.rankedEligible = true; else if (!p.passed.includes(s.n)) p.passed.push(s.n);
      p.series = null;
    } else if (got + left < s.need) {   // passing is out of reach: it ends early, and a short wait follows
      series.over = true;
      p.retryAt[s.id === 'skill' ? 'skill' : s.n] = p.games + RETRY_GAMES;
      p.series = null;
    }
  }
  p.level = Math.max(before, levelOf(p));   // levels never drop
  save(p);
  const unlocks = UNLOCKS.filter(u => u.at > before && u.at <= p.level);
  return { p: copy(p), earned, newHand, levelUp: p.level > before ? rung(p.level) : null, series, unlocks };
}

// the owner's level art (cut from his "Player Level Indicators" sheet, pixels unchanged): the figure, or its mini badge
const ART = ['coin', 'bamboo', 'blossom', 'sparrow', 'crane', 'peacock', 'tiger', 'white-dragon', 'red-dragon', 'jade-dragon'];
export const levelArt = (n, badge = false) => `brand/levels/${ART[Math.max(1, Math.min(10, n)) - 1]}${badge ? '-badge' : ''}.webp`;
