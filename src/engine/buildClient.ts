import { registry } from "../catalog";
import { buildPart } from "./build";
import type { BuildRequest, BuildResponse, CageMode } from "./buildProtocol";
import { experimentalCageOptions } from "@/engine/cageFeature";
import { inspectMeshQuality, type MeshIssue } from "./quality";
import { deserializeResult, disposeResult } from "./transfer";
import type { BuildResult, PartDef } from "./types";
import BuildWorker from "./build.worker?worker&inline";

/**
 * Клиент сборки моделей.
 *
 * Сборка идёт в Web Worker, поэтому интерфейс не подвисает на тяжёлых деталях
 * (до нескольких секунд). Пока воркер занят, новый запрос заменяет ожидающий:
 * промежуточные значения параметров не копятся в очереди. Результаты кэшируются
 * (LRU), при вытеснении освобождаются GPU-буферы. Если воркер недоступен
 * (CSP, старый браузер, ошибка загрузки), сборка выполняется в основном потоке.
 */

export interface BuildOutcome {
  result: BuildResult;
  quality: MeshIssue[];
  /** время сборки и диагностики, мс */
  ms: number;
}

/** Запрос отменён более новым запросом */
export class BuildCancelled extends Error {
  constructor() {
    super("Сборка отменена");
    this.name = "BuildCancelled";
  }
}

type Job = {
  key: string;
  def: PartDef;
  params: Record<string, string | number>;
  cageMode: CageMode;
  resolve: (o: BuildOutcome) => void;
  reject: (e: Error) => void;
};

const MAX_CACHE = 24;
/** Wall-clock deadline for a Worker job, including initialization and diagnostics. */
export const WORKER_TIMEOUT_MS = 60_000;
const cache = new Map<string, BuildOutcome>();
const inflight = new Map<string, Promise<BuildOutcome>>();
let worker: Worker | null = null;
let workerBroken = false;
let seq = 0;
let active: { id: number; job: Job; timer?: ReturnType<typeof setTimeout> } | null = null;
let queued: Job | null = null;

function remember(key: string, outcome: BuildOutcome) {
  cache.set(key, outcome);
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value as string;
    const dropped = cache.get(oldest)!;
    cache.delete(oldest);
    disposeResult(dropped.result);
  }
}

function settle(outcome?: BuildOutcome, error?: Error) {
  const a = active;
  if (!a) return;
  if (a.timer !== undefined) clearTimeout(a.timer);
  active = null;
  if (outcome) {
    remember(a.job.key, outcome);
    a.job.resolve(outcome);
  } else a.job.reject(error!);
  if (queued) {
    const next = queued;
    queued = null;
    run(next);
  }
}

function runHere(job: Job) {
  active = { id: ++seq, job };
  // не в текущем макротаске, чтобы интерфейс успел показать индикатор
  setTimeout(async () => {
    try {
      const t0 = performance.now();
      const options = job.cageMode === "experimental" ? await experimentalCageOptions() : undefined;
      const result = buildPart(job.def, job.params, registry, 0, options);
      const quality = inspectMeshQuality(result);
      settle({ result, quality, ms: performance.now() - t0 });
    } catch (err) {
      settle(undefined, err as Error);
    }
  }, 0);
}

function run(job: Job) {
  const w = ensureWorker();
  if (!w) {
    runHere(job);
    return;
  }
  const id = ++seq;
  active = { id, job };
  const req: BuildRequest = { id, partId: job.def.id, params: job.params, cageMode: job.cageMode };
  active.timer = setTimeout(() => {
    if (worker !== w || active?.id !== id) return;
    // A timeout could indicate a non-terminating build. Never repeat it on the UI thread.
    worker = null;
    w.terminate();
    settle(undefined, new Error("Превышено время сборки в Web Worker. Попробуйте изменить параметры или повторить сборку."));
  }, WORKER_TIMEOUT_MS);
  try {
    w.postMessage(req);
  } catch (err) {
    fallback(w, err);
  }
}

/** Восстанавливаем активное задание, не трогая очередь: settle запустит её позже. */
function fallback(failedWorker: Worker, reason: unknown) {
  if (worker !== failedWorker) return;
  console.warn("Web Worker сборки недоступен, переходим в основной поток:", reason);
  workerBroken = true;
  worker = null;
  failedWorker.terminate();
  const job = active?.job;
  if (active?.timer !== undefined) clearTimeout(active.timer);
  active = null;
  if (job) runHere(job);
  else if (queued) {
    const next = queued;
    queued = null;
    runHere(next);
  }
}

function ensureWorker(): Worker | null {
  if (worker || workerBroken) return worker;
  try {
    const current = new BuildWorker();
    worker = current;
    current.onmessage = (e: MessageEvent<BuildResponse>) => {
      if (worker !== current || !active) return;
      const m = e.data;
      if (!m || typeof m !== "object" || typeof m.id !== "number") {
        fallback(current, "Некорректный ответ Web Worker");
        return;
      }
      if (m.id !== active.id) return;
      if ("error" in m) settle(undefined, new Error(m.error));
      else {
        try {
          if (!Array.isArray(m.quality)) throw new Error("В ответе воркера нет диагностики сетки");
          settle({ result: deserializeResult(m.result), quality: m.quality, ms: m.ms });
        } catch (err) {
          settle(undefined, err instanceof Error ? err : new Error(String(err)));
        }
      }
    };
    current.onerror = (e) => fallback(current, e.message);
    current.onmessageerror = () => fallback(current, "Не удалось прочитать ответ Web Worker");
  } catch (err) {
    console.warn("Web Worker сборки недоступен:", err);
    workerBroken = true;
    worker = null;
  }
  return worker;
}

/**
 * Собирает модель (или возвращает её из кэша). key — ключ кэша: часть + параметры.
 * Отклоняется с BuildCancelled, если запрос вытеснен более новым.
 */
export function requestBuild(def: PartDef, params: Record<string, string | number>, key: string, cageMode: CageMode = "current"): Promise<BuildOutcome> {
  // The mode is part of the cache and inflight identity even if the caller reuses key.
  key = JSON.stringify([cageMode, key]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return Promise.resolve(hit);
  }
  const again = inflight.get(key);
  if (again) return again;
  const promise = new Promise<BuildOutcome>((resolve, reject) => {
    const job: Job = { key, def, params, cageMode, resolve, reject };
    if (active) {
      queued?.reject(new BuildCancelled());
      queued = job;
    } else run(job);
  });
  inflight.set(key, promise);
  const done = () => {
    if (inflight.get(key) === promise) inflight.delete(key);
  };
  promise.then(done, done);
  return promise;
}

// запускаем воркер заранее, чтобы он загрузился параллельно с первым рендером
ensureWorker();
