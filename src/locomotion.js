// Skeleton, joint linkages, hoof contact and gaits.
//
// Trunk:   bounce and pitch are integrated from the forces the four legs put into the ground.
// Forelimb: scapula glides on the ribs; the carpus locks straight in stance and folds in swing.
// Hindlimb: reciprocal apparatus - stifle and hock can only flex together.
// Fetlocks: sprung by the suspensory ligament, so they sink under load and rebound.
import { Vector3, Quaternion } from 'three';
import { J, BONES, BI } from './rig.js';

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const { sin, cos, atan2, hypot, max, min, abs, PI, sign, exp, sqrt, acos } = Math;
const G9 = 9.81;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const wrap = (x) => x - Math.round(x);
const v3 = (a) => new Vector3(a[0], a[1], a[2]);

// Legs in order: left hind, right hind, left fore, right fore.
const LEGS = [
  { id: 'LH', s: 'L', hind: true, x: 1 }, { id: 'RH', s: 'R', hind: true, x: -1 },
  { id: 'LF', s: 'L', hind: false, x: 1 }, { id: 'RF', s: 'R', hind: false, x: -1 },
];
// Timing is for the right lead; canter and gallop mirror it for the left.
export const GAITS = [
  { name: 'Stand', v: 0, stride: 1.7, duty: [0.63, 0.64], off: [0, 0.5, 0.25, 0.75], lift: [0.07, 0.09], load: 0.3, sink: -0.004, neck: 0.0, head: 0.0, drop: 0.12 },
  { name: 'Walk', v: 1.65, stride: 1.78, duty: [0.61, 0.62], off: [0, 0.5, 0.24, 0.74], lift: [0.07, 0.075], load: 0.42, sink: -0.012, neck: 0.16, head: -0.02, drop: 0.26 },
  { name: 'Trot', v: 3.9, stride: 2.8, duty: [0.4, 0.39], off: [0, 0.5, 0.5, 0.0], lift: [0.15, 0.165], load: 0.72, sink: -0.02, neck: 0.0, head: 0.04, drop: 0.46 },
  { name: 'Canter', v: 6.9, stride: 3.95, duty: [0.32, 0.31], off: [0, 0.25, 0.27, 0.5], lift: [0.19, 0.2], load: 0.86, sink: -0.04, neck: 0.1, head: -0.08, drop: 0.58 },
  { name: 'Gallop', v: 13.6, stride: 6.15, duty: [0.21, 0.205], off: [0, 0.12, 0.36, 0.49], lift: [0.27, 0.29], load: 1.0, sink: -0.075, neck: 0.3, head: -0.3, drop: 0.7 },
];
const UP = [0, 0, 2.55, 5.3, 9.7], DOWN = [0, 0, 2.2, 4.7, 8.8];

// 2D rotation in the (y, z) plane matching a rotation about +X.
const ry = (y, z, t) => cos(t) * y - sin(t) * z, rz = (y, z, t) => sin(t) * y + cos(t) * z;
const ang = (y, z) => atan2(-z, -y); // rotation carrying straight-down onto (y, z); limbs hang, so it never wraps
const d2 = (a, b) => [b[1] - a[1], b[2] - a[2]];

const F = { h: d2(J.humerusL, J.radiusL), r: d2(J.radiusL, J.cannonFL), c: d2(J.cannonFL, J.pasternFL), p: d2(J.hoofFL, J.pasternFL) };
const B = { f: d2(J.femurL, J.tibiaL), t: d2(J.tibiaL, J.cannonHL), c: d2(J.cannonHL, J.pasternHL), p: d2(J.hoofHL, J.pasternHL) };
const len = (a) => hypot(a[0], a[1]);
const LH = len(F.h), LR = len(F.r), LC = len(F.c), LRC = (LR + LC) * 0.9995;
const COFFIN = J.hoofFL[1];
const TOE = [0.655 - J.hoofFL[2], -0.473 - J.hoofHL[2]];

class Spring { // damped second-order follower
  constructor(freq, zeta, x = 0) { this.w = 2 * PI * freq; this.z = zeta; this.x = x; this.v = 0; }
  step(target, dt, push = 0) {
    const n = Math.ceil((this.w * dt) / 0.53) || 1, s = dt / n; // stiff springs take smaller steps, or they blow up when the frame rate drops
    for (let i = 0; i < n; i++) { const a = this.w * this.w * (target - this.x) - 2 * this.z * this.w * this.v + push; this.v += a * s; this.x += this.v * s; }
    return this.x;
  }
}

export class Horse {
  constructor(ground = () => 0, { x = 0, z = 0, heading = 0, seed = 7, build = 1 } = {}) {
    this.ground = ground; this.seed = seed; this.build = build; // build: a little longer or shorter in the stride than average
    this.x = x; this.z = z; this.heading = heading; this.speed = 0; this.gaitTarget = 0; this.steer = 0; this.turn = 0;
    this.gait = 0; this.phase = 0.1; this.freq = 0; this.time = 0; this.lead = 1; this.dist = 0;
    this.par = structuredClone(GAITS[0]);
    this.off = GAITS[0].off.slice();
    this.q = BONES.map(() => new Quaternion());
    this.p = BONES.map((b) => v3(J[b]));
    this.events = [];
    this.Q = new Quaternion(); this.y0 = ground(x, z);
    this.legs = LEGS.map((l, i) => {
      const n = l.hind ? J.hoofHL : J.hoofFL;
      const neutral = new Vector3(n[0] * l.x * 0.94, 0, n[2] + (l.hind ? 0.015 : -0.03));
      const foot = this.toWorld(neutral, new Vector3()); foot.y = ground(foot.x, foot.z);
      return {
        ...l, i, neutral, foot, yaw: heading, swing: false, s0: 0, u: 0, age: 0, dur: 0.5,
        from: new Vector3(), fet: new Vector3(), pas: 0, pas0: 0, hoof: 0, hoof0: 0, thH: 0, thH0: 0, load: 0, prot: 0, flex: 0, clampErr: 0,
        pasS: new Spring(9, 0.6), jig: new Vector3(), jv: new Vector3(), lastP: null, lastV: new Vector3(), act: 0,
      };
    });
    this.neckS = new Spring(1.7, 0.4); this.headS = new Spring(2.4, 0.45); this.neckYaw = new Spring(0.8, 0.9); this.neckRollS = new Spring(1.2, 0.5);
    this.tailP = new Spring(1.1, 0.35, 0); this.tailY = new Spring(0.9, 0.3); this.pelvisS = new Spring(5, 0.8); this.slope = new Spring(1.6, 0.9); this.rollS = new Spring(1.5, 0.8);
    this.earT = [0, 0]; this.earA = [0, 0]; this.ears = [new Spring(5, 0.6), new Spring(5, 0.6)]; this.nextEar = 1; this.swish = 0; this.nextSwish = 2; this.look = 0; this.nextLook = 3; this.graze = 0;
    this.blink = 0; this.nextBlink = 1.5; this.heave = 0; this.pitch = 0; this.roll = 0; this.breath = 0; this.effort = 0;
    this.belly = { x: new Vector3(), v: new Vector3(), last: null, lv: new Vector3() };
    this.vel = new Vector3();
    this.tmp = Array.from({ length: 12 }, () => new Vector3());
    this.solve(1e-4, true);
  }

  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  // World point for a point given in the horse's yaw frame at ground level.
  toWorld(p, out) {
    const s = sin(this.heading), c = cos(this.heading);
    return out.set(this.x + c * p.x + s * p.z, p.y, this.z - s * p.x + c * p.z);
  }
  toLocal(p, out) {
    const s = sin(this.heading), c = cos(this.heading), dx = p.x - this.x, dz = p.z - this.z;
    return out.set(c * dx - s * dz, p.y, s * dx + c * dz);
  }

  // Move the whole horse without disturbing its motion (used when the world wraps).
  // how far the hips are tipped from their average, so the dock can hold steady against the gallop's rocking
  rock(q, dt) {
    const th = Math.asin(Math.max(-1, Math.min(1, -2 * (q.y * q.z - q.w * q.x)))); this.rockAvg = (this.rockAvg ?? th) + (th - (this.rockAvg ?? th)) * (1 - Math.exp(-dt * 1.5));
    return th - this.rockAvg;
  }
  shift(dx, dz) {
    const mv = (v) => { if (v) { v.x += dx; v.z += dz; } };
    this.x += dx; this.z += dz; for (const p of this.p) mv(p); mv(this.belly.last);
    for (const l of this.legs) { mv(l.foot); mv(l.fet); mv(l.fetNow); mv(l.coffin); mv(l.soft?.last); }
  }

  update(dt) {
    dt = min(dt, 0.05);
    const n = max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < n; i++) this.step(dt / n);
    this.solve(dt, false);
  }

  step(dt) {
    this.time += dt; this.aside = max(0, (this.aside ?? 0) - dt);
    // ---- speed, gait choice, steering
    const T = this.speedTarget ?? GAITS[this.gaitTarget].v, dv = T - this.speed;
    const acc = dv > 0 ? lerp(1.5, 3.4, ss(0, 7, this.speed)) : lerp(1.7, 4.2, ss(1, 8, this.speed));
    this.speed += clamp(dv, -acc * dt, acc * dt);
    this.accel = clamp(dv / dt, -acc, acc) * (abs(dv) > 0.02 ? 1 : 0);
    const v = this.speed;
    let g = this.gait;
    if (v < 0.03 && T < 0.03) g = 0;
    else {
      if (g === 0) { g = 1; this.phase = this.rnd() < 0.5 ? 0.6 : 0.1; }
      while (g < 4 && v > UP[g + 1]) { g++; if (g === 3) this.lead = abs(this.steer) > 0.1 ? -sign(this.steer) : this.rnd() < 0.5 ? 1 : -1; }
      while (g > 1 && v < DOWN[g]) g--;
    }
    this.gait = g;
    const maxTurn = min(lerp(0.9, 0.5, ss(1, 9, v)), 3.8 / max(v, 0.5)) * ss(-0.2, 0.7, v);
    this.turn += (this.steer * maxTurn - this.turn) * (1 - exp(-dt * 3.2));
    this.heading += this.turn * dt;
    const c = cos(this.heading), s = sin(this.heading);
    this.x += s * v * dt; this.z += c * v * dt; this.dist += v * dt;
    this.vel.set(s * v, 0, c * v);

    // ---- blend gait parameters
    const G = GAITS[g], P = this.par;
    const stride = G.stride * this.build * (g === 0 ? 1 : clamp((v / G.v) ** (g === 1 ? 0.5 : 0.55), 0.62, 1.2));
    this.freq = g === 0 ? 0 : max(v / stride, 0.42 * ss(0, 0.3, v));
    const k = 1 - exp(-dt * 3.4);
    for (const q of ['load', 'sink', 'neck', 'head', 'drop']) P[q] += (G[q] - P[q]) * k;
    for (let i = 0; i < 2; i++) { P.duty[i] += (G.duty[i] - P.duty[i]) * k; P.lift[i] += (G.lift[i] - P.lift[i]) * k; }
    P.lift0 = ss(0.1, 1.4, v);
    if (g > 0) {
      const o = g >= 3 && this.lead < 0 ? [G.off[1], G.off[0], G.off[3], G.off[2]] : G.off;
      const lim = 0.42 * this.freq * dt;
      for (let i = 0; i < 4; i++) this.off[i] = frac(this.off[i] + clamp(wrap(o[i] - this.off[i]) * (1 - exp(-dt * 5)), -lim, lim) + 1);
      this.phase = frac(this.phase + this.freq * dt);
    }

    // ---- hooves: planted in the world during stance, carried forward in swing
    const tmp = this.tmp[0];
    for (const l of this.legs) {
      const beta = P.duty[l.hind ? 0 : 1];
      const p = frac(this.phase - this.off[l.i] + 1);
      l.p = p; l.beta = beta;
      const reach = this.freq > 0 ? (v * beta) / this.freq : 0;
      l.reach = reach;
      this.toLocal(l.foot, tmp);
      const dz = tmp.z - l.neutral.z, dx = tmp.x - l.neutral.x;
      if (g === 0) {
        l.age += dt;
        if (!l.swing) {
          const off = hypot(dz, dx), other = this.legs.some((q) => q !== l && q.swing);
          if (off > 0.085 && !other && l.age > 0.12) this.liftOff(l, 0.52);
        } else { l.u = min(1, l.u + dt / l.dur); if (l.u >= 1) this.touchDown(l, 0); }
      } else if (l.swing) {
        if (l.dur > 0) { l.s0 = (p - beta) / (1 - beta) - 1e-3; if (p < beta) l.s0 -= 0; l.dur = 0; l.uBase = l.u; }
        const s = (p - beta) / (1 - beta);
        const prog = clamp((s - l.s0) / max(0.15, 1 - l.s0), 0, 1);
        const u = max(l.u, (l.uBase ?? 0) + (1 - (l.uBase ?? 0)) * prog);
        const landed = p < beta && l.wasSwing;
        l.wasSwing = p >= beta;
        l.u = min(u, 1);
        if (landed || (l.u >= 0.999 && p < beta)) this.touchDown(l, reach);
      } else {
        l.age += dt; const over = dz < -(0.5 * reach + 0.2) - 0.12 || hypot(dx, dz) > 0.98, aside = this.aside > 0 && abs(dx) > 0.2 && l.age > 0.1 && !this.legs.some((q) => q !== l && q.swing && q.hind === l.hind);
        if (p >= beta || (over && dz < 0) || aside) { this.liftOff(l, 0); l.s0 = (p - beta) / (1 - beta); if (p < beta) l.s0 = min(l.s0, -0.01); l.wasSwing = p >= beta; l.uBase = 0; }
      }
    }
    this.bounce(dt);
  }

  liftOff(l, dur) {
    l.swing = true; l.u = 0; l.dur = dur; l.age = 0; l.uBase = 0;
    this.toLocal(l.fet, l.from); l.pas0 = l.pas + (l.need ?? 0) * 0.8; l.hoof0 = l.hoof + (l.need ?? 0); l.pas = l.pas0; l.hoof = l.hoof0; l.pasS.x = l.pas0; l.thH0 = l.thH; l.fromYaw = l.yaw - this.heading;
  }
  landing(l, out) { // where this hoof will land, in the yaw frame
    const lead = 0.5 * l.reach + (l.hind ? 0.03 * ss(5, 12, this.speed) : 0.1 * ss(0.4, 1.4, this.speed));
    return out.set(l.neutral.x * (1 - 0.35 * ss(3, 12, this.speed)), 0, l.neutral.z + lead);
  }
  touchDown(l) {
    this.landing(l, this.tmp[1]);
    this.toWorld(this.tmp[1], l.foot);
    l.foot.y = this.ground(l.foot.x, l.foot.z);
    l.swing = false; l.u = 0; l.dur = 0; l.age = 0; l.yaw = this.heading; l.wasSwing = false;
    const hit = 0.25 + 0.75 * ss(0, 13, this.speed);
    l.jv.y -= 0.55 * hit;
    this.events.push({ leg: l.i, hind: l.hind, pos: l.foot.clone(), speed: this.speed, hit });
  }

  // Vertical, pitch and roll motion as the steady response to hoof forces over a stride.
  bounce(dt) {
    let y = 0, th = 0, ro = 0;
    if (this.freq > 0.05) {
      const N = 36, w = 2 * PI * this.freq, H = 3;
      const A = this.acc ??= new Float64Array(6 * 4);
      A.fill(0);
      for (let k = 0; k < N; k++) {
        const ph = k / N; let f = 0, m = 0, r = 0;
        for (const l of this.legs) {
          const p = frac(ph - this.off[l.i] + 1);
          if (p >= l.beta) continue;
          const sh = (l.hind ? 0.215 : 0.285) * (PI / (2 * l.beta)) * sin((PI * p) / l.beta);
          f += sh; m += sh * (l.neutral.z + l.reach * (0.5 - p / l.beta) - 0.09); r += sh * l.x;
        }
        for (let h = 1; h <= H; h++) {
          const cs = cos(2 * PI * h * ph), sn = sin(2 * PI * h * ph), o = (h - 1) * 6;
          A[o] += f * cs; A[o + 1] += f * sn; A[o + 2] += m * cs; A[o + 3] += m * sn; A[o + 4] += r * cs; A[o + 5] += r * sn;
        }
      }
      let ay = 0, at = 0;
      for (let h = 1; h <= H; h++) {
        const cs = cos(2 * PI * h * this.phase), sn = sin(2 * PI * h * this.phase), o = (h - 1) * 6, q = 2 / N, wh = (w * h) ** 2;
        const fy = (A[o] * cs + A[o + 1] * sn) * q * G9, ft = (A[o + 2] * cs + A[o + 3] * sn) * q * G9 * 2.7, fr = (A[o + 4] * cs + A[o + 5] * sn) * q;
        y -= fy / (wh + 30); th -= ft / (wh + 50); ro += fr / (h * h);
        ay += fy; at += ft;
      }
      this.ay = ay; this.at = at;
    } else { this.ay = 0; this.at = 0; }
    const wk = ss(0.3, 1.2, this.speed) * (1 - ss(2.2, 3.2, this.speed)), w2 = 4 * PI * this.phase; // walking vaults over each limb
    y = y * 0.92 + wk * 0.013 * cos(w2 - 1.2); th = th * 0.8 + wk * 0.014 * sin(w2 - 1.2);
    const k = 1 - exp(-dt * 70);
    this.heave += (y - this.heave) * k;
    this.pitch += (clamp(th, -0.12, 0.12) - this.pitch) * k; // + = nose up
    this.roll += (ro * 0.028 * (1 - 0.6 * ss(2, 8, this.speed)) - this.roll) * k;
  }

  solve(dt, first) {
    const t = this.time, P = this.par, v = this.speed, idle = 1 - ss(0.1, 1.2, v);
    const [t0, t1, t2, t3, t4, t5] = this.tmp.slice(2);
    // ---- terrain under the body
    const gf = this.ground(this.x + sin(this.heading) * 0.55, this.z + cos(this.heading) * 0.55);
    const gb = this.ground(this.x - sin(this.heading) * 0.55, this.z - cos(this.heading) * 0.55);
    const slope = this.slope.step(atan2(gf - gb, 1.1), first ? 1e-3 : dt); // + = uphill
    const gy = (gf + gb) / 2;
    this.y0 = first ? gy : this.y0 + (gy - this.y0) * (1 - exp(-dt * 14));

    // ---- idle life
    this.breath += dt * lerp(1.3, 2 * PI * max(this.freq, 0.3), ss(4, 8, v));
    this.effort += (ss(3, 14, v) - this.effort) * (1 - exp(-dt * (v > 6 ? 0.25 : 0.05)));
    if ((this.nextEar -= dt) < 0) { this.earT[this.rnd() < 0.5 ? 0 : 1] = (this.rnd() - 0.4) * 1.5; this.nextEar = 0.6 + this.rnd() * 2.6; if (this.rnd() < 0.35) this.earT = [0, 0]; }
    if ((this.nextSwish -= dt) < 0) { this.swish = (this.rnd() < 0.5 ? -1 : 1) * (0.5 + this.rnd() * 0.6); this.nextSwish = (v < 2 ? 2.2 : 5) + this.rnd() * 5; }
    this.swish *= exp(-dt * 2.2);
    if ((this.nextLook -= dt) < 0) { this.look = (this.rnd() - 0.5) * 0.9 * idle; this.lookP = (this.rnd() - 0.35) * 0.5; this.nextLook = 2.5 + this.rnd() * 5; }
    if (v > 1) this.look *= exp(-dt * 2);
    if ((this.nextBlink -= dt) < 0) { this.nextBlink = 1.6 + this.rnd() * 4; this.blinkT = 0; }
    this.blinkT = (this.blinkT ?? 1) + dt; this.blink = this.blinkT < 0.3 ? sin((PI * this.blinkT) / 0.3) ** 1.5 : 0;

    // ---- trunk
    const lean = this.rollS.step(-atan2(v * this.turn, G9) * 0.55, dt);
    const shift = idle * 0.012 * sin(t * 0.37) + 0;
    const QY = new Quaternion().setFromAxisAngle(Y, this.heading);
    const sway = (1 - ss(2, 5, v)) * ss(0.2, 1, v) * sin(2 * PI * this.phase);
    const trunk = QY.clone()
      .multiply(new Quaternion().setFromAxisAngle(Z, lean + this.roll))
      .multiply(new Quaternion().setFromAxisAngle(Y, sway * 0.018 + this.turn * 0.06))
      .multiply(new Quaternion().setFromAxisAngle(X, -(slope * 0.85 + this.pitch) - 0.012 * clamp(this.accel ?? 0, -3, 3)));
    const pivot = t0.set(0, 1.2, 0.08);
    const pos = new Vector3(shift, 1.2 + P.sink + this.heave - abs(slope) * 0.03, 0.08);
    this.toWorld(pos, pos); pos.y += this.y0;
    const set = (b, q, p) => { this.q[BI[b]].copy(q); this.p[BI[b]].copy(p); };
    const attach = (b, parent, out) => out.set(...J[b]).sub(t5.set(...J[parent])).applyQuaternion(this.q[BI[parent]]).add(this.p[BI[parent]]);
    const tp = t1.set(...J.torso).sub(pivot).applyQuaternion(trunk).add(pos);
    set('torso', trunk, tp);
    const hindMean = (this.legs[0].prot + this.legs[1].prot) / 2, hindDiff = this.legs[0].prot - this.legs[1].prot;
    const tuck = this.pelvisS.step(-(hindMean - 0.02) * 0.42 * ss(3, 8, v) + 0.05 * ss(5, 12, v) * 0, dt || 1e-3);
    const bend = -this.turn * 0.08;
    const ql = trunk.clone().multiply(new Quaternion().setFromAxisAngle(X, tuck * 0.45)).multiply(new Quaternion().setFromAxisAngle(Y, bend * 0.5));
    set('lumbar', ql, attach('lumbar', 'torso', t1));
    const hipDrop = (this.legs[0].load - this.legs[1].load) * 0.03 * (1 - 0.5 * ss(3, 9, v)) + idle * 0.022 * sin(t * 0.21);
    const qp = ql.clone().multiply(new Quaternion().setFromAxisAngle(X, tuck * 0.75))
      .multiply(new Quaternion().setFromAxisAngle(Y, -hindDiff * 0.07 * (1 - 0.6 * ss(4, 9, v)) + bend))
      .multiply(new Quaternion().setFromAxisAngle(Z, hipDrop));
    set('pelvis', qp, attach('pelvis', 'lumbar', t1));

    // ---- neck and head: a sprung pendulum driven by the withers, plus the walking nod
    const nod = (1 - ss(2.1, 3.2, v)) * ss(0.3, 1.2, v) * 0.055 * sin(4 * PI * (this.phase + 0.1));
    const push = clamp((this.ay ?? 0) * 0.75 - (this.at ?? 0) * 0.15, -12, 12) * ss(2, 6, v);
    const neckT = P.neck + idle * (0.06 + 0.05 * sin(t * 0.23) + (this.lookP ?? 0) * 0.35) - slope * 0.4 + this.pitch * 0.25;
    const sub = max(1, Math.ceil(dt / 0.008));
    for (let i = 0; i < sub; i++) { this.neckS.step(neckT, dt / sub, push); this.headS.step(P.head - (this.neckS.x - P.neck) * 0.75, dt / sub, push * 0.35); }
    const nk = clamp(this.neckS.x, -0.35, 0.85) + nod;
    const yaw = this.neckYaw.step(this.turn * 0.55 + this.look, dt), W = [0.34, 0.25, 0.19, 0.13, 0.09], YW = [0.15, 0.2, 0.22, 0.22, 0.21];
    let q = trunk.clone();
    let prev = 'torso';
    for (let i = 0; i < 5; i++) {
      q = q.clone().multiply(new Quaternion().setFromAxisAngle(X, nk * W[i])).multiply(new Quaternion().setFromAxisAngle(Y, yaw * YW[i]));
      set('neck' + (i + 1), q, attach('neck' + (i + 1), prev, t1)); prev = 'neck' + (i + 1);
    }
    const hq = q.clone().multiply(new Quaternion().setFromAxisAngle(X, clamp(this.headS.x, -0.6, 0.5) - nod * 0.7 + (this.pitch) * 0.4 + idle * 0.03 * sin(t * 0.31)))
      .multiply(new Quaternion().setFromAxisAngle(Y, yaw * 0.25)).multiply(new Quaternion().setFromAxisAngle(Z, -yaw * 0.12));
    set('head', hq, attach('head', 'neck5', t1));
    const pin = 0.55 * ss(7, 13, v);
    for (let i = 0; i < 2; i++) {
      const L = i === 0 ? 'L' : 'R', sg = i === 0 ? 1 : -1;
      const a = this.ears[i].step(this.earT[i] * (1 - pin), dt, (this.ay ?? 0) * 2);
      const e = hq.clone().multiply(new Quaternion().setFromAxisAngle(X, -pin * 1.15 - 0.12 * (a > 0 ? a : 0))).multiply(new Quaternion().setFromAxisAngle(Y, sg * a * 0.8)).multiply(new Quaternion().setFromAxisAngle(Z, -sg * (0.05 + 0.1 * pin)));
      set('ear' + L, e, attach('ear' + L, 'head', t1));
    }

    // ---- tail dock
    const lift = this.tailP.step(0.1 + 0.62 * ss(2.5, 12, v), dt, -(this.ay ?? 0) * 0.7) - 0.8 * this.rock(qp, dt), tw = this.tailY.step(this.swish + sway * 0.1 - this.turn * 0.35, dt);
    q = qp.clone(); prev = 'pelvis';
    const TW = [0.42, 0.3, 0.16, 0.08, 0.02, 0.02];
    for (let i = 0; i < 6; i++) {
      q = q.clone().multiply(new Quaternion().setFromAxisAngle(X, lift * TW[i])).multiply(new Quaternion().setFromAxisAngle(Z, tw * 0.22));
      set('tail' + (i + 1), q, attach('tail' + (i + 1), prev, t1)); prev = 'tail' + (i + 1);
    }

    for (const l of this.legs) this.limb(l, dt, trunk, qp, QY);
    if (!first) this.muscles(dt);
  }

  limb(l, dt, trunk, pelvis, QY) {
    const P = this.par, h = l.hind, L = l.s, v = this.speed;
    const pb = h ? B.p : F.p, toe = TOE[h ? 0 + 1 : 0];
    const root = h ? 'pelvis' : 'torso', rq = h ? pelvis : trunk;
    const hoofB = (h ? 'hoofH' : 'hoofF') + L, pasB = (h ? 'pasternH' : 'pasternF') + L, canB = (h ? 'cannonH' : 'cannonF') + L;
    const fet = new Vector3(), coffin = new Vector3();
    const place = (foot, yaw, hoofA, pasA) => { // hoof on the ground, rolling over the toe; fetlock from the pastern
      const s = sin(yaw), c = cos(yaw);
      const cy = ry(COFFIN, -toe, hoofA), cz = rz(COFFIN, -toe, hoofA) + toe;
      coffin.set(foot.x + s * cz, foot.y + cy, foot.z + c * cz);
      const fy = ry(pb[0], pb[1], pasA), fz = rz(pb[0], pb[1], pasA);
      fet.set(coffin.x + s * fz, coffin.y + fy, coffin.z + c * fz);
    };
    const yaw = l.swing ? this.heading + (l.fromYaw ?? 0) * (1 - ss(0, 0.6, l.u)) : l.yaw;
    const restAng = 0;
    const moving = ss(0.1, 1.0, v);
    let flexBlend = 0;
    if (!l.swing) {
      const q = this.gait === 0 ? 0.5 : clamp(l.p / l.beta, 0, 1);
      const load = this.gait === 0 ? 0.35 : sin(PI * clamp(q * 1.04, 0, 1)) ** 0.9;
      l.load += (load * P.load - l.load) * (1 - exp(-dt * 40));
      const back = clamp((l.neutral.z - this.toLocal(l.foot, this.tmp[11]).z) / 0.6, 0, 1);
      const roll = this.gait === 0 ? 0 : ss(h ? 0.7 : 0.74, 1.02, q) * lerp(0.95, 0.75, ss(4, 12, v)) * back * moving;
      l.hoof = roll;
      const tgt = -P.drop * load * (h ? 0.9 : 1) + roll * 0.72 + 0.05 * (1 - load);
      l.pas += (tgt - l.pas) * (1 - exp(-dt * 55));
      l.pasS.x = l.pas; l.pasS.v = 0;
      place(l.foot, yaw, l.hoof, l.pas);
      // The heel comes up exactly as far as the limb needs to stay connected.
      let need = 0;
      if (l.topW && this.gait > 0 && l.neutral.z - this.toLocal(l.foot, this.tmp[11]).z > 0) {
        const top = this.toWorld(this.tmp[11].copy(l.topW), this.tmp[11]); top.y = l.topW.y + this.y0;
        while (need < 1 && fet.distanceTo(top) > l.maxLen * 0.997) { need += 0.02; place(l.foot, yaw, l.hoof + need, l.pas + need * 0.8); }
      }
      l.need = need;
    }
    if (l.swing) {
      l.load *= exp(-dt * 40);
      const u = l.u;
      const end = this.landing(l, this.tmp[7]), endW = this.toWorld(end, this.tmp[8]);
      endW.y = this.ground(endW.x, endW.z);
      place(endW, this.heading, 0, 0.05);
      const F1 = this.toLocal(fet, this.tmp[9]), F0 = l.from;
      const dz = F1.z - F0.z, spd = this.freq > 0 ? (v * (1 - l.beta)) / this.freq : 0;
      const m0 = dz * 0.55 - min(spd * 0.42, h ? 0.5 : 0.24), m1 = dz * 0.25 - min(spd * 0.2, 0.32);
      const u2 = u * u, u3 = u2 * u;
      const z = (2 * u3 - 3 * u2 + 1) * F0.z + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * F1.z + (u3 - u2) * m1;
      const a = h ? 0.95 : 1.0, b = h ? 1.35 : 1.45, pk = a / (a + b);
      const bump = (u ** a * (1 - u) ** b) / (pk ** a * (1 - pk) ** b);
      const lift = P.lift[h ? 0 : 1] * lerp(0.75, 1, P.lift0 ?? 0);
      const e = ss(0, 1, u);
      const loc = this.tmp[10].set(lerp(F0.x, F1.x, e) + l.x * (h ? 0.035 : 0.012) * sin(PI * u), lerp(F0.y, F1.y, e) + lift * bump, z);
      this.toWorld(loc, fet);
      flexBlend = 1;
    }

    // ---- upper limb, solved in the frame it hangs from
    const inv = rq.clone().invert(), rp = this.p[BI[root]], rr = J[root];
    const T = fet.clone().sub(rp).applyQuaternion(inv); T.x += rr[0]; T.y += rr[1]; T.z += rr[2];
    const Zq = new Quaternion(), out = this.tmp[6];
    const world = (x, y, z) => out.set(x - rr[0], y - rr[1], z - rr[2]).applyQuaternion(rq).add(rp);
    let thC;
    if (h) {
      const S = J['femur' + L], K = J['tibia' + L], H = J['cannonH' + L], Pf = J['pasternH' + L];
      const rx = Pf[0] - S[0], dx = T.x - S[0], dy = T.y - S[1], dz = T.z - S[2];
      const ab = atan2(dx, -dy) - atan2(rx, S[1] - Pf[1]);
      Zq.setFromAxisAngle(Z, ab);
      const down = -hypot(dx, dy) * cos(atan2(rx, S[1] - Pf[1]));
      const d = hypot(down, dz);
      // one freedom: stifle flexion, with the hock tied to it
      const kap = 1.04, V = (q) => [B.f[0] + ry(B.t[0], B.t[1], q) + ry(B.c[0], B.c[1], (1 - kap) * q), B.f[1] + rz(B.t[0], B.t[1], q) + rz(B.c[0], B.c[1], (1 - kap) * q)];
      let lo = -0.72, hi = 1.75;
      const dMax = len(V(lo));
      l.clampErr = max(0, d - dMax); l.maxLen = dMax; { const w = world(...S); (l.topW ??= new Vector3()); this.toLocal(w, l.topW); l.topW.y = w.y - this.y0; }
      const dd = min(d, dMax);
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (len(V(m)) > dd) lo = m; else hi = m; }
      const fl = (lo + hi) / 2, vv = V(fl), thF = ang(down, dz) - ang(vv[0], vv[1]);
      l.flex = fl; l.prot = (dz - (Pf[2] - S[2]));
      const thT = thF + fl; thC = thT - kap * fl;
      const qf = rq.clone().multiply(Zq);
      const chain = (b, th, p) => { this.q[BI[b]].copy(qf).multiply(this.Q.setFromAxisAngle(X, th)); this.p[BI[b]].copy(p); };
      const pF = world(...S).clone(); chain('femur' + L, thF, pF);
      const pT = v3(K).sub(v3(S)).applyQuaternion(this.q[BI['femur' + L]]).add(pF); chain('tibia' + L, thT, pT);
      const pC = v3(H).sub(v3(K)).applyQuaternion(this.q[BI['tibia' + L]]).add(pT); chain('cannonH' + L, thC, pC);
      l.fetNow = v3(Pf).sub(v3(H)).applyQuaternion(this.q[BI['cannonH' + L]]).add(pC);
    } else {
      const A = J['scapula' + L], S = J['humerus' + L], E = J['radius' + L], C = J['cannonF' + L], Pf = J['pasternF' + L];
      // scapula rotates about its upper third and rides up under load (thoracic sling)
      const prot = T.z - Pf[2]; l.prot = prot;
      const al = atan2(prot, 1.2), thS = clamp(-al * 0.46, -0.24, 0.26);
      const pvY = 1.36, pvZ = 0.5, gl = 0.018 * l.load - 0.006;
      const sl = -0.035 * al;
      const sp = (q) => [q[0], pvY + ry(q[1] - pvY, q[2] - pvZ, thS) + gl, pvZ + rz(q[1] - pvY, q[2] - pvZ, thS) + sl];
      const A1 = sp(A), S1 = sp(S);
      const rx = Pf[0] - S[0], dx = T.x - S1[0], dy = T.y - S1[1], dz = T.z - S1[2];
      const rs = atan2(rx, S[1] - Pf[1]), ab = atan2(dx, -dy) - rs;
      Zq.setFromAxisAngle(Z, ab);
      const down = -hypot(dx, dy) * cos(rs), d = hypot(down, dz);
      const stanceTh = (yy, zz, L2) => { // elbow behind the line from shoulder to fetlock
        const D = min(hypot(yy, zz), (LH + L2) * 0.9995), a = acos(clamp((LH * LH + D * D - L2 * L2) / (2 * LH * D), -1, 1));
        return ang(yy, zz) + a - ang(F.h[0], F.h[1]);
      };
      l.clampErr = max(0, d - (LH + LRC)); l.maxLen = LH + LRC; { const w = world(...S1); (l.topW ??= new Vector3()); this.toLocal(w, l.topW); l.topW.y = w.y - this.y0; }
      let thH = stanceTh(down, dz, LRC);
      if (l.swing) {
        // travel from the angle at lift-off to the angle the landing will need, folding on the way
        const e = this.tmp[9], land = this.toWorld(this.tmp[5].copy(e), this.tmp[5]).sub(rp).applyQuaternion(inv);
        const ly = land.y + rr[1] - S1[1], lz = land.z + rr[2] - S1[2];
        const th1 = stanceTh(ly, lz, LRC), u = l.u;
        const fold = 0.24 * clamp(P.lift[1] / 0.25, 0.2, 1.5) * sin(PI * u) ** 1.2;
        let sw = lerp(l.thH0, th1, ss(0.05, 0.92, u)) + fold;
        const ex = F.h[0], ez = F.h[1];
        const gap = (q) => hypot(down - ry(ex, ez, q), dz - rz(ex, ez, q));
        if (gap(sw) > LRC) sw = thH; // cannot reach: straighten the limb instead
        const w = ss(0, 0.12, u) * (1 - ss(0.86, 1, u));
        thH = lerp(thH, sw, w);
        for (let i = 0; i < 12 && gap(thH) > LRC; i++) thH = lerp(thH, stanceTh(down, dz, LRC), 0.35);
      }
      l.thH = thH;
      const ey = ry(F.h[0], F.h[1], thH), ez = rz(F.h[0], F.h[1], thH);
      const gy = down - ey, gz = dz - ez, g = clamp(hypot(gy, gz), abs(LR - LC) + 0.005, LRC);
      const a = acos(clamp((LR * LR + g * g - LC * LC) / (2 * LR * g), -1, 1));
      const thR = ang(gy, gz) - a - ang(F.r[0], F.r[1]) + 0; // carpus in front
      const cy = ry(F.r[0], F.r[1], thR), cz = rz(F.r[0], F.r[1], thR);
      thC = ang(gy - cy, gz - cz) - ang(F.c[0], F.c[1]);
      while (thC - thR > PI) thC -= 2 * PI; while (thC - thR < -PI) thC += 2 * PI;
      l.flex = thC - thR;
      this.q[BI['scapula' + L]].copy(rq).multiply(this.Q.setFromAxisAngle(X, thS)); this.p[BI['scapula' + L]].copy(world(...A1));
      const qf = rq.clone().multiply(Zq);
      const chain = (b, th, p) => { this.q[BI[b]].copy(qf).multiply(this.Q.setFromAxisAngle(X, th)); this.p[BI[b]].copy(p); };
      const pH = world(...S1).clone(); chain('humerus' + L, thH, pH);
      const pR = v3(E).sub(v3(S)).applyQuaternion(this.q[BI['humerus' + L]]).add(pH); chain('radius' + L, thR, pR);
      const pC = v3(C).sub(v3(E)).applyQuaternion(this.q[BI['radius' + L]]).add(pR); chain('cannonF' + L, thC, pC);
      l.fetNow = v3(Pf).sub(v3(C)).applyQuaternion(this.q[BI['cannonF' + L]]).add(pC);
    }

    // ---- below the fetlock
    const trunkPitch = -(this.slope.x * 0.85 + this.pitch);
    if (l.swing) {
      const u = l.u, wC = thC + trunkPitch + (h ? this.pelvisS.x * 1.2 : 0);
      const fl = lerp(0.3, 0.55, clamp(P.lift[h ? 0 : 1] / 0.3, 0, 1));
      const mid = wC + fl * (1 - ss(0.45, 0.8, u));
      const tgt = lerp(lerp(l.pas0, mid, ss(0, 0.28, u)), -0.02, ss(0.62, 0.95, u));
      const n = max(1, Math.ceil(dt / 0.004));
      for (let i = 0; i < n; i++) l.pasS.step(tgt, dt / n);
      const near = ss(0.85, 1, u);
      l.pas = lerp(lerp(l.pasS.x, tgt, near), l.pas0, 1 - ss(0, 0.06, u));
      const rel = l.hoof0 - l.pas0;
      l.hoof = lerp(l.pas + lerp(rel, 0.22, ss(0, 0.35, u)) * (1 - ss(0.5, 0.85, u)), -0.05 * (1 - near), ss(0.72, 0.97, u));
      const s = sin(yaw), c = cos(yaw), f = l.fetNow;
      const cy = -ry(pb[0], pb[1], l.pas), cz = -rz(pb[0], pb[1], l.pas);
      coffin.set(f.x + s * cz, f.y + cy, f.z + c * cz);
    }
    l.fet.copy(l.swing ? l.fetNow : fet);
    l.coffin = coffin.clone();
    // Tilt planted hooves to the ground they stand on.
    const Yq = new Quaternion().setFromAxisAngle(Y, yaw);
    const fy = coffin.y - l.fetNow.y, fs = (coffin.x - l.fetNow.x) * sin(yaw) + (coffin.z - l.fetNow.z) * cos(yaw);
    const pasA = ang(fy, fs) - ang(-pb[0], -pb[1]);
    this.q[BI[pasB]].copy(Yq).multiply(this.Q.setFromAxisAngle(X, pasA)); this.p[BI[pasB]].copy(l.fetNow);
    const gs = l.swing ? 0 : atan2(this.ground(l.foot.x + sin(yaw) * 0.06, l.foot.z + cos(yaw) * 0.06) - this.ground(l.foot.x - sin(yaw) * 0.06, l.foot.z - cos(yaw) * 0.06), 0.12);
    this.q[BI[hoofB]].copy(Yq).multiply(this.Q.setFromAxisAngle(X, l.hoof + (l.swing ? 0 : l.need ?? 0) - gs)); this.p[BI[hoofB]].copy(coffin);
    l.hoofA = l.hoof + (l.swing ? 0 : l.need ?? 0); l.pasA = pasA;
    void canB; void restAng; void flexBlend;
  }

  // Soft tissue: each big muscle mass is a damped spring hung from its bone.
  muscles(dt) {
    const n = max(1, Math.ceil(dt / 0.004)), h = dt / n;
    const drive = (s, bone, w, z, lim) => {
      const p = this.p[BI[bone]];
      if (!s.last) { s.last = p.clone(); s.lv.set(0, 0, 0); return; }
      const vel = p.clone().sub(s.last).divideScalar(max(dt, 1e-4)); s.last.copy(p);
      const acc = vel.clone().sub(s.lv).divideScalar(max(dt, 1e-4)).clampLength(0, 90); s.lv.copy(vel);
      for (let i = 0; i < n; i++) {
        s.v.addScaledVector(acc, -h * 0.55).addScaledVector(s.x, -w * w * h).multiplyScalar(exp(-2 * z * w * h));
        s.x.addScaledVector(s.v, h);
      }
      s.x.clampLength(0, lim);
    };
    for (const l of this.legs) {
      const s = l.soft ??= { x: l.jig, v: l.jv, last: null, lv: l.lastV };
      drive(s, (l.hind ? 'femur' : 'humerus') + l.s, 34, 0.2, 0.022);
      const on = l.swing ? (l.hind ? 0.35 : 0.25) : l.load;
      l.act += (on - l.act) * (1 - exp(-dt * 18));
    }
    drive(this.belly, 'lumbar', 21, 0.16, 0.03);
  }
}
