import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadHorse } from './load.js';
import { Horse, GAITS } from './locomotion.js';
import { COATS } from './skin.js';
import { Actor, prepare } from './actor.js';
import { Herd, MOST, around } from './herd.js';
import { makeStudio } from './studio.js';
import { makeWorld } from './world.js';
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
  prepare(body);
  const mine = new Actor(body), { pose, coat, mesh, eyes, hair } = mine, sound = makeSound(); // mine: the horse being ridden
  scene.add(mine.group);
  say('Setting out the landscape'); $('load-bar').firstElementChild.style.width = '95%'; await nextFrame();
  const stages = { studio: makeStudio(renderer), field: makeWorld(renderer) };
  const rig = { key: new THREE.DirectionalLight(), rim: new THREE.DirectionalLight(), fill: new THREE.DirectionalLight() };
  { const k = rig.key; k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.012; k.shadow.radius = 4; const c = k.shadow.camera; c.left = c.bottom = -2.35; c.right = c.top = 2.35; c.near = 0.5; c.far = 18; }
  for (const l of Object.values(rig)) scene.add(l, l.target);
  for (const s of Object.values(stages)) { scene.add(s.group); s.group.visible = false; }

  // ---------------------------------------------------------------- state
  const st = { mode: 'field', gait: calm ? 0 : 1, rate: 1, coat: 'bay', bones: false, festive: false, keys: new Set(), touchSteer: 0 };
  const cam = { yaw: 2.3, pitch: 0.13, dist: 6.4, ty: 1.2, tz: 0.15, fov: 30 }, goal = { ...cam };
  const VIEWS = {
    three: { yaw: 0.85, pitch: 0.07, dist: 6.4, ty: 1.12, tz: 0.12 }, side: { yaw: 1.571, pitch: 0.03, dist: 6.6, ty: 1.12, tz: 0.12 }, front: { yaw: 0.16, pitch: 0.05, dist: 5.6, ty: 1.2, tz: 0.4 },
    rear: { yaw: 2.6, pitch: 0.09, dist: 5.9, ty: 1.1, tz: -0.1 }, head: { yaw: 1.05, pitch: 0.04, dist: 2.3, ty: 1.78, tz: 1.2 }, legs: { yaw: 1.3, pitch: 0.05, dist: 3.7, ty: 0.5, tz: 0 },
  };
  let stage, horse, view = null;
  const wind = new THREE.Vector3(), v3 = new THREE.Vector3();

  function setCoat(id) { st.coat = id; mine.setCoat(id); for (const b of $('coats').children) b.setAttribute('aria-pressed', b.dataset.coat === id); $('coat-name').textContent = COATS[id].label; }
  function setBones(on) {
    st.bones = on; for (const a of [mine, ...herd.list.map((f) => f.actor)]) a.setBones(on); $('bones').setAttribute('aria-pressed', on); $('bones').textContent = on ? 'Hide skeleton' : 'Show skeleton'; $('legend').hidden = !on;
  }
  async function setOutfit(on) {
    st.festive = on; $('festive').setAttribute('aria-pressed', on);
    if (on) { // let the browser prepare the materials before showing them, so the picture does not freeze
      for (const a of [mine, ...herd.list.map((f) => f.actor)]) if (!a.outfit) { a.setOutfit(true); a.setOutfit(false); }
      const fresh = [mine, herd.list[0]?.actor].filter((a) => a && !a.outfit.ready); for (const a of fresh) { a.outfit.group.visible = true; const wait = renderer.compileAsync(a.outfit.group, camera, scene); renderer.getContext().flush(); a.outfit.group.visible = false; await Promise.race([wait, new Promise((r) => setTimeout(r, 2000))]); a.outfit.ready = true; } // some browsers never report being ready, so do not wait for ever
      if (!st.festive) return;
    }
    for (const [a, h] of [[mine, horse], ...herd.list.map((f) => [f.actor, f.h])]) { a.setOutfit(on); a.move(0, h, wind, false); }
    frameTimes();
  }
  // ---------------------------------------------------------------- the herd
  const herd = new Herd(), spare = [], view3 = new THREE.Frustum(), ball = new THREE.Sphere(), m4 = new THREE.Matrix4(); let born = 0, frame = { x: 0, z: 0, n: 0 };
  const others = () => (st.mode === 'field' ? herd.list : []);
  const inView = (x, y, z, r) => { ball.center.set(x, y, z); ball.radius = r; return view3.intersectsSphere(ball); };
  const look = () => { camera.updateMatrixWorld(); view3.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); };
  function markings(rnd) { const leg = () => (rnd() < 0.45 ? 0.18 + 0.26 * rnd() : 0); return { sock: [leg(), leg(), leg(), leg()], blaze: [0, 0.75, 1.15, 1.35][Math.floor(rnd() * 4)] }; }
  function bringIn(place, at) { // at: start here instead of in its place
    let s = 4801 + 7919 * ++born; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; rnd();
    const actor = spare.pop() ?? new Actor(body, mine); if (!actor.group.parent) scene.add(actor.group);
    const used = [st.coat, ...herd.list.map((f) => f.actor.id)], coats = ['chestnut', 'grey', 'palomino', 'black', 'buckskin', 'bay'], free = coats.filter((c) => !used.includes(c)), id = free[0] ?? coats[born % coats.length];
    actor.setCoat(id, id === 'grey' || id === 'black' ? undefined : markings(rnd)); actor.coat.u.uDay.value = 1; if (actor.bones !== st.bones) actor.setBones(st.bones); if (actor.dressed !== st.festive) actor.setOutfit(st.festive); actor.hair.started = false;
    const p = at ?? herd.spot({ place, t: 0 }, horse), h = new Horse(stage.ground, { x: p.x, z: p.z, heading: p.heading ?? horse.heading, seed: 1000 + Math.floor(rnd() * 1e6), build: 0.965 + 0.07 * rnd() });
    h.speed = h.speedTarget = at ? Math.max(horse.speed, 2.2) : horse.speed; h.gaitTarget = st.gait; for (let i = 0; i < 120; i++) h.update(1 / 60); h.shift(p.x - h.x, p.z - h.z); h.events.length = 0; // already moving when it appears
    actor.move(0, h, wind, false); return herd.add(h, place, { actor });
  }
  function entry(place) { // somewhere just out of sight, with a clear run to its place that does not pass through the camera
    look(); const to = herd.spot({ place, t: 0 }, horse); let best = null, bs = 1e9;
    for (let r = 5; r <= 30; r += 2.5) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = to.x + Math.sin(a) * r, z = to.z + Math.cos(a) * r; if (inView(x, stage.ground(x, z) + 1.1, z, 1.9)) continue;
      const ex = to.x - x, ez = to.z - z, cx = camera.position.x - x, cz = camera.position.z - z, u = Math.max(0, Math.min(1, (cx * ex + cz * ez) / (r * r))), by = Math.hypot(cx - ex * u, cz - ez * u);
      const front = Math.max(0, (Math.sin(horse.heading) * (x - horse.x) + Math.cos(horse.heading) * (z - horse.z)) / 4); // joining from behind looks natural
      let s = r + front * (1 + horse.speed) + Math.max(0, 3.2 - by) * 12; if (stage.trees.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < tr + 2.2)) s += 60; if ([horse, ...herd.list.map((f) => f.h)].some((h) => Math.hypot(h.x - x, h.z - z) < 3.5)) s += 60;
      if (s < bs) { bs = s; best = { x, z, heading: horse.speed > 1 ? horse.heading + 0.35 * Math.atan2(Math.sin(Math.atan2(ex, ez) - horse.heading), Math.cos(Math.atan2(ex, ez) - horse.heading)) : Math.atan2(ex, ez) }; }
    }
    return best;
  }
  function addHorse() {
    if (herd.staying.length >= MOST - 1) return;
    const back = herd.list.find((f) => f.leaving); if (back) { back.leaving = false; back.away = 0; back.out = undefined; } else { const place = herd.freePlace(); bringIn(place, entry(place)); }
    count();
  }
  function sendAway() { const f = herd.staying.at(-1); if (f) { f.leaving = true; if (quality > 0 && !qs.has('q')) applyQuality(quality - 1); } count(); }
  function letGo(f) { herd.list.splice(herd.list.indexOf(f), 1); f.actor.group.visible = false; spare.push(f.actor); }
  function count() { const n = herd.staying.length + 1; $('count').textContent = n + (n > 1 ? ' horses' : ' horse'); $('fewer').disabled = n <= 1; $('more').disabled = n >= MOST; frameTimes(); }

  function setGait(g) { st.gait = Math.max(0, Math.min(4, g)); st.exact = null; $('exact').value = GAITS[st.gait].v; for (const b of $('gaits').children) b.setAttribute('aria-pressed', +b.dataset.gait === st.gait); }
  function setView(name) { view = name; Object.assign(goal, VIEWS[name]); goal.yaw = cam.yaw + Math.atan2(Math.sin(VIEWS[name].yaw - cam.yaw), Math.cos(VIEWS[name].yaw - cam.yaw)); markView(); }
  function markView() { for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.view === view); }
  function setRate(r) { st.rate = r; for (const b of $('motion').children) b.setAttribute('aria-pressed', +b.dataset.rate === r); }
  function setMode(mode, warm = 2.5) {
    st.mode = mode; stage = stages[mode]; for (const k in stages) stages[k].group.visible = k === mode;
    scene.environment = stage.env; scene.environmentIntensity = stage.envIntensity; renderer.toneMappingExposure = stage.exposure;
    document.body.className = mode; $('slide').hidden = mode !== 'studio'; coat.u.uDay.value = mode === 'field' ? 1 : 0; $('band').hidden = mode !== 'field';
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
    if (mode === 'field') { setRate(1); view = null; Object.assign(goal, { yaw: 2.3, pitch: 0.13, dist: 6.6, ty: 1.2, tz: 0.15 }); } else setView('three');
    Object.assign(cam, goal);
    $('keys').innerHTML = mode === 'field' ? '<b>W</b> faster &nbsp; <b>S</b> slower &nbsp; <b>A</b> <b>D</b> steer &nbsp; drag to look around &nbsp; scroll to zoom' : '<b>W</b> faster &nbsp; <b>S</b> slower &nbsp; drag to turn the horse &nbsp; scroll to zoom';
    const v = horse?.speed ?? 0, places = herd.staying.map((f) => f.place); horse = new Horse(stage.ground); horse.gaitTarget = st.gait; horse.speed = v; sim.horse = horse; hair.started = false; for (const f of [...herd.list]) letGo(f); herd.yaw = 0; herd.tuck[1] = herd.tuck[-1] = 0;
    if (mode === 'field') for (const p of places) bringIn(p); else herd.kept = places; if (mode === 'field' && herd.kept) { for (const p of herd.kept) bringIn(p); herd.kept = null; }
    for (let i = 0; i < warm * 60; i++) { step(1 / 60, i > warm * 60 - 70, true); }
    prints.length = 0;
  }

  // ---------------------------------------------------------------- one step of the simulation
  let breathN = 0; const prints = [];
  function steering() {
    if (st.mode !== 'field') return 0;
    const s = st.touchSteer + (st.keys.has('left') ? 1 : 0) - (st.keys.has('right') ? 1 : 0) + around(horse, stage.trees);
    return herd.mind(horse, Math.max(-1, Math.min(1, s)));
  }
  function step(dt, hairToo = true, silent = false) {
    horse.gaitTarget = st.gait; horse.speedTarget = st.mode === 'studio' ? st.exact ?? undefined : undefined;
    horse.steer = steering(); const top = GAITS[st.gait].v; if (st.mode === 'field' && herd.clear < 1) horse.speedTarget = Math.min(top, Math.max(0.5, top * herd.clear)); // a horse is in the way
    horse.update(dt);
    const band = others(); if (band.length) { herd.think(horse, dt, stage.trees); herd.part(horse, dt); for (const f of band) f.h.update(dt); }
    const t = horse.time, g = 0.55 + 0.45 * Math.sin(t * 0.37) * Math.sin(t * 0.83 + 1);
    if (st.mode === 'field') wind.set(1.5 * g, 0, 0.75 * g); else wind.set(0, 0, 0);
    mine.move(dt, horse, wind, hairToo); for (const f of band) f.actor.move(dt, f.h, wind, hairToo);
    stage.update(dt, horse, wind, band.map((f) => f.h));
    for (const h of [horse, ...band.map((f) => f.h)]) {
      for (const e of h.events) { stage.event(e, h); if (!silent) { const dx = e.pos.x - camera.position.x, dz = e.pos.z - camera.position.z, c = Math.cos(horse.heading + cam.yaw), s = Math.sin(horse.heading + cam.yaw); const pan = Math.max(-0.7, Math.min(0.7, (dx * c - dz * s) / 4)), near = h === horse ? 1 : Math.min(0.7, 4.5 / Math.hypot(dx, dz)); sound.hoof(e, st.mode === 'studio', pan, near); if (mine.dressed) sound.jingle(e.speed, pan, near); } }
      h.events.length = 0;
    }
    for (const f of [...band]) if (f.leaving && !silent && (f.away > 14 || (f.away > 1 && !inView(f.h.x, f.h.y0 + 1.1, f.h.z, 3.5)))) letGo(f);
    const bn = Math.floor(horse.breath / (Math.PI * 2)); if (bn !== breathN) { breathN = bn; if (!silent) sound.breath(horse.effort); }
    prints.push(horse.legs.map((l) => !l.swing)); if (prints.length > 150) prints.shift();
    const w = st.mode === 'field' ? 1024 : 1000, sx = Math.abs(horse.x) > w ? -Math.sign(horse.x) * w : 0, sz = Math.abs(horse.z) > w ? -Math.sign(horse.z) * w : 0;
    if (sx || sz) { for (const [h, a] of [[horse, mine], ...others().map((f) => [f.h, f.actor])]) { h.shift(sx, sz); a.hair.shift(sx, sz); a.outfit?.shift(sx, sz); a.move(0, h, wind, false); a.hair.upload(); } stage.shift(sx, sz); stage.update(0, horse, wind, others().map((f) => f.h)); }
  }

  // ---------------------------------------------------------------- picture
  let slowT = 0, n = 0, acc = 0; const frameTimes = () => { slowT = n = acc = 0; };
  let quality = 0, size = '', shiftX = 0, shiftY = 0;
  const LEVELS = [{ pr: 2, hair: 1, grass: 1 }, { pr: 1.5, hair: 0.85, grass: 0.8 }, { pr: 1.2, hair: 0.65, grass: 0.55 }, { pr: 1, hair: 0.45, grass: 0.35 }];
  function applyQuality(q) { quality = q; const L = LEVELS[q]; for (const l of stages.field.layers) l.mesh.geometry.instanceCount = Math.floor(l.count * L.grass); size = ''; }
  function free(w, h) {
    if ($('ui').hidden) return [0, 0];
    const p = st.mode === 'studio' ? $('panel').getBoundingClientRect() : null, beside = p && p.width < w * 0.5, top = p && !beside ? p.bottom : document.querySelector('.top').getBoundingClientRect().bottom, low = document.querySelector('.bottom').getBoundingClientRect().top;
    return [beside ? (w - p.left) / 2 : 0, h / 2 - (Math.min(top, h * 0.4) * (beside || !p ? 0.55 : 1) + low) / 2];
  }
  function render(dt = 0) {
    const w = innerWidth, h = innerHeight, pr = sim.pr ?? Math.min(Math.max(devicePixelRatio, quality ? 1 : 1.5), LEVELS[quality].pr), key = `${w} ${h} ${pr}`;
    if (key !== size) { size = key; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h); camera.aspect = w / h; }
    { // keep the horse centred in the part of the picture the controls leave clear
      const f = free(w, h), k = dt ? 1 - Math.exp(-dt * 7) : 1; shiftX += (f[0] - shiftX) * k; shiftY += (f[1] - shiftY) * k; camera.setViewOffset(w, h, shiftX, shiftY, w, h); }
    const k = dt ? 1 - Math.exp(-dt * 7) : 1; for (const q of ['yaw', 'pitch', 'dist', 'ty', 'tz']) cam[q] += (goal[q] - cam[q]) * k;
    const run = Math.min(1, horse.speed / 13.6), wide = Math.max(1, 1.02 / camera.aspect) * (h < 520 ? 1.3 : 1), d0 = smooth(3.4, 6, cam.dist), d = cam.dist * wide * (st.mode === 'field' ? 1 + 0.12 * run + (0.36 * (1 - Math.exp(-frame.n * 0.7)) + 0.1 * frame.n) * d0 * Math.min(1.25, wide) : 1);
    camera.fov = 30 + (st.mode === 'field' ? 5 * run : 0); camera.updateProjectionMatrix();
    const a = horse.heading + cam.yaw, s = Math.sin(horse.heading), c = Math.cos(horse.heading);
    v3.set(horse.x + s * cam.tz, horse.y0 + cam.ty, horse.z + c * cam.tz);
    const back = gather(dt, d0); v3.x += frame.x * back; v3.z += frame.z * back;
    camera.position.set(v3.x + Math.sin(a) * Math.cos(cam.pitch) * d, v3.y + Math.sin(cam.pitch) * d, v3.z + Math.cos(a) * Math.cos(cam.pitch) * d);
    camera.position.y = Math.max(camera.position.y, stage.ground(camera.position.x, camera.position.z) + 0.28);
    camera.lookAt(v3); camera.updateMatrixWorld();
    const px = (h * pr) / (2 * Math.tan((camera.fov * Math.PI) / 360)); look();
    for (const [o, act] of [[horse, mine], ...others().map((f) => [f.h, f.actor])]) {
      const dist = camera.position.distanceTo(ball.center.set(o.x, o.y0 + 1.1, o.z)); act.hair.u.uPx.value = 1 / px; act.detail(dist, LEVELS[quality].hair);
      if (act !== mine) act.group.visible = inView(o.x, o.y0 + 1.1, o.z, 5) && dist > 0.9; // near misses still cast shadows into view
      if (act.bones && act.group.visible) act.skeleton.update(o);
    }
    stage.lights(shade(), rig, horse); stage.view(camera, horse, px); composer.render();
  }
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function gather(dt, back) { // ease the camera out and towards the middle of the group as horses join
    let x = 0, z = 0, n = 0; for (const f of others()) { const dx = f.h.x - horse.x, dz = f.h.z - horse.z, w = f.leaving ? 0 : 1 - smooth(8, 16, Math.hypot(dx, dz)); x += dx * w; z += dz * w; n += w; }
    const k = dt ? 1 - Math.exp(-dt * 1.3) : 1, m = 0.68 / (n + 1); frame.x += (x * m - frame.x) * k; frame.z += (z * m - frame.z) * k; frame.n += (n - frame.n) * k; return back;
  }
  const area = { x: 0, y: 0, z: 0, r: 2.35 };
  function shade() { // fit the detailed shadows around the horses near the ridden one
    const s = Math.sin(horse.heading) * 0.15, c = Math.cos(horse.heading) * 0.15, at = [[horse.x + s, horse.z + c], ...others().filter((f) => f.actor.group.visible && Math.hypot(f.h.x - horse.x, f.h.z - horse.z) < 17).map((f) => [f.h.x, f.h.z])];
    const xs = at.map((p) => p[0]), zs = at.map((p) => p[1]); area.x = (Math.min(...xs) + Math.max(...xs)) / 2; area.z = (Math.min(...zs) + Math.max(...zs)) / 2; area.y = at.length > 1 ? stage.ground(area.x, area.z) : horse.y0;
    area.r = Math.ceil((2.35 + Math.max(...at.map(([x, z]) => Math.hypot(x - area.x, z - area.z)))) * 20 - 0.5) / 20; if (at.length < 2) area.r = 2.35;
    const k = rig.key.shadow, cam = k.camera, n = area.r > 2.4 && quality < 2 ? 4096 : 2048;
    if (cam.right !== area.r) { cam.left = cam.bottom = -area.r; cam.right = cam.top = area.r; cam.far = 2 * (6.65 + area.r); k.bias = (-0.0004 * 17.5) / (cam.far - 0.5); cam.updateProjectionMatrix(); }
    if (k.mapSize.x !== n) { k.mapSize.set(n, n); k.map?.dispose(); k.map = null; }
    return area;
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
  $('bones').onclick = () => setBones(!st.bones); $('festive').onclick = () => setOutfit(!st.festive); $('more').onclick = addHorse; $('fewer').onclick = sendAway;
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
    auto: true, hair, cam, goal, pose, coat, st, scene, camera, renderer, mesh, eyes, mine, herd, stages, THREE, addHorse, sendAway, setCoat, setGait, setMode, setBones, setOutfit, setView, setRate, applyQuality, render,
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
  setMode('studio', 0.2); render(); setMode('field'); letGo((render(), bringIn(0), render(), herd.list[0])); render(); await nextFrame(); // draw one companion now so the first to join does not cause a stutter
  $('ui').hidden = false; $('load').classList.add('done'); setTimeout(() => $('load').remove(), 900);

  const readout = () => { $('gait').textContent = GAITS[horse.gait].name; $('speed').textContent = (horse.speed * 2.23694).toFixed(horse.speed < 4.4 ? 1 : 0) + ' mph'; if (st.mode === 'studio') drawFeet(); }; readout(); sim.readout = readout;
  let last = performance.now(), tick = 0;
  renderer.setAnimationLoop((now) => {
    const raw = (now - last) / 1000; last = now; if (!sim.auto) return;
    const dt = Math.min(0.05, raw); if (st.rate > 0) step(dt * st.rate); render(dt);
    if (raw < 0.2 && document.visibilityState === 'visible' && !qs.has('q')) { acc += raw; if (++n === 45) { const avg = acc / n; n = 0; acc = 0; slowT = avg > 0.0225 ? slowT + 1 : 0; if (slowT >= 2 && quality < LEVELS.length - 1) { applyQuality(quality + 1); slowT = 0; } } }
    if ((tick = (tick + 1) % 6) === 0) readout();
  });
}
boot().catch((e) => { console.error(e); say('Something went wrong while starting: ' + e.message + '. Reload the page to try again.'); });
