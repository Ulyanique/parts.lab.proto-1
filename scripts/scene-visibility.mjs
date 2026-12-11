import { PNG } from 'pngjs';

// Fraction of adjacent pixels with a meaningful luminance jump, measured in the
// centre of a real canvas crop. Gradient backgrounds alone should be calibrated.
export function passesVisibility(empty, model) {
  return Number.isFinite(empty) && Number.isFinite(model) && empty < 0.01 && model >= 0.01 && model - empty >= 0.008;
}

export function edgeFraction(buffer, threshold = 12) {
  const image = PNG.sync.read(buffer);
  const { width, height, data } = image;
  if (width < 2 || height < 2) throw new Error('Снимок слишком мал.');
  const luma = (x, y) => {
    const i = (y * width + x) * 4;
    return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  };
  let edges = 0;
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const a = luma(x, y);
      if (Math.abs(a - luma(x + 1, y)) > threshold || Math.abs(a - luma(x, y + 1)) > threshold) edges++;
    }
  }
  return edges / ((width - 1) * (height - 1));
}
