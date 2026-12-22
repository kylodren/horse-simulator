// Mane, forelock, tail and fetlock hair.
// A few hundred guide strands are simulated on the CPU (inertia, gravity, airflow, stiffness, collision with
// the horse's own distance field). Thousands of rendered strands follow them on the GPU.
import * as THREE from 'three';
import { J, BONES, BI, H, WZ } from './rig.js';
import { DQ_GLSL, NOISE_GLSL } from './skin.js';

const NN = 16; // nodes per guide
const { min, max, sin, cos, exp, hypot, floor, PI } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

let seed = 12345;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// A second geometry that draws the same strands: the buffers are shared, only the number drawn is its own.
const share = (g) => { const s = new THREE.InstancedBufferGeometry(); s.setIndex(g.index); for (const k in g.attributes) s.setAttribute(k, g.attributes[k]); return s; };

export class Hair {
  // `like`: hair already grown on another horse. Every horse shares the strands and has its own movement and colour.
  constructor(body, pose, like) {
    this.pose = pose; this.col = body.collide; this.fine = like ? 0.0085 : 0.0045; // simulation step in seconds
    if (like) for (const k of ['G', 'N', 'fl0', 'tl0', 'ft0', 'idx', 'wts', 'grown']) this[k] = like[k]; else this.grow(body);
    const N = this.N;
    this.x = new Float32Array(N * NN * 3); this.v = new Float32Array(N * NN * 3);
    this.rp = new Float32Array(N * 3); this.rq = new Float32Array(N * 3); this.rd = new Float32Array(N * 3);
    this.tex = new THREE.DataTexture(new Float32Array(NN * N * 4), NN, N, THREE.RGBAFormat, THREE.FloatType);
    this.scale = 1; this.feathers = false; this.time = like ? rnd() * 100 : 0; this.pushOut = [0, 0, 0];
    const u = (this.u = {
      ...pose.u, guideTex: { value: this.tex }, hCol: { value: new THREE.Color() }, hTip: { value: new THREE.Color() },
      uWave: { value: 0.3 }, uPx: { value: 0.001 }, uFade: { value: 1 },
    });
    this.group = new THREE.Group();
    for (const [k, spread, width, seg] of [['mane', 0.016, 0.0007, 18], ['tail', 0.05, 0.0008, 22], ['feather', 0.014, 0.0008, 10]]) {
      const m = this.strands(k, spread, width, seg, u); this.group.add(m); this[k] = m;
    }
    this.feather.visible = false;
  }

  grow(body) {
    const { position, normal, masks } = body.raw, n = position.length / 4;
    const P = (i, k) => (position[i * 4 + k] / 32767) * 2.5;
    // spatial hash over the regions hair grows from
    const cell = 0.02, hash = new Map(), key = (x, y, z) => floor(x / cell) * 73856093 ^ floor(y / cell) * 19349663 ^ floor(z / cell) * 83492791;
    const dock = [], feather = [[], [], [], []], crest = new Float32Array(200).fill(-1);
    for (let i = 0; i < n; i++) {
      const x = P(i, 0), y = P(i, 1), z = P(i, 2);
      if (masks[i * 8 + 5] > 60) continue; // ears
      if ((y > 1.42 && z > 0.2 && Math.abs(x) < 0.09) || (y < 0.32)) { const k = key(x, y, z); let a = hash.get(k); if (!a) hash.set(k, (a = [])); a.push(i); }
      if (Math.abs(x) < 0.01 && z > 0.25 && z < 1.2 && y > 1.4) { const b = floor((z - 0.25) / 0.005); crest[b] = max(crest[b], y); }
      if (z < WZ(-0.745) && y > 1.0 && y < 1.445 && Math.abs(x) < 0.05) {
        let tw = 0; for (let k = 0; k < 8; k++) { const b = body.bones[i * 8 + k]; if (b >= BI.tail1 && b <= BI.tail6) tw += body.weights[i * 8 + k]; }
        const nz = normal[i * 4 + 2] / 32767; if (tw > (y > 1.36 ? 5000 : 26000) && nz < 0.25) { dock.push(i); if (y > 1.36) dock.push(i); }
      }
      if (y > 0.08 && y < 0.3) { const fore = z > 0, nz = normal[i * 4 + 2] / 32767; if (nz < -0.1 || y < 0.12) feather[(fore ? 2 : 0) + (x > 0 ? 0 : 1)].push(i); }
    }
    for (let b = 1; b < 200; b++) if (crest[b] < 0) crest[b] = crest[b - 1];
    const crestY = (z) => { const f = clamp((z - 0.25) / 0.005, 0, 188), i = floor(f); return lerp(crest[i], crest[i + 1], f - i); };
    const near = (x, y, z) => {
      let best = 1e9, bi = -1;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const l = hash.get(key(x + a * cell, y + b * cell, z + c * cell)); if (!l) continue;
        for (const i of l) { const d = (P(i, 0) - x) ** 2 + (P(i, 1) - y) ** 2 + (P(i, 2) - z) ** 2; if (d < best) { best = d; bi = i; } }
      }
      return bi;
    };
    const root = (i) => {
      const o = i * 8, l = [];
      for (let k = 0; k < 8; k++) if (body.weights[o + k]) l.push([body.bones[o + k], body.weights[o + k]]);
      l.sort((a, b) => b[1] - a[1]); const u = l.slice(0, 4), s = u.reduce((a, b) => a + b[1], 0); while (u.length < 4) u.push([u[0][0], 0]);
      return { p: [P(i, 0), P(i, 1), P(i, 2)], n: [0, 1, 2].map((k) => normal[i * 4 + k] / 32767), b: u.map((q) => q[0]), w: u.map((q) => q[1] / s) };
    };
    const zM = (t) => lerp(1.135, 0.37, t);

    // ---------------------------------------------------------------- guides
    const G = []; // {root, dir, len, kind, side, bones, stiff}
    const NM = 50;
    for (const side of [1, -1]) for (let i = 0; i < NM; i++) {
      const t = i / (NM - 1), z = zM(t), r = root(near(side * 0.008, crestY(z), z));
      const len = (0.37 + 0.12 * sin(PI * min(1, t * 1.2)) - 0.25 * max(0, t - 0.7) / 0.3) * (side > 0 ? 1 : 0.6) * (0.86 + 0.28 * rnd());
      G.push({ r, kind: 0, side, len, dir: [side * (0.75 + 0.1 * rnd()), 0.5 + 0.06 * rnd(), (rnd() - 0.6) * 0.3], t });
    }
    this.fl0 = G.length; const NF = 14;
    for (let i = 0; i < NF; i++) {
      const a = (i + 0.5) / NF * 2 - 1, q = H(a * 0.024, 0.012 + 0.02 * (i % 2), 0.0), r = root(near(q[0], q[1], q[2]));
      G.push({ r, kind: 1, side: a, len: 0.27 * (0.85 + 0.3 * rnd()), dir: [a * 0.35, 0.35, 0.8], t: 0 });
    }
    this.tl0 = G.length; const NT = 64;
    const picks = []; // spread tail guides evenly over the dock
    for (let k = 0; k < NT; k++) {
      let bi = dock[0], bd = -1;
      for (let c = 0; c < 60; c++) {
        const i = dock[floor(rnd() * dock.length)]; let d = 1e9;
        for (const q of picks) d = min(d, hypot(P(i, 0) - P(q, 0), P(i, 1) - P(q, 1), P(i, 2) - P(q, 2)));
        if (d > bd) { bd = d; bi = i; }
      }
      picks.push(bi);
      const r = root(bi), drop = r.p[1] - lerp(0.3, 0.44, rnd());
      G.push({ r, kind: 2, side: Math.sign(r.p[0]) || 1, len: drop * lerp(0.94, 1.04, rnd()), dir: [r.n[0] * 0.45, -0.85, -0.42], t: 0 });
    }
    this.ft0 = G.length; const NL = 11;
    for (let l = 0; l < 4; l++) for (let k = 0; k < NL; k++) {
      const list = feather[l], r = root(list[floor(rnd() * list.length)]);
      G.push({ r, kind: 3, side: 0, len: 0.13 + 0.07 * rnd(), dir: [r.n[0] * 0.6, -1, r.n[2] * 0.7 - 0.25], t: 0, leg: l });
    }
    const N = (this.N = G.length); this.G = G;
    this.idx = new Uint8Array(N * 4); this.wts = new Float32Array(N * 4);
    G.forEach((g, i) => { for (let k = 0; k < 4; k++) { this.idx[i * 4 + k] = g.r.b[k]; this.wts[i * 4 + k] = g.r.w[k]; } g.colB = this.colliders(g); });

    // ---------------------------------------------------------------- rendered strands
    const S = { mane: [], tail: [], feather: [] };
    const push = (a, r, g, w, z, spread) => a.push({ r, g, w, r4: [rnd(), rnd(), z, spread] });
    for (let i = 0; i < 14000; i++) {
      const side = rnd() < 0.86 ? 1 : -1, t = 0.985 * (1 - (1 - rnd()) ** 1.08), z = zM(t) + (rnd() - 0.5) * 0.014, x = (rnd() + rnd() - 1) * 0.019 + side * 0.003;
      const v = near(x, crestY(z) - x * x * 9, z); if (v < 0) continue;
      const f = clamp(t * (NM - 1), 0, NM - 1.001), g0 = floor(f) + (side > 0 ? 0 : NM);
      push(S.mane, root(v), [g0, g0 + 1, g0], [1 - (f - floor(f)), f - floor(f), 0], lerp(0.55, 1, rnd() ** 0.5), 0.5 + 0.5 * rnd());
    }
    for (let i = 0; i < 1900; i++) {
      const a = (rnd() * 2 - 1), q = H(a * 0.03, 0.004 + 0.045 * rnd(), 0.002), v = near(...q); if (v < 0) continue;
      const f = clamp(((a + 1) / 2) * NF - 0.5, 0, NF - 1.001), g0 = floor(f) + this.fl0;
      push(S.mane, root(v), [g0, g0 + 1, g0], [1 - (f - floor(f)), f - floor(f), 0], lerp(0.45, 1, rnd() ** 0.5), 0.4 + 0.4 * rnd());
    }
    const byDist = (r, a, b) => {
      const l = []; for (let g = a; g < b; g++) { const q = G[g].r.p; l.push([g, hypot(q[0] - r.p[0], q[1] - r.p[1], q[2] - r.p[2])]); }
      l.sort((p, q) => p[1] - q[1]); const w = l.slice(0, 3).map((q) => 1 / (q[1] + 0.004)), s = w[0] + w[1] + w[2];
      return [l.slice(0, 3).map((q) => q[0]), w.map((q) => q / s)];
    };
    for (let i = 0; i < 15000; i++) {
      const r = root(dock[floor(rnd() * dock.length)]), [g, w] = byDist(r, this.tl0, this.ft0);
      const k = rnd(); // let one guide dominate so the tail separates into locks
      const w2 = k < 0.7 ? [w[0] * 2.4, w[1], w[2]] : w, s = w2[0] + w2[1] + w2[2];
      push(S.tail, r, g, w2.map((q) => q / s), lerp(0.5, 1, rnd() ** 0.42), 0.5 + 0.7 * rnd());
    }
    for (let l = 0; l < 4; l++) for (let i = 0; i < 2200; i++) {
      const r = root(feather[l][floor(rnd() * feather[l].length)]), [g, w] = byDist(r, this.ft0 + l * NL, this.ft0 + (l + 1) * NL);
      push(S.feather, r, g, w, lerp(0.45, 1, rnd()), 0.3 + 0.4 * rnd());
    }
    this.locks(S.mane, 170, 0.8); this.locks(S.tail, 70, 0.4); this.locks(S.feather, 60, 0.6);
    this.grown = S;
  }

  // Draw fewer, wider strands on slower machines.
  density(f) {
    if (f === this.drawn) return; this.drawn = f;
    for (const k of ['mane', 'tail', 'feather']) { const m = this[k], n = m.userData.n; m.geometry.instanceCount = floor(n * f); m.children[0].geometry.instanceCount = floor((n * f) / 4); m.userData.width.value = m.userData.w0 / Math.sqrt(f); }
  }

  colliders(g) { // [bone, minRestY, maxRestY]
    if (g.kind === 0) {
      let k = 0; for (let i = 1; i < 4; i++) if (g.r.w[i] > g.r.w[k]) k = i;
      const b = g.r.b[k], o = [BI.torso, BI.neck1, BI.neck2, BI.neck3, BI.neck4, BI.neck5, BI.head], i = max(0, o.indexOf(b));
      return [...new Set([o[i], o[max(0, i - 1)]])].map((q) => [q, -9, 9]);
    }
    if (g.kind === 1) return [[BI.head, -9, 9]];
    if (g.kind === 2) { const s = g.r.p[0] >= 0 ? 'L' : 'R'; return [[BI.pelvis, 1.12, 9], [BI['femur' + s], 0.92, 1.3], [BI['tibia' + s], 0.62, 0.96]]; }
    return [];
  }

  // Gather strands into locks: each strand is drawn towards the root of a nearby lock centre along its length.
  locks(list, count, pull) {
    const c = []; for (let i = 0; i < count; i++) { const s = list[floor(rnd() * list.length)]; c.push({ p: s.r.p, id: rnd(), r: 0.7 + 0.9 * rnd(), g: s.g[0] }); }
    for (const s of list) {
      let b = null, bd = 1e9; const p = s.r.p;
      for (const k of c) { const d = ((k.p[0] - p[0]) ** 2 * 0.35 + (k.p[1] - p[1]) ** 2 + (k.p[2] - p[2]) ** 2) / (k.r * k.r) + (Math.abs(k.g - s.g[0]) > 8 ? 0.02 : 0); if (d < bd) { bd = d; b = k; } }
      const w = pull * (0.55 + 0.6 * rnd()); s.lock = [(b.p[0] - p[0]) * w, (b.p[1] - p[1]) * w, (b.p[2] - p[2]) * w, b.id]; s.r4[2] *= 0.78 + 0.22 * ((b.id * 7.3) % 1);
    }
  }
  ribbon(list, seg) {
    const n = list.length, g = new THREE.InstancedBufferGeometry();
    const p = new Float32Array((seg + 1) * 2 * 3), ix = [];
    for (let i = 0; i <= seg; i++) for (let s = 0; s < 2; s++) { p[(i * 2 + s) * 3] = s * 2 - 1; p[(i * 2 + s) * 3 + 1] = i / seg; }
    for (let i = 0; i < seg; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.length).fill(1), 3)); g.setIndex(ix);
    const at = (name, size, f) => { const a = new Float32Array(n * size); list.forEach((s, i) => a.set(f(s), i * size)); g.setAttribute(name, new THREE.InstancedBufferAttribute(a, size)); };
    at('iRoot', 3, (s) => s.r.p); at('iN', 3, (s) => s.r.n); at('iB', 4, (s) => s.r.b); at('iW', 4, (s) => s.r.w);
    at('iG', 3, (s) => s.g); at('iGW', 3, (s) => s.w); at('iR', 4, (s) => s.r4); at('iL', 4, (s) => s.lock);
    return { g, n };
  }
  strands(kind, spread, width, seg, u) {
    if (Array.isArray(this.grown[kind])) this.grown[kind] = this.ribbon(this.grown[kind], seg);
    const { n } = this.grown[kind], g = share(this.grown[kind].g); g.instanceCount = n;
    const uu = { ...u, uSpread: { value: spread }, uWidth: { value: width } };
    const VERT = (depth) => /* glsl */ `
      attribute vec3 iRoot, iN, iG, iGW; attribute vec4 iB, iW, iR, iL;
      uniform highp sampler2D guideTex; uniform float uWave, uSpread, uWidth, uPx;
      varying vec3 vHT; varying vec4 vHR;
      ${DQ_GLSL}
      ${NOISE_GLSL}
      void guideAt(float id, float s, inout vec3 p, inout vec3 d, float w) {
        if (w <= 0.0) return;
        int g = int(id + 0.5); float x = clamp(s, 0.0, 0.9999) * ${(NN - 1).toFixed(1)}; int i = int(x); float f = x - float(i);
        vec3 a = texelFetch(guideTex, ivec2(max(i - 1, 0), g), 0).xyz, b = texelFetch(guideTex, ivec2(i, g), 0).xyz;
        vec3 c = texelFetch(guideTex, ivec2(i + 1, g), 0).xyz, e = texelFetch(guideTex, ivec2(min(i + 2, ${NN - 1}), g), 0).xyz;
        vec3 o = texelFetch(guideTex, ivec2(0, g), 0).xyz;
        vec3 q1 = c - a, q2 = 2.0 * a - 5.0 * b + 4.0 * c - e, q3 = 3.0 * b - a - 3.0 * c + e;
        p += w * (0.5 * (2.0 * b + (q1 + (q2 + q3 * f) * f) * f) - o);
        d += w * 0.5 * (q1 + (2.0 * q2 + 3.0 * q3 * f) * f);
      }
      vec3 hairPoint(out vec3 T, out float alpha) {
        vec4 r0 = texelFetch(boneTex, ivec2(int(iB.x + 0.5) * 2, 0), 0), r = vec4(0.0), d = vec4(0.0);
        dqBlend4(iB, iW, r, d, r0); float l = length(r); r /= l; d /= l;
        vec3 root = dqRot(r, iRoot - iN * 0.0015) + dqMove(r, d);
        float s = position.y, u = s * iR.z;
        vec3 p = vec3(0.0), t = vec3(0.0);
        guideAt(iG.x, u, p, t, iGW.x); guideAt(iG.y, u, p, t, iGW.y); guideAt(iG.z, u, p, t, iGW.z);
        t = normalize(t + 1e-6);
        // spread into a volume, gather into locks, then wave and frizz
        vec3 h = h33(vec3(iR.x, iR.y, iR.w) * 91.7), lock = h33(vec3(iL.w * 317.0, 5.0, 3.0));
        vec3 e = normalize(h - 0.5), le = normalize(lock - 0.5);
        e -= t * dot(e, t); le -= t * dot(le, t);
        float body = pow(u, 0.55) * (1.0 - 0.62 * u);
        vec3 off = (e * (0.35 + 0.65 * h.z) * (1.0 - 0.6 * u) + le * 1.5 * u) * uSpread * iR.w * body * 2.2;
        vec3 b1 = normalize(cross(t, vec3(0.31, 0.2, 0.93))), b2 = cross(t, b1);
        float ph = lock.x * 6.283 + h.x * 0.9, fr = mix(20.0, 34.0, lock.y), arc = u * (uWave > 0.8 ? 1.25 : 1.0);
        float amp = (0.0012 + 0.0125 * uWave) * smoothstep(0.03, 0.5, u);
        off += dqRot(r, iL.xyz) * smoothstep(0.12, 0.9, u);
        off += (b1 * sin(arc * fr + ph) + b2 * cos(arc * fr * 0.83 + ph)) * amp;
        off += (b1 * sin(u * 61.0 + h.y * 40.0) + b2 * sin(u * 47.0 + h.z * 40.0)) * 0.0016 * u * (0.4 + h.x);
        p += off + root;
        t = normalize(t + (b1 * cos(arc * fr + ph) - b2 * sin(arc * fr * 0.83 + ph)) * amp * fr * 0.8);
        ${depth ? 'vec3 V = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); float px = 0.0;' : 'vec3 V = cameraPosition - p; float px = length(V) * uPx;'}
        float w = uWidth * (0.65 + 0.7 * h.y) * (1.0 - 0.8 * s * s) * (0.75 + 0.25 * smoothstep(0.0, 0.08, s))${depth ? ' * 4.5' : ''};
        float wp = max(w, px * 0.95); alpha = w / wp;
        T = t;
        return p + normalize(cross(t, V)) * position.x * 0.5 * wp;
      }`;
    const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.55, side: THREE.DoubleSide, alphaToCoverage: true });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uu);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT(false)}`)
        .replace('#include <beginnormal_vertex>', `
          vec3 hT; float hA; vec3 hP = hairPoint(hT, hA);
          vec3 toC = normalize(cameraPosition - hP), objectNormal = normalize(toC - hT * dot(toC, hT) + vec3(0.0, 0.35, 0.0));
          vHT = hT; vHR = vec4(position.y, hA, iR.x, iR.w);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = hP;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHT; varying vec4 vHR; uniform vec3 hCol, hTip; uniform float uFade; float hairAO; vec3 hairT;`)
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
          float hG(float b, float x) { return exp(-0.5 * x * x / (b * b)) / (2.5066 * b); }
          float hF(float c) { float f = 1.0 - c; float f2 = f * f; return 0.0465 + 0.9535 * f2 * f2 * f; }
          // Hair scattering: surface highlight, light through the strand, and the coloured inner reflection.
          void RE_Direct_Hair(const in IncidentLight directLight, const in vec3 gp, const in vec3 gn, const in vec3 V, const in vec3 gc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
            vec3 T = hairT, L = directLight.direction, C = max(material.diffuseColor, vec3(0.002));
            float VoL = dot(V, L), sL = clamp(dot(T, L), -1.0, 1.0), sV = clamp(dot(T, V), -1.0, 1.0);
            float cD = cos(0.5 * abs(asin(sV) - asin(sL)));
            vec3 Lp = L - sL * T, Vp = V - sV * T;
            float cP = dot(Lp, Vp) * inversesqrt(dot(Lp, Lp) * dot(Vp, Vp) + 1e-4), cH = sqrt(saturate(0.5 + 0.5 * cP));
            float B = 0.13; vec3 S = vec3(0.0);
            S += hG(B, sL + sV + 0.07 + (fract(vHR.z * 91.3) - 0.5) * 0.3) * 0.25 * cH * hF(sqrt(saturate(0.5 + 0.5 * VoL))) * (0.12 + 0.5 * fract(vHR.z * 53.9));
            { float a = 1.0 / (1.19 / cD + 0.36 * cD), h = cH * (1.0 + a * (0.6 - 0.8 * cP)), f = hF(cD * sqrt(saturate(1.0 - h * h)));
              vec3 Tp = pow(C, vec3(0.5 * sqrt(max(0.0, 1.0 - h * h * a * a)) / cD));
              S += hG(B * 0.6, sL + sV - 0.035) * exp(-3.65 * cP - 3.98) * (1.0 - f) * (1.0 - f) * Tp; }
            { float f = hF(cD * 0.5); vec3 Tp = pow(C, vec3(0.8 / cD));
              S += hG(B * 2.0, sL + sV - 0.14) * exp(17.0 * cP - 16.78) * (1.0 - f) * (1.0 - f) * f * Tp * 1.6; }
            vec3 fN = normalize(V - T * sV); float NoL = saturate((dot(fN, L) + 1.0) * 0.25);
            float lum = dot(C, vec3(0.3, 0.59, 0.11));
            S += sqrt(C) * NoL * RECIPROCAL_PI * pow(C / max(lum, 0.002), vec3(0.4)) * 0.62;
            reflectedLight.directDiffuse += S * directLight.color * hairAO;
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Hair`)
        .replace('#include <color_fragment>', `
          diffuseColor.rgb = mix(hCol, hTip, smoothstep(0.25, 1.0, vHR.x) * (0.35 + 0.65 * vHR.z)) * (0.72 + 0.56 * fract(vHR.z * 37.7));
          { // each strand covers a pixel at random in proportion to its width, so layers build up to solid hair
            if (fract(vHR.z * 613.7) > uFade) discard; // the see-through view keeps only a few whole strands
            float al = vHR.y * (1.0 - smoothstep(0.9, 1.0, vHR.x) * 0.7);
            vec3 q = fract(vec3(gl_FragCoord.xy, vHR.z * 977.0) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33);
            diffuseColor.a = clamp((al - fract((q.x + q.y) * q.z)) * 3.0 + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.02) discard; }
          hairT = normalize((viewMatrix * vec4(vHT, 0.0)).xyz);
          hairAO = mix(0.42, 1.0, vHR.w) * mix(0.6, 1.0, smoothstep(0.0, 0.25, vHR.x));`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColorBlended *= 0.5;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= hairAO * 0.85; reflectedLight.indirectSpecular *= hairAO * hairAO * 0.13;');
    };
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.receiveShadow = true;
    // A thinner set of fatter strands casts the shadow.
    const sg = share(g); sg.instanceCount = floor(n / 4);
    const caster = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); caster.frustumCulled = false; caster.castShadow = true;
    caster.material.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition = vec4(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0);'); };
    const dm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    dm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uu);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT(true)}`).replace('#include <begin_vertex>', 'vec3 hT; float hA; vec3 transformed = hairPoint(hT, hA);');
    };
    caster.customDepthMaterial = dm;
    mesh.userData = { n, width: uu.uWidth, w0: width };
    mesh.add(caster);
    return mesh;
  }

  setStyle(m) {
    this.u.hCol.value.set(m.col); this.u.hTip.value.set(m.tip); this.u.uWave.value = m.wave;
    this.scale = m.len; this.feathers = !!m.feather; this.feather.visible = this.feathers; this.wave = m.wave;
  }
  len(g) { return g.len * (g.kind === 0 ? this.scale : g.kind === 1 ? lerp(1, this.scale, 0.8) : g.kind === 2 ? lerp(1, this.scale, 0.2) : 1); }
  shift(dx, dz) { for (let i = 0; i < this.x.length; i += 3) { this.x[i] += dx; this.x[i + 2] += dz; } for (let i = 0; i < this.rp.length; i += 3) { this.rp[i] += dx; this.rp[i + 2] += dz; } }

  roots(out, dirs) {
    const v = (this._v ??= new THREE.Vector3());
    for (let i = 0; i < this.N; i++) {
      const g = this.G[i], p = g.r.p;
      this.pose.apply(this.idx, this.wts, i * 4, 4, p[0], p[1], p[2], v); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
      this.pose.apply(this.idx, this.wts, i * 4, 4, g.dir[0], g.dir[1], g.dir[2], v, true); v.normalize(); dirs[i * 3] = v.x; dirs[i * 3 + 1] = v.y; dirs[i * 3 + 2] = v.z;
    }
  }
  reset(from = 0) {
    this.roots(this.rp, this.rd); this.rv?.fill(0, from * 3);
    for (let i = from; i < this.N; i++) {
      const L = this.len(this.G[i]) / (NN - 1);
      let x = this.rp[i * 3], y = this.rp[i * 3 + 1], z = this.rp[i * 3 + 2];
      for (let k = 0; k < NN; k++) {
        const o = (i * NN + k) * 3; this.x[o] = x; this.x[o + 1] = y; this.x[o + 2] = z; this.v[o] = this.v[o + 1] = this.v[o + 2] = 0;
        const s = max(0, 1 - k / 5); let dx = this.rd[i * 3] * s, dy = this.rd[i * 3 + 1] * s - (1 - s), dz = this.rd[i * 3 + 2] * s; const l = L / hypot(dx, dy, dz);
        x += dx * l; y += dy * l; z += dz * l;
      }
    }
  }

  // Push a point out of the body, tested in the rest pose of one bone.
  collide(h, bone, lo, hi, px, py, pz, margin, tail) {
    const q = h.q[bone], p = h.p[bone], r = J[BONES[bone]], c = this.col, o = this.pushOut;
    const x = px - p.x, y = py - p.y, z = pz - p.z;
    const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
    let ax = qy * z - qz * y + qw * x, ay = qz * x - qx * z + qw * y, az = qx * y - qy * x + qw * z;
    const lx = x + 2 * (qy * az - qz * ay) + r[0], ly = y + 2 * (qz * ax - qx * az) + r[1], lz = z + 2 * (qx * ay - qy * ax) + r[2];
    if (ly < lo || ly > hi) return false;
    if (tail && lz < -0.785 && ly > 0.95 && Math.abs(lx) < 0.05) return false; // the dock moves with the tail
    const fx = (lx - c.o[0]) / c.s, fy = (ly - c.o[1]) / c.s, fz = (lz - c.o[2]) / c.s;
    const ix = floor(fx), iy = floor(fy), iz = floor(fz), [nx, ny, nz] = c.n;
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx - 1 || iy >= ny - 1 || iz >= nz - 1) return false;
    const d = c.data, i0 = (iz * ny + iy) * nx + ix, u = fx - ix, v = fy - iy, w = fz - iz, sy = nx, sz = nx * ny;
    const a = d[i0], b = d[i0 + 1], e = d[i0 + sy], f = d[i0 + sy + 1], g = d[i0 + sz], k = d[i0 + sz + 1], m = d[i0 + sz + sy], n = d[i0 + sz + sy + 1];
    const y0 = lerp(lerp(a, b, u), lerp(e, f, u), v), y1 = lerp(lerp(g, k, u), lerp(m, n, u), v), dist = lerp(y0, y1, w) / 20000;
    if (dist > margin) return false;
    let gx = lerp(lerp(b - a, f - e, v), lerp(k - g, n - m, v), w), gy = lerp(lerp(e - a, f - b, u), lerp(m - g, n - k, u), w), gz = y1 - y0;
    const l = hypot(gx, gy, gz); if (l < 1) return false;
    const s = min(margin - dist, 0.05) / l; gx *= s; gy *= s; gz *= s;
    ax = q.y * gz - q.z * gy + q.w * gx; ay = q.z * gx - q.x * gz + q.w * gy; az = q.x * gy - q.y * gx + q.w * gz;
    o[0] = gx + 2 * (q.y * az - q.z * ay); o[1] = gy + 2 * (q.z * ax - q.x * az); o[2] = gz + 2 * (q.x * ay - q.y * ax);
    return true;
  }

  update(dt, h, wind) {
    if (!this.started) { this.reset(); this.started = true; }
    if (this.feathers && !this.feathersOn) this.reset(this.ft0); // leg feathering was switched on: start it where the legs are now
    this.feathersOn = this.feathers;
    dt = min(dt, 0.05); if (dt <= 0) return this.upload();
    const { x, v, rp, rq, rd, N } = this;
    this.roots(rq, rd);
    if (!(hypot(rq[0] - rp[0], rq[1] - rp[1], rq[2] - rp[2]) <= 0.8) || !isFinite(x[N * NN * 3 - 1] + x[this.ft0 * NN * 3 - 1])) { this.reset(); return this.upload(); } // the horse was put somewhere else
    const steps = max(1, Math.ceil(dt / this.fine)), s = dt / steps, end = this.feathers ? N : this.ft0;
    const rv = (this.rv ??= new Float32Array(N * 3)), kf = 1 - exp(-dt * 25), ks_ = 1 - exp(-dt * 5), t0 = this.tl0 * 3, t1 = this.ft0 * 3;
    for (let i = 0; i < N * 3; i++) rv[i] += ((rq[i] - rp[i]) / dt - rv[i]) * (i >= t0 && i < t1 ? ks_ : kf); // smoothed root velocity; the long tail rides the horse's average motion, not every bounce
    for (let st = 1; st <= steps; st++) {
      this.time += s; const tt = this.time, mixr = 1 / (steps - st + 1);
      for (let i = 0; i < end; i++) {
        const g = this.G[i], L = this.len(g) / (NN - 1), b = i * NN * 3, tail = g.kind === 2;
        // root follows the skin
        for (let k = 0; k < 3; k++) { rp[i * 3 + k] += (rq[i * 3 + k] - rp[i * 3 + k]) * mixr; x[b + k] = rp[i * 3 + k]; }
        const margin = tail ? 0.012 : g.kind === 1 ? 0.007 : 0.008, drag = tail ? 1.5 : 1.05;
        for (let k = 1; k < NN; k++) {
          const o = b + k * 3, q = o - 3, u = k / (NN - 1);
          // air: relative flow plus travelling gusts
          let wx = wind.x - v[o], wy = wind.y - v[o + 1], wz = wind.z - v[o + 2];
          const sp = hypot(wx, wy, wz), c = drag * (0.8 + 0.05 * sp) * (0.5 + 0.5 * u);
          if (tail) { // hair slips along the airflow far more easily than across it
            const ex = (x[o] - x[q]) / L, ey = (x[o + 1] - x[q + 1]) / L, ez = (x[o + 2] - x[q + 2]) / L, al = 0.55 * (wx * ex + wy * ey + wz * ez);
            wx -= al * ex; wy -= al * ey; wz -= al * ez;
          }
          const gust = min(sp * sp * 0.06, tail ? 3.5 : 6) * u, ph = tt * (8 + sp * 0.6) - u * 4.5 + (tail ? i * 0.06 : i * 0.21);
          const ax = c * wx + gust * sin(ph) * 0.8, ay = c * wy - 9.81 + gust * sin(ph * 0.83 + i) * 0.7, az = c * wz + gust * 0.3 * cos(ph * 0.71);
          const ox = x[o], oy = x[o + 1], oz = x[o + 2];
          let px = ox + (v[o] + ax * s) * s, py = oy + (v[o + 1] + ay * s) * s, pz = oz + (v[o + 2] + az * s) * s;
          // stiffness: strong at the root, a little bending resistance below
          let tx, ty, tz, ks;
          if (k <= 3) { const f = k / 4; tx = lerp(rd[i * 3], 0, f * 0.4); ty = lerp(rd[i * 3 + 1], -1, f * 0.4); tz = lerp(rd[i * 3 + 2], 0, f * 0.4); ks = [0, 0.5, 0.2, 0.06][k]; }
          else { tx = x[q] - x[q - 3]; ty = x[q + 1] - x[q - 2]; tz = x[q + 2] - x[q - 1]; ks = tail ? 0.03 : 0.006; }
          const tl = L / (hypot(tx, ty, tz) || 1);
          px += (x[q] + tx * tl - px) * ks; py += (x[q + 1] + ty * tl - py) * ks; pz += (x[q + 2] + tz * tl - pz) * ks;
          if (k > 1 && (st + k & 1) === 0) for (const [bn, lo, hi] of g.colB) if (this.collide(h, bn, lo, hi, px, py, pz, margin, tail)) { const po = this.pushOut; px += po[0]; py += po[1]; pz += po[2]; }
          // keep the strand's length, handing the correction back to the parent's velocity
          let dx = px - x[q], dy = py - x[q + 1], dz = pz - x[q + 2]; const l = L / (hypot(dx, dy, dz) || 1e-6);
          const nx = x[q] + dx * l, ny = x[q + 1] + dy * l, nz = x[q + 2] + dz * l;
          const damp = exp(-s * (tail ? 3.2 : 2.2)), iv = 1 / s, vx = rv[i * 3], vy = rv[i * 3 + 1], vz = rv[i * 3 + 2];
          v[o] = vx + ((nx - ox) * iv - vx) * damp; v[o + 1] = vy + ((ny - oy) * iv - vy) * damp; v[o + 2] = vz + ((nz - oz) * iv - vz) * damp;
          if (k > 1) { const f = 0.86 * iv; v[q] -= (nx - px) * f; v[q + 1] -= (ny - py) * f; v[q + 2] -= (nz - pz) * f; }
          const vl = hypot(v[o], v[o + 1], v[o + 2]); if (vl > 40) { const f = 40 / vl; v[o] *= f; v[o + 1] *= f; v[o + 2] *= f; }
          x[o] = nx; x[o + 1] = ny; x[o + 2] = nz;
        }
      }
      // tail hairs hang together: each lock is drawn towards the motion of the whole tail
      const ft = 1 - exp(-s * 7), nt = this.ft0 - this.tl0;
      for (let k = 2; k < NN; k++) for (let c = 0; c < 3; c++) {
        let m = 0; for (let i = this.tl0; i < this.ft0; i++) m += v[(i * NN + k) * 3 + c]; m /= nt;
        for (let i = this.tl0; i < this.ft0; i++) { const o = (i * NN + k) * 3 + c; v[o] += (m - v[o]) * ft; }
      }
      // neighbouring locks drag on each other, so the mane moves as a sheet
      const f = 1 - exp(-s * 9);
      for (let i = 1; i < this.fl0 - 1; i++) {
        if (this.G[i - 1].side !== this.G[i + 1].side) continue;
        for (let o = i * NN * 3 + 6, e = (i + 1) * NN * 3, w = NN * 3; o < e; o++) v[o] += ((v[o - w] + v[o + w]) / 2 - v[o]) * f;
      }
    }
    this.upload();
  }
  upload() {
    const d = this.tex.image.data, x = this.x;
    for (let i = 0, n = this.N * NN; i < n; i++) { d[i * 4] = x[i * 3]; d[i * 4 + 1] = x[i * 3 + 1]; d[i * 4 + 2] = x[i * 3 + 2]; }
    this.tex.needsUpdate = true;
  }
}
