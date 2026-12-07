/* Сравнение исследовательских вариантов; не подключается к приложению. */
import fs from "node:fs";
import Module from "manifold-3d";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { volumeOf } from "../src/engine/mesh";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { ...defaultParams(def), ...(process.argv[2] ? JSON.parse(process.argv[2]) : {}) };
const wasm = await Module(); wasm.setup();
const current = buildPart(def, params, { [def.id]: def }).bodies[0].geo;
const candidate = buildExperimentalCage(wasm, def, params);
const trial = sourceNormalTrial(wasm, def, params);
try {
  const summaries = Object.fromEntries(Object.entries({ current, candidate, trial: trial.geometry }).map(([key, geo]) => [key, { topology: analyzeTopology(geo), volume: volumeOf(geo) }]));
  console.log(JSON.stringify({ params, summaries, runs: trial.runs, trialToCandidate: sampleSurfaceDeviation(trial.geometry, candidate, 4096), trialToCurrent: sampleSurfaceDeviation(trial.geometry, current, 4096) }, null, 2));
} finally { current.dispose(); candidate.dispose(); trial.geometry.dispose(); }
