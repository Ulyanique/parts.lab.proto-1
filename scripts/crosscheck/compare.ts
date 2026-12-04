import type { Catalog } from "./catalog";

export interface Difference { id: string; row: string; column: string; ours: number; theirs: number }
export interface Comparison {
  common: string[];
  oursOnly: string[];
  theirsOnly: string[];
  comparedCells: number;
  differences: Difference[];
}

/** Совпадение имён ещё не доказывает совпадение смысла и редакции стандарта. */
export function compareCatalogs(ours: Catalog, theirs: Catalog): Comparison {
  const common = [...ours.keys()].filter((id) => theirs.has(id)).sort();
  const differences: Difference[] = [];
  let comparedCells = 0;
  for (const id of common) {
    const a = ours.get(id)!;
    const b = theirs.get(id)!;
    for (const row of Object.keys(a.rows).sort()) {
      if (!Object.hasOwn(b.rows, row)) continue;
      for (const column of Object.keys(a.rows[row]).sort()) {
        if (!Object.hasOwn(b.rows[row], column)) continue;
        const x = a.rows[row][column], y = b.rows[row][column];
        comparedCells++;
        if (Math.abs(x - y) > 1e-9) differences.push({ id, row, column, ours: x, theirs: y });
      }
    }
  }
  return { common, oursOnly: [...ours.keys()].filter((id) => !theirs.has(id)).sort(), theirsOnly: [...theirs.keys()].filter((id) => !ours.has(id)).sort(), comparedCells, differences };
}
