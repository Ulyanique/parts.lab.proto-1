import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { registry } from "./catalog";
import { buildPart, defaultParams } from "./engine/build";
import { exportModel, ExportKind } from "./engine/export";
import { normalizeParams } from "./engine/params";
import { computeStats } from "./engine/stats";
import type { BuildResult } from "./engine/types";
import type { Stage, SectionAxis } from "./render/Stage";
import Sidebar from "./components/Sidebar";
import Inspector from "./components/Inspector";
import Viewport from "./components/Viewport";

const cache = new Map<string, BuildResult>();

export default function App() {
  const [partId, setPartId] = useState<string>(() => localStorage.getItem("part") && registry[localStorage.getItem("part")!] ? localStorage.getItem("part")! : "iso4017");
  const [store, setStore] = useState<Record<string, Record<string, string | number>>>({});
  const def = registry[partId];
  const params = useMemo(() => normalizeParams(def, { ...defaultParams(def), ...(store[partId] ?? {}) }), [def, store, partId]);

  const [result, setResult] = useState<BuildResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ms, setMs] = useState(0);
  const lastPart = useRef<string>("");
  const [keepView, setKeepView] = useState(false);

  const [wire, setWire] = useState(false);
  const [section, setSection] = useState<{ on: boolean; axis: SectionAxis; t: number }>({ on: false, axis: "y", t: 0 });
  const [explode, setExplode] = useState(0);
  const stage = useRef<Stage | null>(null);

  const key = partId + JSON.stringify(params);

  useEffect(() => {
    setBusy(true);
    const h = setTimeout(() => {
      try {
        let r = cache.get(key);
        const t0 = performance.now();
        if (!r) {
          r = buildPart(def, params, registry);
          cache.set(key, r);
          if (cache.size > 24) cache.delete(cache.keys().next().value!);
        }
        setMs(performance.now() - t0);
        setKeepView(lastPart.current === partId);
        lastPart.current = partId;
        setError(null);
        setResult(r);
      } catch (e) {
        console.error(e);
        setError((e as Error).message);
      }
      setBusy(false);
    }, 30);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const stats = useMemo(() => (result ? computeStats(result) : null), [result]);

  const select = (id: string) => {
    localStorage.setItem("part", id);
    setExplode(0);
    setSection((s) => ({ ...s, on: false }));
    setPartId(id);
  };

  const setParam = useCallback(
    (id: string, v: string | number) => setStore((s) => ({ ...s, [partId]: { ...(s[partId] ?? {}), ...params, [id]: v } })),
    [partId, params]
  );

  const doExport = (k: ExportKind) => result && stats && exportModel(k, result, stats);
  const snapshot = () => {
    if (!stage.current || !result) return;
    const a = document.createElement("a");
    a.href = stage.current.snapshot();
    a.download = `${result.designation.replace(/[^\p{L}\p{N}._×-]+/gu, "_")}.png`;
    a.click();
  };

  const shown = result && result.def.id === partId ? result : null;

  return (
    <div className="h-full flex">
      <Sidebar current={partId} onSelect={select} />

      <main className="relative flex-1 min-w-0 viewport-bg">
        <Viewport result={result} keepView={keepView} wire={wire} section={section} explode={explode} onStage={(s) => (stage.current = s)} />

        {/* заголовок */}
        <div className="absolute left-6 top-5 pointer-events-none select-none">
          <div className="label mb-1.5">{def.standards.map((s) => s.code).join("  ·  ")}</div>
          <div className="text-[20px] font-light tracking-tight text-ink">{shown?.designation ?? def.title}</div>
        </div>

        {busy && (
          <div className="absolute right-6 top-5 flex items-center gap-2 text-[10px] mono text-dim"><span className="spinner" />генерация модели</div>
        )}

        {/* панель инструментов */}
        <div className="absolute left-1/2 -translate-x-1/2 bottom-5 flex items-end gap-px bg-[#0d0e0f]/90 backdrop-blur border border-line">
          <div className="flex items-center gap-1.5 p-2">
            <button className="btn" data-on={wire} onClick={() => setWire(!wire)}>Каркас</button>
            <button className="btn" data-on={section.on} onClick={() => setSection({ ...section, on: !section.on })}>Сечение</button>
            <button className="btn" onClick={() => stage.current?.resetView()}>Вид</button>
          </div>
          {section.on && (
            <div className="flex items-center gap-3 p-2 pl-3 border-l border-line">
              <div className="flex gap-1">
                {(["y", "x", "z"] as SectionAxis[]).map((a) => (
                  <button key={a} className="btn mono w-7 !px-0 uppercase" data-on={section.axis === a} onClick={() => setSection({ ...section, axis: a })}>{a}</button>
                ))}
              </div>
              <div className="w-28"><input type="range" min={-1} max={1} step={0.01} value={section.t} onChange={(e) => setSection({ ...section, t: parseFloat(e.target.value) })} /></div>
            </div>
          )}
          {def.assembly && (
            <div className="flex items-center gap-3 p-2 pl-3 border-l border-line">
              <span className="label">Разнесение</span>
              <div className="w-28"><input type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(parseFloat(e.target.value))} /></div>
            </div>
          )}
        </div>

        <div className="absolute left-6 bottom-6 mono text-[10px] text-faint pointer-events-none select-none leading-relaxed">
          ЛКМ — вращение · ПКМ — сдвиг · колесо — масштаб<br />ось детали Z → вертикаль
        </div>
      </main>

      <Inspector
        def={def}
        params={params}
        setParam={setParam}
        result={shown}
        stats={shown ? stats : null}
        busy={busy}
        error={error}
        genMs={ms}
        onExport={doExport}
        onSnapshot={snapshot}
      />
    </div>
  );
}
