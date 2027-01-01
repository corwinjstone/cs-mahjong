// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// stats.js — anonymous play statistics for Corwin's dashboard (website version only, never inside Claude).
// The events kept for statistics are anonymous: each device has Firebase's random id, with no names, table codes or tile
// data. Only the live note, which is deleted when the player leaves, carries the names at the table.
// Events go to the Firestore collection "events"; open games keep a small "live/<session>" note for the
// dashboard's Live tables view. If the Firebase rules don't allow it yet, every write simply fails quietly.

const SID = Math.random().toString(36).slice(2, 12);   // this visit
let fb = null, base = {}, sent = 0, errs = new Set(), q = [];
const MAX_EVENTS = 120;   // per visit, so a stuck loop can never flood the database

function device() {
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? 'iPad'
    : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const browser = /CriOS|Chrome\//.test(ua) && !/Edg/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Edg/.test(ua) ? 'Edge' : /Safari/.test(ua) ? 'Safari' : 'Other';
  const short = Math.min(screen.width, screen.height);
  const kind = os === 'iPad' || (os === 'Android' && short >= 600) ? 'tablet' : os === 'iPhone' || os === 'Android' ? 'phone' : 'computer';
  return { os, browser, kind, w: screen.width, h: screen.height, dpr: Math.round((devicePixelRatio || 1) * 10) / 10 };
}

export function log(t, d = {}) {
  if (sent >= MAX_EVENTS) return;
  sent++;
  const ev = { t, uid: base.uid || '', sid: SID, v: base.v || '', d };
  if (!fb) { q.push(ev); return; }
  fb.log('events', ev).catch(() => {});
}

// called once Firebase is up
export async function startStats(f, { uid, room }) {
  const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
  const loadMs = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : performance.now();
  let v = '';
  try { v = (await (await fetch('version.json', { cache: 'no-store' })).json()).v || ''; } catch (e) { /* not published yet */ }
  fb = f;
  base = { uid, v };
  const seen = localStorage.getItem('mj.firstSeen');
  if (!seen) localStorage.setItem('mj.firstSeen', String(Date.now()));
  const visits = +(localStorage.getItem('mj.visits') || 0) + 1; localStorage.setItem('mj.visits', String(visits));
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  log('session', {
    ...device(), app: standalone, room, loadMs: Math.round(loadMs), visits, newUser: !seen,
    lang: navigator.language || '', tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '', invited: /[?&]table=/.test(location.search),
  });
  for (const ev of q.splice(0)) { ev.uid = uid; fb.log('events', ev).catch(() => {}); }
  // frame rate: a sample after 20 s of play, then every 2 minutes
  setTimeout(perfSample, 20000);
  setInterval(perfSample, 120000);
  setInterval(liveBeat, 60000);
  addEventListener('pagehide', () => { if (liveOn) { liveOn = false; fb.drop('live/' + SID).catch(() => {}); } });
}

// errors, from the moment the page loads
// the files and lines an error passed through, newest first: "main.js:140 < scene.js:512"
const trail = e => { const out = []; for (const m of String((e && e.stack) || '').matchAll(/([\w.-]+\.js)(?:\?[^:\s)]*)?:(\d+)/g)) { const f = m[1] + ':' + m[2]; if (!out.includes(f)) out.push(f); if (out.length === 5) break; } return out; };
function onErr(msg, where, err) {
  const key = String(msg).slice(0, 160);
  if (errs.has(key) || errs.size >= 5) return;
  errs.add(key);
  log('error', { msg: key, where: String(where || '').slice(0, 120), phase: lastPhase, path: trail(err).join(' < ').slice(0, 200) });
}
addEventListener('error', e => onErr(e.message || 'error', (e.filename || '').split('/').pop() + ':' + (e.lineno || 0), e.error));
addEventListener('unhandledrejection', e => onErr((e.reason && (e.reason.message || e.reason)) || 'promise rejected', trail(e.reason)[0] || 'promise', e.reason));

// frame rate: counted by the browser's own animation clock, only while a hand is on screen
let frames = 0, fpsFrom = performance.now(), worst = 999, lastT = 0, lastPhase = '';
(function tick(t) {
  frames++;
  if (lastT) { const dt = t - lastT; if (dt > 0 && dt < 1000) worst = Math.min(worst, 1000 / dt); }
  lastT = t; requestAnimationFrame(tick);
})(performance.now());
let perfN = 0;
function perfSample() {
  const now = performance.now(), secs = (now - fpsFrom) / 1000, fps = frames / secs;
  const playing = lastPhase === 'play' || lastPhase === 'claim';
  if (playing && !document.hidden && perfN < 10 && secs > 5) {
    perfN++;
    const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
    log('perf', { fps: Math.round(fps), low: Math.round(worst), mem, ...device() });
  }
  frames = 0; fpsFrom = now; worst = 999;
}

// game events, worked out from the table as it changes. Only the host's device reports hands, so a table of
// four friends counts each hand once.
let liveOn = false, cur = { code: '', hand: -1 }, handStart = 0, calls = { chow: 0, pung: 0, kong: 0 }, lastCallN = -1, liveInfo = null;
export function watchTable(st, { code, host, me }) {
  lastPhase = st ? st.phase : '';
  if (!st) { liveInfo = null; if (liveOn && fb) { liveOn = false; fb.drop('live/' + SID).catch(() => {}); } return; }
  const seats = (st.active && st.active.length ? st.active : [0, 1, 2, 3].filter(i => st.seats[i])).map(i => st.seats[i]).filter(Boolean);
  const bots = seats.filter(s => s.bot).length, humans = seats.length - bots;
  const nameOf = s => String((s && s.name) || '').slice(0, 24), names = seats.filter(s => !s.bot).map(nameOf).filter(Boolean), had = liveInfo && liveInfo.name + '|' + (liveInfo.names || '');
  liveInfo = { name: nameOf(st.seats[me]), ...(host ? { names } : {}), tid: humans > 1 ? tableId(code) : SID, variant: st.variant || 'classic', phase: st.phase, humans, bots, hand: st.handNo || 0, wall: st.wall ? st.wall.length : 0, host: !!host, seat: me };
  if (!liveOn && fb) { liveOn = true; liveBeat(); }
  else if (had !== liveInfo.name + '|' + (liveInfo.names || '')) liveBeat();   // someone sat down, left or changed their name
  if (!host) return;
  const key = code + ':' + st.handNo;
  if (st.phase === 'play' && cur.hand !== key) {
    cur.hand = key; handStart = Date.now(); calls = { chow: 0, pung: 0, kong: 0 };
    if (st.handNo === 1 || cur.code !== code) log('game', { humans, bots, online: humans > 1, variant: st.variant || 'classic' });
    cur.code = code;
  }
  if (st.call && st.call.n !== lastCallN) {
    lastCallN = st.call.n;
    if (calls[st.call.type] !== undefined && cur.hand === key) calls[st.call.type]++;
  }
  if (st.phase === 'over' && cur.hand === key && cur.done !== key) {
    cur.done = key;
    const r = st.result, win = st.winner != null && st.winner >= 0 && r;
    const wSeat = win ? st.seats[st.winner] : null;
    log('hand', {
      humans, bots, online: humans > 1, variant: st.variant || 'classic', hand: st.handNo, secs: Math.round((Date.now() - handStart) / 1000),
      draw: !win, winner: win ? (wSeat && wSeat.bot ? 'bot' : 'human') : null, self: win ? !!r.self : null,
      fan: win ? r.fan : null, pts: win ? r.pts : null, items: win ? (r.items || []).map(i => i.label).slice(0, 8) : [],
      ...calls, wallLeft: st.wall ? st.wall.length : 0,
    });
  }
}

// the same short number for everyone at one table, so the dashboard can put them together
const tableId = code => { let n = 7; for (const c of String(code)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n.toString(36); };
function liveBeat() {
  if (!fb || !liveOn || !liveInfo || document.hidden) return;
  fb.put('live/' + SID, { uid: base.uid, sid: SID, ...liveInfo }).catch(() => {});
}

export function installEvent(what) { log('install', { what, ...device() }); }
