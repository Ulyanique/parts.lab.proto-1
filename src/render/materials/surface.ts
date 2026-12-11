import * as THREE from "three";

/** Слой материала без данных о технологическом процессе грани; proto-3 76e188dd (MIT, Ulyanique). */
export interface Micro {
  scale: number;
  bump: number;
  rough: number;
  mottle: number;
  mottleAmp: number;
  tint?: number;
}

const COMMON = /* glsl */ `
varying vec3 vMicroPos;
uniform vec4 uMicro;
uniform vec2 uMicro2;
float sHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float sNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sHash(i), sHash(i + vec3(1,0,0)), f.x), mix(sHash(i + vec3(0,1,0)), sHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sHash(i + vec3(0,0,1)), sHash(i + vec3(1,0,1)), f.x), mix(sHash(i + vec3(0,1,1)), sHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float sFade(float f, float fw) { return 1.0 - smoothstep(0.15, 0.4, f * fw); }
`;
const ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
float sFwP = length(fwidth(vMicroPos)) + 1e-6;
float sGrain = 0.0;
if (uMicro.x > 0.0) {
  sGrain = (sNoise(vMicroPos * uMicro.x) - 0.5) * 2.0 * sFade(uMicro.x, sFwP)
         + (sNoise(vMicroPos * uMicro.x * 2.7 + 17.3) - 0.5) * sFade(uMicro.x * 2.7, sFwP);
}
float sMottle = uMicro.w > 0.0 ? sNoise(vMicroPos * uMicro.w) - 0.5 : 0.0;
roughnessFactor = clamp(roughnessFactor + uMicro.z * sGrain * 0.5 + uMicro2.x * sMottle, 0.03, 1.0);
diffuseColor.rgb *= 1.0 + uMicro2.y * sMottle * 2.0;
float sHeight = uMicro.y * sGrain;
float sFilm = clamp(0.5 + (sNoise(vMicroPos * 0.12 + 4.1) - 0.5) * 1.6 + (sNoise(vMicroPos * 0.5 + 11.7) - 0.5) * 0.4, 0.0, 1.0);
`;
const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 sSx = dFdx(-vViewPosition);
  vec3 sSy = dFdy(-vViewPosition);
  vec3 sR1 = cross(sSy, normal);
  vec3 sR2 = cross(normal, sSx);
  float sDet = dot(sSx, sR1) * faceDirection;
  vec3 sGrad = sign(sDet) * (dFdx(sHeight) * sR1 + dFdy(sHeight) * sR2);
  normal = normalize(abs(sDet) * normal - sGrad);
}
`;

function swap(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`three.js: в шейдере отсутствует ${from}`);
  return source.replace(from, to);
}

/** Проверяем чанки three.js, чтобы обновление зависимости не отключило эффект молча. */
export function patchSurfaceShader(vertex: string, fragment: string): { vertex: string; fragment: string } {
  vertex = swap(vertex, "#include <common>", "#include <common>\nvarying vec3 vMicroPos;");
  vertex = swap(vertex, "#include <begin_vertex>", "#include <begin_vertex>\nvMicroPos = position;");
  fragment = swap(fragment, "#include <common>", "#include <common>\n" + COMMON);
  fragment = swap(fragment, "#include <roughnessmap_fragment>", ROUGH);
  fragment = swap(fragment, "#include <normal_fragment_maps>", NORMAL);
  const lights = swap(THREE.ShaderChunk.lights_physical_fragment,
    "material.iridescenceThickness = iridescenceThicknessMaximum;",
    "material.iridescenceThickness = mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, sFilm);");
  fragment = swap(fragment, "#include <lights_physical_fragment>", lights);
  return { vertex, fragment };
}

export function applySurface(material: THREE.MeshPhysicalMaterial, micro?: Micro): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMicro = { value: new THREE.Vector4(micro?.scale ?? 0, micro?.bump ?? 0, micro?.rough ?? 0, micro?.mottle ?? 0) };
    shader.uniforms.uMicro2 = { value: new THREE.Vector2(micro?.mottleAmp ?? 0, micro?.tint ?? 0) };
    const patched = patchSurfaceShader(shader.vertexShader, shader.fragmentShader);
    shader.vertexShader = patched.vertex;
    shader.fragmentShader = patched.fragment;
  };
  material.customProgramCacheKey = () => "parts-material-surface-v3";
}
