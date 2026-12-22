// Horse body as a signed distance field: silhouettes, then muscles, then surface strokes.
import { H, EYE, WZ } from '../src/rig.js';

export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);
const cr = (a, b, c, d, t) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// A loft whose stations are lines drawn in the side view, with a superellipse section.
class Loft {
  // st: [fz, fy, bz, by, halfWidth, xCentre, exponent, egg]
  constructor(st, sub = 7, capK = 0.03) {
    this.capK = capK;
    st = st.map((s) => { s = s.slice(); s[0] = WZ(s[0]); s[2] = WZ(s[2]); return s; });
    const f = [];
    const n = st.length;
    for (let i = 0; i < n - 1; i++) {
      const a = st[Math.max(i - 1, 0)], b = st[i], c = st[i + 1], d = st[Math.min(i + 2, n - 1)];
      for (let j = 0; j < sub; j++) f.push(b.map((_, q) => cr(a[q], b[q], c[q], d[q], j / sub)));
    }
    f.push(st[n - 1]);
    this.n = f.length;
    this.S = f.map((s) => {
      const [fz, fy, bz, by, w, xc, ex, egg] = s;
      const dz = fz - bz, dy = fy - by, L = Math.hypot(dz, dy);
      return { mz: (fz + bz) / 2, my: (fy + by) / 2, dz: dz / L, dy: dy / L, h: L / 2, w, xc, ex, egg };
    });
    const a = this.S[0], b = this.S[1];
    this.sg = Math.sign(a.dz * (b.my - a.my) - a.dy * (b.mz - a.mz));
    this.x0 = 0; this.R = 0;
  }
  prep(y, z) {
    const S = this.S, sg = this.sg;
    let best = 1e9, bi = -1, bt = 0;
    let gp = 0;
    for (let i = 0; i < this.n; i++) {
      const s = S[i];
      const py = y - s.my, pz = z - s.mz;
      const g = sg * (s.dz * py - s.dy * pz);
      if (i > 0 && gp >= 0 && g < 0) {
        const t = gp / (gp - g);
        const q = S[i - 1];
        const my = q.my + (s.my - q.my) * t, mz = q.mz + (s.mz - q.mz) * t;
        const d = (y - my) ** 2 + (z - mz) ** 2;
        if (d < best) { best = d; bi = i - 1; bt = t; }
      }
      gp = g;
    }
    this.e = 0;
    if (bi < 0) {
      const a = S[0], b = S[this.n - 1];
      const da = (y - a.my) ** 2 + (z - a.mz) ** 2, db = (y - b.my) ** 2 + (z - b.mz) ** 2;
      if (da < db) { bi = 0; bt = 0; this.e = Math.abs(a.dz * (y - a.my) - a.dy * (z - a.mz)); }
      else { bi = this.n - 2; bt = 1; this.e = Math.abs(b.dz * (y - b.my) - b.dy * (z - b.mz)); }
    }
    const a = S[bi], b = S[bi + 1], t = bt, l = (p, q) => p + (q - p) * t;
    let dz = l(a.dz, b.dz), dy = l(a.dy, b.dy);
    const L = Math.hypot(dz, dy); dz /= L; dy /= L;
    this.h = l(a.h, b.h);
    this.v = ((y - l(a.my, b.my)) * dy + (z - l(a.mz, b.mz)) * dz) / this.h;
    this.w = l(a.w, b.w) * clamp(1 - l(a.egg, b.egg) * clamp(this.v, -1.15, 1.15), 0.25, 1.8);
    this.xc = l(a.xc, b.xc);
    this.ex = l(a.ex, b.ex);
    this.s = (bi + t) / (this.n - 1);
  }
  dist(x) {
    const u = Math.abs(x - this.xc) / this.w, v = Math.abs(this.v), n = this.ex;
    const un = Math.pow(u, n - 1), vn = Math.pow(v, n - 1);
    const s = un * u + vn * v;
    let d;
    if (s < 1e-4) d = -Math.min(this.w, this.h);
    else {
      const r = Math.pow(s, 1 / n), k = r / s; // r^(1-n)
      d = (r - 1) / Math.hypot((k * un) / this.w, (k * vn) / this.h);
      if (d < 0) d = Math.max(d, -Math.min(this.w, this.h));
    }
    return this.e > 0 ? (d > 0 ? Math.hypot(d, this.e) : smax(d, this.e, this.capK)) : d;
  }
}

const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Ellipsoid from a centre, an axis, an outward hint and three radii.
const ell = (c, axis, out, rAxis, rOut, rSide, k, op = 1, part = 0) => {
  c = [c[0], c[1], WZ(c[2])];
  const a = norm(axis);
  let o = out; const p = dot(o, a); o = norm([o[0] - a[0] * p, o[1] - a[1] * p, o[2] - a[2] * p]);
  return { c, a, o, s: cross(a, o), ra: rAxis, ro: rOut, rs: rSide, k, op, part, R: Math.max(rAxis, rOut, rSide) };
};
// Spindle muscle between two points.
const mus = (p, q, rOut, rSide, k, part = 0, out = [1, 0, 0]) => {
  const d = sub(q, p);
  return ell([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], d, out, Math.hypot(...d) * 0.56, rOut, rSide, k, 1, part);
};
const ellD = (e, x, y, z) => {
  const px = x - e.c[0], py = y - e.c[1], pz = z - e.c[2];
  const a = px * e.a[0] + py * e.a[1] + pz * e.a[2];
  const o = px * e.o[0] + py * e.o[1] + pz * e.o[2];
  const s = px * e.s[0] + py * e.s[1] + pz * e.s[2];
  const A = a / e.ra, O = o / e.ro, S = s / e.rs;
  const k0 = Math.sqrt(A * A + O * O + S * S);
  const A2 = A / e.ra, O2 = O / e.ro, S2 = S / e.rs;
  const k1 = Math.sqrt(A2 * A2 + O2 * O2 + S2 * S2);
  return k1 < 1e-6 ? -Math.min(e.ra, e.ro, e.rs) : (k0 * (k0 - 1)) / k1;
};

// Surface stroke: a soft groove (depth > 0) or ridge (depth < 0) along a curve.
const stroke = (pts, r, depth, opt = {}) => {
  const f = [];
  pts = pts.map((p) => [p[0], p[1], WZ(p[2])]);
  const n = pts.length, m = opt.sub ?? 6;
  for (let i = 0; i < n - 1; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[i], c = pts[i + 1], d = pts[Math.min(i + 2, n - 1)];
    for (let j = 0; j < m; j++) f.push([0, 1, 2].map((q) => cr(a[q], b[q], c[q], d[q], j / m)));
  }
  f.push(pts[n - 1]);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], pad = r * 2.05;
  for (const p of f) for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], p[q] - pad); hi[q] = Math.max(hi[q], p[q] + pad); }
  return { f, r, depth, lo, hi, fade: opt.fade ?? 0.25, mir: opt.mir ?? null };
};
const strokeD = (s, x, y, z) => {
  if (s.mir !== null && x < s.mir) x = 2 * s.mir - x;
  if (x < s.lo[0] || x > s.hi[0] || y < s.lo[1] || y > s.hi[1] || z < s.lo[2] || z > s.hi[2]) return 0;
  let best = 1e9, bt = 0;
  const f = s.f, n = f.length - 1;
  for (let i = 0; i < n; i++) {
    const a = f[i], b = f[i + 1];
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-12), 0, 1);
    const d = (px - bx * t) ** 2 + (py - by * t) ** 2 + (pz - bz * t) ** 2;
    if (d < best) { best = d; bt = (i + t) / n; }
  }
  const q = best / (4 * s.r * s.r);
  if (q >= 1) return 0;
  const w = (1 - q) ** 3;
  const e = s.fade > 0 ? Math.min(1, bt / s.fade, (1 - bt) / s.fade) : 1;
  return s.depth * w * (e * e * (3 - 2 * e));
};

// ---------------------------------------------------------------- silhouettes
// [fz, fy, bz, by, w, xc, exponent, egg]; for the trunk f = topline, b = underline.
const trunk = new Loft([
  [-0.835, 1.325, -0.85, 1.215, 0.045, 0, 2.0, 0],
  [-0.8, 1.41, -0.805, 1.1, 0.135, 0, 2.0, 0],
  [-0.7, 1.482, -0.68, 1.04, 0.2, 0, 2.1, 0],
  [-0.58, 1.532, -0.55, 1.0, 0.238, 0, 2.2, 0.02],
  [-0.45, 1.555, -0.42, 0.975, 0.252, 0, 2.25, 0.03],
  [-0.32, 1.55, -0.3, 0.945, 0.258, 0, 2.25, 0.02],
  [-0.18, 1.531, -0.16, 0.905, 0.276, 0, 2.25, -0.02],
  [-0.02, 1.515, 0.0, 0.868, 0.29, 0, 2.2, -0.05],
  [0.12, 1.527, 0.14, 0.845, 0.284, 0, 2.15, -0.02],
  [0.25, 1.566, 0.28, 0.84, 0.256, 0, 2.05, 0.08],
  [0.38, 1.612, 0.42, 0.85, 0.218, 0, 1.95, 0.24],
  [0.5, 1.588, 0.56, 0.885, 0.192, 0, 1.95, 0.24],
  [0.62, 1.5, 0.7, 0.955, 0.176, 0, 2.0, 0.14],
  [0.735, 1.36, 0.8, 1.03, 0.146, 0, 2.0, 0.02],
  [0.815, 1.24, 0.85, 1.12, 0.07, 0, 2.0, 0],
]);
const neck = new Loft([
  [0.3, 1.48, 0.66, 1.0, 0.14, 0, 2.0, 0.42],
  [0.48, 1.612, 0.825, 1.16, 0.142, 0, 2.0, 0.42],
  [0.62, 1.692, 0.885, 1.305, 0.122, 0, 2.0, 0.42],
  [0.75, 1.796, 0.935, 1.445, 0.104, 0, 2.05, 0.4],
  [0.88, 1.896, 0.985, 1.57, 0.088, 0, 2.05, 0.38],
  [1.0, 1.98, 1.034, 1.695, 0.077, 0, 2.1, 0.32],
  [1.105, 2.035, 1.09, 1.778, 0.068, 0, 2.1, 0.22],
  [1.17, 2.045, 1.155, 1.82, 0.06, 0, 2.1, 0.1],
]);
const hs = (u, t, b, w, ex, egg) => {
  const T = H(0, u, t), B = H(0, u, b);
  return [T[2], T[1], B[2], B[1], w, 0, ex, egg];
};
const head = new Loft([
  hs(-0.02, -0.05, -0.13, 0.04, 2.0, 0),
  hs(0.005, -0.016, -0.17, 0.066, 2.1, 0),
  hs(0.06, 0.012, -0.222, 0.082, 2.2, 0.1),
  hs(0.12, 0.023, -0.248, 0.094, 2.3, 0.2),
  hs(0.19, 0.023, -0.252, 0.097, 2.35, 0.26),
  hs(0.26, 0.013, -0.232, 0.083, 2.3, 0.18),
  hs(0.33, 0.003, -0.188, 0.067, 2.2, 0.02),
  hs(0.4, -0.005, -0.153, 0.055, 2.15, -0.08),
  hs(0.47, -0.011, -0.134, 0.049, 2.15, -0.08),
  hs(0.53, -0.015, -0.124, 0.05, 2.2, -0.02),
  hs(0.582, -0.023, -0.114, 0.0525, 2.45, 0),
  hs(0.612, -0.034, -0.108, 0.0485, 2.5, 0),
  hs(0.63, -0.047, -0.103, 0.038, 2.4, 0),
  hs(0.641, -0.062, -0.095, 0.02, 2.2, 0),
  hs(0.645, -0.075, -0.083, 0.004, 2.0, 0),
], 7, 0.012);
// Legs: f = front outline, b = back outline.
const fore = new Loft([
  [0.6, 1.2, 0.46, 1.17, 0.012, 0.12, 2.0, 0],
  [0.61, 1.11, 0.39, 1.075, 0.036, 0.14, 2.0, 0],
  [0.61, 1.02, 0.35, 0.985, 0.055, 0.15, 2.0, 0],
  [0.585, 0.92, 0.372, 0.9, 0.06, 0.153, 2.1, 0],
  [0.556, 0.815, 0.392, 0.805, 0.053, 0.15, 2.1, 0.02],
  [0.53, 0.705, 0.409, 0.7, 0.042, 0.147, 2.15, 0.02],
  [0.514, 0.61, 0.421, 0.61, 0.0335, 0.145, 2.25, 0],
  [0.515, 0.555, 0.417, 0.558, 0.0375, 0.1445, 2.5, 0.05],
  [0.52, 0.505, 0.405, 0.512, 0.0405, 0.144, 2.6, 0.14],
  [0.51, 0.455, 0.421, 0.462, 0.036, 0.1435, 2.4, 0.1],
  [0.498, 0.41, 0.427, 0.413, 0.0275, 0.143, 2.2, 0.08],
  [0.495, 0.335, 0.427, 0.335, 0.0255, 0.143, 2.2, 0.08],
  [0.498, 0.275, 0.42, 0.272, 0.029, 0.143, 2.2, 0.04],
  [0.508, 0.23, 0.408, 0.216, 0.0355, 0.143, 2.25, 0],
  [0.519, 0.186, 0.43, 0.162, 0.031, 0.143, 2.2, -0.02],
  [0.543, 0.147, 0.459, 0.112, 0.0305, 0.143, 2.15, -0.02],
  [0.5775, 0.1, 0.48, 0.06, 0.0475, 0.143, 2.1, 0.02],
  [0.5835, 0.0915, 0.486, 0.05, 0.0485, 0.143, 2.1, 0.02],
], 7, 0.01);
const hind = new Loft([
  [-0.52, 1.41, -0.68, 1.4, 0.012, 0.09, 2.0, 0],
  [-0.42, 1.36, -0.77, 1.35, 0.055, 0.105, 2.0, 0],
  [-0.345, 1.27, -0.82, 1.28, 0.086, 0.123, 2.0, 0],
  [-0.312, 1.17, -0.842, 1.2, 0.1, 0.135, 2.05, 0],
  [-0.312, 1.045, -0.822, 1.075, 0.092, 0.148, 2.1, 0],
  [-0.336, 0.95, -0.772, 0.955, 0.074, 0.151, 2.1, 0.03],
  [-0.396, 0.873, -0.733, 0.858, 0.06, 0.148, 2.05, 0.05],
  [-0.474, 0.798, -0.733, 0.776, 0.0485, 0.144, 2.0, 0.08],
  [-0.56, 0.717, -0.766, 0.716, 0.038, 0.14, 1.95, 0.14],
  [-0.622, 0.655, -0.798, 0.676, 0.036, 0.138, 2.05, 0.2],
  [-0.645, 0.603, -0.795, 0.626, 0.041, 0.137, 2.35, 0.18],
  [-0.655, 0.553, -0.772, 0.562, 0.0385, 0.136, 2.4, 0.1],
  [-0.668, 0.498, -0.755, 0.5, 0.03, 0.1355, 2.2, 0.06],
  [-0.678, 0.42, -0.752, 0.42, 0.0262, 0.135, 2.2, 0.06],
  [-0.686, 0.335, -0.758, 0.335, 0.026, 0.135, 2.2, 0.06],
  [-0.685, 0.285, -0.768, 0.282, 0.0295, 0.135, 2.2, 0.03],
  [-0.676, 0.243, -0.779, 0.229, 0.0355, 0.135, 2.25, 0],
  [-0.665, 0.197, -0.757, 0.173, 0.031, 0.135, 2.2, -0.02],
  [-0.644, 0.155, -0.727, 0.121, 0.03, 0.135, 2.15, -0.02],
  [-0.6135, 0.103, -0.706, 0.064, 0.0445, 0.135, 2.1, 0.02],
  [-0.608, 0.094, -0.701, 0.053, 0.0455, 0.135, 2.1, 0.02],
], 7, 0.01);

// ---------------------------------------------------------------- muscles
export const PART = { trunk: 0, neck: 1, head: 2, fore: 3, hind: 4, ear: 5, tail: 6 };
const P = PART;
const M = [
  // shoulder
  mus([0.075, 1.52, 0.44], [0.17, 1.15, 0.755], 0.045, 0.062, 0.05, P.fore),           // supraspinatus
  mus([0.115, 1.47, 0.34], [0.182, 1.16, 0.66], 0.042, 0.075, 0.05, P.fore),           // infraspinatus / deltoid
  ell([0.158, 1.085, 0.485], [-0.02, 0.62, -0.42], [1, 0, 0.1], 0.185, 0.062, 0.115, 0.04, 1, P.fore), // triceps long head
  ell([0.178, 1.02, 0.565], [0, 0.5, 0.75], [1, 0, 0], 0.105, 0.036, 0.06, 0.03, 1, P.fore),            // triceps lateral head
  ell([0.153, 1.125, 0.765], [0, 1, -0.4], [0.7, 0, 0.7], 0.07, 0.048, 0.052, 0.05, 1, P.fore),        // point of shoulder
  ell([0.148, 0.945, 0.4], [0, 1, 0.2], [0, 0, -1], 0.05, 0.036, 0.034, 0.035, 1, P.fore),             // olecranon
  ell([0.148, 1.03, 0.7], [0, 1, 0.5], [0.8, 0, 0.6], 0.09, 0.034, 0.05, 0.05, 1, P.fore),
  // chest
  ell([0.085, 1.1, 0.768], [0.25, 1, -0.15], [0.2, 0, 1], 0.15, 0.048, 0.062, 0.1, 1, P.trunk),       // descending pectoral
  ell([0.095, 0.97, 0.63], [0.4, -0.8, -0.45], [0, -0.3, 1], 0.115, 0.045, 0.055, 0.09, 1, P.trunk),
  ell([0.07, 0.875, 0.36], [0, 0, 1], [0, -1, 0], 0.2, 0.034, 0.05, 0.085, 1, P.trunk),                 // ascending pectoral
  // neck
  mus([0.052, 1.86, 1.12], [0.135, 1.19, 0.775], 0.034, 0.062, 0.045, P.neck),         // brachiocephalicus
  mus([0.034, 1.755, 1.105], [0.05, 1.17, 0.83], 0.036, 0.038, 0.06, P.neck),          // sternocephalicus
  mus([0.05, 1.92, 1.02], [0.105, 1.5, 0.52], 0.036, 0.085, 0.06, P.neck),             // splenius
  mus([0.02, 1.965, 0.98], [0.03, 1.64, 0.53], 0.034, 0.034, 0.075, P.neck),            // crest
  // forearm
  mus([0.17, 0.975, 0.56], [0.152, 0.64, 0.497], 0.034, 0.04, 0.025, P.fore),          // extensor carpi radialis
  mus([0.178, 0.94, 0.485], [0.157, 0.66, 0.462], 0.03, 0.03, 0.02, P.fore),           // common extensor
  mus([0.155, 0.95, 0.415], [0.146, 0.63, 0.434], 0.042, 0.032, 0.025, P.fore),        // flexors
  // back and loin
  ell([0.085, 1.475, -0.08], [0, -0.05, 1], [0.5, 1, 0], 0.36, 0.05, 0.075, 0.06, 1, P.trunk),         // longissimus
  // hindquarter
  ell([0.125, 1.435, -0.5], [0.02, -0.3, -1], [0.7, 0.8, 0], 0.265, 0.092, 0.118, 0.06, 1, P.hind),     // gluteus medius
  ell([0.2, 1.4, -0.372], [0.2, -0.5, 0.4], [1, 0.4, 0], 0.085, 0.022, 0.05, 0.06, 1, P.trunk),    // point of hip
  mus([0.208, 1.37, -0.385], [0.185, 1.0, -0.375], 0.03, 0.07, 0.065, P.hind),         // tensor fasciae latae
  mus([0.19, 1.2, -0.44], [0.17, 0.955, -0.37], 0.055, 0.07, 0.05, P.hind),            // quadriceps
  mus([0.148, 1.37, -0.665], [0.187, 0.955, -0.565], 0.072, 0.125, 0.06, P.hind),       // biceps femoris
  mus([0.098, 1.385, -0.795], [0.125, 0.88, -0.742], 0.063, 0.056, 0.055, P.hind),         // semitendinosus
  mus([0.07, 1.24, -0.79], [0.075, 0.95, -0.67], 0.06, 0.08, 0.04, P.hind),            // semimembranosus
  ell([0.166, 0.955, -0.367], [0, 1, 0.1], [0.2, 0, 1], 0.048, 0.034, 0.04, 0.03, 1, P.hind),           // patella
  mus([0.18, 0.94, -0.45], [0.148, 0.66, -0.62], 0.032, 0.045, 0.025, P.hind),         // long digital extensor
  mus([0.165, 0.94, -0.6], [0.146, 0.735, -0.715], 0.045, 0.05, 0.03, P.hind),         // gastrocnemius
  ell(H(0.043, 0.02, -0.018), sub(H(0, 0.4, 1), H(0, 0, 0)), [1, 0, 0], 0.036, 0.03, 0.036, 0.035, 1, P.head), // ear mound
  // carpus and tarsus bones
  ell([0.144, 0.525, 0.508], [1, 0, 0], [0, 0, 1], 0.036, 0.009, 0.04, 0.03, 1, P.fore),
  ell([0.145, 0.518, 0.411], [0, 1, 0], [0, 0, -1], 0.026, 0.013, 0.013, 0.02, 1, P.fore),            // accessory carpal
  ell([0.1755, 0.555, 0.468], [0, 1, 0], [1, 0, 0], 0.028, 0.01, 0.024, 0.03, 1, P.fore),
  ell([0.111, 0.55, 0.468], [0, 1, 0], [-1, 0, 0], 0.028, 0.01, 0.024, 0.03, 1, P.fore),
  ell([0.14, 0.675, -0.79], [0, 1, 0.1], [0, 0, -1], 0.04, 0.0135, 0.0165, 0.028, 1, P.hind),           // point of hock
  ell([0.169, 0.622, -0.695], [0, 1, 0], [1, 0, 0], 0.036, 0.008, 0.024, 0.03, 1, P.hind),
  ell([0.106, 0.615, -0.69], [0, 1, 0], [-1, 0, 0], 0.036, 0.009, 0.026, 0.03, 1, P.hind),
  // fetlock sesamoids and ergot
  ell([0.143, 0.216, 0.421], [1, 0, 0], [0, 0, -1], 0.027, 0.016, 0.022, 0.016, 1, P.fore),
  ell([0.135, 0.229, -0.768], [1, 0, 0], [0, 0, -1], 0.027, 0.016, 0.022, 0.016, 1, P.hind),
  // head
  ell(H(0.05, 0.165, -0.16), sub(H(0, 1, 0), H(0, 0, 0.35)), [1, 0, 0], 0.094, 0.035, 0.086, 0.016, 1, P.head), // masseter
  ell(H(0.076, 0.186, -0.034), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0.3, 0], 0.05, 0.026, 0.026, 0.03, 1, P.head),  // brow
  ell(H(0.066, 0.13, -0.047), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.075, 0.022, 0.014, 0.018, 1, P.head),   // zygomatic arch
  ell(EYE.c, [1, 0, 0], [0, 1, 0], 0.0276, 0.0276, 0.0276, 0.02, 1, P.head),                                    // eyelids over the eyeball
  ell(H(0.0, 0.33, -0.028), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.2, 0.034, 0.028, 0.02, 1, P.head),         // nasal bone
  ell(H(0.038, 0.558, -0.046), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.045, 0.025, 0.033, 0.02, 1, P.head),     // nostril wing
  ell(H(0.0, 0.592, -0.078), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.045, 0.041, 0.031, 0.02, 1, P.head),       // upper lip
  ell(H(0.0, 0.572, -0.114), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.047, 0.039, 0.0175, 0.006, 1, P.head),    // lower lip
  ell(H(0.0, 0.552, -0.128), sub(H(0, 1, 0), H(0, 0, 0)), [1, 0, 0], 0.03, 0.027, 0.018, 0.014, 1, P.head),      // chin
];
const eyeAxis = sub(H(0, 1, 0.42), H(0, 0, 0));
const CUT = [
  ell(H(0.106, 0.201, -0.0505), eyeAxis, [1, 0, 0], 0.0305, 0.03, 0.0062, 0.004, -1, P.head),
  ell(H(0.108, 0.201, -0.0505), eyeAxis, [1, 0, 0], 0.0256, 0.04, 0.0178, 0.004, -1, P.head),                    // eye opening
  ell(H(0.056, 0.57, -0.05), sub(H(0, 1, 0.55), H(0, 0, 0)), [1, 0.0, 0.35], 0.03, 0.021, 0.0142, 0.007, -1, P.head), // nostril
  ell(H(0.036, 0.545, -0.046), sub(H(-0.35, -1, 0.1), H(0, 0, 0)), [1, 0, 0], 0.045, 0.0125, 0.0115, 0.008, -1, P.head),
  ell(H(0.0, 0.215, -0.262), sub(H(0, 1, 0.18), H(0, 0, 0)), [1, 0, 0], 0.17, 0.03, 0.036, 0.03, -1, P.head),     // between the jaws
];

// ---------------------------------------------------------------- strokes
const h3 = (...a) => a.map(([x, u, v]) => H(x, u, v));
const ST = [
  stroke([[0.062, 1.76, 1.09], [0.085, 1.56, 0.985], [0.1, 1.36, 0.885], [0.1, 1.2, 0.83]], 0.024, 0.0066, { fade: 0.4 }),            // jugular groove
  stroke([[0.1, 1.5, 0.405], [0.158, 1.33, 0.55], [0.19, 1.17, 0.695]], 0.024, 0.0042),                               // scapular spine
  stroke([[0.12, 1.47, 0.26], [0.185, 1.3, 0.37], [0.212, 1.13, 0.53], [0.198, 1.07, 0.65]], 0.026, 0.0052),          // shoulder to triceps
  stroke([[0.17, 1.36, 0.25], [0.215, 1.16, 0.32], [0.212, 1.0, 0.385], [0.19, 0.92, 0.41]], 0.032, 0.0075),            // behind the triceps
  stroke([[0.21, 1.1, 0.5], [0.213, 1.0, 0.5], [0.2, 0.95, 0.5]], 0.013, 0.005),
  stroke([[0.09, 1.62, 0.58], [0.13, 1.44, 0.67], [0.16, 1.24, 0.775]], 0.028, 0.0058),                                // front of shoulder
  stroke([[0.115, 0.94, 0.72], [0.155, 1.0, 0.69], [0.18, 1.04, 0.66]], 0.018, 0.004),
  stroke([[0, 1.3, 0.85], [0, 1.1, 0.86], [0, 0.95, 0.76]], 0.024, 0.0075, { fade: 0.35 }),                                            // breast midline
  stroke([[0, 1.53, 0.2], [0, 1.505, 0.0], [0, 1.52, -0.18], [0, 1.56, -0.4], [0, 1.52, -0.62], [0, 1.44, -0.77]], 0.032, 0.0062), // spine
  stroke([[0.18, 1.45, -0.15], [0.23, 1.33, -0.22], [0.235, 1.2, -0.25]], 0.075, 0.0105, { fade: 0.4 }),                                // flank hollow
  stroke([[0.24, 1.35, -0.33], [0.24, 1.18, -0.29], [0.2, 1.02, -0.27]], 0.032, 0.007, { fade: 0.4 }),
  stroke([[0.15, 1.42, -0.735], [0.2, 1.24, -0.755], [0.198, 1.06, -0.742], [0.172, 0.9, -0.7]], 0.026, 0.0045, { fade: 0.45 }),        // hamstring line
  stroke([[0.235, 1.33, -0.48], [0.235, 1.16, -0.485], [0.212, 1.02, -0.47], [0.195, 0.94, -0.47]], 0.03, 0.0045, { fade: 0.4 }),
  stroke([[0.21, 1.0, -0.6], [0.2, 0.93, -0.58], [0.185, 0.86, -0.56]], 0.02, 0.004),
  stroke([[0.19, 0.9, -0.515], [0.178, 0.8, -0.59], [0.165, 0.7, -0.665]], 0.011, 0.006),                              // gaskin
  stroke([[0.17, 0.78, -0.68], [0.166, 0.73, -0.708], [0.165, 0.69, -0.738]], 0.022, 0.0065, { mir: 0.1405, fade: 0.4 }), // in front of the Achilles tendon
  // forearm definition
  stroke([[0.198, 0.93, 0.525], [0.186, 0.8, 0.508], [0.172, 0.66, 0.488]], 0.009, 0.005),
  stroke([[0.196, 0.92, 0.45], [0.184, 0.78, 0.45], [0.172, 0.65, 0.449]], 0.009, 0.005),
  stroke([[0.1, 0.9, 0.5], [0.1, 0.75, 0.47], [0.109, 0.62, 0.455]], 0.012, 0.004),
  // cannon tendons, both sides of the leg
  stroke([[0.17, 0.44, 0.452], [0.169, 0.35, 0.451], [0.171, 0.27, 0.446]], 0.0065, 0.0055, { mir: 0.143 }),
  stroke([[0.169, 0.42, 0.438], [0.168, 0.34, 0.437], [0.171, 0.275, 0.43]], 0.005, 0.0025, { mir: 0.143 }),
  stroke([[0.163, 0.5, -0.722], [0.162, 0.4, -0.724], [0.164, 0.29, -0.735]], 0.0065, 0.0055, { mir: 0.135 }),
  stroke([[0.162, 0.47, -0.738], [0.16, 0.38, -0.738], [0.164, 0.3, -0.748]], 0.005, 0.0025, { mir: 0.135 }),
  stroke([[0.183, 0.5, 0.495], [0.18, 0.47, 0.49]], 0.01, 0.002, { mir: 0.144 }),
  // head
  stroke(h3([0.081, 0.255, -0.092], [0.071, 0.32, -0.094], [0.058, 0.4, -0.094]), 0.014, -0.0045),                  // facial crest
  stroke(h3([0.07, 0.285, -0.055], [0.058, 0.36, -0.052], [0.049, 0.44, -0.05]), 0.024, 0.004),
  stroke(h3([0.07, 0.3, -0.13], [0.056, 0.38, -0.12], [0.049, 0.45, -0.108]), 0.017, 0.0045),
  stroke(h3([0.054, 0.142, 0.0], [0.063, 0.115, -0.012]), 0.021, 0.0075, { fade: 0 }),                                 // hollow above the eye
  stroke(h3([0.09, 0.07, -0.13], [0.086, 0.12, -0.092], [0.088, 0.19, -0.098], [0.08, 0.26, -0.12]), 0.013, 0.005),
  stroke(h3([0.045, 0.503, -0.102], [0.048, 0.54, -0.1005], [0.042, 0.585, -0.099], [0.024, 0.618, -0.0985], [0, 0.631, -0.098]), 0.0036, 0.008, { fade: 0.08 }), // mouth
  stroke(h3([0.096, 0.168, -0.044], [0.1035, 0.186, -0.0275], [0.1035, 0.208, -0.0265], [0.097, 0.232, -0.041]), 0.0058, 0.0026, { fade: 0.4 }), // upper lid crease
  stroke(h3([0.092, 0.178, -0.072], [0.093, 0.2, -0.0785], [0.089, 0.225, -0.077]), 0.0065, 0.002, { fade: 0.4 }),
  stroke(h3([0.056, 0.54, -0.03], [0.05, 0.565, -0.025], [0.043, 0.592, -0.034], [0.044, 0.603, -0.052]), 0.0075, -0.0045, { fade: 0.3 }), // nostril rim
  stroke(h3([0.061, 0.545, -0.058], [0.06, 0.572, -0.071], [0.05, 0.597, -0.068]), 0.0075, -0.0035, { fade: 0.3 }),
  stroke(h3([0.062, 0.52, -0.04], [0.057, 0.47, -0.048]), 0.012, 0.0035, { fade: 0.1 }),                              // false nostril
  stroke(h3([0.073, 0.035, -0.12], [0.069, 0.05, -0.175], [0.056, 0.085, -0.232], [0.045, 0.14, -0.262]), 0.021, 0.0075, { fade: 0.5 }),
  // veins
  stroke(h3([0.068, 0.32, -0.11], [0.06, 0.37, -0.108], [0.053, 0.43, -0.085]), 0.0036, -0.0018),
  stroke([[0.105, 0.86, 0.5], [0.102, 0.78, 0.49], [0.104, 0.7, 0.476], [0.108, 0.6, 0.475]], 0.007, -0.003),
  stroke([[0.1, 0.92, -0.5], [0.104, 0.82, -0.555], [0.108, 0.72, -0.62], [0.104, 0.62, -0.665]], 0.0075, -0.0035),
  stroke([[0.222, 1.02, 0.3], [0.232, 0.985, 0.17], [0.222, 0.96, 0.03], [0.2, 0.95, -0.1]], 0.0095, -0.0016),
];
for (let i = 0; i < 9; i++) { // ribs, just readable under the skin
  const z = 0.2 - i * 0.052;
  ST.push(stroke([[0.235, 1.36, z + 0.02], [0.285, 1.2, z - 0.015], [0.277, 1.04, z - 0.03], [0.215, 0.92, z - 0.02]], 0.0155, 0.0011, { fade: 0.4 }));
}

// ---------------------------------------------------------------- ears
const earBase = H(0.043, 0.006, -0.012);
const earAx = norm([0.2, 0.95, 0.14]);
let earFr = norm([0.5, 0, 0.86]); { const p = dot(earFr, earAx); earFr = norm(sub(earFr, earAx.map((q) => q * p))); }
const earSd = cross(earAx, earFr);
export const EAR = { base: earBase, ax: earAx, fr: earFr, sd: earSd, L: 0.178 };
const earProf = [[0, 0.8], [0.14, 0.9], [0.32, 1.04], [0.52, 0.98], [0.7, 0.76], [0.85, 0.46], [0.95, 0.2], [1, 0.03]];
const cat = (tab, t) => {
  let i = 0; while (i < tab.length - 2 && t > tab[i + 1][0]) i++;
  const g = (k) => tab[Math.min(tab.length - 1, Math.max(0, k))][1];
  return cr(g(i - 1), g(i), g(i + 1), g(i + 2), (t - tab[i][0]) / (tab[i + 1][0] - tab[i][0]));
};
const wrap = [[0, 2.95], [0.12, 2.75], [0.25, 2.3], [0.5, 2.0], [0.75, 1.75], [0.92, 1.5], [1, 1.4]];
// Ear surface: t runs base to tip, a in [-1, 1] across the sheet, side 0 = outer skin, 1 = inner.
export const earPoint = (t, a, side) => {
  const R = 0.0305 * Math.max(0.02, cat(earProf, t)), th = a * cat(wrap, t);
  const wall = 0.0052 * Math.sqrt(Math.max(0, 1 - a ** 6)) * Math.min(1, R / 0.012);
  const r = R - side * wall;
  const s = Math.sin(th) * r, f = -Math.cos(th) * r * 0.86;
  const lean = 0.012 * Math.sin(t * Math.PI), tip = -0.02 * t * t, fw = 0.016 * t * t - 0.01 * Math.sin(t * Math.PI);
  const l = t * EAR.L - 0.012;
  const o = lean + tip;
  return [0, 1, 2].map((k) => earBase[k] + earAx[k] * l + earSd[k] * s + earFr[k] * (f + fw) + (k === 0 ? o : 0));
};

// ---------------------------------------------------------------- hooves
const HOOF = [
  { xc: 0.143, zt: 0.655, zh: 0.518, w: 0.0635, slope: 0.79, hTop: 0.099, hHeel: 0.052 },
  { xc: 0.135, zt: WZ(-0.538), zh: WZ(-0.67), w: 0.0585, slope: 0.76, hTop: 0.101, hHeel: 0.052 },
];
const hoofD = (o, x, y, z) => {
  const cz = (o.zt + o.zh) / 2, hl = (o.zt - o.zh) / 2;
  const yy = clamp(y, 0, 0.12);
  const zc = cz - yy * o.slope * 0.95;
  const px = (x - o.xc) / (o.w - yy * 0.19), dz = z - zc;
  const rl = hl - yy * (dz > 0 ? 0.0 : 0.12);
  const pz = dz / rl;
  const n = 2.15;
  const r = Math.pow(Math.pow(Math.abs(px), n) + Math.pow(Math.abs(pz), n), 1 / n);
  let d = (r - 1) * Math.min(o.w, rl) * 0.8;
  d = smax(d, 0.0015 - y, 0.005);
  const f = clamp((z - (o.zh - 0.06)) / (o.zt - o.zh), 0, 1);
  d = smax(d, y - (o.hHeel + (o.hTop - o.hHeel) * f), 0.006);
  // frog cleft on the sole
  return d;
};

// ---------------------------------------------------------------- tail dock
const DOCK = [[1.425, -0.745, 0.05], [1.4, -0.81, 0.038], [1.34, -0.868, 0.031], [1.25, -0.9, 0.027], [1.16, -0.914, 0.022], [1.06, -0.92, 0.017], [0.99, -0.922, 0.01]].map(([y, z, r]) => [y, WZ(z), r]);
const dockD = (x, y, z) => {
  let d = 1;
  for (let i = 0; i < DOCK.length - 1; i++) {
    const a = DOCK[i], b = DOCK[i + 1];
    const by = b[0] - a[0], bz = b[1] - a[1], py = y - a[0], pz = z - a[1];
    const t = clamp((py * by + pz * bz) / (by * by + bz * bz), 0, 1);
    d = Math.min(d, Math.hypot(x, py - by * t, pz - bz * t) - (a[2] + (b[2] - a[2]) * t));
  }
  return d;
};

// ---------------------------------------------------------------- field
export const LOFTS = { trunk, neck, head, fore, hind };
export const info = { part: new Float64Array(7), hoof: 1, base: 1 };
let cy = NaN, cz = NaN, act = [], cuts = [], sts = [];
export function column(y, z) {
  if (y === cy && z === cz) return;
  cy = y; cz = z;
  trunk.prep(y, z); neck.prep(y, z); head.prep(y, z); fore.prep(y, z); hind.prep(y, z);
  act.length = 0; cuts.length = 0; sts.length = 0;
  for (const m of M) if (Math.abs(y - m.c[1]) < m.R + 0.2 && Math.abs(z - m.c[2]) < m.R + 0.2) act.push(m);
  for (const m of CUT) if (Math.abs(y - m.c[1]) < m.R + 0.05 && Math.abs(z - m.c[2]) < m.R + 0.05) cuts.push(m);
  for (const s of ST) if (y > s.lo[1] && y < s.hi[1] && z > s.lo[2] && z < s.hi[2]) sts.push(s);
}
// Distance at |x| in the prepared column. wantInfo also records per-part distances.
export function at(x, wantInfo = false) {
  x = Math.abs(x);
  const y = cy, z = cz;
  let dT = trunk.dist(x), dN = neck.dist(x), dH = head.dist(x), dF = fore.dist(x), dB = hind.dist(x);
  if (z > 1.0 && y > 1.45) { // head muscles first so the jaw keeps its edge against the neck
    for (const m of act) if (m.part === 2) dH = smin(dH, ellD(m, x, y, z), m.k);
  }
  if (y > 1.36) { const t = Math.min(1, (y - 1.36) / 0.13); dB += t * t * (3 - 2 * t) * 0.16; } // the limb ends under the croup muscles
  const dE = 1;
  let d = smin(dT, dN, 0.12);
  d = smin(d, dH, 0.022);
  d = smin(d, dF, 0.06);
  d = smin(d, dB, 0.06);
  let pT = dT, pN = dN, pF = dF, pB = dB;
  for (const m of act) {
    if (m.part === 2) continue;
    const e = ellD(m, x, y, z);
    d = smin(d, e, m.k);
    if (wantInfo) {
      if (m.part === 0) pT = Math.min(pT, e); else if (m.part === 1) pN = Math.min(pN, e);
      else if (m.part === 3) pF = Math.min(pF, e); else if (m.part === 4) pB = Math.min(pB, e);
    }
  }
  if (dE < 0.2) d = smin(d, dE, 0.03);
  let dK = 1;
  if (z < -0.6 && y > 0.9) { dK = dockD(x, y, z); d = smin(d, dK, 0.03); }
  for (const m of cuts) d = smax(d, -ellD(m, x, y, z), m.k);
  for (const s of sts) d += strokeD(s, x, y, z);
  let hoof = 1;
  if (y < 0.16) {
    hoof = Math.min(hoofD(HOOF[0], x, y, z), hoofD(HOOF[1], x, y, z));
    info.base = d;
    d = smin(d, hoof, 0.004);
  } else info.base = d;
  if (wantInfo) {
    const p = info.part;
    p[0] = pT; p[1] = pN; p[2] = dH; p[3] = pF; p[4] = pB; p[5] = dE; p[6] = dK;
    info.hoof = hoof;
  }
  return d;
}
export const sdf = (x, y, z, w) => { column(y, z); return at(x, w); };
