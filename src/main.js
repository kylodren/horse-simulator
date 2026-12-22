import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadHorse } from './load.js';
import { Horse, GAITS } from './locomotion.js';
import { BI } from './rig.js';
import { Pose, makeBody, makeEyes, makeCoat, COATS } from './skin.js';
import { Hair } from './hair.js';
import { makeStudio } from './studio.js';
import { makeWorld } from './world.js';
import { makeSkeleton } from './skeleton.js';
import { makeSound } from './sound.js';

const $ = (id) => document.getElementById(id), qs = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('view'), say = (t) => { $('load-text').textContent = t; };
const nextFrame = () => new Promise((r) => setTimeout(r, 16));

async function boot() {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { say('This needs WebGL 2, which this browser has turned off or does not support. Try a current version of Chrome, Edge, Safari or Firefox.'); $('load-bar').hidden = true; return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.08, 12000);
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera)); const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.03, 0.4, 1.4); composer.addPass(bloom); const out = new OutputPass();
  out.material.fragmentShader = out.material.fragmentShader.replace(/}\s*$/, 'gl_FragColor.a = 1.0;\n}'); // soft hair edges must not let the page show through
  composer.addPass(out);

  const body = await loadHorse('horse', (f, got, all) => { $('load-bar').firstElementChild.style.width = f * 86 + '%'; say(`Loading the horse: ${(got / 1e6).toFixed(0)} of ${(all / 1e6).toFixed(0)} MB`); });
  say('Growing the mane and tail'); $('load-bar').firstElementChild.style.width = '90%'; await nextFrame();
  const pose = new Pose(), coat = makeCoat(), mesh = makeBody(body.geometry, pose, coat), eyes = makeEyes(pose), hair = new Hair(body, pose), skeleton = makeSkeleton(), sound = makeSound();
  scene.add(mesh, eyes, hair.group, skeleton.group);
  say('Setting out the landscape'); $('load-bar').firstElementChild.style.width = '95%'; await nextFrame();
  const stages = { studio: makeStudio(renderer), field: makeWorld(renderer) };
  const rig = { key: new THREE.DirectionalLight(), rim: new THREE.DirectionalLight(), fill: new THREE.DirectionalLight() };
  { const k = rig.key; k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.012; k.shadow.radius = 4; const c = k.shadow.camera; c.left = c.bottom = -2.35; c.right = c.top = 2.35; c.near = 0.5; c.far = 18; }
  for (const l of Object.values(rig)) scene.add(l, l.target);
  for (const s of Object.values(stages)) { scene.add(s.group); s.group.visible = false; }

  // ---------------------------------------------------------------- state
  const st = { mode: 'field', gait: calm ? 0 : 1, rate: 1, coat: 'bay', bones: false, keys: new Set(), touchSteer: 0 };
  const cam = { yaw: 2.3, pitch: 0.13, dist: 6.4, ty: 1.2, tz: 0.15, fov: 30 }, goal = { ...cam };
  const VIEWS = {
    three: { yaw: 0.85, pitch: 0.07, dist: 6.4, ty: 1.12, tz: 0.12 }, side: { yaw: 1.571, pitch: 0.03, dist: 6.6, ty: 1.12, tz: 0.12 }, front: { yaw: 0.16, pitch: 0.05, dist: 5.6, ty: 1.2, tz: 0.4 },
    rear: { yaw: 2.6, pitch: 0.09, dist: 5.9, ty: 1.1, tz: -0.1 }, head: { yaw: 1.05, pitch: 0.04, dist: 2.3, ty: 1.78, tz: 1.2 }, legs: { yaw: 1.3, pitch: 0.05, dist: 3.7, ty: 0.5, tz: 0 },
  };
  let stage, horse, view = null;
  const wind = new THREE.Vector3(), v3 = new THREE.Vector3();

  function setCoat(id) { st.coat = id; hair.setStyle(coat.set(id).mane); for (const b of $('coats').children) b.setAttribute('aria-pressed', b.dataset.coat === id); $('coat-name').textContent = COATS[id].label; }
  function setBones(on) {
    st.bones = on; skeleton.group.visible = on; const m = mesh.material; coat.u.uGhost.value = on ? 1 : 0; m.transparent = on; m.depthWrite = !on; m.needsUpdate = true; mesh.renderOrder = on ? 3 : 0;
    hair.u.uFade.value = on ? 0.16 : 1; eyes.visible = !on; $('bones').setAttribute('aria-pressed', on); $('bones').textContent = on ? 'Hide skeleton' : 'Show skeleton'; $('legend').hidden = !on;
  }
  function setGait(g) { st.gait = Math.max(0, Math.min(4, g)); st.exact = null; $('exact').value = GAITS[st.gait].v; for (const b of $('gaits').children) b.setAttribute('aria-pressed', +b.dataset.gait === st.gait); }
  function setView(name) { view = name; Object.assign(goal, VIEWS[name]); goal.yaw = cam.yaw + Math.atan2(Math.sin(VIEWS[name].yaw - cam.yaw), Math.cos(VIEWS[name].yaw - cam.yaw)); markView(); }
  function markView() { for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view); }
  function setRate(r) { st.rate = r; for (const b of $('motion').children) b.setAttribute('aria-pressed', +b.dataset.rate === r); }
  function setMode(mode, warm = 2.5) {
    st.mode = mode; stage = stages[mode]; for (const k in stages) stages[k].group.visible = k === mode;
    scene.environment = stage.env; scene.environmentIntensity = stage.envIntensity; renderer.toneMappingExposure = stage.exposure;
    document.body.className = mode; $('panel').hidden = $('slide').hidden = mode !== 'studio';
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
    if (mode === 'field') { setBones(false); setRate(1); view = null; Object.assign(goal, { yaw: 2.3, pitch: 0.13, dist: 6.6, ty: 1.2, tz: 0.15 }); } else setView('three');
    Object.assign(cam, goal);
    $('keys').innerHTML = mode === 'field' ? '<b>W</b> faster &nbsp; <b>S</b> slower &nbsp; <b>A</b> <b>D</b> steer &nbsp; drag to look around &nbsp; scroll to zoom' : '<b>W</b> faster &nbsp; <b>S</b> slower &nbsp; drag to turn the horse &nbsp; scroll to zoom';
    const v = horse?.speed ?? 0; horse = new Horse(stage.ground); horse.gaitTarget = st.gait; horse.speed = v; sim.horse = horse; hair.started = false;
    for (let i = 0; i < warm * 60; i++) { step(1 / 60, i > warm * 60 - 70, true); }
    prints.length = 0;
  }

  // ---------------------------------------------------------------- one step of the simulation
  let breathN = 0; const prints = [];
  function steering() {
    if (st.mode !== 'field') return 0;
    let s = st.touchSteer + (st.keys.has('left') ? 1 : 0) - (st.keys.has('right') ? 1 : 0);
    const sn = Math.sin(horse.heading), cs = Math.cos(horse.heading), v = horse.speed, range = 5 + v * 2.4;
    for (const [x, z, r] of stage.trees) { // horses look where they are going
      const dx = x - horse.x, dz = z - horse.z; if (dx * dx + dz * dz > range * range) continue;
      const lx = cs * dx - sn * dz, lz = sn * dx + cs * dz, need = r + 1.5;
      if (lz > -0.5 && Math.abs(lx) < need) s += (lx >= 0 ? -1 : 1) * 1.5 * (1 - Math.max(0, lz) / range) * (1 - Math.abs(lx) / need * 0.4);
    }
    return Math.max(-1, Math.min(1, s));
  }
  function step(dt, hairToo = true, silent = false) {
    horse.gaitTarget = st.gait; horse.speedTarget = st.mode === 'studio' ? st.exact ?? undefined : undefined;
    horse.steer = steering(); horse.update(dt);
    const t = horse.time, g = 0.55 + 0.45 * Math.sin(t * 0.37) * Math.sin(t * 0.83 + 1);
    if (st.mode === 'field') wind.set(1.5 * g, 0, 0.75 * g); else wind.set(0, 0, 0);
    pose.update(horse); eyes.userData.update(horse, BI);
    if (hairToo) hair.update(dt, horse, wind);
    stage.update(dt, horse, wind);
    for (const e of horse.events) { stage.event(e); if (!silent) { const dx = e.pos.x - camera.position.x, dz = e.pos.z - camera.position.z, c = Math.cos(horse.heading + cam.yaw), s = Math.sin(horse.heading + cam.yaw); sound.hoof(e, st.mode === 'studio', Math.max(-0.7, Math.min(0.7, (dx * c - dz * s) / 4))); } }
    horse.events.length = 0;
    const bn = Math.floor(horse.breath / (Math.PI * 2)); if (bn !== breathN) { breathN = bn; if (!silent) sound.breath(horse.effort); }
    prints.push(horse.legs.map((l) => !l.swing)); if (prints.length > 150) prints.shift();
    const w = st.mode === 'field' ? 1024 : 1000, sx = Math.abs(horse.x) > w ? -Math.sign(horse.x) * w : 0, sz = Math.abs(horse.z) > w ? -Math.sign(horse.z) * w : 0;
    if (sx || sz) { horse.shift(sx, sz); hair.shift(sx, sz); stage.shift(sx, sz); pose.update(horse); stage.update(0, horse, wind); }
  }

  // ---------------------------------------------------------------- picture
  let quality = 0, size = '', shiftX = 0, shiftY = 0;
  const LEVELS = [{ pr: 2, hair: 1, grass: 1 }, { pr: 1.5, hair: 0.85, grass: 0.8 }, { pr: 1.2, hair: 0.65, grass: 0.55 }, { pr: 1, hair: 0.45, grass: 0.35 }];
  function applyQuality(q) { quality = q; const L = LEVELS[q]; hair.density(L.hair); for (const l of stages.field.layers) l.mesh.geometry.instanceCount = Math.floor(l.count * L.grass); size = ''; }
  function free(w, h) {
    if ($('ui').hidden) return [0, 0];
    const p = $('panel').hidden ? null : $('panel').getBoundingClientRect(), beside = p && p.width < w * 0.5, top = p && !beside ? p.bottom : document.querySelector('.top').getBoundingClientRect().bottom, low = document.querySelector('.bottom').getBoundingClientRect().top;
    return [beside ? (w - p.left) / 2 : 0, h / 2 - (Math.min(top, h * 0.4) * (beside || !p ? 0.55 : 1) + low) / 2];
  }
  function render(dt = 0) {
    const w = innerWidth, h = innerHeight, pr = sim.pr ?? Math.min(Math.max(devicePixelRatio, quality ? 1 : 1.5), LEVELS[quality].pr), key = `${w} ${h} ${pr}`;
    if (key !== size) { size = key; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h); camera.aspect = w / h; }
    { // keep the horse centred in the part of the picture the controls leave clear
      const f = free(w, h), k = dt ? 1 - Math.exp(-dt * 7) : 1; shiftX += (f[0] - shiftX) * k; shiftY += (f[1] - shiftY) * k; camera.setViewOffset(w, h, shiftX, shiftY, w, h); }
    const k = dt ? 1 - Math.exp(-dt * 7) : 1; for (const q of ['yaw', 'pitch', 'dist', 'ty', 'tz']) cam[q] += (goal[q] - cam[q]) * k;
    const run = Math.min(1, horse.speed / 13.6), wide = Math.max(1, 1.02 / camera.aspect), d = cam.dist * wide * (st.mode === 'field' ? 1 + 0.12 * run : 1);
    camera.fov = 30 + (st.mode === 'field' ? 5 * run : 0); camera.updateProjectionMatrix();
    const a = horse.heading + cam.yaw, s = Math.sin(horse.heading), c = Math.cos(horse.heading);
    v3.set(horse.x + s * cam.tz, horse.y0 + cam.ty, horse.z + c * cam.tz);
    camera.position.set(v3.x + Math.sin(a) * Math.cos(cam.pitch) * d, v3.y + Math.sin(cam.pitch) * d, v3.z + Math.cos(a) * Math.cos(cam.pitch) * d);
    camera.position.y = Math.max(camera.position.y, stage.ground(camera.position.x, camera.position.z) + 0.28);
    camera.lookAt(v3); camera.updateMatrixWorld();
    const px = (h * pr) / (2 * Math.tan((camera.fov * Math.PI) / 360)); hair.u.uPx.value = 1 / px;
    stage.lights(horse, rig); stage.view(camera, horse, px); skeleton.update(horse); composer.render();
  }
  const feet = $('feet'), fg = feet.getContext('2d');
  function drawFeet() {
    const w = feet.clientWidth, h = feet.clientHeight, r = Math.min(2, devicePixelRatio); if (!w) return; if (feet.width !== w * r) { feet.width = w * r; feet.height = h * r; }
    fg.setTransform(r, 0, 0, r, 0, 0); fg.clearRect(0, 0, w, h); fg.font = '600 13px "Avenir Next",Avenir,"Segoe UI",system-ui,sans-serif'; fg.textBaseline = 'middle';
    [['Left hind', 0], ['Left fore', 2], ['Right fore', 3], ['Right hind', 1]].forEach(([n, i], row) => {
      const y = 10 + row * 21, x0 = 74, W = w - x0; fg.fillStyle = '#cfc6b7'; fg.fillText(n, 0, y); fg.fillStyle = 'rgba(245,239,228,.1)'; fg.fillRect(x0, y - 5, W, 10); fg.fillStyle = '#e8b56d';
      for (let k = 0, s0 = -1; k <= prints.length; k++) { const on = k < prints.length && prints[k][i]; if (on && s0 < 0) s0 = k; if (!on && s0 >= 0) { fg.fillRect(x0 + W - (prints.length - s0) * (W / 150), y - 5, (k - s0) * (W / 150), 10); s0 = -1; } }
    });
  }

  // ---------------------------------------------------------------- controls
  for (const [id, c] of Object.entries(COATS)) { const b = document.createElement('button'); b.dataset.coat = id; b.title = c.label; b.setAttribute('aria-label', c.label); b.innerHTML = `<i style="background:linear-gradient(135deg,${c.chip[0]} 52%,${c.chip[1]} 52%)"></i>`; b.onclick = () => setCoat(id); $('coats').append(b); }
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => { if (st.mode !== b.dataset.mode) setMode(b.dataset.mode); };
  for (const b of $('gaits').children) b.onclick = () => setGait(+b.dataset.gait);
  for (const b of $('views').children) b.onclick = () => setView(b.dataset.view);
  for (const b of $('motion').children) b.onclick = () => setRate(+b.dataset.rate);
  $('bones').onclick = () => setBones(!st.bones);
  $('exact').oninput = (e) => { st.exact = +e.target.value; for (const b of $('gaits').children) b.setAttribute('aria-pressed', 'false'); };
  $('sound').onclick = () => { $('sound').setAttribute('aria-pressed', sound.toggle()); };
  const showUi = (v) => { $('ui').hidden = !v; $('show').hidden = v; (v ? $('hide') : $('show')).focus({ preventScroll: true }); };
  $('hide').onclick = () => showUi(false); $('show').onclick = () => showUi(true);
  for (const b of $('steer').children) { const s = +b.dataset.steer, set = (on) => (e) => { e.preventDefault(); st.touchSteer = on ? s : 0; b.classList.toggle('held', on); }; b.onpointerdown = set(true); b.onpointerup = b.onpointercancel = b.onpointerleave = set(false); b.oncontextmenu = (e) => e.preventDefault(); }
  const KEY = { KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; const slider = e.target === $('exact');
    if (KEY[e.code] && !slider) { st.keys.add(KEY[e.code]); if (e.code.startsWith('Arrow')) e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'KeyW' || (e.code === 'ArrowUp' && !slider)) { setGait(st.gait + 1); e.preventDefault(); }
    else if (e.code === 'KeyS' || (e.code === 'ArrowDown' && !slider)) { setGait(st.gait - 1); e.preventDefault(); }
    else if (/^Digit[1-5]$/.test(e.code)) setGait(+e.code[5] - 1);
  });
  addEventListener('keyup', (e) => { if (KEY[e.code]) st.keys.delete(KEY[e.code]); }); addEventListener('blur', () => { st.keys.clear(); st.touchSteer = 0; });
  const ptr = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); });
  canvas.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (ptr.size === 1) { goal.yaw -= dx * 0.0062; goal.pitch = Math.max(-0.16, Math.min(1.35, goal.pitch + dy * 0.005)); if (view) { view = null; markView(); } }
    else { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; }
  });
  const up = (e) => { ptr.delete(e.pointerId); pinch = 0; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const zoom = (f) => { goal.dist = Math.max(1.1, Math.min(st.mode === 'field' ? 26 : 12, goal.dist * f)); };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0013))); }, { passive: false });

  // ---------------------------------------------------------------- developer hooks: step by hand and tile frames into a contact sheet
  const sim = (window.__sim = {
    auto: true, hair, cam, goal, pose, coat, st, scene, camera, renderer, mesh, eyes, skeleton, stages, THREE, setCoat, setGait, setMode, setBones, setView, setRate, applyQuality, render,
    run(sec, fps = 60) { for (let i = 0; i < sec * fps; i++) step(1 / fps); render(); },
    view(o) { Object.assign(goal, o); Object.assign(cam, goal); render(); },
    sheet(n, gap, cols = 4, crop = 1) {
      const c = $('sheet') ?? document.body.appendChild(Object.assign(document.createElement('canvas'), { id: 'sheet', style: 'position:fixed;inset:0;width:100%;height:100%;z-index:9' }));
      const rows = Math.ceil(n / cols), W = (c.width = 1500), Hh = (c.height = 1000), tw = W / cols, th = Hh / rows, g = c.getContext('2d'); c.style.display = 'block';
      for (let i = 0; i < n; i++) { const m = Math.max(1, Math.round(gap * 60)); for (let k = 0; k < m; k++) step(gap / m); render(); const sw = canvas.width * crop, sh = Math.min(canvas.height, (sw * th) / tw); g.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) * 0.55, sw, sh, (i % cols) * tw, Math.floor(i / cols) * th, tw - 2, th - 2); }
    },
    hideSheet() { const c = $('sheet'); if (c) c.style.display = 'none'; },
  });

  setCoat('bay'); setGait(st.gait); applyQuality(+(qs.get('q') ?? 0));
  say('Preparing the light'); $('load-bar').firstElementChild.style.width = '98%'; await nextFrame();
  setMode('studio', 0.2); render(); setMode('field'); render(); await nextFrame();
  $('ui').hidden = false; $('load').classList.add('done'); setTimeout(() => $('load').remove(), 900);

  const readout = () => { $('gait').textContent = GAITS[horse.gait].name; $('speed').textContent = (horse.speed * 2.23694).toFixed(horse.speed < 4.4 ? 1 : 0) + ' mph'; if (st.mode === 'studio') drawFeet(); }; readout(); sim.readout = readout;
  let last = performance.now(), slowT = 0, n = 0, acc = 0, tick = 0;
  renderer.setAnimationLoop((now) => {
    const raw = (now - last) / 1000; last = now; if (!sim.auto) return;
    const dt = Math.min(0.05, raw); if (st.rate > 0) step(dt * st.rate); render(dt);
    if (raw < 0.2 && document.visibilityState === 'visible' && !qs.has('q')) { acc += raw; if (++n === 45) { const avg = acc / n; n = 0; acc = 0; slowT = avg > 0.0225 ? slowT + 1 : 0; if (slowT >= 2 && quality < LEVELS.length - 1) { applyQuality(quality + 1); slowT = 0; } } }
    if ((tick = (tick + 1) % 6) === 0) readout();
  });
}
boot().catch((e) => { console.error(e); say('Something went wrong while starting: ' + e.message + '. Reload the page to try again.'); });
