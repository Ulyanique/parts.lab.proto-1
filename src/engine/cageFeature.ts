import type { BuildOptions } from "./build";

/** Default production build: the experimental WASM kernel is not available. */
export const cageExperimentEnabled = false;
export async function experimentalCageOptions(): Promise<BuildOptions> {
  throw new Error("Экспериментальное ядро недоступно в этой сборке.");
}
