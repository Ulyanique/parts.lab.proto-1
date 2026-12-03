import fs from "node:fs";
import path from "node:path";
import { buildPart, defaultParams } from "../src/engine/build";
import { volumeOf } from "../src/engine/mesh";
import { STLWriter } from "./stl";

const dir = path.resolve("src/catalog");
const reg: Record<string, any> = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); reg[j.id] = j; }
const only = process.argv[2];
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
for (const id of Object.keys(reg)) {
  if (only && only !== id) continue;
  const def = reg[id];
  const t0 = Date.now();
  try {
    const r = buildPart(def, over, reg);
    let vol = 0;
    for (const b of r.bodies) vol += b.volume;
    console.log(id.padEnd(16), `${Date.now() - t0}ms`.padEnd(8), "tris", r.tris, "bodies", r.bodies.length, "vol mm3", vol.toFixed(1), JSON.stringify(r.params));
    if (only) { fs.writeFileSync(`/tmp/${id}.stl`, STLWriter(r.bodies)); }
    // водонепроницаемость: проверка рёбер
    for (const b of r.bodies.slice(0,3)) {
      const g = b.geo; const pos = g.getAttribute("position"); const idx = g.getIndex();
      const key = (i:number)=>`${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
      const edges = new Map<string, number>();
      const n = idx ? idx.count : pos.count;
      for (let i=0;i<n;i+=3){ const v=[0,1,2].map(k=>key(idx?idx.getX(i+k):i+k)); for(let k=0;k<3;k++){const a=v[k],b2=v[(k+1)%3]; const e=a+">"+b2; edges.set(e,(edges.get(e)||0)+1);} }
      let open=0; for (const [e] of edges){ const [a,b2]=e.split(">"); if(!edges.has(b2+">"+a)) open++; }
      console.log("   ", b.name, "vol", volumeOf(g).toFixed(1), "open edges", open, "of", edges.size);
    }
  } catch (e) { console.log(id, "ERROR", (e as Error).stack); }
}
