import fs from "node:fs";
import path from "node:path";
import { buildPart, defaultParams } from "../src/engine/build";
import { normalizeParams, paramOptions, optValue } from "../src/engine/params";
import { analyzeTopology } from "../src/engine/topology";
const dir = path.resolve("src/catalog");
const reg: Record<string, any> = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); reg[j.id] = j; }
let bad = 0, n = 0, openVariants = 0;
/** открытые рёбра по всем телам варианта (общая геометрия считается один раз) */
function openEdges(r: ReturnType<typeof buildPart>) {
  const seen = new Set<unknown>();
  let open = 0;
  for (const b of r.bodies) { if (seen.has(b.geo)) continue; seen.add(b.geo); open += analyzeTopology(b.geo).open; }
  return open;
}
for (const id of Object.keys(reg)) {
  const def = reg[id]; if (!def.table) continue;
  for (const size of Object.keys(def.table)) {
    const variants: any[] = [{ size }];
    const lp = def.params.find((p: any) => p.id === "length");
    if (lp) { const opts = paramOptions(def, normalizeParams(def, { ...defaultParams(def), size }), lp).map(optValue); variants.length = 0; for (const l of [opts[0], opts[Math.floor(opts.length/2)], opts[opts.length-1]]) variants.push({ size, length: l }); }
    if (def.params.some((p: any) => p.id === "standard")) variants.push(...variants.map((v) => ({ ...v, standard: "din" })));
    if (id === "brg_6000") variants.push({ size, seal: "2rs" }, { size, seal: "zz", cage: "nylon" });
    for (const v of variants) {
      const p = normalizeParams(def, { ...defaultParams(def), ...v }); n++;
      try {
        const t = Date.now(); const r = buildPart(def, p, reg);
        let vol = 0; for (const b of r.bodies) vol += b.volume;
        // открытых рёбер быть не должно; результат CSG не побитово стабилен между запусками,
        // поэтому вариант с открытыми рёбрами пересобирается ещё дважды
        let open = openEdges(r);
        for (let attempt = 0; open && attempt < 2; attempt++) open = openEdges(buildPart(def, p, reg));
        if (open) { openVariants++; console.log("OPEN", id, JSON.stringify(p), open); }
        if (!(vol > 0) || r.bodies.some((b) => !(b.volume > 0))) { bad++; console.log("BAD vol", id, JSON.stringify(p), vol); }
        if (Date.now() - t > 3000) console.log("SLOW", id, JSON.stringify(p), Date.now() - t);
      } catch (e) { bad++; console.log("ERR", id, JSON.stringify(p), (e as Error).message.slice(0, 120)); }
    }
  }
}
console.log("done", n, "bad", bad, "вариантов с открытыми рёбрами", openVariants);
process.exit(bad || openVariants ? 1 : 0);
