// © 2026–2027 Ondeck Ventures, LLC. All rights reserved.
// The ten level figures make an entrance: the coin spins, the crane flies in, the tiger prowls in, and so on.
// Everything is the owner's own artwork. Each picture is laid on a fine mesh and bent while it moves; some are
// split into parts (a bird and its branch) by an outline. At the end the mesh is exactly flat and the real
// picture takes over, so the figure at rest is always the untouched original.
//
// In a move, x and y are measured in figure heights from the picture's top left; outlines are in tenths of its
// width and height. p runs 0 to 1 over the entrance, s is seconds, W is the picture's width, and L and R are how far
// it has to start from its place to be just out of sight on the left or the right.

const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const span = (p, a, b) => clamp((p - a) / (b - a));
const out = q => 1 - (1 - q) ** 3, soft = q => q * q * (3 - 2 * q);
const back = (q, k = 1.5) => (q >= 1 ? 1 : 1 + (k + 1) * (q - 1) ** 3 + k * (q - 1) ** 2);
const turn = (x, y, cx, cy, a) => { const c = Math.cos(a), n = Math.sin(a); x -= cx; y -= cy; return [cx + x * c - y * n, cy + x * n + y * c]; };
const bounce = q => { const n = 7.5625, d = 2.75; if (q < 1 / d) return n * q * q; if (q < 2 / d) return n * (q -= 1.5 / d) * q + .75; if (q < 2.5 / d) return n * (q -= 2.25 / d) * q + .9375; return n * (q -= 2.625 / d) * q + .984375; };
// squash a wing toward the line it hangs from: f = 1 is the wing as drawn, below 0 it is on the down stroke
const flap = (x, y, ax, ay, bx, by, f) => { const dx = bx - ax, dy = by - ay, k = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), hx = ax + k * dx, hy = ay + k * dy; return [hx + (x - hx) * f, hy + (y - hy) * f]; };

const GOLD = [1, .74, .3], EMBER = [1, .42, .1], WATER = [.55, .95, .78], PINK = [1, .5, .6];

const MOVES = {
  coin: { secs: 2.3, parts(W) {
    const cx = .505 * W, stand = [[2.9, 7.6], [3.5, 7.6], [3.7, 8.1], [5, 8.25], [6.8, 7.9], [7.6, 7], [8.5, 7.2], [8.8, 10], [2.6, 10]];
    const th = p => (1 - out(span(p, .05, 1))) * TAU * 3.5 * (p < 1 ? 1 : 0), drop = p => (1 - bounce(span(p, 0, .42))) * -1.15;
    const disc = k => (x, y, p) => { const a = th(p), z = (x - cx) * Math.sin(a) + k * .055 * Math.cos(a), m = 1 / (1 + z * .35); return [cx + ((x - cx) * Math.cos(a) - k * .055 * Math.sin(a)) * m, .41 + (y - .41) * m + drop(p), 1]; };
    return [{ cut: stand, move: (x, y, p) => [x, y + (1 - out(span(p, 0, .2))) * .12, span(p, 0, .15)] },
      ...[1, .8, .6, .4, .2].map(k => ({ cut: stand, rest: true, tint: [.66, .45, .16], show: p => p < .97, move: disc(k) })), { cut: stand, rest: true, move: disc(0) }];
  }, dust: [{ at: .4, n: 26, x: .5, y: .8, c: GOLD, v: .5 }, { at: .86, n: 18, x: .5, y: .1, c: GOLD, v: .35 }] },

  bamboo: { secs: 1.9, parts(W) {
    const left = [[0, 0], [4.9, 0], [5.05, 5], [5.27, 10], [0, 10]];
    const shoot = (t0, hinge, nodes, side) => (x, y, p, s) => {
      const open = back(span(p, t0 + .38, t0 + .8), 2.2), h = hinge(y) * W;
      if ((x - h) * side > 0) { const n = nodes.reduce((a, b) => (Math.abs(b[1] - y) < Math.abs(a[1] - y) ? b : a)), nx = n[0] * W; x = nx + (x - nx) * open; y = n[1] + (y - n[1]) * (.35 + .65 * open); }
      const g = back(span(p, t0, t0 + .62), .9), sway = Math.sin(s * 7) * (1 - p) * .05 * (1 - y) ** 2;
      return [x + sway, y + (1 - g) * 1.02, 1];
    };
    return [{ cut: left, ground: .985, move: shoot(0, y => .262 + y * .045, [[.285, .385], [.31, .7]], -1) }, { cut: left, rest: true, ground: .965, move: shoot(.14, y => .695 + y * .03, [[.7, .305], [.72, .645]], 1) }];
  }, dust: [{ at: .02, n: 16, x: .5, y: .98, c: [.5, .9, .5], v: .35 }] },

  blossom: { secs: 1.9, parts(W) {
    const cx = .53 * W, cy = .405, green = [[[0, 4.5], [1.2, 3.25], [2.12, 3.4], [2.32, 4.15], [2.5, 4.45], [2.25, 4.75], [2.15, 5.2], [1.2, 5.2]], [[7.55, 3.7], [8.6, 3.4], [10, 4.5], [9.6, 5.3], [8.86, 5.3], [8.72, 4.5], [8.25, 3.92], [7.6, 3.82]],
      [[2.6, 7.3], [3.2, 7.0], [4.1, 6.85], [4.42, 6.7], [4.5, 7.3], [4.95, 7.8], [5.9, 7.98], [6.6, 7.6], [6.85, 7.3], [7.2, 7.2], [7.8, 6.6], [8.9, 6.7], [8.9, 8.6], [7, 8.6], [6.6, 10], [2.6, 10]]];
    return [{ cut: green, move: (x, y, p) => { if (y < .58) { const g = back(span(p, .5, .92), 1.4); return [cx + (x - cx) * g, cy + (y - cy) * g, span(p, .5, .56)]; } const g = back(span(p, 0, .5), 1.2); return [cx + (x - cx) * g, .98 - (.98 - y) * g, span(p, 0, .1)]; } },
      { cut: green, rest: true, move: (x, y, p) => { const r = Math.hypot(x - cx, y - cy), o = Math.max(.02, back(span(p, .24 + r * .5, .74 + r * .5), 1.3)), rise = 1 - back(span(p, 0, .5), 1.2); const [a, b] = turn(x, y, cx, cy, (1 - o) * (-1.6 - r * 3)); return [cx + (a - cx) * o, cy + (b - cy) * o + rise * .57, span(p, .1, .2)]; } }];
  }, dust: [{ at: .62, n: 34, x: .53, y: .4, c: PINK, v: .6 }] },

  sparrow: { secs: 2.1, parts(W, L, R) {
    const branch = [[0, 5.5], [1, 5.6], [1.45, 6.9], [1.75, 7], [1.75, 7.9], [2.2, 8.15], [2.95, 7.9], [2.95, 7.3], [3.95, 7.45], [3.85, 8.1], [4.4, 8.65], [5.1, 8.45], [5.1, 7.7], [6.7, 7.05], [7.35, 7.5], [7.3, 8.2], [7, 10], [0, 10]];
    const wing = [[4, 2.7], [4.9, 2.35], [6.2, 2.95], [7.2, 4.1], [8.5, 5.9], [7, 5.85], [5.5, 5.25], [4.2, 3.9]];
    const dip = p => { const q = span(p, .74, 1); return Math.sin(q * TAU * 1.5) * (1 - q) * .05; };
    const fly = (x, y, p, s) => {
      const q = span(p, 0, .76), e = soft(q), land = span(p, .76, .96), air = 1 - e;
      const sq = 1 - Math.sin(land * Math.PI) * .09; y = .8 - (.8 - y) * sq; x = .45 * W + (x - .45 * W) * (2 - sq);
      const size = .55 + .45 * out(q); x = .45 * W + (x - .45 * W) * size; y = .8 - (.8 - y) * size;
      [x, y] = turn(x, y, .45 * W, .5, air * .35 + Math.sin(s * 9) * .05 * air + dip(p));
      return [x + air * R, y - air * .55 - Math.abs(Math.sin(q * Math.PI * 3)) * .2 * air, 1];
    };
    return [{ cut: branch, patch: [[3.05, 7.05, .8, 1, 1.72, 6.95], [3.05, 7.05, .8, 1, 2.3, 6.98], [3.05, 7.05, .8, 1, 3.8, 7.25], [3.05, 7.05, .8, 1, 4.45, 7.42]], move: (x, y, p) => { const g = out(span(p, 0, .25)), [a, b] = turn(x, y, .56 * W, .98, dip(p)); return [a, b + (1 - g) * .1, g]; } },
      { cut: branch, rest: true, move: fly },
      { cut: wing, show: p => p < .8, move: (x, y, p, s) => { const k = span(p, .7, .79), f = Math.cos(s * 46) * (1 - k) + k; [x, y] = flap(x, y, .4 * W, .3, .62 * W, .29, f * 1.25 - .25 * k); return fly(x, y, p, s); } }];
  }, dust: [] },

  crane: { secs: 2.6, parts(W, L, R) {
    const rock = [[2.6, 10], [2.6, 9], [3.7, 8.2], [3.7, 6.75], [6.35, 6.85], [6.5, 7.7], [6.9, 8.1], [7.7, 9.5], [7.2, 10]];
    const far = [[.8, 0], [3.2, 0], [5.1, 2.4], [5.42, 3.95], [5, 4.75], [3.35, 5], [2.8, 3.6], [2.72, 2.84], [2.3, 2.76], [1.3, 1.3]];
    const near = [[4, 5.2], [5.15, 4.3], [5.65, 2.9], [7.4, 1.6], [8.6, 0], [10, 0], [10, 3], [8.3, 5.2], [7.4, 5.3], [6.6, 5.85], [5.8, 5.9], [5, 5.5]];
    const beat = (p, s, lag) => { const k = soft(span(p, .72, .95)); return (.3 + .7 * Math.cos(s * 11 - lag)) * (1 - k) + k; };
    const fly = (x, y, p, s) => {
      const q = span(p, 0, .86), e = soft(q), air = 1 - e, size = .42 + .58 * out(q);
      x = .5 * W + (x - .5 * W) * size; y = .6 + (y - .6) * size;
      [x, y] = turn(x, y, .5 * W, .6, air * -.22 + Math.sin(q * Math.PI) * .1);
      return [x + air * R, y - Math.sin(air * 1.5) * .75 + Math.sin(s * 11 + .8) * .035 * air, 1];
    };
    return [{ cut: rock, move: (x, y, p) => { const g = out(span(p, 0, .25)); return [x, y + (1 - g) * .12, g]; } },
      { cut: far, move: (x, y, p, s) => fly(...flap(x, y, .33 * W, .5, .52 * W, .47, beat(p, s, .35)), p, s) },
      { cut: [rock, far, near], rest: true, move: fly },
      { cut: near, move: (x, y, p, s) => fly(...flap(x, y, .4 * W, .52, .74 * W, .55, beat(p, s, 0)), p, s) }];
  }, dust: [] },

  peacock: { secs: 2.7, parts(W, L, R) {
    const body = [[7.2, 2.35], [8.75, 2.2], [8.85, 3.1], [9.55, 3.8], [9.4, 4.15], [8.8, 4], [9, 5.2], [9.45, 6.2], [9.15, 7.1], [8, 7.75], [9.6, 8.1], [9.7, 9.1], [6, 10], [4.5, 10], [4.6, 9.1], [6.2, 8.8], [6, 7.9], [4.8, 7.85], [4.7, 7], [5.3, 6], [5.1, 4.6], [6, 4.1], [7.2, 4.9], [7.7, 5.2], [7.7, 3.4]];
    const hx = .66 * W, hy = .62, a0 = 2.45;
    const walk = (x, y, p, s) => { const e = 1 - out(span(p, 0, .52)), step = s * 12; return [x - e * L + Math.sin(step + y * 3) * .018 * Math.min(1, e * 4), y - Math.abs(Math.sin(step)) * .035 * Math.min(1, e * 4), 1]; };
    return [{ cut: body, rest: true, move: (x, y, p, s) => {
        const o = .05 + .95 * back(span(p, .42, .88), 1.1); let a = Math.atan2(y - hy, x - hx); if (a < 1.2) a += TAU; const r = Math.hypot(x - hx, y - hy);
        if (a > a0) { a = a0 + (a - a0) * o; a += Math.sin(s * 22 + r * 9) * .012 * (1 - span(p, .8, 1)) * span(p, .42, .5); }
        return walk(hx + Math.cos(a) * r, hy + Math.sin(a) * r, p, s);
      } }, { cut: body, move: walk }];
  }, dust: [{ at: .74, n: 40, x: .5, y: .35, c: [.4, .95, .85], v: .7 }, { at: .78, n: 20, x: .5, y: .3, c: GOLD, v: .6 }] },

  tiger: { secs: 2.9, parts(W, L, R) {
    const rock = [[.6, 8.62], [2.2, 8.57], [2.6, 8.92], [4.4, 8.87], [4.6, 8.45], [5.6, 8.5], [6.1, 9.1], [6.6, 9.35], [8.4, 9.3], [8.5, 8.6], [10, 8.7], [10, 10], [.6, 10]];
    return [{ cut: rock, move: (x, y, p) => { const g = out(span(p, 0, .25)); return [x, y + (1 - g) * .1, g]; } },
      { cut: rock, rest: true, move: (x, y, p, s) => {
        const q = span(p, 0, .84), walk = 1 - soft(q), on = Math.min(1, walk * 5), ph = s * 6.2, u = x / W;
        const tail = clamp((.26 - u) / .16) * clamp((.9 - y) / .25) * clamp((y - .36) / .1);          // the tail swings on its own
        const head = clamp((.5 - u) / .3) * clamp((.42 - y) / .15), low = 1 - .17 * on;              // stalks low, then rises
        const pounce = Math.sin(span(p, .84, 1) * Math.PI);
        let Y = .92 - (.92 - y) * low, X = x + (1 - y) * .16 * on * -1;
        Y += Math.sin(ph + u * 4.2) * .026 * on * (1 - y * .5) + head * (Math.sin(ph * 1.0 + 2.2) * .022 * on - pounce * .03);
        X += Math.sin(ph + y * 6) * .03 * on * (.3 + y) - head * pounce * .045 + tail * Math.sin(s * 5) * .07 * (1 - span(p, .8, 1));
        return [X + (walk + Math.sin(ph * 2) * .012 * on) * R, Y, 1];
      } }];
  }, dust: [] },

  'white-dragon': { secs: 2.6, parts(W, L, R) { return [{ move: (x, y, p, s) => {
    const e = out(span(p, 0, .96)), a = 1 - e, w = Math.min(1, a * 2.4); [x, y] = turn(x, y, .5 * W, .5, a * -.9);
    return [x + Math.sin(y * 8 - s * 9) * .11 * w - a * (L + .2), y + Math.cos(x * 7 - s * 8) * .07 * w - Math.sin(a * 2) * .7, span(p, 0, .12)];
  } }]; }, dust: [{ at: .05, n: 50, x: .4, y: .85, c: [.8, .86, .84], v: .25, big: 5, life: 2.2 }] },

  'red-dragon': { secs: 2.4, parts(W, L, R) { return [{ move: (x, y, p, s) => {
    const e = out(span(p, 0, .94)), a = 1 - e, w = Math.min(1, a * 2.6), hit = Math.sin(span(p, .7, 1) * Math.PI) * .05; x = .5 * W + (x - .5 * W) * (1 + hit); y = .95 - (.95 - y) * (1 + hit);
    return [x + Math.sin(y * 9 - s * 11) * .12 * w - a * (L + .2), y + Math.sin(x * 6 + s * 10) * .08 * w + a * .18, span(p, 0, .08)];
  } }]; }, dust: [{ at: .12, n: 60, x: .5, y: .9, c: EMBER, v: .5, up: 1, life: 1.9 }, { at: .6, n: 40, x: .7, y: .7, c: EMBER, v: .6, up: 1, life: 1.5 }] },

  'jade-dragon': { secs: 2.9, parts(W) {
    const sea = [[.6, 8.05], [1.8, 7.85], [2.6, 8.7], [3.6, 8.5], [4.6, 8.9], [6.5, 9.1], [7.4, 9], [9.1, 8.9], [9.1, 10], [.6, 10]];
    const swell = (x, s, p) => Math.sin(x * 11 + s * 6) * .022 * (1 - span(p, .6, 1));
    return [{ cut: sea, rest: true, ground: .93, move: (x, y, p, s) => {
        const e = back(span(p, .12, .88), .7), a = 1 - e, w = clamp(a * 2.2); const tw = Math.sin(y * 7 - s * 7) * .1 * w;
        return [.47 * W + (x - .47 * W) * (1 - .12 * w) + tw, y + a * 1.0, 1];
      } }, { cut: sea, move: (x, y, p, s) => { const g = back(span(p, 0, .3), 1.6); return [.47 * W + (x - .47 * W) * (.5 + .5 * g), 1 - (1 - y) * g + swell(x, s, p) * (y < .97 ? 1 : 0), span(p, 0, .08)]; } }];
  }, dust: [{ at: .12, n: 50, x: .5, y: .86, c: WATER, v: .9, fall: 1, life: 1.3 }, { at: .4, n: 26, x: .5, y: .86, c: WATER, v: .7, fall: 1, life: 1.1 }, { at: .84, n: 46, x: .11, y: .39, c: GOLD, v: .5, life: 1.2 }] },
};

const VS = 'attribute vec2 p;attribute vec3 q;uniform vec4 v;varying vec3 u;varying float y;void main(){y=p.y;u=q;gl_Position=vec4(p.x*v.x+v.z,p.y*v.y+v.w,0.,1.);}';
const FS = 'precision mediump float;uniform sampler2D t;uniform vec4 k;uniform float g;varying vec3 u;varying float y;void main(){if(y>g)discard;vec4 c=texture2D(t,u.xy);gl_FragColor=mix(c,vec4(k.rgb*c.a,c.a),k.a)*u.z;}';
const PV = 'attribute vec2 p;attribute vec4 q;uniform vec4 v;uniform float z;varying vec4 c;void main(){c=q;gl_Position=vec4(p.x*v.x+v.z,p.y*v.y+v.w,0.,1.);gl_PointSize=z;}';
const PF = 'precision mediump float;varying vec4 c;void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),2.)*c.a;gl_FragColor=vec4(c.rgb*a,0.);}';

export function makeEntrances(section, img) {
  const cv = document.createElement('canvas'); cv.className = 'lvfx'; cv.setAttribute('aria-hidden', 'true'); cv.hidden = true;
  const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true }); if (!gl) return null;
  section.append(cv);
  const prog = (v, f) => { const p = gl.createProgram(); for (const [k, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); } gl.linkProgram(p); return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null; };
  const A = prog(VS, FS), B = prog(PV, PF); if (!A || !B) { cv.remove(); return null; }
  const at = (p, n) => gl.getAttribLocation(p, n), un = (p, n) => gl.getUniformLocation(p, n);
  const NX = 34, NY = 46, N = (NX + 1) * (NY + 1), pos = new Float32Array(N * 5), idx = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const vb = gl.createBuffer(), ib = gl.createBuffer(), pb = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let run = 0, lost = false, texs = []; cv.addEventListener('webglcontextlost', () => { lost = true; stop(); });

  // one part of the picture: inside the outline, or everything but
  const part = (pic, cut, rest, patch) => {
    const c = document.createElement('canvas'); c.width = pic.naturalWidth; c.height = pic.naturalHeight; const x = c.getContext('2d'); x.drawImage(pic, 0, 0);
    const X = c.width / 10, Y = c.height / 10;
    if (cut) { x.globalCompositeOperation = rest ? 'destination-out' : 'destination-in'; x.beginPath(); for (const poly of Array.isArray(cut[0][0]) ? cut : [cut]) { poly.forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a * X, b * Y)); x.closePath(); } x.fill(); }
    // where a bird's feet will land, the bare branch is carried across from beside them
    if (patch) { x.globalCompositeOperation = 'destination-over'; for (const [a, b, w, h, u, v] of patch) x.drawImage(pic, a * X, b * Y, w * X, h * Y, u * X, v * Y, w * X + 1, h * Y); }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    texs.push(t); return t;
  };
  function stop() { run++; cv.hidden = true; img.style.visibility = ''; if (!lost) texs.forEach(t => gl.deleteTexture(t)); texs = []; }

  // name: a key of MOVES; done runs when the figure has settled. hold freezes it at a moment (used in testing).
  async function play(name, done, hold) {
    stop(); const M = MOVES[name], me = run; if (!M || lost) { done && done(); return; }
    img.style.visibility = 'hidden';
    try { await img.decode(); } catch (e) { /* shown as it is */ }
    if (me !== run) return;
    const r = img.getBoundingClientRect(), b = section.getBoundingClientRect(), h = r.height, W = r.width / h; if (!h || !img.naturalWidth) { stop(); done && done(); return; }
    const top = Math.round(r.top - b.top - h * .95), ch = Math.round(h * 2.1), cw = Math.round(b.width), dpr = Math.min(devicePixelRatio || 1, 2);
    cv.style.cssText = `left:0;top:${top}px;width:${cw}px;height:${ch}px`; cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); gl.viewport(0, 0, cv.width, cv.height);
    const view = [2 * h / cw, -2 * h / ch, 2 * (r.left - b.left) / cw - 1, 1 - 2 * (r.top - b.top - top) / ch];
    const made = new Map(), parts = M.parts(W, (r.left - b.left) / h + W, (b.right - r.right) / h + W).map(q => { const k = JSON.stringify([q.cut || 0, !!q.rest]); if (!made.has(k)) made.set(k, part(img, q.cut, q.rest, q.patch)); return { ...q, tex: made.get(k) }; });
    const bits = [], fired = new Set(); let t0 = 0, last = 0; cv.hidden = false;
    const draw = now => {
      if (me !== run) return; if (!t0) t0 = last = now;
      const s = hold != null ? hold * M.secs : (now - t0) / 1000, p = clamp(s / M.secs), dt = Math.min(.05, (now - last) / 1000); last = now;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(A); gl.uniform4f(un(A, 'v'), ...view); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const pa = at(A, 'p'), qa = at(A, 'q');
      for (const q of parts) {
        if (q.show && !q.show(p)) continue;
        for (let j = 0, k = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const u = i / NX, v = j / NY, o = p < 1 ? q.move(u * W, v, p, s) : [u * W, v, 1]; pos[k++] = o[0]; pos[k++] = o[1]; pos[k++] = u; pos[k++] = v; pos[k++] = o[2] ?? 1; }
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(pa); gl.vertexAttribPointer(pa, 2, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(qa); gl.vertexAttribPointer(qa, 3, gl.FLOAT, false, 20, 8);
        gl.bindTexture(gl.TEXTURE_2D, q.tex); gl.uniform4f(un(A, 'k'), ...(q.tint || [0, 0, 0]), q.tint ? 1 : 0); gl.uniform1f(un(A, 'g'), q.ground && p < 1 ? q.ground : 99);
        gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      }
      // dust, embers and spray
      for (const d of M.dust) if (p >= d.at && !fired.has(d)) { fired.add(d); for (let i = 0; i < d.n; i++) { const a = Math.random() * TAU, v = d.v * (.3 + Math.random()); bits.push({ x: d.x * W + (Math.random() - .5) * .3, y: d.y + (Math.random() - .5) * .06, vx: Math.cos(a) * v, vy: d.up ? -Math.random() * v - .15 : d.fall ? -Math.random() * v * 1.3 - .2 : Math.sin(a) * v, g: d.fall ? 2.2 : 0, c: d.c, l: 0, m: (d.life || 1.1) * (.5 + Math.random() * .6), z: d.big ? .045 : 1 }); } }
      for (let i = bits.length; i--;) { const o = bits[i]; o.l += dt; if (o.l > o.m) { bits.splice(i, 1); continue; } o.vy += o.g * dt; o.vx *= 1 - dt * 1.4; if (!o.g) o.vy *= 1 - dt * 1.2; o.x += o.vx * dt; o.y += o.vy * dt; }
      if (bits.length) {
        const a = new Float32Array(bits.length * 6); bits.forEach((o, i) => a.set([o.x, o.y, ...o.c, Math.sin(Math.PI * Math.min(1, .12 + o.l / o.m)) * o.z], i * 6));
        gl.useProgram(B); gl.uniform4f(un(B, 'v'), ...view); gl.uniform1f(un(B, 'z'), h * dpr * (M.dust[0].big ? .2 : .034)); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW);
        const x = at(B, 'p'), y = at(B, 'q'); gl.enableVertexAttribArray(x); gl.vertexAttribPointer(x, 2, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(y); gl.vertexAttribPointer(y, 4, gl.FLOAT, false, 24, 8); gl.drawArrays(gl.POINTS, 0, bits.length);
      }
      if (p >= 1 && !draw.told) { draw.told = true; done && done(); }
      if (p >= 1 && !bits.length) { img.style.filter = 'none'; stop(); void img.offsetWidth; img.style.filter = ''; return; }   // the soft shadow fades in under the real picture
      if (hold == null) requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }
  return { play, stop };
}
