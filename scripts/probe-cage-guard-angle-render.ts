/* Изолированные визуальные сцены для точных параметров case 12, не UI и не production. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import pixelmatch from "pixelmatch";
// @ts-expect-error pngjs не поставляет типы.
import { PNG } from "pngjs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry, WELD_EPS } from "./cage-guard-topology";

if (!process.env.BROWSER_PATH) throw new Error("Задайте BROWSER_PATH");
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 3.55067 };
const wasm = await Module(); wasm.setup();
const variants: Record<string, { position: number[]; normal: number[]; index: number[] | null }> = {};
for (const name of ["source", "guard90", "guard60", "guard30"]) {
  const cos = name === "guard60" ? 0.5 : name === "guard30" ? Math.sqrt(3) / 2 : 0;
  const repair = name === "source" ? undefined : (g: THREE.BufferGeometry) => repairGeometry(g, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 }, cos);
  const trial = sourceNormalTrial(wasm, def, params, false, undefined, repair), g = trial.geometry;
  try { variants[name] = { position: Array.from(g.getAttribute("position").array), normal: Array.from(g.getAttribute("normal").array), index: g.getIndex() ? Array.from(g.getIndex()!.array) : null }; } finally { g.dispose(); }
}
const out = await mkdtemp(path.join(os.tmpdir(), "cage-angle-render-"));
const server = await createServer({ configFile: false, server: { host: "127.0.0.1", port: 5185 }, optimizeDeps: { noDiscovery: true, include: [] }, logLevel: "error" });
let browser;
try {
  await server.listen();
  const address = server.httpServer!.address(); assert(address && typeof address !== "string");
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route(`http://127.0.0.1:${address.port}/angle-audit`, route => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body style='margin:0'></body></html>" }));
  await page.goto(`http://127.0.0.1:${address.port}/angle-audit`);
  const images: Record<string, Buffer> = {}, counts = [];
  for (const shading of ["normal", "lit"]) for (const [name, data] of Object.entries(variants)) {
    const renderer = await page.evaluate(async ({ data, shading, params }) => {
      // @ts-expect-error browser-only Vite URL
      const T = await import("/node_modules/three/build/three.module.js");
      document.body.replaceChildren();
      const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      r.setSize(900, 900); r.setPixelRatio(1); r.setClearColor(0xe6e8eb); document.body.appendChild(r.domElement);
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(data.position, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(data.normal, 3));
      if (data.index) g.setIndex(data.index);
      const scene = new T.Scene();
      const material = shading === "normal" ? new T.MeshNormalMaterial({ side: T.DoubleSide }) : new T.MeshStandardMaterial({ color: 0xb6bcc2, roughness: 0.5, metalness: 0.2, side: T.DoubleSide });
      scene.add(new T.Mesh(g, material));
      scene.add(new T.AmbientLight(0xffffff, 0.65)); const light = new T.DirectionalLight(0xffffff, 2); light.position.set(70, -100, 150); scene.add(light);
      const distance = params.dm + params.Dw * 1.5, camera = new T.OrthographicCamera(-distance * 0.66, distance * 0.66, distance * 0.66, -distance * 0.66, 0.01, distance * 10);
      camera.up.set(0, 0, 1); camera.position.set(distance * 1.4, -distance * 1.7, distance * 1.35); camera.lookAt(0, 0, params.Dw * 0.1); camera.updateProjectionMatrix(); r.render(scene, camera);
      const gl = r.getContext(), debug = gl.getExtension("WEBGL_debug_renderer_info"); return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }, { data, shading, params });
    const key = `${shading}-${name}`, image = await page.screenshot(), repeated = await page.screenshot();
    const a = PNG.sync.read(image), b = PNG.sync.read(repeated);
    assert.equal(pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0.05 }), 0, `Нестабильный кадр ${key}`);
    images[key] = image; await writeFile(path.join(out, `${key}.png`), image); console.log(`${key}: ${renderer}`);
  }
  assert.deepEqual(errors, []);
  for (const shading of ["normal", "lit"]) for (const variant of ["guard60", "guard30"]) {
    const a = PNG.sync.read(images[`${shading}-guard90`]), b = PNG.sync.read(images[`${shading}-${variant}`]), diff = new PNG({ width: a.width, height: a.height });
    const changed = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.05 });
    await writeFile(path.join(out, `${shading}-guard90-vs-${variant}.png`), PNG.sync.write(diff));
    counts.push({ shading, reference: "guard90", variant, changed, width: a.width, height: a.height, rgbaIdentical: a.data.equals(b.data) });
  }
  const manifest = { params, viewport: "900x900", threshold: 0.05, browser: browser.version(), counts };
  await writeFile(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2)); console.log(`Снимки: ${out}`);
} finally { await browser?.close(); await server.close(); }
