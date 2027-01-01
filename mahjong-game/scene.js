// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// scene.js — the 3D table: ivory-and-jade tiles, three rooms, first-person camera with head parallax.
// Uses the global THREE (r128) loaded in index.html. 1 scene unit = 10 cm.
import { planFlights, landed } from './flights.js';
import { kindOf } from './game.js';
import { faceImage, preloadFaces } from './tiles.js';

const T = window.THREE;
export const W = 0.327, H = 0.40, D = 0.19, P = 0.342;
const RELIEF = 0.05;   // how far the tallest artwork stands off the face (5 mm on a 40 mm tile)
const B = 0.018, ZS = -0.058, HZ = 4.05, FLOOR = -7.4;

// ---------- tile layout: where every tile sits for a given table state ----------
const qY = [0, 1, 2, 3].map(v => new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), (v * Math.PI) / 2));
const qx = a => new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), a);
const Q_UP = qx(-Math.PI / 2), Q_DOWN = qx(Math.PI / 2), Q_MINE = qx(-0.34), Q_THEIRS = qx(-0.1);
const Q_HIDE = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI).premultiply(qx(-0.34));

// flat: the 2D view from straight above. Every hand lies flat on the felt: yours face up so you can read it from
// above, everyone else's face down (backs up), so their tiles are still never shown.
// The other players' racks hold still: a drawn tile waits at the end, then takes the slot the discard left, instead
// of the whole rack re-sorting and re-centring twice a turn (up to 14 tiles in motion for nothing you can see).
const rackSlots = new Map();   // side of the table -> tile ids, left to right
function steadyRack(v, hand) {
  const have = new Set(hand), kept = rackSlots.get(v) || [], old = new Set(kept);
  const fresh = hand.filter(id => !old.has(id)), out = [];
  for (const id of kept) { if (have.has(id)) out.push(id); else if (fresh.length) out.push(fresh.shift()); }
  out.push(...fresh);
  rackSlots.set(v, out);
  return out;
}
export function layoutState(st, me, sel, hideOwn, order, flat = false) {
  const out = new Map();
  const act = st.active || [], len = act.length;
  const meIdx = Math.max(0, act.indexOf(me));
  const vis = s => {
    const k = (act.indexOf(s) - meIdx + len) % len;
    return len === 2 ? [0, 2][k] : len === 3 ? [0, 1, 3][k] : k;
  };
  const put = (id, v, x, y, z, q, hidden = false) => {
    out.set(id, { p: new T.Vector3(x, y, z).applyQuaternion(qY[v]), q: qY[v].clone().multiply(q), hidden, owner: v });
  };
  const over = st.phase === 'over';
  const rowLen = len === 4 ? 6 : len === 3 ? 8 : 12;
  for (const s of act) {
    const v = vis(s), mine = v === 0;
    const custom = mine && order && order.length === st.hands[s].length;
    const hand = custom ? [...order] : [...st.hands[s]].sort((a, b) => kindOf(a) - kindOf(b) || a - b);
    let gap = st.phase === 'play' && st.turn === s && st.drawn != null && hand.includes(st.drawn);
    if (gap && custom) gap = hand[hand.length - 1] === st.drawn;
    else if (gap) { hand.splice(hand.indexOf(st.drawn), 1); hand.push(st.drawn); }
    if (!mine && !over) { const drawn = gap ? hand.pop() : null; hand.splice(0, hand.length, ...steadyRack(v, hand)); if (drawn != null) hand.push(drawn); }
    const n = hand.length, steady = !mine && gap ? n - 1 : n, total = steady * P + (gap && mine ? 0.14 : 0), x0 = -total / 2 + P / 2;
    hand.forEach((id, i) => {
      const x = x0 + i * P + (gap && i === n - 1 ? 0.14 : 0);
      const picked = Array.isArray(sel) ? sel.includes(id) : id === sel;
      if (over) put(id, v, x, D / 2, HZ, Q_UP);
      else if (flat && mine) put(id, v, x, D / 2 + (picked ? 0.04 : 0), HZ - 0.12 - (picked ? 0.16 : 0), hideOwn ? Q_DOWN : Q_UP, hideOwn);
      else if (flat) put(id, v, x, D / 2, HZ - 0.12, Q_DOWN, true);
      else if (mine) put(id, v, x, H / 2 + 0.02 + ((Array.isArray(sel) ? sel.includes(id) : id === sel) ? 0.14 : 0), HZ, hideOwn ? Q_HIDE : Q_MINE, hideOwn);
      else put(id, v, x, H / 2 + 0.01, HZ, Q_THEIRS, true); // another player's concealed hand: no face, from any angle
    });
    let x = 4.3;
    for (const m of st.melds[s]) {
      const k = m.tiles.length;
      m.tiles.forEach((id, i) => {
        const down = m.type === 'ckong' && (i === 0 || i === 3) && !over;
        put(id, v, x - (k - 1 - i) * P - P / 2, D / 2, 3.1, down ? Q_DOWN : Q_UP, down);
      });
      x -= k * P + 0.1;
    }
    st.flowers[s].forEach((id, i) => put(id, v, -4.3 + P / 2 + i * P, D / 2, 3.1, Q_UP));
    st.discards[s].forEach((id, i) => {
      const row = Math.floor(i / rowLen), col = i % rowLen;
      put(id, v, (col - (rowLen - 1) / 2) * 0.35, D / 2, 1.38 + row * 0.42, Q_UP);
    });
  }
  // the stack in the middle is the wall: the next 12 tiles to be drawn, two layers of six. Draws come off the
  // end of the wall, so the top layer goes first and each drawn tile is lifted off the stack into the hand.
  // When the stack is used up, the next 12 tiles drop from above onto the table (see show()).
  const wall = st.wall || [], base = wall.length ? 12 * Math.floor((wall.length - 1) / 12) : 0;
  for (let i = base; i < wall.length; i++) {
    const slot = i - base, layer = Math.floor(slot / 6), j = slot % 6;
    put(wall[i], 0, ((j % 3) - 1) * 0.34, D / 2 + layer * D, (Math.floor(j / 3) - 0.5) * 0.41, Q_DOWN, true);
    out.get(wall[i]).owner = -1; // the wall belongs to nobody
  }
  return out;
}

// ---------- small helpers ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function tex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.encoding = T.sRGBEncoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4;
  return t;
}
const wood = (base, dark, light, seed, rx = 1, ry = 1) => tex(512, 512, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 520; i++) {
    g.strokeStyle = r() < 0.6 ? dark : light; g.globalAlpha = 0.04 + r() * 0.1; g.lineWidth = 0.6 + r() * 2.4;
    const x = r() * w, k = (r() - 0.5) * 10;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + k, h * 0.3, x - k, h * 0.7, x + k * 0.4, h); g.stroke();
  }
  g.globalAlpha = 0.35; g.strokeStyle = dark; g.lineWidth = 2;
  for (let x = 0; x <= w; x += w / 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  g.globalAlpha = 1;
}, rx, ry);
const speckle = (base, a, b, seed, n = 9000, rx = 1, ry = 1) => tex(256, 256, (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? a : b; g.globalAlpha = 0.05 + r() * 0.18; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 3); }
  g.globalAlpha = 1;
}, rx, ry);
const grid = (base, line, cells, lw, rx, ry) => tex(256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  g.strokeStyle = line; g.lineWidth = lw;
  for (let i = 0; i <= cells; i++) {
    g.beginPath(); g.moveTo((i * w) / cells, 0); g.lineTo((i * w) / cells, h); g.stroke();
    g.beginPath(); g.moveTo(0, (i * h) / cells); g.lineTo(w, (i * h) / cells); g.stroke();
  }
}, rx, ry);

function roundedRect(w, h, r) {
  const s = new T.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// a rounded-rectangle face divided into a fine grid, so a height map can push real geometry out of it
function reliefFace(w, h, r, sx, sy) {
  const g = new T.PlaneGeometry(w, h, sx, sy), p = g.attributes.position;
  const hx = w / 2 - r, hy = h / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    if (Math.abs(x) > hx && Math.abs(y) > hy) {        // pull grid points in the corners onto the rounded edge
      const cx = Math.sign(x) * hx, cy = Math.sign(y) * hy, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d > r) p.setXY(i, cx + (dx * r) / d, cy + (dy * r) / d);
    }
  }
  return g;
}

// ---------- the stage ----------
export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.onPick = null;
    this.pickable = new Set();
    const r = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputEncoding = T.sRGBEncoding;
    r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(55, 1, 0.1, 1500);
    this.base = new T.Vector3(0, 4, 10); this.target = new T.Vector3(0, 0, 1); this.dist = 7;
    this.head = { x: 0, y: 0, tx: 0, ty: 0 };
    this.zoom = 0; this.zoomT = 0; this.onZoom = null;
    this.closePos = new T.Vector3(0, 2, 8); this.closeTarget = new T.Vector3(0, 0.2, HZ); this.closeDist = 3;
    this.camPos = new T.Vector3(); this.camTarget = new T.Vector3();
    this.reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.dragId = null; this.dragPos = new T.Vector3(); this.onDrag = null; this.onDrop = null; this.onCenter = null; this.onFocus = null;
    this.focus = 0; this.focusT = 0; this.focusP = new T.Vector3(); this.focusV = 0; this.focusDist = 3.4;
    this.focusPos = new T.Vector3(); this.focusTarget = new T.Vector3(); this._lastTap = null; this._centerTimer = 0;
    this.feltPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    this.handPlane = new T.Plane(new T.Vector3(0, 0, 1), -HZ);
    this.tiles = new Map();
    this.tileGroup = new T.Group(); this.scene.add(this.tileGroup);
    this.faceMats = new Map();
    this.env = null; this.water = null;

    // tile parts: ivory front, jade back, printed face
    const shape = roundedRect(W - 2 * B, H - 2 * B, 0.048);
    const ex = depth => new T.ExtrudeGeometry(shape, { depth, steps: 1, bevelEnabled: true, bevelThickness: B, bevelSize: B, bevelSegments: 5, curveSegments: 8 });
    this.ivoryGeo = ex(D / 2 - B - ZS); this.ivoryGeo.translate(0, 0, ZS);
    this.jadeGeo = ex(ZS + D / 2 - B); this.jadeGeo.translate(0, 0, -D / 2 + B);
    this.flatGeo = new T.ShapeGeometry(shape, 5);
    const pos = this.flatGeo.attributes.position, uv = this.flatGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + (W - 2 * B) / 2) / (W - 2 * B), (pos.getY(i) + (H - 2 * B) / 2) / (H - 2 * B));
    this.flatGeo.translate(0, 0, D / 2 + 0.0015);
    this.faceGeo = reliefFace(W - 2 * B, H - 2 * B, 0.048, 76, 96);
    this.faceGeo.translate(0, 0, D / 2 + 0.0015);
    const loader = (this.loader = new T.TextureLoader());
    const jadeTex = loader.load('rooms/jade.jpg'); jadeTex.encoding = T.sRGBEncoding; jadeTex.wrapS = jadeTex.wrapT = T.RepeatWrapping; jadeTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.ivoryMat = new T.MeshStandardMaterial({ color: new T.Color(0xece0c4).convertSRGBToLinear(), roughness: 0.4, metalness: 0, envMapIntensity: 0 });
    this.jadeMat = new T.MeshStandardMaterial({ map: jadeTex, color: 0xffffff, vertexColors: true, roughness: 0.14, metalness: 0, envMapIntensity: 0 });
    this.jadeTex = jadeTex;

    preloadFaces();
    this.ray = new T.Raycaster(); this.v2 = new T.Vector2(); this.v3 = new T.Vector3();
    this._pointer(canvas);
    // re-measure whenever the canvas really changes size: rotation in an installed app can report
    // the new size after the resize event, which stretched the table
    const refit = () => { this.fit(); clearTimeout(this._fitT); this._fitT = setTimeout(() => this.fit(), 350); };
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', () => { refit(); setTimeout(() => this.fit(), 800); });
    if (window.visualViewport) visualViewport.addEventListener('resize', refit);
    if (window.ResizeObserver) { let lw = 0, lh = 0; new ResizeObserver(() => { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w !== lw || h !== lh) { lw = w; lh = h; this.fit(); } }).observe(this.canvas); }
    this.fit();
    this.last = performance.now();
    this._warm();
    const loop = t => { this.frame(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  faceMat(kind) {
    let m = this.faceMats.get(kind);
    if (!m) {
      // the owner's design in real relief: the colour picture, a height map that pushes the face's
      // geometry out (raised enamel, gold wire, characters), and a normal map for the fine detail
      const n = String(kind).padStart(2, '0'), aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const t = new T.Texture(); t.encoding = T.sRGBEncoding; t.anisotropy = aniso;
      faceImage(kind).then(img => { t.image = img; t.needsUpdate = true; }).catch(() => {});
      const nm = this.loader.load(`faces/${n}_n.jpg`); nm.anisotropy = aniso;
      const hm = this.loader.load(`faces/${n}_h.png`);
      m = new T.MeshStandardMaterial({
        map: t, normalMap: nm, normalScale: new T.Vector2(1.1, 1.1),
        displacementMap: hm, displacementScale: RELIEF, displacementBias: -RELIEF * 0.3,
        roughness: 0.3, metalness: 0, envMapIntensity: 0,
      });
      this.faceMats.set(kind, m);
    }
    return m;
  }

  // every back is its own piece of the stone: a random cut, angle and size of the jade, and a slightly
  // different tone, so no two tiles match (fixed per tile, so a tile looks the same on every device)
  jadeBack(id) {
    let seed = 2166136261; for (const ch of String(id)) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
    const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const g = this.jadeGeo.clone(), uv = g.attributes.uv, n = uv.count;
    const ang = rnd() * Math.PI * 2, sc = 0.9 + rnd() * 0.7, cx = rnd(), cy = rnd(), c = Math.cos(ang) * sc, si = Math.sin(ang) * sc;
    for (let i = 0; i < n; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, cx + c * u - si * v, cy + si * u + c * v); }
    const col = new T.Color().setHSL(0.40 + (rnd() - 0.5) * 0.05, 0.85 + rnd() * 0.3, 0.5).convertSRGBToLinear();
    const lum = 0.82 + rnd() * 0.36, rgb = new Float32Array(n * 3);
    // gently pull the hue without washing the stone: blend white with the jitter colour
    const r = (0.75 + 0.25 * col.r / Math.max(col.r, col.g, col.b)) * lum, gg = (0.75 + 0.25 * col.g / Math.max(col.r, col.g, col.b)) * lum, b = (0.75 + 0.25 * col.b / Math.max(col.r, col.g, col.b)) * lum;
    for (let i = 0; i < n; i++) { rgb[i * 3] = r; rgb[i * 3 + 1] = gg; rgb[i * 3 + 2] = b; }
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    return g;
  }

  tile(id) {
    let g = this.tiles.get(id);
    if (!g) {
      g = new T.Group();
      const a = new T.Mesh(this.ivoryGeo, this.ivoryMat), b = new T.Mesh(this.jadeBack(id), this.jadeMat), f = new T.Mesh(this.flatGeo, this.ivoryMat);
      f.receiveShadow = true;
      a.castShadow = b.castShadow = true;
      g.add(a, b, f);
      g.userData = { id, tp: new T.Vector3(), tq: new T.Quaternion(), placed: false, face: f, hidden: null };
      g.visible = false;
      this.tileGroup.add(g); this.tiles.set(id, g);
    }
    return g;
  }

  // move every tile toward its place in the given layout; tiles not in it are hidden
  show(map, pickable) {
    this.pickable = new Set(pickable || []);
    let drops = 0;
    // the falling wall lands bottom layer first: hand out the new wall tiles in order of height
    map = new Map([...map].sort((a, b) => (a[1].owner === -1 && b[1].owner === -1) ? a[1].p.y - b[1].p.y : 0));
    const changed = [];
    for (const [id, to] of map) {
      const g = this.tile(id), u = g.userData;
      u.next = null;
      if (u.placed && id !== this.dragId && u.tp.distanceToSquared(to.p) > 0.0001) { changed.push({ id, g, u, to, flower: kindOf(id) >= 34 }); continue; }
      this._place(id, g, to);
      if (!u.placed) {
        u.arcH = 0; u.placed = true; if (u.rest) u.rest.set(NaN, NaN, NaN);
        if (to.owner === -1 && !this.reduceMotion) {
          // a fresh tile for the wall falls from above, tumbling a little, one after another (bottom layer first)
          const k = drops++;
          g.position.set(to.p.x + (Math.random() - 0.5) * 0.6, to.p.y + 5.5 + k * 0.12, to.p.z + (Math.random() - 0.5) * 0.6);
          g.quaternion.setFromEuler(new T.Euler((Math.random() - 0.5) * 2.4, Math.random() * 6.3, (Math.random() - 0.5) * 2.4));
          u.wait = performance.now() + (changed.length ? 900 : 0) + k * 70; g.visible = false;
        } else { g.position.set(0, 0.5, 0); g.quaternion.copy(to.q); u.wait = 0; g.visible = true; }
        if (u.lp) u.lp.copy(g.position);
      }
    }
    for (const [id, g] of this.tiles) if (!map.has(id)) { g.visible = false; g.userData.placed = false; g.userData.wait = 0; g.userData.next = null; }
    // one flight at a time: what can't leave yet waits in steps (worked out afresh from each layout)
    const plan = planFlights(changed);
    for (const t of plan.now) this._place(t.id, t.g, t.to);
    if (plan.now.length) { this._flying = plan.now; this._flyAt = performance.now(); }   // the next step waits for your tiles too
    this._steps = plan.steps;
    for (const st of plan.steps) for (const t of st) t.u.next = t.to;
    this._nextStep();
  }

  // give one tile its new place; frame() flies it there
  _place(id, g, to) {
    const u = g.userData;
    u.next = null;
    // a tile crossing the band where the name plates stand (into a hand, or out of one) hops up and over it
    if (u.placed && (Math.abs(u.tp.x - to.p.x) > 0.01 || Math.abs(u.tp.z - to.p.z) > 0.01)) {
      const r = v => Math.max(Math.abs(v.x), Math.abs(v.z)), cur = u.lp || g.position, a = r(cur), b = r(to.p);
      if ((a > 3.25) !== (b > 3.25) || (a > 3.25 && b > 3.25 && Math.hypot(cur.x - to.p.x, cur.z - to.p.z) > 1.2)) {
        u.arcD0 = Math.max(0.05, Math.hypot(cur.x - to.p.x, cur.z - to.p.z)); u.arcH = 0.62;
      } else u.arcH = 0;
    }
    if (!u.placed || Math.abs(u.tp.x - to.p.x) > 0.01 || Math.abs(u.tp.y - to.p.y) > 0.01 || Math.abs(u.tp.z - to.p.z) > 0.01) this.lastMoveAt = performance.now();
    u.tp.copy(to.p); u.tq.copy(to.q); u.owner = to.owner;
    if (u.hidden !== to.hidden) {
      u.hidden = to.hidden;
      u.face.material = to.hidden ? this.ivoryMat : this.faceMat(kindOf(id));
      u.face.geometry = to.hidden ? this.flatGeo : this.faceGeo;
    }
  }
  // start the next step once the last one has landed (or has had plenty of time)
  _nextStep() {
    const now = performance.now();
    if (!this._steps || !this._steps.length) return;
    if (this._flying && now - this._flyAt < 900 && !landed(this._flying)) return;
    const st = this._steps.shift();
    for (const t of st) this._place(t.id, t.g, t.to);
    this._flying = st; this._flyAt = now; this.lastMoveAt = now;
  }

  fit() {
    const c = this.canvas, w = c.clientWidth || 800, h = c.clientHeight || 600, cam = this.cam;
    this.renderer.setPixelRatio(this._ratio());
    this.renderer.setSize(w, h, false);
    this._look = null;   // a resized picture starts blank: draw it at once
    cam.aspect = w / h;
    const portrait = w / h < 0.85;
    cam.fov = portrait ? 60 : 55; cam.updateProjectionMatrix();
    const elev = portrait ? 0.62 : 0.5;
    let d = 7, tz = 1.2;
    for (let i = 0; i < 24; i++) {
      this.base.set(0, Math.sin(elev) * d + 0.2, HZ + Math.cos(elev) * d); this.target.set(0, 0, tz);
      cam.position.copy(this.base); cam.lookAt(this.target); cam.updateMatrixWorld();
      this.v3.set(2.5, 0.2, HZ).project(cam);
      const ax = Math.abs(this.v3.x);
      if (isFinite(ax) && ax > 0) d = Math.min(40, Math.max(6.4, d * (ax / 0.93)));
      if (isFinite(this.v3.y)) tz = Math.min(3.6, Math.max(-2, tz + (-0.6 - this.v3.y) * 1.5));
    }
    this.dist = d;
    // close framing: the hand fills the width of the screen
    const ce = portrait ? 0.5 : 0.42, ct = this.closeTarget.set(0, 0.22, HZ - 0.15);
    let cd = 3;
    for (let i = 0; i < 24; i++) {
      this.closePos.set(0, ct.y + Math.sin(ce) * cd, ct.z + Math.cos(ce) * cd);
      cam.position.copy(this.closePos); cam.lookAt(ct); cam.updateMatrixWorld();
      this.v3.set(2.5, 0.2, HZ).project(cam);
      const ax = Math.abs(this.v3.x);
      if (isFinite(ax) && ax > 0) cd = Math.min(20, Math.max(1.2, cd * (ax / 0.97)));
    }
    this.closeDist = cd;
  }
  // play moments: slide the picture down so your hand sits low on screen, below the call card
  setPlay(on) { this.playT = on ? 1 : 0; }
  // put the board back where it started after you slid it, easing it home
  recenter() {
    const p = this.pan; if (!p) return;
    const sx = p.x, sy = p.y, t0 = performance.now();
    const go = () => { const k = Math.min(1, (performance.now() - t0) / 350), e = 1 - Math.pow(1 - k, 3); p.x = sx * (1 - e); p.y = sy * (1 - e); if (k < 1) requestAnimationFrame(go); else this.panned = false; };
    go();
  }
  // the 2D view: the camera straight above the table, your side at the bottom of the screen
  setFlat(on) {
    on = !!on;
    if (on === !!this.flatOn) return;
    this.flatOn = on; this.flatT = on ? 1 : 0;
    if (on) { this.unfocus(); this.setZoom(0); }
  }
  setZoom(z) { this.zoomT = Math.max(0, Math.min(1, z)); if (this.onZoom) this.onZoom(this.zoomT); }

  // lean over one part of the table, looking from the side of the seat that owns it so its tiles read upright
  // owner: which side of the table the tiles belong to (0 you, 1 right, 2 across, 3 left, -1 nobody).
  // The camera looks from that side, so the tiles read upright.
  focusOn(p, dist, owner = -1, opts = {}) {
    if (this.flatOn) return;   // the 2D view stays put
    this.aerial = !!opts.aerial;
    if (!opts.tour) { clearTimeout(this._tourT); this._tour = null; }
    const ax = Math.abs(p.x), az = Math.abs(p.z);
    const bySpot = ax < 1.0 && az < 1.0 ? (this.focused ? this.focusV : 0) : az >= ax ? (p.z > 0 ? 0 : 2) : (p.x > 0 ? 1 : 3);
    if (this.focused && dist == null && this.focusDist <= 8) dist = this.focusDist;
    this.far = opts.far || 8;
    this.focusP.copy(p);
    this.focusV = owner >= 0 ? owner : bySpot;
    this.focusDist = dist != null ? Math.max(1.4, Math.min(this.far, dist)) : (this.cam.aspect < 0.85 ? 4.4 : 3.4);
    const fresh = this.focus < 0.05;
    this._aimFocus();
    if (fresh) this._fc = null;   // first lean-in: the base-to-focus arc does the travelling
    this.focusT = 1;
    if (this.onFocus && !opts.tour) this.onFocus(true);
  }
  unfocus() { clearTimeout(this._tourT); this._tour = null; this.aerial = false; this.focusT = 0; if (this.onFocus) this.onFocus(false); }

  // fly up over some tiles (a player's new Pung, Kong or Chow, or a winning hand laid out), look down on them
  // from that player's side for `hold` ms, then go back to the view you had. Any tap or double-tap of your own
  // during the flight takes over, and the camera stays where you put it.
  // slide the whole picture up by px (the close-up rack covers the bottom of an upright phone)
  setLift(px) { this.liftT = px; }
  setCoachLift(px) { this.coachLiftT = px; }

  // ---------- seat winds printed into the felt ----------
  // EAST / SOUTH / WEST / NORTH woven faintly into the mat in front of every rack, facing that seat like a
  // real printed mat, in the same muted tone as the mat's border pattern. The seat whose turn it is warms
  // slightly. list: [{ v, wind: 'East', turn }]
  setWinds(list) {
    if (!this.winds) this.winds = [];
    const want = new Set(list.map(w => w.v));
    for (let v = 0; v < 4; v++) if (this.winds[v] && !want.has(v)) this.winds[v].mesh.visible = false;
    for (const w of list) {
      let m = this.winds[w.v];
      if (!m) {
        const c = document.createElement('canvas'); c.width = 1024; c.height = 220;
        const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
        const mat = new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9, metalness: 0, depthWrite: false });
        const mesh = new T.Mesh(new T.PlaneGeometry(2.6, 2.6 * 220 / 1024), mat);
        // flat on the felt, reading upright for the player in that seat
        mesh.quaternion.copy(qY[w.v].clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI)).multiply(qx(-Math.PI / 2)));   // reads from across the table
        mesh.position.copy(new T.Vector3(0, 0.004, 3.0).applyQuaternion(qY[w.v]));
        mesh.renderOrder = 1;
        this.scene.add(mesh);
        m = this.winds[w.v] = { mesh, c, t, key: '' };
      }
      m.mesh.visible = true;
      const key = w.wind;
      if (key === m.key) continue;
      m.key = key;
      const g = m.c.getContext('2d'), W2 = m.c.width, H2 = m.c.height, word = w.wind.toUpperCase();
      g.clearRect(0, 0, W2, H2);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '500 150px "Cormorant Garamond", "Marcellus", Georgia, serif';
      if ('letterSpacing' in g) g.letterSpacing = '18px';
      // pressed into the felt: a darker shadow line under a soft light face, both low contrast
      g.fillStyle = 'rgba(0,25,18,.45)'; g.fillText(word, W2 / 2 + 2, H2 / 2 + 4);
      g.fillStyle = 'rgba(178,214,192,.36)'; g.fillText(word, W2 / 2, H2 / 2);   // the same for all four seats
      m.t.needsUpdate = true;
    }
  }

  // ---------- name plates: a jade-and-gold place card lying flat in front of each other player's rack ----------
  // list: [{ v, seat, name, wind, score, turn, av }] (av: the element holding that player's live camera picture).
  // The card reads from the middle of the table, so the player across from you reads upright.
  setPlates(list) {
    if (!this.plates) this.plates = [];
    const want = new Set(list.map(p => p.v));
    for (let v = 0; v < 4; v++) if (this.plates[v] && !want.has(v)) this.plates[v].mesh.visible = false;
    for (const p of list) {
      let pl = this.plates[p.v];
      if (!pl) {
        const c = document.createElement('canvas'); c.width = 1400; c.height = 500;
        const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8;
        const mat = new T.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.1, emissive: new T.Color(0xffffff), emissiveMap: t, emissiveIntensity: 0.32 });
        // a desk-plate wedge, like the card in Corwin's picture: the face leans back toward its owner's rack
        // so the other players can read it, on a dark lacquered block
        const PW = 1.5, PD = PW * 500 / 1400, A = 22 * Math.PI / 180, cosA = Math.cos(A), sinA = Math.sin(A);
        const face = new T.Mesh(new T.PlaneGeometry(PW, PD), mat);
        face.receiveShadow = true;
        face.quaternion.copy(qx(-A).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI)).multiply(qx(-Math.PI / 2)));
        face.position.set(0, (PD / 2) * sinA, 0).addScaledVector(new T.Vector3(0, cosA, -sinA), 0.006);   // lifted just off the block along its own facing
        mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
        // the block under the card, built point by point: flat on the felt, tall at the back (rack side, +z),
        // its sloped top just under the card
        const hw = PW / 2 + 0.01, c0 = (PD / 2) * cosA, ht = PD * sinA, V = [];   // same slope as the card, so it never pokes through
        const P = { fl: [-hw, 0, -c0], fr: [hw, 0, -c0], bl: [-hw, 0, c0], br: [hw, 0, c0], tl: [-hw, ht, c0], tr: [hw, ht, c0] };
        const tri = (...k) => k.forEach(n => V.push(...P[n]));
        tri('fl', 'tl', 'tr', 'fl', 'tr', 'fr');   // sloped top
        tri('bl', 'br', 'tr', 'bl', 'tr', 'tl');   // back
        tri('fl', 'fr', 'br', 'fl', 'br', 'bl');   // bottom
        tri('fl', 'bl', 'tl');                     // left end
        tri('fr', 'tr', 'br');                     // right end
        const bg = new T.BufferGeometry(); bg.setAttribute('position', new T.Float32BufferAttribute(V, 3)); bg.computeVertexNormals();
        const body = new T.Mesh(bg, new T.MeshStandardMaterial({ color: 0x0d3324, roughness: 0.38, metalness: 0.05, side: T.DoubleSide }));
        body.castShadow = true; body.receiveShadow = true;
        const mesh = new T.Group(); mesh.add(body); mesh.add(face);
        mesh.quaternion.copy(qY[p.v]);
        // a clear gap in front of the rack (hand tiles start at about z 3.95)
        mesh.position.copy(new T.Vector3(0, 0, 3.55).applyQuaternion(qY[p.v]));
        mesh.userData.plateV = p.v; face.userData.plateV = p.v;
        this.scene.add(mesh);
        pl = this.plates[p.v] = { mesh, c, t, key: '' };
      }
      pl.info = p; pl.mesh.visible = true;
      this._drawPlate(pl);
    }
  }
  _drawPlate(pl) {
    // the card is Corwin's own design (nameplate.jpg, with its sample name, points and initial taken out);
    // only the player's initial, name and points are written on top of it
    if (!this._plateImg) {
      this._plateImg = new Image();
      this._plateImg.onload = () => { for (const q of this.plates || []) if (q) { q.key = ''; if (q.mesh.visible) this._drawPlate(q); } };
      this._plateImg.src = 'nameplate.jpg';
    }
    const art = this._plateImg.complete && this._plateImg.naturalWidth ? this._plateImg : null;
    const p = pl.info, img = p.av && !p.av.hidden ? p.av.querySelector('img') : null, src = img && img.complete && img.naturalWidth ? img.src : '';
    const key = [!!art, p.name, p.score, p.title || '', p.realm || '', !!p.gold, p.turn, src.length, src.slice(-24)].join('|');
    if (key === pl.key) return;
    pl.key = key;
    const g = pl.c.getContext('2d'), W2 = pl.c.width, H2 = pl.c.height, cx = 681 * W2 / 1400;
    g.clearRect(0, 0, W2, H2);
    if (art) g.drawImage(art, 0, 0, W2, H2); else { g.fillStyle = '#1b4a39'; g.fillRect(0, 0, W2, H2); }
    if (p.gold) {   // Jade Dragon: the same card, washed in gold (the owner's art underneath keeps its carving)
      g.save(); g.globalCompositeOperation = 'color'; g.fillStyle = '#c9a03a'; g.fillRect(0, 0, W2, H2);
      g.globalCompositeOperation = 'soft-light'; g.fillStyle = 'rgba(255,214,120,.45)'; g.fillRect(0, 0, W2, H2); g.restore();
    }
    if (p.turn) {   // whose turn: a soft warm light across the card
      const gl = g.createRadialGradient(W2 / 2, H2 / 2, 30, W2 / 2, H2 / 2, W2 * 0.55); gl.addColorStop(0, 'rgba(255,226,150,.20)'); gl.addColorStop(1, 'rgba(255,226,150,0)');
      g.fillStyle = gl; g.fillRect(0, 0, W2, H2);
    }
    const emboss = (text, x, y, face, light) => {   // raised lettering like the card: shadow below, faint highlight above
      g.fillStyle = 'rgba(0,18,10,.55)'; g.fillText(text, x + 2, y + 5);
      g.fillStyle = 'rgba(255,250,230,.35)'; g.fillText(text, x - 1, y - 1.5);
      g.fillStyle = face; g.fillText(text, x, y);
    };
    g.textAlign = 'center';
    // the coin: live camera picture, or the initial
    const ccx = cx, ccy = 121 * H2 / 500, r = 44;
    if (src) {
      g.save(); g.beginPath(); g.arc(ccx, ccy, r, 0, Math.PI * 2); g.clip();
      const iw = img.naturalWidth, ih = img.naturalHeight, s2 = Math.max((2 * r) / iw, (2 * r) / ih);
      g.drawImage(img, ccx - (iw * s2) / 2, ccy - (ih * s2) / 2, iw * s2, ih * s2); g.restore();
    } else {
      g.font = '84px Marcellus, "Cormorant Garamond", Georgia, serif'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(255,240,190,.7)'; g.fillText((p.name.trim()[0] || '?').toUpperCase(), ccx + 1.5, ccy + 5);
      g.fillStyle = '#6a4a17'; g.fillText((p.name.trim()[0] || '?').toUpperCase(), ccx, ccy + 3);
    }
    // name
    g.textBaseline = 'alphabetic';
    let fs = 132; const face = s => `${s}px Marcellus, "Cormorant Garamond", Georgia, serif`;
    g.font = face(fs); while (g.measureText(p.name).width > 980 && fs > 60) { fs -= 2; g.font = face(fs); }
    emboss(p.name, cx, 322, p.gold ? '#3b2707' : '#efe6cb');
    // points, inside the card's gold frame
    // with the player's level in front when we know it ("BAMBOO · 150 POINTS")
    const sc = (p.title ? p.title.toUpperCase() + ' · ' : '') + String(p.score).replace('-', '−') + (Math.abs(p.score) === 1 ? ' POINT' : ' POINTS');
    let ps = 46; g.font = `700 ${ps}px "DM Sans", "Helvetica Neue", Arial, sans-serif`;
    while (g.measureText(sc).width > (p.title ? 340 : 300) && ps > 22) { ps -= 2; g.font = `700 ${ps}px "DM Sans", "Helvetica Neue", Arial, sans-serif`; }
    g.textBaseline = 'middle'; emboss(sc, cx, 397, p.gold ? '#4a3208' : p.title ? (REALM_INK[p.realm] || '#ddc996') : '#ddc996');
    pl.t.needsUpdate = true;
  }
  _hitPlate(e) {
    if (!this.plates) return null;
    this._ndc(e);
    const objs = this.plates.filter(pl => pl && pl.mesh.visible).map(pl => pl.mesh);
    const hit = this.ray.intersectObjects(objs, true)[0];
    return hit ? hit.object.parent : null;
  }

  // the coach's "lit keys": a soft coloured light on the felt at the foot of each tile it points to.
  // hints: Map id -> CSS colour (or null to clear)
  setHints(hints) {
    if (!this._hintTex) {
      const c = document.createElement('canvas'); c.width = 128; c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      this._hintTex = new T.CanvasTexture(c); this._hints = new Map(); this._hintPool = [];
    }
    const want = hints || new Map(); this.hintColors = want;
    for (const [id, m] of this._hints) if (!want.has(id)) { m.visible = false; this._hintPool.push(m); this._hints.delete(id); }
    for (const [id, col] of want) {
      let m = this._hints.get(id);
      if (!m) {
        m = this._hintPool.pop() || (() => { const q = new T.Mesh(new T.PlaneGeometry(W * 1.9, D * 2.2), new T.MeshBasicMaterial({ map: this._hintTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.85 })); q.rotation.x = -Math.PI / 2; q.renderOrder = 2; this.scene.add(q); return q; })();
        this._hints.set(id, m);
      }
      m.material.color.set(col); m.userData.id = id; m.visible = true;
    }
  }
  // the coach on the felt: a mirror of your rack, lying flat just in front of it, tile for tile and full size.
  // entries, in rack order: { id (your tile, or null for a tile you still need beyond your rack), k (the face to
  // show), state 'have' | 'joker' | 'need', g (its group), color, label }. A tile the hand uses shows itself; a tile
  // it doesn't use shows, faintly, the tile it should become. Neighbouring tiles of one group share a bar and name.
  setCoachGhost(entries) {
    if (!this._hintTex) this.setHints(null);
    if (!this._ghost) { this._ghost = new T.Group(); this.scene.add(this._ghost); this._ghostTex = new Map(); this._ghostKey = ''; this._ghostItems = []; this._ghostRuns = []; }
    const key = JSON.stringify(entries || []);
    if (key === this._ghostKey) return;
    this._ghostKey = key;
    for (const c of (Array.isArray(this._ghost.children) ? [...this._ghost.children] : [])) { this._ghost.remove(c); if (c.material) { if (c.userData.ownMap && c.material.map) c.material.map.dispose(); c.material.dispose(); } }
    this._ghostItems = []; this._ghostRuns = [];
    if (!entries || !entries.length) return;
    const tex = k => {
      let t = this._ghostTex.get(k);
      if (!t) { t = new T.Texture(); t.encoding = T.sRGBEncoding; faceImage(k).then(img => { t.image = img; t.needsUpdate = true; }).catch(() => {}); this._ghostTex.set(k, t); }
      return t;
    };
    if (!this._ghostGeo) this._ghostGeo = new T.PlaneGeometry(1, 1);
    if (!this._ghostMask) {
      // rounded corners like the real tiles
      const c = document.createElement('canvas'); c.width = 128; c.height = 156;
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 156); g.fillStyle = '#fff';
      const r = 16; g.beginPath(); g.moveTo(r, 2); g.arcTo(126, 2, 126, 154, r); g.arcTo(126, 154, 2, 154, r); g.arcTo(2, 154, 2, 2, r); g.arcTo(2, 2, 126, 2, r); g.fill();
      this._ghostMask = new T.CanvasTexture(c);
    }
    const flat = (mat, w, h) => { const m = new T.Mesh(this._ghostGeo, mat); m.scale.set(w, h, 1); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; this._ghost.add(m); return m; };
    for (const e of entries) {
      const face = flat(new T.MeshBasicMaterial({ map: tex(e.k), alphaMap: this._ghostMask, transparent: true, depthWrite: false, opacity: e.state === 'need' ? 0.34 : 0.9, color: e.state === 'need' ? 0xd6e6dc : 0xffffff }), W * 0.94, H * 0.94);
      const ring = e.state === 'joker' ? flat(new T.MeshBasicMaterial({ map: this._hintTex, color: 0xffd36e, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.9 }), W * 1.5, H * 1.3) : null;
      if (ring) ring.renderOrder = 2;
      this._ghostItems.push({ id: e.id, face, ring });
    }
    // one bar and name for each run of neighbouring tiles from the same group
    for (let i = 0; i < entries.length;) {
      let j = i; while (j + 1 < entries.length && entries[j + 1].g === entries[i].g) j++;
      const e = entries[i];
      const bar = flat(new T.MeshBasicMaterial({ color: e.color, transparent: true, opacity: 0.9, depthWrite: false }), 1, 0.03);
      // the group's name in the game's heading type, plain and clear
      const c = document.createElement('canvas'); c.width = 512; c.height = 128;
      const lt = new T.CanvasTexture(c); lt.encoding = T.sRGBEncoding; lt.anisotropy = 4;
      const draw = () => {
        const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 512, 128);
        ctx.font = '600 64px Oswald, "DM Sans", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
        ctx.fillStyle = '#f1e6c6'; ctx.fillText(e.label.toUpperCase(), 256, 68); lt.needsUpdate = true;
      };
      draw(); if (document.fonts && document.fonts.load) document.fonts.load('600 64px Oswald').then(draw).catch(() => {});
      const lab = flat(new T.MeshBasicMaterial({ map: lt, transparent: true, depthWrite: false }), 0.5, 0.125); lab.userData.ownMap = true;
      this._ghostRuns.push({ from: i, to: j, bar, lab });
      i = j + 1;
    }
  }
  // where the top of your rack is on screen (CSS pixels), so screen labels can sit just above your tiles
  rackTopScreen() {
    if (!this.cam || !this.canvas) return null;
    const v = new T.Vector3(0, H + 0.06, HZ - D).project(this.cam), r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }
  _moveGhost() {
    if (!this._ghostItems || !this._ghostItems.length) return;
    const z = HZ + 0.24 + H / 2;
    let lastX = null;
    const xs = this._ghostItems.map(it => {
      const g = it.id != null ? this.tiles.get(it.id) : null;
      const x = g ? g.position.x : lastX != null ? lastX + P : 0;
      lastX = x; return x;
    });
    this._ghostItems.forEach((it, i) => { it.face.position.set(xs[i], 0.006, z); if (it.ring) it.ring.position.set(xs[i], 0.005, z); });
    for (const r of this._ghostRuns) {
      const x0 = xs[r.from] - W / 2, x1 = xs[r.to] + W / 2, w = x1 - x0 - 0.04;
      r.bar.scale.set(Math.max(0.05, w), 0.03, 1); r.bar.position.set((x0 + x1) / 2, 0.006, z + H / 2 + 0.04);
      const lw = Math.min(0.6, Math.max(0.36, w)); r.lab.scale.set(lw, lw / 4, 1); r.lab.position.set((x0 + x1) / 2, 0.006, z + H / 2 + 0.06 + lw / 8);
    }
  }

  _moveHints(t) {
    if (!this._hints || !this._hints.size) return;
    const pulse = 0.62 + 0.25 * Math.sin(t / 420);
    for (const [id, m] of this._hints) {
      const g = this.tiles.get(id);
      if (!g || !g.visible) { m.visible = false; continue; }
      m.visible = true; m.material.opacity = pulse;
      // under the tile's foot, turned with its seat so the light spreads along the rack
      m.position.set(g.position.x, 0.004, g.position.z);
      const e = new T.Euler().setFromQuaternion(g.quaternion, 'YXZ'); m.rotation.set(-Math.PI / 2, 0, e.y);
    }
  }

  // a soft golden halo on the felt under a set that was just laid down, with a fine gold rim
  _glowAt(x0, x1, z0, z1, ids, hold) {
    if (!this.glow) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 256;
      const g = c.getContext('2d'), rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
      for (let i = 0; i < 26; i++) { const k = i / 25, pad = 8 + k * 52; rr(pad, pad * 0.62, 512 - 2 * pad, 256 - 2 * pad * 0.62, 40); g.fillStyle = `rgba(247,214,138,${0.012 + k * k * 0.05})`; g.fill(); }
      rr(62, 40, 388, 176, 26); g.lineWidth = 3; g.strokeStyle = 'rgba(255,233,170,.9)'; g.stroke();
      const tex = new T.CanvasTexture(c); tex.encoding = T.sRGBEncoding;
      const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
      this.glow = new T.Mesh(new T.PlaneGeometry(1, 1), mat); this.glow.rotation.x = -Math.PI / 2; this.glow.renderOrder = 2; this.glow.visible = false;
      this.scene.add(this.glow); this.glowA = 0;
    }
    let y = 1e9;
    for (const id of ids) { const g = this.tiles.get(id); if (g && g.visible) y = Math.min(y, (g.userData.next ? g.userData.next.p : g.userData.tp).y); }
    const wide = x1 - x0 >= z1 - z0, foot = Math.max(W, H) + 0.42;
    // the canvas rim sits inside a 512x256 margin, so stretch the plane to put the rim just outside the tiles
    const sx = (x1 - x0 + foot) / (388 / 512), sz = (z1 - z0 + foot) / (176 / 256);
    this.glow.scale.set(wide ? sx : sz, wide ? sz : sx, 1);
    this.glow.rotation.z = wide ? 0 : Math.PI / 2;
    this.glow.position.set((x0 + x1) / 2, y - D / 2 + 0.006, (z0 + z1) / 2);
    this.glowUntil = performance.now() + hold + 600;
  }

  // hold 0: go there and stay
  tourTiles(ids, hold = 3000, shift = null) {
    if (this.flatOn) return false;
    const c = new T.Vector3(), votes = [0, 0, 0, 0]; let n = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const id of ids) {
      const g = this.tiles.get(id); if (!g || !g.visible) continue;
      const p = g.userData.next ? g.userData.next.p : g.userData.tp; c.x += p.x; c.z += p.z; n++;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
      const ow = g.userData.next ? g.userData.next.owner : g.userData.owner; if (ow >= 0) votes[ow]++;
    }
    if (!n) return false;
    c.multiplyScalar(1 / n);
    this._glowAt(x0, x1, z0, z1, ids, hold || 1600);
    const owner = votes.indexOf(Math.max(...votes)), span = Math.max(x1 - x0, z1 - z0);
    const narrow = this.cam.aspect < 0.85 ? 1.6 : 1;
    const dist = Math.max(1.85, Math.min(7, (1.15 + span * 0.85) * narrow));
    const back = this._tour ? this._tour.back : this.focused ? { p: this.focusP.clone(), dist: this.focusDist, v: this.focusV } : null;
    this.focusOn(c, dist, owner, { aerial: true, tour: true });
    if (!hold) { clearTimeout(this._tourT); this._tour = null; return true; }
    this._tour = { back, at: c.clone(), shift };
    clearTimeout(this._tourT);
    this._tourT = setTimeout(() => {
      const t = this._tour; this._tour = null; this.aerial = false;
      if (!t) return;
      if (t.back) this.focusOn(t.back.p, t.back.dist, t.back.v, { tour: true });
      else { this.focusT = 0; }
    }, hold);
    return true;
  }
  // rise over the middle of the table, far enough back that all four sides fit in the free part of the screen
  overview() {
    clearTimeout(this._tourT); this._tour = null;
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600, r = (this.freeRect && this.freeRect()) || { x0: 0, x1: w, y0: 0, y1: h };
    const room = Math.max(120, Math.min(r.x1 - r.x0, r.y1 - r.y0));
    const d = (9.7 * h) / (2 * Math.tan((this.cam.fov * Math.PI) / 360) * room);
    this.focusOn(new T.Vector3(0, 0, 0), d, 0, { aerial: true, tour: true, far: 22 });
  }
  _aimFocus() {
    const el = this.aerial ? 1.3 : 1.05, d = this.focusDist;   // aerial: nearly straight down
    this.focusTarget.copy(this.focusP).setY(0.1);
    this.focusPos.set(0, Math.sin(el) * d, Math.cos(el) * d).applyQuaternion(qY[this.focusV]).add(this.focusTarget);
  }
  get focused() { return this.focusT > 0.5; }

  // the group of tiles around a point on the table: the nearest tile within reach, plus its neighbours
  _cluster(p, reach) {
    let seed = null, best = reach;
    for (const g of this.tiles.values()) {
      if (!g.visible) continue;
      const d = Math.hypot(g.userData.tp.x - p.x, g.userData.tp.z - p.z);
      if (d < best) { best = d; seed = g; }
    }
    if (!seed) return null;
    const c = new T.Vector3(), votes = [0, 0, 0, 0]; let n = 0, mine = 0;
    for (const g of this.tiles.values()) {
      if (!g.visible) continue;
      if (Math.hypot(g.userData.tp.x - seed.userData.tp.x, g.userData.tp.z - seed.userData.tp.z) < 1.1) {
        c.x += g.userData.tp.x; c.z += g.userData.tp.z; n++;
        if (this.pickable.has(g.userData.id)) mine++;
        if (g.userData.owner >= 0) votes[g.userData.owner]++;
      }
    }
    c.multiplyScalar(1 / n);
    const top = votes.indexOf(Math.max(...votes));
    return { c, mine: mine > n / 2, owner: votes[top] > 0 ? top : -1 };
  }

  // slide the leaning-in view across the table (screen pixels)
  _pan(dx, dy) {
    const cam = this.cam, k = (2 * this.focusDist * Math.tan((cam.fov * Math.PI) / 360)) / (this.canvas.clientHeight || 600);
    const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); right.y = 0; right.normalize();
    const fwd = new T.Vector3(); cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    this.focusP.addScaledVector(right, -dx * k).addScaledVector(fwd, dy * k * 1.4);
    this.focusP.x = Math.max(-5, Math.min(5, this.focusP.x)); this.focusP.z = Math.max(-5, Math.min(5, this.focusP.z));
    this._aimFocus();
    this._dragging = performance.now();   // follow the finger closely while dragging
  }

  frame(t) {
    const raw = (t - this.last) / 1000, dt = Math.min(0.05, raw); this.last = t;
    this._nextStep();
    const hd = this.head, k = 1 - Math.exp(-dt * 6);
    hd.x += (hd.tx - hd.x) * k; hd.y += (hd.ty - hd.y) * k;
    this.zoom += (this.zoomT - this.zoom) * (1 - Math.exp(-dt * 8));
    const z = this.zoom * this.zoom * (3 - 2 * this.zoom);
    this.camPos.lerpVectors(this.base, this.closePos, z);
    this.camTarget.lerpVectors(this.target, this.closeTarget, z);
    this.focus += (this.focusT - this.focus) * (1 - Math.exp(-dt * 5));
    const f = this.focus * this.focus * (3 - 2 * this.focus);
    // the leaning-in view itself moves smoothly: when you double-tap another spot, the camera orbits around the
    // table to it on the shortest arc (angle, distance, height and aim all eased), rising a little while it flies
    {
      const gx = this.focusPos.x - this.focusTarget.x, gz = this.focusPos.z - this.focusTarget.z;
      const goal = { tx: this.focusTarget.x, tz: this.focusTarget.z, a: Math.atan2(gx, gz), r: Math.hypot(gx, gz), y: this.focusPos.y };
      let c = this._fc;
      if (!c) c = this._fc = { ...goal };
      const drag = performance.now() - (this._dragging || 0) < 120;
      const kk = 1 - Math.exp(-dt * (drag ? 22 : 2.6));
      let da = goal.a - c.a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const travel = Math.hypot(goal.tx - c.tx, goal.tz - c.tz);
      c.a += da * kk; c.r += (goal.r - c.r) * kk; c.y += (goal.y - c.y) * kk;
      c.tx += (goal.tx - c.tx) * kk; c.tz += (goal.tz - c.tz) * kk;
      const lift = drag ? 0 : Math.min(1.6, Math.abs(da) * 0.9 + travel * 0.22);
      this._fcPos = this._fcPos || new T.Vector3(); this._fcTgt = this._fcTgt || new T.Vector3();
      this._fcTgt.set(c.tx, 0.1, c.tz);
      this._fcPos.set(c.tx + c.r * Math.sin(c.a), c.y + lift, c.tz + c.r * Math.cos(c.a));
    }
    if (f > 0.0005) {
      // swing between your seat and the leaning-in view on an arc (polar interpolation about the moving target), lifting a little mid-way
      const tgt = this.v3.lerpVectors(this.camTarget, this._fcTgt, f);
      const ax = this.camPos.x - this.camTarget.x, az = this.camPos.z - this.camTarget.z;
      const bx = this._fcPos.x - this._fcTgt.x, bz = this._fcPos.z - this._fcTgt.z;
      const a = Math.atan2(ax, az), b = Math.atan2(bx, bz);
      let da = b - a; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const ang = a + da * f, r = Math.hypot(ax, az) * (1 - f) + Math.hypot(bx, bz) * f;
      const y = this.camPos.y * (1 - f) + this._fcPos.y * f + Math.sin(f * Math.PI) * Math.abs(da) * 1.2;
      this.camPos.set(tgt.x + r * Math.sin(ang), y, tgt.z + r * Math.cos(ang));
      this.camTarget.copy(tgt);
    }
    // the 2D view: rise to straight above the middle of the table, far enough up that every side fits in the
    // part of the screen that's free (below the top bar, above your rack)
    this.flat = (this.flat || 0) + ((this.flatT || 0) - (this.flat || 0)) * (1 - Math.exp(-dt * 5));
    const fl = this.flat * this.flat * (3 - 2 * this.flat);
    if (fl > 0.0005) {
      const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600, r = (this.freeRect && this.freeRect()) || { x0: 0, x1: w, y0: 0, y1: h };
      const rw = Math.max(120, r.x1 - r.x0), rh = Math.max(120, r.y1 - r.y0), tn = Math.tan((this.cam.fov * Math.PI) / 360);
      // the table and its four racks span about 9.6 units each way; fit that into the free space
      const d = Math.max((9.6 * h) / (2 * tn * rh), (9.6 * h) / (2 * tn * rw));
      this._flP = this._flP || new T.Vector3(); this._flT = this._flT || new T.Vector3();
      this._flP.set(0, d, 0.02); this._flT.set(0, 0, 0);
      this.camPos.lerp(this._flP, fl); this.camTarget.lerp(this._flT, fl);
    }
    const amp = (this.dist + (this.closeDist - this.dist) * z) * 0.16 * (1 - z * 0.6) * (1 - f * 0.7) * (1 - fl);
    this.cam.position.set(this.camPos.x + hd.x * amp, this.camPos.y + hd.y * amp * 0.5, this.camPos.z);
    this.cam.lookAt(this.camTarget);
    this.play = (this.play || 0) + ((this.playT || 0) - (this.play || 0)) * (1 - Math.exp(-dt * 6));
    // during a flight, slide the picture so the set sits clear of the call card
    // Where the picture's centre should land. Leaning in (double-tap or a call flight): the middle of the screen
    // space that's actually free (below the top bar, above the close-up rack, beside the call card), so the
    // thing you're looking at sits centred in what you can see. Otherwise: the table lifted above the rack.
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1, portrait = H > W, ks = 1 - Math.exp(-dt * 5);
    let tx = 0, ty = (this.liftT || 0) + (this.coachLiftT || 0);
    if ((this.focusT > 0.5 || this._tour || this.flatOn) && this.freeRect) {
      const f = this.freeRect();
      if (f) { tx = W / 2 - (f.x0 + f.x1) / 2; ty = H / 2 - (f.y0 + f.y1) / 2; }
    }
    this.offX = (this.offX || 0) + (tx - (this.offX || 0)) * ks; this.offY = (this.offY || 0) + (ty - (this.offY || 0)) * ks;
    // your own slide of the board (drag empty space): follows your finger exactly, no easing
    const pan = this.pan || (this.pan = { x: 0, y: 0 });
    pan.x = Math.max(-0.42 * W, Math.min(0.42 * W, pan.x)); pan.y = Math.max(-0.42 * H, Math.min(0.42 * H, pan.y));
    const shifting = Math.abs(this.offX) > 0.5 || Math.abs(this.offY) > 0.5 || pan.x || pan.y;
    if (this.play > 0.002 || shifting) {
      this.cam.setViewOffset(W, H, this.offX - pan.x, this.offY - pan.y - this.play * (1 - fl) * (portrait ? 0.2 : 0.27) * H, W, H); this._offset = true;
    } else if (this._offset) { this.cam.clearViewOffset(); this._offset = false; }
    if (this.plates && t - (this._plT || 0) > 240) { this._plT = t; for (const pl of this.plates) if (pl && pl.mesh.visible && pl.info.av) this._drawPlate(pl); }
    this._moveHints(t); this._moveGhost();
    if (this.glow) {
      const on = performance.now() < (this.glowUntil || 0) ? 1 : 0;
      this.glowA += (on - this.glowA) * (1 - Math.exp(-dt * (on ? 4 : 2.5)));
      this.glow.visible = this.glowA > 0.01;
      this.glow.material.opacity = this.glowA * (0.78 + 0.22 * Math.sin(t / 380));
    }
    // tiles keep real time even when frames are slow, so a busy device never plays in slow motion
    const m = 1 - Math.exp(-Math.min(0.2, raw) * 13);
    const now = performance.now();
    let moving = 0;
    for (const g of this.tiles.values()) {
      if (g.userData.wait) { if (g.userData.placed) moving++; if (now < g.userData.wait || !g.userData.placed) continue; g.userData.wait = 0; g.visible = true; }
      if (!g.visible) continue;
      // a tile already resting where it belongs needs no work this frame
      if (g.userData.rest && g.userData.id !== this.dragId && g.userData.rest.equals(g.userData.tp) && g.userData.restQ.equals(g.userData.tq)) continue;
      const dragging = g.userData.id === this.dragId;
      const u = g.userData, lp = u.lp || (u.lp = g.position.clone());
      if (dragging) { g.position.lerp(this.dragPos, 1 - Math.exp(-dt * 30)); lp.copy(g.position); u.arcH = 0; }
      else {
        lp.lerp(u.tp, m); let lift = 0;
        if (u.arcH) {
          const d = Math.hypot(lp.x - u.tp.x, lp.z - u.tp.z);
          if (d < 0.004) u.arcH = 0; else lift = u.arcH * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - d / u.arcD0)))));
        }
        g.position.copy(lp); g.position.y += lift;
      }
      g.quaternion.slerp(u.tq, m);
      // close enough: land exactly and rest (the driver waits for tiles in flight before the next move)
      const dx = lp.x - u.tp.x, dy = lp.y - u.tp.y, dz = lp.z - u.tp.z;
      if (!dragging && !u.arcH && dx * dx + dy * dy + dz * dz < 0.0001 && Math.abs(g.quaternion.dot(u.tq)) > 0.99998) {
        lp.copy(u.tp); g.position.copy(u.tp); g.quaternion.copy(u.tq);
        (u.rest || (u.rest = u.tp.clone())).copy(u.tp); (u.restQ || (u.restQ = u.tq.clone())).copy(u.tq);
      } else { if (u.rest) u.rest.set(NaN, NaN, NaN); if (!dragging) moving++; }
    }
    this.moving = moving;
    if (moving) this.lastMoveAt = now;
    // shadows are the heaviest part of a frame: redraw them only while tiles are moving (and a couple of times
    // a second besides, so a room or light change is never missed); resting tiles keep the shadows they have
    const sm = this.renderer.shadowMap;
    if (sm) {
      sm.autoUpdate = false;
      this._sf = (this._sf || 0) + 1;
      if (moving || this.dragId != null || now - (this.lastMoveAt || 0) < 500) { if (this._sf % (1 + (this.lite || 0)) === 0) sm.needsUpdate = true; }
      else if (this._sf % 30 === 0) sm.needsUpdate = true;
    }
    if (this.water) { this.water.offset.x = t * 0.000012; this.water.offset.y = t * 0.000008; }
    // nothing moving and the view still: draw about 15 times a second instead of 60 (the device rests between moves)
    const cp = this.cam.position, cq = this.cam.quaternion, lk = this._look || (this._look = []);
    const view = [cp.x, cp.y, cp.z, cq.x, cq.y, cq.z, cq.w, (this.offX - pan.x) / 500, (this.offY - pan.y) / 500, this.play];
    const still = !moving && this.dragId == null && !this.busy() && view.every((v, i) => Math.abs(v - lk[i]) < 0.0004);
    if (still && now - (this._drawn || 0) < 64) return;
    this._look = view; this._drawn = now;
    if (!still) this._pace(raw * 1000);   // (before drawing: a new picture size clears the canvas)
    this.renderer.render(this.scene, this.cam);
  }

  // Picture size: never more than about 4 million pixels, and if motion still runs slow, a little smaller again
  // (and shadows on every other frame) until it's smooth. Text and buttons are not affected.
  _ratio() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 600, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cap = Math.min(dpr, Math.max(1, Math.sqrt(4.2e6 / (w * h))));
    return Math.max(Math.min(1, dpr), cap * [1, 0.85, 0.72][this.lite || 0]);
  }
  _pace(ms) {
    if (ms > 600 || document.hidden) return;   // a sleeping tab, not a slow frame
    const p = this._pc || (this._pc = { n: 0, t: 0 });
    p.n++; p.t += ms;
    if (p.n < 45) return;
    const avg = p.t / p.n; p.n = p.t = 0;
    if (avg > 26 && (this.lite || 0) < 2) { this.lite = (this.lite || 0) + 1; this.renderer.setPixelRatio(this._ratio()); }
  }

  // load every tile face onto the graphics card ahead of time, one picture at a time, so the first sight of a new
  // tile doesn't make the game hitch
  _warm() {
    const todo = []; let k = 0;
    const step = () => {
      if (k <= 42) { const m = this.faceMat(k++); todo.push(m.map, m.normalMap, m.displacementMap); }
      const i = todo.findIndex(x => x.version > 0 && x.image);
      if (i >= 0 && this.renderer.initTexture) this.renderer.initTexture(todo.splice(i, 1)[0]);
      if (k <= 42 || todo.length) { if (++this._warmN < 1200) setTimeout(step, 90); }
    };
    this._warmN = 0; setTimeout(step, 1500);
  }

  // head position in -1..1: from the mouse, a drag, or device tilt
  setHead(x, y) { this.head.tx = Math.max(-1, Math.min(1, x)); this.head.ty = Math.max(-1, Math.min(1, y)); }

  _ndc(e) {
    const r = this.canvas.getBoundingClientRect();
    this.v2.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    this.ray.setFromCamera(this.v2, this.cam);
  }
  _hitTile(e) {
    this._ndc(e);
    const objs = [];
    for (const id of this.pickable) { const g = this.tiles.get(id); if (g && g.visible) objs.push(g); }
    const hit = this.ray.intersectObjects(objs, true)[0];
    return hit ? hit.object.parent.userData.id : null;
  }

  // where on the table a tap landed: the centre of a tile it hit, or the spot on the felt
  _tablePoint(e) {
    this._ndc(e);
    const objs = [];
    for (const g of this.tiles.values()) if (g.visible) objs.push(g);
    const hit = this.ray.intersectObjects(objs, true)[0];
    this._tapId = hit ? hit.object.parent.userData.id : null;
    if (hit) { const g = hit.object.parent; return new T.Vector3(g.position.x, 0, g.position.z); }
    if (this.ray.ray.intersectPlane(this.feltPlane, this.v3) && Math.abs(this.v3.x) < 5.4 && Math.abs(this.v3.z) < 5.4) return this.v3.clone();
    return null;
  }

  // mouse moves the head; dragging empty space slides the board. Drag a tile in your hand to reorder it,
  // tap it to choose it. Pinch or scroll to zoom.
  _pointer(c) {
    let down = null, pinch = null;
    const pts = new Map();
    const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const zoomBy = dz => { if (this.flatOn) return; if (this.focused) { this.focusDist = Math.max(1.6, Math.min(this.far || 8, this.focusDist * (1 - dz))); this._aimFocus(); } else this.setZoom(this.zoomT + dz); };
    c.addEventListener('wheel', e => { e.preventDefault(); zoomBy(-e.deltaY * 0.0015); }, { passive: false });
    // iPhone and iPad: Safari (and Chrome, which uses Safari's engine there) take a two-finger pinch for page zoom
    // and cancel the pointer stream, so read the pinch from touch events and keep the gesture for the table
    let tpin = null;
    const tdist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    c.addEventListener('touchstart', e => { if (e.touches.length === 2) { tpin = { d: tdist(e.touches) }; pinch = null; down = null; this.dragId = null; e.preventDefault(); } }, { passive: false });
    c.addEventListener('touchmove', e => { if (tpin && e.touches.length === 2) { e.preventDefault(); const d = tdist(e.touches); zoomBy((d - tpin.d) / 220); tpin.d = d; } }, { passive: false });
    const tend = e => { if (e.touches.length < 2) tpin = null; };
    c.addEventListener('touchend', tend); c.addEventListener('touchcancel', tend);
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) c.addEventListener(g, e => e.preventDefault(), { passive: false });
    c.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { pinch = { d: spread() }; down = null; this.dragId = null; return; }
      if (this._tour) { clearTimeout(this._tourT); this._tour = null; }   // you took over the camera
      down = { x: e.clientX, y: e.clientY, hx: this.head.tx, hy: this.head.ty, moved: false, tile: this.focused ? null : this._hitTile(e) };
      // keep the drag even if the finger or mouse leaves the table (a tile being moved, or the board being slid)
      try { c.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
    });
    c.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (tpin) return;
      if (pinch && pts.size === 2) { const s = spread(); zoomBy((s - pinch.d) / 220); pinch.d = s; return; }
      const w = c.clientWidth, h = c.clientHeight;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) down.moved = true;
      // map view: while leaning in, dragging slides the board under your finger
      if (down && this.focused) {
        if (down.moved) { this._pan(e.clientX - (down.lx ?? down.x), e.clientY - (down.ly ?? down.y)); down.lx = e.clientX; down.ly = e.clientY; }
        return;
      }
      if (down && down.tile != null && down.moved) {
        this._ndc(e);
        if (this.ray.ray.intersectPlane(this.handPlane, this.v3)) {
          this.dragId = down.tile;
          this.dragPos.set(this.v3.x, H / 2 + 0.3, HZ + 0.12);
          if (this.onDrag) this.onDrag(down.tile, this.v3.x);
        }
        return;
      }
      // drag empty space (finger, or mouse with the button held): slide the whole board around the screen, so
      // you can move it out from under a card or panel. Double-tap bare felt to put it back.
      if (down && down.tile == null) {
        if (down.moved) {
          const pan = this.pan || (this.pan = { x: 0, y: 0 });
          pan.x += e.clientX - (down.lx ?? down.x); pan.y += e.clientY - (down.ly ?? down.y);
          down.lx = e.clientX; down.ly = e.clientY; this.panned = true;
        }
        return;
      }
      if (this.tilt) return;
      if (e.pointerType === 'mouse') this.setHead((e.clientX / w) * 2 - 1, 1 - (e.clientY / h) * 2);
    });
    const up = e => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!down) return;
      if (this.dragId != null) { const id = this.dragId; this.dragId = null; if (this.onDrop) this.onDrop(id); }
      else if (!down.moved) {
        const now = performance.now(), lt = this._lastTap;
        // a tap that chose or discarded a tile never starts a double-tap, and for a moment after it no
        // double-tap counts: otherwise the tap after a discard lands where the tile was and swings the camera
        const dbl = !!lt && !lt.pick && now - lt.t < 350 && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 45 && now - (this._pickAt || 0) > 600;
        const ownHit = this.focused ? null : this._hitTile(e);
        this._lastTap = dbl ? null : { t: now, x: e.clientX, y: e.clientY, pick: ownHit != null };
        if (ownHit != null) { this._pickAt = now; if (this.onPick) this.onPick(ownHit); }
        else if (now - (this._pickAt || 0) < 600) { /* stray tap right after choosing or discarding: ignore */ }
        else {
          const p = this._tablePoint(e);
          const plate = dbl ? this._hitPlate(e) : null;
          if (plate) {
            clearTimeout(this._centerTimer);
            const again = this.focused && plate.position.distanceTo(this.focusP) < 0.8;
            this.focusOn(plate.position.clone(), again ? this.focusDist * 0.72 : 2.1, (plate.userData.plateV + 2) % 4);
          } else if (dbl && this.flatOn) {
            /* the 2D view doesn't lean in */
          } else if (dbl) {
            // double tap on or near tiles: lean in (closer each time). On bare felt: back to your hand.
            clearTimeout(this._centerTimer);
            const near = p && this._cluster(p, 0.38);
            if (near && near.mine && !this.focused) this.setZoom(this.zoomT > 0.5 ? 0 : 1);
            else if (near) {
              const again = this.focused && near.c.distanceTo(this.focusP) < 1.2;
              this.focusOn(near.c, again ? this.focusDist * 0.72 : null, near.owner);
            } else if (this.focused) this.unfocus();
            else if (this.pan && (this.pan.x || this.pan.y)) this.recenter();
            else this.setZoom(1);
          } else if (!this.focused && p && this.onCenter) {
            const tid = this._tapId, centre = Math.abs(p.x) < 1.6 && Math.abs(p.z) < 1.6;
            clearTimeout(this._centerTimer); this._centerTimer = setTimeout(() => this.onCenter(tid, centre), 360);
          }
        }
      }
      if (e.pointerType !== 'mouse' && !this.tilt && down.tile == null) this.setHead(0, 0);
      down = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch = null; this.dragId = null; down = null; });
  }

  // are tiles still in flight (or about to be)? A short settle gap keeps one move's motion from overlapping the next.
  busy() { return !!(this._steps && this._steps.length) || performance.now() - (this.lastMoveAt || 0) < 140; }

  // ---------- tile backs (unlocked by Level) ----------
  // Jade is the owner's own stone; the others are that same stone in grey, tinted, so the grain stays his.
  setBack(id) {
    const tint = BACKS[id];
    this.backId = tint ? id : 'jade';
    if (!tint) { this.jadeMat.map = this.jadeTex; this.jadeMat.color.set(0xffffff); this.jadeMat.needsUpdate = true; return; }
    const apply = () => {
      if (this.backId !== id) return;
      if (!this._greyTex) {
        const img = this.jadeTex.image, c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
        let lo = 255, hi = 0;
        for (let i = 0; i < px.length; i += 4) { const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; if (v < lo) lo = v; if (v > hi) hi = v; }
        for (let i = 0; i < px.length; i += 4) { const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; px[i] = px[i + 1] = px[i + 2] = 255 * (0.5 + 0.5 * (v - lo) / Math.max(1, hi - lo)); }
        g.putImageData(d, 0, 0);
        const t = new T.CanvasTexture(c);
        t.encoding = this.jadeTex.encoding; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = this.jadeTex.anisotropy;
        t.repeat.copy(this.jadeTex.repeat); t.offset.copy(this.jadeTex.offset);
        this._greyTex = t;
      }
      this.jadeMat.map = this._greyTex;
      this.jadeMat.color.set(tint).convertSRGBToLinear();
      this.jadeMat.needsUpdate = true;
    };
    const img = this.jadeTex.image;
    if (img && img.width) apply(); else { const t0 = setInterval(() => { const im = this.jadeTex.image; if (im && im.width) { clearInterval(t0); apply(); } }, 200); }
  }

  // ---------- rooms ----------
  setEnv(name) {
    if (this.env) {
      this.scene.remove(this.env);
      this.env.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
    this.water = null;
    const g = (this.env = new T.Group());
    this.scene.add(g);
    photoRoom(g, this, ROOMS[name] || ROOMS.cafe);
    this.scene.environment = null;
  }
}

// the level line on a player's own nameplate takes the colour of their realm
const REALM_INK = { Earth: '#e2b27c', Animal: '#e6e9ee', Mystical: '#a9ecc4' };
const BACKS = { rose: 0xecaab6, lapis: 0x5c80d6, onyx: 0x5c5e68, cinnabar: 0xd6543e, imperial: 0x28b969 };

// ---------- photographic rooms ----------
// Each room is the owner's photograph wrapped around the table as a panorama (with a mirrored copy behind,
// so every seat has a view), the peacock mat on the table, table wood from the same photograph, and light to match.
const ROOMS = {
  cafe: { img: 'rooms/cafe.jpg', ratio: 2048 / 427, wood: 'rooms/wood_light.jpg', bg: 0x3a2e24,
    hemi: [0xfff0dc, 0x4a3626, 0.75], sun: [0xffe0bc, 1.05, [-10, 15, 4]] },
  kitchen: { img: 'rooms/kitchen.jpg', ratio: 2048 / 603, wood: 'rooms/wood_walnut.jpg', bg: 0x3b2618,
    hemi: [0xfff2e2, 0x4a2c1c, 0.7], sun: [0xffe4c2, 1.15, [-12, 13, 3]] },
  backyard: { img: 'rooms/backyard.jpg', ratio: 2048 / 426, wood: 'rooms/wood_light.jpg', bg: 0x4f5e3a,
    hemi: [0xe6f2ff, 0x5e7a45, 0.8], sun: [0xfff3da, 1.35, [9, 18, 6]] },
};
function photoRoom(g, stage, cfg) {
  const L = stage.loader;
  stage.scene.background = new T.Color(cfg.bg);
  g.add(new T.HemisphereLight(cfg.hemi[0], cfg.hemi[1], cfg.hemi[2]));
  g.add(new T.AmbientLight(0xffffff, 0.18));
  const d = new T.DirectionalLight(cfg.sun[0], cfg.sun[1]);
  d.position.set(...cfg.sun[2]); d.castShadow = true; d.shadow.mapSize.set(2048, 2048);
  const sc = d.shadow.camera; sc.left = -7; sc.right = 7; sc.top = 7; sc.bottom = -7; sc.near = 1; sc.far = 80;
  d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
  g.add(d, d.target);
  // a soft fill from the viewer's side so raised enamel shows its form
  const fill = new T.DirectionalLight(0xffffff, 0.35); fill.position.set(2, 8, 14); g.add(fill);
  // the panorama
  const R = 70, Hh = (Math.PI * R) / cfg.ratio, bottom = -16;
  const pano = L.load(cfg.img); pano.encoding = T.sRGBEncoding; pano.anisotropy = 8;
  const front = pano, back = pano.clone(); back.needsUpdate = true;
  front.wrapS = T.RepeatWrapping; front.repeat.x = -1; front.offset.x = 1;      // seen from inside: un-mirror the front half
  for (const [tex, start] of [[front, Math.PI / 2], [back, -Math.PI / 2]]) {
    const m = new T.Mesh(new T.CylinderGeometry(R, R, Hh, 96, 1, true, start, Math.PI),
      new T.MeshBasicMaterial({ map: tex, side: T.BackSide, toneMapped: false, fog: false }));
    m.position.y = bottom + Hh / 2; g.add(m);
  }
  // the table: wood from the photograph, the peacock mat on top
  const wood = L.load(cfg.wood); wood.encoding = T.sRGBEncoding; wood.wrapS = wood.wrapT = T.RepeatWrapping; wood.repeat.set(1, 6);
  const woodMat = new T.MeshStandardMaterial({ map: wood, roughness: 0.5, metalness: 0 });
  const top = new T.Mesh(new T.BoxGeometry(10.8, 0.4, 10.8), woodMat); top.position.y = -0.26; top.receiveShadow = true; g.add(top);
  for (const [x, z] of [[-4.7, -4.7], [4.7, -4.7], [-4.7, 4.7], [4.7, 4.7]]) { const leg = new T.Mesh(new T.BoxGeometry(0.6, 7, 0.6), woodMat); leg.position.set(x, FLOOR + 3.5, z); g.add(leg); }
  const matTex = L.load('mat.jpg'); matTex.encoding = T.sRGBEncoding; matTex.anisotropy = 8;
  const mat = new T.Mesh(new T.PlaneGeometry(9.9, 9.9), new T.MeshStandardMaterial({ map: matTex, roughness: 0.95, metalness: 0 }));
  mat.rotation.x = -Math.PI / 2; mat.position.y = 0.0; mat.receiveShadow = true; g.add(mat);
  const edge = new T.Mesh(new T.BoxGeometry(9.9, 0.05, 9.9), new T.MeshStandardMaterial({ color: new T.Color(0x0e3c40).convertSRGBToLinear(), roughness: 1 }));
  edge.position.y = -0.03; g.add(edge);
}

// ---------- room building blocks ----------
function kit(g) {
  const std = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o });
  const lit = color => new T.MeshBasicMaterial({ color });
  const add = (geo, m, x, y, z) => { const me = new T.Mesh(geo, m); me.position.set(x, y, z); me.receiveShadow = true; g.add(me); return me; };
  const box = (w, h, d, m, x, y, z) => add(new T.BoxGeometry(w, h, d), m, x, y, z);
  const cyl = (rt, rb, h, m, x, y, z, seg = 24) => add(new T.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
  const sph = (r, m, x, y, z) => add(new T.SphereGeometry(r, 20, 14), m, x, y, z);
  const floor = (size, m, y = FLOOR) => { const me = add(new T.PlaneGeometry(size, size), m, 0, y, 0); me.rotation.x = -Math.PI / 2; return me; };
  const lights = (sky, ground, hi, sun, si, from) => {
    g.add(new T.HemisphereLight(sky, ground, hi * 1.5));
    g.add(new T.AmbientLight(0xffffff, 0.25));
    const d = new T.DirectionalLight(sun, si);
    d.position.set(from[0], from[1], from[2]); d.castShadow = true;
    d.shadow.mapSize.set(2048, 2048);
    const sc = d.shadow.camera; sc.left = -7; sc.right = 7; sc.top = 7; sc.bottom = -7; sc.near = 1; sc.far = 140;
    d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
    g.add(d); g.add(d.target);
  };
  // the table we sit at: wooden top, deep teal felt mat, four legs
  const table = (woodMat, legMat) => {
    box(10.8, 0.4, 10.8, woodMat, 0, -0.26, 0);
    const felt = std(0x7f8f91, { map: speckle('#0f4750', '#0a343b', '#175a64', 7, 9000, 4, 4), roughness: 1 });
    box(9.9, 0.06, 9.9, felt, 0, -0.03, 0);
    for (const [x, z] of [[-4.7, -4.7], [4.7, -4.7], [-4.7, 4.7], [4.7, 4.7]]) box(0.6, 7, 0.6, legMat || woodMat, x, FLOOR + 3.5, z);
  };
  const pendant = (x, y, z, shade, bulb, r = 1.6) => {
    cyl(0.05, 0.05, 30, std(0x222222), x, y + 15 + r, z, 6);
    const s = add(new T.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), std(shade, { roughness: 0.4, metalness: 0.5, side: T.DoubleSide }), x, y, z);
    s.receiveShadow = false;
    sph(r * 0.38, lit(bulb), x, y + 0.1, z);
  };
  const plant = (x, z, s = 1) => {
    cyl(2.6 * s, 2 * s, 5 * s, std(0xb6694a), x, FLOOR + 2.5 * s, z);
    const leaf = std(0x3f7a4c, { roughness: 0.9 });
    for (const [dx, dy, dz, r] of [[0, 9, 0, 4], [-2.4, 7, 1, 3], [2.4, 7.4, -1, 3.2], [0.6, 12, 0.6, 2.8], [-1, 10.4, -1.6, 2.6]]) sph(r * s, leaf, x + dx * s, FLOOR + dy * s, z + dz * s);
  };
  return { std, lit, add, box, cyl, sph, floor, lights, table, pendant, plant };
}

function cafe(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0x14110e);
  k.lights(0xffe9d2, 0x2a1d14, 0.6, 0xffe0b8, 0.95, [-9, 16, 5]);
  const p = new T.PointLight(0xffd3a0, 0.55, 70); p.position.set(0, 14, 0); g.add(p);
  k.floor(150, k.std(0xffffff, { map: wood('#6a4830', '#3a2415', '#8a6344', 11, 9, 9), roughness: 0.55 }));
  const ceil = k.floor(150, k.std(0x1d1a17), FLOOR + 44); ceil.rotation.x = Math.PI / 2;
  const plaster = k.std(0xffffff, { map: speckle('#31493f', '#28403a', '#3a554a', 3, 5000, 6, 3) });
  k.box(150, 44, 1, plaster, 0, FLOOR + 22, -50);
  k.box(1, 44, 150, plaster, -58, FLOOR + 22, 0);
  k.box(150, 44, 1, plaster, 0, FLOOR + 22, 62);
  const brick = tex(256, 256, (c, w, h) => {
    const r = rng(5); c.fillStyle = '#6d4a3c'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) {
      c.fillStyle = ['#a35c43', '#96533e', '#b06a4c', '#8c4d3a'][Math.floor(r() * 4)];
      c.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28);
    }
  }, 10, 6);
  k.box(1, 44, 150, k.std(0xffffff, { map: brick, roughness: 0.95 }), 58, FLOOR + 22, 0);
  // tall street windows on the left wall
  const frame = k.std(0x161412, { roughness: 0.5 });
  for (const z of [-32, -8, 16]) {
    k.box(0.3, 26, 17, k.lit(0xfff1d6), -57.3, FLOOR + 19, z);
    k.box(0.6, 26.8, 0.6, frame, -57.1, FLOOR + 19, z); k.box(0.6, 0.6, 17.6, frame, -57.1, FLOOR + 19, z);
    k.box(0.6, 0.8, 18, frame, -57.1, FLOOR + 5.8, z); k.box(0.6, 0.8, 18, frame, -57.1, FLOOR + 32.2, z);
  }
  // the bar: walnut counter, marble top, espresso machine, pastry case, shelves, menu boards
  const walnut = k.std(0xffffff, { map: wood('#5b3a26', '#2f1c10', '#7a5236', 21, 6, 1), roughness: 0.5 });
  k.box(50, 10.5, 7, walnut, 4, FLOOR + 5.25, -42);
  k.box(51.5, 0.7, 8.4, k.std(0xe9e4dc, { roughness: 0.25 }), 4, FLOOR + 10.85, -42);
  const steel = k.std(0xc9cdd0, { roughness: 0.25, metalness: 0.85 });
  k.box(8, 5.2, 4.6, steel, -6, FLOOR + 13.8, -42); k.box(8.4, 0.5, 5, k.std(0x23201d), -6, FLOOR + 16.6, -42);
  for (const dx of [-2.2, 0, 2.2]) k.cyl(0.35, 0.35, 1.6, k.std(0x23201d), -6 + dx, FLOOR + 12.4, -39.4, 10);
  k.cyl(1, 0.8, 4.2, k.std(0x23201d, { roughness: 0.4 }), 1.6, FLOOR + 13.3, -42);
  for (let i = 0; i < 4; i++) k.cyl(0.75, 0.6, 1.1, k.std(0xf4f1ea, { roughness: 0.3 }), -12 + (i % 2) * 1.8, FLOOR + 11.75 + Math.floor(i / 2) * 1.15, -41);
  k.box(13, 5.4, 5, new T.MeshStandardMaterial({ color: 0xdfeee9, transparent: true, opacity: 0.28, roughness: 0.05 }), 16, FLOOR + 13.9, -42);
  for (let i = 0; i < 5; i++) k.cyl(0.9, 0.9, 0.7, k.std([0xc98b4e, 0xe2b673, 0x8a5a36][i % 3]), 11.5 + i * 2.2, FLOOR + 12.2, -42, 12);
  k.box(46, 0.5, 3.4, walnut, 4, FLOOR + 19.5, -48);
  const r = rng(9);
  for (let i = 0; i < 17; i++) k.cyl(0.55, 0.65, 2.8 + r() * 1.6, k.std([0x2f5d50, 0x7a3b2a, 0xd8c9a3, 0x24323a, 0xb7873f][i % 5], { roughness: 0.3 }), -17 + i * 2.6, FLOOR + 21.4, -48, 10);
  const chalk = tex(256, 160, (c, w, h) => {
    const q = rng(4); c.fillStyle = '#1b2422'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#e9e4d6'; c.lineWidth = 3; c.globalAlpha = 0.85;
    c.beginPath(); c.moveTo(40, 26); c.lineTo(216, 26); c.stroke();
    c.lineWidth = 2; c.globalAlpha = 0.6;
    for (let y = 50; y < 150; y += 17) { c.beginPath(); c.moveTo(22, y); c.lineTo(110 + q() * 50, y); c.stroke(); c.beginPath(); c.moveTo(200, y); c.lineTo(232, y); c.stroke(); }
  });
  for (const x of [-12, 4, 20]) k.box(13, 8.2, 0.3, k.std(0xffffff, { map: chalk, roughness: 0.9 }), x, FLOOR + 29.5, -49.3);
  for (const x of [-10, 4, 18]) k.pendant(x, FLOOR + 25, -41, 0xb08a4a, 0xffe2b0, 1.5);
  k.pendant(0, 15.5, 0, 0xb08a4a, 0xffe2b0, 2.1);
  // other café tables and chairs
  const dark = k.std(0x2b2420, { roughness: 0.6 }), top = k.std(0xd9c9ad, { roughness: 0.45 });
  for (const [x, z] of [[-30, -24], [31, -22], [-34, 4], [35, 6], [-12, -27], [15, -26]]) {
    k.cyl(4.2, 4.2, 0.4, top, x, FLOOR + 7.3, z); k.cyl(0.4, 0.4, 7, dark, x, FLOOR + 3.6, z, 10); k.cyl(2.4, 2.6, 0.3, dark, x, FLOOR + 0.15, z);
    k.cyl(0.6, 0.48, 0.9, k.std(0xf4f1ea, { roughness: 0.3 }), x + 1.2, FLOOR + 7.95, z - 0.8, 12);
    for (const s of [-1, 1]) {
      k.box(3.6, 0.4, 3.6, walnut, x + s * 6.4, FLOOR + 4.5, z);
      k.box(0.4, 4.6, 3.6, walnut, x + s * 8, FLOOR + 6.8, z);
      for (const [a, b] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) k.box(0.3, 4.4, 0.3, dark, x + s * 6.4 + a, FLOOR + 2.2, z + b);
    }
  }
  k.plant(-50, -44, 1.2); k.plant(51, -43, 1.1);
  k.table(k.std(0xffffff, { map: wood('#7b5233', '#40281a', '#9a6c46', 31, 2, 2), roughness: 0.45 }), dark);
}

function kitchen(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0xe8e4dc);
  k.lights(0xffffff, 0xcbbfae, 0.7, 0xfff6e6, 0.9, [-9, 17, 6]);
  k.floor(150, k.std(0xffffff, { map: wood('#d9c6a8', '#b79f7c', '#eadbc2', 41, 8, 8), roughness: 0.5 }));
  const ceil = k.floor(150, k.std(0xf6f4ef), FLOOR + 40); ceil.rotation.x = Math.PI / 2;
  const wall = k.std(0xf0ede6);
  k.box(150, 40, 1, wall, 0, FLOOR + 20, -47);
  k.box(1, 40, 150, wall, -54, FLOOR + 20, 0);
  k.box(1, 40, 150, wall, 54, FLOOR + 20, 0);
  k.box(150, 40, 1, wall, 0, FLOOR + 20, 62);
  // glass doors to the garden on the left
  const frame = k.std(0x1c1c1c, { roughness: 0.4 });
  for (const z of [-22, 2]) {
    k.box(0.3, 29, 21, k.lit(0xeef8ff), -53.3, FLOOR + 14.6, z);
    k.box(0.6, 29.6, 0.7, frame, -53.1, FLOOR + 14.6, z - 10.6); k.box(0.6, 29.6, 0.7, frame, -53.1, FLOOR + 14.6, z + 10.6);
    k.box(0.6, 0.7, 21.6, frame, -53.1, FLOOR + 29.3, z);
  }
  // cabinet run on the back wall: sage lowers, quartz top, tile splash, oak uppers, window, range and hood
  const sage = k.std(0x8ea08f, { roughness: 0.55 }), quartz = k.std(0xf7f5f0, { roughness: 0.2 });
  const oak = k.std(0xffffff, { map: wood('#cdb38c', '#a88a62', '#e2ceac', 51, 3, 1), roughness: 0.5 });
  const steel = k.std(0xc4c8cb, { roughness: 0.28, metalness: 0.85 });
  k.box(70, 10, 7, sage, -6, FLOOR + 5, -43);
  for (let i = 0; i < 10; i++) k.box(0.12, 9.2, 0.1, k.std(0x748674), -41 + i * 7, FLOOR + 5, -39.45);
  for (let i = 0; i < 10; i++) k.box(1.6, 0.18, 0.3, steel, -37.5 + i * 7, FLOOR + 8.6, -39.3);
  k.box(71, 0.7, 7.8, quartz, -6, FLOOR + 10.35, -43);
  k.box(70, 9, 0.2, k.std(0xffffff, { map: grid('#f4f2ec', '#d5d0c6', 8, 2, 14, 2), roughness: 0.2 }), -6, FLOOR + 15.2, -46.4);
  k.box(24, 10, 4.6, oak, -29, FLOOR + 25.5, -44.6); k.box(20, 10, 4.6, oak, 19, FLOOR + 25.5, -44.6);
  k.box(16, 10, 0.3, k.lit(0xf2fbff), -6, FLOOR + 24.5, -46.3);
  k.box(16.8, 0.6, 0.6, frame, -6, FLOOR + 29.7, -46.1); k.box(16.8, 0.6, 0.6, frame, -6, FLOOR + 19.3, -46.1); k.box(0.5, 10, 0.6, frame, -6, FLOOR + 24.5, -46.1);
  k.cyl(0.18, 0.18, 3.4, steel, -6, FLOOR + 12.4, -44.6, 8); k.box(0.3, 0.3, 2.2, steel, -6, FLOOR + 14, -43.6);
  k.box(9.4, 10.2, 7.2, steel, 19, FLOOR + 5.1, -42.9); k.box(8, 5, 0.2, k.std(0x1a1a1a, { roughness: 0.15 }), 19, FLOOR + 4.6, -39.2);
  k.box(9.4, 3.2, 5.6, steel, 19, FLOOR + 18.8, -44);
  k.box(13, 25, 9, steel, 44, FLOOR + 12.5, -42); k.box(0.3, 14, 0.5, k.std(0x8d9296, { metalness: 0.8, roughness: 0.3 }), 39.4, FLOOR + 14, -37.3);
  // island with marble top, stools, pendants, fruit bowl
  k.box(36, 10, 11, oak, 0, FLOOR + 5, -24);
  k.box(38.5, 0.8, 13, quartz, 0, FLOOR + 10.4, -24);
  for (const x of [-11, 0, 11]) {
    k.cyl(1.9, 1.9, 0.6, k.std(0x2a2623, { roughness: 0.6 }), x, FLOOR + 7.4, -15.4);
    k.cyl(0.22, 0.22, 7.2, steel, x, FLOOR + 3.6, -15.4, 8); k.cyl(1.6, 1.7, 0.2, steel, x, FLOOR + 0.1, -15.4);
    k.cyl(0.05, 0.05, 15, frame, x, FLOOR + 32.5, -24, 6); k.sph(1.7, k.lit(0xfff3da), x, FLOOR + 24, -24);
  }
  k.cyl(2.6, 1.6, 1.2, k.std(0xe9e2d2, { roughness: 0.35 }), -9, FLOOR + 11.4, -24);
  [[-9.8, 0xe2852c], [-8.4, 0xd9b92e], [-9, 0x7fa64a], [-9.6, 0xc8402f]].forEach(([x, c], i) => k.sph(0.85, k.std(c, { roughness: 0.5 }), x + (i === 3 ? 1.6 : 0), FLOOR + 12.3 + (i === 2 ? 0.7 : 0), -24 + (i % 2 ? 0.7 : -0.5)));
  k.cyl(0.9, 0.6, 3.4, k.std(0xdfe9e4, { roughness: 0.1, transparent: true, opacity: 0.6 }), 9, FLOOR + 12.5, -24);
  for (const [dx, dz] of [[0, 0], [0.9, 0.3], [-0.8, 0.4], [0.2, -0.9]]) k.sph(1.3, k.std(0x4e8a58, { roughness: 0.9 }), 9 + dx, FLOOR + 16.2 + dz, -24 + dz);
  k.plant(-47, -41, 1.25); k.plant(47, -8, 1);
  k.cyl(0.05, 0.05, 20, frame, 0, 28, 0, 6); k.sph(2, k.lit(0xfff3da), 0, 17, 0);
  k.table(k.std(0xffffff, { map: wood('#d8c09a', '#b59a70', '#ead8b8', 61, 2, 2), roughness: 0.4 }));
}

function backyard(g, stage) {
  const k = kit(g);
  stage.scene.background = new T.Color(0xbfe0f5);
  k.lights(0xcfe8ff, 0x7fa862, 0.7, 0xfff2d2, 1.25, [10, 20, 7]);
  const sky = new T.Mesh(new T.SphereGeometry(700, 32, 16), new T.MeshBasicMaterial({
    side: T.BackSide, fog: false,
    map: tex(64, 512, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#2f7fd0'); gr.addColorStop(0.38, '#7dbcf0'); gr.addColorStop(0.5, '#d9eefb'); gr.addColorStop(0.52, '#a9cf8e'); gr.addColorStop(1, '#6f9a55');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    }),
  }));
  g.add(sky);
  const cloud = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false });
  for (const [x, y, z, s] of [[-220, 190, -480, 1], [140, 230, -520, 1.4], [330, 170, -380, 0.9], [-420, 210, -260, 1.2]]) {
    for (const [dx, dy, r] of [[0, 0, 34], [36, -4, 26], [-34, -6, 24], [14, 14, 22]]) { const m = k.sph(r * s, cloud, x + dx * s, y + dy * s, z); m.scale.y = 0.5; m.receiveShadow = false; }
  }
  const grass = tex(256, 256, (c, w, h) => {
    const r = rng(13); c.fillStyle = '#5c9a45'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      c.strokeStyle = ['#4c8a3a', '#6fb052', '#7dbb5e', '#3f7a33'][Math.floor(r() * 4)]; c.globalAlpha = 0.5; c.lineWidth = 1;
      const x = r() * w, y = r() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 5); c.stroke();
    }
  }, 60, 60);
  k.floor(900, k.std(0xffffff, { map: grass, roughness: 1 }));
  // travertine patio under the table
  const stone = k.std(0xffffff, { map: grid('#e6dccb', '#c9bca6', 2, 3, 5, 5), roughness: 0.7 });
  k.box(48, 0.4, 44, stone, 0, FLOOR - 0.05, 2);
  // the pool
  k.box(78, 0.5, 42, k.std(0xefe8da, { roughness: 0.6 }), 0, FLOOR, -50);
  const wt = tex(256, 256, (c, w, h) => {
    const r = rng(17); c.fillStyle = '#39c2cf'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d6fbff'; c.lineWidth = 2.2;
    for (let i = 0; i < 46; i++) {
      c.globalAlpha = 0.18 + r() * 0.3;
      const x = r() * w, y = r() * h, a = 14 + r() * 26;
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + a, y - a * 0.6, x + a * 1.6, y + a * 0.6, x + a * 2.4, y); c.stroke();
    }
  }, 5, 3);
  stage.water = wt;
  const water = k.add(new T.PlaneGeometry(70, 34), new T.MeshStandardMaterial({ map: wt, color: 0xdffcff, roughness: 0.06, metalness: 0.1, emissive: 0x0f7f8f, emissiveIntensity: 0.3 }), 0, FLOOR + 0.27, -50);
  water.rotation.x = -Math.PI / 2;
  const chrome = k.std(0xd9dde0, { roughness: 0.2, metalness: 0.9 });
  for (const x of [30, 32.6]) k.cyl(0.14, 0.14, 4, chrome, x, FLOOR + 2, -33.5, 8);
  // loungers and an umbrella on the pool deck
  const white = k.std(0xf7f5f0, { roughness: 0.6 }), teak = k.std(0xffffff, { map: wood('#b98a5a', '#8a6038', '#d2a877', 71, 2, 2), roughness: 0.55 });
  for (const x of [-24, -13]) {
    k.box(5.4, 0.7, 12, white, x, FLOOR + 2.4, -25.5);
    const back = k.box(5.4, 0.7, 6, white, x, FLOOR + 4.3, -20.4); back.rotation.x = -0.75;
    for (const [a, b] of [[-2.2, -30.5], [2.2, -30.5], [-2.2, -22], [2.2, -22]]) k.box(0.4, 2.2, 0.4, teak, x + a, FLOOR + 1.1, b);
  }
  k.cyl(0.2, 0.2, 22, chrome, -18.5, FLOOR + 11, -19, 8);
  k.add(new T.ConeGeometry(10, 3.6, 10), k.std(0xd9623b, { roughness: 0.8 }), -18.5, FLOOR + 22.6, -19);
  // cedar fence, hedge, trees and palms
  const cedar = k.std(0xffffff, { map: wood('#a9764a', '#6f4a2a', '#c7935f', 81, 24, 1), roughness: 0.8 });
  k.box(300, 17, 0.8, cedar, 0, FLOOR + 8.5, -98);
  k.box(0.8, 17, 220, cedar, -128, FLOOR + 8.5, 0); k.box(0.8, 17, 220, cedar, 128, FLOOR + 8.5, 0);
  const hedge = k.std(0xffffff, { map: speckle('#3f7a3d', '#2f6230', '#5a9a4e', 23, 12000, 20, 2), roughness: 1 });
  k.box(250, 9, 7, hedge, 0, FLOOR + 4.5, -92);
  const rr = rng(29), leafA = k.std(0x3c7a3f, { roughness: 1 }), leafB = k.std(0x5a9a4e, { roughness: 1 }), bark = k.std(0x6a4a32, { roughness: 1 });
  for (let i = 0; i < 9; i++) {
    const x = -150 + i * 38 + rr() * 12, z = -116 - rr() * 30, s = 0.9 + rr() * 0.6;
    k.cyl(1.4 * s, 2 * s, 26 * s, bark, x, FLOOR + 13 * s, z, 8);
    k.sph(14 * s, i % 2 ? leafA : leafB, x, FLOOR + 32 * s, z); k.sph(10 * s, i % 2 ? leafB : leafA, x + 9 * s, FLOOR + 26 * s, z + 3); k.sph(9 * s, leafA, x - 9 * s, FLOOR + 27 * s, z - 2);
  }
  const frond = k.std(0x4c8f4a, { roughness: 0.9, side: T.DoubleSide });
  for (const [x, z, hh] of [[-56, -74, 40], [60, -70, 46], [-84, -28, 36], [88, -34, 42]]) {
    const tr = k.cyl(0.9, 1.5, hh, bark, x, FLOOR + hh / 2, z, 8); tr.rotation.z = x > 0 ? 0.05 : -0.05;
    for (let i = 0; i < 9; i++) {
      const f = k.add(new T.ConeGeometry(2.4, 20, 4), frond, x, FLOOR + hh, z);
      f.scale.z = 0.12; f.geometry.translate(0, 10, 0);
      f.rotation.order = 'YXZ'; f.rotation.y = (i / 9) * Math.PI * 2; f.rotation.x = 1.15 + (i % 3) * 0.22;
    }
  }
  // planters at the patio corners
  for (const x of [-21, 21]) { k.box(5, 5, 5, k.std(0x4b5357, { roughness: 0.7 }), x, FLOOR + 2.6, -17); k.sph(3.6, leafB, x, FLOOR + 7.6, -17); }
  k.table(teak);
}
