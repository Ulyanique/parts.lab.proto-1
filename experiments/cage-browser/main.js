import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import CageWorker from './worker.js?worker&inline';
import { build } from './kernel';
import { analyzeTopology } from '../../src/engine/topology';
import { volumeOf } from '../../src/engine/mesh';

function viaWorker() {
  return new Promise((resolve, reject) => {
    const worker = new CageWorker();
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
  const workerGeometry = await viaWorker();
  // Эмулируется отказ запуска, а не production buildClient.
  const fallbackGeometry = await Promise.reject(new Error('simulated worker failure')).catch(() => build());
  const workerTopology = analyzeTopology(workerGeometry), fallbackTopology = analyzeTopology(fallbackGeometry);
  const workerVolume = volumeOf(workerGeometry), fallbackVolume = volumeOf(fallbackGeometry);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(workerGeometry, new THREE.MeshStandardMaterial()));
  const glb = await new GLTFExporter().parseAsync(group, { binary: true });
  const loaded = await new GLTFLoader().parseAsync(glb, '');
  let exported;
  loaded.scene.traverse(object => { if (object.isMesh) exported = object.geometry; });
  if (!exported) throw new Error('GLB не содержит сетку');
  const exportTopology = analyzeTopology(exported), exportVolume = volumeOf(exported);
  const normalCounts = [workerGeometry, fallbackGeometry, exported].map(geo => {
    const normal = geo.getAttribute('normal');
    if (!normal || normal.count !== geo.getAttribute('position').count) throw new Error('Отсутствуют нормали');
    for (let i = 0; i < normal.count; i++) {
      const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
      if (!Number.isFinite(length) || Math.abs(length - 1) > 0.01) throw new Error('Некорректная нормаль');
    }
    return normal.count;
  });
  const result = { workerTopology, fallbackTopology, exportTopology, workerVolume, fallbackVolume, exportVolume, normalCounts, glbBytes: glb.byteLength };
  for (const t of [workerTopology, fallbackTopology, exportTopology]) if (t.open || t.multi || t.degenerate || t.twins) throw new Error(`Дефект топологии: ${JSON.stringify(t)}`);
  if (Math.abs(workerVolume - fallbackVolume) > 0.001 || Math.abs(workerVolume - exportVolume) > 0.001) throw new Error('Объёмы различаются');
  workerGeometry.dispose(); fallbackGeometry.dispose(); exported.dispose();
  return result;
}
run().then(result => { document.querySelector('#result').textContent = JSON.stringify(result, null, 2); document.body.dataset.status = 'ok'; }, error => { document.querySelector('#result').textContent = String(error); document.body.dataset.status = 'error'; });
