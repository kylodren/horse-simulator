// How horses travel together. Each companion keeps a loose place beside or behind the one being ridden,
// matches its pace, gives way to the others and goes round trees.
export const MOST = 6; // horses in the landscape, counting the one being ridden

const { sin, cos, atan2, hypot, min, max, abs, exp, PI } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const turnTo = (a) => atan2(sin(a), cos(a));
const TAIL = -1.0, NOSE = 1.2; // the line a horse's body lies along, measured from its middle
const ROOM = 1.75, TOUCH = 1.0; // centre lines closer than ROOM ease apart; closer than TOUCH they step aside
// Places in the herd as [left, ahead] in metres.
export const PLACES = [[-2.4, -0.7], [-1.3, -4.3], [-4.7, 0.6], [-3.5, -5.0], [-5.9, -2.8]];

// Steer away from anything solid ahead: horses look where they are going.
export function around(h, trees) {
  let s = 0; const sn = sin(h.heading), cs = cos(h.heading), range = 5 + h.speed * 2.4;
  for (const [x, z, r] of trees) {
    const dx = x - h.x, dz = z - h.z; if (dx * dx + dz * dz > range * range) continue;
    const lx = cs * dx - sn * dz, lz = sn * dx + cs * dz, need = r + 1.5;
    if (lz > -0.5 && abs(lx) < need) s += (lx >= 0 ? -1 : 1) * 1.5 * (1 - max(0, lz) / range) * (1 - abs(lx) / need * 0.4);
  }
  return s;
}

// Distance between two horses' body lines, looking `t` seconds ahead. Leaves the way for `a` to give in (dir.x, dir.z)
// and how far along its body the nearest point is (dir.at: 0 tail, 1 nose).
const dir = { x: 0, z: 0, at: 0 };
export function gap(a, b, t = 0) {
  const line = (h) => { const s = sin(h.heading), c = cos(h.heading), x = h.x + s * h.speed * t, z = h.z + c * h.speed * t; return [x + s * TAIL, z + c * TAIL, x + s * NOSE, z + c * NOSE]; };
  const A = line(a), B = line(b); let best = 1e9;
  const near = (px, pz, L, sg, end) => {
    const ex = L[2] - L[0], ez = L[3] - L[1], u = clamp(((px - L[0]) * ex + (pz - L[1]) * ez) / (ex * ex + ez * ez), 0, 1), dx = (px - L[0] - ex * u) * sg, dz = (pz - L[1] - ez * u) * sg, d = hypot(dx, dz);
    if (d < best) { best = d; dir.x = dx / (d || 1); dir.z = dz / (d || 1); dir.at = sg > 0 ? end : u; }
  };
  near(A[0], A[1], B, 1, 0); near(A[2], A[3], B, 1, 1); near(B[0], B[1], A, -1); near(B[2], B[3], A, -1);
  const side = (L, x, z) => (L[2] - L[0]) * (z - L[1]) - (L[3] - L[1]) * (x - L[0]);
  if (side(A, B[0], B[1]) * side(A, B[2], B[3]) < 0 && side(B, A[0], A[1]) * side(B, A[2], A[3]) < 0) { best = 0; const dx = a.x - b.x, dz = a.z - b.z, d = hypot(dx, dz) || 1; dir.x = dx / d; dir.z = dz / d; }
  return best;
}

// How freely `h` can keep walking: 1 clear, 0 its nose is about to meet `o`. Call straight after gap(h, o).
function ahead(h, o, now) {
  const sn = sin(h.heading), cs = cos(h.heading); if (dir.at < 0.6 || dir.x * sn + dir.z * cs > -0.3) return 1;
  const closing = max(0, -(dir.x * (sn * h.speed - sin(o.heading) * o.speed) + dir.z * (cs * h.speed - cos(o.heading) * o.speed)));
  return clamp((now - 0.95) / (0.4 + 0.55 * closing), 0, 1);
}

export class Herd {
  constructor() { this.list = []; this.yaw = 0; this.tuck = { 1: 0, [-1]: 0 }; }
  get staying() { return this.list.filter((f) => !f.leaving); }
  freePlace() { return PLACES.findIndex((_, i) => !this.list.some((f) => f.place === i)); }
  add(h, place, more = {}) {
    const f = { h, place, pace: h.speed, t: h.seed % 100, keen: 2 + (h.seed % 7) * 0.3, rest: false, leaving: false, away: 0, ...more };
    this.list.push(f); return f;
  }
  spot(f, lead, out = {}) { // where this horse would like to be
    let [a, b] = PLACES[f.place]; const q = this.tuck[a < 0 ? -1 : 1]; a *= 1 - 0.55 * q; b -= (3.4 + 0.4 * f.place) * q; // on the inside of a tight turn, fall in behind
    const s = sin(this.yaw), c = cos(this.yaw), open = 1 + 0.02 * lead.speed; // faster horses spread out
    const x = (a + 0.3 * sin(f.t * 0.21)) * open, z = (b + 0.45 * sin(f.t * 0.13 + 2)) * open;
    out.x = lead.x + c * x + s * z; out.z = lead.z - s * x + c * z; return out;
  }

  // Decide each companion's pace and direction for the next moment.
  think(lead, dt, trees) {
    this.yaw += turnTo(lead.heading - this.yaw) * (1 - exp(-dt * 1.5));
    for (const s of [1, -1]) { const bend = clamp(((lead.turn * s) / max(lead.speed, 1) - 0.07) / 0.18, 0, 1); this.tuck[s] += (bend - this.tuck[s]) * (1 - exp(-dt * (bend > this.tuck[s] ? 2.6 : 0.5))); }
    const path = []; { // where the ridden horse is about to be
      let a = lead.heading, x = lead.x, z = lead.z; for (let i = 0; i < 6; i++) { a += lead.turn * 0.4; x += sin(a) * max(lead.speed, 0.8) * 0.4; z += cos(a) * max(lead.speed, 0.8) * 0.4; path.push([x, z]); } }
    const going = lead.speed > 0.2 || lead.gaitTarget > 0, all = [lead, ...this.list.map((f) => f.h)], p = {};
    for (const f of this.list) {
      const h = f.h; let near = 0; f.t += dt; f.pace += (lead.speed - f.pace) * (1 - exp(-dt * f.keen));
      let vx, vz;
      if (f.leaving) {
        f.away += dt; const side = PLACES[f.place][0] < 0 ? -1 : 1, a = f.out ??= lead.heading + side * 1.9, v = max(3.6, min(6, lead.speed));
        vx = sin(a) * v; vz = cos(a) * v; f.rest = false;
      } else {
        this.spot(f, lead, p); const ex = p.x - h.x, ez = p.z - h.z, d = hypot(ex, ez), most = 2.5 + 0.06 * lead.speed, k = min(0.55, most / (d + 1e-6)); near = clamp(1.4 - d / 5, 0, 1);
        vx = sin(lead.heading) * f.pace + ex * k; vz = cos(lead.heading) * f.pace + ez * k;
        if (going) f.rest = false; else if (d < 0.9 || (f.rest && d < 3)) f.rest = true; else { f.rest = false; const v = hypot(vx, vz); if (v < 0.9) { vx *= 0.9 / v; vz *= 0.9 / v; } }
      }
      f.wait = going && !f.rest && h.speed < 0.35 ? (f.wait ?? 0) + dt : 0; if (f.wait > 1.4) { f.wait = 0; f.push = 1.2; } // stalled behind another: walk on
      f.push = max(0, (f.push ?? 0) - dt); if (f.push > 0 && !(f.shoo > 0)) { vx = vx * 0.5 + sin(h.heading) * 1.6; vz = vz * 0.5 + cos(h.heading) * 1.6; }
      const block = f.shoo > 0, shoo = block || f.push > 0; if (block) { f.shoo -= dt; f.rest = false; const a = h.heading, d = hypot(h.x - lead.x, h.z - lead.z) || 1; vx = sin(a) * 2 + ((h.x - lead.x) / d) * 0.8; vz = cos(a) * 2 + ((h.z - lead.z) / d) * 0.8; }
      let crowd = 0, turnOut = false, clear = 1, left = 1, right = 1; const sn = sin(h.heading), cs = cos(h.heading);
      for (const o of all) {
        if (o === h || abs(o.x - h.x) + abs(o.z - h.z) > 9) continue;
        const now = gap(h, o), free = ahead(h, o, now); clear = min(clear, shoo && o !== lead ? max(0.4, free) : free); // nose towards a neighbour: wait for it
        if (now < 1.5) { const k = clamp((now - 0.8) / 0.7, 0, 1); if (dir.x * cs - dir.z * sn > 0) right = min(right, k); else left = min(left, k); } // and do not swing into one alongside
        const g = min(gap(h, o, 0.45), now); if (g > ROOM) continue;
        const w = 1 - g / ROOM, push = w * (1.6 + 0.12 * h.speed); vx += dir.x * push; vz += dir.z * push; crowd = max(crowd, w);
      }
      if (abs(lead.turn) > 0.15 && lead.speed > 0.3) for (const [x, z] of path) { // clear the way when it turns
        const dx = h.x - x, dz = h.z - z, d = hypot(dx, dz); if (d > 2.3) continue;
        const w = (1 - d / 2.3) * 0.9; vx += (dx / (d + 0.01)) * w; vz += (dz / (d + 0.01)) * w; turnOut = true;
      }
      const v = hypot(vx, vz);
      if (f.rest && lead.speed < 0.2 && crowd < 0.45) { h.speedTarget = 0; h.steer = 0; continue; }
      const off = v > 0.35 ? turnTo(atan2(vx, vz) - h.heading) : turnTo(lead.heading - h.heading) * 0.5;
      const s = clamp(near * lead.steer + off * 1.7 + around(h, trees), -1, 1); h.steer = s * (s > 0 ? left : right); // turn with the ridden horse, not after it
      h.speedTarget = clamp(v * max(shoo || turnOut ? 0.6 : crowd > 0.3 ? 0 : 0.35, cos(off)) * clear, 0, 15.6);
    }
  }

  // The ridden horse waits for a neighbour to give way rather than turning or walking through it.
  mind(lead, steer) {
    this.clear = 1;
    for (const f of this.list) {
      const h = f.h; if (abs(h.x - lead.x) + abs(h.z - lead.z) > 9) continue;
      const free = ahead(lead, h, gap(lead, h)); this.clear = min(this.clear, free); if (free < 0.9) f.shoo = 0.8; // in the way: move along
      const g = min(gap(lead, h), gap(lead, h, 0.4)), side = dir.x * cos(lead.heading) - dir.z * sin(lead.heading); // which way is clear
      if (g < 1.5 && side * steer < 0) steer *= clamp((g - 0.75) / 0.75, 0, 1);
    }
    return steer;
  }

  // Horses that have come too close step sideways out of each other's way. The ridden horse has right of way.
  part(lead, dt) {
    const L = this.list;
    for (let i = 0; i < L.length; i++) for (let j = -1; j < i; j++) {
      const a = L[i].h, b = j < 0 ? lead : L[j].h; if (abs(a.x - b.x) + abs(a.z - b.z) > 6) continue;
      const g = gap(a, b); if (g >= TOUCH) continue;
      const x = dir.x, z = dir.z, k = j < 0 ? 1 : 0.5, step = (h, k) => { const s = min((TOUCH - g) * 5, 0.25 + 0.3 * h.speed + (g < 0.65 ? 0.7 : 0), 1.8) * k * dt; h.x += x * s; h.z += z * s; h.aside = 0.3; }; // no faster than its feet can follow
      step(a, k); if (j >= 0) step(b, -k);
    }
  }
}
