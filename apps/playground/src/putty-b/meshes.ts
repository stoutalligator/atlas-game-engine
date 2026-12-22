// Meshes built in code (no model files): trees, palms, bushes, rocks, the flag.
import { mulberry32 } from "../../../../packages/engine/src/core/rng";

type V3 = [number, number, number];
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
export const ICO12 = () => ico(0).p;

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
/** Main masses of the canopy: x, y, z, r in tree sizes (inside the physics' canopy cylinder). */
const PUFFS: [number, number, number, number][] = [
  [0, 0, 1.42, 0.6],
  [-0.36, 0.1, 1.22, 0.42],
  [0.38, -0.06, 1.28, 0.42],
  [0.05, 0.38, 1.24, 0.42],
  [-0.06, -0.38, 1.2, 0.42],
  [0.02, 0.02, 1.78, 0.38],
  [-0.24, -0.22, 1.6, 0.34],
  [0.27, 0.22, 1.62, 0.34],
  [0.32, -0.32, 1.06, 0.27],
  [-0.34, 0.33, 1.05, 0.27],
];

export function tree(real: boolean, near: boolean, seed: number, far = false): MeshB {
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
    near ? 9 : 5,
    (t, k) => shade(BARK, 0.8 + t * 0.4 + (k % 2) * 0.16),
  );
  for (const [x, y, z] of PUFFS.slice(1, real ? 8 : 5))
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
  if (!real) {
    PUFFS.slice(0, far ? 6 : 10).forEach(([x, y, z, r], i) =>
      blob(
        m,
        [x + j(), y + j(), z + j()],
        r,
        0.88,
        near ? 3 : far ? 1 : 2,
        ao,
        0.75,
        seed + i * 3.1,
        0.17,
        [0, 0, 1.25],
      ),
    );
    return m;
  }
  // Leaf cards thrown over the masses.
  const n = near ? 1500 : far ? 90 : 320;
  const size = near ? 0.105 : far ? 0.36 : 0.21;
  for (let k = 0; k < n; k++) {
    const [px, py, pz, pr] = PUFFS[Math.floor(rng() * PUFFS.length)];
    const u = rng() * 2 - 1;
    const an = rng() * Math.PI * 2;
    const q = Math.sqrt(1 - u * u);
    const d: V3 = [q * Math.cos(an), q * Math.sin(an), u];
    const rr = pr * (0.7 + 0.38 * Math.sqrt(rng()));
    const c: V3 = [px + d[0] * rr, py + d[1] * rr, pz + d[2] * rr * 0.9];
    const out = norm([c[0], c[1], (c[2] - 1.2) * 1.1]);
    const nn = norm([d[0] * 0.5 + out[0], d[1] * 0.5 + out[1], d[2] * 0.5 + out[2]]);
    const f = norm([d[0] + rng() - 0.5, d[1] + rng() - 0.5, d[2] + rng() - 0.5]);
    const a = norm(cross(f, [rng() - 0.5, rng() - 0.5, 1]));
    const b = cross(f, a);
    const s = size * (0.7 + rng() * 0.7);
    const deep = 0.45 + 0.55 * Math.min(1, Math.hypot(c[0], c[1], c[2] - 1.35) / 0.72);
    const tone =
      deep * (0.8 + rng() * 0.4) * (0.72 + 0.3 * Math.min(1, Math.max(0, (c[2] - 0.8) / 1.1)));
    const col: V3 = [tone * (0.92 + rng() * 0.25), tone, tone * 0.85];
    const base = m.v.length / 12;
    const uv = Math.floor(rng() * 4);
    const u0 = (uv % 2) * 0.5;
    const v0 = Math.floor(uv / 2) * 0.5;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      m.vert(
        [
          c[0] + (a[0] * sx + b[0] * sy) * s,
          c[1] + (a[1] * sx + b[1] * sy) * s,
          c[2] + (a[2] * sx + b[2] * sy) * s,
        ],
        nn,
        col,
        1,
        u0 + (sx * 0.5 + 0.5) * 0.5,
        v0 + (sy * 0.5 + 0.5) * 0.5,
      );
    m.tri(base, base + 1, base + 2);
    m.tri(base, base + 2, base + 3);
  }
  return m;
}

export function palm(real: boolean, seed: number): MeshB {
  const m = new MeshB();
  const rng = mulberry32(seed);
  const top: V3 = [0.2, 0.05, 1.86];
  const pts: V3[] = [];
  const rs: number[] = [];
  const N = real ? 26 : 13;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    pts.push([top[0] * t * t, top[1] * t * t, -0.05 + (top[2] + 0.05) * t]);
    rs.push((0.075 - 0.035 * t + (t < 0.1 ? (0.1 - t) * 0.4 : 0)) * (k % 2 ? 1.1 : 0.94));
  }
  const bark: V3 = real ? [0.24, 0.17, 0.11] : [0.36, 0.22, 0.12];
  tube(m, pts, rs, real ? 9 : 8, (t, k) =>
    shade(bark, (Math.round(t * N) % 2 ? 1.15 : 0.75) + (k % 3) * 0.05),
  );
  for (let k = 0; k < 4; k++)
    blob(
      m,
      [top[0] + Math.cos(k * 1.6) * 0.06, top[1] + Math.sin(k * 1.6) * 0.06, top[2] - 0.06],
      0.042,
      1.1,
      1,
      () => (real ? [0.12, 0.07, 0.03] : [0.24, 0.12, 0.05]),
      0.25,
      k,
      0,
    );
  const fronds = real ? 20 : 12;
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
    const segs = real ? 26 : 13;
    const tone0 = 0.82 + rng() * 0.3;
    for (let k = 0; k < segs; k++) {
      const t0 = k / segs;
      const t1 = (k + (real ? 0.55 : 1.05)) / segs;
      const w = (real ? 0.19 : 0.165) * Math.sin(Math.PI * Math.min(1, t0 * 0.86 + 0.14)) ** 0.7;
      const a = at(t0);
      const b = at(t1);
      const d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      for (const s of [-1, 1]) {
        const droop = real ? 0.55 : 0.42;
        const tip: V3 = [
          b[0] + side[0] * s * w + d[0] * 0.07,
          b[1] + side[1] * s * w + d[1] * 0.07,
          b[2] - w * droop + d[2] * 0.07,
        ];
        const n = norm([side[0] * s * 0.45 - d[0] * d[2], side[1] * s * 0.45 - d[1] * d[2], 0.85]);
        const c0 = shade([1, 1, 0.9], tone0 * (0.55 + 0.35 * t0));
        const c1 = shade([1.12, 1.1, 0.85], tone0 * (0.8 + 0.35 * t0));
        const i0 = m.vert(a, n, c0, 0.75);
        const i1 = m.vert(b, n, c0, 0.75);
        const i2 = m.vert(tip, n, c1, 0.75);
        m.tri(i0, i1, i2);
      }
    }
  }
  return m;
}

export function bush(real: boolean): MeshB {
  if (real) {
    // The top of a tree, sat on the ground.
    const t = tree(true, false, 77);
    const m = new MeshB();
    const keep = new Map<number, number>();
    for (let k = 0; k < t.i.length; k += 3) {
      const tri = t.i.slice(k, k + 3);
      if (t.v[tri[0] * 12 + 9] < 0.9) continue;
      const ids = tri.map((q) => {
        const hit = keep.get(q);
        if (hit !== undefined) return hit;
        const v = t.v.slice(q * 12, q * 12 + 12);
        v[0] *= 0.7;
        v[1] *= 0.7;
        v[2] = (v[2] - 0.85) * 0.5;
        m.v.push(...v);
        const id = m.v.length / 12 - 1;
        keep.set(q, id);
        return id;
      });
      m.tri(ids[0], ids[1], ids[2]);
    }
    return m;
  }
  const m = new MeshB();
  const col = (z: number, d: V3): V3 => shade([1, 1, 0.95], 0.62 + z * 0.75 + d[2] * 0.1);
  for (const [x, y, z, r] of [
    [0, 0, 0.24, 0.32],
    [0.28, 0.06, 0.17, 0.24],
    [-0.27, -0.04, 0.17, 0.25],
    [0.03, -0.24, 0.15, 0.22],
  ])
    blob(m, [x, y, z], r, 0.9, 2, col, 0.75, x * 9 + 2, 0.2);
  return m;
}

export function rock(real: boolean): MeshB {
  const m = new MeshB();
  const c: V3 = real ? [0.3, 0.29, 0.27] : [0.42, 0.42, 0.44];
  blob(
    m,
    [0, 0, 0.1],
    0.3,
    0.7,
    real ? 3 : 1,
    (z) => shade(c, 0.75 + z),
    0,
    3.3,
    real ? 0.35 : 0.25,
  );
  blob(m, [0.27, 0.1, 0.05], 0.17, 0.75, real ? 2 : 1, (z) => shade(c, 0.75 + z), 0, 5.1, 0.25);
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
