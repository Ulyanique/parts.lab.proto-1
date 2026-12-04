import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url&inline";
import type { ManifoldToplevel } from "manifold-3d";
import type { BuildOptions } from "../build";
import { buildExperimentalCage } from "./cageManifold";

/** Only included in the explicitly built, isolated integration test application. */
export const cageExperimentEnabled = true;
let pending: Promise<ManifoldToplevel> | undefined;
export async function experimentalCageOptions(): Promise<BuildOptions> {
  if (!pending) {
    pending = Module({ locateFile: () => wasmUrl }).then((wasm) => { wasm.setup(); return wasm; });
    // A failed load is reported to the user; a later explicit retry can try again.
    pending.catch(() => { pending = undefined; });
  }
  const wasm = await pending;
  return { cageBuilder: (def, params) => buildExperimentalCage(wasm, def, params) };
}
