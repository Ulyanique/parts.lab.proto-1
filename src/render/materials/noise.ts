/** Детерминированный микрорельеф по мотивам proto-3, MIT, Ulyanique (a25180c4). */
export type NoiseKind = "turned" | "iso";

function random(seed: number): () => number {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

/** Поле с периодическими краями: значения 0…1, одинаковый seed даёт одинаковый результат. */
export function noiseField(kind: NoiseKind, width: number, height: number): Uint8Array {
  const rnd = random(kind === "turned" ? 1337 : 4242);
  const octaves = kind === "turned" ? [8, 32, 128, 512] : [4, 8, 16, 32, 64];
  const grids = octaves.map((n) => Array.from({ length: kind === "turned" ? n : n * n }, () => rnd()));
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = 0, amp = 0.5, total = 0;
    for (let i = 0; i < octaves.length; i++) {
      const n = octaves[i], ty = y / height * n, y0 = Math.floor(ty), fy0 = ty - y0;
      const fy = fy0 * fy0 * (3 - 2 * fy0), grid = grids[i];
      let a: number, b: number;
      if (kind === "turned") {
        a = grid[y0 % n]; b = grid[(y0 + 1) % n];
      } else {
        const tx = x / width * n, x0 = Math.floor(tx), fx0 = tx - x0, fx = fx0 * fx0 * (3 - 2 * fx0);
        const sample = (xx: number, yy: number) => grid[(yy % n) * n + (xx % n)];
        a = sample(x0, y0) * (1 - fx) + sample(x0 + 1, y0) * fx;
        b = sample(x0, y0 + 1) * (1 - fx) + sample(x0 + 1, y0 + 1) * fx;
      }
      value += (a * (1 - fy) + b * fy) * amp;
      total += amp;
      amp *= kind === "turned" ? 0.62 : 0.55;
    }
    const v = kind === "turned" ? 0.7 + (value / total - 0.5) * 0.6 + (rnd() - 0.5) * 0.06 : 0.5 + (value / total - 0.5) * 1.6;
    out[y * width + x] = Math.round(Math.max(0, Math.min(1, v)) * 255);
  }
  return out;
}

export function noiseCanvas(kind: NoiseKind): HTMLCanvasElement {
  const width = kind === "turned" ? 128 : 256, height = kind === "turned" ? 1024 : 256;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Не удалось создать текстуру материала");
  const pixels = ctx.createImageData(width, height), field = noiseField(kind, width, height);
  for (let i = 0; i < field.length; i++) {
    pixels.data[4 * i] = pixels.data[4 * i + 1] = pixels.data[4 * i + 2] = field[i];
    pixels.data[4 * i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}
