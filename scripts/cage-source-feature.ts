/* Только для vite --mode cage-source-study; production и прежний опыт не используют этот модуль. */
import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url&inline";
import type { ManifoldToplevel } from "manifold-3d";
import type { BuildOptions } from "../src/engine/build";
import { sourceNormalTrial } from "./cage-source-normal-trial";

export const cageExperimentEnabled = true;
let pending: Promise<ManifoldToplevel> | undefined;
export async function experimentalCageOptions(): Promise<BuildOptions> {
  if (!pending) {
    pending = Module({ locateFile: () => wasmUrl }).then(wasm => { wasm.setup(); return wasm; });
    pending.catch(() => { pending = undefined; });
  }
  const wasm = await pending;
  return { cageBuilder: (def, params) => sourceNormalTrial(wasm, def, params).geometry };
}
