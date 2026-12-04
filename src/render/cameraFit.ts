/** Дистанция до центра сферы, помещающейся и по горизонтали, и по вертикали перспективы. */
export function fitDistance(radius: number, fovDegrees: number, aspect: number): number {
  const vertical = fovDegrees * Math.PI / 360;
  const horizontal = Math.atan(Math.tan(vertical) * Math.max(aspect, 0.01));
  return radius / Math.sin(Math.min(vertical, horizontal)) * 1.05;
}
