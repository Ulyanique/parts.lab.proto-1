import * as THREE from "three";

/**
 * Построитель треугольных сеток с аналитическими нормалями.
 * Ориентация треугольников выравнивается по нормалям вершин,
 * поэтому порядок обхода в примитивах не важен.
 */
export class MB {
  pos: number[] = [];
  nor: number[] = [];
  idx: number[] = [];

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    return i;
  }

  tri(a: number, b: number, c: number) {
    const p = this.pos;
    const n = this.nor;
    const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2];
    const vx = p[3 * c] - p[3 * a], vy = p[3 * c + 1] - p[3 * a + 1], vz = p[3 * c + 2] - p[3 * a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l2 = cx * cx + cy * cy + cz * cz;
    if (l2 < 1e-16) return; // вырожденный
    const nx = n[3 * a] + n[3 * b] + n[3 * c];
    const ny = n[3 * a + 1] + n[3 * b + 1] + n[3 * c + 1];
    const nz = n[3 * a + 2] + n[3 * b + 2] + n[3 * c + 2];
    if (cx * nx + cy * ny + cz * nz < 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** плоский треугольник с нормалью, направленной по hint */
  flatTri(p0: number[], p1: number[], p2: number[], hint: number[]) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = Math.hypot(cx, cy, cz);
    if (l < 1e-12) return;
    cx /= l; cy /= l; cz /= l;
    if (cx * hint[0] + cy * hint[1] + cz * hint[2] < 0) { cx = -cx; cy = -cy; cz = -cz; }
    const a = this.v(p0[0], p0[1], p0[2], cx, cy, cz);
    const b = this.v(p1[0], p1[1], p1[2], cx, cy, cz);
    const c = this.v(p2[0], p2[1], p2[2], cx, cy, cz);
    this.tri(a, b, c);
  }

  flatQuad(p0: number[], p1: number[], p2: number[], p3: number[], hint: number[]) {
    this.flatTri(p0, p1, p2, hint);
    this.flatTri(p0, p2, p3, hint);
  }

  geo(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/* ------------------------------------------------------------------ */
/* Токарное тело (профиль в плоскости r–z)                             */
/* ------------------------------------------------------------------ */

export type P2 = [number, number];
export interface Seg {
  pts: P2[];
  /** явные внешние нормали точек профиля [nr, nz] (иначе по касательной) */
  nrm?: P2[];
  smooth?: boolean;
}

/**
 * Команды пути: ["M",r,z] ["L",r,z] ["A",r,z,cr,cz] (дуга по кратчайшему углу) ["Z"]
 */
export function pathToSegs(path: any[][]): Seg[] {
  const segs: Seg[] = [];
  let cur: P2 = [0, 0];
  let start: P2 = [0, 0];
  const area: P2[] = [];
  for (const c of path) {
    const cmd = c[0];
    if (cmd === "M") {
      cur = [c[1], c[2]];
      start = cur;
      area.push(cur);
    } else if (cmd === "L") {
      const p: P2 = [c[1], c[2]];
      segs.push({ pts: [cur, p] });
      area.push(p);
      cur = p;
    } else if (cmd === "A") {
      const p: P2 = [c[1], c[2]];
      const cc: P2 = [c[3], c[4]];
      const R = Math.hypot(cur[0] - cc[0], cur[1] - cc[1]);
      const a0 = Math.atan2(cur[1] - cc[1], cur[0] - cc[0]);
      const a1 = Math.atan2(p[1] - cc[1], p[0] - cc[0]);
      let da = a1 - a0;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const n = Math.max(4, Math.ceil(Math.abs(da) / (Math.PI / 24)));
      const pts: P2[] = [];
      const nr: P2[] = [];
      for (let i = 0; i <= n; i++) {
        const a = a0 + (da * i) / n;
        const q: P2 = i === 0 ? cur : i === n ? p : [cc[0] + R * Math.cos(a), cc[1] + R * Math.sin(a)];
        pts.push(q);
        nr.push([Math.cos(a), Math.sin(a)]);
        if (i > 0) area.push(q);
      }
      segs.push({ pts, nrm: nr, smooth: true });
      cur = p;
    } else if (cmd === "Z") {
      if (Math.hypot(cur[0] - start[0], cur[1] - start[1]) > 1e-9) {
        segs.push({ pts: [cur, start] });
        cur = start;
      }
    }
  }
  if (Math.hypot(cur[0] - start[0], cur[1] - start[1]) > 1e-9) segs.push({ pts: [cur, start] });
  // ориентация
  let A = 0;
  for (let i = 0; i < area.length; i++) {
    const a = area[i], b = area[(i + 1) % area.length];
    A += a[0] * b[1] - b[0] * a[1];
  }
  const orient = A >= 0 ? 1 : -1;
  for (const s of segs) {
    if (s.smooth && s.nrm) {
      // знак радиального вектора: наружу от материала
      const p0 = s.pts[0], p1 = s.pts[s.pts.length - 1];
      const tr = p1[0] - p0[0], tz = p1[1] - p0[1];
      const nc: P2 = [orient * tz, -orient * tr];
      const mid = s.nrm[Math.floor(s.nrm.length / 2)];
      const sign = nc[0] * mid[0] + nc[1] * mid[1] >= 0 ? 1 : -1;
      s.nrm = s.nrm.map((q) => [q[0] * sign, q[1] * sign] as P2);
    } else {
      const p0 = s.pts[0], p1 = s.pts[1];
      const tr = p1[0] - p0[0], tz = p1[1] - p0[1];
      const l = Math.hypot(tr, tz) || 1;
      s.nrm = [[(orient * tz) / l, (-orient * tr) / l], [(orient * tz) / l, (-orient * tr) / l]];
    }
  }
  return segs;
}

export function lathe(segs: Seg[], N = 96): THREE.BufferGeometry {
  const m = new MB();
  const cs: number[] = [], sn: number[] = [];
  for (let j = 0; j < N; j++) {
    cs.push(Math.cos((2 * Math.PI * j) / N));
    sn.push(Math.sin((2 * Math.PI * j) / N));
  }
  for (const s of segs) {
    if (s.pts.every((p) => p[0] < 1e-9)) continue;
    const rings: number[][] = [];
    s.pts.forEach((p, k) => {
      const nr = s.nrm![k];
      const ring: number[] = [];
      for (let j = 0; j < N; j++) ring.push(m.v(p[0] * cs[j], p[0] * sn[j], p[1], nr[0] * cs[j], nr[0] * sn[j], nr[1]));
      rings.push(ring);
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        m.quad(rings[k][j], rings[k][j1], rings[k + 1][j1], rings[k + 1][j]);
      }
    }
  }
  return m.geo();
}

export function sphereSegs(R: number, nLat = 32): Seg[] {
  const pts: P2[] = [], nrm: P2[] = [];
  for (let i = 0; i <= nLat; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / nLat;
    pts.push([i === 0 || i === nLat ? 0 : R * Math.cos(a), R * Math.sin(a)]);
    nrm.push([Math.cos(a), Math.sin(a)]);
  }
  return [{ pts, nrm, smooth: true }];
}

export function torus(R: number, r: number, N = 96, M = 32): THREE.BufferGeometry {
  const pts: P2[] = [], nrm: P2[] = [];
  for (let i = 0; i <= M; i++) {
    const a = (2 * Math.PI * i) / M;
    pts.push([R + r * Math.cos(a), r * Math.sin(a)]);
    nrm.push([Math.cos(a), Math.sin(a)]);
  }
  return lathe([{ pts, nrm, smooth: true }], N);
}

/* ------------------------------------------------------------------ */
/* Призма (правильный n-угольник) и параллелепипед                     */
/* ------------------------------------------------------------------ */

export function prism(n: number, af: number, z0: number, z1: number, rotDeg = 0): THREE.BufferGeometry {
  const m = new MB();
  const R = af / (2 * Math.cos(Math.PI / n));
  const rot = (rotDeg * Math.PI) / 180;
  const pts: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (2 * Math.PI * i) / n;
    pts.push([R * Math.cos(a), R * Math.sin(a)]);
  }
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    const am = rot + (2 * Math.PI * (i + 0.5)) / n;
    const nx = Math.cos(am), ny = Math.sin(am);
    const a = m.v(p[0], p[1], z0, nx, ny, 0), b = m.v(q[0], q[1], z0, nx, ny, 0);
    const c = m.v(q[0], q[1], z1, nx, ny, 0), d = m.v(p[0], p[1], z1, nx, ny, 0);
    m.quad(a, b, c, d);
  }
  const cb = m.v(0, 0, z0, 0, 0, -1), ct = m.v(0, 0, z1, 0, 0, 1);
  const bot = pts.map((p) => m.v(p[0], p[1], z0, 0, 0, -1));
  const top = pts.map((p) => m.v(p[0], p[1], z1, 0, 0, 1));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    m.tri(cb, bot[i], bot[j]);
    m.tri(ct, top[i], top[j]);
  }
  return m.geo();
}

export function box(sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const m = new MB();
  const x = sx / 2, y = sy / 2, z = sz / 2;
  const f = (p: number[][], n: number[]) => {
    const i = p.map((q) => m.v(q[0], q[1], q[2], n[0], n[1], n[2]));
    m.quad(i[0], i[1], i[2], i[3]);
  };
  f([[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]], [1, 0, 0]);
  f([[-x, -y, -z], [-x, y, -z], [-x, y, z], [-x, -y, z]], [-1, 0, 0]);
  f([[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]], [0, 1, 0]);
  f([[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]], [0, -1, 0]);
  f([[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [0, 0, 1]);
  f([[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z]], [0, 0, -1]);
  return m.geo();
}

/* ------------------------------------------------------------------ */
/* Резьба: геликоидальная поверхность по базовому профилю              */
/* ------------------------------------------------------------------ */

export interface ThreadOpts {
  major: number; // диаметр по вершинам (для внутренней «пустоты» — D)
  minor: number; // диаметр по впадинам
  pitch: number;
  z0: number; // область, которую стержень обязан перекрывать
  z1: number;
  majorFlat?: number; // доля шага: площадка на большом диаметре
  minorFlat?: number; // доля шага: площадка на малом диаметре
  nTheta?: number;
}

/**
 * Замкнутое тело «резьбовой стержень». Поверхность задана как
 * P(θ,s) = (r(s)cosθ, r(s)sinθ, s + Pθ/2π), где r(s) — периодический профиль
 * резьбы. Сетка идёт строго по рёбрам профиля, поэтому грани и кромки резьбы
 * геометрически точны. Концы стержня закрыты геликоидными заглушками за
 * пределами [z0,z1] — их удаляет последующее пересечение.
 */
export function threadRod(o: ThreadOpts): THREE.BufferGeometry {
  const P = o.pitch;
  const RM = o.major / 2, Rm = o.minor / 2;
  const fM = o.majorFlat ?? 0.125;
  const fm = o.minorFlat ?? 0.25;
  const fl = (1 - fM - fm) / 2;
  if (fl <= 0) throw new Error("threadRod: некорректные доли площадок профиля");
  const N = o.nTheta ?? 64;
  const c = P / (2 * Math.PI);
  const bands = [
    { s0: 0, s1: fM, r0: RM, r1: RM },
    { s0: fM, s1: fM + fl, r0: RM, r1: Rm },
    { s0: fM + fl, s1: fM + fl + fm, r0: Rm, r1: Rm },
    { s0: fM + fl + fm, s1: 1, r0: Rm, r1: RM },
  ];
  const nLo = Math.floor(o.z0 / P) - 2;
  const nHi = Math.ceil(o.z1 / P) + 1;
  const m = new MB();
  const th: number[] = [];
  for (let j = 0; j <= N; j++) th.push((2 * Math.PI * j) / N);

  for (let n = nLo; n < nHi; n++) {
    for (const b of bands) {
      const sa = (n + b.s0) * P, sb = (n + b.s1) * P;
      const rp = (b.r1 - b.r0) / (sb - sa);
      const A: number[] = [], B: number[] = [];
      for (let j = 0; j <= N; j++) {
        const t = th[j], ct = Math.cos(t), st = Math.sin(t);
        for (const [s, r, arr] of [[sa, b.r0, A], [sb, b.r1, B]] as [number, number, number[]][]) {
          let nx = r * ct - c * rp * st, ny = r * st + c * rp * ct, nz = -r * rp;
          const l = Math.hypot(nx, ny, nz);
          nx /= l; ny /= l; nz /= l;
          arr.push(m.v(r * ct, r * st, s + c * t, nx, ny, nz));
        }
      }
      for (let j = 0; j < N; j++) m.quad(A[j], A[j + 1], B[j + 1], B[j]);
    }
  }

  // профиль в плоскости θ=0 для одного периода начиная с s0
  const prof = (s0: number): [number, number][] => [
    [RM, s0],
    [RM, s0 + fM * P],
    [Rm, s0 + (fM + fl) * P],
    [Rm, s0 + (fM + fl + fm) * P],
    [RM, s0 + P],
  ];

  const cap = (s: number, up: boolean, wallHint: number[]) => {
    const zh = up ? [0, 0, 1] : [0, 0, -1];
    for (let j = 0; j < N; j++) {
      const t0 = th[j], t1 = th[j + 1];
      m.flatQuad(
        [0, 0, s + c * t0],
        [RM * Math.cos(t0), RM * Math.sin(t0), s + c * t0],
        [RM * Math.cos(t1), RM * Math.sin(t1), s + c * t1],
        [0, 0, s + c * t1],
        zh
      );
    }
    const pr = prof(s);
    for (let k = 0; k < pr.length - 1; k++) {
      const a = pr[k], b = pr[k + 1];
      m.flatQuad([0, 0, a[1]], [a[0], 0, a[1]], [b[0], 0, b[1]], [0, 0, b[1]], wallHint);
    }
  };
  cap(nLo * P, false, [0, -1, 0]);
  cap(nHi * P, true, [0, 1, 0]);
  return m.geo();
}

/* ------------------------------------------------------------------ */
/* Винтовые тела: пружина (круглое сечение), пружинная шайба (прямоуг.) */
/* ------------------------------------------------------------------ */

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export interface HelixOpts {
  R: number; // радиус оси проволоки
  wire: number; // диаметр проволоки
  /** сегменты шага: [витков, шаг] */
  pitch: [number, number][];
  /** итоговый подъём оси проволоки (масштабирует шаги) */
  rise?: number;
  z0?: number;
  perTurn?: number;
}

export function helixCircle(o: HelixOpts): THREE.BufferGeometry {
  const rho = o.wire / 2;
  const turns = o.pitch.reduce((a, s) => a + s[0], 0);
  const perTurn = o.perTurn ?? 48;
  const M = Math.ceil(turns * perTurn);
  const nS = 16;
  const bounds: number[] = [];
  let acc = 0;
  for (let i = 0; i < o.pitch.length - 1; i++) {
    acc += o.pitch[i][0];
    bounds.push(acc);
  }
  const w = 0.4;
  const pitchAt = (u: number) => {
    let p = o.pitch[0][1];
    for (let i = 0; i < bounds.length; i++) p += (o.pitch[i + 1][1] - o.pitch[i][1]) * smooth((u - bounds[i] + w / 2) / w);
    return p;
  };
  // интегрирование z
  const zs: number[] = [0];
  for (let k = 1; k <= M; k++) {
    const u0 = ((k - 1) / M) * turns, u1 = (k / M) * turns;
    zs.push(zs[k - 1] + (0.5 * (pitchAt(u0) + pitchAt(u1)) * (u1 - u0)));
  }
  const scale = o.rise ? o.rise / zs[M] : 1;
  const m = new MB();
  const rings: number[][] = [];
  const Cs: number[][] = [];
  const Ts: number[][] = [];
  for (let k = 0; k <= M; k++) {
    const u = (k / M) * turns;
    const t = 2 * Math.PI * u;
    const z = (o.z0 ?? 0) + zs[k] * scale;
    const cc = (pitchAt(u) * scale) / (2 * Math.PI);
    const e1 = [Math.cos(t), Math.sin(t), 0];
    let T = [-o.R * Math.sin(t), o.R * Math.cos(t), cc];
    const tl = Math.hypot(T[0], T[1], T[2]);
    T = T.map((x) => x / tl);
    // e2 = T × e1
    const e2 = [T[1] * e1[2] - T[2] * e1[1], T[2] * e1[0] - T[0] * e1[2], T[0] * e1[1] - T[1] * e1[0]];
    const C = [o.R * Math.cos(t), o.R * Math.sin(t), z];
    Cs.push(C);
    Ts.push(T);
    const ring: number[] = [];
    for (let j = 0; j < nS; j++) {
      const a = (2 * Math.PI * j) / nS;
      const nx = Math.cos(a) * e1[0] + Math.sin(a) * e2[0];
      const ny = Math.cos(a) * e1[1] + Math.sin(a) * e2[1];
      const nz = Math.cos(a) * e1[2] + Math.sin(a) * e2[2];
      ring.push(m.v(C[0] + rho * nx, C[1] + rho * ny, C[2] + rho * nz, nx, ny, nz));
    }
    rings.push(ring);
  }
  for (let k = 0; k < M; k++)
    for (let j = 0; j < nS; j++) {
      const j1 = (j + 1) % nS;
      m.quad(rings[k][j], rings[k][j1], rings[k + 1][j1], rings[k + 1][j]);
    }
  // торцы
  for (const [k, sgn] of [[0, -1], [M, 1]] as [number, number][]) {
    const C = Cs[k], T = Ts[k];
    const nrm = [T[0] * sgn, T[1] * sgn, T[2] * sgn];
    const ci = m.v(C[0], C[1], C[2], nrm[0], nrm[1], nrm[2]);
    const ring = rings[k].map((vi) => m.v(m.pos[3 * vi], m.pos[3 * vi + 1], m.pos[3 * vi + 2], nrm[0], nrm[1], nrm[2]));
    for (let j = 0; j < nS; j++) m.tri(ci, ring[j], ring[(j + 1) % nS]);
  }
  return m.geo();
}

export interface HelixRectOpts {
  R: number; // радиус средней линии сечения
  b: number; // радиальная ширина
  s: number; // осевая толщина
  turns: number;
  rise: number; // осевое смещение концов
  perTurn?: number;
}

/** Прямоугольное сечение, сдвинутое вдоль оси (торцы лежат в плоскостях, проходящих через ось) */
export function helixRect(o: HelixRectOpts): THREE.BufferGeometry {
  const M = Math.max(24, Math.ceil(o.turns * (o.perTurn ?? 72)));
  const T = 2 * Math.PI * o.turns;
  const c = o.rise / T;
  const m = new MB();
  const corners: P2[] = [[-o.b / 2, -o.s / 2], [o.b / 2, -o.s / 2], [o.b / 2, o.s / 2], [-o.b / 2, o.s / 2]];
  const P = (k: number, i: number): number[] => {
    const t = (T * k) / M;
    const r = o.R + corners[i][0];
    return [r * Math.cos(t), r * Math.sin(t), c * t + corners[i][1]];
  };
  for (let f = 0; f < 4; f++) {
    const g = (f + 1) % 4;
    const A: number[] = [], B: number[] = [];
    for (let k = 0; k <= M; k++) {
      const t = (T * k) / M;
      let n: number[];
      if (f === 1) n = [Math.cos(t), Math.sin(t), 0];
      else if (f === 3) n = [-Math.cos(t), -Math.sin(t), 0];
      else {
        const sg = f === 2 ? 1 : -1;
        const l = Math.hypot(c, o.R);
        n = [(sg * c * Math.sin(t)) / l, (-sg * c * Math.cos(t)) / l, (sg * o.R) / l];
      }
      const pa = P(k, f), pb = P(k, g);
      A.push(m.v(pa[0], pa[1], pa[2], n[0], n[1], n[2]));
      B.push(m.v(pb[0], pb[1], pb[2], n[0], n[1], n[2]));
    }
    for (let k = 0; k < M; k++) m.quad(A[k], A[k + 1], B[k + 1], B[k]);
  }
  for (const [k, sg] of [[0, -1], [M, 1]] as [number, number][]) {
    const t = (T * k) / M;
    const n = [-Math.sin(t) * sg, Math.cos(t) * sg, 0];
    const ids = [0, 1, 2, 3].map((i) => {
      const p = P(k, i);
      return m.v(p[0], p[1], p[2], n[0], n[1], n[2]);
    });
    m.quad(ids[0], ids[1], ids[2], ids[3]);
  }
  return m.geo();
}

/* ------------------------------------------------------------------ */
/* Сервис                                                              */
/* ------------------------------------------------------------------ */

export function volumeOf(g: THREE.BufferGeometry): number {
  const p = g.getAttribute("position");
  const idx = g.getIndex();
  const n = idx ? idx.count : p.count;
  let v = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
    A.fromBufferAttribute(p, a); B.fromBufferAttribute(p, b); C.fromBufferAttribute(p, c);
    v += A.dot(B.cross(C)) / 6;
  }
  return v;
}

export function triCount(g: THREE.BufferGeometry): number {
  return g.getIndex() ? g.getIndex()!.count / 3 : g.getAttribute("position").count / 3;
}
