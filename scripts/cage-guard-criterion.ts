/* Критерий изолированного эксперимента, не production. */
export type GuardRejection = "flip" | "undefined" | "angle";

/** Сравнивает ориентированные векторы площади двух граней, длины могут отличаться.
 * minCos=0: отклонить поворот >=90°; minCos>0: также отклонить превышение порога.
 * Почти нулевая, но ненулевая площадь не классифицируется как вырожденная. */
export function faceChangeRejection(oldN: readonly number[], newN: readonly number[], minCos = 0): GuardRejection | null {
  if (oldN.length !== 3 || newN.length !== 3 || !Number.isFinite(minCos) || minCos < 0 || minCos > 1) throw new Error("Ожидаются два вектора и minCos от 0 до 1");
  const oldL2 = oldN[0] ** 2 + oldN[1] ** 2 + oldN[2] ** 2, newL2 = newN[0] ** 2 + newN[1] ** 2 + newN[2] ** 2;
  if (!oldL2 || !newL2 || !Number.isFinite(oldL2 + newL2)) return "undefined";
  const dot = oldN[0] * newN[0] + oldN[1] * newN[1] + oldN[2] * newN[2];
  if (dot <= 0) return "flip";
  if (minCos > 0 && dot < minCos * Math.sqrt(oldL2) * Math.sqrt(newL2)) return "angle";
  return null;
}
