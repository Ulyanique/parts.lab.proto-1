import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as THREE from "three";
import { buildPart } from "../src/engine/build";

const dir = path.resolve("src/catalog");
const reg: Record<string, any> = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) { const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); reg[j.id] = j; }
const id = process.argv[2];
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const az = +(process.argv[4] ?? 35), el = +(process.argv[5] ?? 25), clipY = process.argv[6] !== undefined ? +process.argv[6] : null;
const out = process.argv[7] ?? `/tmp/${id}.png`;
const r = buildPart(reg[id], over, reg);
const W = 900, H = 700;
const color = new Float32Array(W * H * 3).fill(0.12), zb = new Float32Array(W * H).fill(1e9);
const bb = new THREE.Box3();
const tris: any[] = [];
for (const b of r.bodies) {
  const g = b.geo, p = g.getAttribute("position"), n = g.getAttribute("normal"), idx = g.getIndex();
  const cnt = idx ? idx.count : p.count;
  const nm = new THREE.Matrix3().getNormalMatrix(b.matrix);
  for (let i = 0; i < cnt; i += 3) {
    const vs = [0, 1, 2].map((k) => { const j = idx ? idx.getX(i + k) : i + k; return { p: new THREE.Vector3().fromBufferAttribute(p, j).applyMatrix4(b.matrix), n: new THREE.Vector3().fromBufferAttribute(n, j).applyMatrix3(nm).normalize() }; });
    tris.push(vs); vs.forEach((v) => bb.expandByPoint(v.p));
  }
}
const c = bb.getCenter(new THREE.Vector3()), size = bb.getSize(new THREE.Vector3()).length();
const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
const R = new THREE.Matrix4().makeRotationX(-Math.PI / 2 + e).multiply(new THREE.Matrix4().makeRotationZ(-a));
const sc = (Math.min(W, H) * 0.9) / size;
const L = new THREE.Vector3(0.4, 0.5, 0.8).normalize();
for (const t of tris) {
  const sp = t.map((v: any) => { const q = v.p.clone().sub(c).applyMatrix4(R); const nn = v.n.clone().transformDirection(R); return { x: W / 2 + q.x * sc, y: H / 2 - q.y * sc, z: -q.z, n: nn, wy: v.p.z - c.z }; });
  if (clipY !== null && sp.every((s: any) => s.wy > clipY)) continue;
  const minx = Math.max(0, Math.floor(Math.min(...sp.map((s: any) => s.x)))), maxx = Math.min(W - 1, Math.ceil(Math.max(...sp.map((s: any) => s.x))));
  const miny = Math.max(0, Math.floor(Math.min(...sp.map((s: any) => s.y)))), maxy = Math.min(H - 1, Math.ceil(Math.max(...sp.map((s: any) => s.y))));
  const [A, B, C] = sp;
  const den = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
  if (Math.abs(den) < 1e-9) continue;
  for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
    const l1 = ((B.y - C.y) * (x - C.x) + (C.x - B.x) * (y - C.y)) / den, l2 = ((C.y - A.y) * (x - C.x) + (A.x - C.x) * (y - C.y)) / den, l3 = 1 - l1 - l2;
    if (l1 < 0 || l2 < 0 || l3 < 0) continue;
    const z = l1 * A.z + l2 * B.z + l3 * C.z;
    const k = y * W + x; if (z >= zb[k]) continue; zb[k] = z;
    const nx = l1 * A.n.x + l2 * B.n.x + l3 * C.n.x, ny = l1 * A.n.y + l2 * B.n.y + l3 * C.n.y, nz = l1 * A.n.z + l2 * B.n.z + l3 * C.n.z;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const d1 = Math.max(0, (nx * 0.5 + ny * 0.6 + nz * 0.7) / nl / 1.0);
    const d2 = Math.max(0, nz / nl) * 0.0;
    const rim = Math.max(0, -(nx * 0 + ny * 0 + nz * 1) / nl);
    const v = 0.12 + 0.75 * d1 + 0.15 * (ny / nl * 0.5 + 0.5) + d2 + 0.1 * rim;
    // обратная грань — красным (инвертированные нормали)
    color[3 * k] = v * 0.78; color[3 * k + 1] = v * 0.8; color[3 * k + 2] = v * 0.85;
  }
}
// PNG
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; for (let x = 0; x < W * 3; x++) raw[y * (W * 3 + 1) + 1 + x] = Math.min(255, Math.max(0, Math.round(Math.pow(color[y * W * 3 + x], 0.8) * 255))); }
const crc = (buf: Buffer) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
console.log("ok", out, r.tris);
