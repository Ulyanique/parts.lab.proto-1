import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import CageWorker from './worker.js?worker&inline';
import { build } from './kernel';
import { analyzeTopology } from '../../src/engine/topology';
import { volumeOf } from '../../src/engine/mesh';

function viaWorker() {
  return new Promise((resolve, reject) => {
    let worker;
    try { worker = new CageWorker(); } catch (error) { reject(error); return; }
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) { reject(new Error(data.error)); return; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
      geo.setIndex(new THREE.BufferAttribute(data.index, 1));
      resolve(geo);
    };
    worker.onerror = event => { worker.terminate(); reject(new Error(event.message)); };
    worker.postMessage(null);
  });
}
async function run() {
  let workerGeometry, localGeometry, stlGeometry, glbGeometry;
  let material;
  try {
    let fallbackUsed = false;
    const start = performance.now();
    // В случае настоящего события error отдельный стенд использует локальную сборку.
    workerGeometry = await viaWorker().catch(() => { fallbackUsed = true; return build(); });
    const workerMs = performance.now() - start;
    const localStart = performance.now();
    localGeometry = await build();
    const localMs = performance.now() - localStart;
    material = new THREE.MeshStandardMaterial();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(workerGeometry, material));
    group.updateMatrixWorld(true);
    const glb = await new GLTFExporter().parseAsync(group, { binary: true });
    const loaded = await new GLTFLoader().parseAsync(glb, '');
    loaded.scene.traverse(object => { if (object.isMesh) glbGeometry = object.geometry; });
    if (!glbGeometry) throw new Error('GLB не содержит сетку');
    const stl = new STLExporter().parse(group, { binary: true });
    stlGeometry = new STLLoader().parse(stl.buffer);
    const geometries = [workerGeometry, localGeometry, glbGeometry, stlGeometry];
    const topologies = geometries.map(geo => analyzeTopology(geo)), volumes = geometries.map(geo => volumeOf(geo));
    const normalCounts = geometries.map(geo => {
      const normal = geo.getAttribute('normal');
      if (!normal || normal.count !== geo.getAttribute('position').count) throw new Error('Отсутствуют нормали');
      for (let i = 0; i < normal.count; i++) {
        const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
        if (!Number.isFinite(length) || Math.abs(length - 1) > 0.01) throw new Error('Некорректная нормаль');
      }
      return normal.count;
    });
    for (const t of topologies) if (t.open || t.multi || t.degenerate || t.twins) throw new Error(`Дефект топологии: ${JSON.stringify(t)}`);
    if (volumes.some(volume => Math.abs(volumes[0] - volume) > 0.001)) throw new Error('Объёмы различаются');
    return { fallbackUsed, workerMs, localMs, topologies, volumes, normalCounts, glbBytes: glb.byteLength, stlBytes: stl.byteLength };
  } finally {
    for (const geo of [workerGeometry, localGeometry, glbGeometry, stlGeometry]) geo?.dispose();
    material?.dispose();
  }
}
run().then(result => { document.querySelector('#result').textContent = JSON.stringify(result, null, 2); document.body.dataset.status = 'ok'; }, error => { document.querySelector('#result').textContent = String(error); document.body.dataset.status = 'error'; });
