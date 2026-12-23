// One horse you can see: body, eyes, mane and tail, coat and skeleton, all drawn from the movement of one Horse.
import * as THREE from 'three';
import { BI } from './rig.js';
import { Pose, makeBody, makeEyes, makeCoat, COATS } from './skin.js';
import { Hair } from './hair.js';
import { makeSkeleton } from './skeleton.js';
import { lighter } from './lod.js';
import { Outfit } from './outfit.js';
import { makeTeeth } from './teeth.js';

// Work out the lighter meshes while loading, so adding a horse later does not make the picture stutter.
export function prepare(body) { body.light = [body.geometry, lighter(body.geometry, body.raw, 0.011), lighter(body.geometry, body.raw, 0.02)]; }

export class Actor {
  // `like`: another horse to share hair and meshes with.
  constructor(body, like) {
    this.body = body; this.pose = new Pose(); this.coat = makeCoat(); this.mesh = makeBody(body.geometry, this.pose, this.coat); this.eyes = makeEyes(this.pose); this.teeth = makeTeeth();
    this.hair = new Hair(body, this.pose, like?.hair); this.follows = !!like; this.bones = false; this.skeleton = null; this.dressed = false; this.outfit = null; this.tier = 0; this.strands = 1; this.id = '';
    this.group = new THREE.Group(); this.group.add(this.mesh, this.eyes, this.teeth, this.hair.group);
  }
  setCoat(id, marks) { this.id = id; const c = this.coat.set(id, marks); this.hair.setStyle(c.mane); return COATS[id]; }
  setBones(on) {
    if (on && !this.skeleton) { this.skeleton = makeSkeleton(); this.group.add(this.skeleton.group); }
    this.bones = on; if (this.skeleton) this.skeleton.group.visible = on;
    const m = this.mesh.material; this.coat.u.uGhost.value = on ? 1 : 0; m.transparent = on; m.depthWrite = !on; m.needsUpdate = true; this.mesh.renderOrder = on ? 3 : 0;
    this.hair.u.uFade.value = on ? 0.06 : 1; this.eyes.visible = !on; if (this.outfit) this.outfit.cloth.visible = !on; // the rug would cover the bones
  }
  setOutfit(on) { // the ridden horse is Santa, the others are the reindeer
    if (on && !this.outfit) { this.outfit = new Outfit(this.body, this.pose, this.follows ? 'antlers' : 'hat'); this.outfit.detail(this.tier); this.outfit.cloth.visible = !this.bones; this.group.add(this.outfit.group); }
    this.dressed = on; if (this.outfit) { this.outfit.group.visible = on; this.outfit.last = null; }
  }
  move(dt, h, wind, hairToo = true) { this.pose.update(h); this.eyes.userData.update(h, BI); this.teeth.userData.update(h); if (hairToo) this.hair.update(dt, h, wind); if (this.dressed) this.outfit.update(dt, h, wind); }
  // Choose how much detail to draw from how far away the camera is.
  detail(dist, quality) {
    const near = this.follows ? 4.6 : 10, far = this.follows ? 13 : 20, pad = 0.5;
    let t = this.tier; if (dist > (t > 0 ? near - pad : near)) t = dist > (t > 1 ? far - pad : far) ? 2 : 1; else t = 0;
    if (t !== this.tier || !this.set) { this.tier = t; this.set = true; this.mesh.geometry = this.body.light[t]; this.outfit?.detail(t); }
    this.hair.density(quality * [1, 0.55, 0.3][t]);
  }
}
