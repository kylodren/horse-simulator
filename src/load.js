import * as THREE from 'three';
const T = { Int16Array, Uint16Array, Int8Array, Uint8Array, Uint32Array };
export async function loadHorse(name = 'horse', onProgress) {
  const base = new URL(/* @vite-ignore */ `data/${name}`, document.baseURI).href;
  const head = await (await fetch(base + '.json')).json();
  const res = await fetch(base + '.bin');
  if (!res.ok) throw new Error(`Could not load the horse mesh (${res.status})`);
  const total = Object.values(head.buffers).reduce((m, b) => Math.max(m, b.offset + b.length * T[b.type].BYTES_PER_ELEMENT), 0);
  const buf = new Uint8Array(total + 8);
  let o = 0, got = 0;
  const count = new TransformStream({ transform(c, out) { got += c.length; onProgress?.(Math.min(1, got / head.packed), Math.min(got, head.packed), head.packed); out.enqueue(c); } });
  const rd = res.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip')).getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; buf.set(value.subarray(0, Math.max(0, buf.length - o)), o); o += value.length; }
  if (o < total) throw new Error('The horse mesh arrived incomplete');
  const get = (k) => { const b = head.buffers[k]; return new T[b.type](buf.buffer, b.offset, b.length); };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(get('position'), 4, true));
  g.setAttribute('normal', new THREE.BufferAttribute(get('normal'), 4, true));
  g.setAttribute('tangent', new THREE.BufferAttribute(get('tangent'), 4, true));
  const bones = get('bones'), weights = get('weights'), masks = get('masks');
  const ib = new THREE.InterleavedBuffer(bones, 8), iw = new THREE.InterleavedBuffer(weights, 8), im = new THREE.InterleavedBuffer(masks, 8);
  g.setAttribute('bA', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('bB', new THREE.InterleavedBufferAttribute(ib, 4, 4));
  g.setAttribute('wA', new THREE.InterleavedBufferAttribute(iw, 4, 0, true)); g.setAttribute('wB', new THREE.InterleavedBufferAttribute(iw, 4, 4, true));
  g.setAttribute('mA', new THREE.InterleavedBufferAttribute(im, 4, 0, true)); g.setAttribute('mB', new THREE.InterleavedBufferAttribute(im, 4, 4, true));
  g.setIndex(new THREE.BufferAttribute(get('index'), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0.2), 3);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, -0.1, -1.6), new THREE.Vector3(1, 2.5, 2));
  return { geometry: g, head, collide: { ...head.collide, data: get('collide') }, bones, weights, raw: { position: get('position'), normal: get('normal'), tangent: get('tangent'), masks } };
}
