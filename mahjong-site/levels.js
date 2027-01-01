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

const damp = (q, n) => (q <= 0 || q >= 1 ? 0 : Math.sin(q * TAU * n) * (1 - q) ** 2), lerp = (a, b, k) => a + (b - a) * k, mid = (v, a, b) => soft(clamp((v - a) / (b - a)));

// A line through points, measured off evenly: where it is, and which way it heads (towards its first point), all along.
function line(pts, N = 150) {
  const raw = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < 24; k++) { const t = k / 24, f = n => .5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3); raw.push([f(0), f(1)]); } }
  raw.push(pts[pts.length - 1]); const d = [0]; for (let i = 1; i < raw.length; i++) d.push(d[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const len = d[d.length - 1], X = [], Y = [], T = []; for (let i = 0, k = 1; i <= N; i++) { const t = len * i / N; while (k < d.length - 1 && d[k] < t) k++; const q = (t - d[k - 1]) / (d[k] - d[k - 1] || 1); X.push(lerp(raw[k - 1][0], raw[k][0], q)); Y.push(lerp(raw[k - 1][1], raw[k][1], q)); }
  for (let i = 0; i <= N; i++) { const a = Math.min(N, i + 1), b = Math.max(0, i - 1); let t = Math.atan2(Y[b] - Y[a], X[b] - X[a]); if (i) { while (t - T[i - 1] > Math.PI) t -= TAU; while (t - T[i - 1] < -Math.PI) t += TAU; } T.push(t); }
  return { X, Y, T, N, len, near(x, y, a = 0, b = N) { let best = 1e9, at = a; for (let i = Math.ceil(a); i <= b; i++) { const e = (X[i] - x) ** 2 + (Y[i] - y) ** 2; if (e < best) { best = e; at = i; } } return at; } };
}
const val = (A, i) => { const k = Math.min(A.length - 2, Math.max(0, Math.floor(i))); return lerp(A[k], A[k + 1], i - k); };
// carry a point of the picture along with the bit of spine it belongs to: it only ever turns, so nothing stretches or ripples
const ride = (x, y, i, S, D) => { const c = val(S.X, i), e = val(S.Y, i), a = val(D.T, i) - val(S.T, i), k = D.size, n = Math.sin(a) * k, m = Math.cos(a) * k; x -= c; y -= e; return [val(D.X, i) + x * m - y * n, val(D.Y, i) + x * n + y * m, D.a ?? 1]; };

// A dragon on a real spine. Its head flies a path; the body follows the very track the head took, then gathers itself,
// neck first and tail last, into the coils it was drawn in, rears back, and roars.
function dragon({ W, body, path, hide, hold, coil = [.5, .8], from = .5 }) {
  const S = line(body.map(([x, y]) => [x * W / 10, y / 10])), F = line(path.concat([[S.X[0] - .1, S.Y[0]], [S.X[0], S.Y[0]]]), 240); F.T = F.T.map(t => t + Math.PI); const turnEnd = Math.round((F.T[F.N] - S.T[0]) / TAU) * TAU; F.T = F.T.map(t => t - turnEnd);
  const ds = S.len / S.N, H = hide ? [S.near(hide[0][0] * W / 10, hide[0][1] / 10), S.near(hide[1][0] * W / 10, hide[1][1] / 10, S.N / 2)] : [1e9, 0], anchor = S.near(hold[0] * W / 10, hold[1] / 10);
  const frame = p => {
    const e = out(span(p, 0, .66)) * F.len, size = lerp(from, 1, mid(p, .05, .68)), X = [], Y = [], T = []; let x = val(F.X, e / F.len * F.N), y = val(F.Y, e / F.len * F.N), gone = 0;
    const rear = span(p, .76, .97), nod = Math.sin(rear * Math.PI * 2) * (1 - rear) * .34;
    for (let i = 0; i <= S.N; i++) {
      const f = i / S.N, m = back(span(p, coil[0] + f * .14, coil[1] + f * .17), .55), d = (e - gone) / F.len * F.N;
      const t = lerp(val(F.T, Math.max(0, d)), S.T[i], m) + nod * (1 - mid(i, 0, anchor)); X.push(x); Y.push(y); T.push(t);
      const step = ds * size * (i > H[0] && i < H[1] ? mid(p, .7, .86) : 1); gone += step; const u = lerp(t, S.T[i], m > .999 ? 1 : 0); x -= Math.cos(u) * step; y -= Math.sin(u) * step;
    }
    // at the end the chest is held where it was drawn, so only the neck and head move in the roar
    const g = mid(p, coil[0] + .06, .8), gx = (S.X[anchor] - X[anchor]) * g, gy = (S.Y[anchor] - Y[anchor]) * g, done = mid(p, .89, .955);
    for (let i = 0; i <= S.N; i++) { X[i] = lerp(X[i] + gx, S.X[i], done); Y[i] = lerp(Y[i] + gy, S.Y[i], done); T[i] = lerp(T[i], S.T[i], done); }
    return { X, Y, T, size };
  };
  const on = (x, y) => S.near(x * W / 10, y / 10);
  // one stretch of the body: points belong to the nearest bit of spine between a and b; a limb keeps to the joint it grows from
  const piece = (cut, a, b, limbs = [], more = {}) => ({ cut, frame, ...more, bind: (x, y) => { let i = S.near(x, y, a, b); for (const [at, w] of limbs) i = lerp(i, at, w(x / W * 10, y * 10)); return i; }, move: (x, y, p, s, i, D) => ride(x, y, i, S, D) });
  // in its final pose the whole, uncut picture comes up over the pieces
  const whole = { show: p => p > .95, move: (x, y, p) => [x, y, span(p, .955, .995)] };
  return { S, on, piece, whole };
}
// clouds gather under it, each from a wisp
const puff = (cut, cx, cy, t0, dx) => ({ cut, move: (x, y, p) => { const g = back(span(p, t0, t0 + .22), .8), k = .45 + .55 * g; return [cx + (x - cx) * k + (1 - g) * dx, cy + (y - cy) * k, span(p, t0, t0 + .14)]; } });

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

  // three quick beats, a tuck, three more; wings thrown up to brake, feet down, the branch gives, wings fold, a look round
  sparrow: { secs: 3, parts(W, L, R) {
    const branch = [[0, 5.5], [1, 5.6], [1.45, 6.9], [1.75, 7], [1.75, 7.9], [2.2, 8.15], [2.95, 7.9], [2.95, 7.3], [3.95, 7.45], [3.85, 8.1], [4.4, 8.65], [5.1, 8.45], [5.1, 7.7], [6.7, 7.05], [7.35, 7.5], [7.3, 8.2], [7, 10], [0, 10]];
    const wing = [[4.15, 2.62], [4.95, 2.42], [6, 3], [6.9, 3.6], [7.5, 4.3], [8.45, 5.78], [7.3, 5.82], [5.8, 5.32], [4.6, 4.5], [3.98, 3.5]];
    const sx = .47 * W, sy = .315, LAND = .6, dip = p => damp(span(p, LAND, .95), 2) * .075;
    const air = p => span(p, 0, LAND);
    const open = p => p > LAND ? 1 - mid(p, .66, .78) : 1 - .8 * (mid(air(p), .36, .42) - mid(air(p), .54, .6));
    const beat = (p, s, lag) => { const brake = mid(air(p), .84, .95); return lerp(.25 + 1.05 * Math.cos(s * 25 - lag), 1.15, brake); };
    const fly = (x, y, p) => {
      const q = air(p), e = 1 - (1 - q) ** 2.5, far = 1 - e, size = lerp(.5, 1, out(q)), land = span(p, LAND, LAND + .16), sq = 1 - damp(land, .5) * .22;
      x = .42 * W + (x - .42 * W) * size * (2 - sq); y = .76 + (y - .76) * size * sq;
      const bound = Math.sin(q * TAU * 1.9 + .5) * .11 * (1 - mid(q, .7, .95));
      [x, y] = turn(x, y, .42 * W, .6, -far * .12 + bound * 1.4 + .42 * mid(q, .74, .92) * (1 - mid(p, LAND - .02, LAND + .08)));
      if (p > LAND) [x, y] = turn(x, y, .56 * W, .98, dip(p));
      return [x + far * R, y - far * .5 - bound - Math.sin(q * Math.PI) * .16, 1];
    };
    const look = p => .13 * (mid(p, .8, .825) - mid(p, .88, .9)) - .09 * (mid(p, .88, .9) - mid(p, .95, .975));
    const bird = (x, y, p) => {
      const q = air(p), legs = lerp(.3, 1, mid(q, .72, .92)); if (y > .64) { const k = clamp((y - .64) / .04) * clamp((.68 - x / W) / .06); y = lerp(y, .64 + (y - .64) * legs, k); }
      const tail = mid(x / W, .69, .78) * mid(y, .56, .62); [x, y] = turn(x, y, .72 * W, .6, tail * (-.3 * mid(q, .7, .9) * (1 - mid(p, LAND, .68)) - damp(span(p, .72, .9), 2) * .28));
      const head = mid(.44 - y, .06, .2) * mid(.62 - x / W, .1, .22); [x, y] = turn(x, y, .36 * W, .3, head * look(p));
      return fly(x, y, p);
    };
    const spread = (lag, ox, oy) => (x, y, p, s) => {
      const o = open(p), f = lerp(1, beat(p, s, lag), o), k = 1 + .3 * o; x = sx + (x - sx) * k; y = sy + (y - sy) * k; [x, y] = turn(x, y, sx, sy, -1.5 * o);
      [x, y] = flap(x, y, sx, sy, sx + .8, sy + .5, f); return fly(x + ox * o, y + oy * o, p);
    };
    return [{ cut: branch, patch: [[3.05, 7.05, .8, 1, 1.72, 6.95], [3.05, 7.05, .8, 1, 2.3, 6.98], [3.05, 7.05, .8, 1, 3.8, 7.25], [3.05, 7.05, .8, 1, 4.45, 7.42]], move: (x, y, p) => { const g = out(span(p, 0, .2)), [a, b] = turn(x, y, .56 * W, .98, dip(p)); return [a, b + (1 - g) * .1, g]; } },
      { cut: wing, tint: [.2, .12, .05, .38], show: p => p < .77, move: spread(.35, -.05, -.035) },
      { cut: branch, rest: true, over: [[2.6, 4.5, 1.9, 1.1], [3.8, 2.2, 4.9, 3.9], wing], move: bird },
      { cut: wing, move: spread(0, 0, 0) }];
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

  // glides in with the train closed behind it, lands, bows, and then the fan opens feather over feather and shivers
  peacock: { secs: 3.6, parts(W, L, R) {
    const body = [[7.26, 2.92], [7.34, 2.66], [7.62, 2.42], [8.05, 2.33], [8.58, 2.42], [8.6, 2.6], [8.36, 3.08], [8.72, 3.2], [8.95, 3.5], [9.4, 3.78], [9.36, 4.08], [8.75, 3.95], [8.42, 4.2], [8.62, 4.7], [8.95, 5.35], [9.45, 6.2], [9.15, 7.1], [8, 7.75], [8.05, 8.6], [8.45, 9.3], [7.5, 9.45], [6.9, 9.65], [6.4, 9.65], [6.3, 9], [6.22, 8.5], [4.72, 8.6], [4.5, 8.3], [4.74, 7.85], [4.7, 7], [5.3, 6], [5.1, 4.6], [6, 4.1], [7.2, 4.9], [7.72, 5.2], [7.72, 4.5], [7.56, 4], [7.62, 3.35], [7.72, 3.1]];
    const branch = [[[4.4, 9.1], [6.25, 9.05], [6.4, 9.65], [6.1, 10], [4.4, 10]], [[8.1, 8.6], [8.5, 8.1], [9.8, 8.1], [9.8, 9.25], [8.45, 9.3]]];
    const wing = [[5.9, 5.75], [7.4, 5.7], [7.55, 6.3], [7.3, 7], [6.2, 7.65], [4.8, 7.85], [4.75, 7.1]];
    const hx = .62 * W, hy = .51, LAND = .36, DEG = Math.PI / 180, tips = [150, 169, 190, 209, 227, 245, 262, 277, 292, 310, 332, 358], edge = i => i < 0 ? 142 : i > 10 ? 374 : (tips[i] + tips[i + 1]) / 2;
    const wedge = (a, b) => { const o = [[6.2, 5.1]]; for (let i = 0; i <= 6; i++) { const t = lerp(a, b, i / 6) * DEG; o.push([(hx + Math.cos(t) * 1.3) / W * 10, (hy + Math.sin(t) * 1.3) * 10]); } return o; };
    const fly = (x, y, p) => {
      const q = span(p, 0, LAND), e = 1 - (1 - q) ** 1.6, far = 1 - e, size = lerp(.5, 1, out(q)), sq = 1 - damp(span(p, LAND, LAND + .14), .5) * .2;
      x = .7 * W + (x - .7 * W) * size * (2 - sq); y = .93 + (y - .93) * size * sq; [x, y] = turn(x, y, .7 * W, .7, far * .16 - .24 * Math.sin(mid(q, .55, 1) * Math.PI));
      return [x - far * L, y - far * .75 - Math.sin(q * Math.PI) * .12 + damp(span(p, LAND, LAND + .2), 1) * .03, 1];
    };
    const bow = p => .3 * mid(p, LAND + .03, .46) * (1 - back(span(p, .5, .66), 2.2)) - .1 * (1 - mid(p, LAND - .1, LAND));
    const walk = (x, y, p) => { const n = mid(x / W, .7, .78) * mid(.58 - y, .02, .2); [x, y] = turn(x, y, .79 * W, .52, n * bow(p)); return fly(x, y, p); };
    const closed = p => lerp(176, 143, mid(p, LAND - .06, LAND + .1)), shiver = p => mid(p, .74, .8) * (1 - mid(p, .9, .985));
    const feather = i => (x, y, p, s) => {
      const t = (11 - i) / 11, o = back(span(p, .5 + t * .03, .76 + t * .035), 1), a = (closed(p) + i * .7 - tips[i]) * DEG * (1 - o) + Math.sin(s * 34 + i * 2.1) * .016 * shiver(p), k = lerp(.86, 1, o);
      [x, y] = turn(hx + (x - hx) * k, hy + (y - hy) * k, hx, hy, a); return fly(x, y, p);
    };
    const train = (x, y, p) => { const a = (closed(p) - 143) * DEG + damp(span(p, LAND, LAND + .22), 1) * .12; [x, y] = turn(x, y, hx, hy, a); return fly(x, y, p); };
    return [{ cut: branch, patch: Array.from({ length: 24 }, (_, i) => [8.5 + (i % 9) * .1, 8.86, .1, .24, 6 + i * .1, 9.33 - i * .0165]), move: (x, y, p) => { const g = out(span(p, 0, .15)); return [x, y + (1 - g) * .08 + damp(span(p, LAND, LAND + .2), 1) * .03, g]; } },
      ...tips.map((t, i) => ({ cut: wedge(edge(i - 1) - .3, edge(i) + .3), minus: branch, over: [[1.2, 2.6, 3.4, 3.6], [5, 2.2, 4.6, 5.6], body], move: feather(i) })).reverse(),
      { cut: wedge(98, 142), minus: [body, ...branch], move: train }, { cut: body, move: walk },
      { cut: wing, show: p => p < LAND + .04, move: (x, y, p, s) => { const o = 1 - mid(p, LAND - .04, LAND + .04), f = lerp(1, -.55 + 1.15 * Math.cos(s * 15), o), k = 1 + .75 * o; x = .7 * W + (x - .7 * W) * k; y = .585 + (y - .585) * k; return fly(...flap(x, y, .7 * W, .585, .2 * W, .6, f), p); } }];
  }, dust: [{ at: .74, n: 44, x: .5, y: .3, c: [.4, .95, .85], v: .8 }, { at: .78, n: 24, x: .5, y: .25, c: GOLD, v: .7 }] },

  // drawn from behind, so it leaps in past you: huge and close, over and away, down on the rock with its whole weight,
  // the tail whipping round after it; then the head comes up and the jaws open
  tiger: { secs: 3.1, parts(W, L, R) {
    const rock = [[.6, 8.62], [2.2, 8.57], [2.6, 8.92], [4.4, 8.87], [4.6, 8.45], [5.6, 8.5], [6.1, 9.1], [6.6, 9.35], [8.4, 9.3], [8.5, 8.6], [10, 8.7], [10, 10], [.6, 10]];
    const tail = [[0, 3.8], [2.4, 3.8], [2.45, 7], [2.5, 7.87], [2.9, 7.87], [2.9, 8.62], [0, 8.62]], LAND = .4;
    const S = line([[5.2, 6.9], [4.6, 7.7], [3.6, 8.12], [2.5, 8.2], [1.4, 7.95], [.7, 7.3], [.6, 6.6], [.95, 5.8], [1.5, 5.1], [1.6, 4.5], [.9, 4.2]].map(([x, y]) => [x * W / 10, y / 10])), root = S.near(.3 * W, .82);
    const frame = p => {
      const X = [], Y = [], T = []; for (let i = 0; i <= S.N; i++) { if (i <= root) { X.push(S.X[i]); Y.push(S.Y[i]); T.push(S.T[i]); continue; }
        const f = (i - root) / (S.N - root), q = span(p, LAND - .04 + f * .07, .84 + f * .1), curl = lerp(.3 - .25 * f, 1, 1 - Math.cos(q * TAU * 1.25) * (1 - q) ** 2.4), t = S.T[root] + (S.T[i] - S.T[root]) * (q >= 1 ? 1 : curl), d = S.len / S.N, h = (T[i - 1] + t) / 2;
        X.push(X[i - 1] - Math.cos(h) * d); Y.push(Y[i - 1] - Math.sin(h) * d); T.push(t); }
      const k = mid(p, .92, 1); for (let i = 0; i <= S.N; i++) { X[i] = lerp(X[i], S.X[i], k); Y[i] = lerp(Y[i], S.Y[i], k); T[i] = lerp(T[i], S.T[i], k); } return { X, Y, T, size: 1 };
    };
    const thud = p => damp(span(p, LAND, LAND + .2), 1) * .03;
    const leap = (x, y, p) => {
      const q = span(p, 0, LAND), far = 1 - q, size = 1 + 1.5 * far ** 1.6, sq = 1 + .1 * Math.sin(q * Math.PI) - damp(span(p, LAND, LAND + .24), .5) * .25 - damp(span(p, LAND, LAND + .05), .5) * .05;
      x = .55 * W + (x - .55 * W) * size * (2 - sq); y = .9 + (y - .9) * size * sq; [x, y] = turn(x, y, .55 * W, .6, .3 * far - .16 * Math.sin(q * Math.PI));
      return [x + far * .75, y + far * 2.1 - 3.1 * q * far + thud(p), span(p, 0, .04)];
    };
    const head = p => -.42 * (1 - back(span(p, .58, .74), 1.6)) + (Math.sin(p * 190) * .014) * mid(p, .74, .78) * (1 - mid(p, .88, .96)), jaw = p => .26 * (1 - back(span(p, .68, .78), 1.5));
    const cat = (x, y, p) => {
      const u = x / W, h = mid(.66 - u, .06, .3) * mid(.48 - y, .03, .17), j = mid(y, .235, .295) * mid(.36 - u, .02, .1) * mid(.4 - y, 0, .03);
      [x, y] = turn(x, y, .33 * W, .265, j * jaw(p)); [x, y] = turn(x, y, .56 * W, .27, h * head(p)); return leap(x, y, p);
    };
    return [{ cut: rock, patch: [[4.62, 8.63, .85, .7, 2.1, 8.63, 6.5]], move: (x, y, p) => { const g = out(span(p, 0, .2)); return [x, y + (1 - g) * .1 + thud(p), g]; } },
      { cut: [rock, tail], rest: true, move: cat },
      { cut: tail, minus: [rock], frame, bind: (x, y) => S.near(x, y, root), move: (x, y, p, s, i, D) => { const r = ride(x, y, i, S, D); return leap(r[0], r[1], p); } }];
  }, dust: [{ at: .4, n: 46, x: .55, y: .92, c: [.85, .72, .5], v: .8, up: 1, life: 1 }, { at: .41, n: 24, x: .5, y: .93, c: GOLD, v: 1 }] },

  'white-dragon': { secs: 4, parts(W, L, R) {
    const head = [[4, 0], [10, 0], [10, 3.3], [8.2, 3.4], [8, 4.2], [6.6, 4], [6.3, 3.6], [4.2, 3.35], [4.2, 2.7], [4.35, 2.2], [4.5, 1.3], [4.1, .9]];
    const chest = [[2, 1], [4.1, .9], [4.5, 1.3], [4.35, 2.2], [4.2, 2.7], [4.2, 3.35], [6.3, 3.6], [6.6, 4], [8, 4.2], [8.2, 3.7], [10, 3.7], [10, 5.98], [7.8, 5.98], [7.55, 6.5], [7.1, 7], [6.2, 7.45], [5.1, 7.9], [5.1, 6.55], [4.6, 6.05], [4.1, 5.9], [4.15, 5.6], [4.6, 5.4], [4.7, 5.2], [4.2, 5], [3.4, 4.65], [2.9, 4.2], [2, 4]];
    const cl = [[0, 7.75], [1.7, 7.9], [1.8, 8.45], [2.6, 8.6], [2.75, 9], [3.05, 8.95], [3.1, 8.6], [3.4, 8.65], [3.65, 8.8], [3.8, 8.5], [4.22, 8.5], [4.22, 9.45], [0, 9.5]], c1 = [[6.1, 7.42], [7.2, 7.3], [7.95, 7.6], [8, 7.85], [7.6, 8.02], [6.3, 8]], c2 = [[8.55, 8.25], [9, 8], [10, 8.1], [10, 9], [7.1, 9], [7.15, 8.57], [8.2, 8.5]];
    const upper = [[0, 4.4], [3.3, 4.4], [4.9, 5.4], [5.1, 6.55], [4.3, 6.55], [3.6, 6.36], [2.6, 6.08], [0, 6.02]], tail = [[7.8, 5.98], [10, 5.98], [10, 10], [4.22, 10], [4.22, 8.1], [5.1, 7.9], [6.2, 7.45], [7.1, 7], [7.55, 6.5]];
    const D = dragon({ W, hold: [6.9, 5.7], from: .5, hide: [[3.5, 5.6], [8.25, 6.66]],
      body: [[5.6, 1.85], [4.5, 1.7], [3.5, 2], [2.95, 2.8], [3.3, 3.7], [4.5, 4.35], [5.9, 4.95], [6.9, 5.7], [6.95, 6.4], [6, 7.05], [4.6, 7.4], [3, 7.25], [1.7, 6.75], [1.25, 6], [1.8, 5.35], [2.8, 5.3], [3.8, 5.75], [4.7, 6.2], [6.2, 6.5], [7.7, 6.5], [8.5, 6.8], [8.8, 7.4], [8.5, 8], [7.5, 8.3], [6, 8.2], [4.9, 8.3], [4.4, 8.75], [4.75, 9.25], [5.7, 9.45], [6.7, 9.3]],
      path: [[-L - .4, .7], [-L - .15, .3], [-L * .45, -.3], [-.35, -.1], [-.3, .45], [-.02, .5]] }), o = D.on, w = o(5.1, 7.3), a = o(4.2, 1.75);
    return [puff(c1, .7 * W, .78, .72, .12), puff(c2, .87 * W, .85, .73, .2), puff(cl, .22 * W, .88, .7, -.2),
      D.piece(tail, o(7.5, 6.5), D.S.N, [], { minus: [c1, c2, chest], trim: 5 }),
      D.piece(upper.map(([a, b]) => [a, b > 6 && a < 3 ? b + .16 : b]), o(1.3, 6.1) - 4, o(4.7, 6.2), [], { minus: [chest, tail], trim: 5 }), D.piece([head, chest, tail, cl, upper], w - 2, o(1.3, 6.1) + 2, [[o(2.9, 7.2), (x, y) => mid(y, 7.6, 8)]], { rest: true, trim: 2 }),
      D.piece(chest, a, w + 2, [[o(6.9, 5.7), (x, y) => Math.max(mid(x, 7.5, 8) * mid(6.2 - y, 0, .4), mid(6.8 - x, 0, .5) * mid(y, 5, 5.35) * mid(6.95 - y, 0, .25))]]), D.piece(head, a, a), D.whole];
  }, dust: [{ at: .6, n: 34, x: .5, y: .9, c: [.8, .86, .84], v: .3, big: 5, life: 1.8 }, ...[.82, .85, .88].map(at => ({ at, n: 16, x: .8, y: .31, c: [.85, .93, .95], v: 1, dir: 1, life: 1.1, thin: 1 }))] },

  'red-dragon': { secs: 3.8, spark: .055, parts(W, L, R) {
    const head = [[2.8, 0], [10, 0], [10, 3.1], [7.95, 3.1], [7.6, 3.95], [6.2, 3.7], [4, 3.4], [3.75, 2.9], [3.9, 2.4], [3.65, 2.15], [3.6, 1.25], [2.9, .9]];
    const chest = [[1.3, 1.1], [2.9, .9], [3.6, 1.25], [3.65, 2.15], [3.9, 2.4], [3.75, 2.9], [4, 3.4], [6.2, 3.7], [7.6, 3.95], [7.95, 3.1], [10, 3.1], [10, 5.5], [8.6, 5.5], [8.1, 5.75], [8.05, 6.5], [7.7, 7.02], [4.9, 7.02], [4.9, 5.45], [4.2, 5.1], [3.1, 4.8], [2.2, 4.4], [1.3, 4.2]];
    const tail = [[4.1, 7.02], [7.7, 7.02], [8.05, 6.5], [8.1, 5.75], [8.6, 5.5], [10, 5.5], [10, 10], [4.3, 10], [4.3, 8.95], [4.1, 8.9]];
    const foot = [[4.45, 9.05], [4.5, 8.6], [5.1, 8.42], [5.55, 8.16], [6.8, 8.16], [6.8, 8.8], [6.5, 8.98], [5.8, 8.9], [4.9, 9.1]];
    const D = dragon({ W, hold: [6.4, 5], from: .5,
      body: [[5.6, 1.8], [4.4, 1.7], [3.2, 1.85], [2.55, 2.6], [2.8, 3.4], [3.9, 3.95], [5.4, 4.4], [6.4, 5], [6.5, 5.8], [5.8, 6.25], [4.5, 6.3], [3, 6.1], [1.8, 6.3], [1.25, 7], [1.5, 7.7], [2.6, 8.3], [4, 8.15], [5.2, 7.75], [6.5, 7.5], [7.7, 7.6], [8.3, 8.2], [8.1, 8.85], [7.2, 9.25], [5.6, 9.5]],
      path: [[-L - .4, -.3], [-L - .1, .1], [-L * .5, .95], [-.38, .75], [-.3, .2], [0, .05]] }), o = D.on, w = o(4.9, 6.3), a = o(3.7, 1.75), t = o(4.1, 8.1);
    return [D.piece(foot, o(5.2, 7.75), o(5.2, 7.75)), D.piece(tail, t - 1, D.S.N, [[o(7.7, 7.6), (x, y) => mid(7.5 - y, .1, .4) * mid(x, 7.6, 8)]], { minus: [foot, chest], trim: 3 }),
      D.piece([head, chest, tail], w - 1, t + 1, [[o(4, 6.25), (x, y) => mid(5.75 - y, 0, .3) * mid(x, .4, 1.6)], [o(2.6, 8.3), (x, y) => mid(y, 8.7, 9)]], { rest: true, trim: 2 }),
      D.piece(chest, a, w + 1, [[o(6.4, 5), (x, y) => mid(x, 6.9, 7.4)]]), D.piece(head, a, a), D.whole];
  }, dust: [{ at: .5, n: 40, x: .5, y: .8, c: EMBER, v: .6, up: 1, life: 1.6 }, ...[.82, .845, .87, .895].map(at => ({ at, n: 60, x: .81, y: .29, c: at > .85 ? [1, .55, .12] : EMBER, v: 1.6, dir: 1, life: .95, fat: 1 }))] },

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
  const NX = 44, NY = 62, N = (NX + 1) * (NY + 1), pos = new Float32Array(N * 5), idx = [];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const vb = gl.createBuffer(), pb = gl.createBuffer();
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let run = 0, lost = false, texs = [], bufs = []; cv.addEventListener('webglcontextlost', () => { lost = true; stop(); });

  // one part of the picture: inside the outline, or everything but
  const part = (pic, { cut, rest, patch, over, minus, trim }) => {
    const c = document.createElement('canvas'); c.width = pic.naturalWidth; c.height = pic.naturalHeight; const x = c.getContext('2d'); x.drawImage(pic, 0, 0);
    const X = c.width / 10, Y = c.height / 10;
    if (cut) { x.globalCompositeOperation = rest ? 'destination-out' : 'destination-in'; x.beginPath(); for (const poly of Array.isArray(cut[0][0]) ? cut : [cut]) { poly.forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a * X, b * Y)); x.closePath(); } x.fill(); }
    // where a bird's feet will land, the bare branch is carried across from beside them
    if (patch) { x.globalCompositeOperation = 'destination-over'; for (const [a, b, w, h, u, v, wide] of patch) x.drawImage(pic, a * X, b * Y, w * X, h * Y, u * X, v * Y, (wide || w) * X + 1, h * Y); }
    const trace = polys => { x.beginPath(); for (const poly of polys) { poly.forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a * X, b * Y)); x.closePath(); } };
    if (minus) { x.globalCompositeOperation = 'destination-out'; for (const m of minus) { trace([m]); x.fill(); } }
    // a spine part gives up the thin edge it shares with its neighbours, so no stray hairline trails after it
    if (trim) { x.globalCompositeOperation = 'destination-out'; x.lineWidth = trim; for (const m of [...(rest ? cut : []), ...(minus || [])]) { trace([m]); x.stroke(); } }
    // under a wing that lifts away, the bird's own plumage is carried across
    if (over) { const [a, b, o] = over; x.save(); x.globalCompositeOperation = 'source-atop'; trace([o]); x.clip(); x.drawImage(pic, a[0] * X, a[1] * Y, a[2] * X, a[3] * Y, b[0] * X, b[1] * Y, b[2] * X, b[3] * Y); x.restore(); }
    // only the cells of the mesh that hold any of this part are drawn
    const g = document.createElement('canvas'); g.width = NX * 4; g.height = NY * 4; const gx = g.getContext('2d', { willReadFrequently: true }); gx.drawImage(c, 0, 0, g.width, g.height); const px = gx.getImageData(0, 0, g.width, g.height).data, cells = [];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { let some = 0; for (let k = 0; k < 16 && !some; k++) some = px[((j * 4 + (k >> 2)) * g.width + i * 4 + (k & 3)) * 4 + 3]; if (some) for (let k = 0; k < 6; k++) cells.push(idx[(j * NX + i) * 6 + k]); }
    const eb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(cells), gl.STATIC_DRAW); bufs.push(eb);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    texs.push(t); return { tex: t, eb, n: cells.length };
  };
  function stop() { run++; cv.hidden = true; img.style.visibility = ''; if (!lost) { texs.forEach(t => gl.deleteTexture(t)); bufs.forEach(t => gl.deleteBuffer(t)); } texs = []; bufs = []; }

  // name: a key of MOVES; done runs when the figure has settled. hold freezes it at a moment (used in testing).
  async function play(name, done, hold) {
    stop(); const M = MOVES[name], me = run; if (!M || lost) { done && done(); return; }
    img.style.visibility = 'hidden';
    try { await img.decode(); } catch (e) { /* shown as it is */ }
    if (me !== run) return;
    const r = img.getBoundingClientRect(), b = section.getBoundingClientRect(), h = r.height, W = r.width / h; if (!h || !img.naturalWidth) { stop(); done && done(); return; }
    const top = Math.round(r.top - b.top - h * .95), ch = Math.round(Math.max(h * 2.1, b.bottom - r.top + h * .95)), cw = Math.round(b.width), dpr = Math.min(devicePixelRatio || 1, 2);
    cv.style.cssText = `left:0;top:${top}px;width:${cw}px;height:${ch}px`; cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); gl.viewport(0, 0, cv.width, cv.height);
    const view = [2 * h / cw, -2 * h / ch, 2 * (r.left - b.left) / cw - 1, 1 - 2 * (r.top - b.top - top) / ch];
    const made = new Map(), parts = M.parts(W, (r.left - b.left) / h + W, (b.right - r.right) / h + W).map(q => { const k = JSON.stringify([q.cut || 0, !!q.rest, q.minus || 0, q.over || 0, q.trim || 0]); if (!made.has(k)) made.set(k, part(img, q)); let at = null; if (q.bind) { at = new Float32Array(N); for (let j = 0, n = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) at[n++] = q.bind(i / NX * W, j / NY); } return { ...q, ...made.get(k), at }; });
    const bits = [], fired = new Set(); let t0 = 0, last = 0; cv.hidden = false;
    const draw = now => {
      if (me !== run) return; if (!t0) t0 = last = now;
      const s = hold != null ? hold * M.secs : (now - t0) / 1000, p = clamp(s / M.secs), dt = Math.min(.05, (now - last) / 1000); last = now;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(A); gl.uniform4f(un(A, 'v'), ...view); gl.bindBuffer(gl.ARRAY_BUFFER, vb); const solved = new Map();
      const pa = at(A, 'p'), qa = at(A, 'q');
      for (const q of parts) {
        if (q.show && !q.show(p)) continue;
        if (q.frame && p < 1 && !solved.has(q.frame)) solved.set(q.frame, q.frame(p, s)); const F = solved.get(q.frame); let n = 0;
        for (let j = 0, k = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { const u = i / NX, v = j / NY, o = p < 1 ? q.move(u * W, v, p, s, q.at ? q.at[n++] : 0, F) : [u * W, v, 1]; pos[k++] = o[0]; pos[k++] = o[1]; pos[k++] = u; pos[k++] = v; pos[k++] = o[2] ?? 1; }
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(pa); gl.vertexAttribPointer(pa, 2, gl.FLOAT, false, 20, 0); gl.enableVertexAttribArray(qa); gl.vertexAttribPointer(qa, 3, gl.FLOAT, false, 20, 8);
        gl.bindTexture(gl.TEXTURE_2D, q.tex); gl.uniform4f(un(A, 'k'), ...(q.tint ? q.tint.slice(0, 3) : [0, 0, 0]), q.tint ? q.tint[3] ?? 1 : 0); gl.uniform1f(un(A, 'g'), q.ground && p < 1 ? q.ground : 99);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.eb); gl.drawElements(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0);
      }
      // dust, embers and spray
      for (const d of M.dust) if (p >= d.at && !fired.has(d)) { fired.add(d); for (let i = 0; i < d.n; i++) { const a = Math.random() * TAU, v = d.v * (.3 + Math.random()); if (d.dir) { const b = (Math.random() - .5) * .7 + .12, w = d.v * (.45 + Math.random() * .75); bits.push({ x: d.x * W, y: d.y + (Math.random() - .5) * .03, vx: Math.cos(b) * w, vy: Math.sin(b) * w, g: 0, c: d.c, l: 0, m: d.life * (.4 + Math.random() * .6), z: d.thin ? .07 : .6 }); continue; } bits.push({ x: d.x * W + (Math.random() - .5) * .3, y: d.y + (Math.random() - .5) * .06, vx: Math.cos(a) * v, vy: d.up ? -Math.random() * v - .15 : d.fall ? -Math.random() * v * 1.3 - .2 : Math.sin(a) * v, g: d.fall ? 2.2 : 0, c: d.c, l: 0, m: (d.life || 1.1) * (.5 + Math.random() * .6), z: d.big ? .045 : 1 }); } }
      for (let i = bits.length; i--;) { const o = bits[i]; o.l += dt; if (o.l > o.m) { bits.splice(i, 1); continue; } o.vy += o.g * dt; o.vx *= 1 - dt * 1.4; if (!o.g) o.vy *= 1 - dt * 1.2; o.x += o.vx * dt; o.y += o.vy * dt; }
      if (bits.length) {
        const a = new Float32Array(bits.length * 6); bits.forEach((o, i) => a.set([o.x, o.y, ...o.c, Math.sin(Math.PI * Math.min(1, .12 + o.l / o.m)) * o.z], i * 6));
        gl.useProgram(B); gl.uniform4f(un(B, 'v'), ...view); gl.uniform1f(un(B, 'z'), h * dpr * (M.dust[0]?.big ? .2 : M.spark || .034)); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW);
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
