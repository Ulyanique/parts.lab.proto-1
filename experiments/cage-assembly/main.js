// Isolated assembly experiment: same production builder and exporters; only the cage is substituted.
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url&inline';
import { registry } from '../../src/catalog';
import { buildPart, defaultParams, resolveScope } from '../../src/engine/build';
import { ev } from '../../src/engine/expr';
import { buildExperimentalCage } from '../../src/engine/experimental/cageManifold';
import { volumeOf } from '../../src/engine/mesh';
import { computeStats } from '../../src/engine/stats';
import { exportModel } from '../../src/engine/export';

async function main() {
  const query = new URLSearchParams(location.search);
  const bearing = registry.brg_6000, cage = registry.brg_cage;
  const size = query.get('size') ?? '6000', seal = query.get('seal') ?? 'none';
  if (!bearing.table[size] || !['none', 'zz', '2rs'].includes(seal)) throw new Error('Неизвестный вариант');
  const params = { ...defaultParams(bearing), size, seal };
  const { scope } = resolveScope(bearing, params);
  const entry = bearing.assembly.find(e => e.part === cage.id);
  const cageParams = {};
  for (const [key, value] of Object.entries(entry.params ?? {})) cageParams[key] = ev(value, scope);
  const result = buildPart(bearing, params, registry);
  try {
    const wasm = await Module({ locateFile: () => wasmUrl }); wasm.setup();
    const part = result.bodies.find(b => b.name === 'Сепаратор');
    if (!part) throw new Error('Нет сепаратора');
    const experimental = buildExperimentalCage(wasm, cage, cageParams);
    part.geo.dispose(); part.geo = experimental; part.volume = volumeOf(experimental);
    const stats = computeStats(result);
    for (const kind of ['json', 'stl', 'glb']) {
      const button = document.getElementById(kind);
      button.disabled = false;
      button.addEventListener('click', () => { exportModel(kind, result, stats).catch(error => { document.body.dataset.status = 'error'; document.getElementById('status').textContent = String(error); }); });
    }
    document.body.dataset.status = 'ok';
    document.getElementById('status').textContent = `${size} ${seal}`;
  } catch (error) {
    for (const geo of new Set(result.bodies.map(b => b.geo))) geo.dispose();
    throw error;
  }
}
main().catch(error => { document.body.dataset.status = 'error'; document.getElementById('status').textContent = String(error); });
