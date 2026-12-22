// Horse body rendering: dual-quaternion skinning, soft-tissue motion and the coat shader.
import * as THREE from 'three';
import { BONES, J, EYE, HEAD_ANGLE, HEAD_ORIGIN, H } from './rig.js';

const NB = BONES.length;

export class Pose {
  constructor() {
    this.data = new Float32Array(NB * 8);
    this.tex = new THREE.DataTexture(this.data, NB * 2, 1, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.needsUpdate = true;
    this.u = {
      boneTex: { value: this.tex },
      uJig: { value: Array.from({ length: 5 }, () => new THREE.Vector3()) },
      uAct: { value: new THREE.Vector4() },
      uBreath: { value: 0 },
    };
  }
  update(h) {
    const d = this.data, v = new THREE.Vector3();
    for (let i = 0; i < NB; i++) {
      const q = h.q[i], p = h.p[i], r = J[BONES[i]], o = i * 8;
      v.set(r[0], r[1], r[2]).applyQuaternion(q);
      const tx = p.x - v.x, ty = p.y - v.y, tz = p.z - v.z;
      d[o] = q.x; d[o + 1] = q.y; d[o + 2] = q.z; d[o + 3] = q.w;
      d[o + 4] = 0.5 * (tx * q.w + ty * q.z - tz * q.y);
      d[o + 5] = 0.5 * (-tx * q.z + ty * q.w + tz * q.x);
      d[o + 6] = 0.5 * (tx * q.y - ty * q.x + tz * q.w);
      d[o + 7] = 0.5 * (-tx * q.x - ty * q.y - tz * q.z);
    }
    this.tex.needsUpdate = true;
    const j = this.u.uJig.value;
    j[0].copy(h.legs[2].jig); j[1].copy(h.legs[3].jig); j[2].copy(h.legs[0].jig); j[3].copy(h.legs[1].jig); j[4].copy(h.belly.x);
    this.u.uAct.value.set(h.legs[2].act, h.legs[3].act, h.legs[0].act, h.legs[1].act);
    this.u.uBreath.value = Math.sin(h.breath) * (0.0028 + 0.0075 * h.effort);
  }
  // CPU version, for hair roots.
  apply(idx, wts, o, n, px, py, pz, out, dirOnly = false) {
    const d = this.data;
    let rx = 0, ry = 0, rz = 0, rw = 0, ex = 0, ey = 0, ez = 0, ew = 0;
    const b0 = idx[o] * 8;
    for (let k = 0; k < n; k++) {
      const w0 = wts[o + k]; if (w0 === 0) continue;
      const b = idx[o + k] * 8;
      const s = d[b] * d[b0] + d[b + 1] * d[b0 + 1] + d[b + 2] * d[b0 + 2] + d[b + 3] * d[b0 + 3] < 0 ? -w0 : w0;
      rx += d[b] * s; ry += d[b + 1] * s; rz += d[b + 2] * s; rw += d[b + 3] * s;
      ex += d[b + 4] * s; ey += d[b + 5] * s; ez += d[b + 6] * s; ew += d[b + 7] * s;
    }
    const l = 1 / Math.hypot(rx, ry, rz, rw); rx *= l; ry *= l; rz *= l; rw *= l; ex *= l; ey *= l; ez *= l; ew *= l;
    const ax = ry * pz - rz * py + rw * px, ay = rz * px - rx * pz + rw * py, az = rx * py - ry * px + rw * pz;
    let x = px + 2 * (ry * az - rz * ay), y = py + 2 * (rz * ax - rx * az), z = pz + 2 * (rx * ay - ry * ax);
    if (!dirOnly) {
      x += 2 * (rw * ex - ew * rx + ry * ez - rz * ey);
      y += 2 * (rw * ey - ew * ry + rz * ex - rx * ez);
      z += 2 * (rw * ez - ew * rz + rx * ey - ry * ex);
    }
    return out.set(x, y, z);
  }
}

export const DQ_GLSL = /* glsl */ `
uniform highp sampler2D boneTex;
void dqAdd(float b, float w, vec4 r0, inout vec4 r, inout vec4 d) {
  if (w <= 0.0) return;
  int i = int(b + 0.5) * 2;
  vec4 a = texelFetch(boneTex, ivec2(i, 0), 0), e = texelFetch(boneTex, ivec2(i + 1, 0), 0);
  float s = dot(a, r0) < 0.0 ? -w : w;
  r += a * s; d += e * s;
}
vec3 dqRot(vec4 r, vec3 v) { return v + 2.0 * cross(r.xyz, cross(r.xyz, v) + r.w * v); }
vec3 dqMove(vec4 r, vec4 d) { return 2.0 * (r.w * d.xyz - d.w * r.xyz + cross(r.xyz, d.xyz)); }
void dqBlend4(vec4 b, vec4 w, inout vec4 r, inout vec4 d, vec4 r0) {
  dqAdd(b.x, w.x, r0, r, d); dqAdd(b.y, w.y, r0, r, d); dqAdd(b.z, w.z, r0, r, d); dqAdd(b.w, w.w, r0, r, d);
}
uniform vec3 uJig[5]; uniform vec4 uAct; uniform float uBreath;
float gauss3(vec3 d) { return exp(-dot(d, d)); }
void softTissue(vec3 p, out float a, out float b, out float c) {
  float x = abs(p.x);
  a = gauss3((vec3(x, p.yz) - vec3(0.17, 1.07, 0.5)) / vec3(0.13, 0.21, 0.19));
  b = gauss3((vec3(x, p.yz) - vec3(0.17, 1.17, -0.55)) / vec3(0.16, 0.25, 0.24));
  c = gauss3((p - vec3(0.0, 0.92, -0.06)) / vec3(0.4, 0.26, 0.38));
}
`;
export const BODY_PARS = /* glsl */ `
attribute vec4 bA, bB, wA, wB, mA, mB;
${DQ_GLSL}
void horseSkin(inout vec3 p, inout vec3 n, inout vec3 t) {
  float a, b, c; softTissue(p, a, b, c);
  bool left = p.x > 0.0;
  p += n * (0.0085 * (left ? uAct.x : uAct.y) * a + 0.0095 * (left ? uAct.z : uAct.w) * b);
  p += n * uBreath * gauss3((p - vec3(0.0, 1.13, -0.03)) / vec3(0.6, 0.34, 0.33)) * smoothstep(0.03, 0.2, abs(p.x));
  vec4 r0 = texelFetch(boneTex, ivec2(int(bA.x + 0.5) * 2, 0), 0), r = vec4(0.0), d = vec4(0.0);
  dqBlend4(bA, wA, r, d, r0); dqBlend4(bB, wB, r, d, r0);
  float l = length(r); r /= l; d /= l;
  p = dqRot(r, p) + dqMove(r, d);
  p += (left ? uJig[0] : uJig[1]) * a + (left ? uJig[2] : uJig[3]) * b + uJig[4] * c;
  n = dqRot(r, n); t = dqRot(r, t);
}
`;

export const NOISE_GLSL = /* glsl */ `
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 * vnoise(p) + 0.27 * vnoise(p * 2.1 + 7.7) + 0.15 * vnoise(p * 4.3 + 3.1) + 0.08 * vnoise(p * 8.7); }
`;

const f = (x) => x.toFixed(5);
const cH = Math.cos(HEAD_ANGLE), sH = Math.sin(HEAD_ANGLE);
const COAT_PARS = /* glsl */ `
uniform vec3 cBase, cDark, cLight, cPoint, cSkin, cPink, cHoof, cWhite;
uniform float uPoint, uDapple, uMuzzle, uBlaze, uRoan, uGhost, uDay;
uniform vec4 uSock; // left fore, right fore, left hind, right hind
varying vec3 vRest, vRestN, vRestT; varying vec4 vM; varying vec2 vM2;
${NOISE_GLSL}
// Individual coat hairs: short strokes scattered through space and laid along the coat direction.
vec3 coatHairs(vec3 p, vec3 t, vec3 b, float cell, float wd) {
  vec3 g = p / cell, i = floor(g - 0.5); float best = 0.0, tilt = 0.0, id = 0.5;
  for (int k = 0; k < 8; k++) {
    vec3 c = i + vec3(k & 1, (k >> 1) & 1, k >> 2), r = h33(c), q = h33(c + 19.19);
    for (int j = 0; j < 2; j++) {
      vec3 e = j == 0 ? r : q, d = g - c - e;
      float a = dot(d, t), s = dot(d, b) + a * (e.x - 0.5) * 0.4;
      float w = wd * (0.7 + 0.6 * e.y);
      float h = (1.0 - smoothstep(0.0, w, abs(s))) * (1.0 - smoothstep(0.2, 0.5, abs(a))) * (0.45 + 0.55 * e.z);
      if (h > best) { best = h; tilt = clamp(s / w, -1.0, 1.0); id = e.y; }
    }
  }
  return vec3(best, tilt * best, id);
}
float cells(vec3 p) {
  vec3 i = floor(p), f0 = fract(p); float m = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = vec3(x, y, z); vec3 d = c + h33(i + c) - f0; m = min(m, dot(d, d));
  }
  return sqrt(m);
}
struct Coat { vec3 col; float rough; float spec; float hair; float tilt; float skin; float hoof; };
Coat coatAt(vec3 p, vec3 n, vec3 t, float px) {
  Coat c;
  vec3 b = normalize(cross(n, t));
  float x = abs(p.x), n1 = fbm(p * 9.0), n2 = fbm(p * 34.0 + 5.0), n3 = vnoise(p * 3.1 + 2.0);
  vec3 q = p - vec3(${f(HEAD_ORIGIN[0])}, ${f(HEAD_ORIGIN[1])}, ${f(HEAD_ORIGIN[2])});
  float hu = -${f(sH)} * q.y + ${f(cH)} * q.z, hv = ${f(cH)} * q.y + ${f(sH)} * q.z;
  float inHead = smoothstep(-0.36, -0.28, hv) * smoothstep(-0.05, 0.02, hu);
  bool fore = p.z > 0.05;
  // countershading: darker along the topline, paler underneath and inside the legs
  vec3 col = cBase;
  float top = smoothstep(0.35, 0.95, n.y) * smoothstep(1.2, 1.5, p.y) + 0.25 * smoothstep(1.25, 1.55, p.y);
  col = mix(col, cDark, clamp(top, 0.0, 1.0) * 0.6);
  float under = smoothstep(0.1, -0.8, n.y) * smoothstep(1.15, 0.85, p.y) * smoothstep(0.66, 0.84, p.y);
  float inner = smoothstep(-0.2, 0.9, -sign(p.x) * n.x) * smoothstep(1.05, 0.85, p.y);
  col = mix(col, cLight, clamp(under * 0.75 + inner * 0.5, 0.0, 1.0));
  col *= 0.86 + 0.28 * n3 + 0.12 * (n1 - 0.5);
  // dapples
  if (uDapple > 0.0) {
    float d = cells(p * 21.0 + n1 * 0.9) + (n2 - 0.5) * 0.22, rump = smoothstep(0.1, -0.45, p.z) + 0.55 * smoothstep(0.62, 0.2, abs(p.z - 0.25));
    float w = clamp(rump, 0.0, 1.0) * smoothstep(0.7, 1.0, p.y) * (1.0 - inHead) * (0.55 + 0.6 * n3);
    col = mix(col, mix(cLight, cDark, smoothstep(0.18, 0.8, d)), uDapple * w);
    col = mix(col, cDark, uDapple * 0.5 * smoothstep(0.85, 0.45, p.y) * (0.6 + 0.4 * n1));
  }
  // dark points: legs, muzzle, ear rims
  float ly = p.y + (n1 - 0.5) * 0.16 + (n2 - 0.5) * 0.05;
  float leg = p.y < 1.0 ? (fore ? smoothstep(0.7, 0.44, ly) : smoothstep(0.8, 0.52, ly)) : 0.0;
  col = mix(col, cPoint, leg * uPoint);
  float muz = inHead * smoothstep(0.43, 0.585, hu + (n1 - 0.5) * 0.06);
  col = mix(col, cPoint, muz * uMuzzle);
  float ear = vM2.y * step(0.5, vM2.y);
  col = mix(col, cPoint, ear * 0.55 * uPoint * smoothstep(2.1, 2.2, p.y));
  col = mix(col, cDark * 0.55, vM2.x * 0.75);
  // white markings
  float sock = fore ? (p.x > 0.0 ? uSock.x : uSock.y) : (p.x > 0.0 ? uSock.z : uSock.w);
  float white = smoothstep(0.012, -0.012, p.y - sock + (n1 - 0.5) * 0.07 + (n2 - 0.5) * 0.03) * step(0.01, sock);
  float bw = mix(0.036, 0.016, smoothstep(0.15, 0.27, hu)); bw = mix(bw, 0.024, smoothstep(0.42, 0.53, hu));
  float blaze = smoothstep(0.004, -0.004, x - bw * uBlaze + (n1 - 0.5) * 0.02 + (n2 - 0.5) * 0.008) * step(0.05, uBlaze);
  blaze *= inHead * smoothstep(0.075, 0.1, hu + (n1 - 0.5) * 0.03) * smoothstep(-0.055, -0.03, hv) * (uBlaze < 0.99 ? smoothstep(0.215, 0.185, hu + (n1 - 0.5) * 0.06) : 1.0);
  white = max(white, blaze);
  col = mix(col, cWhite, white);
  // bare skin around the lips, nostrils and eyes
  float ed = length(vec3(x, p.yz) - vec3(${EYE.c.map(f).join(', ')}));
  float bare = max(inHead * smoothstep(0.53, 0.605, hu + (n1 - 0.5) * 0.03), smoothstep(0.0355, 0.0285, ed));
  vec3 skin = mix(cSkin, cPink, blaze) * (0.8 + 0.4 * n2);
  col = mix(col, skin, bare * 0.82);
  // hairs
  float fade = smoothstep(0.0011, 0.0003, px);
  float fine = smoothstep(0.0005, 0.00014, px);
  vec3 hr = vec3(0.45, 0.0, 0.5);
  if (fade > 0.0) { vec3 a = coatHairs(p, t, b, 0.0098, 0.062); hr = mix(hr, a, fade); }
  if (fine > 0.0) { vec3 a = coatHairs(p + 3.1, t, b, 0.0056, 0.07); hr.xy = mix(hr.xy, max(hr.xy, a.xy), fine * 0.75); }
  float hairy = (1.0 - bare * 0.85) * (1.0 - vM2.x * 0.3);
  // tufts read at mid distance where single hairs no longer resolve
  float tuft = fbm((p - t * dot(p, t) * 0.8) * 95.0);
  col *= mix(1.0, 0.84 + 0.27 * hr.x + 0.14 * (hr.z - 0.5), hairy);
  col *= mix(1.0, 0.84 + 0.32 * tuft, hairy * 0.8);
  if (uRoan > 0.0) col = mix(col, cWhite * 0.8, uRoan * step(0.72, hr.z) * hr.x * hairy);
  c.tilt = hr.y * hairy; c.hair = hr.x;
  // hooves
  float hoof = smoothstep(-0.06, 0.06, vM.y);
  if (hoof > 0.0) {
    float a = atan(p.x - sign(p.x) * 0.14, p.z - (fore ? 0.55 : -0.54));
    float streak = vnoise(vec3(a * 26.0, p.y * 9.0, 1.0)) * 0.6 + vnoise(vec3(a * 70.0, p.y * 14.0, 4.0)) * 0.4;
    float ring = 0.5 + 0.5 * sin(p.y * 620.0 + n1 * 3.0);
    vec3 hc = mix(cHoof, vec3(0.42, 0.33, 0.23), clamp(step(0.01, sock) * 0.75, 0.0, 1.0)) * (0.62 + 0.6 * streak) * (0.93 + 0.07 * ring);
    hc = mix(hc, vec3(0.36, 0.3, 0.22), smoothstep(0.03, 0.0, p.y) * 0.35);
    col = mix(col, hc, hoof);
  }
  // road dust low on the legs
  col = mix(col, vec3(0.32, 0.25, 0.17), 0.22 * smoothstep(0.34, 0.02, p.y) * (0.4 + 0.8 * n1));
  c.col = col; c.hoof = hoof; c.skin = bare;
  c.rough = mix(mix(0.385 + 0.13 * n2 + 0.05 * tuft, 0.5, bare), 0.42, hoof) - 0.03 * hr.x;
  c.spec = mix(mix(1.15 * (0.7 + 0.6 * tuft), 0.55, bare), 0.6, hoof) * (1.0 - 0.7 * vM2.x);
  return c;
}
`;

export function makeBody(geometry, pose, coat) {
  const u = { ...pose.u, ...coat.u };
  const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, anisotropy: 0.6, sheen: 0.14, sheenRoughness: 0.4, sheenColor: new THREE.Color('#ffffff'), ior: 1.5 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${BODY_PARS}\nvarying vec3 vRest, vRestN, vRestT; varying vec4 vM; varying vec2 vM2;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 skP = position * 2.5, objectNormal = normalize(normal), objectTangent = normalize(tangent.xyz + vec3(1e-4, 2e-4, 3e-4));
        vRest = skP; vRestN = objectNormal; vRestT = objectTangent; vM = mA; vM2 = mB.xy;
        horseSkin(skP, objectNormal, objectTangent);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = skP;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${COAT_PARS}\nCoat coat;`)
      .replace('#include <color_fragment>', `
        float px = length(fwidth(vRest)) * 0.7;
        coat = coatAt(vRest, normalize(vRestN), normalize(vRestT - vRestN * dot(vRestT, vRestN) + 1e-4), px);
        diffuseColor.rgb = coat.col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = coat.rough;')
      .replace('#include <normal_fragment_maps>', `
        normal = normalize(normal + tbn[1] * coat.tilt * 0.34 * (1.0 - coat.hoof));
        { float w = coat.skin * 0.35; vec3 q = vRest * 420.0; normal = normalize(normal + w * 0.35 * (tbn[0] * (vnoise(q) - 0.5) + tbn[1] * (vnoise(q + 31.0) - 0.5))); }
        tbn[2] = normal;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColorBlended *= coat.spec; material.specularF90 *= mix(coat.spec, 1.0, 0.3);
        #ifdef USE_SHEEN
          material.sheenColor = mix(coat.col, vec3(0.6), 0.25) * 0.5 * (1.0 - coat.hoof) * (1.0 - coat.skin);
        #endif`)
      .replace('#include <aomap_fragment>', `
        float ao = clamp(vM.x, 0.0, 1.0); ao = mix(ao, ao * ao, 0.25);
        float cav = clamp(0.5 + 0.5 * vM.z, 0.0, 1.0);
        reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao;
        reflectedLight.directDiffuse *= mix(1.0, ao, 0.3); reflectedLight.directSpecular *= mix(0.55, 1.0, ao) * (0.75 + 0.5 * coat.hair);
        #ifdef USE_SHEEN
          sheenSpecularIndirect *= ao; sheenSpecularDirect *= ao;
        #endif
        // light that has passed through thin skin: ears against the sun
        reflectedLight.directDiffuse += vM2.y * step(0.5, vM2.y) * coat.col * vec3(1.0, 0.42, 0.26) * 0.10;`)
      .replace('#include <opaque_fragment>', `outgoingLight = dot(outgoingLight, vec3(1.0)) < 60.0 ? min(outgoingLight, vec3(3.0)) : vec3(0.0);
        #include <opaque_fragment>
        if (uGhost > 0.0) {
          float rim = pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), mix(2.2, 1.5, uDay));
          // a pale glow against the dark studio; outdoors a deep edge as well, so the outline holds against both sky and grass
          vec3 glow = mix(vec3(0.55, 0.75, 0.95) * (0.15 + rim), mix(vec3(0.5, 0.7, 0.92), vec3(0.03, 0.10, 0.22), smoothstep(0.35, 0.8, rim)), uDay);
          gl_FragColor = vec4(mix(gl_FragColor.rgb, glow, uGhost * 0.85), mix(1.0, mix(0.07, 0.08, uDay) + 0.75 * rim, uGhost));
        }`);
  };
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
  const dm = new THREE.MeshDepthMaterial();
  dm.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, pose.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${BODY_PARS}\nattribute vec4 tangent;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position * 2.5, n0 = normalize(normal), t0 = tangent.xyz; horseSkin(transformed, n0, t0); transformed -= n0 * 0.0025;');
  };
  mesh.customDepthMaterial = dm;
  return mesh;
}

// ------------------------------------------------------------------ eyes
export function makeEyes(pose) {
  const g = new THREE.Group();
  const ax = new THREE.Vector3(...H(0, 1, 0.3)).sub(new THREE.Vector3(...H(0, 0, 0))).normalize();
  const geo = new THREE.SphereGeometry(1, 64, 48);
  const skin = new THREE.Color('#1c1512');
  const parts = [];
  for (const s of [1, -1]) {
    const m = new THREE.MeshPhysicalMaterial({ color: '#2a1408', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.02, ior: 1.38, envMapIntensity: 1.35 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.eAx = { value: ax };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vE; uniform vec3 eAx;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `
          vec3 e = normalize(vE); vec3 up = normalize(cross(eAx, vec3(1.0, 0.0, 0.0))); if (up.y < 0.0) up = -up;
          float a = dot(e, eAx), b = dot(e, up), r = length(vec2(a, b * 1.12));
          float pupil = 1.0 - smoothstep(0.92, 1.08, length(vec2(a / 0.42, b / 0.21)));
          float ang = atan(b, a), fib = vnoise(vec3(ang * 14.0, r * 5.0, 2.0));
          vec3 iris = mix(vec3(0.011, 0.005, 0.0025), vec3(0.036, 0.0165, 0.007), fib * smoothstep(0.2, 0.75, r));
          vec3 col = mix(iris, vec3(0.004, 0.004, 0.007), pupil);
          col = mix(col, vec3(0.014, 0.008, 0.006), smoothstep(0.7, 0.82, r));
          col = mix(col, vec3(0.05, 0.03, 0.025), smoothstep(0.92, 1.0, r));
          diffuseColor.rgb = col;`);
    };
    const eye = new THREE.Mesh(geo, m); eye.scale.setScalar(EYE.r); eye.frustumCulled = false;
    // Upper lid: a shell that slides down over the eyeball to blink.
    const lidG = new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, 1.05);
    const lid = new THREE.Mesh(lidG, new THREE.MeshPhysicalMaterial({ color: skin, roughness: 0.55, side: THREE.DoubleSide })); lid.scale.setScalar(EYE.r * 1.055); lid.frustumCulled = false;
    lid.receiveShadow = eye.receiveShadow = true;
    g.add(eye, lid); parts.push({ s, eye, lid });
  }
  const hq = new THREE.Quaternion(), v = new THREE.Vector3(), q2 = new THREE.Quaternion(), upv = new THREE.Vector3();
  g.userData.update = (h, bi) => {
    hq.copy(h.q[bi.head]);
    for (const { s, eye, lid } of parts) {
      v.set(EYE.c[0] * s - J.head[0], EYE.c[1] - J.head[1], EYE.c[2] - J.head[2]).applyQuaternion(hq).add(h.p[bi.head]);
      eye.position.copy(v); eye.quaternion.copy(hq);
      lid.position.copy(v);
      const open = 1.0 - h.blink; // cap points up when open, outward when shut
      upv.set(s * Math.cos(open * 1.62 + 0.12), Math.sin(open * 1.62 + 0.12), 0);
      const side = new THREE.Vector3().crossVectors(ax, new THREE.Vector3(1, 0, 0)).normalize(); if (side.y < 0) side.negate();
      const dir = new THREE.Vector3(1, 0, 0).multiplyScalar(upv.x).addScaledVector(side, upv.y).normalize();
      q2.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); lid.quaternion.copy(hq).multiply(q2);
    }
  };
  return g;
}

// ------------------------------------------------------------------ coats
const C = (x) => new THREE.Color(x);
export const COATS = {
  bay: { label: 'Bay', chip: ['#6b3216', '#15100e'], base: '#5e3116', dark: '#33190c', light: '#8f5d31', point: '#0f0b0a', skin: '#1f1a19', point_: 1, muzzle: 0.85, sock: [0, 0, 0.26, 0], blaze: 0.75, mane: { col: '#0d0908', tip: '#1c110b', len: 1, wave: 0.25, feather: 0 }, sheen: 1 },
  chestnut: { label: 'Chestnut', chip: ['#a3521f', '#c98a4a'], base: '#7f4425', dark: '#542a14', light: '#a36c43', point: '#6b371d', skin: '#4a352c', point_: 0.35, muzzle: 0.35, sock: [0.3, 0, 0.42, 0.4], blaze: 1.35, mane: { col: '#865632', tip: '#b88a5c', len: 1.05, wave: 0.35, feather: 0 }, sheen: 1 },
  black: { label: 'Black, long mane', chip: ['#17141a', '#050506'], base: '#15110f', dark: '#0a0808', light: '#251a14', point: '#080707', skin: '#161314', point_: 0.6, muzzle: 0.5, sock: [0, 0, 0, 0], blaze: 0, mane: { col: '#070606', tip: '#120d0b', len: 1.7, wave: 1, feather: 1 }, sheen: 1.4 },
  grey: { label: 'Dapple grey', chip: ['#b9babd', '#4c4e54'], base: '#8f9094', dark: '#4b4d53', light: '#c9c9ca', point: '#2c2d31', skin: '#232326', point_: 0.85, muzzle: 0.85, dapple: 0.62, sock: [0, 0, 0, 0], blaze: 0, mane: { col: '#77777a', tip: '#c4c2be', len: 1.3, wave: 0.7, feather: 0 }, sheen: 1 },
  palomino: { label: 'Palomino', chip: ['#cf9648', '#f1e3c4'], base: '#b0874f', dark: '#866138', light: '#d3b68c', point: '#a07a4a', skin: '#3a2f2a', point_: 0.2, muzzle: 0.45, sock: [0.32, 0.28, 0, 0.36], blaze: 1.15, mane: { col: '#c9b898', tip: '#e6dcc7', len: 1.2, wave: 0.45, feather: 0 }, sheen: 1 },
  buckskin: { label: 'Buckskin', chip: ['#b98d55', '#17110d'], base: '#9f7f55', dark: '#705537', light: '#c2a67e', point: '#120d0b', skin: '#211b19', point_: 1, muzzle: 0.9, sock: [0, 0, 0, 0], blaze: 0, mane: { col: '#0e0a08', tip: '#22150d', len: 1.05, wave: 0.3, feather: 0 }, sheen: 1 },
};
export function makeCoat() {
  const u = { uGhost: { value: 0 }, uDay: { value: 0 } };
  for (const k of ['cBase', 'cDark', 'cLight', 'cPoint', 'cSkin', 'cPink', 'cHoof', 'cWhite']) u[k] = { value: new THREE.Color() };
  for (const k of ['uPoint', 'uDapple', 'uMuzzle', 'uBlaze', 'uRoan']) u[k] = { value: 0 };
  u.uSock = { value: new THREE.Vector4() };
  u.cPink.value.set('#b98779'); u.cHoof.value.set('#3a322b'); u.cWhite.value.set('#e9e3d8');
  return {
    u,
    set(id, marks) { // marks: white legs and face for one particular horse
      const c = { ...COATS[id], ...marks };
      u.cBase.value.copy(C(c.base)); u.cDark.value.copy(C(c.dark)); u.cLight.value.copy(C(c.light)); u.cPoint.value.copy(C(c.point)); u.cSkin.value.copy(C(c.skin));
      u.uPoint.value = c.point_; u.uDapple.value = c.dapple ?? 0; u.uMuzzle.value = c.muzzle; u.uBlaze.value = c.blaze; u.uRoan.value = c.dapple ? 0.35 : 0;
      u.uSock.value.set(...c.sock);
      return c;
    },
  };
}
