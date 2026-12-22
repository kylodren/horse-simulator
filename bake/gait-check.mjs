import { Horse, GAITS } from '../src/locomotion.js';
import { BI, J } from '../src/rig.js';
import { Vector3 } from 'three';
const hill = process.argv[2] === 'hill' ? (x, z) => 0.6 * Math.sin(x * 0.11) + 0.9 * Math.sin(z * 0.07) : () => 0;
const deg = (r) => (r * 57.2958).toFixed(0);
for (let g = 0; g <= 4; g++) {
  const h = new Horse(hill); h.gaitTarget = g;
  for (let i = 0; i < 60 * 14; i++) { if (g === 0 && i < 300) h.gaitTarget = 2; else h.gaitTarget = g; h.steer = i > 700 ? 0.5 : 0; h.update(1 / 60); }
  h.steer = 0; for (let i = 0; i < 120; i++) h.update(1 / 60);
  const s = { slip: 0, gap: 0, low: 1, clamp: 0, kF: [9, -9], sH: [9, -9], pas: [9, -9], y: [9, -9], pit: [9, -9], nk: [9, -9], jump: 0, neckY: [9, -9], jig: 0, lift: [0, 0] };
  const mm = (a, x) => { a[0] = Math.min(a[0], x); a[1] = Math.max(a[1], x); };
  const last = h.p.map((p) => p.clone()); const lq = h.q.map((q) => q.clone()); let rot = 0, rb = 0;
  const pat = [[], [], [], []];
  for (let i = 0; i < 240; i++) {
    const vx = h.x, vz = h.z; h.update(1 / 120);
    for (const l of h.legs) {
      pat[l.i].push(l.swing ? '.' : '#');
      if (!l.swing) { s.gap = Math.max(s.gap, l.fetNow.distanceTo(l.fet)); }
      s.clamp = Math.max(s.clamp, l.clampErr); { const k = (l.hind ? 'H' : 'F') + (l.swing ? 'sw' + (l.u * 4 | 0) : 'st' + (Math.min(.999, l.p / l.beta) * 4 | 0)); (s.where ??= {})[k] = Math.max(s.where[k] ?? 0, Math.round(l.clampErr * 1000)); }
      const hb = (l.hind ? 'hoofH' : 'hoofF') + l.s, r = J[hb];
      for (const [y, z] of [[0, l.hind ? -0.473 - r[2] : 0.655 - r[2]], [0, l.hind ? -0.605 - r[2] : 0.518 - r[2]]]) {
        const w = new Vector3(0, y - r[1], z).applyQuaternion(h.q[BI[hb]]).add(h.p[BI[hb]]); const c = w.y - hill(w.x, w.z); s.low = Math.min(s.low, c); s.lift[l.hind ? 0 : 1] = Math.max(s.lift[l.hind ? 0 : 1], c);
      }
      mm(l.hind ? s.sH : s.kF, l.flex); mm(s.pas, l.pas); s.jig = Math.max(s.jig, l.jig.length());
    }
    mm(s.y, h.heave); mm(s.pit, h.pitch); mm(s.nk, h.neckS.x);
    h.p.forEach((p, k) => { const d = p.distanceTo(last[k]); if (d > s.jump) { s.jump = d; } last[k].copy(p); });
    h.q.forEach((q, k) => { const a = 2 * Math.acos(Math.min(1, Math.abs(q.dot(lq[k])))); if (a > rot) { rot = a; rb = k; } lq[k].copy(q); });
  }
  console.log(`${GAITS[g].name.padEnd(7)} v=${h.speed.toFixed(1)} f=${h.freq.toFixed(2)}Hz stanceGap=${(s.gap * 1000).toFixed(1)}mm lowest=${(s.low * 1000).toFixed(0)}mm overreach=${(s.clamp * 1000).toFixed(0)}mm carpus=${s.kF.map(deg)} stifle=${s.sH.map(deg)} pastern=${s.pas.map(deg)} heave=${s.y.map((q) => (q * 100).toFixed(1))}cm pitch=${s.pit.map(deg)} neck=${s.nk.map(deg)} toeLift=${s.lift.map((q) => (q * 100).toFixed(0))}cm maxMove=${(s.jump * 120).toFixed(1)}m/s maxSpin=${(rot * 57.3).toFixed(0)}deg/frame(${Object.keys(BI)[rb]}) jiggle=${(s.jig * 1000).toFixed(0)}mm\n      reach shortfall mm ${JSON.stringify(s.where)}`);
  if (g) ['LH', 'RH', 'LF', 'RF'].forEach((n, i) => console.log('   ', n, pat[i].slice(0, Math.round(120 / h.freq)).filter((_, k) => k % 2 === 0).join('')));
}
