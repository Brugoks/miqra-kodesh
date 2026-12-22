// The donkey cannot be looked at in CI, so these tests hold what makes it a
// believable animal rather than a toy: feet on the ground, a rider's seat on the
// real back, every part actually joined to the next (not hovering beside it),
// faces wound outward, the markings facing up, and a head carried where a
// donkey carries it. They measure the same instance matrices the renderer draws.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createHerd, SPECIES } from './sceneAnimals';
import {
  DONKEY, DONKEY_BACK, DONKEY_NOSEBAND, DONKEY_TAIL_ROOT, barrelSurface, donkeyBack, donkeyGeometry,
} from './sceneDonkey';

const part = (herd, name) => herd.meshes.find((m) => m.name.endsWith(`-donkey-${name}`));
const make = (animals, quality = 'high') => createHerd(THREE, { animals, quality });
const stand = (extra = {}) => ({ species: 'donkey', pose: 'stand', x: 0, z: 0, facing: 0, phase: 0.4, ...extra });

// A mesh's vertices in world space, for one instance.
function worldVertices(mesh, instance = 0) {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(instance, m);
  const position = mesh.geometry.attributes.position;
  return Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m));
}
const at = (mesh, instance, local) => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(instance, m);
  return new THREE.Vector3(...local).applyMatrix4(m);
};

// Is a point inside a closed mesh? Rays down three skew directions, counting
// crossings; the majority wins so one grazing an edge cannot decide it.
const rays = [[0.9, 0.31, 0.27], [-0.35, 0.88, 0.32], [0.3, -0.4, 0.86]].map((d) => new THREE.Vector3(...d).normalize());
function inside(mesh, instance, point) {
  // Cast against just this instance: a one-instance copy sharing the geometry.
  const single = new THREE.InstancedMesh(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 1);
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(instance, m);
  single.setMatrixAt(0, m);
  single.updateMatrixWorld(true);
  let votes = 0;
  for (const direction of rays) {
    const hits = new THREE.Raycaster(point, direction, 0, 50).intersectObject(single, false);
    votes += hits.length % 2 === 1 ? 1 : 0;
  }
  return votes >= 2;
}

// Signed volume of a closed triangle mesh: positive when the faces point out.
function volume(geometry) {
  const p = geometry.attributes.position;
  const index = geometry.index;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    c.fromBufferAttribute(p, index.getX(i + 2));
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return v;
}

describe('the donkey\'s geometry', () => {
  for (const quality of ['low', 'balanced', 'high']) {
    it(`is finite, coloured, lit and wound outward at ${quality}`, () => {
      const parts = donkeyGeometry(THREE, quality);
      for (const [name, g] of Object.entries(parts)) {
        const p = g.attributes.position;
        expect(p.count, name).toBeGreaterThan(20);
        expect(g.attributes.color?.count, `${name} colours`).toBe(p.count);
        for (const attribute of ['position', 'color', 'normal']) {
          expect(Array.from(g.attributes[attribute].array).every(Number.isFinite), `${name} ${attribute}`).toBe(true);
        }
        // Outward winding: a closed skin has positive signed volume.
        expect(volume(g), `${name} is inside out`).toBeGreaterThan(0);
        g.dispose();
      }
    });
  }

  it('has the markings of a donkey: a pale belly and muzzle, a dark stripe, ear tips and hooves', () => {
    const parts = donkeyGeometry(THREE, 'high');
    const tint = (g, i) => g.attributes.color.getX(i);
    const barrel = parts.barrel;
    const p = barrel.attributes.position;
    let belly = 0;
    let bellyN = 0;
    let flank = 0;
    let flankN = 0;
    const stripe = [];
    for (let i = 0; i < p.count; i += 1) {
      if (p.getY(i) < -0.3) { belly += tint(barrel, i); bellyN += 1; }
      if (Math.abs(p.getY(i)) < 0.08 && Math.abs(p.getX(i)) > 0.3) { flank += tint(barrel, i); flankN += 1; }
      // The dorsal stripe: dark ribbon vertices along the spine.
      if (p.getY(i) > 0.3 && Math.abs(p.getX(i)) < 0.05 && tint(barrel, i) < 0.45) stripe.push(p.getZ(i));
    }
    expect(belly / bellyN).toBeGreaterThan((flank / flankN) * 1.3);
    expect(stripe.length).toBeGreaterThan(20);
    // Running from the rump to the shoulders, not a dash in the middle.
    expect(Math.min(...stripe)).toBeLessThan(-0.35);
    expect(Math.max(...stripe)).toBeGreaterThan(0.3);

    const head = parts.head;
    let muzzle = 0;
    let muzzleN = 0;
    let brow = 0;
    let browN = 0;
    for (let i = 0; i < head.attributes.position.count; i += 1) {
      const z = head.attributes.position.getZ(i);
      if (z > 0.38 && z < 0.47) { muzzle += tint(head, i); muzzleN += 1; }
      if (z > -0.02 && z < 0.1 && head.attributes.position.getY(i) > 0) { brow += tint(head, i); browN += 1; }
    }
    expect(muzzle / muzzleN).toBeGreaterThan((brow / browN) * 1.8);

    const ear = parts.ear;
    const tip = Math.min(...Array.from({ length: ear.attributes.position.count }, (_, i) => (ear.attributes.position.getY(i) > 0.24 ? tint(ear, i) : 9)));
    expect(tip).toBeLessThan(0.5);
    const leg = parts.leg;
    const hoof = Math.min(...Array.from({ length: leg.attributes.position.count }, (_, i) => (leg.attributes.position.getY(i) < -0.97 ? tint(leg, i) : 9)));
    expect(hoof).toBeLessThan(0.45);
  });

  it('keeps the back level at the saddle and the stripe and cross facing up, not into the body', () => {
    const { barrel } = donkeyGeometry(THREE, 'high');
    const p = barrel.attributes.position;
    const n = barrel.attributes.normal;
    let facing = 0;
    let total = 0;
    for (let i = 0; i < p.count; i += 1) {
      if (p.getY(i) > 0.46 && Math.abs(p.getX(i)) < 0.04 && Math.abs(p.getZ(i)) < 0.3) { total += 1; if (n.getY(i) > 0.6) facing += 1; }
    }
    expect(total).toBeGreaterThan(10);
    expect(facing / total).toBeGreaterThan(0.9);
    // Level through the seat, and nothing along the back stands higher than the
    // seat does, so a rider's hips (posed to DONKEY_BACK) never sink into a hump.
    const top = (s) => barrelSurface(s, Math.PI / 2)[1];
    expect(top(0)).toBeCloseTo(0.5, 2);
    for (let s = -0.1; s <= 0.15; s += 0.05) expect(Math.abs(top(s) - 0.5), `s=${s.toFixed(2)}`).toBeLessThan(0.015);
    for (let s = -0.5; s <= 0.5; s += 0.02) expect(top(s), `s=${s.toFixed(2)}`).toBeLessThanOrEqual(0.5 + 0.015);
  });
});

describe('a standing donkey', () => {
  const herd = make([stand()]);
  const [bw, bh, bl] = DONKEY.body;

  it('has its feet on the ground, not 16 cm above it', () => {
    const lows = [0, 1, 2, 3].map((l) => Math.min(...worldVertices(part(herd, 'legs'), l).map((v) => v.y)));
    for (const low of lows) expect(Math.abs(low)).toBeLessThan(0.01);
  });

  it('carries a rider on its real back: the seat is the topline at the saddle', () => {
    const top = Math.max(...worldVertices(part(herd, 'bodies')).filter((v) => Math.abs(v.z) < 0.15 && Math.abs(v.x) < 0.1).map((v) => v.y));
    expect(top).toBeCloseTo(DONKEY_BACK, 1);
    expect(Math.abs(top - DONKEY_BACK)).toBeLessThan(0.015);
    expect(donkeyBack(2)).toBe(DONKEY_BACK * 2);
  });

  it('stands about as high as a donkey, with a donkey\'s long ears and a head as long as a forearm\'s reach', () => {
    const withers = Math.max(...worldVertices(part(herd, 'bodies')).map((v) => v.y));
    expect(withers).toBeGreaterThan(1.0);
    expect(withers).toBeLessThan(1.2);
    const ears = worldVertices(part(herd, 'ears'), 0);
    const earHeight = Math.max(...ears.map((v) => v.y)) - Math.min(...ears.map((v) => v.y));
    expect(earHeight).toBeGreaterThan(0.2);
    const head = worldVertices(part(herd, 'heads'));
    expect(Math.max(...head.map((v) => v.z)) - Math.min(...head.map((v) => v.z))).toBeGreaterThan(0.3);
  });

  it('joins neck to chest, head to neck, ears to skull, legs to barrel and tail to croup', () => {
    const bodies = part(herd, 'bodies');
    const necks = part(herd, 'necks');
    const heads = part(herd, 'heads');
    // The neck's root is buried in the chest, its tip in the back of the head.
    expect(inside(bodies, 0, at(necks, 0, [0, -0.02, 0])), 'neck root in the chest').toBe(true);
    expect(inside(heads, 0, at(necks, 0, [0, DONKEY.neckLength + 0.02, 0.02])), 'neck tip in the head').toBe(true);
    for (let e = 0; e < 2; e += 1) {
      expect(inside(heads, 0, at(part(herd, 'ears'), e, [0, 0.004, 0])), `ear ${e} base in the skull`).toBe(true);
    }
    for (let l = 0; l < 4; l += 1) {
      expect(inside(bodies, 0, at(part(herd, 'legs'), l, [0, -0.04, 0])), `leg ${l} top in the barrel`).toBe(true);
    }
    expect(inside(bodies, 0, at(part(herd, 'tails'), 0, [0, 0.002, 0])), 'tail root in the croup').toBe(true);
    // And the tail's root is on the croup's skin, not floating a hand above it.
    const skin = barrelSurface(-0.43, Math.PI / 2);
    expect(Math.abs(DONKEY_TAIL_ROOT[1] - skin[1] * bh)).toBeLessThan(0.03);
    expect(DONKEY_TAIL_ROOT[2]).toBeCloseTo(skin[2] * bl, 2);
    expect(bw).toBeGreaterThan(0);
  });

  it('holds its head above the back and well ahead of the chest, muzzle below the poll', () => {
    const heads = part(herd, 'heads');
    const poll = at(heads, 0, [0, 0, 0]);
    const muzzle = at(heads, 0, [0, -0.064, 0.515]);
    const chest = Math.max(...worldVertices(part(herd, 'bodies')).map((v) => v.z));
    expect(poll.y).toBeGreaterThan(DONKEY_BACK + 0.1);
    expect(muzzle.z).toBeGreaterThan(chest + 0.2);
    expect(muzzle.y).toBeLessThan(poll.y - 0.15);
    expect(muzzle.y).toBeGreaterThan(0.6);
    // The halter hangs on the muzzle, ahead of the poll.
    expect(at(heads, 0, DONKEY_NOSEBAND).z).toBeGreaterThan(poll.z + 0.2);
  });

  it('keeps its ears up: near vertical in the world, not pointing at the ground ahead', () => {
    const ears = part(herd, 'ears');
    for (let e = 0; e < 2; e += 1) {
      const base = at(ears, e, [0, 0, 0]);
      const tip = at(ears, e, [0, 0.26, 0]);
      const lean = Math.atan2(tip.z - base.z, tip.y - base.y);
      expect(tip.y - base.y, `ear ${e} rises`).toBeGreaterThan(0.2);
      expect(Math.abs(lean), `ear ${e} lean`).toBeLessThan(0.5);
      // Splayed a little, left and right.
      expect(Math.abs(tip.x - base.x), `ear ${e} splay`).toBeGreaterThan(0.03);
    }
  });
});

describe('moving donkeys', () => {
  it('reach the ground to graze, with the muzzle ahead of the forefeet', () => {
    const herd = make([stand({ pose: 'graze' })]);
    herd.update(3);
    const heads = part(herd, 'heads');
    const muzzle = at(heads, 0, [0, -0.064, 0.515]);
    expect(muzzle.y).toBeLessThan(0.2);
    const forefeet = Math.max(...worldVertices(part(herd, 'legs'), 1).map((v) => v.z));
    expect(muzzle.z).toBeGreaterThan(forefeet);
    // Neck and head still joined while the head is down.
    expect(inside(heads, 0, at(part(herd, 'necks'), 0, [0, DONKEY.neckLength + 0.02, 0.02]))).toBe(true);
  });

  it('keeps feet on the ground and every matrix finite while walking, lying and on a slope', () => {
    const herd = createHerd(THREE, {
      animals: [
        stand({ route: [[0, 0], [12, 0]], speed: 1 }),
        stand({ x: 4, pose: 'lie' }),
        stand({ x: 8, pitch: 0.15, scale: 1.13, panniers: true }),
        stand({ x: 12, wander: { cx: 12, cz: 0, r: 1.5, speed: 0.2 }, pose: 'graze' }),
      ],
    });
    const m = new THREE.Matrix4();
    for (let t = 0; t < 40; t += 1.7) {
      herd.update(t);
      for (const mesh of herd.meshes) {
        for (let i = 0; i < mesh.count; i += 1) {
          mesh.getMatrixAt(i, m);
          expect(m.elements.every(Number.isFinite), `${mesh.name} ${i} at ${t}`).toBe(true);
        }
      }
    }
    // The walker, mid-stride, has a foot down.
    herd.update(6);
    const lows = [0, 1, 2, 3].map((l) => Math.min(...worldVertices(part(herd, 'legs'), l).map((v) => v.y)));
    expect(Math.min(...lows)).toBeGreaterThan(-0.12);
    expect(Math.min(...lows.map(Math.abs))).toBeLessThan(0.03);
  });

  it('is deterministic', () => {
    const animals = () => [stand({ phase: 1 }), stand({ x: 3, pose: 'graze', phase: 2 })];
    const a = make(animals());
    const b = make(animals());
    a.update(7.3);
    b.update(7.3);
    a.meshes.forEach((mesh, k) => expect(Array.from(mesh.instanceMatrix.array)).toEqual(Array.from(b.meshes[k].instanceMatrix.array)));
  });
});

describe('a herd with donkeys in it', () => {
  it('carries panniers only on the donkeys that are loaded', () => {
    const herd = make([stand({ panniers: true }), stand({ x: 3 })]);
    const panniers = part(herd, 'panniers');
    expect(panniers).toBeTruthy();
    const m = new THREE.Matrix4();
    panniers.getMatrixAt(0, m);
    expect(m.elements[0]).not.toBe(0);
    panniers.getMatrixAt(2, m);
    expect(m.elements[0]).toBe(0);
    expect(part(make([stand()]), 'panniers')).toBeUndefined();
  });

  it('leaves the other species as they were: same coats, same phases, same order', () => {
    const goat = (x) => ({ species: 'goat', pose: 'graze', x, z: 0, phase: 0 });
    const mixed = createHerd(THREE, { animals: [goat(0), stand({ x: 3 }), goat(6), { species: 'dog', pose: 'stand', x: 9, z: 0 }] });
    const flock = createHerd(THREE, { animals: [goat(0), goat(6)] });
    expect(mixed.count).toBe(4);
    // The stock meshes come first, so meshes[0] is still the flock's bodies.
    expect(mixed.meshes[0].name).toBe('herd-bodies');
    // A goat's coat comes from its place in the list the caller wrote, donkey or not.
    const colour = (h, i) => Array.from(h.meshes[0].instanceColor.array.slice(i * 3, i * 3 + 3));
    const expected = new THREE.Color(SPECIES.goat.colours[2 % SPECIES.goat.colours.length]);
    expect(colour(mixed, 1)).toEqual([expected.r, expected.g, expected.b].map((v) => Math.fround(v)));
    expect(colour(flock, 1)).not.toEqual(colour(mixed, 1));
    expect(mixed.positionOf(1, 0)).toMatchObject({ x: 3, z: 0 });
    mixed.update(5);
    const m = new THREE.Matrix4();
    mixed.meshes[0].getMatrixAt(1, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(6, 5);
  });

  it('disposes every geometry and leaves the scene', () => {
    const parent = new THREE.Group();
    const herd = make([stand(), stand({ x: 3 })]);
    parent.add(herd.group);
    const disposed = [];
    for (const mesh of herd.meshes) mesh.geometry.addEventListener('dispose', () => disposed.push(mesh.name));
    herd.dispose();
    expect(disposed.length).toBe(herd.meshes.length);
    expect(herd.group.parent).toBeNull();
  });
});
