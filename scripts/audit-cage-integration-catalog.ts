/** Compare every default catalog part via the actual buildPart injection path. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { buildPart, defaultParams, type BuildOptions } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { normalizeParams } from "../src/engine/params";
import { analyzeTopology } from "../src/engine/topology";
import { disposeResult } from "../src/engine/transfer";
import type { Body, BuildResult, PartDef, Registry } from "../src/engine/types";

const registry: Registry = {};
for (const file of fs.readdirSync("src/catalog")) if (file.endsWith(".json")) {
  const def = JSON.parse(fs.readFileSync(path.join("src/catalog", file), "utf8")) as PartDef;
  registry[def.id] = def;
}
const wasm = await Module();
wasm.setup();
let calls = 0;
const options: BuildOptions = { cageBuilder: (def, params) => { calls++; return buildExperimentalCage(wasm, def, params); } };
let bodyCount = 0, currentMulti = 0, candidateMulti = 0;
for (const def of Object.values(registry)) {
  const params = normalizeParams(def, defaultParams(def));
  const before = calls;
  const current = buildPart(def, params, registry);
  let candidate: BuildResult | undefined;
  try {
    candidate = buildPart(def, params, registry, 0, options);
    const cageCount = candidate.bodies.filter(b => b.name === "Сепаратор").length;
    assert.equal(calls - before, def.id === "brg_cage" || def.id === "brg_6000" ? 1 : 0, def.id);
    assert.equal(candidate.bodies.length, current.bodies.length, def.id);
    const seenCurrent = new Set(), seenCandidate = new Set();
    for (let i = 0; i < current.bodies.length; i++) {
      const a: Body = current.bodies[i];
      const b: Body = candidate.bodies[i];
      assert.equal(a.name, b.name); assert.equal(a.material, b.material); assert.deepEqual(a.matrix.toArray(), b.matrix.toArray());
      const replaced = def.id === "brg_cage" || (def.id === "brg_6000" && b.name === "Сепаратор");
      if (!replaced) {
        assert.equal(a.volume, b.volume);
        for (const attr of ["position", "normal"]) assert.deepEqual(a.geo.getAttribute(attr).array, b.geo.getAttribute(attr).array);
        assert.deepEqual(a.geo.getIndex()?.array, b.geo.getIndex()?.array);
      } else {
        const t = analyzeTopology(b.geo);
        assert.equal(t.open + t.multi + t.degenerate + t.twins, 0, def.id);
      }
      if (!seenCurrent.has(a.geo)) { const t = analyzeTopology(a.geo); assert.equal(t.open, 0); currentMulti += t.multi; seenCurrent.add(a.geo); }
      if (!seenCandidate.has(b.geo)) { const t = analyzeTopology(b.geo); assert.equal(t.open, 0); candidateMulti += t.multi; seenCandidate.add(b.geo); }
    }
    if (def.id === "brg_6000") assert.equal(cageCount, 1);
    bodyCount += candidate.bodies.length;
    console.log(`✓ ${def.id}: ${candidate.bodies.length} тел, вызовов кандидата ${calls - before}`);
  } finally { disposeResult(current); if (candidate) disposeResult(candidate); }
}
console.log(`${Object.keys(registry).length} деталей, ${bodyCount} тел; открытых рёбер 0; non-manifold: current=${currentMulti}, experimental=${candidateMulti}. Только параметры по умолчанию.`);
