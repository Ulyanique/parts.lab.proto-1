# LABS — Chromium для браузерных и визуальных проверок

**Рабочая инструкция, проверено 2026-12-03:** Debian 12, Linux x86_64, Node 22.22.3, `@sparticuz/chromium` 158.0.0 (Chromium 158.0.8127.0), `playwright-core` 1.65.2 из lockfile parts.lab.proto-1. Эта комбинация прошла указанные ниже smoke-тесты, а не полную визуальную регрессию или проверку совместимости всех браузеров.

## Изолированная установка для parts.lab.proto-1

Из корня репозитория в одной оболочке (требуется npm registry, свободное место в `/tmp` и Node, подходящий пакету; версия 158.0.0 требует Node `^22.17.0 || ^24.0.0 || >=26.0.0`):

```bash
npm ci
export LABS_BROWSER_HOME="$(mktemp -d /tmp/labs-browser.XXXXXX)"
export TMPDIR="$LABS_BROWSER_HOME/tmp"
mkdir -p "$TMPDIR"
npm install --prefix "$LABS_BROWSER_HOME" --no-save --no-package-lock @sparticuz/chromium@158.0.0
export AWS_LAMBDA_JS_RUNTIME=nodejs22.x
node --input-type=module -e 'const { default: chromium } = await import(`file://${process.env.LABS_BROWSER_HOME}/node_modules/@sparticuz/chromium/build/index.js`); console.log(await chromium.executablePath());'
export BROWSER_PATH="$TMPDIR/chromium"
export LD_LIBRARY_PATH="$TMPDIR/al2023/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
"$BROWSER_PATH" --version
npm run test:worker:browser
```

Для `test:visual` запустите во второй оболочке из корня `npm run dev -- --host 0.0.0.0 --port 5184 --strictPort`, затем в первой:

```bash
export VISUAL_BASE_URL=http://127.0.0.1:5184
export VISUAL_DIR="$LABS_BROWSER_HOME/screenshots" # необязательно
npm run test:visual
```

`VISUAL_BASE_URL` здесь используется локальным Node-процессом теста, а не кодом в браузере пользователя. Остановите сервер после теста. Пути и переменные действуют только в этой оболочке; `/tmp` может очищаться. Чтобы убрать только созданные этой инструкцией временные файлы, после остановки тестов выполните `rm -rf -- "$LABS_BROWSER_HOME"` при условии, что переменная по-прежнему содержит выданный `mktemp` путь.

Пакет содержит `al2023.tar.br`: при установленном **до импорта** `AWS_LAMBDA_JS_RUNTIME=nodejs22.x` он распаковывает библиотеки в `$TMPDIR/al2023/lib` и Chromium в `$TMPDIR/chromium`. Принудительная настройка окружения применялась только для этой Debian-песочницы и не объявляет её Lambda. Установка `LD_LIBRARY_PATH` в оболочке нужна, чтобы его наследовали тесты и бинарник. Изолированный `TMPDIR` важен: `executablePath()` возвращает уже существующий `$TMPDIR/chromium`, не проверяя его версию, и может пропустить распаковку библиотек. Не удаляйте чужой `/tmp/chromium`.

Для других проектов используйте их lockfile и команды, проверяйте совместимость конкретной версии Playwright и браузера; данная комбинация не гарантирует все функции протокола. Пакет поставляет Linux headless shell, не полноценный GUI; macOS/Windows и другие архитектуры требуют другого способа установки (например, браузера Playwright) и отдельной проверки. См. [репозиторий и документацию Sparticuz](https://github.com/Sparticuz/chromium/tree/v158.0.0) и [Playwright](https://github.com/microsoft/playwright).

## Что проверять и чего не утверждать

В данном запуске `test:visual` прошёл для 1440×900 и 360×800: изменение изображения при AO, сечение, подписи и единицы полей, PNG и GLB (загрузка Three.js). `test:worker:browser` проверил production single-file: обычный Worker, реальную ошибку компиляции, fallback и JSON, некорректные параметры и разрыв сетки. Это smoke-тесты: нет эталонного pixel-diff, проверки всех разрешений, реальных GPU, доступности или других браузеров. Для полноценной регрессии отдельно фиксируйте базовые изображения, версию браузера и ОС, шрифты, GPU/рендерер, viewport/DPR, данные, допуски и процедуру ревью; проверяйте стабильность повторных запусков.

Тестовые сценарии этого проекта используют `--no-sandbox` и программный SwiftShader. Отключение sandbox снижает безопасность: запускайте только доверенный код в изолированной среде, не рассматривайте эти флаги как настройку production-браузера и не проверяйте ими недоверенный контент. Визуальный результат со SwiftShader может отличаться от реального GPU. Зависимости, лицензии и обновления оцениваются заново; в этом проекте Chromium временный, а не production-зависимость.
