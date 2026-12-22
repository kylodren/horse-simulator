// The skeleton that drives the horse, drawn as bones with the tendons and ligaments that link them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { J, BONES, BI, H, WZ, EYE } from './rig.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const UP = new THREE.Vector3(0, 1, 0);

// The shapes are built once, joined into one mesh per bone, and shared by every horse.
let built;
function build() {
  const bone = new THREE.MeshStandardMaterial({ color: '#e6dac0', roughness: 0.55 }), dark = new THREE.MeshStandardMaterial({ color: '#1c1814', roughness: 0.9 });
  const heap = new Map();
  const add = (b, geo, mat = bone) => {
    const j = J[b], k = BI[b] + ' ' + mat.uuid; geo.translate(-j[0], -j[1], -j[2]); geo.deleteAttribute('uv'); geo.clearGroups(); if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    if (!heap.has(k)) heap.set(k, { bone: BI[b], mat, list: [] }); heap.get(k).list.push(geo);
  };
  const place = (geo, a, b) => { const d = b.clone().sub(a).normalize(); geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d)); geo.translate(a.x, a.y, a.z); return geo; };
  // Long bone: slim shaft, flared ends.
  const long = (a, b, r0, rm, r1) => {
    a = V(a); b = V(b); const L = a.distanceTo(b), p = [new THREE.Vector2(0, -r0 * 0.7)];
    for (let i = 0; i <= 26; i++) { const t = i / 26, e0 = Math.exp(-((t / 0.13) ** 2)), e1 = Math.exp(-(((1 - t) / 0.13) ** 2)); let r = rm + (r0 - rm) * e0 + (r1 - rm) * e1; if (t < 0.04) r *= 0.75 + t * 6; if (t > 0.96) r *= 0.75 + (1 - t) * 6; p.push(new THREE.Vector2(r, t * L)); }
    p.push(new THREE.Vector2(0, L + r1 * 0.7)); return place(new THREE.LatheGeometry(p, 18), a, b);
  };
  const ell = (c, rx, ry, rz, rotX = 0) => { const g = new THREE.SphereGeometry(1, 20, 14); g.scale(rx, ry, rz); g.rotateX(rotX); g.translate(c[0], c[1], c[2]); return g; };
  const tube = (pts, r, n = 26) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), n, r, 7);

  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', m = (x, y, z) => [x * s, y, z], j = (b) => J[b + L];
    // shoulder blade: a flat plate with a raised spine
    { const a = V(m(0.088, 1.475, 0.375)), b = V(j('humerus')), d = b.clone().sub(a), ln = d.length(); d.normalize();
      const sh = new THREE.Shape(); sh.moveTo(-0.1, 0.02); sh.quadraticCurveTo(-0.01, -0.025, 0.085, 0.035); sh.quadraticCurveTo(0.045, ln * 0.45, 0.032, ln * 0.93); sh.lineTo(-0.03, ln * 0.95); sh.quadraticCurveTo(-0.035, ln * 0.5, -0.1, 0.02);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 14 });
      const zx = new THREE.Vector3(1, 0, 0), side = new THREE.Vector3().crossVectors(d, zx).normalize().negate(), nrm = new THREE.Vector3().crossVectors(side, d).normalize();
      g.applyMatrix4(new THREE.Matrix4().makeBasis(side, d, nrm)); g.translate(a.x, a.y, a.z); add('scapula' + L, g);
      add('scapula' + L, long(a.clone().addScaledVector(d, 0.03).addScaledVector(zx, 0.012 * s).toArray(), a.clone().addScaledVector(d, ln * 0.8).addScaledVector(zx, 0.018 * s).toArray(), 0.007, 0.01, 0.006)); }
    add('humerus' + L, long(j('humerus'), j('radius'), 0.05, 0.026, 0.041));
    add('radius' + L, long(j('radius'), [j('cannonF')[0], j('cannonF')[1] + 0.05, j('cannonF')[2]], 0.041, 0.022, 0.036));
    add('radius' + L, long(m(0.15, 1.005, 0.385), m(0.15, 0.78, 0.45), 0.021, 0.013, 0.006));
    { const c = j('cannonF'); for (const [x, y, z, r] of [[-0.017, 0.022, 0.006, 0.019], [0.012, 0.022, 0.01, 0.02], [-0.018, -0.006, 0.006, 0.019], [0.008, -0.006, 0.012, 0.021], [0.022, 0.006, -0.008, 0.016], [0, 0.014, -0.046, 0.016]]) add('cannonF' + L, ell([c[0] + x * s, c[1] + y, c[2] + z], r, r * 0.72, r)); }
    add('cannonF' + L, long([j('cannonF')[0], j('cannonF')[1] - 0.025, j('cannonF')[2] + 0.004], j('pasternF'), 0.029, 0.0165, 0.024));
    for (const q of [-1, 1]) { add('cannonF' + L, long([j('cannonF')[0] + q * 0.014, j('cannonF')[1] - 0.03, j('cannonF')[2] - 0.014], [j('cannonF')[0] + q * 0.012, 0.31, j('cannonF')[2] - 0.014], 0.008, 0.005, 0.004)); }
    add('pasternF' + L, long(j('pasternF'), j('hoofF').map((v, i) => v * 0.62 + j('pasternF')[i] * 0.38), 0.022, 0.0155, 0.019)); add('pasternF' + L, long(j('hoofF').map((v, i) => v * 0.64 + j('pasternF')[i] * 0.36), j('hoofF'), 0.02, 0.017, 0.02));
    add('pasternF' + L, ell([j('pasternF')[0], 0.214, j('pasternF')[2] - 0.03], 0.021, 0.014, 0.011));
    const coffin = (c, b) => { const g = new THREE.CylinderGeometry(0.022, 0.044, 0.05, 24, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * 0.45); if (p.getY(i) < 0) p.setZ(i, p.getZ(i) + 0.024); } g.computeVertexNormals(); g.translate(c[0], c[1] - 0.034, c[2] + 0.008); add(b, g); };
    coffin(j('hoofF'), 'hoofF' + L); coffin(j('hoofH'), 'hoofH' + L);
    // hip and hind limb
    add('pelvis', long(m(0.195, 1.42, WZ(-0.375)), j('femur'), 0.034, 0.02, 0.036)); add('pelvis', long(m(0.195, 1.42, WZ(-0.375)), m(0.035, 1.485, WZ(-0.47)), 0.034, 0.026, 0.022)); add('pelvis', long(j('femur'), m(0.09, 1.275, WZ(-0.8)), 0.034, 0.018, 0.027)); add('pelvis', long(j('femur'), m(0.012, 1.16, WZ(-0.63)), 0.025, 0.014, 0.018));
    add('femur' + L, long(j('femur'), j('tibia'), 0.043, 0.027, 0.047)); add('femur' + L, ell([j('femur')[0] + 0.022 * s, j('femur')[1] + 0.02, j('femur')[2] - 0.035], 0.018, 0.034, 0.022));
    add('tibia' + L, ell(m(0.167, 0.962, WZ(-0.365)), 0.024, 0.027, 0.015, 0.4));
    add('tibia' + L, long(j('tibia'), [j('cannonH')[0], j('cannonH')[1] + 0.03, j('cannonH')[2] + 0.004], 0.047, 0.021, 0.03));
    { const c = j('cannonH'); add('cannonH' + L, long([c[0], c[1] + 0.0, c[2] - 0.026], [c[0], 0.7, WZ(-0.79)], 0.018, 0.015, 0.017)); add('cannonH' + L, ell([c[0], c[1] + 0.012, c[2] + 0.006], 0.028, 0.026, 0.026)); add('cannonH' + L, ell([c[0], c[1] - 0.024, c[2] + 0.002], 0.028, 0.012, 0.026)); add('cannonH' + L, ell([c[0], c[1] - 0.045, c[2] + 0.002], 0.027, 0.011, 0.025)); }
    add('cannonH' + L, long([j('cannonH')[0], j('cannonH')[1] - 0.05, j('cannonH')[2]], j('pasternH'), 0.028, 0.0165, 0.024));
    add('pasternH' + L, long(j('pasternH'), j('hoofH').map((v, i) => v * 0.62 + j('pasternH')[i] * 0.38), 0.022, 0.0155, 0.019)); add('pasternH' + L, long(j('hoofH').map((v, i) => v * 0.64 + j('pasternH')[i] * 0.36), j('hoofH'), 0.02, 0.017, 0.02));
    add('pasternH' + L, ell([j('pasternH')[0], 0.225, j('pasternH')[2] - 0.03], 0.021, 0.014, 0.011));
  }

  // ---- spine: neck, trunk, loin, croup and tail
  const spineY = (z) => { const t = [[0.62, 1.29], [0.5, 1.3], [0.3, 1.335], [0.1, 1.37], [-0.1, 1.395], [-0.3, 1.42], [-0.45, 1.43], [-0.62, 1.42], [-0.74, 1.405]]; for (let i = 0; i < t.length - 1; i++) if (z <= t[i][0] && z >= t[i + 1][0]) { const f = (z - t[i][0]) / (t[i + 1][0] - t[i][0]); return t[i][1] + (t[i + 1][1] - t[i][1]) * f; } return z > 0.62 ? 1.29 : 1.4; };
  const topY = (z) => { const t = [[0.62, 1.42], [0.5, 1.53], [0.4, 1.575], [0.28, 1.545], [0.12, 1.5], [-0.1, 1.49], [-0.4, 1.525], [-0.62, 1.49], [-0.74, 1.44]]; for (let i = 0; i < t.length - 1; i++) if (z <= t[i][0] && z >= t[i + 1][0]) { const f = (z - t[i][0]) / (t[i + 1][0] - t[i][0]); return t[i][1] + (t[i + 1][1] - t[i][1]) * f; } return z > 0.62 ? 1.4 : 1.43; };
  const plate = (x, y0, y1, z, w, lean) => { const g = new THREE.BoxGeometry(0.008, 1, w, 1, 4, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) + 0.5; p.setZ(i, p.getZ(i) * (0.75 + 0.45 * t) - lean * t); p.setY(i, y0 + (y1 - y0) * t); } g.translate(x, 0, z); g.computeVertexNormals(); return g; };
  for (let i = 0; i < 29; i++) {
    const z = 0.6 - i * 0.0468, b = z > -0.13 ? 'torso' : z > -0.4 ? 'lumbar' : 'pelvis', y = spineY(z), th = z > -0.13;
    add(b, ell([0, y, z], 0.024, 0.024, 0.0215)); add(b, plate(0, y + 0.015, topY(z), z, 0.026, th ? (z > 0.2 ? 0.05 : 0.025) : -0.012));
    if (!th && z > -0.46) for (const s of [1, -1]) add(b, long([0.02 * s, y + 0.005, z], [0.115 * s, y + 0.012, z + 0.012], 0.011, 0.008, 0.007));
    if (th && i < 16) { // ribs
      for (const s of [1, -1]) {
        const k = i / 15, w = 0.105 + 0.145 * Math.sin(Math.min(1, 0.22 + k * 1.1) * 1.57), low = i < 8 ? 0.925 - 0.0 * i : 0.94 + (i - 8) * 0.026, back = 0.05 + k * 0.13, mid = (y + low) / 2;
        add(z > -0.1 ? 'torso' : 'lumbar', tube([[0.022 * s, y + 0.005, z], [w * 0.55 * s, y + 0.012, z - 0.008], [w * 0.97 * s, y - 0.09, z - back * 0.35], [w * s, mid, z - back * 0.8], [w * 0.8 * s, low + 0.06, z - back + (i < 8 ? 0.02 : 0)], [(i < 8 ? 0.028 : 0.13 + 0.006 * (i - 8)) * s, low, z - back + (i < 8 ? 0.05 : 0.05)]], 0.0078));
      }
    }
  }
  add('torso', long([0, 1.07, 0.76], [0, 0.915, 0.13], 0.02, 0.017, 0.014));
  { // neck vertebrae follow the low S-curve inside the neck
    const c = new THREE.CatmullRomCurve3([[0, 1.29, 0.62], [0, 1.33, 0.71], [0, 1.44, 0.81], [0, 1.57, 0.9], [0, 1.7, 0.975], [0, 1.82, 1.045], [0, 1.915, 1.1], [0, 1.965, 1.14]].map(V)), own = ['neck1', 'neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'neck5'];
    for (let i = 0; i < 7; i++) { const a = c.getPointAt((i + 0.08) / 7), b = c.getPointAt((i + 0.94) / 7); add(own[i], long(a.toArray(), b.toArray(), 0.034, 0.025, 0.031)); for (const s of [1, -1]) { const m = a.clone().lerp(b, 0.55); add(own[i], ell([0.03 * s, m.y, m.z], i === 6 ? 0.03 : 0.018, 0.022, 0.026)); } }
  }
  for (let i = 0; i < 14; i++) { const t = i / 14 * 5.4, k = Math.floor(t), f = t - k, a = J['tail' + (k + 1)], b = J['tail' + Math.min(6, k + 2)], r = 0.017 * (1 - i / 17); add('tail' + (k + 1), ell([0, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f], r, r * 1.35, r, 0.3)); }
  // ---- skull and jaw, lofted from cross-sections
  const loft = (st, s0 = 0, arc = Math.PI * 2, n = 28) => { const p = [], ix = []; st.forEach(([u, t, b, w]) => { for (let j = 0; j <= n; j++) { const a = s0 + (j / n) * arc, c = Math.cos(a), q = Math.sin(a); p.push(...H(Math.sign(c) * Math.abs(c) ** 0.8 * w, u, (t + b) / 2 + (q * (t - b)) / 2)); } }); for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, c = a + n + 1; ix.push(a, c, a + 1, a + 1, c, c + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  const dbl = bone.clone(); dbl.side = THREE.DoubleSide;
  add('head', loft([[-0.035, -0.045, -0.055, 0.002], [-0.02, -0.022, -0.085, 0.032], [0.03, -0.004, -0.1, 0.046], [0.09, 0.008, -0.105, 0.05], [0.15, 0.012, -0.1, 0.058], [0.2, 0.011, -0.1, 0.066], [0.26, 0.004, -0.105, 0.06], [0.33, -0.006, -0.1, 0.045], [0.4, -0.015, -0.092, 0.035], [0.46, -0.03, -0.088, 0.029], [0.52, -0.055, -0.088, 0.026], [0.57, -0.068, -0.09, 0.025], [0.6, -0.074, -0.09, 0.018], [0.605, -0.08, -0.088, 0.002]]), dbl);
  for (const s of [1, -1]) {
    add('head', ell([EYE.c[0] * s * 0.86, EYE.c[1], EYE.c[2]], 0.02, 0.029, 0.029), dark);
    { const t = new THREE.TorusGeometry(0.031, 0.0065, 10, 28); t.rotateY(Math.PI / 2); t.translate(EYE.c[0] * s * 0.93, EYE.c[1], EYE.c[2]); add('head', t); }
    add('head', tube([H(0.055 * s, 0.05, -0.06), H(0.075 * s, 0.11, -0.055), H(0.078 * s, 0.17, -0.085), H(0.066 * s, 0.27, -0.082), H(0.045 * s, 0.36, -0.08)], 0.0085));
    add('head', tube([H(0.056 * s, 0.045, -0.06), H(0.052 * s, 0.075, -0.13), H(0.047 * s, 0.115, -0.2), H(0.043 * s, 0.17, -0.215), H(0.036 * s, 0.27, -0.19), H(0.028 * s, 0.4, -0.145), H(0.022 * s, 0.5, -0.12), H(0.016 * s, 0.575, -0.105)], 0.0135, 40));
    { const g = new THREE.SphereGeometry(1, 18, 12); g.scale(0.008, 0.062, 0.05); const c = H(0.049 * s, 0.125, -0.15); g.rotateX(0.9); g.translate(...c); add('head', g); }
    for (let i = 0; i < 6; i++) { const u = 0.265 + i * 0.027; for (const [v, d] of [[-0.108, 0.016], [-0.13, 0.016]]) { const g = new THREE.BoxGeometry(0.016, 0.02, 0.0235); g.rotateX(0.873); g.translate(...H(0.034 * s * (1 - i * 0.03), u, v)); add('head', g); void d; } }
    for (let i = 0; i < 3; i++) for (const v of [-0.096, -0.108]) { const g = new THREE.BoxGeometry(0.009, 0.012, 0.016); g.rotateX(0.873 + (v < -0.1 ? 0.3 : -0.3)); g.translate(...H((0.005 + i * 0.0085) * s, 0.602 - i * i * 0.004, v)); add('head', g); }
  }

  // ---- tendons and ligaments: lines strung between bones, brighter as they take load
  const bands = [], COL = { tendon: '#e0a13c', link: '#46a9c4', sling: '#c0563f', nuchal: '#8fb56a' };
  const band = (kind, pts, r, leg) => bands.push({ kind, r, leg, pts: pts.map(([b, p]) => ({ b: BI[b], o: V(p).sub(V(J[b])) })) });
  for (const [s, L, fl, hl] of [[1, 'L', 2, 0], [-1, 'R', 3, 1]]) {
    const m = (x, y, z) => [x * s, y, z], h = (x, y, z) => [x * s, y, WZ(z)];
    band('tendon', [['radius' + L, m(0.15, 0.93, 0.4)], ['radius' + L, m(0.147, 0.62, 0.418)], ['cannonF' + L, m(0.145, 0.5, 0.405)], ['cannonF' + L, m(0.143, 0.34, 0.426)], ['pasternF' + L, m(0.143, 0.212, 0.41)], ['pasternF' + L, m(0.143, 0.13, 0.468)], ['hoofF' + L, m(0.143, 0.045, 0.55)]], 0.0062, fl);
    band('tendon', [['cannonF' + L, m(0.143, 0.46, 0.438)], ['cannonF' + L, m(0.143, 0.3, 0.437)], ['pasternF' + L, m(0.143, 0.218, 0.422)], ['pasternF' + L, m(0.143, 0.165, 0.515)]], 0.0042, fl);
    band('link', [['humerus' + L, m(0.16, 1.17, 0.77)], ['humerus' + L, m(0.165, 1.02, 0.6)], ['radius' + L, m(0.155, 0.86, 0.53)]], 0.006, fl);
    band('link', [['femur' + L, h(0.165, 0.985, -0.375)], ['tibia' + L, h(0.16, 0.8, -0.505)], ['cannonH' + L, h(0.14, 0.575, -0.655)]], 0.0062, hl);
    band('link', [['femur' + L, h(0.165, 1.0, -0.49)], ['tibia' + L, h(0.155, 0.83, -0.67)], ['cannonH' + L, h(0.14, 0.7, -0.81)], ['cannonH' + L, h(0.136, 0.5, -0.775)], ['cannonH' + L, h(0.135, 0.33, -0.768)], ['pasternH' + L, h(0.135, 0.222, -0.782)], ['pasternH' + L, h(0.135, 0.14, -0.73)], ['hoofH' + L, h(0.135, 0.045, -0.645)]], 0.0062, hl);
    band('tendon', [['cannonH' + L, h(0.135, 0.54, -0.735)], ['cannonH' + L, h(0.135, 0.31, -0.753)], ['pasternH' + L, h(0.135, 0.23, -0.768)], ['pasternH' + L, h(0.135, 0.175, -0.675)]], 0.0042, hl);
    for (const [z, y] of [[0.52, 1.12], [0.38, 1.06], [0.24, 1.06], [0.1, 1.1]]) band('sling', [['scapula' + L, m(0.095, 1.49, 0.33)], ['torso', m(0.17, (1.49 + y) / 2, (0.33 + z) / 2)], ['torso', m(0.2, y, z)]], 0.0036, fl);
  }
  band('nuchal', [['head', H(0, -0.015, -0.03)], ['neck4', [0, 1.8, 0.86]], ['neck2', [0, 1.64, 0.67]], ['torso', [0, 1.565, 0.44]]], 0.0075, -1);
  return { bands, COL, parts: [...heap.values()].map(({ bone, mat, list }) => ({ bone, mat, geo: mergeGeometries(list) })), cord: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0), cordMat: new THREE.MeshStandardMaterial({ roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0 }) };
}

export function makeSkeleton() {
  const { bands, COL, parts, cord, cordMat } = (built ??= build()), group = new THREE.Group(); group.visible = false;
  const nodes = parts.map(({ bone, mat, geo }) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.castShadow = true; m.userData.bone = bone; group.add(m); return m; });
  const nSeg = bands.reduce((a, b) => a + b.pts.length - 1, 0);
  const bm = new THREE.InstancedMesh(cord, cordMat, nSeg); bm.frustumCulled = false; group.add(bm);
  const base = Object.fromEntries(Object.entries(COL).map(([k, c]) => [k, new THREE.Color(c)])), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), D = new THREE.Vector3(), C = new THREE.Color();
  return {
    group, COL,
    update(h) {
      if (!group.visible) return;
      for (const g of nodes) { g.position.copy(h.p[g.userData.bone]); g.quaternion.copy(h.q[g.userData.bone]); }
      let n = 0; const at = (p, o) => o.copy(p.o).applyQuaternion(h.q[p.b]).add(h.p[p.b]);
      for (const b of bands) {
        const t = b.leg < 0 ? 0.4 : h.legs[b.leg].load; C.copy(base[b.kind]).multiplyScalar(0.55 + 1.7 * t);
        for (let i = 0; i < b.pts.length - 1; i++) { at(b.pts[i], A); at(b.pts[i + 1], B); D.copy(B).sub(A); const l = D.length(); M.compose(A, Q.setFromUnitVectors(UP, D.divideScalar(l)), S.set(b.r, l, b.r)); bm.setMatrixAt(n, M); bm.setColorAt(n++, C); }
      }
      bm.instanceMatrix.needsUpdate = true; bm.instanceColor.needsUpdate = true;
    },
  };
}
