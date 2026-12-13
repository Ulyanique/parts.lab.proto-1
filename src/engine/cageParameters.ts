/**
 * Необходимые условия для текущей приближённой модели корончатого сепаратора.
 * Это не подтверждённый стандарт подшипников и не достаточная проверка формы,
 * пересечений, толщины перемычек или работоспособности сепаратора.
 */
export function validateCageParameters(params: Record<string, unknown>): void {
  const dm = Number(params.dm), dw = Number(params.Dw), z = Number(params.Z);
  if (!Number.isFinite(dm) || dm <= 0 || !Number.isFinite(dw) || dw <= 0) {
    throw new Error("Сепаратор: dm и Dw должны быть конечными положительными числами.");
  }
  if (params.heightLimit !== undefined && (!Number.isFinite(Number(params.heightLimit)) || Number(params.heightLimit) < 0)) {
    throw new Error("Сепаратор: ограничение высоты должно быть конечным неотрицательным числом.");
  }
  if (!Number.isInteger(z) || z < 5 || z > 24) {
    throw new Error("Сепаратор: Z должно быть целым числом от 5 до 24.");
  }
  // Внутренний радиус прямоугольного профиля кольца модели: dm/2 - 0,13 Dw.
  if (dm / 2 - 0.13 * dw <= 0) {
    throw new Error("Сепаратор: внутренний радиус кольца должен быть положительным (dm > 0,26·Dw).");
  }
  // Соседние центры на делительной окружности, длина хорды = dm sin(π/Z).
  // Равенство также отклоняется: шарики касались бы друг друга.
  if (dm * Math.sin(Math.PI / z) <= dw) {
    throw new Error("Сепаратор: шарики соприкасаются или пересекаются; требуется dm·sin(π/Z) > Dw.");
  }
}
