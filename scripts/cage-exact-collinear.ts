/* Exact predicate for finite binary32 coordinates; research aid only. */
export type Point3 = readonly [number, number, number];
const view = new DataView(new ArrayBuffer(4));

/** Integer in units of 2^-149; no rounding of non-Float32 inputs is allowed. */
export function float32Units(x: number): bigint {
  if (!Number.isFinite(x) || Math.fround(x) !== x) throw new Error("Ожидается конечное Float32");
  view.setFloat32(0, x, false);
  const bits = view.getUint32(0, false), exp = (bits >>> 23) & 255, frac = bits & 0x7fffff;
  const n = exp === 0 ? BigInt(frac) : BigInt(0x800000 + frac) << BigInt(exp - 1);
  return bits >>> 31 ? -n : n;
}

/** Collinearity only, not strict segment containment; coincident endpoints reject. */
export function collinearFloat32(a: Point3, b: Point3, p: Point3): boolean {
  const ai = a.map(float32Units), bi = b.map(float32Units), pi = p.map(float32Units);
  const u = ai.map((x, i) => bi[i] - x), v = ai.map((x, i) => pi[i] - x);
  if (u.every(x => x === 0n)) return false;
  return u[1]*v[2] === u[2]*v[1] && u[2]*v[0] === u[0]*v[2] && u[0]*v[1] === u[1]*v[0];
}
