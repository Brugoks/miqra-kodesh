// The donkey: the colt of Zechariah 9:9 and Mark 11, and the pack animal of every
// lane in every scene.
//
// sceneAnimals.js draws a goat or a sheep from a sphere, a few cylinders and
// flat colour, and at the distance a flock is seen from that is enough. A donkey
// is looked at from three metres with a man on its back, and it needs a neck, a
// real head, legs with joints, feet on the ground and the markings that make a
// donkey a donkey. So it gets its own anatomy here, and createHerd hands its
// donkeys to createDonkeys and leaves every other species alone.
//
// Every part is a lofted skin: rings of superellipse cross-section swept along an
// axis (`loft`), with a colour per vertex. The coat colour is the *instance*
// colour, so the vertex colours are relative tints — a belly 1.7 times the coat,
// a muzzle 2.4 times, an ear tip 0.4 times — and one white, vertex-coloured
// material serves every donkey whatever its coat. The dorsal stripe and the
// shoulder cross are ribbons laid on the barrel's own surface function, so they
// follow the back instead of sinking into it.
//
// Draws per herd: barrel, neck, head, ears, legs and tail (hooves, eyes, mane and
// tuft are tints and small blobs inside those), plus panniers if any donkey
// carries them. Poses are pure functions of time, as everywhere in the scenes.
//
// three.js is passed in, so the module stays importable in jsdom.

// --- proportions (metres, before an animal's own `scale`) ---------------------------

export const DONKEY = {
  // The barrel's [width, height, length].
  body: [0.46, 0.5, 1.08],
  // Height of the barrel's centre. Chosen so the feet stand on the ground:
  // stand + legTop - leg[0] = 0. (The first donkey floated 16 cm above it, and
  // the Jerusalem scene hid that with an offset of its own.)
  stand: 0.82,
  // Where a leg leaves the barrel, from the barrel's centre, and its length.
  legTop: -0.06,
  leg: [0.76, 0.05],
  // Where the neck leaves the chest, and how long it is.
  neckBase: [0, 0.05, 0.36],
  neckLength: 0.52,
  colours: [0x6e6254, 0x7d7060, 0x5f5549],
};

// Lying down, the forelegs fold forward and the hind legs back (radians), and
// every leg shortens by this fraction.
const LIE_FORE = 1.4;
const LIE_HIND = 1.2;
const LIE_SHORTEN = 0.2;
// Where the barrel's centre sits when the donkey lies: belly on the ground, but
// not so low that a folded hind leg (and its hoof, 4 cm across) goes through it.
const LYING = Math.max(
  DONKEY.body[1] * 0.48,
  -DONKEY.legTop + DONKEY.leg[0] * (1 - LIE_SHORTEN) * Math.cos(LIE_HIND) + 0.04 * Math.sin(LIE_HIND),
);

// The height of the back at the saddle — what a rider's hips are posed to.
export const DONKEY_BACK = DONKEY.stand + DONKEY.body[1] / 2;
export const donkeyBack = (scale = 1) => DONKEY_BACK * scale;
// Where a halter's noseband sits, in the head's own frame.
export const DONKEY_NOSEBAND = [0, -0.056, 0.4];

// --- small maths ---------------------------------------------------------------------

const TAU = Math.PI * 2;
const sgn = (x) => (x < 0 ? -1 : 1);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const grey = (k) => [k, k, k];
// A deterministic speckle in [-1, 1], so a coat is never one flat colour.
const speckle = (i, j) => {
  const v = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
};

// A monotone cubic through (x, y) keys: smooth, and never overshooting a key the
// way a spline through a hump can.
function curve(keys) {
  const n = keys.length;
  const xs = keys.map((k) => k[0]);
  const ys = keys.map((k) => k[1]);
  const d = [];
  for (let i = 0; i < n - 1; i += 1) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const s = 3 / Math.sqrt(h);
      m[i] = s * a * d[i];
      m[i + 1] = s * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i += 1;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// --- the skin builder ------------------------------------------------------------------

function createBuilder() {
  const positions = [];
  const colours = [];
  const indices = [];
  return {
    // Rings of {c, u, v, a, b, n} — a centre, two axes, two half-extents and a
    // superellipse exponent (2 is an ellipse, more is squarer) — joined into a
    // closed skin. `tint(t, phi, point)` gives each vertex its relative colour;
    // `push(t, phi)` lets a part push a vertex out along its own radius (a mane).
    loft(rings, { around, tint = null, push = null }) {
      const base = positions.length / 3;
      rings.forEach((ring, i) => {
        const t = rings.length > 1 ? i / (rings.length - 1) : 0;
        const e = 2 / (ring.n || 2);
        for (let j = 0; j < around; j += 1) {
          const phi = (j / around) * TAU;
          const cs = Math.cos(phi);
          const sn = Math.sin(phi);
          const lift = push ? 1 + push(t, phi, ring) : 1;
          const ex = sgn(cs) * Math.abs(cs) ** e * ring.a * lift;
          const ey = sgn(sn) * Math.abs(sn) ** e * ring.b * lift;
          const p = [
            ring.c[0] + ring.u[0] * ex + ring.v[0] * ey,
            ring.c[1] + ring.u[1] * ex + ring.v[1] * ey,
            ring.c[2] + ring.u[2] * ex + ring.v[2] * ey,
          ];
          positions.push(...p);
          colours.push(...(tint ? tint(t, phi, p, i, j) : [1, 1, 1]));
        }
      });
      // Wind the faces outward: rings advance along u x v, or against it.
      const first = rings[0];
      const last = rings[rings.length - 1];
      const forward = dot(cross(first.u, first.v), sub(last.c, first.c)) >= 0;
      for (let i = 0; i < rings.length - 1; i += 1) {
        for (let j = 0; j < around; j += 1) {
          const a = base + i * around + j;
          const b = base + i * around + ((j + 1) % around);
          const c = a + around;
          const d = b + around;
          if (forward) indices.push(a, b, c, b, d, c);
          else indices.push(a, c, b, b, c, d);
        }
      }
    },
    // A ribbon laid between two rows of points, wound to face `outward`.
    strip(rowA, rowB, tints, outward) {
      const base = positions.length / 3;
      rowA.forEach((p, i) => {
        positions.push(...p, ...rowB[i]);
        colours.push(...grey(tints[i]), ...grey(tints[i]));
      });
      const face = cross(sub(rowB[0], rowA[0]), sub(rowA[1], rowA[0]));
      const flip = dot(face, outward) < 0;
      for (let i = 0; i < rowA.length - 1; i += 1) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        if (flip) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
    },
    // A small ellipsoid: an eye, a nostril.
    blob(c, radii, tint, { rings = 4, around = 8 } = {}) {
      const skin = [];
      for (let i = 0; i <= rings; i += 1) {
        const t = -1 + (2 * i) / rings;
        const r = Math.sqrt(Math.max(0, 1 - t * t));
        skin.push({ c: [c[0], c[1], c[2] + t * radii[2]], u: [1, 0, 0], v: [0, 1, 0], a: radii[0] * r, b: radii[1] * r });
      }
      this.loft(skin, { around, tint: () => tint });
    },
    build(THREE) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return geometry;
    },
  };
}

// --- the barrel ---------------------------------------------------------------------------
//
// Authored in the unit box (x and y within +-0.5, z along the length) and scaled
// by DONKEY.body, as the old sphere was, so a rider's seat height is unchanged.
// Width, the topline and the underline are tables over the length `s`:
// the chest deepest just behind the elbows, the flank tucked up under the loin,
// the croup a touch above the back, and the topline level where a man sits.

const HALF_WIDTH = curve([[-0.5, 0.4], [-0.36, 0.47], [-0.18, 0.49], [0, 0.5], [0.18, 0.48], [0.34, 0.44], [0.5, 0.34]]);
const TOPLINE = curve([[-0.5, 0.38], [-0.38, 0.52], [-0.25, 0.52], [-0.1, 0.5], [0, 0.5], [0.12, 0.505], [0.26, 0.52], [0.4, 0.47], [0.5, 0.3]]);
const UNDERLINE = curve([[-0.5, -0.18], [-0.4, -0.34], [-0.26, -0.42], [-0.1, -0.49], [0.08, -0.535], [0.22, -0.54], [0.38, -0.49], [0.5, -0.25]]);
const BARREL_N = 2.2;
// How the ends close: round caps, not points.
const endCap = (s) => Math.sqrt(Math.max(0, 1 - Math.abs(2 * s) ** 3));

// A point on the barrel's skin in unit space: s along the length, phi round it
// (0 is the left flank, a quarter-turn is the spine), `lift` out along the normal.
export function barrelSurface(s, phi, lift = 0) {
  const at = (ss, pp) => {
    const e = endCap(ss);
    const w = HALF_WIDTH(ss) * e;
    const top = TOPLINE(ss);
    const bottom = UNDERLINE(ss);
    const centre = (top + bottom) / 2;
    const half = ((top - bottom) / 2) * e;
    const cs = Math.cos(pp);
    const sn = Math.sin(pp);
    const k = 2 / BARREL_N;
    return [w * sgn(cs) * Math.abs(cs) ** k, centre + half * sgn(sn) * Math.abs(sn) ** k, ss];
  };
  const p = at(s, phi);
  if (!lift) return p;
  const ds = 1e-3;
  const n = unit(cross(sub(at(s, phi + ds), p), sub(at(s + ds, phi), p)));
  return [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
}
const bodyPoint = (s, phi) => {
  const p = barrelSurface(s, phi);
  return [p[0] * DONKEY.body[0], p[1] * DONKEY.body[1], p[2] * DONKEY.body[2]];
};
// The tail leaves the croup: on the skin at the top of the rump, a hair inside it.
const croup = bodyPoint(-0.43, Math.PI / 2);
export const DONKEY_TAIL_ROOT = [0, croup[1] - 0.015, croup[2]];

function barrelGeometry(THREE, detail) {
  const around = [8, 12, 16][detail];
  const count = [11, 16, 22][detail];
  const b = createBuilder();
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    // Dense at both ends, where the skin turns fastest.
    const s = -0.5 * Math.cos((Math.PI * i) / (count - 1));
    const e = endCap(s);
    const top = TOPLINE(s);
    const bottom = UNDERLINE(s);
    rings.push({ c: [0, (top + bottom) / 2, s], u: [1, 0, 0], v: [0, 1, 0], a: HALF_WIDTH(s) * e, b: ((top - bottom) / 2) * e, n: BARREL_N });
  }
  b.loft(rings, {
    around,
    tint: (t, phi, p, i, j) => {
      // A pale belly, and a speckle of a few per cent so the coat is not a flat fill.
      const belly = smooth(0.05, 0.95, -Math.sin(phi));
      return grey(1 + 0.7 * belly + 0.05 * speckle(i, j));
    },
  });

  // The dorsal stripe, withers to croup, narrowing at the rump.
  const stripe = [];
  const stripeEdge = [];
  const stripeTint = [];
  const steps = detail === 0 ? 8 : 14;
  for (let k = 0; k <= steps; k += 1) {
    const s = lerp(-0.4, 0.34, k / steps);
    const half = 0.042 * smooth(-0.44, -0.3, s) * (1 - 0.5 * smooth(0.28, 0.36, s)) + 0.006;
    const e = endCap(s);
    const reach = HALF_WIDTH(s) * e;
    const top = TOPLINE(s);
    const bottom = UNDERLINE(s);
    const centre = (top + bottom) / 2;
    const rise = ((top - bottom) / 2) * e;
    // The skin's height at x = +-half, then a hair out of it.
    const y = centre + rise * (1 - (half / reach) ** BARREL_N) ** (1 / BARREL_N) + 0.012;
    stripe.push([-half, y, s]);
    stripeEdge.push([half, y, s]);
    stripeTint.push(0.4);
  }
  b.strip(stripe, stripeEdge, stripeTint, [0, 1, 0]);

  // The cross over the shoulders, fading as it runs down each flank.
  const pieces = detail === 0 ? 3 : 6;
  for (const side of [-1, 1]) {
    const near = [];
    const far = [];
    const tints = [];
    for (let k = 0; k <= pieces; k += 1) {
      const phi = Math.PI / 2 + side * 0.72 * (k / pieces);
      near.push(barrelSurface(0.19, phi, 0.012));
      far.push(barrelSurface(0.235, phi, 0.012));
      tints.push(lerp(0.4, 1, smooth(0.35, 1, k / pieces)));
    }
    b.strip(near, far, tints, [0, 1, 0]);
  }
  return b.build(THREE);
}

// --- the neck ---------------------------------------------------------------------------------
// In the neck's own frame: it grows along +y from the base, the throat on the +z
// side and the crest on -z, where the mane stands. It is long enough at both ends
// to sink into the chest and the head.

const NECK_A = curve([[0, 0.108], [0.35, 0.092], [0.7, 0.076], [1, 0.064]]);
const NECK_B = curve([[0, 0.17], [0.35, 0.135], [0.7, 0.108], [1, 0.092]]);
const NECK_SHIFT = curve([[0, 0], [0.5, 0], [1, 0.025]]);
const MANE = curve([[0, 0.02], [0.3, 0.06], [0.75, 0.06], [1, 0.035]]);

function neckGeometry(THREE, detail) {
  const around = [8, 12, 16][detail];
  const count = [4, 6, 9][detail];
  const b = createBuilder();
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    rings.push({
      c: [0, lerp(-0.06, DONKEY.neckLength + 0.04, t), NECK_SHIFT(t)],
      u: [1, 0, 0], v: [0, 0, 1], a: NECK_A(t), b: NECK_B(t), n: 2.2,
    });
  }
  const crest = (phi) => Math.max(0, -Math.sin(phi));
  b.loft(rings, {
    around,
    // The mane stands up out of the crest and tapers away to the poll.
    push: (t, phi, ring) => (MANE(t) / ring.b) * Math.exp(-(((phi - (3 * Math.PI) / 2) / 0.35) ** 2)),
    tint: (t, phi, p, i, j) => {
      const throat = smooth(0.3, 1, Math.sin(phi));
      const mane = smooth(0.8, 1, crest(phi));
      return grey(lerp(1 + 0.35 * throat + 0.04 * speckle(i, j), 0.38, mane));
    },
  });
  return b.build(THREE);
}

// --- the head -------------------------------------------------------------------------------------
// In the head's own frame: the poll at the origin, the face running along +z, a
// deep cheek tapering to a blunt muzzle — a wedge, not an egg. The eyes, nostrils
// and the pale muzzle are part of the same skin.

const HEAD_RINGS = [
  // z, centre y, half-width, half-height
  [-0.08, 0.0, 0.03, 0.045],
  [-0.05, 0.0, 0.066, 0.088],
  [0.0, -0.005, 0.08, 0.108],
  [0.07, -0.012, 0.086, 0.118],
  [0.15, -0.02, 0.078, 0.106],
  [0.24, -0.032, 0.064, 0.086],
  [0.33, -0.046, 0.054, 0.068],
  [0.4, -0.056, 0.054, 0.062],
  [0.45, -0.062, 0.056, 0.06],
  [0.485, -0.064, 0.05, 0.052],
  [0.505, -0.064, 0.034, 0.036],
  [0.515, -0.064, 0, 0],
];
export const HEAD_EYE = [0.074, 0.03, 0.13];

function headGeometry(THREE, detail) {
  const around = [8, 12, 16][detail];
  const b = createBuilder();
  b.loft(HEAD_RINGS.map(([z, y, a, h]) => ({ c: [0, y, z], u: [1, 0, 0], v: [0, 1, 0], a, b: h, n: 2.4 })), {
    around,
    tint: (t, phi, p) => {
      // The muzzle and chin are pale on a donkey; the forehead keeps the coat.
      const pale = smooth(0.27, 0.42, p[2]);
      return grey(1 + 1.4 * pale + 0.2 * smooth(0, 1, -Math.sin(phi)));
    },
  });
  const dark = grey(0.05);
  for (const side of [-1, 1]) {
    b.blob([side * HEAD_EYE[0], HEAD_EYE[1], HEAD_EYE[2]], [0.016, 0.019, 0.018], dark, { rings: detail === 0 ? 2 : 4, around: detail === 0 ? 6 : 8 });
    b.blob([side * 0.021, -0.05, 0.497], [0.012, 0.014, 0.012], grey(0.12), { rings: 2, around: 6 });
  }
  return b.build(THREE);
}

// --- ears -----------------------------------------------------------------------------------------------
// Long and leaf-shaped, standing up from the poll with a dark tip. Base at the
// origin, tip along +y.

const EAR_LENGTH = 0.26;
const EAR_A = curve([[0, 0.026], [0.15, 0.034], [0.4, 0.04], [0.7, 0.03], [0.9, 0.016], [1, 0.003]]);
const EAR_B = curve([[0, 0.016], [0.5, 0.011], [1, 0.005]]);

function earGeometry(THREE, detail) {
  const around = [6, 8, 8][detail];
  const count = [5, 7, 9][detail];
  const b = createBuilder();
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    rings.push({ c: [0, t * EAR_LENGTH, 0.012 * t * t], u: [1, 0, 0], v: [0, 0, 1], a: EAR_A(t), b: EAR_B(t) });
  }
  b.loft(rings, { around, tint: (t) => grey(lerp(1, 0.38, smooth(0.7, 0.97, t))) });
  return b.build(THREE);
}

// --- a leg -------------------------------------------------------------------------------------------------------
// Unit length down -y from the barrel (the rig scales it by the leg's length and
// by DONKEY.leg[1] across): a heavy forearm, the knee, a thin cannon, the
// fetlock, the pastern and a dark hoof with a flat sole.

const LEG_R = curve([
  [0, 0.07], [0.08, 0.068], [0.2, 0.058], [0.34, 0.047], [0.42, 0.047], [0.455, 0.056], [0.5, 0.04],
  [0.62, 0.033], [0.78, 0.034], [0.83, 0.043], [0.885, 0.031], [0.95, 0.036], [1, 0.04],
]);

function legGeometry(THREE, detail) {
  const around = [5, 7, 8][detail];
  const count = [9, 14, 20][detail];
  const b = createBuilder();
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const u = i / (count - 1);
    const r = LEG_R(u) / DONKEY.leg[1];
    // A hoof is longer than it is wide.
    rings.push({ c: [0, -u, 0], u: [1, 0, 0], v: [0, 0, 1], a: r, b: r * (1 + 0.18 * smooth(0.9, 0.98, u)) });
  }
  // The sole: the hoof's last ring, then a ring of nothing to close it.
  const sole = rings[rings.length - 1];
  rings.push({ ...sole, c: [0, -1, 0], a: 0, b: 0 });
  b.loft(rings, {
    around,
    tint: (t, phi, p) => {
      const u = -p[1];
      const upper = 1.12 - 0.3 * smooth(0.1, 0.55, u);
      return grey(lerp(upper, 0.3, smooth(0.9, 0.95, u)));
    },
  });
  return b.build(THREE);
}

// --- the tail ------------------------------------------------------------------------------------------------------
// A thin dock, then the tuft. Hangs from the origin down -y.

const TAIL_LENGTH = 0.62;
const TAIL_R = curve([[0, 0.03], [0.1, 0.024], [0.4, 0.016], [0.55, 0.014], [0.68, 0.024], [0.82, 0.034], [0.93, 0.026], [1, 0.004]]);

function tailGeometry(THREE, detail) {
  const around = [5, 6, 7][detail];
  const count = [6, 9, 12][detail];
  const b = createBuilder();
  const rings = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    rings.push({ c: [0, -t * TAIL_LENGTH, 0], u: [1, 0, 0], v: [0, 0, 1], a: TAIL_R(t), b: TAIL_R(t) });
  }
  b.loft(rings, { around, tint: (t) => grey(lerp(1, 0.45, smooth(0.6, 0.8, t))) });
  return b.build(THREE);
}

// All the parts at one level of detail (0 low, 1 balanced, 2 high).
export function donkeyGeometry(THREE, quality = 'high') {
  const detail = quality === 'low' ? 0 : quality === 'high' ? 2 : 1;
  return {
    barrel: barrelGeometry(THREE, detail),
    neck: neckGeometry(THREE, detail),
    head: headGeometry(THREE, detail),
    ear: earGeometry(THREE, detail),
    leg: legGeometry(THREE, detail),
    tail: tailGeometry(THREE, detail),
  };
}

// --- the herd of donkeys --------------------------------------------------------------------------------------------

// `stateAt(animal, t, id)` -> { where: {x, z, facing, gait}, pose, moving } is
// sceneAnimals' own idea of where an animal is and what it is doing, passed in so
// donkeys walk, wander and graze exactly as the other species do. `ids` are the
// animals' indices in the herd they were taken from.
export function createDonkeys(THREE, { animals, ids, quality = 'high', groundAt = null, name = 'herd', stateAt }) {
  const low = quality === 'low';
  const count = animals.length;
  const group = new THREE.Group();
  group.name = `${name}-donkeys`;

  const parts = donkeyGeometry(THREE, quality);
  const geometries = Object.values(parts);
  const coat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96 });
  const woven = new THREE.MeshStandardMaterial({ color: 0x8a6e48, roughness: 1 });
  const unitPannier = new THREE.BoxGeometry(1, 1, 1);
  geometries.push(unitPannier);

  const make = (geometry, material, n, part) => {
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.name = `${name}-donkey-${part}`;
    mesh.frustumCulled = false;
    if (!low) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  const bodies = make(parts.barrel, coat, count, 'bodies');
  const necks = make(parts.neck, coat, count, 'necks');
  const heads = make(parts.head, coat, count, 'heads');
  const ears = make(parts.ear, coat, count * 2, 'ears');
  const legs = make(parts.leg, coat, count * 4, 'legs');
  const tails = make(parts.tail, coat, count, 'tails');
  const hasPanniers = animals.some((a) => a.panniers);
  const panniers = hasPanniers ? make(unitPannier, woven, count * 2, 'panniers') : null;

  const colour = new THREE.Color();
  animals.forEach((animal, k) => {
    colour.setHex(animal.colour ?? DONKEY.colours[ids[k] % DONKEY.colours.length]);
    bodies.setColorAt(k, colour);
    necks.setColorAt(k, colour);
    heads.setColorAt(k, colour);
    tails.setColorAt(k, colour);
    for (let e = 0; e < 2; e += 1) ears.setColorAt(k * 2 + e, colour);
    for (let l = 0; l < 4; l += 1) legs.setColorAt(k * 4 + l, colour);
  });
  for (const mesh of [bodies, necks, heads, ears, legs, tails]) mesh.instanceColor.needsUpdate = true;

  // One rig, posed for each donkey in turn.
  const root = new THREE.Object3D();
  root.matrixAutoUpdate = false;
  const body = new THREE.Object3D();
  const barrel = new THREE.Object3D();
  const neck = new THREE.Object3D();
  const head = new THREE.Object3D();
  const earRigs = [new THREE.Object3D(), new THREE.Object3D()];
  const legRigs = [0, 1, 2, 3].map(() => {
    const pivot = new THREE.Object3D();
    const limb = new THREE.Object3D();
    pivot.add(limb);
    body.add(pivot);
    return { pivot, limb };
  });
  const tail = new THREE.Object3D();
  const packs = [new THREE.Object3D(), new THREE.Object3D()];
  root.add(body);
  body.add(barrel, neck, tail, ...packs);
  neck.add(head);
  earRigs.forEach((ear) => head.add(ear));
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const [bw, bh, bl] = DONKEY.body;

  function update(elapsed) {
    const t = elapsed || 0;
    animals.forEach((animal, k) => {
      const { where, pose, moving } = stateAt(animal, t, ids[k]);
      const phase = animal.phase || ids[k];
      const ground = groundAt ? groundAt(where.x, where.z) : (animal.y || 0);
      const lie = pose.lie;

      root.position.set(where.x, ground, where.z);
      // Standing on a slope, nose down it (`pitch`, radians).
      root.rotation.set(animal.pitch || 0, where.facing, 0, 'YXZ');
      root.scale.setScalar(animal.scale || 1);
      body.position.set(0, DONKEY.stand + (LYING - DONKEY.stand) * lie, 0);
      // Breathing: a per cent or so, which is a few millimetres at the saddle.
      const breath = 1 + Math.sin(t * 1.7 + phase) * 0.012;
      barrel.scale.set(bw * (1 + (breath - 1) * 0.6), bh * breath, bl);

      // The neck rises forward from the chest and the head hangs from its end at
      // about a right angle to it. Lowering the head (pose.head) swings the neck
      // down and forward and tips the face to the ground, so grazing reaches it.
      const lower = pose.head + 0.1;
      const neckPitch = 0.66 + 1.45 * lower;
      const facePitch = 0.75 + 0.8 * lower; // the face's angle below the horizontal
      neck.position.set(...DONKEY.neckBase);
      neck.rotation.set(neckPitch, pose.headTurn * 0.7, 0);
      head.position.set(0, DONKEY.neckLength, 0);
      head.rotation.set(facePitch - neckPitch, 0, 0);

      // Ears: held up and a little out, listening about, and now and then one
      // flicks back at a fly. They hang off the head, which is pitched down, so
      // they are turned back up against that or they would point at the ground
      // ahead like a rabbit's; grazing, they lean forward a little.
      const earLean = 0.12 + 0.5 * Math.max(0, lower);
      earRigs.forEach((ear, e) => {
        const side = e ? 1 : -1;
        const flick = Math.max(0, Math.sin(t * 0.8 + phase * 2.1 + e * 1.7)) ** 10;
        ear.position.set(side * 0.048, 0.072, -0.005);
        ear.rotation.set(earLean - facePitch + Math.sin(t * 0.45 + phase + e) * 0.06 - flick * 0.45, 0, -side * (0.3 + flick * 0.2));
      });

      // Legs: diagonal pairs swing together, from the distance covered.
      const stride = moving ? Math.sin((where.gait / (DONKEY.leg[0] * 1.6)) * TAU) * 0.45 : 0;
      const corners = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
      legRigs.forEach((leg, l) => {
        const [sx, sz] = corners[l];
        leg.pivot.position.set(sx * bw * 0.3, DONKEY.legTop, sz * bl * 0.34);
        const swing = (l === 0 || l === 3 ? 1 : -1) * stride;
        leg.pivot.rotation.set(swing - lie * (sz > 0 ? LIE_FORE : -LIE_HIND), 0, 0);
        leg.limb.scale.set(DONKEY.leg[1], DONKEY.leg[0] * (1 - lie * LIE_SHORTEN), DONKEY.leg[1]);
      });

      tail.position.set(...DONKEY_TAIL_ROOT);
      // Lying, the tail trails out along the ground behind instead of hanging
      // through it.
      tail.rotation.set(0.3 + pose.tail * 0.3 + lie * 0.7, 0, pose.tail * 0.5);

      packs.forEach((pack, p) => {
        const side = p ? 1 : -1;
        pack.position.set(side * (bw * 0.5 + 0.09), -0.02, 0.05);
        pack.scale.set(0.2, 0.42, 0.55);
      });

      root.updateMatrix();
      root.updateMatrixWorld(true);
      bodies.setMatrixAt(k, barrel.matrixWorld);
      necks.setMatrixAt(k, neck.matrixWorld);
      heads.setMatrixAt(k, head.matrixWorld);
      earRigs.forEach((ear, e) => ears.setMatrixAt(k * 2 + e, ear.matrixWorld));
      legRigs.forEach((leg, l) => legs.setMatrixAt(k * 4 + l, leg.limb.matrixWorld));
      tails.setMatrixAt(k, tail.matrixWorld);
      if (panniers) packs.forEach((pack, p) => panniers.setMatrixAt(k * 2 + p, animal.panniers ? pack.matrixWorld : zero));
    });
    for (const mesh of [bodies, necks, heads, ears, legs, tails, panniers].filter(Boolean)) mesh.instanceMatrix.needsUpdate = true;
  }
  update(0);

  return {
    group,
    meshes: [bodies, necks, heads, ears, legs, tails, panniers].filter(Boolean),
    update,
    dispose() {
      geometries.forEach((g) => g.dispose());
      coat.dispose();
      woven.dispose();
      group.removeFromParent();
    },
  };
}
