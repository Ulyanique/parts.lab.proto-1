/** Локальная сверка снимков каталогов; путь указывает на корень соседнего репозитория. */
import { resolve } from "node:path";
import { loadCatalog } from "./crosscheck/catalog";
import { compareCatalogs } from "./crosscheck/compare";

const args = process.argv.slice(2);
if (args.length !== 1 || args[0].startsWith("-")) {
  console.error("Использование: npm run crosscheck -- <путь-к-репозиторию>");
  process.exit(1);
}
try {
  const ours = loadCatalog(resolve("src/catalog"));
  const theirs = loadCatalog(resolve(args[0], "src/catalog"));
  const result = compareCatalogs(ours, theirs);
  console.log(`Каталог: ${args[0]}\nОбщих id: ${result.common.length}; сравнено числовых ячеек: ${result.comparedCells}; расхождений: ${result.differences.length}`);
  console.log(`Только у нас: ${result.oursOnly.join(", ") || "нет"}`);
  console.log(`Только у соседа: ${result.theirsOnly.join(", ") || "нет"}`);
  for (const d of result.differences) console.log(`${d.id} ${d.row}.${d.column}: ${d.ours} / ${d.theirs}`);
  console.log("\nСравниваются только совпадающие id, типоразмеры и названия столбцов. Равенство не подтверждает точность или семантическую совместимость. Расхождения проверяйте по изданию стандарта.");
} catch (error) {
  console.error(`Сверка не выполнена: ${(error as Error).message}`);
  process.exitCode = 1;
}
