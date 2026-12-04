import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartDef } from "./types";

const mocks = vi.hoisted(() => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: { message: string }) => void) | null = null;
    onmessageerror: (() => void) | null = null;
    postMessage = vi.fn((_message: unknown) => {});
    terminate = vi.fn();
    constructor() { FakeWorker.instances.push(this); }
  }
  return {
    FakeWorker,
    build: vi.fn((def: { id: string }) => ({ def, bodies: [], designation: def.id })),
    deserialize: vi.fn((data: unknown) => data),
    dispose: vi.fn(),
    prepare: vi.fn(async () => ({ cageBuilder: () => null })),
  };
});

vi.mock("../catalog", () => ({ registry: {} }));
vi.mock("./build", () => ({ buildPart: mocks.build }));
vi.mock("./transfer", () => ({ deserializeResult: mocks.deserialize, disposeResult: mocks.dispose }));
vi.mock("./build.worker?worker&inline", () => ({ default: mocks.FakeWorker }));
vi.mock("@/engine/cageFeature", () => ({ experimentalCageOptions: mocks.prepare }));

const def = (id: string) => ({ id }) as PartDef;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  mocks.FakeWorker.instances.length = 0;
  mocks.build.mockReset().mockImplementation((part: { id: string }) => ({ def: part, bodies: [], designation: part.id }));
  mocks.deserialize.mockReset().mockImplementation((data: unknown) => data);
  mocks.dispose.mockClear();
  mocks.prepare.mockReset().mockResolvedValue({ cageBuilder: () => null });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("клиент сборки", () => {
  it("разделяет кэш и очередь по режиму, даже если ключ одинаковый", async () => {
    const { requestBuild } = await import("./buildClient");
    const worker = mocks.FakeWorker.instances[0];
    const current = requestBuild(def("a"), {}, "same", "current");
    const experimental = requestBuild(def("a"), {}, "same", "experimental");
    expect(worker.postMessage.mock.calls[0][0]).toMatchObject({ id: 1, cageMode: "current" });
    worker.onmessage?.({ data: { id: 1, ms: 1, quality: [], result: { def: { id: "old" }, bodies: [] } } });
    expect((await current).result.def.id).toBe("old");
    expect(worker.postMessage.mock.calls[1][0]).toMatchObject({ id: 2, cageMode: "experimental" });
    worker.onmessage?.({ data: { id: 2, ms: 1, quality: [], result: { def: { id: "candidate" }, bodies: [] } } });
    expect((await experimental).result.def.id).toBe("candidate");
    expect((await requestBuild(def("a"), {}, "same", "current")).result.def.id).toBe("old");
    expect((await requestBuild(def("a"), {}, "same", "experimental")).result.def.id).toBe("candidate");
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
  });

  it("при отказе WASM не подменяет эксперимент обычным ядром и продолжает очередь", async () => {
    const { requestBuild } = await import("./buildClient");
    mocks.prepare.mockRejectedValueOnce(new Error("WASM заблокирован"));
    const worker = mocks.FakeWorker.instances[0];
    const experimental = requestBuild(def("a"), {}, "same", "experimental");
    const rejected = expect(experimental).rejects.toThrow("WASM заблокирован");
    const current = requestBuild(def("a"), {}, "same", "current");
    worker.onerror?.({ message: "Worker недоступен" });
    await vi.runAllTimersAsync();
    await rejected;
    expect((await current).result.def.id).toBe("a");
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
    expect(mocks.build).toHaveBeenCalledTimes(1);
  });
  it("после ошибки воркера последовательно выполняет активную и ожидающую сборки", async () => {
    const { requestBuild } = await import("./buildClient");
    const a = requestBuild(def("a"), {}, "a");
    const b = requestBuild(def("b"), {}, "b");
    const worker = mocks.FakeWorker.instances[0];
    worker.onerror?.({ message: "ошибка" });
    await vi.runAllTimersAsync();
    expect((await a).result.def.id).toBe("a");
    expect((await b).result.def.id).toBe("b");
    expect(mocks.build.mock.calls.map(([part]) => part.id)).toEqual(["a", "b"]);
    expect(worker.terminate).toHaveBeenCalledOnce();
    worker.onerror?.({ message: "устаревшее событие" });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("после ошибки локальной сборки продолжает ожидающее задание", async () => {
    const { requestBuild } = await import("./buildClient");
    mocks.build.mockImplementationOnce(() => { throw new Error("ошибка сборки"); });
    const a = requestBuild(def("a"), {}, "a");
    const rejected = expect(a).rejects.toThrow("ошибка сборки");
    const b = requestBuild(def("b"), {}, "b");
    mocks.FakeWorker.instances[0].onerror?.({ message: "ошибка" });
    await vi.runAllTimersAsync();
    await rejected;
    expect((await b).result.def.id).toBe("b");
  });

  it("не теряет очередь, когда повторный запрос заменяет ожидающий", async () => {
    const { requestBuild, BuildCancelled } = await import("./buildClient");
    const a = requestBuild(def("a"), {}, "a");
    const b = requestBuild(def("b"), {}, "b");
    const rejected = expect(b).rejects.toBeInstanceOf(BuildCancelled);
    const c = requestBuild(def("c"), {}, "c");
    mocks.FakeWorker.instances[0].onmessageerror?.();
    await vi.runAllTimersAsync();
    await rejected;
    expect((await a).result.def.id).toBe("a");
    expect((await c).result.def.id).toBe("c");
    expect(mocks.build.mock.calls.map(([part]) => part.id)).toEqual(["a", "c"]);
  });

  it("перезапускает активное задание при некорректном сообщении", async () => {
    const { requestBuild } = await import("./buildClient");
    const a = requestBuild(def("a"), {}, "a");
    const worker = mocks.FakeWorker.instances[0];
    worker.onmessage?.({ data: null });
    await vi.runAllTimersAsync();
    expect((await a).result.def.id).toBe("a");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("восстанавливается при исключении postMessage", async () => {
    const { requestBuild } = await import("./buildClient");
    const a = requestBuild(def("a"), {}, "a");
    const worker = mocks.FakeWorker.instances[0];
    worker.postMessage.mockImplementation(() => { throw new Error("clone error"); });
    const b = requestBuild(def("b"), {}, "b");
    worker.onmessage?.({ data: { id: 1, ms: 0, quality: [], result: { def: { id: "a" }, bodies: [] } } });
    await vi.runAllTimersAsync();
    expect((await a).result.def.id).toBe("a");
    expect((await b).result.def.id).toBe("b");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("сохраняет диагностику воркера вместе с результатом в кэше", async () => {
    const { requestBuild } = await import("./buildClient");
    const a = requestBuild(def("a"), {}, "a");
    const quality = [{ body: "корпус", open: 2, multi: 4, degenerate: 0, twins: 0 }];
    const worker = mocks.FakeWorker.instances[0];
    worker.onmessage?.({ data: { id: 1, ms: 1, quality, result: { def: { id: "a" }, bodies: [] } } });
    expect((await a).quality).toEqual(quality);
    expect((await requestBuild(def("a"), {}, "a")).quality).toEqual(quality);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it("отклоняет повреждённый ответ и продолжает очередь", async () => {
    const { requestBuild } = await import("./buildClient");
    mocks.deserialize.mockImplementationOnce(() => { throw new Error("broken response"); });
    const a = requestBuild(def("a"), {}, "a");
    const rejected = expect(a).rejects.toThrow("broken response");
    const b = requestBuild(def("b"), {}, "b");
    const worker = mocks.FakeWorker.instances[0];
    worker.onmessage?.({ data: { id: 99, ms: 0, quality: [], result: {} } });
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    worker.onmessage?.({ data: { id: 1, ms: 0, quality: [], result: {} } });
    await rejected;
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    worker.onmessage?.({ data: { id: 2, ms: 1, quality: [], result: { def: { id: "b" }, bodies: [] } } });
    expect((await b).result.def.id).toBe("b");
  });
});
