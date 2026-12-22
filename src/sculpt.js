// Developer page: clay renders of the sculpt from several sides.
import * as THREE from 'three';
import { loadHorse } from './load.js';
import { H, EYE } from './rig.js';
const q = new URLSearchParams(location.search);
const set = q.get('set') ?? 'body';
const { geometry } = await loadHorse(q.get('m') ?? 'test');
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(devicePixelRatio); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
r.toneMapping = THREE.ACESFilmicToneMapping;
const s = new THREE.Scene(); s.background = new THREE.Color('#8d8f92');
const mode = q.get('mode') ?? 'clay';
const mat = new THREE.MeshStandardMaterial({ color: '#a06a48', roughness: 0.42 });
mat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
    attribute vec4 mA, mB, bA, bB, wA, wB; varying vec3 vC;
    vec3 hc(float i){ return 0.5+0.5*cos(6.2831*(vec3(0.,.33,.67)+i*0.381966)); }`)
    .replace('#include <begin_vertex>', `vec3 transformed = position * 2.5;
    ${mode === 'bones' ? 'vC = vec3(0.); for(int i=0;i<4;i++){ vC += wA[i]*hc(bA[i]); vC += wB[i]*hc(bB[i]); }' : mode === 'flow' ? 'vC = tangent.xyz*.5+.5;' : 'vC = vec3(0.35+0.65*mA.x) * (1.0 - 0.5*max(mA.y,0.));'}`);
  sh.vertexShader = 'attribute vec4 tangent;\n' + sh.vertexShader;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;')
    .replace('#include <color_fragment>', mode === 'clay' ? 'diffuseColor.rgb *= vC;' : 'diffuseColor.rgb = vC;');
};
s.add(new THREE.Mesh(geometry, mat));
for (const x of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(EYE.r, 48, 32), new THREE.MeshStandardMaterial({ color: '#1a0f0a', roughness: 0.08 })); e.position.set(EYE.c[0] * x, EYE.c[1], EYE.c[2]); s.add(e); }
s.add(new THREE.HemisphereLight('#dfe8ff', '#6b5a48', 1.2));
const k = new THREE.DirectionalLight('#fff3e0', 3.2); k.position.set(3, 5, 3); s.add(k);
const k2 = new THREE.DirectionalLight('#cfe0ff', 1.3); k2.position.set(-4, 3, -3); s.add(k2);
const hc = H(0, 0.3, -0.1);
const V = {
  body: [[[7.2, 1.3, 0.25], [0, 1.08, 0.25], 23], [[5.0, 1.9, 5.0], [0, 1.08, 0.15], 23], [[0, 1.3, 7.4], [0, 1.08, 0], 23], [[-3.6, 1.7, -5.6], [0, 1.08, 0], 23]],
  head: [[[2.6, hc[1], hc[2]], hc, 19], [[1.7, hc[1] + 0.35, hc[2] + 1.9], hc, 19], [[0, hc[1] + 0.4, hc[2] + 2.5], hc, 19], [[1.2, hc[1] + 0.05, hc[2] + 0.35], H(0.05, 0.22, -0.06), 17]],
  legs: [[[3.2, 0.5, 0.5], [0.14, 0.45, 0.5], 19], [[1.4, 0.6, 3.2], [0.14, 0.45, 0.5], 19], [[3.2, 0.5, -0.7], [0.14, 0.5, -0.68], 22], [[1.6, 0.6, -3.4], [0.1, 0.5, -0.7], 22]],
  face: [[[1.0, hc[1] + 0.12, hc[2] - 0.05], H(0.08, 0.2, -0.05), 13], [[0.62, hc[1] - 0.05, hc[2] + 0.75], H(0.02, 0.56, -0.07), 15], [[1.0, 2.15, 1.7], H(0.04, 0.0, 0.05), 15], [[0.9, 0.35, 1.2], [0.143, 0.12, 0.5], 17]],
  side: [[[7.2, 1.3, 0.28], [0, 1.1, 0.3], 21]],
  front: [[[2.2, 1.7, 4.2], [0, 1.05, 0.55], 24]],
  rear: [[[3.4, 1.7, -3.6], [0, 1.0, -0.3], 24]],
}[set];
const w = innerWidth, h = innerHeight, one = V.length === 1, cw = one ? w : w / 2, ch = one ? h : h / 2;
r.setScissorTest(true);
V.forEach(([p, t, f], i) => {
  const c = new THREE.PerspectiveCamera(f, cw / ch, 0.05, 50); c.position.set(...p); c.lookAt(...t);
  const x = (i % 2) * cw, y = h - ch - Math.floor(i / 2) * ch;
  r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(s, c);
});
document.title = 'ready';
