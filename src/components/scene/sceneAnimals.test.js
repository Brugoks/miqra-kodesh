// Animals stand on the ground they are placed on. They did not: the stock rig put
// every goat, sheep and dog 7-14 cm in the air (the donkey 16), and the one scene
// that noticed worked around it with an offset of its own. These measure the
// lowest point of every drawn part, so the hover cannot come back unseen.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createHerd, SPECIES } from './sceneAnimals';

const SPECIES_NAMES = Object.keys(SPECIES);

function extent(herd, only = null) {
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let low = Infinity;
  let high = -Infinity;
  for (const mesh of herd.meshes) {
    if (only && !mesh.name.endsWith(only)) continue;
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < mesh.count; i += 1) {
      mesh.getMatrixAt(i, m);
      if (m.elements[0] === 0 && m.elements[5] === 0) continue; // a hidden instance
      for (let j = 0; j < p.count; j += 1) {
        const y = v.fromBufferAttribute(p, j).applyMatrix4(m).y;
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
    }
  }
  return { low, high };
}
const one = (species, extra = {}) => createHerd(THREE, { animals: [{ species, pose: 'stand', x: 0, z: 0, facing: 0.7, phase: 1, ...extra }] });

describe('animals on the ground', () => {
  it.each(SPECIES_NAMES)('a standing %s has its feet on the ground, not above it', (species) => {
    const herd = one(species);
    herd.update(0);
    expect(Math.abs(extent(herd).low)).toBeLessThan(0.01);
  });

  it.each(SPECIES_NAMES)('a grazing %s is on the ground and nothing of it goes through', (species) => {
    const herd = one(species, { pose: 'graze' });
    for (const t of [0, 2.2, 9.1]) {
      herd.update(t);
      expect(extent(herd).low, `at ${t}`).toBeGreaterThan(-0.015);
      expect(extent(herd).low, `at ${t}`).toBeLessThan(0.02);
    }
  });

  it.each(SPECIES_NAMES)('a lying %s rests its belly on the ground: not floating, not sunk, legs folded clear', (species) => {
    const herd = one(species, { pose: 'lie' });
    herd.update(3);
    const { low } = extent(herd);
    expect(low).toBeGreaterThan(-0.02);
    // The barrel is close to the ground whichever way up the species' legs fold.
    expect(extent(herd, 'bodies').low).toBeLessThan(0.08);
    expect(extent(herd, 'bodies').low).toBeGreaterThan(-0.02);
  });

  it.each(SPECIES_NAMES)('a walking %s never sinks a foot into the ground', (species) => {
    const herd = one(species, { route: [[0, 0], [20, 0]], speed: 1 });
    let lowest = Infinity;
    for (let t = 0; t < 30; t += 0.7) {
      herd.update(t);
      lowest = Math.min(lowest, extent(herd).low);
    }
    expect(lowest).toBeGreaterThan(-0.02);
  });

  it('keeps each species at a believable height, so a fix for the hover was not made by growing legs', () => {
    const back = (species) => {
      const herd = one(species);
      herd.update(0);
      return extent(herd, 'bodies').high;
    };
    expect(back('goat')).toBeGreaterThan(0.6);
    expect(back('goat')).toBeLessThan(0.85);
    expect(back('sheep')).toBeGreaterThan(0.6);
    expect(back('sheep')).toBeLessThan(0.85);
    expect(back('dog')).toBeGreaterThan(0.45);
    expect(back('dog')).toBeLessThan(0.65);
    expect(back('donkey')).toBeGreaterThan(1.0);
    expect(back('donkey')).toBeLessThan(1.2);
  });

  it('puts a herd on a hillside on the hillside', () => {
    const slope = (x) => x * 0.1;
    const herd = createHerd(THREE, {
      groundAt: slope,
      animals: SPECIES_NAMES.map((species, i) => ({ species, pose: 'stand', x: i * 10, z: 0, phase: i })),
    });
    herd.update(0);
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    herd.meshes.filter((mesh) => mesh.name.endsWith('legs')).forEach((mesh) => {
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < mesh.count; i += 1) {
        mesh.getMatrixAt(i, m);
        for (let j = 0; j < p.count; j += 1) {
          v.fromBufferAttribute(p, j).applyMatrix4(m);
          expect(v.y - slope(v.x), mesh.name).toBeGreaterThan(-0.05);
        }
      }
    });
  });
});
