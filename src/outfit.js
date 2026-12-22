// Holiday outfit: a velvet rug and candy-striped leg wraps cut from the horse's own surface so they move with it,
// an evergreen wreath with bells round the neck, a bow on the tail, and a Santa hat or antlers.
import * as THREE from 'three';
import { J, BI } from './rig.js';
import { BODY_PARS, NOISE_GLSL } from './skin.js';

const { sin, cos, min, max, abs, hypot, PI, sqrt, floor, exp } = Math, TAU = PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ss = (a, b, x) => { const t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 2412; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const RUG = { front: 0.3, back: -0.73, trim: 0.05 }, WRAP = { fore: [0.262, 0.482], hind: [0.272, 0.552], cuff: 0.03 };
const hem = (z) => (z > -0.1 ? lerp(0.975, 1.0, ss(-0.1, 0.3, z)) : lerp(0.975, 1.09, ss(-0.1, -0.73, z)));

// ------------------------------------------------------------------ cloth cut from the body surface
function inside(y, z) { // how far inside the nearest edge of the cloth, and which piece: 0 rug, 1 leg wrap
  if (y < 0.62) { const [a, b] = z > 0 ? WRAP.fore : WRAP.hind; return [min(y - a, b - y), 1]; }
  if (y < 0.9) return [-1, 0];
  const end = min(RUG.front - z, z - RUG.back), low = y - hem(z), r = 0.13, p = max(r - end, 0), q = max(r - low, 0);
  return [p > 0 && q > 0 ? r - hypot(p, q) : min(end, low), 0];
}
function cut(body, light) {
  const { position, normal } = body.raw, K = 2.5 / 32767, src = light.index.array, id = new Map(), pick = [], tri = [], E = [], kind = [];
  const at = (v) => { let i = id.get(v); if (i === undefined) { const [e, k] = inside(position[v * 4 + 1] * K, position[v * 4 + 2] * K); i = e > -0.014 ? pick.push(v) - 1 : -1; id.set(v, i); if (i >= 0) { E.push(e); kind.push(k); } } return i; };
  for (let i = 0; i < src.length; i += 3) { const a = at(src[i]), b = at(src[i + 1]), c = at(src[i + 2]); if (a >= 0 && b >= 0 && c >= 0) tri.push(a, b, c); }
  const n = pick.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), Q = new Float32Array(n * 3), off = new Float32Array(n), pull = new Float32Array(n), side = new Float32Array(n), wide = new Map();
  pick.forEach((v, i) => { for (let k = 0; k < 3; k++) { P[i * 3 + k] = position[v * 4 + k] * K; N[i * 3 + k] = normal[v * 4 + k] / 32767; } });
  for (let i = 0; i < n; i++) if (!kind[i]) { const b = floor(P[i * 3 + 2] / 0.025), x = abs(P[i * 3]), w = wide.get(b); if (!w || x > w[0]) wide.set(b, [x, P[i * 3 + 1]]); }
  for (let i = 0; i < n; i++) {
    off[i] = kind[i] ? 0.0015 + 0.005 * ss(-0.002, 0.012, E[i]) : 0.002 + 0.009 * ss(-0.002, 0.03, E[i]);
    if (!kind[i]) { const [x, y] = wide.get(floor(P[i * 3 + 2] / 0.025)); pull[i] = ss(0.0, 0.13, y - P[i * 3 + 1]); side[i] = (P[i * 3] < 0 ? -1 : 1) * (x + 0.016); } // below the widest part of the barrel cloth hangs straight down
    for (let k = 0; k < 3; k++) Q[i * 3 + k] = P[i * 3 + k] + N[i * 3 + k] * off[i];
  }
  // stretch the cloth over hollows: relax it, never letting it sink into the horse
  const start = new Uint32Array(n + 1); for (const a of tri) start[a + 1] += 2; for (let i = 0; i < n; i++) start[i + 1] += start[i]; const fill = start.slice(), nb = new Uint32Array(tri.length * 2);
  for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]]; nb[fill[a]++] = b; nb[fill[a]++] = c; nb[fill[b]++] = a; nb[fill[b]++] = c; nb[fill[c]++] = a; nb[fill[c]++] = b; }
  for (let it = 0; it < 34; it++) for (let i = 0; i < n; i++) {
    const s = start[i], e = start[i + 1], o = i * 3; if (s === e || E[i] < 0) continue; let x = 0, y = 0, z = 0; for (let k = s; k < e; k++) { const q = nb[k] * 3; x += Q[q]; y += Q[q + 1]; z += Q[q + 2]; }
    const m = 1 / (e - s), f = kind[i] ? 0.35 : 0.6; x = lerp(Q[o], x * m, f); y = lerp(Q[o + 1], y * m, f * 0.6); z = lerp(Q[o + 2], z * m, f * 0.6); x = lerp(x, side[i], pull[i] * 0.4);
    const d = (x - P[o]) * N[o] + (y - P[o + 1]) * N[o + 1] + (z - P[o + 2]) * N[o + 2], u = max(0, off[i] - d); Q[o] = x + N[o] * u; Q[o + 1] = y + N[o + 1] * u; Q[o + 2] = z + N[o + 2] * u;
  }
  for (let i = 0; i < n; i++) if (!kind[i] && E[i] > 0) E[i] = max(1e-4, inside(Q[i * 3 + 1], Q[i * 3 + 2])[0]); // measure again now the cloth has settled, so the piping runs straight
  const C = new Float32Array(n * 4), bA = new Uint8Array(n * 4), bB = new Uint8Array(n * 4), wA = new Uint16Array(n * 4), wB = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 3, v = pick[i] * 8, y = P[o + 1], z = P[o + 2], e = max(0, E[i]);
    let fat; // fur trim is plump; the hanging edge falls in soft folds
    if (kind[i]) { const t = e / WRAP.cuff; fat = t < 1 ? 0.008 * sqrt(max(0, 1 - (2 * t - 1) ** 2)) : 0; }
    else { const t = e / RUG.trim; fat = (t < 1 ? 0.014 * sqrt(max(0, 1 - (2 * t - 1) ** 2)) : 0) + pull[i] * (1 - ss(0.02, 0.26, y - hem(z))) * (0.009 * sin(z * 44 + 1) + 0.005 * sin(z * 79 + 2 * y)); }
    for (let k = 0; k < 3; k++) Q[o + k] += N[o + k] * fat;
    for (let k = 0; k < 4; k++) { bA[i * 4 + k] = body.bones[v + k]; bB[i * 4 + k] = body.bones[v + 4 + k]; wA[i * 4 + k] = body.weights[v + k]; wB[i * 4 + k] = body.weights[v + 4 + k]; }
    if (kind[i]) { const [lx, lz] = z > 0 ? [0.144, 0.463] : [0.135, -0.655], a = P[o] - lx * Math.sign(P[o]), b = z - lz, l = hypot(a, b) || 1; C.set([E[i], 1, a / l, b / l], i * 4); }
    else C.set([E[i], 0, Q[o + 2], Math.atan2(Q[o], Q[o + 1] - 1.12) * 0.29], i * 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Q, 3)); g.setIndex(tri); g.computeVertexNormals();
  g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setAttribute('bA', new THREE.BufferAttribute(bA, 4)); g.setAttribute('bB', new THREE.BufferAttribute(bB, 4)); g.setAttribute('wA', new THREE.BufferAttribute(wA, 4, true)); g.setAttribute('wB', new THREE.BufferAttribute(wB, 4, true));
  return g;
}
function clothMaterial(pose) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.82, sheen: 1, sheenRoughness: 0.45, sheenColor: '#5a1512', side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, pose.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BODY_PARS}\nattribute vec4 aC; varying vec4 vC; varying vec3 vP;`)
      .replace('#include <beginnormal_vertex>', 'vec3 cP = position, cN = normal, cT = vec3(1.0, 0.0, 0.0); horseSkin(cP, cN, cT); vec3 objectNormal = cN; vC = aC; vP = position;')
      .replace('#include <begin_vertex>', 'vec3 transformed = cP;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vC; varying vec3 vP; float isFur; ${NOISE_GLSL}
      float bar(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
      float flake(vec2 p) { // six arms, each with two pairs of branches
        float a = abs(mod(atan(p.y, p.x) + 0.5236, 1.0472) - 0.5236); vec2 q = length(p) * vec2(cos(a), sin(a));
        return min(min(bar(q, vec2(0.0), vec2(1.0, 0.0)), bar(q, vec2(0.42, 0.0), vec2(0.60, 0.27))), bar(q, vec2(0.70, 0.0), vec2(0.82, 0.18)));
      }`)
      .replace('#include <color_fragment>', `
        if (vC.x < 0.0) discard;
        float e = vC.x, px = fwidth(e) + 1e-5; vec3 red = vec3(0.36, 0.010, 0.016), white = vec3(0.80, 0.77, 0.71), gold = vec3(0.72, 0.42, 0.10), c;
        float gilt = 0.0;
        if (vC.y > 0.5) {
          float a = atan(vC.w, vC.z) / 6.2832, st = abs(fract(a * 2.0 + vP.y * 13.0) - 0.5) * 2.0, w = fwidth(vP.y) * 26.0 + 0.02; if (w > 0.8) w = 0.8;
          c = mix(red * 1.1, white * 0.95, smoothstep(0.5 - w, 0.5 + w, st)); isFur = 1.0 - smoothstep(${WRAP.cuff.toFixed(3)} - px, ${WRAP.cuff.toFixed(3)} + px, e);
          c *= 0.86 + 0.14 * abs(sin(vP.y * 210.0 + a * 6.2832)); // turns of the bandage
        } else {
          isFur = 1.0 - smoothstep(${RUG.trim.toFixed(3)} - px, ${RUG.trim.toFixed(3)} + px, e);
          float pipe = smoothstep(0.0045, 0.0045 - px * 1.5 - 0.0005, abs(e - ${(RUG.trim + 0.014).toFixed(3)}));
          vec2 g = vC.zw / vec2(0.15, 0.17); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 id = floor(g), q = (fract(g) - 0.5) * vec2(0.15, 0.17); float R = 0.036 + 0.014 * h31(vec3(id, 3.0)), d = flake(q / R) * R, f = fwidth(vC.z) + fwidth(vC.w);
          float fl = smoothstep(0.0021 + f * 0.6, 0.0021 - f * 0.4, d) * step(length(q), R * 1.1) * smoothstep(0.075, 0.095, e);
          gilt = max(pipe, fl); c = red * (0.82 + 0.36 * fbm(vP * 60.0)); c = mix(c, gold, gilt);
        }
        float tuft = fbm(vP * 260.0); c = mix(c, white * (0.72 + 0.46 * tuft), isFur);
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.85, 0.34, gilt), 0.95, isFur);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.85 * gilt;')
      .replace('#include <normal_fragment_maps>', `if (isFur > 0.0) { vec3 k = vP * 150.0; normal = normalize(normal + isFur * 1.1 * (vec3(vnoise(k), vnoise(k + 17.0), vnoise(k + 41.0)) - 0.5)); }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= (1.0 - isFur) * (1.0 - gilt);');
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}

// ------------------------------------------------------------------ solid pieces, gathered into one mesh each
const RED = '#8f0b14', GOLD = '#d8a03c', FIR = ['#1d3a1b', '#2a4f24', '#3a6430', '#254622'], CREAM = '#e6dfd0', BROWN = '#5b4129';
class Heap { // vertices with colour and finish; `t` is the place along the wreath, `hang` how loosely it hangs
  p = []; n = []; c = []; f = []; w = []; ix = [];
  add(geo, color, { rough = 0.6, metal = 0, fur = 0, t = 0, hang = 0, m = null, shade = null } = {}) {
    if (m) geo.applyMatrix4(m); const P = geo.attributes.position, N = geo.attributes.normal, o = this.p.length / 3, col = new THREE.Color(color);
    for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); const k = shade ? shade(i, P) : 1; if (k?.isColor) this.c.push(k.r, k.g, k.b); else this.c.push(col.r * k, col.g * k, col.b * k); this.f.push(rough, metal, fur); this.w.push(t, hang); }
    if (geo.index) for (const i of geo.index.array) this.ix.push(o + i); else for (let i = 0; i < P.count; i++) this.ix.push(o + i);
  }
  get geometry() { const g = new THREE.BufferGeometry(), a = (k, v, s) => g.setAttribute(k, new THREE.Float32BufferAttribute(v, s)); a('position', this.p, 3); a('normal', this.n, 3); a('color', this.c, 3); a('aF', this.f, 3); a('aW', this.w, 2); g.setIndex(this.ix); return g; }
}
function strip(mid, wide, cols = 6) { // ribbon through points `mid`, spread along `wide`
  const p = [], ix = [], n = cols + 1; mid.forEach((c, i) => { for (let k = 0; k <= cols; k++) { const s = (k / cols) * 2 - 1, w = wide[i], b = 0.006 * (1 - s * s); p.push(c.x + w.x * s, c.y + w.y * s, c.z + w.z * s + b); } });
  for (let i = 0; i < mid.length - 1; i++) for (let k = 0; k < cols; k++) { const a = i * n + k; ix.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); g.userData.n = n; return g;
}
function bow(heap, m, size, more = {}) { // x across, y up, z towards you
  const M = m.clone().multiply(new THREE.Matrix4().makeScale(size, size, size)), red = new THREE.Color(RED), gold = new THREE.Color(GOLD), edge = (n, rows, both) => (i) => { const k = i % n, u = floor(i / n) / rows, d = both ? (1 - cos(u * TAU)) / 2 : u; return (k === 0 || k === n - 1 ? gold : red).clone().multiplyScalar(lerp(0.4, 1.05, ss(0, 0.55, d))); }; // darker where it is gathered into the knot
  for (const s of [1, -1]) {
    const mid = [], w = []; for (let i = 0; i <= 28; i++) { const a = (i / 28) * TAU, r = (1 - cos(a)) / 2, x = 0.008 + 0.125 * r; mid.push(V(s * x, 0.028 * r + 0.012 * r * sin(a), 0.012 + 0.036 * sin(a) * sqrt(r + 0.02))); w.push(V(-s * 0.006 * r, lerp(0.013, 0.037, ss(0, 0.6, r)), 0)); }
    let g = strip(mid, w); heap.add(g, RED, { rough: 0.72, ...more, m: M, shade: edge(g.userData.n, 28, true) });
    const tm = [], tw = []; for (let i = 0; i <= 16; i++) { const u = i / 16; tm.push(V(s * (0.006 + 0.075 * u), -0.01 - 0.2 * u + 0.012 * sin(u * 7), 0.014 + 0.02 * sin(u * 5.5))); tw.push(V(lerp(0.011, 0.026, u), s * 0.008 * u, 0.006 * sin(u * 6))); }
    g = strip(tm, tw); heap.add(g, RED, { rough: 0.72, ...more, m: M, shade: edge(g.userData.n, 16, false) });
  }
  const k = new THREE.SphereGeometry(1, 16, 12); k.scale(0.021, 0.024, 0.018); k.translate(0, 0, 0.022); heap.add(k, RED, { rough: 0.5, ...more, m: M });
}

// Points around the base of the neck, resting on the skin.
const LOOP = 64;
function collar(body) {
  const { position } = body.raw, K = 2.5 / 32767, c = V(0, 1.45, 0.7), D = V(0, -0.69, 0.724), up = V(0, 0.724, 0.69), best = Array.from({ length: LOOP }, () => [0, -1]);
  for (let v = 0; v < position.length / 4; v++) {
    const x = position[v * 4] * K, y = position[v * 4 + 1] * K - c.y, z = position[v * 4 + 2] * K - c.z, h = y * up.y + z * up.z; if (abs(h) > 0.012) continue;
    const d = y * D.y + z * D.z, r = hypot(x, d); if (r > 0.5) continue; const b = floor(((Math.atan2(d, x) / TAU + 1) % 1) * LOOP) % LOOP; if (r > best[b][0]) best[b] = [r, v];
  }
  for (let b = 0; b < LOOP; b++) if (best[b][1] < 0) best[b] = best[(b + LOOP - 1) % LOOP];
  let r = best.map((b) => b[0]); for (let i = 0; i < 6; i++) r = r.map((x, k) => max(x, (r[(k + 1) % LOOP] + r[(k + LOOP - 1) % LOOP] + 2 * x) / 4));
  const out = { p: new Float32Array(LOOP * 3), n: new Float32Array(LOOP * 3), idx: new Uint8Array(LOOP * 8), wts: new Float32Array(LOOP * 8), r };
  for (let b = 0; b < LOOP; b++) {
    const a = ((b + 0.5) / LOOP) * TAU, v = best[b][1], lift = r[b] + 0.024 + 0.016 * max(0, sin(a)), q = V(cos(a) * lift, 0, 0).addScaledVector(D, sin(a) * lift).add(c), o = V(cos(a), 0, 0).addScaledVector(D, sin(a));
    q.toArray(out.p, b * 3); o.toArray(out.n, b * 3); for (let k = 0; k < 8; k++) { out.idx[b * 8 + k] = body.bones[v * 8 + k]; out.wts[b * 8 + k] = body.weights[v * 8 + k] / 65535; }
  }
  return out;
}
function wreath(reach) { // built around a straight line: x along it, y outward, z up the neck; the shader bends it round the neck
  const h = new Heap(), M = new THREE.Matrix4(), thick = (t) => 0.036 + 0.018 * max(0, sin(t * TAU)) ** 2;
  { // dark core
    const p = [], n = [], ix = [], ts = [], A = 10; for (let i = 0; i <= 96; i++) for (let j = 0; j <= A; j++) { const a = (j / A) * TAU, r = thick(i / 96) * 0.72; p.push(0, cos(a) * r, sin(a) * r); n.push(0, cos(a), sin(a)); ts.push(i / 96); }
    for (let i = 0; i < 96; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); h.add(g, '#0a160a', { rough: 1 }); ts.forEach((t, i) => { h.w[i * 2] = t; });
  }
  const col = new THREE.Color(), share = [0]; for (let i = 0; i < LOOP; i++) share.push(share[i] + reach[i] * thick((i + 0.5) / LOOP)); // more sprigs where the wreath is longer and fatter
  const place = (f) => { const s = f * share[LOOP]; let i = 0; while (i < LOOP - 1 && share[i + 1] < s) i++; return (i + (s - share[i]) / (share[i + 1] - share[i])) / LOOP; };
  for (let i = 0; i < 1700; i++) { // sprigs of needles
    const t = place((i + rnd()) / 1700), a = rnd() * TAU, r = thick(t) * (0.5 + 0.35 * rnd()), out = V(0, cos(a), sin(a)), d = out.clone().multiplyScalar(0.5 + 0.35 * rnd()).add(V((rnd() < 0.5 ? -1 : 1) * (0.5 + 0.5 * rnd()), (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7)).normalize();
    const u = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d).normalize(), w = d.clone().cross(u), len = 0.042 + 0.02 * rnd(), p = [], n = [], shade = []; col.set(FIR[i % 4]);
    for (let k = 0; k < 20; k++) {
      const f = k / 20, q = k * 2.4, s = u.clone().multiplyScalar(cos(q)).addScaledVector(w, sin(q)), b = out.clone().multiplyScalar(r).addScaledVector(d, len * f), dir = d.clone().multiplyScalar(0.75).addScaledVector(s, 0.8 * (1 - 0.5 * f)).normalize(), tip = b.clone().addScaledVector(dir, 0.021 + 0.009 * rnd()), x = dir.clone().cross(out).normalize().multiplyScalar(0.0016), nn = out.clone().multiplyScalar(0.8).add(s).normalize();
      for (const [q2, sh] of [[b.clone().add(x), 0.5], [b.clone().sub(x), 0.5], [tip, 1.55]]) { p.push(q2.x, q2.y, q2.z); n.push(nn.x, nn.y, nn.z); shade.push(sh * (0.8 + 0.4 * f)); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); h.add(g, col, { rough: 0.7, t, shade: (k) => shade[k] });
  }
  const spot = (t, a, out) => { const r = thick(t) + out; return M.makeTranslation(0, cos(a) * r, sin(a) * r).clone(); };
  for (let i = 0; i < 26; i++) { // baubles and bells, turn about, clear of the bow
    const t = (i + 0.5) / 26, a = [0.75, -0.65, 0.1][i % 3] + (rnd() - 0.5) * 0.3; if (abs(t - 0.25) < 0.035) continue;
    if (i % 2) { h.add(new THREE.SphereGeometry(0.0205, 20, 16), i % 4 === 1 ? '#a50d18' : '#d9d5cc', { rough: 0.14, metal: i % 4 === 1 ? 0.55 : 0.9, t, hang: 0.6, m: spot(t, a, 0.006) }); }
    else { // jingle bell: a brass ball with a dark slit and a waist
      const g = new THREE.SphereGeometry(0.021, 26, 20), P = g.attributes.position, brass = new THREE.Color(GOLD), dark = new THREE.Color('#1a1206'), pos = Array.from({ length: P.count }, (_, k) => [P.getX(k), P.getY(k), P.getZ(k)]);
      h.add(g, GOLD, { rough: 0.22, metal: 1, t, hang: 1, m: spot(t, a, 0.008), shade: (k) => (pos[k][1] > -0.004 && (abs(pos[k][0]) < 0.0028 || abs(pos[k][2]) < 0.0028) && hypot(pos[k][0], pos[k][2]) < 0.0185 ? dark : abs(pos[k][1] + 0.006) < 0.0018 ? brass.clone().multiplyScalar(0.55) : brass) });
    }
  }
  for (let i = 0; i < 34; i++) { const t = rnd(), a = (rnd() - 0.5) * 2.6; if (abs(t - 0.25) < 0.03) continue; for (let k = 0; k < 3; k++) { const m = spot(t, a + (k - 1) * 0.2, 0.004 + 0.004 * rnd()); m.elements[12] += (rnd() - 0.5) * 0.016; h.add(new THREE.SphereGeometry(0.0068, 10, 8), '#b0101a', { rough: 0.25, t, m }); } } // holly berries
  bow(h, new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 0, 1), V(0, 1, 0)).setPosition(0, thick(0.25) + 0.004, 0.0), 1.05, { t: 0.25, hang: 0.25 });
  return h.geometry;
}
const HAT = { at: V(0, 2.047, 1.076), rx: 0.087, rz: 0.096, tilt: -0.05 };
function hatBrim() { // rolled fur band
  const h = new Heap(), g = new THREE.TorusGeometry(1, 0.27, 18, 64).rotateX(PI / 2); g.scale(HAT.rx, 0.092, HAT.rz); h.add(g, CREAM, { rough: 0.95, fur: 1, m: new THREE.Matrix4().makeRotationX(HAT.tilt) }); return h.geometry;
}
function hatCone() { // x: 0 brim to 1 tip, y: angle; the shader bends it towards the bobble
  const p = [], n = [], ix = [], R = 30, A = 36; for (let i = 0; i <= R; i++) for (let j = 0; j <= A; j++) { p.push(i / R, (j / A) * TAU, 0); n.push(0, 1, 0); }
  for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, b = a + A + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setIndex(ix); const h = new Heap(); h.add(g, RED, { rough: 0.8 }); return h.geometry;
}
function bobble() { const h = new Heap(); h.add(new THREE.IcosahedronGeometry(0.034, 5), CREAM, { rough: 0.95, fur: 1 }); return h.geometry; }
function antlers() {
  const h = new Heap(), limb = (pts, r0, r1) => { const c = new THREE.CatmullRomCurve3(pts), n = 22, g = new THREE.TubeGeometry(c, n, 1, 9, false), P = g.attributes.position; for (let i = 0; i <= n; i++) { const o = c.getPointAt(i / n), r = lerp(r0, r1, (i / n) ** 1.2); for (let k = 0; k <= 9; k++) { const q = i * 10 + k; P.setXYZ(q, o.x + (P.getX(q) - o.x) * r, o.y + (P.getY(q) - o.y) * r, o.z + (P.getZ(q) - o.z) * r); } } h.add(g, BROWN, { rough: 0.75, shade: (q) => 0.75 + 0.75 * (floor(q / 10) / n) }); const e = new THREE.SphereGeometry(r1, 8, 6); e.translate(...pts.at(-1).toArray()); h.add(e, BROWN, { rough: 0.7, shade: () => 1.5 }); };
  for (const s of [1, -1]) {
    limb([V(s * 0.03, 0, 0), V(s * 0.085, 0.09, -0.045), V(s * 0.155, 0.19, -0.06), V(s * 0.175, 0.31, -0.01), V(s * 0.15, 0.4, 0.05)], 0.0145, 0.006);
    limb([V(s * 0.06, 0.05, -0.028), V(s * 0.075, 0.1, 0.03), V(s * 0.07, 0.15, 0.085)], 0.0105, 0.005); limb([V(s * 0.14, 0.17, -0.06), V(s * 0.2, 0.22, -0.02), V(s * 0.225, 0.29, 0.02)], 0.0105, 0.005); limb([V(s * 0.175, 0.28, -0.03), V(s * 0.215, 0.35, -0.05), V(s * 0.22, 0.42, -0.04)], 0.0095, 0.005);
    for (const [x, y, z] of [[0.052, 0.022, 0.03], [0.026, 0.03, 0.045]]) h.add(new THREE.SphereGeometry(0.0145, 16, 12), GOLD, { rough: 0.22, metal: 1, m: new THREE.Matrix4().makeTranslation(s * x, y, z) });
  }
  const band = new THREE.TorusGeometry(1, 0.13, 10, 56).rotateX(PI / 2); band.scale(HAT.rx * 0.95, 0.09, 0.068); h.add(band, RED, { rough: 0.7, m: new THREE.Matrix4().makeRotationX(-0.12).setPosition(0, -0.004, 0.016) });
  bow(h, new THREE.Matrix4().makeTranslation(0, 0.02, 0.055), 0.42);
  return h.geometry;
}
function tailBow() { const h = new Heap(); bow(h, new THREE.Matrix4().makeRotationY(PI), 0.95); for (const s of [1, -1]) h.add(new THREE.SphereGeometry(0.018, 18, 14), GOLD, { rough: 0.22, metal: 1, m: new THREE.Matrix4().makeTranslation(s * 0.022, -0.036, -0.03) }); return h.geometry; }

const PLACE = {
  fixed: { pars: '', code: 'vec3 sP = position, sN = normal;' },
  loop: {
    pars: 'uniform highp sampler2D loopTex; uniform vec3 uSwing; vec3 lp(float i, int row) { return texelFetch(loopTex, ivec2(int(mod(i + 128.0, 64.0)), row), 0).xyz; }',
    code: `float li = aW.x * 64.0 - 0.5, i0 = floor(li), lf = li - i0; vec3 c0 = mix(lp(i0, 0), lp(i0 + 1.0, 0), lf), oN = normalize(mix(lp(i0, 1), lp(i0 + 1.0, 1), lf)), tN = normalize(mix(lp(i0 + 1.0, 0) - lp(i0 - 1.0, 0), lp(i0 + 2.0, 0) - lp(i0, 0), lf));
      oN = normalize(oN - tN * dot(oN, tN)); vec3 bN = cross(tN, oN), sP = c0 + tN * position.x + oN * position.y + bN * position.z + uSwing * aW.y, sN = tN * normal.x + oN * normal.y + bN * normal.z;`,
  },
  cone: {
    pars: 'uniform vec3 uP0, uP1, uP2, uFwd;',
    code: `float u = position.x, an = position.y; vec3 c0 = mix(mix(uP0, uP1, u), mix(uP1, uP2, u), u), tN = normalize(mix(uP1 - uP0, uP2 - uP1, u)), s2 = normalize(uFwd - tN * dot(uFwd, tN)), s1 = cross(s2, tN);
      float r = mix(1.0, 0.13, pow(u, 0.85)) * (1.0 + 0.05 * sin(an * 5.0 + u * 9.0) * u + 0.045 * sin(u * 34.0 + 2.0 * sin(an)) * smoothstep(0.1, 0.4, u) * (1.0 - u)); vec3 sN = normalize(s1 * cos(an) + s2 * sin(an) + tN * (0.3 - 0.4 * cos(u * 34.0 + 2.0 * sin(an)) * smoothstep(0.1, 0.4, u) * (1.0 - u)));
      vec3 sP = c0 + s1 * cos(an) * r * ${(HAT.rx * 1.02).toFixed(4)} + s2 * sin(an) * r * mix(${(HAT.rz * 1.02).toFixed(4)}, ${HAT.rx.toFixed(4)}, u);`,
  },
};
function solid(geometry, how, uniforms = {}) {
  const { pars, code } = PLACE[how], m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 aF; attribute vec2 aW; varying vec3 vF, vP; ${pars}`).replace('#include <beginnormal_vertex>', `${code} vec3 objectNormal = sN; vF = aF; vP = position;`).replace('#include <begin_vertex>', 'vec3 transformed = sP;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vF, vP; ${NOISE_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vF.z > 0.5) diffuseColor.rgb *= 0.62 + 0.62 * fbm(vP * 170.0);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vF.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vF.y;')
      .replace('#include <normal_fragment_maps>', 'if (vF.z > 0.5) { vec3 k = vP * 150.0; normal = normalize(normal + 1.1 * (vec3(vnoise(k), vnoise(k + 17.0), vnoise(k + 41.0)) - 0.5)); }');
  };
  m.customProgramCacheKey = () => 'solid ' + how;
  d.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 aW; ${pars}`).replace('#include <begin_vertex>', `${code} vec3 transformed = sP;`); };
  d.customProgramCacheKey = () => 'solid shadow ' + how;
  const mesh = new THREE.Mesh(geometry, m); mesh.customDepthMaterial = d; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; return mesh;
}

// ------------------------------------------------------------------ dressing one horse
let made; // the pieces are made once, the first time anyone dresses up
const wardrobe = (body) => (made ??= { cloth: [1, 1, 2].map(((c) => (k) => (c[k] ??= cut(body, body.light[k])))({})), loop: collar(body), wreath: wreath(collar(body).r), brim: hatBrim(), cone: hatCone(), bobble: bobble(), antlers: antlers(), tail: tailBow() });

export class Outfit {
  constructor(body, pose, head = 'hat') {
    const w = (this.w = wardrobe(body)); this.pose = pose; this.head = head; this.group = new THREE.Group();
    this.cloth = new THREE.Mesh(w.cloth[0], clothMaterial(pose)); this.cloth.frustumCulled = false; this.cloth.receiveShadow = true;
    this.tex = new THREE.DataTexture(new Float32Array(LOOP * 8), LOOP, 2, THREE.RGBAFormat, THREE.FloatType); this.swing = { value: V(0, 0, 0) }; this.swingV = V(0, 0, 0);
    this.wreath = solid(w.wreath, 'loop', { loopTex: { value: this.tex }, uSwing: this.swing }); this.tail = solid(w.tail, 'fixed'); this.group.add(this.cloth, this.wreath, this.tail);
    if (head === 'hat') { this.u = { uP0: { value: V(0, 0, 0) }, uP1: { value: V(0, 0, 0) }, uP2: { value: V(0, 0, 0) }, uFwd: { value: V(0, 0, 1) } }; this.brim = solid(w.brim, 'fixed'); this.cone = solid(w.cone, 'cone', this.u); this.bob = solid(w.bobble, 'fixed'); this.group.add(this.brim, this.cone, this.bob); this.bx = V(0, 0, 0); this.bv = V(0, 0, 0); }
    else { this.horns = solid(w.antlers, 'fixed'); this.group.add(this.horns); }
    this.a = V(0, 0, 0); this.b = V(0, 0, 0); this.q = new THREE.Quaternion(); this.last = null;
  }
  detail(tier) { this.cloth.geometry = this.w.cloth[tier]; }
  shift(x, z) { this.last?.add(V(x, 0, z)); this.bx?.add(V(x, 0, z)); }
  sit(mesh, h, bone, at, turn) { const q = h.q[BI[bone]], j = J[bone]; mesh.position.set(at.x - j[0], at.y - j[1], at.z - j[2]).applyQuaternion(q).add(h.p[BI[bone]]); mesh.quaternion.copy(q); if (turn) mesh.quaternion.multiply(turn); }
  update(dt, h, wind) {
    const { p, n, idx, wts } = this.w.loop, d = this.tex.image.data, a = this.a, b = this.b;
    for (let i = 0; i < LOOP; i++) { this.pose.apply(idx, wts, i * 8, 8, p[i * 3], p[i * 3 + 1], p[i * 3 + 2], a); a.toArray(d, i * 4); this.pose.apply(idx, wts, i * 8, 8, n[i * 3], n[i * 3 + 1], n[i * 3 + 2], a, true); a.toArray(d, (LOOP + i) * 4); }
    for (let row = 0; row < 2; row++) for (let k = 0; k < 3; k++) { // even out differences between neighbouring points
      const o = row * LOOP; let first = d[o * 4 + k], prev = d[(o + LOOP - 1) * 4 + k]; for (let i = 0; i < LOOP; i++) { const c = d[(o + i) * 4 + k], next = i === LOOP - 1 ? first : d[(o + i + 1) * 4 + k]; d[(o + i) * 4 + k] = (prev + 2 * c + next) / 4; prev = c; } }
    this.tex.needsUpdate = true;
    // bells and baubles bounce on their threads
    b.fromArray(d, 16 * 4); const jump = !this.last || this.last.distanceTo(b) > 0.8, dts = max(dt, 1e-3);
    if (jump) { this.last = b.clone(); this.lastV = V(0, 0, 0); this.swing.value.set(0, 0, 0); this.swingV.set(0, 0, 0); }
    else if (dt > 0) { const v = b.clone().sub(this.last).divideScalar(dts), acc = v.clone().sub(this.lastV).divideScalar(dts).clampLength(0, 60); this.last.copy(b); this.lastV.copy(v); const m = Math.ceil(dt / 0.004), s = dt / m; for (let i = 0; i < m; i++) { this.swingV.addScaledVector(acc, -0.22 * s).addScaledVector(this.swing.value, -900 * s).multiplyScalar(exp(-9 * s)); this.swing.value.addScaledVector(this.swingV, s); } this.swing.value.clampLength(0, 0.014); }
    this.sit(this.tail, h, 'tail2', TAILBOW, TAILTURN);
    if (this.horns) return this.sit(this.horns, h, 'head', HAT.at);
    this.sit(this.brim, h, 'head', HAT.at); const hq = h.q[BI.head], P0 = this.u.uP0.value, P1 = this.u.uP1.value, P2 = this.u.uP2.value;
    P0.copy(this.brim.position); P1.set(0.012, 0.195, -0.035).applyQuaternion(hq).add(P0); this.u.uFwd.value.set(0, 0, 1).applyQuaternion(hq);
    const rest = a.set(-0.15, 0.115, -0.15).applyQuaternion(hq).add(P0), x = this.bx, v = this.bv; if (jump) { x.copy(rest); v.set(0, 0, 0); }
    const m = max(1, Math.ceil(dt / 0.004)), s = dt / m; for (let i = 0; i < m && dt > 0; i++) { // the bobble: springy cloth, gravity and the air rushing past
      v.x += ((rest.x - x.x) * 70 + (wind.x - v.x) * 1.0) * s; v.y += ((rest.y - x.y) * 70 - v.y * 1.0 - 1.5) * s; v.z += ((rest.z - x.z) * 70 + (wind.z - v.z) * 1.0) * s;
      b.copy(v).sub(h.vel).multiplyScalar(1 - exp(-3.5 * s)); v.sub(b); x.addScaledVector(v, s); }
    b.copy(x).sub(P1); const l = b.length(); if (l > 0.2) x.copy(P1).addScaledVector(b, 0.2 / l); this.q.copy(hq).invert(); b.copy(x).sub(P0).applyQuaternion(this.q); if (b.y < 0.05) { b.y = 0.05; x.copy(b).applyQuaternion(hq).add(P0); } // rests on the head, not in it
    P2.copy(x); this.bob.position.copy(x); this.bob.quaternion.copy(hq);
  }
}
const TAILBOW = V(0, 1.425, J.tail2[2] + 0.018), TAILTURN = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.5);
