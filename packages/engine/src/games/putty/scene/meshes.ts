// Meshes built in code (no model files): everything that grows or stands on the
// course, and everything in the bag.

import { mulberry32 } from "../../../core/rng.js";
import { type Arch, PALM_TOP, PINE_TIERS, PUFFS, PUFF_SQUASH, archAt, pineTier } from "../hole.js";
import { type Rock, rockEdge } from "../rocks.js";

type V3 = [number, number, number];
/** A vertex's kind, kept in its colour's fourth number (see OBJ_FS): foliage, tinted by the plant's own colour… */
export const LEAF = 0.75;
/** …a wall with windows, or something that glows. */
export const WINDOWS = 0.45;
export const GLOW = 0.35;
/** Interleaved: position 3, normal 3, colour 4, uv 2. */
export class MeshB {
  v: number[] = [];
  i: number[] = [];
  vert(p: V3, n: V3, c: V3, a: number, u = 0, w = 0) {
    this.v.push(...p, ...n, ...c, a, u, w);
    return this.v.length / 12 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.i.push(a, b, c);
  }
}
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const icos = new Map<number, { p: V3[]; f: [number, number, number][] }>();
export function ico(n: number) {
  const hit = icos.get(n);
  if (hit) return hit;
  const t = (1 + Math.sqrt(5)) / 2;
  let p: V3[] = (
    [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ] as V3[]
  ).map(norm);
  let f: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let k = 0; k < n; k++) {
    const mids = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let m = mids.get(key);
      if (m === undefined) {
        m = p.length;
        p.push(norm([p[a][0] + p[b][0], p[a][1] + p[b][1], p[a][2] + p[b][2]]));
        mids.set(key, m);
      }
      return m;
    };
    p = [...p];
    f = f.flatMap(([a, b, c]) => {
      const x = mid(a, b);
      const y = mid(b, c);
      const z = mid(c, a);
      return [
        [a, x, z],
        [b, y, x],
        [c, z, y],
        [x, y, z],
      ] as [number, number, number][];
    });
  }
  const out = { p, f };
  icos.set(n, out);
  return out;
}

/** Lumpiness of a leafy mass in a direction. */
const lump = (d: V3, k: number, s: number) =>
  Math.sin(d[0] * k + s) * Math.sin(d[1] * k * 1.1 + s * 1.7) * Math.sin(d[2] * k * 0.9 + s * 2.3);

function blob(
  m: MeshB,
  c: V3,
  r: number,
  squash: number,
  sub: number,
  col: (z: number, d: V3) => V3,
  a: number,
  seed: number,
  rough: number,
  mid?: V3,
) {
  const s = ico(sub);
  const base = m.v.length / 12;
  const pts: V3[] = s.p.map((d) => {
    const k =
      r *
      (1 +
        rough *
          (lump(d, 4.2, seed) +
            0.55 * lump(d, 9, seed * 1.3) +
            (sub > 2 ? 0.16 * lump(d, 15, seed) : 0)));
    return [c[0] + d[0] * k, c[1] + d[1] * k, c[2] + d[2] * k * squash];
  });
  const ns: V3[] = pts.map(() => [0, 0, 0]);
  for (const [a0, b0, c0] of s.f) {
    const A = pts[a0];
    const B = pts[b0];
    const C = pts[c0];
    const n = cross(
      [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      [C[0] - A[0], C[1] - A[1], C[2] - A[2]],
    );
    for (const q of [a0, b0, c0]) for (let k = 0; k < 3; k++) ns[q][k] += n[k];
  }
  pts.forEach((p, i) => {
    let n = norm(ns[i]);
    if (mid) {
      const o = norm([p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]]);
      n = norm([n[0] * 0.65 + o[0] * 0.35, n[1] * 0.65 + o[1] * 0.35, n[2] * 0.65 + o[2] * 0.35]);
    }
    m.vert(p, n, col(p[2], s.p[i]), a);
  });
  for (const [a0, b0, c0] of s.f) m.tri(base + a0, base + b0, base + c0);
}

function tube(
  m: MeshB,
  pts: V3[],
  rs: number[],
  sides: number,
  col: (t: number, k: number) => V3,
  a = 0,
) {
  const base = m.v.length / 12;
  pts.forEach((p, i) => {
    const q = pts[Math.min(i + 1, pts.length - 1)];
    const o = pts[Math.max(i - 1, 0)];
    const d = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
    const u = norm(cross(d, Math.abs(d[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1]));
    const w = cross(u, d);
    for (let k = 0; k <= sides; k++) {
      const an = (k / sides) * Math.PI * 2;
      const n: V3 = [
        u[0] * Math.cos(an) + w[0] * Math.sin(an),
        u[1] * Math.cos(an) + w[1] * Math.sin(an),
        u[2] * Math.cos(an) + w[2] * Math.sin(an),
      ];
      m.vert(
        [p[0] + n[0] * rs[i], p[1] + n[1] * rs[i], p[2] + n[2] * rs[i]],
        n,
        col(i / (pts.length - 1), k),
        a,
      );
    }
  });
  const n = sides + 1;
  for (let i = 0; i + 1 < pts.length; i++)
    for (let k = 0; k < sides; k++) {
      const a0 = base + i * n + k;
      m.tri(a0, a0 + 1, a0 + n);
      m.tri(a0 + 1, a0 + n + 1, a0 + n);
    }
}

const BARK: V3 = [0.2, 0.1, 0.05];
const shade = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
export function tree(detail: 0 | 1 | 2 | 3, seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed);
  const j = () => (rng() - 0.5) * 0.12;
  tube(
    m,
    [
      [0, 0, -0.05],
      [0.01, 0, 0.12],
      [0.02, 0.01, 0.6],
      [0.0, 0.02, 1.25],
    ],
    [0.13, 0.085, 0.066, 0.03],
    [9, 5, 5, 3][detail],
    (t, k) => shade(BARK, 0.8 + t * 0.4 + (k % 2) * 0.16),
  );
  for (const [x, y, z] of detail < 3 ? PUFFS.slice(1, 5) : [])
    tube(
      m,
      [
        [0.02, 0.01, 0.62],
        [x * 0.45, y * 0.45, z * 0.72],
        [x * 0.9, y * 0.9, z],
      ],
      [0.042, 0.028, 0.01],
      4,
      () => BARK,
    );
  const ao = (z: number, d: V3): V3 => {
    const k = 0.5 + 0.5 * Math.min(1, Math.max(0, (z - 0.8) / 1.1)) + d[2] * 0.12;
    return [k, k, k * 0.95];
  };
  PUFFS.slice(0, detail > 1 ? 6 : 10).forEach(([x, y, z, r], i) =>
    blob(
      m,
      [x + j(), y + j(), z + j()],
      r,
      PUFF_SQUASH,
      3 - detail,
      ao,
      LEAF,
      seed + i * 3.1,
      0.17,
      [0, 0, 1.25],
    ),
  );
  return m;
}

/** A pine: skirts of needles stepping up a trunk, each drooping to ragged points. */
export function pine(detail: 0 | 1 | 2, seed: number, snow: boolean): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed);
  tube(
    m,
    [
      [0, 0, -0.05],
      [0, 0, 0.5],
      [0, 0, 1.9],
    ],
    [0.1, 0.065, 0.015],
    detail ? 5 : 8,
    (t) => shade(BARK, 0.85 + t * 0.3),
  );
  const tiers = [PINE_TIERS, 6, 4][detail];
  const pts = [22, 14, 8][detail];
  for (let k = 0; k < tiers; k++) {
    const u = k / (tiers - 1);
    const { r, z, rise } = pineTier(u);
    const turn = rng() * 6.28;
    const base = m.v.length / 12;
    const dark = 0.62 + 0.4 * u;
    m.vert([0, 0, z + rise], [0, 0, 1], shade([1, 1, 0.92], dark * 1.05), LEAF);
    for (let i = 0; i <= pts; i++) {
      const a = turn + (i / pts) * Math.PI * 2;
      const out = i % 2 ? 0.8 : 1 + (i < pts ? 0.1 * Math.sin(i * 7.7 + seed) : 0);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = norm([c * 0.75, s * 0.75, 0.62]);
      const up = snow && !(i % 2);
      // Halfway up the skirt, then its drooping edge.
      m.vert(
        [c * r * 0.5 * out, s * r * 0.5 * out, z + rise * 0.42],
        n,
        snow ? [0.86, 0.91, 0.98] : shade([1, 1, 0.92], dark),
        snow ? 0 : LEAF,
      );
      m.vert(
        [c * r * out, s * r * out, z - (i % 2 ? 0 : 0.07)],
        n,
        shade([1.05, 1.08, 0.9], dark * (up ? 1.1 : 0.82)),
        LEAF,
      );
    }
    for (let i = 0; i < pts; i++) {
      const q = base + 1 + i * 2;
      m.tri(base, q, q + 2);
      m.tri(q, q + 1, q + 3);
      m.tri(q, q + 3, q + 2);
    }
  }
  return m;
}

/** A palm; `far` is a simpler one for a distance. */
export function palm(seed: number, far = false): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed);
  const top: V3 = [...PALM_TOP];
  const pts: V3[] = [];
  const rs: number[] = [];
  const N = far ? 5 : 13;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    pts.push([top[0] * t * t, top[1] * t * t, -0.05 + (top[2] + 0.05) * t]);
    rs.push((0.075 - 0.035 * t + (t < 0.1 ? (0.1 - t) * 0.4 : 0)) * (k % 2 ? 1.1 : 0.94));
  }
  const bark: V3 = [0.36, 0.22, 0.12];
  tube(m, pts, rs, far ? 4 : 8, (t, k) =>
    shade(bark, (Math.round(t * N) % 2 ? 1.15 : 0.75) + (k % 3) * 0.05),
  );
  for (let k = 0; k < (far ? 0 : 4); k++)
    blob(
      m,
      [top[0] + Math.cos(k * 1.6) * 0.06, top[1] + Math.sin(k * 1.6) * 0.06, top[2] - 0.06],
      0.042,
      1.1,
      1,
      () => [0.24, 0.12, 0.05],
      0.25,
      k,
      0,
    );
  const fronds = 12;
  for (let f = 0; f < fronds; f++) {
    const an = f * 2.399 + rng() * 0.3;
    const up = f < fronds * 0.35 ? 0.75 : f < fronds * 0.7 ? 0.42 : 0.08;
    const len = 0.72 + rng() * 0.16;
    const dx = Math.cos(an);
    const dy = Math.sin(an);
    const at = (t: number): V3 => {
      const r = len * t * (1 - 0.12 * t * t);
      return [
        top[0] + dx * r,
        top[1] + dy * r,
        top[2] + up * len * t * 0.95 - len * 1.0 * t * t * (0.62 + up * 0.35),
      ];
    };
    const side: V3 = [-dy, dx, 0];
    const segs = far ? 5 : 13;
    const tone0 = 0.82 + rng() * 0.3;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + 1.05) / segs;
      const w = 0.165 * Math.sin(Math.PI * Math.min(1, t0 * 0.86 + 0.14)) ** 0.7;
      const a = at(t0);
      const b = at(t1);
      const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      for (const s of [-1, 1]) {
        const droop = 0.42;
        const tip: V3 = [
          b[0] + side[0] * s * w + d[0] * 0.07,
          b[1] + side[1] * s * w + d[1] * 0.07,
          b[2] - w * droop + d[2] * 0.07,
        ];
        const n = norm([side[0] * s * 0.45 - d[0] * d[2], side[1] * s * 0.45 - d[1] * d[2], 0.85]);
        const c0 = shade([1, 1, 0.9], tone0 * (0.55 + 0.35 * t0));
        const c1 = shade([1.12, 1.1, 0.85], tone0 * (0.8 + 0.35 * t0));
        const i0 = m.vert(a, n, c0, LEAF);
        const i1 = m.vert(b, n, c0, LEAF);
        const i2 = m.vert(tip, n, c1, LEAF);
        m.tri(i0, i1, i2);
      }
    }
  }
  return m;
}

export function bush(): MeshB {
  const m = new MeshB();
  const col = (z: number, d: V3): V3 => shade([1, 1, 0.95], 0.62 + z * 0.75 + d[2] * 0.1);
  for (const [x, y, z, r] of [
    [0, 0, 0.24, 0.32],
    [0.28, 0.06, 0.17, 0.24],
    [-0.27, -0.04, 0.17, 0.25],
    [0.03, -0.24, 0.15, 0.22],
  ])
    blob(m, [x, y, z], r, 0.9, 2, col, LEAF, x * 9 + 2, 0.2);
  return m;
}

export function rock(c: V3): MeshB {
  const m = new MeshB();
  blob(m, [0, 0, 0.1], 0.3, 0.7, 1, (z) => shade(c, 0.75 + z), 0, 3.3, 0.25);
  blob(m, [0.27, 0.1, 0.05], 0.17, 0.75, 1, (z) => shade(c, 0.75 + z), 0, 5.1, 0.25);
  return m;
}

/** Lays flat faces of rock, in bands of lighter and darker stone that slant a little. */
function rockFaces(m: MeshB, c: V3, rng: () => number, slant: number) {
  const tone = (z: number): V3 => {
    const band = 0.82 + 0.3 * (0.5 + 0.5 * Math.sin(z * 1.9 + Math.sin(z * 0.7) * 2));
    return shade(c, band * (0.92 + rng() * 0.16));
  };
  return (p: V3, q: V3, r: V3, s: V3) => {
    for (const [x, y, z] of [
      [p, q, r],
      [p, r, s],
    ]) {
      const n = norm(
        cross([y[0] - x[0], y[1] - x[1], y[2] - x[2]], [z[0] - x[0], z[1] - x[1], z[2] - x[2]]),
      );
      const col = tone((x[2] + y[2] + z[2]) / 3 + ((x[1] + y[1] + z[1]) / 3) * 0.16 * slant);
      m.tri(m.vert(x, n, col, 0), m.vert(y, n, col, 0), m.vert(z, n, col, 0));
    }
  };
}

/** A standing rock, facing along x: the shape shots bounce off (see `rockEdge`), a little broken. */
export function standingRock(o: Rock, c: V3, seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed + 31);
  const [ROUND, UP] = [22, o.kind === "boulder" ? 9 : 15];
  const quad = rockFaces(m, c, rng, 1);
  const rows = Array.from({ length: UP + 2 }, (_, i) => {
    // (The first row goes well into the ground.)
    const w = i === 0 ? 0 : (i - 1) / UP;
    const up = (o.kind === "boulder" ? 1 - (1 - w) ** 1.5 : w) * o.high;
    const row = Array.from({ length: ROUND }, (_, k): V3 => {
      const t = (k / ROUND) * Math.PI * 2;
      const r = rockEdge(o, t, up) * (1 + (rng() - 0.5) * 0.07);
      return [Math.cos(t) * r, Math.sin(t) * r, i === 0 ? -3 : up];
    });
    return [...row, row[0]];
  });
  for (let i = 0; i <= UP; i++)
    for (let k = 0; k < ROUND; k++)
      quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
  return m;
}

/**
 * A rock arch, its way through along x: slabs in bands, a little broken, close to the shape that
 * shots bounce off (see `inArch`).
 */
export function arch(a: Arch, c: V3, seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed + 9);
  const N = 44;
  const ACROSS = 6;
  const OUT = 5;
  const bump = Array.from({ length: (N + 1) * (OUT + 1) * (ACROSS + 1) }, () => rng() - 0.5);
  // A loop round the section at each step over the arch: `o` out from the opening, `k` through it.
  const at = (i: number, o: number, k: number): V3 => {
    const t = (Math.PI * i) / N;
    const { open, out, thick, bow } = archAt(a, t);
    const j = bump[(i * (OUT + 1) + o) * (ACROSS + 1) + k];
    const across = Math.abs(k / ACROSS - 0.5) * 2;
    // Rounder at its edges, broken into blocks; its feet go well into the ground.
    const u = o / OUT;
    const r =
      open +
      (out - open) * u * (1 - 0.14 * across ** 4) +
      (o === 0 ? Math.max(0, j) * 0.5 : j * 0.8);
    const face = k === 0 || k === ACROSS ? j * 0.9 - (k ? 1 : -1) * 0.5 * (2 * u - 1) ** 4 : 0;
    return [
      bow + (k / ACROSS - 0.5) * thick + face,
      Math.cos(t) * r,
      Math.sin(t) * r + (i === 0 || i === N ? -3 : 0),
    ];
  };
  const quad = rockFaces(m, c, rng, a.stout);
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < ACROSS; k++) {
      quad(at(i, OUT, k), at(i, OUT, k + 1), at(i + 1, OUT, k + 1), at(i + 1, OUT, k));
      quad(at(i, 0, k + 1), at(i, 0, k), at(i + 1, 0, k), at(i + 1, 0, k + 1));
    }
    for (let o = 0; o < OUT; o++) {
      quad(at(i, o, ACROSS), at(i + 1, o, ACROSS), at(i + 1, o + 1, ACROSS), at(i, o + 1, ACROSS));
      quad(at(i, o + 1, 0), at(i + 1, o + 1, 0), at(i + 1, o, 0), at(i, o, 0));
    }
  }
  return m;
}

/** A saguaro: a ribbed trunk with an arm or two bent up. */
export function cactus(seed: number): MeshB {
  const m = new MeshB();
  const limb = (pts: V3[], r: number) => {
    const rs = pts.map((_, i) => (i === pts.length - 1 ? r * 0.35 : r));
    tube(m, pts, rs, 10, (t, k) => shade([0.13, 0.27, 0.09], (k % 2 ? 1.25 : 0.8) + t * 0.2));
  };
  limb(
    [
      [0, 0, -0.05],
      [0, 0, 0.5],
      [0, 0, 1.12],
      [0, 0, 1.22],
    ],
    0.1,
  );
  const arm = (a: number, z: number, top: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    limb(
      [
        [0, 0, z],
        [c * 0.2, s * 0.2, z + 0.02],
        [c * 0.29, s * 0.29, z + 0.12],
        [c * 0.3, s * 0.3, top],
        [c * 0.3, s * 0.3, top + 0.06],
      ],
      0.066,
    );
  };
  arm(seed * 1.3, 0.5, 0.88);
  if (seed % 2) arm(seed * 1.3 + 2.8, 0.42, 0.98);
  return m;
}

const CORALS: V3[] = [
  [0.88, 0.2, 0.45],
  [0.95, 0.32, 0.08],
  [0.92, 0.62, 0.08],
  [0.42, 0.26, 0.9],
];
/** Branching coral. */
export function coral(seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed + 5);
  const c = CORALS[seed % CORALS.length];
  const grow = (p: V3, d: V3, len: number, r: number, left: number) => {
    const q: V3 = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
    tube(m, [p, q], [r, r * 0.75], 5, (t) => shade(c, 0.7 + (3 - left) * 0.12 + t * 0.12));
    if (!left) {
      blob(m, q, r * 1.15, 1, 0, () => shade(c, 1.35), 0, 1, 0);
      return;
    }
    for (let k = 0; k < 2 + (left > 1 ? 1 : 0); k++) {
      const a = rng() * 6.28;
      grow(
        q,
        norm([d[0] + Math.cos(a) * 0.75, d[1] + Math.sin(a) * 0.75, d[2] + 0.25]),
        len * 0.78,
        r * 0.72,
        left - 1,
      );
    }
  };
  grow([0, 0, -0.03], [0, 0, 1], 0.2, 0.062, 3);
  return m;
}

/** Kelp: ribbons with crinkled blades, thicker towards the top where it catches a ball. */
export function kelp(seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed + 9);
  for (let r = 0; r < 5; r++) {
    const a0 = r * 1.257 + rng();
    const x0 = Math.cos(a0) * 0.12;
    const y0 = Math.sin(a0) * 0.12;
    const top = 1.75 + rng() * 0.35;
    const at = (t: number): V3 => [
      x0 + Math.cos(a0) * 0.22 * t * t + Math.sin(t * 5 + r) * 0.05,
      y0 + Math.sin(a0) * 0.22 * t * t + Math.cos(t * 4 + r) * 0.05,
      t * top,
    ];
    const N = 14;
    for (let k = 0; k < N; k++) {
      const p = at(k / N);
      const q = at((k + 1) / N);
      const w = 0.02 + 0.012 * (k / N);
      const n: V3 = [Math.cos(a0), Math.sin(a0), 0.3];
      const sx = -Math.sin(a0) * w;
      const sy = Math.cos(a0) * w;
      const c = shade([1, 0.95, 0.7], 0.55 + (0.5 * k) / N);
      const i = m.vert([p[0] - sx, p[1] - sy, p[2]], n, c, LEAF);
      m.vert([p[0] + sx, p[1] + sy, p[2]], n, c, LEAF);
      m.vert([q[0] - sx, q[1] - sy, q[2]], n, c, LEAF);
      m.vert([q[0] + sx, q[1] + sy, q[2]], n, c, LEAF);
      m.tri(i, i + 1, i + 2);
      m.tri(i + 1, i + 3, i + 2);
      // A blade off to each side in turn.
      const a = a0 + k * 2.4;
      const len = 0.16 + 0.26 * (k / N);
      const tip: V3 = [q[0] + Math.cos(a) * len, q[1] + Math.sin(a) * len, q[2] + len * 0.35];
      const b = m.vert(p, [0, 0, 1], c, LEAF);
      m.vert(
        [
          (p[0] + tip[0]) / 2 - Math.sin(a) * 0.05,
          (p[1] + tip[1]) / 2 + Math.cos(a) * 0.05,
          (q[2] + tip[2]) / 2,
        ],
        [0, 0, 1],
        shade(c, 1.15),
        LEAF,
      );
      m.vert(tip, [0, 0, 1], shade(c, 1.35), LEAF);
      m.tri(b, b + 1, b + 2);
    }
  }
  return m;
}

/** A floodlight on its mast, a unit tall. */
export function lamp(): MeshB {
  const m = new MeshB();
  tube(
    m,
    [
      [0, 0, 0],
      [0, 0, 1],
    ],
    [0.014, 0.008],
    6,
    () => [0.3, 0.32, 0.36],
  );
  for (const x of [-0.055, 0, 0.055])
    blob(m, [x, 0, 1.01], 0.026, 0.8, 1, () => [1, 0.97, 0.85], GLOW, 0, 0);
  return m;
}

/** A tower block, a unit across and a unit tall (its windows are drawn by the shader). */
export function tower(): MeshB {
  const m = new MeshB();
  for (const [nx, ny] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ])
    wall(
      m,
      [
        [(nx - ny) / 2, (ny + nx) / 2],
        [(nx + ny) / 2, (ny - nx) / 2],
      ],
      0,
      1,
      [1, 1, 1],
      WINDOWS,
    );
  const i = m.vert([-0.5, -0.5, 1], [0, 0, 1], [0.5, 0.5, 0.52], 0);
  m.vert([0.5, -0.5, 1], [0, 0, 1], [0.5, 0.5, 0.52], 0);
  m.vert([0.5, 0.5, 1], [0, 0, 1], [0.5, 0.5, 0.52], 0);
  m.vert([-0.5, 0.5, 1], [0, 0, 1], [0.5, 0.5, 0.52], 0);
  m.tri(i, i + 1, i + 2);
  m.tri(i, i + 2, i + 3);
  return m;
}
/** An upright wall between two points, its windows measured along it and up it. */
export function wall(
  m: MeshB,
  [[ax, ay], [bx, by]]: [[number, number], [number, number]],
  z0: number,
  z1: number,
  c: V3,
  code: number,
) {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const n: V3 = [(ay - by) / l, (bx - ax) / l, 0];
  const i = m.vert([ax, ay, z0], n, c, code, 0, z0);
  m.vert([bx, by, z0], n, c, code, l, z0);
  m.vert([ax, ay, z1], n, c, code, 0, z1);
  m.vert([bx, by, z1], n, c, code, l, z1);
  m.tri(i, i + 1, i + 2);
  m.tri(i + 1, i + 3, i + 2);
}

/** Holiday tee markers. */
export function marker(kind: "ball" | "present" | "pumpkin" | "heart" | "star", c: V3): MeshB {
  const m = new MeshB();
  if (kind === "present") {
    const box = (r: number, z0: number, z1: number, w: number, col: V3) => {
      for (const [nx, ny] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ]) {
        const px = nx * r - ny * w;
        const py = ny * r + nx * w;
        const qx = nx * r + ny * w;
        const qy = ny * r - nx * w;
        wall(
          m,
          [
            [px, py],
            [qx, qy],
          ],
          z0,
          z1,
          col,
          0.25,
        );
        const i = m.vert([px, py, z1], [0, 0, 1], shade(col, 1.15), 0.25);
        m.vert([qx, qy, z1], [0, 0, 1], shade(col, 1.15), 0.25);
        m.vert([0, 0, z1], [0, 0, 1], shade(col, 1.15), 0.25);
        m.tri(i, i + 1, i + 2);
      }
    };
    box(0.14, -0.12, 0.1, 0.14, [0.05, 0.42, 0.14]);
    box(0.146, -0.12, 0.106, 0.03, [0.98, 0.72, 0.06]);
    for (const s of [-1, 1])
      blob(m, [s * 0.05, 0, 0.14], 0.045, 0.7, 1, () => [0.98, 0.72, 0.06], 0.25, 0, 0);
  } else if (kind === "pumpkin") {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      blob(
        m,
        [Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0],
        0.1,
        0.95,
        2,
        () => [0.93, 0.27, 0.02],
        0.25,
        0,
        0,
      );
    }
    tube(
      m,
      [
        [0, 0, 0.06],
        [0.01, 0, 0.15],
      ],
      [0.022, 0.016],
      6,
      () => [0.12, 0.24, 0.04],
    );
  } else if (kind === "heart" || kind === "star") {
    // A thick shape standing on its edge, facing back up the tee.
    const pts: [number, number][] = [];
    const N = kind === "star" ? 10 : 28;
    for (let k = 0; k < N; k++) {
      const t = (k / N) * Math.PI * 2;
      if (kind === "star") {
        const r = k % 2 ? 0.075 : 0.17;
        pts.push([Math.sin(t) * r, Math.cos(t) * r + 0.03]);
      } else
        pts.push([
          Math.sin(t) ** 3 * 0.15,
          (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) *
            0.0095 +
            0.03,
        ]);
    }
    for (const s of [-1, 1]) {
      const i = m.vert([0, s * 0.055, 0.03], [0, s, 0], shade(c, 1.2), 0.25);
      for (const [x, z] of pts) m.vert([x, s * 0.03, z], norm([x * 2, s, z * 2]), c, 0.25);
      for (let k = 0; k < N; k++) m.tri(i, i + 1 + k, i + 1 + ((k + 1) % N));
    }
    for (let k = 0; k < N; k++) {
      const [x0, z0] = pts[k];
      const [x1, z1] = pts[(k + 1) % N];
      const n = norm([z0 - z1, 0, x1 - x0]);
      const i = m.vert([x0, -0.03, z0], n, shade(c, 0.8), 0.25);
      m.vert([x0, 0.03, z0], n, shade(c, 0.8), 0.25);
      m.vert([x1, -0.03, z1], n, shade(c, 0.8), 0.25);
      m.vert([x1, 0.03, z1], n, shade(c, 0.8), 0.25);
      m.tri(i, i + 1, i + 2);
      m.tri(i + 1, i + 3, i + 2);
    }
  } else blob(m, [0, 0, 0], 0.12, 1, 2, () => c, 0.25, 0, 0);
  return m;
}

/** A football along +x, a unit from its middle to its points: laces up, a white band near each end. */
export function football(): MeshB {
  const m = new MeshB();
  const N = 24;
  const S = 20;
  const leather: V3 = [0.29, 0.1, 0.035];
  const white: V3 = [0.92, 0.9, 0.86];
  const r = (x: number) => 0.6 * Math.max(0, 1 - x * x) ** 0.72;
  for (let i = 0; i <= N; i++) {
    const x = -1 + (2 * i) / N;
    const slope = (r(Math.min(1, x + 0.02)) - r(Math.max(-1, x - 0.02))) / 0.04;
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * Math.PI * 2;
      const band = Math.abs(Math.abs(x) - 0.62) < 0.05;
      m.vert(
        [x, Math.sin(a) * r(x), Math.cos(a) * r(x)],
        norm([-slope, Math.sin(a), Math.cos(a)]),
        band ? white : leather,
        0.25,
      );
    }
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < S; j++) {
      const q = i * (S + 1) + j;
      m.tri(q, q + 1, q + S + 1);
      m.tri(q + 1, q + S + 2, q + S + 1);
    }
  const bar = (x0: number, x1: number, w: number) => {
    for (const [x, y] of [[x0, w] as const]) {
      const pts: V3[] = [
        [x, -y, r(x) + 0.03],
        [x1, -y, r(x1) + 0.03],
        [x, y, r(x) + 0.03],
        [x1, y, r(x1) + 0.03],
      ];
      const i = m.v.length / 12;
      for (const p of pts) m.vert(p, [0, 0, 1], white, 0.25);
      m.tri(i, i + 1, i + 2);
      m.tri(i + 1, i + 3, i + 2);
    }
  };
  bar(-0.34, 0.34, 0.022);
  for (let k = 0; k < 6; k++) bar(-0.31 + k * 0.12, -0.27 + k * 0.12, 0.1);
  return m;
}

/** A boomerang lying flat, its elbow at the back: a unit from its middle to its tips. */
export function boomerang(): MeshB {
  const m = new MeshB();
  const N = 26;
  const mid = (t: number): [number, number] => {
    const u = t * 2 - 1;
    return [0.95 * u, 0.62 * Math.abs(u) ** 1.5 - 0.3];
  };
  const wood: V3 = [0.62, 0.32, 0.11];
  const paint: V3[] = [
    [0.85, 0.12, 0.08],
    [0.95, 0.88, 0.75],
    [0.1, 0.3, 0.65],
  ];
  const rows = [-1, -0.5, 0, 0.5, 1];
  for (const s of [1, -1]) {
    const base = m.v.length / 12;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const [x, y] = mid(t);
      const [xa, ya] = mid(Math.max(0, t - 0.02));
      const [xb, yb] = mid(Math.min(1, t + 0.02));
      const l = Math.hypot(xb - xa, yb - ya) || 1;
      const nx = -(yb - ya) / l;
      const ny = (xb - xa) / l;
      const w = 0.17 * Math.sqrt(Math.max(0.02, 1 - (2 * t - 1) ** 8));
      const end = Math.abs(t * 2 - 1);
      const c =
        end > 0.58 && end < 0.92 && s > 0 ? paint[Math.floor((end - 0.58) / 0.115) % 3] : wood;
      for (const q of rows)
        m.vert(
          [x + nx * w * q, y + ny * w * q, s * 0.05 * (1 - q * q) + 0.0],
          norm([nx * q * 0.6, ny * q * 0.6, s]),
          c,
          0.25,
        );
    }
    for (let k = 0; k < N; k++)
      for (let j = 0; j < 4; j++) {
        const q = base + k * 5 + j;
        m.tri(q, q + 1, q + 5);
        m.tri(q + 1, q + 6, q + 5);
      }
  }
  return m;
}

/** A folded paper dart, nose along +x, a unit from middle to nose. */
export function plane(): MeshB {
  const m = new MeshB();
  const paper: V3 = [0.93, 0.94, 0.96];
  const face = (a: V3, b: V3, c: V3, col: V3) => {
    const n = norm(
      cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]),
    );
    const i = m.vert(a, n, col, 0);
    m.vert(b, n, col, 0);
    m.vert(c, n, col, 0);
    m.tri(i, i + 1, i + 2);
  };
  for (const s of [-1, 1]) {
    const nose: V3 = [1, 0, 0.02];
    const root: V3 = [-0.85, s * 0.06, 0.05];
    face(nose, root, [-0.85, s * 0.72, 0.16], paper);
    // The fold that stiffens the wing, and the keel under it.
    face(nose, [-0.35, s * 0.1, 0.075], [-0.62, s * 0.46, 0.14], [0.78, 0.83, 0.92]);
    face(nose, root, [-0.85, 0, -0.3], [0.82, 0.85, 0.9]);
  }
  return m;
}

export function flowers(seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed);
  const cols: V3[] = [
    [0.95, 0.9, 0.85],
    [0.95, 0.6, 0.08],
    [0.85, 0.16, 0.3],
    [0.5, 0.25, 0.8],
  ];
  for (let k = 0; k < 16; k++) {
    const x = (rng() - 0.5) * 0.9;
    const y = (rng() - 0.5) * 0.9;
    const z = 0.12 + rng() * 0.1;
    tube(
      m,
      [
        [x, y, 0],
        [x, y, z],
      ],
      [0.006, 0.005],
      3,
      () => [0.08, 0.25, 0.05],
    );
    blob(
      m,
      [x, y, z],
      0.026 + rng() * 0.014,
      0.6,
      1,
      () => cols[(seed + (k % 3 ? 0 : 1)) % 4],
      0.25,
      k,
      0,
    );
  }
  return m;
}

export const cyl = (r: number, h: number, c: V3): MeshB => {
  const m = new MeshB();
  tube(
    m,
    [
      [0, 0, 0],
      [0, 0, h],
    ],
    [r, r],
    10,
    () => c,
    0.25,
  );
  return m;
};
export const sphere = (r: number, sub: number, c: V3): MeshB => {
  const m = new MeshB();
  for (const p of ico(sub).p) m.vert([p[0] * r, p[1] * r, p[2] * r], p, c, 0.25);
  for (const f of ico(sub).f) m.tri(...f);
  return m;
};
export function flag(c: V3, angle: number): MeshB {
  const m = new MeshB();
  const N = 14;
  const len = 0.78;
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    const wv = 0;
    const nx = 0;
    const x = Math.cos(angle) * u * len - Math.sin(angle) * wv;
    const y = Math.sin(angle) * u * len + Math.cos(angle) * wv;
    const n = norm([
      -Math.sin(angle) - Math.cos(angle) * nx,
      Math.cos(angle) - Math.sin(angle) * nx,
      0.25,
    ]);
    m.vert([x, y, 2.2 - u * 0.08], n, c, 0.2, u);
    m.vert([x, y, 1.72 + u * 0.05], n, c, 0.2, u);
  }
  for (let k = 0; k < N; k++) {
    m.tri(k * 2, k * 2 + 1, k * 2 + 2);
    m.tri(k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  return m;
}

/** A foam football with a tail and three fins, along +x, a unit from its middle to its nose. */
export function vortex(): MeshB {
  const m = new MeshB();
  const foam: V3 = [0.9, 0.2, 0.03];
  const blue: V3 = [0.03, 0.1, 0.6];
  // Along it, back to front: [how far along, how wide].
  const line: [number, number][] = [
    [-1, 0],
    [-1, 0.07],
    [-0.42, 0.07],
    [-0.36, 0.1],
    [-0.2, 0.26],
    [0.05, 0.38],
    [0.3, 0.42],
    [0.55, 0.37],
    [0.78, 0.25],
    [0.93, 0.11],
    [1, 0],
  ];
  const S = 20;
  for (let i = 0; i < line.length; i++) {
    const [x, r] = line[i];
    const [xa, ra] = line[Math.max(0, i - 1)];
    const [xb, rb] = line[Math.min(line.length - 1, i + 1)];
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * Math.PI * 2;
      m.vert(
        [x, Math.sin(a) * r, Math.cos(a) * r],
        norm([-(rb - ra), Math.sin(a) * (xb - xa + 1e-3), Math.cos(a) * (xb - xa + 1e-3)]),
        // A blue band shows its spiral up.
        i < 4 || (j % 10 < 2 && x < 0.7) ? blue : foam,
        0.25,
      );
    }
  }
  for (let i = 0; i + 1 < line.length; i++)
    for (let j = 0; j < S; j++) {
      const q = i * (S + 1) + j;
      m.tri(q, q + 1, q + S + 1);
      m.tri(q + 1, q + S + 2, q + S + 1);
    }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const y = Math.sin(a);
    const z = Math.cos(a);
    const n: V3 = [0, z, -y];
    const at = (x: number, r: number) => m.vert([x, y * r, z * r], n, blue, 0.25);
    const q = at(-0.5, 0.05);
    at(-0.78, 0.4);
    at(-1.05, 0.4);
    at(-1, 0.05);
    m.tri(q, q + 1, q + 2);
    m.tri(q, q + 2, q + 3);
  }
  return m;
}

/** A turned shape: its outline as [radius, height], bottom to top. */
export function lathe(outline: [number, number][], sides: number, col: (k: number) => V3): MeshB {
  const m = new MeshB();
  for (let k = 0; k + 1 < outline.length; k++) {
    const [r0, z0] = outline[k];
    const [r1, z1] = outline[k + 1];
    const l = Math.hypot(r1 - r0, z1 - z0) || 1;
    const base = m.v.length / 12;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n: V3 = [(c * (z1 - z0)) / l, (s * (z1 - z0)) / l, -(r1 - r0) / l];
      m.vert([c * r0, s * r0, z0], n, col(k), 0.25);
      m.vert([c * r1, s * r1, z1], n, col(k), 0.25);
    }
    for (let j = 0; j < sides; j++) {
      const q = base + j * 2;
      m.tri(q, q + 2, q + 1);
      m.tri(q + 1, q + 2, q + 3);
    }
  }
  return m;
}
/** A shaft along +x with its point at the origin. */
export function shaft(len: number, r: number, wood: V3, tip: V3, fins: V3 | null): MeshB {
  const m = new MeshB();
  tube(
    m,
    [
      [-len, 0, 0],
      [-len * 0.5, 0, 0],
      [-len * 0.09, 0, 0],
    ],
    [r * 0.7, r, r * 0.9],
    8,
    (t) => (fins ? wood : t > 0.4 && t < 0.6 ? [0.8, 0.1, 0.1] : wood),
    0.25,
  );
  tube(
    m,
    [
      [-len * 0.09, 0, 0],
      [-len * 0.06, 0, 0],
      [0, 0, 0],
    ],
    [r, r * 1.7, 0.0005],
    8,
    () => tip,
    0.25,
  );
  if (fins)
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const y = Math.cos(a);
      const z = Math.sin(a);
      const n: V3 = [0, -z, y];
      const f = r * 7;
      const i0 = m.vert([-len, y * r, z * r], n, fins, 0.25);
      const i1 = m.vert([-len * 0.8, y * r, z * r], n, fins, 0.25);
      const i2 = m.vert([-len * 0.88, y * f, z * f], n, fins, 0.25);
      const i3 = m.vert([-len * 1.03, y * f, z * f], n, fins, 0.25);
      m.tri(i0, i1, i2);
      m.tri(i0, i2, i3);
    }
  return m;
}
/** A square, stuffed bag lying flat, a unit half-width. */
export function bag(c: V3): MeshB {
  const m = new MeshB();
  const s = ico(3);
  const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45;
  for (const p of s.p) {
    const k = Math.max(Math.abs(sq(p[0])), Math.abs(sq(p[1])), 0.001);
    const flat = 1 - 0.25 * Math.max(0, k - 0.6);
    m.vert(
      [sq(p[0]) * flat, sq(p[1]) * flat, p[2] * 0.42],
      norm([p[0] * 0.7, p[1] * 0.7, p[2] * 1.4]),
      Math.abs(p[2]) < 0.08 ? shade(c, 0.6) : c,
      0,
    );
  }
  for (const f of s.f) m.tri(...f);
  return m;
}
