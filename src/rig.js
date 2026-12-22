// Rest-pose skeleton, shared by the sculpting step and the running app.
// Units are metres. +Z is forward, +Y is up, +X is the horse's left.
export const HEAD_ANGLE = (50 * Math.PI) / 180;
export const HEAD_ORIGIN = [0, 2.045, 1.155];
const cH = Math.cos(HEAD_ANGLE), sH = Math.sin(HEAD_ANGLE);
// Head-local (x, u along the face from poll to nose, v dorsal) to world.
export const H = (x, u, v) => [
  x,
  HEAD_ORIGIN[1] - sH * u + cH * v,
  HEAD_ORIGIN[2] + cH * u + sH * v,
];
// The back is drawn slightly long and then shortened here, so hindquarter coordinates stay readable.
export const WZ = (z) => (z < -0.4 ? z + 0.065 : z > 0.2 ? z : z + (0.065 * (0.2 - z)) / 0.6);
export const EYE = { c: H(0.0765, 0.2, -0.05), r: 0.0235 };

export const J = {
  torso: [0, 1.25, 0.15],
  lumbar: [0, 1.46, -0.12],
  pelvis: [0, 1.45, -0.42],
  neck1: [0, 1.3, 0.64],
  neck2: [0, 1.42, 0.765],
  neck3: [0, 1.55, 0.865],
  neck4: [0, 1.68, 0.955],
  neck5: [0, 1.8, 1.04],
  head: [0, 1.925, 1.13],
  tail1: [0, 1.4, -0.78],
  tail2: [0, 1.36, -0.86],
  tail3: [0, 1.28, -0.915],
  tail4: [0, 1.19, -0.94],
  tail5: [0, 1.1, -0.95],
  tail6: [0, 1.02, -0.955],
  earL: [0.045, 2.035, 1.17],
  scapulaL: [0.085, 1.47, 0.4],
  humerusL: [0.15, 1.13, 0.725],
  radiusL: [0.158, 0.925, 0.475],
  cannonFL: [0.145, 0.505, 0.462],
  pasternFL: [0.143, 0.222, 0.46],
  hoofFL: [0.143, 0.083, 0.542],
  femurL: [0.115, 1.235, -0.615],
  tibiaL: [0.165, 0.955, -0.425],
  cannonHL: [0.137, 0.61, -0.7],
  pasternHL: [0.135, 0.235, -0.727],
  hoofHL: [0.135, 0.083, -0.655],
};

for (const k in J) J[k][2] = WZ(J[k][2]);

export const BONES = [
  'torso', 'lumbar', 'pelvis',
  'neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'head',
  'tail1', 'tail2', 'tail3', 'tail4', 'tail5', 'tail6',
  'earL', 'earR',
  'scapulaL', 'humerusL', 'radiusL', 'cannonFL', 'pasternFL', 'hoofFL',
  'scapulaR', 'humerusR', 'radiusR', 'cannonFR', 'pasternFR', 'hoofFR',
  'femurL', 'tibiaL', 'cannonHL', 'pasternHL', 'hoofHL',
  'femurR', 'tibiaR', 'cannonHR', 'pasternHR', 'hoofHR',
];
export const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
for (const b of BONES) {
  if (!J[b] && b.endsWith('R')) {
    const p = J[b.slice(0, -1) + 'L'];
    J[b] = [-p[0], p[1], p[2]];
  }
}
