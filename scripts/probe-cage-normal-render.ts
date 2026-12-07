/* Изолированная визуальная гипотеза: только нормали кандидата меняются; не production. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import pixelmatch from "pixelmatch";
// @ts-expect-error pngjs не поставляет типы; используется только исследовательским скриптом.
import { PNG } from "pngjs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";

if (!process.env.BROWSER_PATH) throw new Error("Задайте BROWSER_PATH");
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { ...defaultParams(def), ...(process.argv[2] ? JSON.parse(process.argv[2]) : {}) };
const { dm, Dw, Z } = params as { dm: number; Dw: number; Z: number };
const wasm = await Module(); wasm.setup();
const current = buildPart(def, params, { [def.id]: def }).bodies[0].geo;
const candidate = buildExperimentalCage(wasm, def, params);
const analytic = candidate.toNonIndexed();
const pos = analytic.getAttribute("position"), normal = analytic.getAttribute("normal");
const centers = Array.from({ length: Z }, (_, i) => new THREE.Vector3(dm / 2 * Math.cos(2 * Math.PI * i / Z), dm / 2 * Math.sin(2 * Math.PI * i / Z), 0));
const nearest = (p: THREE.Vector3) => centers.reduce((a, b) => p.distanceToSquared(a) < p.distanceToSquared(b) ? a : b);
let selected = 0;
for (let i = 0; i < pos.count; i += 3) {
  const a = new THREE.Vector3().fromBufferAttribute(pos, i), b = new THREE.Vector3().fromBufferAttribute(pos, i + 1), c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
  const mid = a.clone().add(b).add(c).divideScalar(3), center = nearest(mid), inward = center.clone().sub(mid).normalize();
  const fn = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  if (Math.abs(mid.distanceTo(center) - 0.54 * Dw) > Dw * 0.004 || fn.dot(inward) < 0.98) continue;
  for (let j = 0; j < 3; j++) { const n = center.clone().sub(new THREE.Vector3().fromBufferAttribute(pos, i + j)).normalize(); normal.setXYZ(i + j, n.x, n.y, n.z); }
  selected++;
}
const asData = (geo: THREE.BufferGeometry) => ({ position: Array.from(geo.getAttribute("position").array), normal: Array.from(geo.getAttribute("normal").array), index: geo.getIndex() ? Array.from(geo.getIndex()!.array) : null });
const raw = candidate.toNonIndexed();
const mode = process.argv[3] ?? "analytic";
if (mode !== "analytic" && mode !== "source") throw new Error("Режим: analytic или source");
const source = mode === "source" ? sourceNormalTrial(wasm, def, params).geometry : null;
const sourceExpanded = source?.toNonIndexed();
const alternative = sourceExpanded ?? analytic;
assert.deepEqual(Array.from(raw.getAttribute("position").array), Array.from(alternative.getAttribute("position").array), "Изменена геометрия или порядок граней");
const variants = { current: asData(current), candidate: asData(raw), [mode]: asData(alternative) };
const out = await mkdtemp(path.join(os.tmpdir(), "parts-cage-normal-render-"));
const server = await createServer({ configFile: false, server: { host: "127.0.0.1", port: 5185 }, optimizeDeps: { noDiscovery: true, include: [] }, logLevel: "error" });
let browser;
try {
  await server.listen();
  const address = server.httpServer!.address(); assert(address && typeof address !== "string");
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route(`http://127.0.0.1:${address.port}/normal-audit`, route => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body style='margin:0'></body></html>" }));
  await page.goto(`http://127.0.0.1:${address.port}/normal-audit`);
  const images: Record<string, Buffer> = {};
  for (const [name, data] of Object.entries(variants)) {
    const renderer = await page.evaluate(async ({ data, dm, Dw }) => {
      // @ts-expect-error browser-only Vite URL
      const T = await import("/node_modules/three/build/three.module.js");
      document.body.replaceChildren();
      const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      r.setSize(900, 900); r.setPixelRatio(1); r.setClearColor(0xe6e8eb); document.body.appendChild(r.domElement);
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(data.position, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(data.normal, 3));
      if (data.index) g.setIndex(data.index);
      // Цвет показывает направление нормали в пространстве камеры, а не реальный материал UI.
      const scene = new T.Scene(), mesh = new T.Mesh(g, new T.MeshNormalMaterial({ side: T.DoubleSide })); scene.add(mesh);
      const distance = dm + Dw * 1.5, camera = new T.OrthographicCamera(-distance * 0.66, distance * 0.66, distance * 0.66, -distance * 0.66, 0.01, distance * 10);
      camera.up.set(0, 0, 1); camera.position.set(distance * 1.4, -distance * 1.7, distance * 1.35); camera.lookAt(0, 0, Dw * 0.1); camera.updateProjectionMatrix(); r.render(scene, camera);
      const gl = r.getContext(), debug = gl.getExtension("WEBGL_debug_renderer_info");
      return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }, { data, dm, Dw });
    const image = await page.screenshot(); images[name] = image;
    await writeFile(path.join(out, `${name}.png`), image);
    console.log(`${name}: ${renderer}`);
  }
  assert.deepEqual(errors, []);
  function diff(a: string, b: string) {
    const first = PNG.sync.read(images[a]), second = PNG.sync.read(images[b]), output = new PNG({ width: first.width, height: first.height });
    const changed = pixelmatch(first.data, second.data, output.data, first.width, first.height, { threshold: 0.05 });
    return { changed, image: PNG.sync.write(output) };
  }
  for (const [a, b] of [["candidate", mode], ["current", "candidate"], ["current", mode]]) {
    const result = diff(a, b); await writeFile(path.join(out, `${a}-vs-${b}.png`), result.image);
    console.log(`${a} vs ${b}: ${result.changed} / 810000 pixels (threshold 0.05)`);
  }
  console.log(`Mode: ${mode}; heuristic pocket triangles: ${selected}; params: ${JSON.stringify(params)}; output: ${out}`);
} finally { await browser?.close(); await server.close(); current.dispose(); candidate.dispose(); raw.dispose(); analytic.dispose(); source?.dispose(); sourceExpanded?.dispose(); }
