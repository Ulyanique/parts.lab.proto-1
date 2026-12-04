import { registry } from "../catalog";
import { buildPart } from "./build";
import type { BuildRequest, BuildResponse } from "./buildProtocol";
import { serializeResult } from "./transfer";
import { inspectMeshQuality } from "./quality";
import { experimentalCageOptions } from "@/engine/cageFeature";

// Воркер не должен импортировать ничего, что обращается к DOM (three/examples, материалы и т. п.).
interface WorkerScope {
  onmessage: ((e: MessageEvent<BuildRequest>) => void) | null;
  postMessage(message: BuildResponse, transfer: Transferable[]): void;
}

const ctx = self as unknown as WorkerScope;

ctx.onmessage = async (e) => {
  const { id, partId, params, cageMode } = e.data;
  const def = registry[partId];
  if (!def) {
    ctx.postMessage({ id, error: `Деталь «${partId}» не найдена в каталоге` }, []);
    return;
  }
  try {
    const t0 = performance.now();
    if (cageMode !== "current" && cageMode !== "experimental") throw new Error("Неизвестный режим сепаратора.");
    const options = cageMode === "experimental" ? await experimentalCageOptions() : undefined;
    const result = buildPart(def, params, registry, 0, options);
    const quality = inspectMeshQuality(result);
    const { data, transfer } = serializeResult(result);
    ctx.postMessage({ id, ms: performance.now() - t0, result: data, quality }, transfer);
  } catch (err) {
    ctx.postMessage({ id, error: (err as Error).message }, []);
  }
};
