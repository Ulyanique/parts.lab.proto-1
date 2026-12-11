import { useId, useState } from "react";
import { MAT_DATA } from "../engine/materialData";
import { optLabel, optValue, paramOptions } from "../engine/params";
import type { Stats } from "../engine/stats";
import type { MeshIssue } from "../engine/quality";
import type { BuildResult, ParamDef, PartDef } from "../engine/types";
import type { ExportKind } from "../engine/export";
import { fmt } from "../utils/format";

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="px-5 py-4 border-b border-line">
      <div className="flex items-center justify-between mb-3">
        <div className="label">{title}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

function NumberField({ p, id, describedBy, value, onChange }: { p: ParamDef; id: string; describedBy?: string; value: number; onChange: (v: number) => void }) {
  return (
    <input
      key={value}
      id={id}
      aria-describedby={describedBy}
      type="number"
      className="field"
      defaultValue={value}
      min={typeof p.min === "number" ? p.min : undefined}
      max={typeof p.max === "number" ? p.max : undefined}
      step={p.step ?? 1}
      onBlur={(e) => {
        const v = parseFloat(e.target.value);
        if (isFinite(v) && v !== value) onChange(v);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

interface Props {
  def: PartDef;
  params: Record<string, string | number>;
  setParam: (id: string, v: string | number) => void;
  onReset: () => void;
  result: BuildResult | null;
  stats: Stats | null;
  quality: MeshIssue[];
  busy: boolean;
  error: string | null;
  genMs: number;
  onExport: (k: ExportKind) => void;
  onSnapshot: () => void;
  onRetry: () => void;
  cageExperiment?: { available: boolean; enabled: boolean; onChange: (enabled: boolean) => void };
}

export default function Inspector({ def, params, setParam, onReset, result, stats, quality, busy, error, genMs, onExport, onSnapshot, onRetry, cageExperiment }: Props) {
  const [showAll, setShowAll] = useState(false);
  const fieldIdPrefix = useId();
  const matId = String(params.material ?? def.material ?? def.materials?.[0] ?? "");
  const single = !def.assembly && def.materials && def.materials.length > 0;

  return (
    <aside className="w-[332px] shrink-0 border-l border-line bg-panel flex flex-col min-h-0">
      <div className="px-5 pt-5 pb-4 border-b border-line">
        <div className="label mb-2">Деталь</div>
        <div className="text-[14px] leading-snug text-ink">{def.title}</div>
        <div className="mt-1 text-[11px] text-dim leading-snug">{def.subtitle}</div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {cageExperiment && (
          <section className="px-5 py-4 border-b border-line text-[11px] leading-relaxed text-ink" aria-label="Ограниченный испытательный стенд">
            <strong className="text-accent">Испытательная сборка — не для производства</strong>
            <p className="text-dim">Экспериментальная геометрия изменяет экспорт и не подтверждена для изготовления. При ошибке явно вернитесь к обычному ядру.</p>
            {cageExperiment.available && <label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={cageExperiment.enabled} onChange={(e) => cageExperiment.onChange(e.target.checked)} />Экспериментальный сепаратор Manifold</label>}
          </section>
        )}
        {quality.length > 0 && (
          <div id="quality-warning" role="status" className="px-5 py-4 border-b border-line text-[11px] leading-relaxed text-ink">
            <div className="text-accent font-medium mb-1">Предупреждение: дефекты сетки</div>
            {quality.map((issue, i) => (
              <div key={`${issue.body}-${i}`}>
                {issue.body}: {[
                  issue.open ? `открытые рёбра: ${issue.open}` : "",
                  issue.multi ? `не-манифолдные направленные рёбра: ${issue.multi}` : "",
                  issue.degenerate ? `вырождаются при сварке: ${issue.degenerate}` : "",
                  issue.twins ? `пары совпадающих треугольников: ${issue.twins}` : "",
                ].filter(Boolean).join("; ")}.
              </div>
            ))}
            <p className="mt-1 text-dim">Проверка по допуску сварки; возможны проблемы при экспорте. Пересечения и z-fighting не проверяются.</p>
          </div>
        )}
        <Section
          title="Параметры"
          right={
            <button className="text-[10px] text-dim hover:text-ink" onClick={onReset} title="Вернуть значения по умолчанию">
              сбросить
            </button>
          }
        >
          <div className="space-y-3">
            {def.params.filter((p) => !p.hidden).map((p) => {
              const v = params[p.id];
              const id = `${fieldIdPrefix}-param-${p.id}`;
              const describedBy = p.unit ? `${id}-unit` : undefined;
              return (
                <div key={p.id}>
                  <div className="flex justify-between mb-1">
                    <label htmlFor={id} className="text-[11px] text-dim">{p.label}</label>
                    {p.unit && <span id={describedBy} className="mono text-[10px] text-faint">{p.unit}</span>}
                  </div>
                  {p.type === "number" ? (
                    <NumberField p={p} id={id} describedBy={describedBy} value={Number(v)} onChange={(x) => setParam(p.id, x)} />
                  ) : (
                    <select
                      id={id}
                      aria-describedby={describedBy}
                      className="field"
                      value={String(v)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setParam(p.id, p.type === "choice" ? Number(raw) : raw);
                      }}
                    >
                      {paramOptions(def, params, p).map((o) => (
                        <option key={String(optValue(o))} value={String(optValue(o))}>
                          {optLabel(o)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
            {single && (
              <div>
                <label htmlFor={`${fieldIdPrefix}-material`} className="block text-[11px] text-dim mb-1">Материал</label>
                <select id={`${fieldIdPrefix}-material`} className="field" value={matId} onChange={(e) => setParam("material", e.target.value)}>
                  {def.materials!.map((m) => (
                    <option key={m} value={m}>{MAT_DATA[m]?.name ?? m}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </Section>

        <Section title="Стандарты">
          <ul className="space-y-1.5">
            {def.standards.map((s) => (
              <li key={s.code} className="flex items-baseline justify-between gap-3">
                <span className="mono text-[12px] text-ink">{s.code}</span>
                {s.note && <span className="text-[10px] text-faint text-right">{s.note}</span>}
              </li>
            ))}
          </ul>
          {def.note && <p className="mt-3 text-[11px] leading-relaxed text-dim">{def.note}</p>}
        </Section>

        {result && (
          <Section
            title="Размеры, мм"
            right={result.dims.length > 8 && <button className="text-[10px] text-dim hover:text-ink" onClick={() => setShowAll(!showAll)}>{showAll ? "свернуть" : "все"}</button>}
          >
            <table className="w-full">
              <tbody>
                {(showAll ? result.dims : result.dims.slice(0, 8)).map((d) => (
                  <tr key={d.k} className="border-t border-line first:border-t-0">
                    <td className="py-1.5 w-9 mono text-[12px] text-ink">{d.k}</td>
                    <td className="py-1.5 text-[11px] text-dim pr-2">{d.name}</td>
                    <td className="py-1.5 mono text-[12px] text-right text-ink whitespace-nowrap">
                      {fmt(d.value)}
                      {d.unit && d.unit !== "мм" ? <span className="text-faint"> {d.unit}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        )}

        {stats && result && (
          <Section title="Массо-габаритные">
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-[11px]">
              <dt className="text-dim">Масса</dt>
              <dd className="mono text-[12px] text-right">{stats.mass >= 1000 ? `${fmt(stats.mass / 1000, 3)} кг` : `${fmt(stats.mass, 2)} г`}</dd>
              <dt className="text-dim">Объём</dt>
              <dd className="mono text-[12px] text-right">{fmt(stats.volume / 1000, 3)} см³</dd>
              <dt className="text-dim">Габариты X × Y × Z</dt>
              <dd className="mono text-[12px] text-right">{stats.size.map((x) => fmt(x, 2)).join(" × ")}</dd>
              <dt className="text-dim">Треугольников</dt>
              <dd className="mono text-[12px] text-right">{stats.tris.toLocaleString("ru-RU")}</dd>
            </dl>
            {result.isAssembly && (
              <table className="w-full mt-4">
                <thead>
                  <tr className="text-left"><th className="label pb-1.5 font-normal">Компонент</th><th className="label pb-1.5 font-normal text-right">шт</th><th className="label pb-1.5 font-normal text-right">г</th></tr>
                </thead>
                <tbody>
                  {stats.parts.map((p, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-1.5 pr-2">
                        <div className="text-[11px] text-ink">{p.name}</div>
                        <div className="text-[10px] text-faint">{MAT_DATA[p.material]?.name ?? p.material}</div>
                      </td>
                      <td className="py-1.5 mono text-[11px] text-right">{p.count}</td>
                      <td className="py-1.5 mono text-[11px] text-right">{fmt(p.mass, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        )}
      </div>

      <div className="border-t border-line px-5 py-4">
        <div className="flex items-center justify-between mb-3">
          <div className="label">Экспорт</div>
          <div className="flex items-center gap-2 text-[10px] text-faint mono">
            {busy ? <><span className="spinner" />генерация</> : result ? `${fmt(genMs, 0)} мс` : ""}
          </div>
        </div>
        {error && <div className="mb-3"><div role="alert" className="text-[11px] text-accent leading-snug">{error}</div><button className="btn mt-2" onClick={onRetry}>Повторить сборку</button></div>}
        <div className="grid grid-cols-5 gap-1.5">
          {(["stl", "obj", "glb", "json"] as ExportKind[]).map((k) => (
            <button key={k} className="btn mono uppercase" disabled={!result || busy} onClick={() => onExport(k)}>{k}</button>
          ))}
          <button className="btn mono uppercase" disabled={!result || busy} onClick={onSnapshot}>png</button>
        </div>
        <p className="mt-2.5 text-[10px] leading-snug text-faint">STL/OBJ — мм, ось детали Z, все тела сборки. GLB — PBR-материалы, метры, Y-up.</p>
      </div>
    </aside>
  );
}
