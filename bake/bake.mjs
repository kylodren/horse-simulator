// Turns the sculpted distance field into a skinned mesh. Runs across all cores.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { J, BI, BONES, H, HEAD_ANGLE, EYE } from '../src/rig.js';
import { column, at, sdf, info, EAR, earPoint } from './sdf.mjs';

const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };

// ------------------------------------------------------------------ grid
function axis(lo, hi, step) {
  const r = []; let p = lo;
  while (p < hi) { r.push(p); p += step(p); }
  r.push(p);
  return Float64Array.from(r);
}
function band(x, regs, def) { // smallest step wins, with soft transitions
  let s = def;
  for (const [a, b, v] of regs) s = Math.min(s, v + Math.max(0, a - x, x - b) * 0.08);
  return s;
}
export function grid(q) {
  return {
    xs: axis(0, 0.36, (x) => q * band(x, [[0, 0.115, 0.0024], [0.1, 0.185, 0.003]], 0.005)),
    ys: axis(-0.012, 2.27, (y) => q * band(y, [[-1, 0.27, 0.003], [1.49, 2.3, 0.0023], [0.45, 0.68, 0.0042]], 0.0054)),
    zs: axis(-1.02, 1.66, (z) => q * band(z, [[1.1, 1.7, 0.0023], [0.41, 0.66, 0.0036], [-0.745, -0.475, 0.0036]], 0.0056)),
  };
}

// ------------------------------------------------------------------ bone assignment
const plane = (b, n) => { const l = Math.hypot(...n); return (y, z) => ((y - J[b][1]) * n[0] + (z - J[b][2]) * n[1]) / l; };
const bis = (a, b, c) => { // plane at joint b between segments a-b and b-c, pointing distally
  const u = norm([J[b][1] - J[a][1], J[b][2] - J[a][2]]), v = norm([J[c][1] - J[b][1], J[c][2] - J[b][2]]);
  return plane(b, [u[0] + v[0], u[1] + v[1]]);
};
const PL = {
  humerus: bis('scapulaL', 'humerusL', 'radiusL'), radius: bis('humerusL', 'radiusL', 'cannonFL'),
  cannonF: bis('radiusL', 'cannonFL', 'pasternFL'), pasternF: bis('cannonFL', 'pasternFL', 'hoofFL'),
  femur: plane('femurL', [-1, 0.12]), tibia: bis('femurL', 'tibiaL', 'cannonHL'),
  cannonH: plane('cannonHL', [-0.72, -0.69]), pasternH: bis('cannonHL', 'pasternHL', 'hoofHL'),
  neck1: plane('neck1', [0.84, 0.54]), neck2: bis('neck1', 'neck2', 'neck3'), neck3: bis('neck2', 'neck3', 'neck4'),
  neck4: bis('neck3', 'neck4', 'neck5'), neck5: bis('neck4', 'neck5', 'head'),
  t2: bis('tail1', 'tail2', 'tail3'), t3: bis('tail2', 'tail3', 'tail4'), t4: bis('tail3', 'tail4', 'tail5'), t5: bis('tail4', 'tail5', 'tail6'),
  t6: plane('tail6', [-1, 0]),
};
function bonesFor(x, y, z) { // -> [[bone, weight]...], smoothing radius
  const L = x >= 0 ? 'L' : 'R', p = info.part;
  const c = [p[0] + 0.004, p[1] + 0.002, p[2] - 0.006, p[3], p[4], p[5] - 0.004, p[6] - 0.004];
  let k = 0; for (let i = 1; i < 7; i++) if (c[i] < c[k]) k = i;
  if (k !== 3 && y < 0.84 && z > 0 && p[3] < 0.03) k = 3;
  if (k === 3 && y > 0.79 && Math.abs(x) < 0.085) return [[['torso', 1]], 0.05]; // breastbone, between the elbows
  if (k !== 4 && y < 0.88 && z < -0.2 && p[4] < 0.05) k = 4;
  if (k === 5) return [[['ear' + L, 1]], 0.012];
  if (k === 6) {
    const b = PL.t6(y, z) > 0 ? 6 : PL.t5(y, z) > 0 ? 5 : PL.t4(y, z) > 0 ? 4 : PL.t3(y, z) > 0 ? 3 : PL.t2(y, z) > 0 ? 2 : 1;
    return [[['tail' + b, 1]], 0.03];
  }
  if (k === 2) return [[['head', 1]], z < 1.2 ? 0.035 : 0.02];
  if (k === 3) {
    if (info.hoof < 0.0012) return [[['hoofF' + L, 1]], 0];
    if (PL.pasternF(y, z) > 0 && y < 0.3) return [[['pasternF' + L, 1]], 0.017];
    if (PL.cannonF(y, z) > 0 && y < 0.6) return [[['cannonF' + L, 1]], y < 0.35 ? 0.018 : 0.026];
    if (PL.radius(y, z) > 0) return [[['radius' + L, 1]], lerp(0.026, 0.05, ss(0.6, 0.85, y))];
    if (PL.humerus(y, z) > 0) return [[['humerus' + L, 0.85], ['torso', 0.15]], 0.06];
    return [[['scapula' + L, 0.72], ['torso', 0.28]], 0.065];
  }
  if (k === 4) {
    if (info.hoof < 0.0012) return [[['hoofH' + L, 1]], 0];
    if (PL.pasternH(y, z) > 0 && y < 0.32) return [[['pasternH' + L, 1]], 0.017];
    if (PL.cannonH(y, z) > 0 && y < 0.72) return [[['cannonH' + L, 1]], y < 0.4 ? 0.018 : 0.024];
    if (PL.tibia(y, z) > 0) return [[['tibia' + L, 1]], lerp(0.024, 0.055, ss(0.66, 0.9, y))];
    if (PL.femur(y, z) > 0) return [[['femur' + L, 0.9], ['pelvis', 0.1]], 0.07];
    return [[['pelvis', 1]], 0.07];
  }
  if (PL.neck1(y, z) > 0 && (k === 1 || y > 1.45)) {
    if (PL.neck5(y, z) > 0) return [[['neck5', 1]], 0.045];
    if (PL.neck4(y, z) > 0) return [[['neck4', 1]], 0.055];
    if (PL.neck3(y, z) > 0) return [[['neck3', 1]], 0.06];
    if (PL.neck2(y, z) > 0) return [[['neck2', 1]], 0.065];
    return [[['neck1', 1]], 0.07];
  }
  const zz = z + (y - 1.45) * 0.12;
  if (zz < -0.38) return [[['pelvis', 1]], 0.07];
  if (zz < -0.12) return [[['lumbar', 1]], 0.08];
  return [[['torso', 1]], 0.075];
}

// Direction the coat lies in, before projection to the surface.
const cA = Math.cos(HEAD_ANGLE), sA = Math.sin(HEAD_ANGLE);
function flow(x, y, z, n) {
  const p = info.part, s = Math.sign(x) || 1, f = [0, 0, 0];
  const w = (d) => Math.exp(-Math.max(d, -0.02) / 0.03);
  const add = (k, a, b, c) => { f[0] += k * a; f[1] += k * b; f[2] += k * c; };
  add(w(p[0]), 0, -0.42, -1);
  add(w(p[1]), 0, -0.85, -0.6);
  const side = Math.abs(n[0]);
  add(w(p[2]) * 1.5, s * 0.25 * side, -sA * 1 + -0.25 * side, cA * (1 - 1.25 * side));
  add(w(p[3]), 0, -1, lerp(-0.12, -0.5, ss(0.95, 1.4, y)));
  add(w(p[4]), 0, -1, lerp(-0.05, -0.55, ss(1.0, 1.4, y)));
  if (p[5] < 0.02) add(w(p[5]) * 2, EAR.ax[0] * s, EAR.ax[1], EAR.ax[2]);
  const d = f[0] * n[0] + f[1] * n[1] + f[2] * n[2];
  return norm([f[0] - d * n[0], f[1] - d * n[1], f[2] - d * n[2]]);
}

const NB = BONES.length;

// ================================================================== worker
if (!isMainThread) {
  const W = workerData;
  const { xs, ys, zs, F, ctr, V, NRM, TAN, MASK, SIG, W0, W1, ADJ, OFF } = W;
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const c = new Int32Array(ctr);
  const f = new Float32Array(F);
  parentPort.on('message', (m) => {
    if (m.op === 'field') {
      const B = 8;
      for (;;) {
        const z0 = Atomics.add(c, 0, B);
        if (z0 >= nz) break;
        const z1 = Math.min(nz, z0 + B);
        for (let y0 = 0; y0 < ny; y0 += B) {
          const y1 = Math.min(ny, y0 + B);
          const zm = (zs[z0] + zs[z1 - 1]) / 2, ym = (ys[y0] + ys[y1 - 1]) / 2;
          const hz = (zs[z1 - 1] - zs[z0]) / 2 + 0.006, hy = (ys[y1 - 1] - ys[y0]) / 2 + 0.006;
          const live = [];
          column(ym, zm);
          for (let x0 = 0; x0 < nx; x0 += B) {
            const x1 = Math.min(nx, x0 + B);
            const d = at((xs[x0] + xs[x1 - 1]) / 2);
            const R = Math.hypot(hz, hy, (xs[x1 - 1] - xs[x0]) / 2 + 0.006);
            const far = d > R * 1.5 + 0.03 || d < -(R * 1.5 + 0.03);
            live.push([x0, x1, far, d]);
          }
          for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) {
            const o = (z * ny + y) * nx;
            let prepped = false;
            for (const [x0, x1, far, d] of live) {
              if (far) { for (let x = x0; x < x1; x++) f[o + x] = d; continue; }
              if (!prepped) { column(ys[y], zs[z]); prepped = true; }
              for (let x = x0; x < x1; x++) f[o + x] = at(xs[x]);
            }
          }
        }
      }
    } else if (m.op === 'verts') {
      const v = new Float32Array(m.V), N = new Float32Array(m.NRM), T = new Float32Array(m.TAN), K = new Float32Array(m.MASK), S = new Float32Array(m.SIG), w0 = new Float32Array(m.W0);
      const n = m.n;
      // fast lookup of the sampled field for occlusion rays
      const inv = (a, lo, hi, M) => { const r = new Int32Array(M + 1); let i = 0; for (let k = 0; k <= M; k++) { const p = lo + ((hi - lo) * k) / M; while (i < a.length - 2 && a[i + 1] < p) i++; r[k] = i; } return r; };
      const M = 1024, ix = inv(xs, 0, 0.36, M), iy = inv(ys, -0.012, 2.27, M), iz = inv(zs, -1.02, 1.66, M);
      const look = (x, y, z) => {
        x = Math.abs(x);
        if (y < 0) return y;
        if (x > 0.35 || y > 2.26 || z < -1.01 || z > 1.65) return 0.3;
        return f[(iz[((z + 1.02) / 2.68 * M) | 0] * ny + iy[((y + 0.012) / 2.282 * M) | 0]) * nx + ix[(x / 0.36 * M) | 0]];
      };
      const dirs = []; const ND = 40;
      for (let i = 0; i < ND; i++) { const ct = Math.sqrt(1 - (i + 0.5) / ND), ph = i * 2.399963; const st = Math.sqrt(1 - ct * ct); dirs.push([st * Math.cos(ph), st * Math.sin(ph), ct]); }
      const e = 0.0011;
      const grad = (x, y, z) => {
        const gx = sdf(x + e, y, z) - at(x - e);
        const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
        const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
        return norm([gx, gy, gz]);
      };
      for (;;) {
        const a = Atomics.add(c, 1, 512);
        if (a >= n) break;
        for (let i = a; i < Math.min(n, a + 512); i++) {
          let x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2], g;
          for (let it = 0; it < 2; it++) {
            g = grad(x, y, z);
            const d = Math.max(-0.003, Math.min(0.003, sdf(x, y, z)));
            x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
          }
          g = grad(x, y, z);
          v[i * 3] = x; v[i * 3 + 1] = y; v[i * 3 + 2] = z;
          N.set(g, i * 3);
          sdf(x, y, z, true);
          const hoof = info.hoof, hb = info.base;
          const [bs, sg] = bonesFor(x, y, z);
          for (const [b, w] of bs) w0[BI[b] * n + i] = w;
          S[i] = sg;
          const t = flow(x, y, z, g);
          T.set(t, i * 3);
          const pe = info.part[5];
          const b = [g[1] * t[2] - g[2] * t[1], g[2] * t[0] - g[0] * t[2], g[0] * t[1] - g[1] * t[0]];
          // occlusion
          let oc = 0;
          for (const q of dirs) {
            const dx = t[0] * q[0] + b[0] * q[1] + g[0] * q[2], dy = t[1] * q[0] + b[1] * q[1] + g[1] * q[2], dz = t[2] * q[0] + b[2] * q[1] + g[2] * q[2];
            let vis = 1;
            for (let s = 0.012; s < 0.5; s *= 1.5) {
              const d = look(x + dx * s, y + dy * s, z + dz * s);
              vis = Math.min(vis, Math.max(0, d / s) * 2.2);
              if (vis <= 0.01) break;
            }
            oc += Math.min(1, vis);
          }
          // curvature at two scales
          let c1 = 0, c2 = 0;
          for (let q = 0; q < 6; q++) {
            const a2 = (q / 6) * 6.28318, ca = Math.cos(a2), sa = Math.sin(a2);
            const ox = t[0] * ca + b[0] * sa, oy = t[1] * ca + b[1] * sa, oz = t[2] * ca + b[2] * sa;
            c1 += sdf(x + ox * 0.006, y + oy * 0.006, z + oz * 0.006);
            c2 += sdf(x + ox * 0.026, y + oy * 0.026, z + oz * 0.026);
          }
          K[i * 6] = oc / ND;
          K[i * 6 + 1] = Math.max(-1, Math.min(1, (hb - hoof) / 0.012));
          K[i * 6 + 2] = Math.max(-1, Math.min(1, (c1 / 6) / 0.0022));
          K[i * 6 + 3] = Math.max(-1, Math.min(1, (c2 / 6) / 0.012));
          const inner = pe < 0.004 ? ss(-0.1, 0.5, g[0] * Math.sign(x) * EAR.fr[0] + g[1] * EAR.fr[1] + g[2] * EAR.fr[2]) : 0;
          K[i * 6 + 4] = inner;
          K[i * 6 + 5] = pe < 0.004 ? 1 : 0;
        }
      }
    } else if (m.op === 'diffuse') {
      const n = m.n, off = new Uint32Array(m.OFF), adj = new Uint32Array(m.ADJ), lam = new Float32Array(m.LAM), w0 = new Float32Array(m.W0);
      let a = new Float32Array(n), b = new Float32Array(n);
      for (;;) {
        const bi = Atomics.add(c, 2, 1);
        if (bi >= NB) break;
        a.set(w0.subarray(bi * n, bi * n + n));
        for (let it = 0; it < m.iters; it++) {
          for (let i = 0; i < n; i++) {
            const l = lam[i];
            if (l === 0) { b[i] = a[i]; continue; }
            let s = 0; const e = off[i + 1];
            for (let j = off[i]; j < e; j++) s += a[adj[j]];
            b[i] = a[i] + l * (s / (e - off[i]) - a[i]);
          }
          const t = a; a = b; b = t;
        }
        w0.set(a, bi * n);
      }
    }
    parentPort.postMessage('ok');
  });
} else {
  // ================================================================ main
  const T0 = performance.now();
  const lap = (s) => console.log(`${((performance.now() - T0) / 1000).toFixed(1)}s  ${s}`);
  const q = Number(process.argv[2] ?? 1.3), name = process.argv[3] ?? 'horse';
  const G = grid(q);
  const nx = G.xs.length, ny = G.ys.length, nz = G.zs.length;
  const F = new SharedArrayBuffer(nx * ny * nz * 4), ctr = new SharedArrayBuffer(16);
  const NW = Math.max(2, availableParallelism() - 3);
  const ws = Array.from({ length: NW }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { ...G, F, ctr } }));
  const run = (msg) => Promise.all(ws.map((w) => new Promise((r, j) => { w.once('message', r); w.once('error', j); w.postMessage(msg); })));
  await run({ op: 'field' });
  lap(`field ${nx}x${ny}x${nz}`);
  const f = new Float32Array(F);

  // Surface nets over the mirrored grid.
  const cx = nx - 1, fx = 2 * nx - 1;
  const X = (i) => (i < cx ? -G.xs[cx - i] : G.xs[i - cx]);
  const id = (i) => (i < cx ? cx - i : i - cx);
  const pos = [], quads = [];
  let prev = new Int32Array(fx * ny).fill(-1), cur = new Int32Array(fx * ny).fill(-1);
  const cor = new Float64Array(8);
  for (let z = 0; z < nz - 1; z++) {
    cur.fill(-1);
    for (let y = 0; y < ny - 1; y++) {
      const o00 = (z * ny + y) * nx, o10 = o00 + nx, o01 = o00 + nx * ny, o11 = o01 + nx;
      for (let i = 0; i < fx - 1; i++) {
        const a = id(i), b = id(i + 1);
        cor[0] = f[o00 + a]; cor[1] = f[o00 + b]; cor[2] = f[o10 + a]; cor[3] = f[o10 + b];
        cor[4] = f[o01 + a]; cor[5] = f[o01 + b]; cor[6] = f[o11 + a]; cor[7] = f[o11 + b];
        let m = 0; for (let k = 0; k < 8; k++) if (cor[k] < 0) m |= 1 << k;
        if (m === 0 || m === 255) continue;
        let sx = 0, sy = 0, sz = 0, c = 0;
        const edge = (p, r) => {
          const u = cor[p], w = cor[r];
          if ((u < 0) === (w < 0)) return;
          const t = u / (u - w);
          sx += lerp(p & 1, r & 1, t); sy += lerp((p >> 1) & 1, (r >> 1) & 1, t); sz += lerp(p >> 2, r >> 2, t); c++;
        };
        edge(0, 1); edge(2, 3); edge(4, 5); edge(6, 7); edge(0, 2); edge(1, 3); edge(4, 6); edge(5, 7); edge(0, 4); edge(1, 5); edge(2, 6); edge(3, 7);
        const vi = pos.length / 3;
        pos.push(lerp(X(i), X(i + 1), sx / c), lerp(G.ys[y], G.ys[y + 1], sy / c), lerp(G.zs[z], G.zs[z + 1], sz / c));
        cur[y * fx + i] = vi;
        const at0 = cor[0] < 0;
        if (y > 0 && z > 0 && at0 !== cor[1] < 0) { // x edge
          const A = vi, B = cur[(y - 1) * fx + i], C = prev[(y - 1) * fx + i], D = prev[y * fx + i];
          quads.push(at0 ? [A, B, C, D] : [A, D, C, B]);
        }
        if (i > 0 && z > 0 && at0 !== cor[2] < 0) { // y edge
          const A = vi, B = cur[y * fx + i - 1], C = prev[y * fx + i - 1], D = prev[y * fx + i];
          quads.push(at0 ? [A, D, C, B] : [A, B, C, D]);
        }
        if (i > 0 && y > 0 && at0 !== cor[4] < 0) { // z edge
          const A = vi, B = cur[y * fx + i - 1], C = cur[(y - 1) * fx + i - 1], D = cur[(y - 1) * fx + i];
          quads.push(at0 ? [A, B, C, D] : [A, D, C, B]);
        }
      }
    }
    const t = prev; prev = cur; cur = t;
  }
  let n = pos.length / 3;
  // keep only the largest connected piece
  const par = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (const [a, b, c, d] of quads) { const r = find(a); par[find(b)] = r; par[find(c)] = r; par[find(d)] = r; }
  const cnt = new Map(); for (let i = 0; i < n; i++) { const r = find(i); cnt.set(r, (cnt.get(r) ?? 0) + 1); }
  const top = [...cnt].sort((a, b) => b[1] - a[1]);
  const keep = top[0][0], map = new Int32Array(n).fill(-1), p2 = [];
  for (let i = 0; i < n; i++) if (find(i) === keep) { map[i] = p2.length / 3; p2.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
  const Q = quads.filter((q) => map[q[0]] >= 0).map((q) => q.map((a) => map[a]));
  n = p2.length / 3;
  lap(`mesh ${n} verts, ${Q.length * 2} tris, dropped ${top.length - 1} loose bits (${top.slice(1, 5).map((t) => t[1])})`);

  const sab = (k) => new SharedArrayBuffer(k * 4);
  const V = sab(n * 3), NRM = sab(n * 3), TAN = sab(n * 3), MASK = sab(n * 6), SIG = sab(n), W0 = sab(n * NB);
  new Float32Array(V).set(p2);
  await run({ op: 'verts', n, V, NRM, TAN, MASK, SIG, W0 });
  lap('normals, occlusion, coat direction');

  // adjacency
  const v = new Float32Array(V);
  const deg = new Uint32Array(n + 1);
  for (const q of Q) for (let k = 0; k < 4; k++) deg[q[k] + 1] += 2;
  for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const OFF = sab(n + 1), ADJ = sab(deg[n]), LAM = sab(n);
  const off = new Uint32Array(OFF); off.set(deg);
  const adj = new Uint32Array(ADJ), fill = Uint32Array.from(deg);
  for (const q of Q) for (let k = 0; k < 4; k++) { adj[fill[q[k]]++] = q[(k + 1) & 3]; adj[fill[q[k]]++] = q[(k + 3) & 3]; }
  const iters = Math.round(560 / (q * q)), lam = new Float32Array(LAM), S = new Float32Array(SIG);
  for (let i = 0; i < n; i++) {
    let h2 = 0; const c = off[i + 1] - off[i];
    for (let j = off[i]; j < off[i + 1]; j++) { const a = adj[j] * 3; h2 += (v[a] - v[i * 3]) ** 2 + (v[a + 1] - v[i * 3 + 1]) ** 2 + (v[a + 2] - v[i * 3 + 2]) ** 2; }
    h2 /= c;
    lam[i] = Math.min(0.92, (S[i] * S[i] * 2) / (iters * h2));
  }
  { // feather the smoothing radius itself so it has no hard edges
    let a = lam, b = new Float32Array(n);
    for (let it = 0; it < 14; it++) { for (let i = 0; i < n; i++) { if (S[i] === 0) { b[i] = 0; continue; } let s = 0; for (let j = off[i]; j < off[i + 1]; j++) s += a[adj[j]]; b[i] = 0.5 * a[i] + 0.5 * s / (off[i + 1] - off[i]); } const t = a; a = b; b = t; }
    if (a !== lam) lam.set(a);
  }
  { // soften sampling noise in the occlusion and wide curvature
    const K = new Float32Array(MASK);
    for (const [ch, its] of [[0, 10], [3, 6], [2, 1]]) {
      let a = new Float32Array(n), b = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = K[i * 6 + ch];
      for (let it = 0; it < its; it++) { for (let i = 0; i < n; i++) { let s = 0; for (let j = off[i]; j < off[i + 1]; j++) s += a[adj[j]]; b[i] = 0.4 * a[i] + 0.6 * s / (off[i + 1] - off[i]); } const t = a; a = b; b = t; }
      for (let i = 0; i < n; i++) K[i * 6 + ch] = a[i];
    }
  }
  await run({ op: 'diffuse', n, OFF, ADJ, LAM, W0, iters });
  lap('bone weights');
  ws.forEach((w) => w.terminate());

  // ---------------------------------------------------------------- pack
  const w0 = new Float32Array(W0), N = new Float32Array(NRM), T = new Float32Array(TAN), K = new Float32Array(MASK);
  // Ears: thin two-sided shells whose base normals melt into the head.
  const ear = { p: [], n: [], t: [], k: [], b: [], q: [] };
  {
    const NT = 84, NA = 40, LP = NA * 2, sub3 = (a, b) => a.map((q, i) => q - b[i]);
    const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const U = (j) => (j < NA ? -1 + (2 * (j + 0.5)) / NA : 1 - (2 * (j - NA + 0.5)) / NA);
    const P = (t, j) => { // closed loop: outer sheet one way, inner sheet back
      j = ((j % LP) + LP) % LP;
      return earPoint(Math.min(1, Math.max(0, t)), Math.sin((U(j) * Math.PI) / 2), j < NA ? 0 : 1);
    };
    for (const s of [1, -1]) {
      const o = ear.p.length;
      for (let i = 0; i <= NT; i++) for (let j = 0; j < LP; j++) {
        const t = i / NT, p = P(t, j), u = U(j), inner = j >= NA ? 1 : 0;
        const du = sub3(P(t, j + 1), P(t, j - 1)), dt = sub3(P(t + 0.006, j), P(t - 0.006, j));
        let N = norm(crs(dt, du));
        const e = 0.003, g = norm([sdf(p[0] + e, p[1], p[2]) - sdf(p[0] - e, p[1], p[2]), sdf(p[0], p[1] + e, p[2]) - sdf(p[0], p[1] - e, p[2]), sdf(p[0], p[1], p[2] + e) - sdf(p[0], p[1], p[2] - e)]);
        const d = sdf(p[0], p[1], p[2]), m = inner ? 0 : 1 - ss(0.0, 0.026, d);
        ear.raw ??= []; ear.raw.push([N, g, m, norm(dt), s]);
        ear.p.push([p[0] * s, p[1], p[2]]);
        const uu = Math.abs(u), ao = inner ? lerp(0.12, 0.7, ss(0.05, 1, t) * 0.6 + 0.4 * ss(0.5, 1, uu)) : lerp(0.75, 0.95, t);
        ear.k.push([ao, -1, 0, 0, inner * (1 - ss(0.8, 1, uu) * 0.6), 1]);
        const w = ss(-0.004, 0.03, d);
        ear.b.push([[s > 0 ? 'earL' : 'earR', w], ['head', 1 - w]]);
        if (i < NT) { const a = o + i * LP + j, b = o + i * LP + ((j + 1) % LP), c2 = a + LP, d2 = b + LP; ear.q.push(s > 0 ? [a, c2, d2, b] : [a, b, d2, c2]); }
      }
    }
    // orient normals outward: the middle of the outer sheet must face away from the opening
    const mid = Math.round(NT * 0.4) * LP + (NA >> 1), flip = ear.raw[mid][0].reduce((a, q, k) => a + q * EAR.fr[k], 0) > 0 ? -1 : 1;
    for (const [N0, g, m, t, s] of ear.raw) {
      const N = norm(N0.map((q, k) => lerp(q * flip, g[k], m))), dn = t[0] * N[0] + t[1] * N[1] + t[2] * N[2], T2 = norm(t.map((q, k) => q - dn * N[k]));
      ear.n.push([N[0] * s, N[1], N[2]]); ear.t.push([T2[0] * s, T2[1], T2[2]]);
    }
    let vote = 0;
    for (const [a, b, c] of ear.q) { const f = crs(sub3(ear.p[b], ear.p[a]), sub3(ear.p[c], ear.p[a])), N = ear.n[a]; vote += Math.sign(f[0] * N[0] + f[1] * N[1] + f[2] * N[2]); }
    if (vote < 0) ear.q = ear.q.map((q) => q.slice().reverse());
  }
  const nb = n; n += ear.p.length;
  const vAll = new Float32Array(n * 3); vAll.set(v); ear.p.forEach((p, i) => vAll.set(p, (nb + i) * 3));
  const oP = new Int16Array(n * 4), oN = new Int16Array(n * 4), oT = new Int8Array(n * 4), oB = new Uint8Array(n * 8), oW = new Uint16Array(n * 8), oM = new Int8Array(n * 8);
  const PS = 32767 / 2.5, s16 = (x) => Math.max(-32767, Math.min(32767, Math.round(x)));
  const c8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
  ear.p.forEach((p, e) => {
    const i = nb + e;
    for (let k = 0; k < 3; k++) { oP[i * 4 + k] = s16(p[k] * PS); oN[i * 4 + k] = s16(ear.n[e][k] * 32767); oT[i * 4 + k] = c8(ear.t[e][k]); }
    oT[i * 4 + 3] = 127;
    ear.b[e].forEach(([b, w], k) => { oB[i * 8 + k] = BI[b]; oW[i * 8 + k] = Math.round(w * 65535); });
    ear.k[e].forEach((q, k) => (oM[i * 8 + k] = c8(q)));
  });
  ear.q.forEach((q) => Q.push(q.map((a) => a + nb)));
  for (let i = 0; i < nb; i++) {
    for (let k = 0; k < 3; k++) { oP[i * 4 + k] = s16(v[i * 3 + k] * PS); oN[i * 4 + k] = s16(N[i * 3 + k] * 32767); oT[i * 4 + k] = c8(T[i * 3 + k]); }
    oT[i * 4 + 3] = 127;
    const l = [];
    for (let b = 0; b < NB; b++) { const w = w0[b * nb + i]; if (w > 0.002) l.push([b, w]); }
    l.sort((a, b) => b[1] - a[1]);
    const lim = l.length > 8 ? l[8][1] : 0; // fade the smallest to zero so truncation never pops
    const u = l.slice(0, 8).map(([b, w]) => [b, w - lim]);
    const sum = u.reduce((a, b) => a + b[1], 0);
    let rest = 65535;
    u.forEach(([b, w], k) => { const t = Math.round((w / sum) * 65535); oB[i * 8 + k] = b; oW[i * 8 + k] = t; rest -= t; });
    oW[i * 8] += rest;
    for (let k = 0; k < 6; k++) oM[i * 8 + k] = c8(K[i * 6 + k]);
  }
  const idx = new Uint32Array(Q.length * 6);
  Q.forEach(([a, b, c, d], i) => {
    const u = vAll, D = (p, q) => (u[p * 3] - u[q * 3]) ** 2 + (u[p * 3 + 1] - u[q * 3 + 1]) ** 2 + (u[p * 3 + 2] - u[q * 3 + 2]) ** 2;
    idx.set(D(a, c) <= D(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d], i * 6);
  });
  // coarse field for hair collision, in the rest pose
  const cg = { o: [-0.36, 0, -1.02], s: 0.02, n: [37, 116, 136] };
  const col = new Int16Array(cg.n[0] * cg.n[1] * cg.n[2]);
  for (let z = 0; z < cg.n[2]; z++) for (let y = 0; y < cg.n[1]; y++) { column(cg.o[1] + y * cg.s, cg.o[2] + z * cg.s); for (let x = 0; x < cg.n[0]; x++) col[(z * cg.n[1] + y) * cg.n[0] + x] = s16(at(cg.o[0] + x * cg.s) * 20000); }

  const parts = { position: oP, normal: oN, tangent: oT, bones: oB, weights: oW, masks: oM, index: idx, collide: col };
  const head = { verts: n, tris: idx.length / 3, posScale: 2.5, collide: cg, buffers: {} };
  let o = 0; const chunks = [];
  for (const [k, a] of Object.entries(parts)) {
    head.buffers[k] = { offset: o, length: a.length, type: a.constructor.name };
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4;
    chunks.push(b, Buffer.alloc(pad)); o += b.length + pad;
  }
  const out = fileURLToPath(new URL('../public/data/', import.meta.url));
  mkdirSync(out, { recursive: true });
  const packed = gzipSync(Buffer.concat(chunks), { level: 9 }); head.packed = packed.length; // unpacked again in src/load.js
  writeFileSync(`${out}${name}.bin`, packed);
  writeFileSync(`${out}${name}.json`, JSON.stringify(head));
  lap(`wrote ${name}.bin ${(o / 1e6).toFixed(1)} MB, ${(packed.length / 1e6).toFixed(1)} MB packed`);
}
