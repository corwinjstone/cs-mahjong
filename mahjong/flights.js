// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// flights.js — one tile flight at a time.
// A single move in the rules often shifts several tiles at once: a discard flies out, that rack closes up, and the
// next player's draw flies in, all in the same instant. This sorts those shifts into steps, so the scene can start
// each step only when the one before it has landed.

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const inRack = p => Math.max(Math.abs(p.x), Math.abs(p.z)) > 3.25;
const MANY = 12;   // a new deal, the 2D view, a reveal: everything moves together, as one gesture

// tiles: [{ id, u: { tp, owner }, to: { p, owner }, flower }] whose place is changing. Side 0 is you.
// Returns { now: [...], steps: [[...], ...] }: `now` starts at once (your own hand always answers straight away).
export function planFlights(tiles) {
  const flying = tiles.filter(t => t.u.owner !== t.to.owner || far(t.u.tp, t.to.p) >= 0.6);
  if (flying.length > MANY) return { now: tiles, steps: [] };
  const now = [], out = new Map(), slides = [], draws = [], wall = [];
  for (const t of tiles) {
    const from = t.u.owner, to = t.to.owner;
    if (from === 0) now.push(t);                                       // yours: sorting your rack, your discard, your call
    else if (from === -1 && to >= 0) draws.push(t);                    // from the wall into a hand
    else if (from === -1) wall.push(t);
    else if (from === to && (far(t.u.tp, t.to.p) < 0.6 || (inRack(t.u.tp) && inRack(t.to.p)))) slides.push(t); // a rack closing up
    else { if (!out.has(to)) out.set(to, []); out.get(to).push(t); }   // a discard, or the tiles of one call or pass
  }
  draws.sort((a, b) => (b.flower ? 1 : 0) - (a.flower ? 1 : 0));       // a flower is laid down before its replacement is drawn
  return { now, steps: [...out.values(), slides, ...draws.map(d => [d]), wall].filter(s => s.length) };
}

// has every tile of a step all but arrived? (close enough that the next one can leave without looking crowded)
export const landed = step => step.every(t => t.u.lp && far(t.u.lp, t.u.tp) < 0.12);
