// Open country: rolling turf, sky, distant ridges and trees. Everything is procedural and wraps every 1024 m,
// so the horse can travel for ever. The same height function drives the hooves and the graphics.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOISE_GLSL } from './skin.js';
import { MOST } from './herd.js';

export const WRAP = 1024;
const TAU = Math.PI * 2;
// [kx, kz, amplitude, phase], whole cycles per wrap
const WAVES = [[2, 1, 3.4, 0.6], [-1, 3, 3.0, 2.1], [4, -3, 1.5, 4.0], [3, 5, 1.2, 1.2], [-7, 5, 0.55, 5.1], [9, 6, 0.42, 0.3], [-11, 14, 0.17, 2.7], [23, 17, 0.07, 3.9], [-31, 38, 0.03, 1.7], [52, -21, 0.018, 0.9]];
export function ground(x, z) {
  let y = 0; for (const [a, b, h, p] of WAVES) y += h * Math.sin((TAU / WRAP) * (a * x + b * z) + p);
  return y;
}
const TERRAIN = /* glsl */ `
float terrain(vec2 p) { float y = 0.0; p *= ${(TAU / WRAP).toFixed(9)};
${WAVES.map(([a, b, h, p]) => `  y += ${h.toFixed(4)} * sin(dot(p, vec2(${a.toFixed(1)}, ${b.toFixed(1)})) + ${p.toFixed(2)});`).join('\n')}
  return y; }
vec3 terrainNormal(vec2 p) { vec2 g = vec2(0.0), q = p * ${(TAU / WRAP).toFixed(9)};
${WAVES.map(([a, b, h, p]) => `  g += vec2(${a.toFixed(1)}, ${b.toFixed(1)}) * ${(h * TAU / WRAP).toFixed(8)} * cos(dot(q, vec2(${a.toFixed(1)}, ${b.toFixed(1)})) + ${p.toFixed(2)});`).join('\n')}
  return normalize(vec3(-g.x, 1.0, -g.y)); }
`;
// Turf colour is shared by the ground and the blades, so the blades melt into the distance.
const TURF = /* glsl */ `
float n2(vec2 p) { return vnoise(vec3(p, 1.5)); }
vec3 turf(vec2 p) {
  float a = n2(p * 0.021) * 0.6 + n2(p * 0.083 + 9.0) * 0.4, b = n2(p * 0.31 + 3.0), c = n2(p * 1.7);
  vec3 g = mix(vec3(0.074, 0.098, 0.023), vec3(0.142, 0.152, 0.043), smoothstep(0.25, 0.75, a));
  g = mix(g, vec3(0.255, 0.212, 0.092), smoothstep(0.5, 0.85, a * 0.55 + b * 0.5) * 0.75);
  return g * (0.8 + 0.4 * c);
}
`;
const HAZE = /* glsl */ `
uniform samplerCube uHaze; uniform float uHazeK;
vec3 haze(vec3 col, vec3 w) {
  vec3 d = w - cameraPosition; float l = length(d); d /= l;
  float f = 1.0 - exp(-pow(l * uHazeK, 1.25));
  return mix(col, textureCube(uHaze, normalize(vec3(d.x, max(d.y, 0.035), d.z))).rgb * 0.92, f);
}
`;

export function makeWorld(renderer) {
  const group = new THREE.Group();
  const sun = new THREE.Vector3(0.78, 0.46, 0.42).normalize();
  const sky = new Sky(); sky.scale.setScalar(9000); sky.frustumCulled = false; sky.renderOrder = -10;
  const gain = { value: 0.34 }; // the sky model is far brighter than the sunlit ground, so bring it into range
  sky.material.onBeforeCompile = (s) => { s.uniforms.uGain = gain; const i = s.fragmentShader.lastIndexOf('}'); s.fragmentShader = 'uniform float uGain;\n' + s.fragmentShader.slice(0, i) + ' gl_FragColor.rgb = min(gl_FragColor.rgb * uGain, vec3(14.0)); }'; };
  const su = sky.material.uniforms;
  su.sunPosition.value.copy(sun); su.rayleigh.value = 1.7; su.mieCoefficient.value = 0.0035; su.mieDirectionalG.value = 0.8;
  su.cloudCoverage.value = 0.46; su.cloudDensity.value = 0.42; su.cloudElevation.value = 0.42;
  group.add(sky);
  // environment light and haze colour both come from the sky itself
  const es = new THREE.Scene(), sk2 = sky.clone(); sk2.material = sky.material; es.add(sk2);
  const under = new THREE.Mesh(new THREE.CircleGeometry(800, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.15, 0.06) })); under.position.y = -8; es.add(under);
  su.showSunDisc.value = 0;
  const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cc = new THREE.CubeCamera(0.1, 20000, cubeRT); under.visible = false; const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; { const cov = su.cloudCoverage.value; su.cloudCoverage.value = 0; cc.update(renderer, es); su.cloudCoverage.value = cov; } under.visible = true; // haze takes the clear sky's colour
  const env = new THREE.PMREMGenerator(renderer).fromScene(es, 0, 0.1, 20000).texture; renderer.toneMapping = tm;
  su.showSunDisc.value = 1;

  const U = {
    uHaze: { value: cubeRT.texture }, uHazeK: { value: 1 / 1500 }, uC: { value: new THREE.Vector2() }, uOff: { value: new THREE.Vector2() }, uTime: { value: 0 },
    uSun: { value: sun }, uHorse: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) }, uHorses: { value: 1 }, uTrod: { value: null }, uTrodC: { value: new THREE.Vector2() }, uWind: { value: new THREE.Vector2(1, 0.4) }, uEye: { value: new THREE.Vector2() },
  };
  const OCC = /* glsl */ `
    uniform vec4 uHorse[${MOST}]; uniform int uHorses; // x, z, sin, cos of heading
    float underHorse(vec2 at) {
      float o = 1.0;
      for (int i = 0; i < uHorses; i++) { vec4 h = uHorse[i]; vec2 p = at - h.xy; if (dot(p, p) > 12.0) continue; vec2 q = vec2(p.x * h.w - p.y * h.z, p.x * h.z + p.y * h.w); o *= 1.0 - 0.55 * exp(-(q.x * q.x / 0.42 + q.y * q.y / 1.5)); }
      return o;
    }`;

  // Grass trodden down by hooves: a small wrapping map of the ground around the ridden horse, 5 cm to a cell.
  const TN = 512, TS = WRAP / 40, cellM = TS / TN, trod = new Uint8Array(TN * TN), trodTex = new THREE.DataTexture(trod, TN, TN, THREE.RedFormat, THREE.UnsignedByteType);
  trodTex.wrapS = trodTex.wrapT = THREE.RepeatWrapping; trodTex.minFilter = trodTex.magFilter = THREE.LinearFilter; trodTex.needsUpdate = true; U.uTrod.value = trodTex;
  const tm_ = (i) => ((i % TN) + TN) % TN; let tcx = 0, tcz = 0, fadeT = 0, marks = false;
  const tread = (x, z) => {
    const cx = Math.floor(x / cellM), cz = Math.floor(z / cellM); if (Math.abs(cx - tcx) > TN / 2 - 5 || Math.abs(cz - tcz) > TN / 2 - 5) return;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const u = Math.min(1, Math.max(0, (Math.hypot((cx + i + 0.5) * cellM - x, (cz + j + 0.5) * cellM - z) - 0.05) / 0.12)), v = 255 * (1 - u * u * (3 - 2 * u)), o = tm_(cz + j) * TN + tm_(cx + i); if (v > trod[o]) trod[o] = v; }
    marks = trodTex.needsUpdate = true;
  };
  const treadMap = (x, z, dt) => { // keep the map centred, wiping the strips that come into range, and let the grass recover
    const nx = Math.floor(x / cellM), nz = Math.floor(z / cellM), h = TN / 2;
    if (Math.abs(nx - tcx) >= TN || Math.abs(nz - tcz) >= TN) trod.fill(0);
    else {
      for (let c = tcx; c !== nx; c += Math.sign(nx - tcx)) { const k = tm_(nx > tcx ? c + h : c - h - 1); for (let j = 0; j < TN; j++) trod[j * TN + k] = 0; }
      for (let c = tcz; c !== nz; c += Math.sign(nz - tcz)) { const k = tm_(nz > tcz ? c + h : c - h - 1) * TN; trod.fill(0, k, k + TN); }
    }
    if (nx !== tcx || nz !== tcz) trodTex.needsUpdate = true; tcx = nx; tcz = nz; U.uTrodC.value.set(x, z);
    fadeT += dt; if (marks && fadeT > 0.087) { fadeT = 0; marks = false; for (let i = 0; i < trod.length; i++) if (trod[i]) { trod[i] = trod[i] > 2 ? trod[i] - 2 : 0; marks = true; } trodTex.needsUpdate = true; }
  };

  // ---------------------------------------------------------------- ground
  {
    const R = 210, A = 180, p = [], ix = [];
    for (let i = 0; i <= R; i++) { const r = 0.55 * (Math.exp(i * 0.0405) - 1); for (let j = 0; j < A; j++) { const a = ((j + (i & 1) * 0.5) / A) * TAU; p.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) { const a = i * A + j, b = i * A + ((j + 1) % A), c = a + A, d = b + A; ix.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(ix);
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform vec2 uC;\n${TERRAIN}`)
        .replace('#include <beginnormal_vertex>', 'vec3 wp = vec3(position.x + uC.x, 0.0, position.z + uC.y); wp.y = terrain(wp.xz); vec3 objectNormal = terrainNormal(wp.xz);')
        .replace('#include <begin_vertex>', 'vec3 transformed = wp; vW = wp;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform vec2 uOff;\n${NOISE_GLSL}${TERRAIN}${TURF}${HAZE}${OCC}`)
        .replace('#include <color_fragment>', `
          vec2 pa = vW.xz + uOff; float dist = distance(vW, cameraPosition);
          vec3 tc = turf(pa);
          float cl = fbm(vec3(pa * 7.0, 2.0)), fi = fbm(vec3(pa * 38.0, 5.0)), nearK = smoothstep(15.0, 5.0, dist);
          vec3 soil = vec3(0.085, 0.062, 0.036) * (0.6 + 0.8 * fi);
          float bl = n2(pa * vec2(2.3, 1.1)) * 0.5 + n2(pa * 5.7) * 0.5;
          vec3 farC = tc * (0.62 + 0.42 * bl) * (0.86 + 0.28 * cl);
          diffuseColor.rgb = mix(farC, mix(soil, tc * 0.42, smoothstep(0.3, 0.6, cl)), nearK * 0.85);`)
        .replace('#include <normal_fragment_begin>', `
          vec3 wn = terrainNormal(vW.xz); { float e = 0.06, k = nearK * 0.35 + 0.12; float a = fbm(vec3(pa * 6.0, 1.0)); wn = normalize(wn + k * vec3(a - fbm(vec3((pa + vec2(e, 0.0)) * 6.0, 1.0)), 0.0, a - fbm(vec3((pa + vec2(0.0, e)) * 6.0, 1.0)))); }
          vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); vec3 nonPerturbedNormal = normal;`)
        .replace('#include <aomap_fragment>', 'float oc = underHorse(vW.xz); reflectedLight.indirectDiffuse *= oc * mix(1.0, 0.6, nearK); reflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.2;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vW);');
    };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; group.add(mesh);
  }

  // ---------------------------------------------------------------- grass
  let seed = 99; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const layers = [];
  const grass = (tile, count, blades, segs, hgt, wid, spread, inner) => {
    const p = [], t = [], nn = [], ix = [];
    for (let b = 0; b < blades; b++) {
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * spread, bx = Math.cos(a) * r, bz = Math.sin(a) * r, f = rnd() * TAU, lean = 0.25 + 0.55 * rnd(), h = 0.6 + 0.55 * rnd(), w = wid * (0.7 + 0.6 * rnd()), base = p.length / 3;
      const dx = Math.cos(f), dz = Math.sin(f);
      for (let i = 0; i <= segs; i++) {
        const u = i / segs, ww = w * (1 - u ** 1.6) * 0.5, cx = bx + dx * lean * u * u, cz = bz + dz * lean * u * u, y = h * u * (1 - 0.18 * u * lean);
        for (const s of i === segs ? [0] : [-1, 1]) { p.push(cx - dz * ww * s, y, cz + dx * ww * s); t.push(u); nn.push(-dx * 0.8 - dz * s * 0.5, 0.5, -dz * 0.8 + dx * s * 0.5); }
      }
      for (let i = 0; i < segs; i++) { const q = base + i * 2; if (i === segs - 1) ix.push(q, q + 1, q + 2); else ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(t, 1)); g.setIndex(ix);
    const q = new Float32Array(count * 4), side = Math.ceil(Math.sqrt(count));
    const cells = Array.from({ length: side * side }, (_, i) => i); for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    for (let i = 0; i < count; i++) q.set([((cells[i] % side) + rnd()) / side, (Math.floor(cells[i] / side) + rnd()) / side, rnd(), rnd()], i * 4);
    g.setAttribute('iG', new THREE.InstancedBufferAttribute(q, 4)); g.instanceCount = count;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
    const lu = { uTile: { value: tile }, uDim: { value: new THREE.Vector4(hgt, 1, inner, 0) }, uCen: { value: new THREE.Vector2() } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, lu);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute float aT; attribute vec4 iG; uniform float uTile, uTime; uniform vec4 uDim; uniform vec2 uCen, uOff, uWind, uEye, uTrodC; uniform sampler2D uTrod;
        varying vec3 vW; varying vec4 vG; varying vec3 vTurf;
        ${NOISE_GLSL}${TERRAIN}${TURF}
        float trodden(vec2 p) { vec2 d = abs(p - uTrodC); return max(d.x, d.y) > ${(TS / 2 - 0.2).toFixed(2)} ? 0.0 : texture2D(uTrod, p / ${TS.toFixed(2)}).r; }`)
        .replace('#include <beginnormal_vertex>', `
          vec2 b = uCen + mod(iG.xy * uTile - uCen + uTile * 0.5, uTile) - uTile * 0.5, ba = b + uOff;
          float dc = distance(b, uCen) / (uTile * 0.5), fade = 1.0 - smoothstep(0.72, 1.0, dc);
          if (uDim.z > 0.0) fade *= smoothstep(uDim.z * 0.6, uDim.z, distance(b, uEye));
          float an = iG.z * 6.283, sa = sin(an), ca = cos(an);
          float tall = 0.72 + 0.75 * n2(ba * 0.22) + 0.35 * iG.w, stalk = step(0.972, iG.w);
          float h = uDim.x * tall * (1.0 + stalk * 1.1) * fade;
          vec3 q = vec3(ca * position.x + sa * position.z, position.y, -sa * position.x + ca * position.z);
          float sc = mix(0.55, 1.0, fade);
          vec3 wp = vec3(b.x + q.x * h * 0.9 * sc, 0.0, b.y + q.z * h * 0.9 * sc);
          float flat_ = 0.0; vec2 push = vec2(0.0);
          if (uDim.z == 0.0) { flat_ = trodden(wp.xz); if (flat_ > 0.0) { vec2 e = vec2(0.05, 0.0), g = vec2(trodden(wp.xz - e.xy) - trodden(wp.xz + e.xy), trodden(wp.xz - e.yx) - trodden(wp.xz + e.yx)); push = g / (length(g) + 0.1) * flat_ * 0.05; } }
          float gust = n2(ba * 0.09 - uWind * uTime * 0.55), flut = sin(uTime * (5.0 + iG.w * 3.0) + iG.z * 40.0 + ba.x);
          float bend = aT * aT * h * (1.0 - flat_);
          wp.xz += uWind * bend * (0.15 + 0.95 * gust * gust + 0.10 * flut * gust) + push * aT;
          wp.y = terrain(wp.xz) - 0.006 + q.y * h * (1.0 - 0.86 * flat_) * (1.0 - 0.18 * gust * aT);
          vec3 tn = terrainNormal(b); vec3 bn = vec3(ca * normal.x + sa * normal.z, normal.y, -sa * normal.x + ca * normal.z);
          vec3 objectNormal = normalize(mix(tn, bn, 0.42));
          vTurf = turf(ba); vG = vec4(aT, iG.w, stalk, gust); vW = wp;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = wp;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec4 vG; varying vec3 vTurf;\n${HAZE}${OCC}`)
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
          void RE_Direct_Grass(const in IncidentLight dl, const in vec3 gp, const in vec3 gn, const in vec3 V, const in vec3 gc, const in PhysicalMaterial mt, inout ReflectedLight rl) {
            float nl = saturate(dot(gn, dl.direction) * 0.75 + 0.25), bk = pow(saturate(dot(-V, dl.direction)), 5.0);
            rl.directDiffuse += dl.color * mt.diffuseColor * RECIPROCAL_PI * (nl + vG.x * (0.35 + 2.2 * bk) * vec3(1.05, 1.1, 0.55));
            vec3 H = normalize(V + dl.direction); rl.directSpecular += dl.color * 0.02 * pow(saturate(dot(gn, H)), 24.0) * vG.x;
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Grass`)
        .replace('#include <color_fragment>', `
          vec3 gc = vTurf * mix(0.42, 1.28, vG.x) * (0.78 + 0.44 * vG.y);
          gc = mix(gc, vec3(0.34, 0.27, 0.12), smoothstep(0.45, 1.0, vG.x) * (0.28 * step(0.6, vG.y) + 0.8 * vG.z));
          diffuseColor.rgb = gc;`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= underHorse(vW.xz) * mix(0.35, 1.0, vG.x); reflectedLight.indirectSpecular *= 0.12 * vG.x;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vW);');
    };
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; group.add(mesh);
    layers.push({ mesh, lu, count, tile });
  };
  grass(WRAP / 48, 52000, 7, 3, 0.115, 0.075, 0.42, 0);
  grass(WRAP / 12, 60000, 6, 2, 0.17, 0.16, 0.9, 8.5);

  // ---------------------------------------------------------------- ridges on the horizon
  {
    const A = 720, R = 26, p = [], ix = [];
    const n1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), h = (k) => { const s = Math.sin((((k % 4096) + 4096) % 4096) * 127.1) * 43758.5; return s - Math.floor(s); }; return h(i) * (1 - u) + h(i + 1) * u; };
    const nz = (a, r, k) => n1(a * k * 6 + 31.7 * Math.floor(r)) ;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= A; j++) {
      const a = (j / A) * TAU, u = i / R, r = 1500 + u * 2600, aa = j === A ? 0 : j / A;
      let h = 0, amp = 1, f = 7; for (let o = 0; o < 6; o++) { const N = f, x = aa * N, w = n1(((x % N) + N) % N === 0 ? 0 : x); const w2 = nz(aa, u * 3 + o * 3.3, f / 6); h += amp * (1 - Math.abs(2 * (0.55 * w + 0.45 * w2) - 1)); amp *= 0.5; f *= 2; }
      const env = Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 1.2, y = env * (h * 0.5) ** 1.6 * 330 - 26 * (1 - env);
      p.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) { const a = i * (A + 1) + j, c = a + A + 1; ix.push(a, a + 1, c, a + 1, c + 1, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals();
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { ...U },
      vertexShader: 'varying vec3 vW, vN; void main(){ vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW, vN; uniform vec3 uSun; ${NOISE_GLSL}${HAZE}
        void main(){ vec3 n = normalize(vN); if (n.y < 0.0) n = -n; float f = fbm(vW * 0.012), f2 = fbm(vW * 0.05);
          n = normalize(n + 0.5 * vec3(f - 0.5, 0.0, f2 - 0.5)); float s = 1.0 - n.y;
          vec3 c = mix(vec3(0.075, 0.085, 0.035), vec3(0.15, 0.125, 0.095), smoothstep(0.12, 0.5, s + (f2 - 0.5) * 0.4));
          c *= 0.5 + 0.8 * f; vec3 l = vec3(2.6, 2.2, 1.7) * max(dot(n, uSun), 0.0) + vec3(0.42, 0.55, 0.78);
          gl_FragColor = vec4(haze(c * l, vW), 1.0); }`,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; group.add(mesh); group.userData.ridge = mesh;
  }

  // ---------------------------------------------------------------- trees
  const trees = [];
  {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d'); x.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 210; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 104; x.save(); x.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); x.rotate(rnd() * TAU); const g = 150 + rnd() * 105; x.fillStyle = `rgb(${g},${g},${g})`; x.beginPath(); x.ellipse(0, 0, 11 + rnd() * 5, 4 + rnd() * 2, 0, 0, TAU); x.fill(); x.restore(); }
    const leaf = new THREE.CanvasTexture(cv); leaf.anisotropy = 4;
    const make = () => {
      const parts = [], P = [], N = [], UV = [], IX = [], C = [];
      const H = 6.5 + rnd() * 2.5, trunkTop = H * 0.42;
      const limb = (a, b, r0, r1) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 9, 3, true); g.translate(0, d.length() / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); parts.push(g); };
      const top = new THREE.Vector3((rnd() - 0.5) * 0.6, trunkTop, (rnd() - 0.5) * 0.6); limb(new THREE.Vector3(0, -0.4, 0), top, 0.34, 0.21);
      const blobs = []; const n = 13;
      for (let i = 0; i < n; i++) { const a = i * 2.4 + rnd(), e = i / n, r = (1 - e * 0.55) * (1.7 + rnd() * 1.3), c = new THREE.Vector3(Math.cos(a) * r, trunkTop + 0.7 + e * (H - trunkTop - 1.3) + rnd() * 0.5, Math.sin(a) * r); blobs.push([c, 1.15 + rnd() * 0.65]); if (i < 8) limb(top.clone().lerp(new THREE.Vector3(0, H * 0.7, 0), e * 0.7), c, 0.12, 0.035); }
      const mid = new THREE.Vector3(0, H * 0.62, 0);
      for (const [c, R] of blobs) for (let k = 0; k < 95; k++) {
        const d = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.85, rnd() - 0.5).normalize(), q = c.clone().addScaledVector(d, R * (0.55 + 0.5 * rnd())), nn = q.clone().sub(mid).normalize().multiplyScalar(0.55).add(d.clone().multiplyScalar(0.6)).normalize();
        const s = 0.27 + rnd() * 0.2, ax = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), u = ax.clone().cross(d).normalize().multiplyScalar(s), v = u.clone().normalize().cross(d.clone().add(ax.multiplyScalar(0.5)).normalize()).normalize().multiplyScalar(s), b = P.length / 3, shade = 0.55 + 0.45 * Math.min(1, q.distanceTo(mid) / 2.6);
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(q.x + u.x * i + v.x * j, q.y + u.y * i + v.y * j, q.z + u.z * i + v.z * j); N.push(nn.x, nn.y, nn.z); UV.push((i + 1) / 2, (j + 1) / 2); C.push(shade * (0.8 + 0.4 * rnd()), shade, shade); }
        IX.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); lg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); lg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); lg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); lg.setIndex(IX);
      return [mergeGeometries(parts), lg];
    };
    const hz = (m, extra) => { m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; ${HAZE}`).replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vW);`); extra?.(s); }; return m; };
    const bark = hz(new THREE.MeshStandardMaterial({ color: '#5a4a3a', roughness: 1 }), (s) => {
      s.vertexShader = s.vertexShader.replace('varying vec3 vW;', 'varying vec3 vW, vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
      s.fragmentShader = s.fragmentShader.replace('varying vec3 vW;', `varying vec3 vW, vL; ${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `float bk = fbm(vec3(vL.x * 16.0, vL.y * 2.6, vL.z * 16.0)), rg = smoothstep(0.32, 0.62, bk); diffuseColor.rgb *= mix(0.34, 1.25, rg) * (0.7 + 0.6 * vnoise(vL * 3.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.14, 0.06), 0.45 * smoothstep(0.55, 0.8, vnoise(vL * 2.1 + 4.0)));`)
        .replace('#include <normal_fragment_maps>', '{ vec2 e = vec2(dFdx(bk), dFdy(bk)); normal = normalize(normal - 0.9 * vec3(e, 0.0) / (fwidth(bk) + 0.05)); }');
    });
    const leaves = hz(new THREE.MeshStandardMaterial({ color: '#4c5a22', map: leaf, alphaTest: 0.4, alphaToCoverage: true, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
          void RE_Direct_Leaf(const in IncidentLight dl, const in vec3 gp, const in vec3 gn, const in vec3 V, const in vec3 gc, const in PhysicalMaterial mt, inout ReflectedLight rl) {
            float nl = saturate(dot(gn, dl.direction) * 0.7 + 0.3), bk = pow(saturate(dot(-V, dl.direction)), 4.0);
            rl.directDiffuse += dl.color * mt.diffuseColor * RECIPROCAL_PI * (nl * nl * 1.15 + bk * 0.9 * vec3(1.0, 1.05, 0.4)); }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Leaf`);
    });
    // soft shadow each tree lays on the ground
    const sg = new THREE.PlaneGeometry(1, 1, 14, 14).rotateX(-Math.PI / 2);
    const sm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { ...U },
      vertexShader: `varying vec2 vU; varying vec3 vW; ${TERRAIN} void main(){ vU = uv * 2.0 - 1.0; vec4 w = instanceMatrix * vec4(position, 1.0); w.y = terrain(w.xz) + 0.03; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec2 vU; varying vec3 vW; uniform vec2 uOff; ${NOISE_GLSL} void main(){ float r = length(vU) + (fbm(vec3((vW.xz + uOff) * 1.3, 0.0)) - 0.5) * 0.7; gl_FragColor = vec4(0.012, 0.016, 0.02, 0.62 * (1.0 - smoothstep(0.55, 0.95, r)) * exp(-distance(vW, cameraPosition) / 700.0)); }` });
    const spots = []; let guard = 0;
    while (spots.length < 84 && guard++ < 9000) { // groves with open ground between
      const gx = (rnd() - 0.5) * WRAP, gz = (rnd() - 0.5) * WRAP, m = 1 + Math.floor(rnd() * 5);
      if (Math.hypot(gx, gz) < 55) continue;
      for (let k = 0; k < m; k++) { const px = gx + (rnd() - 0.5) * 26, pz = gz + (rnd() - 0.5) * 26; if (spots.every((s) => Math.hypot(s[0] - px, s[1] - pz) > 6.5) && Math.hypot(px, pz) > 45) spots.push([px, pz, 0.75 + rnd() * 0.6, rnd() * TAU]); }
    }
    const kinds = [make(), make(), make()], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3();
    const per = kinds.map(() => []); spots.forEach((s, i) => per[i % 3].push(s));
    const im = kinds.map(([b, l], i) => { const a = new THREE.InstancedMesh(b, bark, per[i].length), c = new THREE.InstancedMesh(l, leaves, per[i].length); a.frustumCulled = c.frustumCulled = false; group.add(a, c); return [a, c]; });
    const shade = new THREE.InstancedMesh(sg, sm, spots.length); shade.frustumCulled = false; shade.renderOrder = 1; group.add(shade);
    const az = Math.atan2(sun.x, sun.z), stretch = 1 / Math.tan(Math.asin(sun.y));
    trees.place = (cx, cz) => {
      trees.length = 0; let n = 0; const w = (v, c) => v + Math.round((c - v) / WRAP) * WRAP;
      per.forEach((list, k) => list.forEach(([x0, z0, s, r], i) => {
        const px = w(x0, cx), pz = w(z0, cz), y = ground(px, pz); trees.push([px, pz, 0.5 * s]);
        M.compose(T.set(px, y - 0.05, pz), Q.setFromAxisAngle(S.set(0, 1, 0), r), S.set(s, s, s)); im[k][0].setMatrixAt(i, M); im[k][1].setMatrixAt(i, M);
        const hh = 5.6 * s, L = hh * stretch; M.compose(T.set(px - Math.sin(az) * L, 0, pz - Math.cos(az) * L), Q.setFromAxisAngle(S.set(0, 1, 0), az), S.set(8.2 * s, 1, 8.6 * s * Math.hypot(1, stretch * 0.6))); shade.setMatrixAt(n++, M);
      }));
      for (const [a, b] of im) a.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = true; shade.instanceMatrix.needsUpdate = true;
    };
    trees.place(0, 0);
  }

  // ---------------------------------------------------------------- turf and dust thrown up by the hooves
  const ND = 900, dp = new Float32Array(ND * 3), da = new Float32Array(ND * 4), dv = new Float32Array(ND * 3), dl = new Float32Array(ND * 2); let dn = 0;
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('aD', new THREE.BufferAttribute(da, 4));
  const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uPx: { value: 1000 } },
    vertexShader: 'attribute vec4 aD; uniform float uPx; varying vec4 vD; void main(){ vD = aD; vec4 m = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = aD.x <= 0.0 ? 0.0 : clamp(aD.y * uPx / -m.z, 1.0, 420.0); if (aD.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
    fragmentShader: `varying vec4 vD; ${NOISE_GLSL} void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q);
      if (vD.z > 0.5) { float e = r + (vnoise(vec3(q * 2.5, vD.w * 50.0)) - 0.5) * 0.7; if (e > 0.75) discard; gl_FragColor = vec4(mix(vec3(0.07, 0.05, 0.03), vec3(0.10, 0.13, 0.035), step(0.5, fract(vD.w * 7.0))) * (1.2 - 0.6 * q.y), min(1.0, vD.x * 5.0)); return; }
      float n = fbm(vec3(q * 1.6 + vD.w * 30.0, vD.w * 9.0 + vD.x)); float a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9) * vD.x * vD.x * 0.085;
      gl_FragColor = vec4(vec3(0.44, 0.37, 0.25) * (0.85 - 0.25 * q.y), a); }`,
  }));
  dust.frustumCulled = false; dust.renderOrder = 5; group.add(dust);
  const emit = (x, y, z, vx, vy, vz, life, size, clod) => { const i = dn; dn = (dn + 1) % ND; dp.set([x, y, z], i * 3); dv.set([vx, vy, vz], i * 3); dl[i * 2] = dl[i * 2 + 1] = life; da.set([1, size, clod, rnd()], i * 4); };
  let placedAt = [0, 0];

  const world = {
    group, env, ground, sun, layers, trees, uniforms: U, exposure: 0.84, envIntensity: 0.98,
    lights(at, rig) { // at: middle of the area that needs shadows, and how far it reaches
      const { key, rim, fill } = rig, t = new THREE.Vector3(at.x, at.y + 0.9, at.z);
      key.color.set('#ffd9a8'); key.intensity = 5.0; key.target.position.copy(t); key.position.copy(t).addScaledVector(sun, 6.65 + at.r);
      rim.color.set('#a9c4ef'); rim.intensity = 0.35; rim.target.position.copy(t); rim.position.set(t.x - 4, t.y + 6, t.z - 5);
      fill.color.set('#c4b06a'); fill.intensity = 0.3; fill.target.position.copy(t); fill.position.set(t.x - 1, t.y - 5, t.z + 1);
    },
    event(e, h) {
      tread(e.pos.x, e.pos.z + 0.02);
      const s = e.speed; if (s < 2.5) return;
      const k = Math.min(1, s / 13), fx = Math.sin(h.heading), fz = Math.cos(h.heading);
      for (let i = 0; i < 1 + 4 * k; i++) emit(e.pos.x + (rnd() - 0.5) * 0.15, e.pos.y + 0.05, e.pos.z + (rnd() - 0.5) * 0.15, fx * s * 0.12 + (rnd() - 0.5) * 0.9, 0.35 + rnd() * 0.7 * k, fz * s * 0.12 + (rnd() - 0.5) * 0.9, 0.7 + rnd() * 0.9, 0.22 + rnd() * 0.35 * k, 0);
      if (e.hind || s > 9) for (let i = 0; i < 6 * k * k; i++) emit(e.pos.x, e.pos.y + 0.03, e.pos.z, -fx * s * (0.05 + 0.12 * rnd()) + (rnd() - 0.5) * 2.0, 1.2 + rnd() * 2.6 * k, -fz * s * (0.05 + 0.12 * rnd()) + (rnd() - 0.5) * 2.0, 0.9, 0.012 + rnd() * 0.03, 1);
    },
    shift(dx, dz) { U.uOff.value.x -= dx; U.uOff.value.y -= dz; tcx += Math.round(dx / cellM); tcz += Math.round(dz / cellM); for (let i = 0; i < ND; i++) { dp[i * 3] += dx; dp[i * 3 + 2] += dz; } placedAt = [1e9, 1e9]; },
    update(dt, h, wind, others = []) {
      U.uTime.value += dt; su.time.value += dt * 12;
      U.uHorses.value = 1 + others.length; [h, ...others].forEach((o, i) => U.uHorse.value[i].set(o.x, o.z, Math.sin(o.heading), Math.cos(o.heading))); U.uWind.value.set(wind.x, wind.z).multiplyScalar(0.55);
      treadMap(h.x, h.z, dt);
      for (let i = 0; i < ND; i++) {
        if (da[i * 4] <= 0) continue; const c = da[i * 4 + 2] > 0.5; dl[i * 2] -= dt; da[i * 4] = Math.max(0, dl[i * 2] / dl[i * 2 + 1]);
        if (c) dv[i * 3 + 1] -= 9.8 * dt; else { const k = Math.exp(-dt * 2.2); for (let j = 0; j < 3; j++) dv[i * 3 + j] = dv[i * 3 + j] * k + (j === 0 ? wind.x : j === 2 ? wind.z : 0) * (1 - k); da[i * 4 + 1] += dt * 0.35; }
        for (let j = 0; j < 3; j++) dp[i * 3 + j] += dv[i * 3 + j] * dt;
        if (c) { const g = ground(dp[i * 3], dp[i * 3 + 2]) + 0.01; if (dp[i * 3 + 1] < g) { dp[i * 3 + 1] = g; dv[i * 3] *= 0.3; dv[i * 3 + 1] *= -0.2; dv[i * 3 + 2] *= 0.3; } }
      }
      dg.attributes.position.needsUpdate = dg.attributes.aD.needsUpdate = true;
      if (Math.hypot(h.x - placedAt[0], h.z - placedAt[1]) > 40) { placedAt = [h.x, h.z]; trees.place(h.x, h.z); }
    },
    view(camera, h, px) { // centre the detail on what the camera sees
      const d = new THREE.Vector3(); camera.getWorldDirection(d); const l = Math.hypot(d.x, d.z) || 1; d.x /= l; d.z /= l;
      U.uC.value.set(camera.position.x, camera.position.z); sky.position.set(camera.position.x, 0, camera.position.z); group.userData.ridge.position.set(camera.position.x, 0, camera.position.z);
      for (const { lu, tile } of layers) { const f = tile * 0.36; lu.uCen.value.set(camera.position.x + d.x * f, camera.position.z + d.z * f); }
      U.uEye.value.copy(layers[0].lu.uCen.value);
      dust.material.uniforms.uPx.value = px;
    },
  };
  return world;
}
