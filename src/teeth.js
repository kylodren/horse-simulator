// Goofy buck teeth: two big front incisors that come out from under the top lip and hang over the bottom one.
import * as THREE from 'three';
import { J, BI, H } from './rig.js';

const { sin, cos, abs, sign, PI } = Math, lerp = (a, b, t) => a + (b - a) * t;
// Path of a tooth in the side view of the head (along the face, away from the chin): from inside the top lip straight down towards the ground.
const PATH = [[0.609, -0.063], [0.640, -0.0905], [0.668, -0.121]];
const WIDE = 0.0216, THICK = 0.0082, ROWS = 40, AROUND = 36;

function build() {
  const p = [], c = [], ix = [], root = new THREE.Color('#d2b67c'), tip = new THREE.Color('#f7f0de'), col = new THREE.Color();
  for (const { side, long, cant } of [{ side: 1, long: 1, cant: 0.05 }, { side: -1, long: 0.94, cant: 0.015 }]) { // not quite a matching pair
    const first = p.length / 3;
    for (let i = 0; i <= ROWS; i++) {
      const t = (i / ROWS) * long, a = (1 - t) ** 2, b = 2 * t * (1 - t), d = t * t, u = a * PATH[0][0] + b * PATH[1][0] + d * PATH[2][0], v = a * PATH[0][1] + b * PATH[1][1] + d * PATH[2][1];
      let du = 2 * (1 - t) * (PATH[1][0] - PATH[0][0]) + 2 * t * (PATH[2][0] - PATH[1][0]), dv = 2 * (1 - t) * (PATH[1][1] - PATH[0][1]) + 2 * t * (PATH[2][1] - PATH[1][1]); const l = Math.hypot(du, dv); du /= l; dv /= l;
      const e = Math.max(0, (i / ROWS - 0.86) / 0.14), round = (1 - e ** 2.6) ** (1 / 2.6); // rounded biting edge
      const w = WIDE * lerp(0.82, 1.02, i / ROWS) * lerp(0.62, 1, round) * (e >= 1 ? 0.55 : 1), h = THICK * lerp(1.1, 0.8, i / ROWS) * Math.max(0.02, round);
      for (let k = 0; k < AROUND; k++) {
        const q = (k / AROUND) * 2 * PI, sx = sign(cos(q)) * abs(cos(q)) ** 0.55, sy = sign(sin(q)) * abs(sin(q)) ** 0.75; // boxy section with soft corners
        const groove = sy > 0 ? 0.0011 * Math.exp(-((sx / 0.16) ** 2)) * Math.min(1, (i / ROWS) * 2) * round : 0, n = h * sy * (sy > 0 ? 1.12 - 0.12 * sx * sx : 1) - groove; // front face bulges, with a shallow groove down the middle
        const x = side * (WIDE * 1.045) + w * sx + side * cant * t * 0.05, uu = u - dv * n - 4.5 * x * x, vv = v + du * n; // the pair follows the curve of the gum
        const [X, Y, Z] = H(x, uu, vv); p.push(X - J.head[0], Y - J.head[1], Z - J.head[2]);
        const streak = 0.96 + 0.04 * sin(sx * 23 + side) * sin(sx * 9 + i * 0.05); col.copy(root).lerp(tip, Math.min(1, Math.max(0, (i / ROWS - 0.3) / 0.45))).multiplyScalar(streak * (1 - 0.25 * abs(sx) ** 8)); c.push(col.r, col.g, col.b);
      }
    }
    for (let i = 0; i < ROWS; i++) for (let k = 0; k < AROUND; k++) { const a = first + i * AROUND + k, b = first + i * AROUND + ((k + 1) % AROUND); ix.push(a, a + AROUND, b, b, a + AROUND, b + AROUND); }
    const end = first + ROWS * AROUND, mid = p.length / 3, m = [0, 0, 0]; for (let k = 0; k < AROUND; k++) for (let j = 0; j < 3; j++) m[j] += p[(end + k) * 3 + j] / AROUND; p.push(...m); c.push(tip.r, tip.g, tip.b);
    for (let k = 0; k < AROUND; k++) ix.push(end + k, mid, end + ((k + 1) % AROUND));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals();
  return { geometry: g, material: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide }) };
}

let made; // every horse shares one set
export function makeTeeth() {
  made ??= build(); const m = new THREE.Mesh(made.geometry, made.material); m.castShadow = m.receiveShadow = true;
  m.userData.update = (h) => { m.position.copy(h.p[BI.head]); m.quaternion.copy(h.q[BI.head]); };
  return m;
}
