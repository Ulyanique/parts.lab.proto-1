import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url&inline';
import cage from '../../src/catalog/brg_cage.json';
import { buildExperimentalCage } from '../../src/engine/experimental/cageManifold';

let kernel;
export async function build() {
  kernel ??= Module({ locateFile: () => wasmUrl }).then(wasm => { wasm.setup(); return wasm; });
  return buildExperimentalCage(await kernel, cage);
}
