import { analyzeTopology } from "./topology";
import type { BuildResult } from "./types";

/** Дефекты в одной уникальной геометрии (одна сетка может использоваться несколькими телами). */
export interface MeshIssue {
  body: string;
  open: number;
  multi: number;
  degenerate: number;
  twins: number;
}

/**
 * Диагностика после сварки по допуску topology.ts; не проверяет пересечения,
 * внутренние оболочки, совпадающие поверхности или соответствие стандартам.
 */
export function inspectMeshQuality(result: BuildResult): MeshIssue[] {
  const seen = new Set<unknown>();
  const issues: MeshIssue[] = [];
  for (const body of result.bodies) {
    if (seen.has(body.geo)) continue;
    seen.add(body.geo);
    const { open, multi, degenerate, twins } = analyzeTopology(body.geo);
    if (open || multi || degenerate || twins) issues.push({ body: body.name, open, multi, degenerate, twins });
  }
  return issues;
}
