/* Только vite --mode cage-guard-study. Исследовательская копия ремонта, не production. */
import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url&inline";
import type { ManifoldToplevel } from "manifold-3d";
import type { BuildOptions } from "../src/engine/build";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry, WELD_EPS } from "./cage-guard-topology";

export const cageExperimentEnabled = true;
let pending: Promise<ManifoldToplevel> | undefined;
export async function experimentalCageOptions(): Promise<BuildOptions> {
  if (!pending) {
    pending = Module({ locateFile: () => wasmUrl }).then(wasm => { wasm.setup(); return wasm; });
    pending.catch(() => { pending = undefined; });
  }
  const wasm = await pending;
  return { cageBuilder: (def, params) => sourceNormalTrial(wasm, def, params, false, undefined, g => repairGeometry(g, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 })).geometry };
}
