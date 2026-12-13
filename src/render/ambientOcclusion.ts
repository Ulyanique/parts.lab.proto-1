import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

/** Тени сцены и декоративное пятно не должны восприниматься AO как непрозрачная геометрия. */
class ModelGTAO extends GTAOPass {
  constructor(scene: THREE.Scene, camera: THREE.Camera, private readonly excluded: THREE.Object3D[]) {
    super(scene, camera, 1, 1);
  }
  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const visible = this.excluded.map((o) => o.visible);
    this.excluded.forEach((o) => { o.visible = false; });
    try { super.render(renderer, write, read, 0, false); }
    finally { this.excluded.forEach((o, i) => { o.visible = visible[i]; }); }
  }
}

/** Экранное приближение, создаётся только по запросу пользователя. */
export class AmbientOcclusion {
  private readonly composer: EffectComposer;
  private readonly gtao: ModelGTAO;
  private readonly renderPass: RenderPass;
  private readonly outputPass: OutputPass;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, excluded: THREE.Object3D[]) {
    this.composer = new EffectComposer(renderer);
    // Сохраняем сглаживание основного изображения при переходе на offscreen-буфер.
    const samples = Math.min(4, renderer.capabilities.maxSamples);
    this.composer.renderTarget1.samples = samples;
    this.composer.renderTarget2.samples = samples;
    this.renderPass = new RenderPass(scene, camera);
    this.gtao = new ModelGTAO(scene, camera, excluded);
    this.gtao.blendIntensity = 0.65;
    this.gtao.updateGtaoMaterial({ samples: 8, scale: 1, distanceFallOff: 1 });
    this.gtao.updatePdMaterial({ samples: 8, radius: 4 });
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.gtao);
    this.composer.addPass(this.outputPass);
  }
  setSize(width: number, height: number): void { this.composer.setSize(width, height); }
  setRadius(radius: number): void {
    this.gtao.updateGtaoMaterial({ radius: Math.max(radius * 0.12, 0.01), thickness: Math.max(radius * 0.08, 0.01) });
  }
  render(): void { this.composer.render(); }
  dispose(): void {
    this.gtao.dispose();
    // three r187 не освобождает эти материалы в GTAOPass.dispose().
    this.gtao.gtaoMaterial.dispose();
    this.gtao.blendMaterial.dispose();
    this.renderPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
  }
}
