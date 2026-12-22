// Lighter versions of the horse for when it is further away. Vertices in the same small cube of space (and facing
// the same way) are drawn as one, so a lighter horse is only a shorter index into the same vertex buffer.
import * as THREE from 'three';

export function lighter(geometry, raw, size) {
  const { position, normal } = raw, n = position.length / 4, k = 2.5 / 32767, ids = new Map(), cell = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = position[i * 4] * k, y = position[i * 4 + 1] * k, z = position[i * 4 + 2] * k;
    const s = size * (z > 0.95 && y > 1.4 ? 0.5 : y < 0.6 ? 0.7 : 1); // keep more of the head and lower legs
    const zone = z > 0.95 && y > 1.4 ? 0 : y < 0.6 ? 1 : 2, face = (normal[i * 4] > 0 ? 1 : 0) + (normal[i * 4 + 1] > 0 ? 2 : 0) + (normal[i * 4 + 2] > 0 ? 4 : 0);
    const key = ((((Math.floor(x / s) + 512) * 2048 + Math.floor(y / s) + 64) * 2048 + Math.floor(z / s) + 1024) * 8 + face) * 3 + zone;
    let c = ids.get(key); if (c === undefined) ids.set(key, (c = ids.size)); cell[i] = c;
  }
  // stand-in for each cube: the vertex nearest the middle of the ones it replaces
  const m = ids.size, sum = new Float32Array(m * 4), pick = new Int32Array(m).fill(-1), best = new Float32Array(m).fill(1e12);
  for (let i = 0; i < n; i++) { const c = cell[i] * 4; sum[c] += position[i * 4]; sum[c + 1] += position[i * 4 + 1]; sum[c + 2] += position[i * 4 + 2]; sum[c + 3]++; }
  for (let i = 0; i < n; i++) { const c = cell[i], w = sum[c * 4 + 3], d = (position[i * 4] - sum[c * 4] / w) ** 2 + (position[i * 4 + 1] - sum[c * 4 + 1] / w) ** 2 + (position[i * 4 + 2] - sum[c * 4 + 2] / w) ** 2; if (d < best[c]) { best[c] = d; pick[c] = i; } }
  const src = geometry.index.array, out = new Uint32Array(src.length); let o = 0;
  for (let i = 0; i < src.length; i += 3) { const a = cell[src[i]], b = cell[src[i + 1]], c = cell[src[i + 2]]; if (a === b || b === c || a === c) continue; out[o++] = pick[a]; out[o++] = pick[b]; out[o++] = pick[c]; }
  const g = new THREE.BufferGeometry(); for (const name in geometry.attributes) g.setAttribute(name, geometry.attributes[name]);
  g.setIndex(new THREE.BufferAttribute(out.slice(0, o), 1)); g.boundingSphere = geometry.boundingSphere; g.boundingBox = geometry.boundingBox;
  return g;
}
