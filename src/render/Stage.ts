import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { BuildResult } from "../engine/types";
import { getMaterial, makeEnvironment } from "./materials";
import { AmbientOcclusion } from "./ambientOcclusion";
import { fitDistance } from "./cameraFit";

interface Item {
  mesh: THREE.Mesh;
  cap: THREE.Mesh;
  base: THREE.Matrix4;
  explode: THREE.Vector3;
}

export type SectionAxis = "x" | "y" | "z";

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  holder = new THREE.Group();
  model = new THREE.Group();
  key: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
  ground: THREE.Mesh;
  blob: THREE.Mesh;
  items: Item[] = [];
  mats = new Set<THREE.MeshPhysicalMaterial>();
  capMat = new THREE.MeshBasicMaterial({ color: 0xd9552b, side: THREE.BackSide, toneMapped: false });
  radius = 30;
  size = 60;
  center = new THREE.Vector3();
  explodeF = 0;
  wire = false;
  section = { on: false, axis: "y" as SectionAxis, t: 0 };
  plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private ao: AmbientOcclusion | null = null;
  private aoEnabled = false;
  private raf = 0;
  private disposed = false;
  private env: THREE.WebGLRenderTarget;
  private ro: ResizeObserver;
  private el: HTMLElement;

  constructor(el: HTMLElement) {
    this.el = el;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    r.setClearColor(0x000000, 0);
    this.renderer = r;
    el.appendChild(r.domElement);
    r.domElement.style.display = "block";

    this.env = makeEnvironment(r);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 1.0;

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 5000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.9;
    // отрисовка по требованию: кадр нужен только когда что-то изменилось
    this.controls.addEventListener("change", this.request);

    this.model.rotation.x = -Math.PI / 2; // ось детали Z → вертикаль Y
    this.holder.add(this.model);
    this.scene.add(this.holder);

    this.key = new THREE.DirectionalLight(0xfff4e6, 1.5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 5;
    this.key.shadow.blurSamples = 16;
    this.scene.add(this.key, this.key.target);
    this.fill = new THREE.DirectionalLight(0xe8f0ff, 0.5);
    this.scene.add(this.fill, this.fill.target);

    const gm = new THREE.ShadowMaterial({ opacity: 0.55 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), gm);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, "rgba(0,0,0,0.75)");
    grad.addColorStop(0.35, "rgba(0,0,0,0.38)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const blobTex = new THREE.CanvasTexture(c);
    blobTex.colorSpace = THREE.SRGBColorSpace;
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.8 })
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.renderOrder = -1;
    this.scene.add(this.blob);

    this.camera.position.set(60, 40, 80);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
  }

  /** Запланировать один кадр (если он ещё не запланирован) */
  private request = () => {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = () => {
    this.raf = 0;
    // update() при затухании движения вызывает событие change → следующий кадр
    this.controls.update();
    this.render();
  };

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.ao?.setSize(w, h);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    const previousAspect = this.camera.aspect;
    this.camera.aspect = w / h;
    if (this.items.length && previousAspect !== this.camera.aspect) {
      // Сохраняем относительный масштаб пользователя при изменении доступного угла обзора.
      const ratio = fitDistance(this.radius, this.camera.fov, this.camera.aspect) / fitDistance(this.radius, this.camera.fov, previousAspect);
      this.camera.position.sub(this.controls.target).multiplyScalar(ratio).add(this.controls.target);
      this.controls.maxDistance = Math.max(this.radius * 14, fitDistance(this.radius, this.camera.fov, this.camera.aspect) * 1.5);
      this.camera.far = Math.max(this.radius * 80, this.controls.maxDistance * 2);
      this.controls.update();
    }
    this.camera.updateProjectionMatrix();
    this.request();
  }

  /** Убирает модель и освобождает GPU-буферы её геометрий */
  clear() {
    const done = new Set<THREE.BufferGeometry>();
    for (const it of this.items) {
      this.model.remove(it.mesh, it.cap);
      const geo = it.mesh.geometry;
      if (!done.has(geo)) {
        done.add(geo);
        geo.dispose();
      }
    }
    this.items = [];
    this.request();
  }

  setModel(res: BuildResult, keepView: boolean) {
    this.clear();
    this.mats.clear();
    const prevR = this.radius;
    for (const b of res.bodies) {
      const mat = getMaterial(b.material);
      this.mats.add(mat);
      const mesh = new THREE.Mesh(b.geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      const cap = new THREE.Mesh(b.geo, this.capMat);
      cap.matrixAutoUpdate = false;
      cap.castShadow = false;
      cap.renderOrder = 1;
      this.model.add(mesh, cap);
      this.items.push({ mesh, cap, base: b.matrix.clone(), explode: new THREE.Vector3(...b.explode) });
    }
    // габариты без разнесения
    this.applyMatrices(0);
    this.holder.position.set(0, 0, 0);
    this.holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    const shift = -box.min.y;
    this.holder.position.y = shift;
    box.translate(new THREE.Vector3(0, shift, 0));
    box.getCenter(this.center);
    const sz = box.getSize(new THREE.Vector3());
    this.size = Math.max(sz.x, sz.y, sz.z);
    this.radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    this.ao?.setRadius(this.radius);
    this.applyMatrices(this.explodeF);
    this.holder.updateMatrixWorld(true);

    const R = this.radius;
    this.key.position.copy(this.center).add(new THREE.Vector3(-0.55, 1.2, 0.7).normalize().multiplyScalar(R * 5));
    this.key.target.position.copy(this.center);
    const sc = this.key.shadow.camera;
    sc.left = -R * 1.8; sc.right = R * 1.8; sc.top = R * 1.8; sc.bottom = -R * 1.8;
    sc.near = R * 0.5; sc.far = R * 12;
    sc.updateProjectionMatrix();
    this.key.shadow.bias = -0.0002;
    this.key.shadow.normalBias = R * 0.004;
    this.fill.position.copy(this.center).add(new THREE.Vector3(0.8, 0.3, -0.6).multiplyScalar(R * 4));
    this.fill.target.position.copy(this.center);

    this.ground.scale.setScalar(R * 40);
    this.ground.position.y = 0;
    this.blob.scale.setScalar(R * 3.4);
    this.blob.position.set(this.center.x, R * 0.003, this.center.z);

    if (!keepView) {
      const dir = new THREE.Vector3(0.8, 0.5, 1.0).normalize();
      const dist = fitDistance(R, this.camera.fov, this.camera.aspect);
      this.camera.position.copy(this.center).addScaledVector(dir, dist);
    } else {
      const off = this.camera.position.clone().sub(this.controls.target);
      off.multiplyScalar(R / prevR);
      this.camera.position.copy(this.center).add(off);
    }
    this.controls.target.copy(this.center);
    this.camera.near = R * 0.02;
    this.controls.minDistance = R * 0.4;
    this.controls.maxDistance = Math.max(R * 14, fitDistance(R, this.camera.fov, this.camera.aspect) * 1.5);
    this.camera.far = Math.max(R * 80, this.controls.maxDistance * 2);
    this.camera.updateProjectionMatrix();
    this.controls.update();

    this.applyWire();
    this.applySection();
    this.request();
  }

  resetView() {
    const dir = new THREE.Vector3(0.8, 0.5, 1.0).normalize();
    const dist = fitDistance(this.radius, this.camera.fov, this.camera.aspect);
    this.camera.position.copy(this.center).addScaledVector(dir, dist);
    this.controls.target.copy(this.center);
    this.controls.update();
    this.request();
  }

  private applyMatrices(f: number) {
    const unit = this.size * 0.5 || 1;
    for (const it of this.items) {
      const e = it.explode;
      const M = new THREE.Matrix4().makeTranslation(e.x * f * unit, e.y * f * unit, e.z * f * unit);
      it.mesh.matrix.copy(M.multiply(it.base));
      it.cap.matrix.copy(it.mesh.matrix);
      it.mesh.matrixWorldNeedsUpdate = true;
      it.cap.matrixWorldNeedsUpdate = true;
    }
  }

  setExplode(f: number) {
    this.explodeF = f;
    this.applyMatrices(f);
    this.request();
  }

  setWireframe(w: boolean) {
    this.wire = w;
    this.applyWire();
    this.request();
  }

  private applyWire() {
    for (const m of this.mats) m.wireframe = this.wire;
  }

  setSection(on: boolean, axis: SectionAxis, t: number) {
    this.section = { on, axis, t };
    this.applySection();
    this.request();
  }

  private applySection() {
    const { on, axis, t } = this.section;
    const n = new THREE.Vector3(axis === "x" ? 1 : 0, axis === "z" ? 1 : 0, axis === "y" ? 1 : 0);
    const o = n.dot(this.center) + t * this.radius;
    this.plane.set(n.clone().negate(), o);
    const planes = on ? [this.plane] : [];
    for (const m of this.mats) {
      m.clippingPlanes = planes;
      m.clipShadows = true;
      m.needsUpdate = true;
    }
    this.capMat.clippingPlanes = planes;
    for (const it of this.items) it.cap.visible = on;
  }

  setAO(enabled: boolean) {
    this.aoEnabled = enabled;
    if (enabled && !this.ao) {
      this.ao = new AmbientOcclusion(this.renderer, this.scene, this.camera, [this.ground, this.blob]);
      this.ao.setSize(this.el.clientWidth || 1, this.el.clientHeight || 1);
      this.ao.setRadius(this.radius);
    }
    this.request();
  }

  private render() {
    // GTAO создаёт отдельный буфер глубины без clipping/wireframe: для этих режимов используем прямой рендер.
    if (this.aoEnabled && !this.section.on && !this.wire && this.ao) this.ao.render();
    else this.renderer.render(this.scene, this.camera);
  }

  snapshot(): string {
    this.render();
    return this.renderer.domElement.toDataURL("image/png");
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    this.controls.removeEventListener("change", this.request);
    this.controls.dispose();
    this.clear();
    this.scene.environment = null;
    this.env.dispose();
    this.ao?.dispose();
    this.ao = null;
    for (const m of this.mats) m.dispose();
    this.mats.clear();
    this.capMat.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    const blobMat = this.blob.material as THREE.MeshBasicMaterial;
    blobMat.map?.dispose();
    blobMat.dispose();
    this.blob.geometry.dispose();
    this.key.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
