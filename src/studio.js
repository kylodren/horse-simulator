// Showcase stage: a seamless backdrop, softbox lighting and a floor whose marks slide past under the horse.
import * as THREE from 'three';

export function makeStudio(renderer) {
  const group = new THREE.Group();
  const back = new THREE.Color('#7d7973'), low = new THREE.Color('#55514c');
  // environment: big soft boxes in a dim room
  const room = new THREE.Scene();
  const box = (w, h, x, y, z, c, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 1, 0); room.add(m);
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 v; void main(){ float y = normalize(v).y; vec3 c = mix(vec3(0.20, 0.185, 0.17), vec3(0.34, 0.35, 0.37), smoothstep(-0.2, 0.9, y)); gl_FragColor = vec4(c, 1.0); }',
  }));
  room.add(dome);
  box(9, 5, 7, 9, 5, '#fff4e4', 7.5);
  box(5, 7, -11, 5, 1, '#dfe9ff', 3.2);
  box(12, 2.2, 0, 8, -11, '#ffffff', 5);
  box(3, 6, 10, 3, -8, '#ffe7cc', 2.2);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(room, 0.015).texture;


  const u = { uC: { value: new THREE.Vector2() }, uH: { value: new THREE.Vector2(0, 1) }, uBack: { value: back }, uLow: { value: low } };
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform vec2 uC, uH; uniform vec3 uBack, uLow;')
      .replace('#include <color_fragment>', `
        vec2 q = vW.xz, fw = fwidth(q) * 0.8 + 1e-4; float dd = length(q - uC);
        vec2 g1 = abs(fract(q - 0.5) - 0.5), l1 = 1.0 - smoothstep(vec2(0.004), vec2(0.004) + fw, g1);
        vec2 g5 = abs(fract(q / 5.0 - 0.5) - 0.5) * 5.0, l5 = 1.0 - smoothstep(vec2(0.009), vec2(0.009) + fw, g5);
        float line = max(max(l1.x, l1.y) * 0.35, max(l5.x, l5.y) * 0.75) * smoothstep(9.0, 2.0, dd) / (1.0 + 12.0 * max(fw.x, fw.y));
        diffuseColor.rgb = vec3(0.135, 0.128, 0.12) * (1.0 - 0.42 * line);`)
      .replace('#include <aomap_fragment>', 'vec2 qq = vW.xz - uC; qq = vec2(qq.x * uH.y - qq.y * uH.x, qq.x * uH.x + qq.y * uH.y); float occ = 1.0 - 0.6 * exp(-(qq.x * qq.x / 0.36 + qq.y * qq.y / 1.3)); reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= occ * 0.7;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uLow, smoothstep(3.0, 13.0, dd));`);
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96).rotateX(-Math.PI / 2), mat); floor.receiveShadow = true;
  const wall = new THREE.Mesh(new THREE.SphereGeometry(39, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uBack: { value: back }, uLow: { value: low } },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uBack, uLow; varying vec3 v; void main(){ vec3 d = normalize(v); float t = smoothstep(0.0, 0.42, d.y); vec3 c = mix(uLow, uBack, sin(t * 3.14159) * 0.85); c = mix(c, uLow * 0.42, smoothstep(0.2, 0.95, d.y));
      c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; gl_FragColor = vec4(c, 1.0); }`,
  }));
  wall.renderOrder = -1;
  group.add(floor, wall);
  const at = new THREE.Vector3();
  return {
    group, env, envIntensity: 0.62, exposure: 1.0, ground: () => 0,
    event() {}, shift(dx, dz) { void dx; void dz; }, view() {},
    update(dt, h) { at.set(h.x, 0, h.z); floor.position.copy(at); wall.position.copy(at); u.uC.value.set(h.x, h.z); u.uH.value.set(Math.sin(h.heading), Math.cos(h.heading)); },
    lights(at, { key, rim, fill }, h) {
      // lights turn with the horse so the lighting stays put in the picture
      const s = Math.sin(h.heading), c = Math.cos(h.heading), put = (l, x, y, z, ty) => { l.position.set(h.x + c * x + s * z, y, h.z - s * x + c * z); l.target.position.set(h.x, ty, h.z); };
      key.color.set('#fff1de'); key.intensity = 2.7; rim.color.set('#dbe6ff'); rim.intensity = 1.5; fill.color.set('#ffe9d4'); fill.intensity = 0.35;
      put(key, 4.2, 6.6, 3.2, 1.0); put(rim, -4, 4.4, -5.2, 1.2); put(fill, -5, 2.2, 4, 1.1);
    },
  };
}
