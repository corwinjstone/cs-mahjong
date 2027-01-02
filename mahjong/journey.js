// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// journey.js — the My journey page, built with the same patterns as the Studio dashboard:
// a row of KPI tiles, then cards on a 12-column grid (title, hint, chart or table),
// bar lists with values at the end, pills for status, and a tooltip on every bar.
import * as PR from './progress.js';

const NS = 'http://www.w3.org/2000/svg';
const h = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null) e.append(k); return e; };
const s = (tag, attrs = {}, kids = []) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of [].concat(kids)) if (k != null) e.append(k); return e; };
const fmt = v => Number(v || 0).toLocaleString('en-US');
// chart colours: the Studio's validated slots
const C = { 1: '#338ced', 2: '#e76624', 3: '#00a888', 4: '#d28e05' };

let tip = null;
function showTip(e, html) {
  if (!tip) { tip = h('div', { className: 'jtip', hidden: true }); document.body.append(tip); }
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
const hideTip = () => { if (tip) tip.hidden = true; };
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function card(cls, title, hint, ...body) {
  return h('div', { className: 'jcard ' + cls }, [h('h3', { textContent: title }), hint ? h('div', { className: 'hint', textContent: hint }) : null, ...body]);
}
const kpi = (label, value, note, cls = '') => h('div', { className: 'jkpi ' + cls }, [h('div', { className: 'l', textContent: label }), h('div', { className: 'v', textContent: value }), note ? h('div', { className: 'd', textContent: note }) : null]);
const pill = (text, kind = '') => h('span', { className: 'jpill ' + kind, textContent: text });

// horizontal bars for categories, with the value written at the end of each bar (as in the Studio)
function barList(rows, show = r => fmt(r.value)) {
  const W = 360, rowH = 30, L = 116, R = 54, H = rows.length * rowH + 4, iw = W - L - R;
  const max = Math.max(1, ...rows.map(r => r.max || r.value));
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'jchart', role: 'img' });
  rows.forEach((r, i) => {
    const y = i * rowH + 6, w = Math.max(r.value > 0 ? 4 : 0, (Math.min(r.value, r.max || r.value) / (r.max || max)) * iw);
    svg.append(s('text', { x: L - 8, y: y + 13, 'text-anchor': 'end', class: 'lab' }, r.label));
    svg.append(s('rect', { x: L, y, width: iw, height: 18, rx: 4, fill: 'rgba(232,224,200,.06)' }));
    if (w) svg.append(s('rect', { x: L, y, width: w, height: 18, rx: 4, fill: r.color || C[3] }));
    svg.append(s('text', { x: L + w + 6, y: y + 13, class: 'val' }, show(r)));
    const hit = s('rect', { x: 0, y: y - 4, width: W, height: rowH, class: 'hit' });
    hit.addEventListener('pointermove', e => showTip(e, `<b>${esc(r.label)}</b>${r.max ? fmt(r.value) + ' so far' : esc(show(r))}${r.note ? '<br>' + esc(r.note) : ''}`)); hit.addEventListener('pointerleave', hideTip);
    svg.append(hit);
  });
  return svg;
}
// Mastery points earned in each recent game, wins in gold (a column chart like the Studio's)
function recentChart(log) {
  const W = 560, H = 190, L = 34, R = 8, T = 10, B = 22, iw = W - L - R, ih = H - T - B, n = log.length;
  const top = Math.max(20, ...log.map(g => g.mp)), max = Math.ceil(top / 20) * 20, slot = iw / Math.max(n, 12), bw = Math.max(4, Math.min(22, slot - 3));
  const Y = v => T + ih - (v / max) * ih;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'jchart', role: 'img', 'aria-label': 'Mastery points in recent games' });
  const g = s('g', { class: 'grid' });
  for (let k = 0; k <= 4; k++) { const v = (max * k) / 4, y = Y(v); g.append(s('line', { x1: L, x2: W - R, y1: y, y2: y })); svg.append(s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, fmt(v))); }
  svg.prepend(g);
  log.forEach((gm, i) => {
    const x = L + i * slot + (slot - bw) / 2, y = Y(gm.mp), hgt = T + ih - y, r = Math.min(4, bw / 2, hgt);
    svg.append(s('path', { d: `M${x},${T + ih}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${T + ih}Z`, fill: gm.won ? '#d8b76a' : C[3] }));
    const hit = s('rect', { x: L + i * slot, y: T, width: slot, height: ih, class: 'hit' });
    const who = gm.tier ? 'vs ' + PR.tierPlural(gm.tier) : 'with friends';
    hit.addEventListener('pointermove', e => showTip(e, `<b>Game ${fmt(gm.n)}${gm.won ? ' · Win' : ''}</b>+${gm.mp} Mastery points<br>${esc((gm.v === 'american' ? 'American' : gm.v === 'rummy' ? 'Rummy Rules' : 'Classic') + ' · ' + who)}${gm.test ? '<br>Test game' : ''}`));
    hit.addEventListener('pointerleave', hideTip);
    svg.append(hit);
  });
  svg.append(s('text', { x: L, y: H - 4 }, n ? 'Game ' + fmt(log[0].n) : ''));
  if (n > 1) svg.append(s('text', { x: L + (n - 1) * slot + slot / 2, y: H - 4, 'text-anchor': 'middle' }, 'Game ' + fmt(log[n - 1].n)));
  return svg;
}

// ctx: { frame, panel, x (the score card's own frame, progress panel and close mark), between (no hand in progress), onTest(t), onContinue(), onClose() }
export function renderJourney(root, ctx) {
  const p = PR.load(), now = PR.rung(p.level || 1), step = PR.nextStep(p);
  const t = PR.offerableTest(p), live = p.series, sk = PR.skillOffer(p);

  // KPI tiles
  const winRate = p.games ? Math.round((p.wins / p.games) * 100) + '%' : '–';
  const kpis = h('div', { className: 'jkpis' }, [
    kpi('Level', now.n + ' of 10', PR.titleOf(p)),
    kpi('Games played', fmt(p.games), step ? (step.gamesLeft ? fmt(step.gamesLeft) + ' to ' + step.rung.title : 'Test unlocked') : 'Top of the ladder'),
    kpi('Mastery points', fmt(p.mp), 'Lifetime skill and effort'),
    kpi('Wins', fmt(p.wins), winRate + ' of games'),
    kpi('Hands learned', fmt(p.hands.length), 'Different hands won'),
  ]);

  // next level: progress bar, the test and its status, and the actions (tests start between games only)
  const nextBody = [];
  if (step) {
    const pct = Math.round(100 * Math.min(1, p.games / step.gamesNeed));
    const kind = step.testDone ? 'good' : /Ready|In progress/.test(step.status) ? 'warn' : /Try again/.test(step.status) ? 'bad' : 'muted';
    nextBody.push(
      h('div', { className: 'jrow' }, [h('b', { className: 'big' }, [step.rung.title, h('img', { src: PR.levelArt(step.rung.n, true), alt: '' })]), h('span', { className: 'sub2', textContent: `${fmt(p.games)} of ${fmt(step.gamesNeed)} games` })]),
      h('div', { className: 'jbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('i', { style: 'width:' + pct + '%' })),
      h('div', { className: 'jrow' }, [h('span', { textContent: step.rung.test }), pill(step.status, kind)]));
  } else nextBody.push(h('div', { className: 'jrow' }, [h('b', { className: 'big', textContent: 'Top of the ladder' }), h('span', { className: 'sub2', textContent: 'A star every ' + PR.STAR_GAMES + ' games' })]));
  const acts = h('div', { className: 'jacts' });
  if (live || t) acts.append(h('button', { className: 'b-main', textContent: live ? 'Continue the ' + live.title : 'Take the ' + t.title, disabled: !ctx.between, onclick: ctx.onContinue }));
  if (sk && !(live && live.id !== 'skill')) acts.append(h('button', { className: 'b-sec', textContent: live && live.id === 'skill' ? 'Continue the Skill check' : 'Skill check', title: SKILL_HINT, disabled: !ctx.between, onclick: () => ctx.onTest(sk) }));
  if (acts.children.length) nextBody.push(acts);
  if (acts.children.length && !ctx.between) nextBody.push(h('div', { className: 'hint', textContent: 'Tests start between games.' }));
  if (live) {
    const dots = h('div', { className: 'jseries' }, Array.from({ length: PR.SERIES_LEN }, (_, i) => h('i', { className: i < live.res.length ? (live.res[i] ? 'w' : 'l') : '', title: i < live.res.length ? (live.res[i] ? 'Counted' : 'Not counted') : 'To play' })));
    nextBody.push(h('div', { className: 'jrow' }, [h('span', { className: 'sub2', textContent: live.title + ' so far' }), dots]));
  }

  // wins by House Player tier
  const tierRows = [1, 2, 3, 4].map(n => ({ label: PR.tierPlural(n), value: p.winsBy[n] || 0, color: C[n] }));
  const winsCard = tierRows.some(r => r.value)
    ? barList(tierRows)
    : h('div', { className: 'empty', textContent: 'Win a game against House Players to start this chart.' });

  // milestones toward the next tests, as progress bars against their targets
  const ms = [
    { label: 'House Player wins', value: [1, 2, 3, 4].reduce((a, n) => a + (p.winsBy[n] || 0), 0), max: 5, note: 'Bamboo needs 3 against Apprentices or harder, Blossom 5' },
    { label: 'Concealed wins', value: p.concealedWins, max: 1, note: 'Crane needs 1' },
    { label: 'Hands learned', value: p.hands.length, max: 10, note: 'Peacock needs 10' },
    { label: 'Grandmaster wins', value: p.winsBy[4] || 0, max: 5, note: 'White Dragon needs 3, Red Dragon 5' },
    { label: 'Called-tile wins', value: p.callWins, max: 1, note: 'Red Dragon needs one against Grandmasters' },
  ];
  const mileCard = barList(ms.map(m => ({ ...m, color: m.value >= m.max ? '#3fbf6a' : C[3] })), r => (r.value >= r.max ? `${fmt(r.max)} of ${r.max} ✓` : `${fmt(r.value)} of ${r.max}`));

  // the ladder as a data table with status pills
  const ladder = h('table', { className: 'jdata' }, [
    h('thead', {}, h('tr', {}, ['', 'Title', 'Realm', 'Games', 'Promotion test', 'Status'].map((c, i) => h('th', { className: i === 3 ? 'n' : '', textContent: c })))),
    h('tbody', {}, PR.LADDER.map(r => h('tr', { className: r.n === now.n ? 'now' : '' }, [
      h('td', { className: 'lvn', textContent: r.n }),
      h('td', {}, h('b', { textContent: r.title })),
      h('td', { textContent: r.realm }),
      h('td', { className: 'n', textContent: fmt(r.games) }),
      h('td', { className: 'tst', textContent: r.test }),
      h('td', {}, r.n < now.n ? pill('Done', 'good') : r.n === now.n ? pill('You are here', 'info') : r.n === now.n + 1 ? pill(step ? step.status : 'Next', 'warn') : pill('Locked', 'muted')),
    ]))),
  ]);

  // the ten levels in the owner's art: reached ones and the current one in full colour, the rest waiting
  const gallery = h('div', { className: 'jlevels' }, PR.LADDER.map(r => h('div', { className: 'jlv' + (r.n === now.n ? ' now' : r.n > now.n ? ' ahead' : ''), title: r.games ? fmt(r.games) + ' games, then: ' + r.test : r.test }, [
    h('img', { src: PR.levelArt(r.n), alt: '', loading: 'lazy' }), h('b', { textContent: r.title }),
    h('small', { textContent: r.n < now.n ? 'Reached' : r.n === now.n ? 'You are here' : fmt(r.games) + ' games' })])));

  // unlocks as tags
  const unl = h('div', { className: 'jtags' }, PR.UNLOCKS.map(u => {
    const on = PR.unlocked(p, u.id);
    return h('span', { className: 'jtag' + (on ? ' on' : ''), title: on ? 'Unlocked' : 'Unlocks at ' + PR.rung(u.at).title }, [on ? null : h('span', { className: 'lock', textContent: '🔒 ' }), u.name, on ? null : h('small', { textContent: ' · ' + PR.rung(u.at).title })]);
  }));

  const log = (p.log || []).slice(-30);
  const recent = log.length ? recentChart(log) : h('div', { className: 'empty', textContent: 'Your recent games show up here.' });

  const grid = h('div', { className: 'jgrid' }, [
    card('w7', 'Next level', 'Games played gates each test; Mastery points track how you play.', h('div', { className: 'jnext' }, [h('div', {}, nextBody), step ? h('img', { src: PR.levelArt(step.rung.n), alt: step.rung.title }) : null])),
    card('w5', 'Wins by difficulty', 'Higher difficulty levels pay more Mastery points.', winsCard),
    card('w12', 'The ten levels', 'Every level you can reach, from Coin to Jade Dragon.', gallery),
    card('w7', 'Recent games', 'Mastery points per game; wins in gold. Hover a bar for details.', h('div', { className: 'jlegend' }, [h('span', {}, [h('i', { style: 'background:#d8b76a' }), 'Win']), h('span', {}, [h('i', { style: 'background:' + C[3] }), 'Game'])]), recent),
    card('w5', 'Milestones', 'Goals that tick off in ordinary play.', mileCard),
    card('w12', 'The ladder', 'Ten levels in three realms. The game totals are running totals.', h('div', { className: 'jscroll' }, ladder)),
    card('w12', 'Unlocks', 'Tile backs are chosen in the menu.', unl),
  ]);

  const left = h('div', { className: 'jleft' }, [
    h('img', { className: 'jword', src: 'brand/wordmark2.png', alt: 'Mahjong at the Jade Table' }),
    h('img', { className: 'jfig', src: PR.levelArt(now.n), alt: PR.titleOf(p) }),
    p.rankedEligible ? pill('Ranked Eligible', 'good') : null,
    ctx.panel,
  ]);
  const right = h('div', { className: 'jright', tabIndex: 0 }, [kpis, grid, h('p', { className: 'jfoot', textContent: 'Progress is saved on this device for now. Free accounts that carry it to your other devices are coming.' })]);
  const close = h('button', { id: 'journeyClose', className: 'b-rnd', ariaLabel: 'Close My journey', onclick: ctx.onClose }, ctx.x);
  root.replaceChildren(...ctx.frame, close, h('div', { className: 'jin' }, [left, right]));
}
const SKILL_HINT = 'Win 3 of 5 games against Masters. Opens ranked play without raising your Level.';
