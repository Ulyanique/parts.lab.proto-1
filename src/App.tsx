import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { registry } from "./catalog";
import { defaultParams } from "./engine/build";
import { BuildCancelled, requestBuild } from "./engine/buildClient";
import { cageExperimentEnabled } from "@/engine/cageFeature";
import type { CageMode } from "./engine/buildProtocol";
import { exportModel, ExportKind } from "./engine/export";
import { normalizeParams } from "./engine/params";
import { computeStats } from "./engine/stats";
import type { BuildResult } from "./engine/types";
import type { MeshIssue } from "./engine/quality";
import type { Stage, SectionAxis } from "./render/Stage";
import { buildHash, readUrl, UrlState } from "./state/url";
import Sidebar from "./components/Sidebar";
import Inspector from "./components/Inspector";
import Viewport from "./components/Viewport";

const readState = (): UrlState => readUrl(location.hash, registry, localStorage.getItem("part") ?? "iso4017");

export default function App() {
  const [state, setState] = useState<UrlState>(readState);
  const { partId, store } = state;
  const def = registry[partId];
  const params = useMemo(() => normalizeParams(def, { ...defaultParams(def), ...(store[partId] ?? {}) }), [def, store, partId]);

  // результат последней завершённой сборки: key, модель, ошибка, время
  const [built, setBuilt] = useState<{ key: string; result: BuildResult | null; error: string | null; ms: number; quality: MeshIssue[] } | null>(null);
  const [retry, setRetry] = useState(0);
  const lastPart = useRef<string>("");
  const [keepView, setKeepView] = useState(false);
  const [panel, setPanel] = useState<"catalog" | "inspector" | null>(null);
  const catalogButton = useRef<HTMLButtonElement>(null);
  const inspectorButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!panel) return;
    if (window.matchMedia("(max-width: 1279px)").matches) closeButton.current?.focus();
    const media = window.matchMedia("(max-width: 1279px)");
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPanel(null);
        (panel === "catalog" ? catalogButton : inspectorButton).current?.focus();
      } else if (event.key === "Tab" && media.matches) {
        const drawer = document.getElementById(`${panel === "catalog" ? "catalog" : "inspector"}-panel`);
        const controls = [...(drawer?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])') ?? [])]
          .filter((element) => element.getClientRects().length > 0);
        if (!controls.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !drawer?.contains(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }
    };
    const onResize = () => { if (!media.matches) setPanel(null); };
    window.addEventListener("keydown", onKey);
    media.addEventListener("change", onResize);
    return () => { window.removeEventListener("keydown", onKey); media.removeEventListener("change", onResize); };
  }, [panel]);

  const [wire, setWire] = useState(false);
  const [ao, setAO] = useState(false);
  const [section, setSection] = useState<{ on: boolean; axis: SectionAxis; t: number }>({ on: false, axis: "y", t: 0 });
  const [explode, setExplode] = useState(0);
  const stage = useRef<Stage | null>(null);
  // Only the separately built test application exposes this opt-in; never persisted.
  const [testCageEnabled, setTestCageEnabled] = useState(false);
  const supportsCageTest = cageExperimentEnabled && (partId === "brg_cage" || partId === "brg_6000");
  const cageMode: CageMode = supportsCageTest && testCageEnabled ? "experimental" : "current";

  const key = JSON.stringify([partId, params, cageMode]);

  const busy = !built || built.key !== key;
  const result = built?.result ?? null;
  const error = built && built.key === key ? built.error : null;
  const ms = built?.ms ?? 0;

  // сборка модели в Web Worker; устаревший результат игнорируется
  useEffect(() => {
    let cancelled = false;
    requestBuild(def, params, key, cageMode).then(
      ({ result: r, ms: buildMs, quality }) => {
        if (cancelled) return;
        setKeepView(lastPart.current === partId);
        lastPart.current = partId;
        setBuilt({ key, result: r, error: null, ms: buildMs, quality });
      },
      (e: unknown) => {
        if (cancelled || e instanceof BuildCancelled) return;
        console.error(e);
        // старая модель не соответствует параметрам — не показываем её
        setBuilt({ key, result: null, error: (e as Error).message, ms: 0, quality: [] });
      }
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, retry]);

  // адрес страницы отражает деталь и параметры
  useEffect(() => {
    const hash = buildHash(def, params);
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }, [def, params]);

  useEffect(() => {
    const onNav = () => setState(readState());
    addEventListener("popstate", onNav);
    addEventListener("hashchange", onNav);
    return () => {
      removeEventListener("popstate", onNav);
      removeEventListener("hashchange", onNav);
    };
  }, []);

  const stats = useMemo(() => (result ? computeStats(result) : null), [result]);

  const select = (id: string) => {
    if (id === partId) return;
    localStorage.setItem("part", id);
    history.pushState(null, "", `#${id}`);
    setExplode(0);
    setSection((s) => ({ ...s, on: false }));
    setState((s) => ({ partId: id, store: s.store }));
  };

  const setParam = useCallback(
    (id: string, v: string | number) => setState((s) => ({ ...s, store: { ...s.store, [partId]: { ...params, [id]: v } } })),
    [partId, params]
  );

  const resetParams = () =>
    setState((s) => {
      const next = { ...s.store };
      delete next[partId];
      return { ...s, store: next };
    });

  // Never label or export an older test-mode result as the newly selected mode.
  const shown = result && result.def.id === partId && (!cageExperimentEnabled || !busy) ? result : null;

  const doExport = (k: ExportKind) => shown && stats && exportModel(k, shown, stats);
  const snapshot = () => {
    if (!stage.current || !shown) return;
    const a = document.createElement("a");
    a.href = stage.current.snapshot();
    a.download = `${shown.designation.replace(/[^\p{L}\p{N}._×-]+/gu, "_")}.png`;
    a.click();
  };

  return (
    <div className="app-shell">
      {panel && <button className="panel-backdrop" aria-label="Закрыть панель" onClick={() => { setPanel(null); (panel === "catalog" ? catalogButton : inspectorButton).current?.focus(); }} tabIndex={-1} />}
      <div id="catalog-panel" className={`side-panel catalog-panel ${panel === "catalog" ? "panel-open" : ""}`} role={panel === "catalog" ? "dialog" : undefined} aria-modal={panel === "catalog" ? true : undefined} aria-label={panel === "catalog" ? "Каталог деталей" : undefined}>
        {panel === "catalog" && <button ref={closeButton} className="panel-close btn" onClick={() => { setPanel(null); catalogButton.current?.focus(); }}>Закрыть каталог</button>}
        <Sidebar current={partId} onSelect={(id) => { select(id); setPanel(null); catalogButton.current?.focus(); }} />
      </div>

      <main className="relative flex-1 min-w-0 viewport-bg">
        <div className="mobile-panel-controls">
          <button ref={catalogButton} className="btn" aria-controls="catalog-panel" aria-expanded={panel === "catalog"} onClick={() => setPanel(panel === "catalog" ? null : "catalog")}>Каталог</button>
          <button ref={inspectorButton} className="btn" aria-controls="inspector-panel" aria-expanded={panel === "inspector"} onClick={() => setPanel(panel === "inspector" ? null : "inspector")}>Параметры</button>
        </div>
        <Viewport result={shown} keepView={keepView} wire={wire} ao={ao} section={section} explode={explode} onStage={(s) => (stage.current = s)} />

        {/* заголовок */}
        <div className="model-title absolute left-6 top-5 pointer-events-none select-none">
          <div className="label mb-1.5">{def.standards.map((s) => s.code).join("  ·  ")}</div>
          <div className="text-[20px] font-light tracking-tight text-ink">{shown?.designation ?? def.title}</div>
          {!busy && !!built?.quality.length && (
            <button className="model-quality btn" onClick={() => {
              if (window.matchMedia("(max-width: 1279px)").matches) setPanel("inspector");
              else document.getElementById("quality-warning")?.scrollIntoView({ block: "nearest" });
            }}>⚠ Дефекты сетки</button>
          )}
        </div>

        {busy && (
          <div className="model-busy absolute right-6 top-5 flex items-center gap-2 text-[10px] mono text-dim"><span className="spinner" />генерация модели</div>
        )}
        {/* панель инструментов */}
        <div className="model-toolbar absolute left-1/2 -translate-x-1/2 bottom-5 flex items-end gap-px bg-[#0d0e0f]/90 backdrop-blur border border-line">
          <div className="flex items-center gap-1.5 p-2">
            <button className="btn" data-on={wire} aria-pressed={wire} onClick={() => setWire(!wire)}>Каркас</button>
            <button className="btn" data-on={section.on} aria-pressed={section.on} onClick={() => setSection({ ...section, on: !section.on })}>Сечение</button>
            <button className="btn" data-on={ao} aria-pressed={ao} title="Экранное затенение (отключается в каркасе и сечении)" onClick={() => setAO(!ao)}>AO</button>
            <button className="btn" onClick={() => stage.current?.resetView()}>Вид</button>
          </div>
          {section.on && (
            <div className="flex items-center gap-3 p-2 pl-3 border-l border-line">
              <div className="flex gap-1">
                {(["y", "x", "z"] as SectionAxis[]).map((a) => (
                  <button key={a} className="btn mono w-7 !px-0 uppercase" aria-label={`Ось сечения ${a.toUpperCase()}`} aria-pressed={section.axis === a} data-on={section.axis === a} onClick={() => setSection({ ...section, axis: a })}>{a}</button>
                ))}
              </div>
              <div className="w-28"><input aria-label="Положение сечения" type="range" min={-1} max={1} step={0.01} value={section.t} onChange={(e) => setSection({ ...section, t: parseFloat(e.target.value) })} /></div>
            </div>
          )}
          {def.assembly && (
            <div className="flex items-center gap-3 p-2 pl-3 border-l border-line">
              <span className="label">Разнесение</span>
              <div className="w-28"><input aria-label="Разнесение компонентов" type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(parseFloat(e.target.value))} /></div>
            </div>
          )}
        </div>

        <div className="model-hint absolute left-6 bottom-6 mono text-[10px] text-faint pointer-events-none select-none leading-relaxed">
          ЛКМ — вращение · ПКМ — сдвиг · колесо — масштаб<br />ось детали Z → вертикаль
        </div>
      </main>

      <div id="inspector-panel" className={`side-panel inspector-panel ${panel === "inspector" ? "panel-open" : ""}`} role={panel === "inspector" ? "dialog" : undefined} aria-modal={panel === "inspector" ? true : undefined} aria-label={panel === "inspector" ? "Параметры детали" : undefined}>
        {panel === "inspector" && <button ref={closeButton} className="panel-close btn" onClick={() => { setPanel(null); inspectorButton.current?.focus(); }}>Закрыть параметры</button>}
        <Inspector
          def={def}
          params={params}
          setParam={setParam}
          onReset={resetParams}
          result={shown}
          stats={shown ? stats : null}
          quality={!busy && shown ? built?.quality ?? [] : []}
          busy={busy}
          error={error}
          genMs={ms}
          onExport={doExport}
          onSnapshot={snapshot}
          onRetry={() => { setBuilt(null); setRetry((n) => n + 1); }}
          cageExperiment={cageExperimentEnabled ? { available: supportsCageTest, enabled: testCageEnabled, onChange: setTestCageEnabled } : undefined}
        />
      </div>
    </div>
  );
}
