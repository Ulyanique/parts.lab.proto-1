import * as THREE from "three";

/** Микроструктура цинковых покрытий, адаптировано из proto-2, MIT, Ulyanique (86e94301). */
export interface ZincMicro {
  scale: number;
  bump: number;
  rough: number;
  mottle: number;
  mottleAmp: number;
}

const GLSL = /* glsl */ `
varying vec3 vMicroPos;
uniform vec4 uMicro;
uniform float uMottleAmp;
float mHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float mNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(mHash(i), mHash(i + vec3(1,0,0)), f.x), mix(mHash(i + vec3(0,1,0)), mHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(mHash(i + vec3(0,0,1)), mHash(i + vec3(1,0,1)), f.x), mix(mHash(i + vec3(0,1,1)), mHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float mFade(float f, float fw) { return 1.0 - smoothstep(0.25, 0.7, f * fw); }
float microHeight(vec3 p, float fw) {
  float f1 = uMicro.x, f2 = uMicro.x * 2.7;
  return (mNoise(p * f1) - 0.5) * 2.0 * mFade(f1, fw) + (mNoise(p * f2 + 17.3) - 0.5) * mFade(f2, fw);
}
`;

export function applyZincMicro(material: THREE.MeshPhysicalMaterial, micro: ZincMicro): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMicro = { value: new THREE.Vector4(micro.scale, micro.bump, micro.rough, micro.mottle) };
    shader.uniforms.uMottleAmp = { value: micro.mottleAmp };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vMicroPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMicroPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + GLSL)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        float mFw = length(fwidth(vMicroPos)) + 1e-6;
        float microH = microHeight(vMicroPos, mFw);
        float mottle = mNoise(vMicroPos * uMicro.w) - 0.5;
        roughnessFactor = clamp(roughnessFactor + uMicro.z * microH * 0.5 + uMottleAmp * mottle, 0.03, 1.0);
        microH *= uMicro.y;`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        {
          vec3 mSx = dFdx(-vViewPosition);
          vec3 mSy = dFdy(-vViewPosition);
          vec3 mR1 = cross(mSy, normal);
          vec3 mR2 = cross(normal, mSx);
          float mDet = dot(mSx, mR1) * faceDirection;
          vec3 mGrad = sign(mDet) * (dFdx(microH) * mR1 + dFdy(microH) * mR2);
          normal = normalize(abs(mDet) * normal - mGrad);
        }`);
  };
  material.customProgramCacheKey = () => "parts-zinc-micro-v1";
}
