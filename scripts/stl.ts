import * as THREE from "three";
export function STLWriter(bodies: any[]): string {
  let s = "solid x\n"; const A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3();
  for (const b of bodies) { const g=b.geo; const p=g.getAttribute("position"); const idx=g.getIndex(); const n=idx?idx.count:p.count;
    for(let i=0;i<n;i+=3){ const f=(k:number)=>idx?idx.getX(i+k):i+k; A.fromBufferAttribute(p,f(0));B.fromBufferAttribute(p,f(1));C.fromBufferAttribute(p,f(2)); A.applyMatrix4(b.matrix);B.applyMatrix4(b.matrix);C.applyMatrix4(b.matrix);
      s+=`facet normal 0 0 0\nouter loop\nvertex ${A.x} ${A.y} ${A.z}\nvertex ${B.x} ${B.y} ${B.z}\nvertex ${C.x} ${C.y} ${C.z}\nendloop\nendfacet\n`; } }
  return s + "endsolid\n";
}
