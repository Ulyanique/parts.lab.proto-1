import { useMemo, useState } from "react";
import pkg from "../../package.json";
import { CATEGORIES, PART_IDS, registry } from "../catalog";

export default function Sidebar({ current, onSelect }: { current: string; onSelect: (id: string) => void }) {
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const parts = PART_IDS.map((id) => registry[id]);
    return CATEGORIES.map((c) => ({
      ...c,
      items: parts.filter(
        (p) =>
          p.category === c.id &&
          (!ql || p.title.toLowerCase().includes(ql) || p.standards.some((s) => s.code.toLowerCase().includes(ql)) || p.id.includes(ql))
      ),
    })).filter((g) => g.items.length);
  }, [q]);

  return (
    <aside className="w-[292px] shrink-0 border-r border-line bg-panel flex flex-col min-h-0">
      <div className="px-5 pt-5 pb-4 border-b border-line">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[13px] font-medium tracking-[0.02em] text-ink">Каталог деталей</h1>
          <span className="mono text-[10px] text-faint">v{pkg.version}</span>
        </div>
        <p className="mt-1 text-[11px] text-dim leading-snug">Параметрический генератор · ISO / DIN / ГОСТ</p>
        <input className="field mt-4" aria-label="Поиск в каталоге" placeholder="Поиск: 4017, DIN 912, подшипник…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <nav className="flex-1 overflow-y-auto py-2">
        {groups.map((g) => (
          <div key={g.id} className="mb-2">
            <div className="label px-5 py-2">{g.name}</div>
            {g.items.map((p) => {
              const on = p.id === current;
              return (
                <button
                  key={p.id}
                  onClick={() => onSelect(p.id)}
                  className={`w-full text-left px-5 py-2 border-l-2 transition-colors ${on ? "border-accent bg-[#17181a]" : "border-transparent hover:bg-[#141517]"}`}
                >
                  <div className={`text-[12px] leading-snug ${on ? "text-ink" : "text-[#aeb3b8]"}`}>{p.title}</div>
                  <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 items-center">
                    {p.standards.slice(0, 3).map((s) => (
                      <span key={s.code} className="mono text-[10px] text-dim">{s.code}</span>
                    ))}
                    {p.assembly && <span className="mono text-[9px] px-1 border border-line2 text-dim uppercase tracking-wider">сборка</span>}
                  </div>
                </button>
              );
            })}
          </div>
        ))}
        {!groups.length && <div className="px-5 py-6 text-dim">Ничего не найдено</div>}
      </nav>
      <div className="px-5 py-3 border-t border-line text-[10px] text-faint leading-relaxed">
        Каталог расширяется добавлением JSON-файла в <span className="mono">src/catalog</span>
      </div>
    </aside>
  );
}
