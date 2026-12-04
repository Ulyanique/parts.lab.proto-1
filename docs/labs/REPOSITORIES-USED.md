# LABS — реестр уже используемых репозиториев

Срез 2026-12-03. «Используется» означает конкретное подтверждённое применение хотя бы в указанном проекте, **не** использование всей экосистемой. Реестр начальный и неполный; реальные версии зависимостей — в lockfile проекта. См. также [кандидаты](REPOSITORIES-CANDIDATES.md) и [практики](PRACTICES.md).

| Репозиторий | Подтверждённое применение / версия и доказательство | Условия и границы |
| --- | --- | --- |
| [Ulyanique/parts.lab.proto-1](https://github.com/Ulyanique/parts.lab.proto-1) | Проект и источник проверок, снимок `5df82af`; [отчёт](../exchange/parts-proto-1-cage-worker-2026-12-03.md). | Не эталон достоверности всех данных; проект LABS. |
| [Ulyanique/parts.lab.proto-2](https://github.com/Ulyanique/parts.lab.proto-2) | Идея общей команды verify и адаптация материалов, источники с commit в [AGENTS.md](../../AGENTS.md). | Заимствования MIT по документированным снимкам; совпадение визуала или данных не доказано. |
| [Ulyanique/parts.lab.proto-3](https://github.com/Ulyanique/parts.lab.proto-3) | Адаптированы идея панелей, подход к сверке каталога и материалы/студия; commit и ограничения в [AGENTS.md](../../AGENTS.md). | Заимствования MIT по документированным снимкам; процессы граней не перенесены. |
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | Production-зависимость `three`, ^0.187.0; `package.json`, например `src/viewer`. | MIT; обновления требуют проверки отображения и экспорта. |
| [gkjohnson/three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg) | Production CSG ^0.0.19, `package.json`, `src/engine`. | MIT; диагностированы неманифолдные рёбра, см. отчёт. |
| [gkjohnson/three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | Production-зависимость ^0.10.0 и приближённый аудит сборок, `package.json`, `scripts/audit-assembly.ts`. | MIT; пустой отчёт не доказывает отсутствия пересечений. |
| [microsoft/playwright](https://github.com/microsoft/playwright) | `playwright-core` 1.65.2, browser smoke/Worker scripts в parts.proto-1. | Apache-2.0; нужен совместимый установленный браузер. |
| [Sparticuz/chromium](https://github.com/Sparticuz/chromium) | Временный `@sparticuz/chromium` 158.0.0 для проверок parts.proto-1, [инструкция](BROWSER-TESTING.md). | MIT; не включён в production-зависимости, Linux headless, условия безопасности в инструкции. |
| [elalish/manifold](https://github.com/elalish/manifold) | `manifold-3d` 3.5.5 — изолированный эксперимент, `src/engine/experimental` и `scripts/audit-cage-experimental.ts`. | Apache-2.0; **не** production-ядро, результаты и ограничения в отчёте. |
| [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | Unit-тесты через `npm test`, версия определяется lockfile. | MIT; прохождение тестов не доказывает корректность моделей целиком. |

Лицензии внешних репозиториев указаны по GitHub metadata на дату среза; проверяйте LICENSE, условия зависимостей и конкретной версии перед переносом/распространением. Роли могут меняться: практика из соседа не означает внедрения всех его компонентов. Добавляйте ссылку на код/commit, проект-потребитель, назначение, версию, дату, статус и известные ограничения; регулярно перепроверяйте записи.
