# Vasyavig (Васявиг)

Лёгкий desktop-редактор **Markdown/YFM** на Tauri v2 с двойным режимом
(WYSIWYG + разметка), файловым деревом, предпросмотром и проверкой орфографии.

Платформы: Windows, macOS, Linux.

## Назначение

Редактирование документации в форматах `.md` / `.yfm` (Yandex Flavored Markdown):
визуальный редактор на базе Gravity UI, живое превью, работа с папками документации
как с проектами. Текстовые файлы (`.json`, `.py`, `.yaml`, `.mk`, `.toml`,
`.sh`, `.gitignore`, `Makefile` и др.; список дополняется в конфиге) открываются
в редакторе Monaco. Офисные документы (Word, Excel,
PowerPoint, PDF и др.) конвертируются в Markdown через anydoc.

## Краткий функционал

- **Файловое дерево** с автообновлением (watcher), скрытыми файлами, drag-and-drop папок и файлов в окно, ресайзбл-панелью (сплиттер).
- **Операции с файлами**: создание, переименование и удаление файлов/папок из контекстного меню дерева.
- **Редактор Markdown/YFM** (Gravity UI): режимы **WYSIWYG / Markup / Split** (превью рядом, resizable).
- **Табы** открытых файлов с индикатором несохранённых изменений и промптом при закрытии.
- **Сохранение**: Ctrl+S, «Сохранить как» (Ctrl+Shift+S) с защитой от случайной смены формата md↔yfm.
- **Статус-бар**: бейдж расширения, переключатель орфографии, язык интерфейса, тема.
- **Проверка орфографии** (ru/en/both, движок zspell) с live-подчёркиванием в WYSIWYG.
- **Monaco Viewer** для текстовых файлов — редактирование, подсветка по расширению/имени; эффективный список = встроенный дефолт ∪ `app.files.text` конфига.
- **Конвертация офисных документов** (Word/PowerPoint/Excel/ODF/RTF/EPUB/CSV/PDF) в Markdown через anydoc; изображения извлекаются в `<имя>_assets/`.
- **Превью**: рендер YFM в HTML (включая mermaid-диаграммы), безопасная санитизация.
- **i18n**: русский и английский интерфейс.
- **Темы**: светлая / тёмная / системная (выбор сохраняется).

## Как запустить

Требования: [Node.js](https://nodejs.org/) 22+, [pnpm](https://pnpm.io/) 10+,
[Rust](https://rustup.rs/) 1.90+, для Windows — WebView2 (входит в Windows 10/11).

> Примечание: конвертация офисных документов использует вендоренную копию
> крейта anydoc в `vendor/anydoc` (форк `firecrawl/anydoc` v0.2.3 с доработкой
> `to_markdown_with_assets`). Происхождение и процедура обновления — в
> `vendor/anydoc/PROVENANCE.md`. Внешних репозиториев для сборки не требуется.

```bash
pnpm install
pnpm tauri dev        # dev-режим с hot reload
pnpm tauri build      # production-сборка (нативный бинарник)
```

Проверки:

```bash
pnpm test             # vitest (frontend)
cd src-tauri && cargo test   # тесты Rust (file_service, spellcheck)
npx tsc --noEmit      # проверка типов
```

## Конфигурация

Глобальный конфиг — `config_<slug>.vasyavig.yaml` рядом с
`.vasyavig-workspace`; slug берётся из `VASYAVIG_CONFIG_SLUG` (по умолчанию
`default`). Старый `vasyavig.yaml` читается как fallback, запись идёт в новый
файл. Шаблон со схемой и встроенными дефолтами — `config.example.vasyavig.yaml`.
Секреты в конфиге — только `crypto__<ENV_VAR>__<fernet>`.

Протокол LLM задаётся `api_format` у провайдера или модели: `openai_chat`
(дефолт), `anthropic_messages` (endpoint `/messages`, `x-api-key`,
`anthropic-version`, контент-блоки) и `openai_responses` (в ассистенте пока не
поддерживается). `api_path`, `auth` и кастомные `headers` провайдера/модели
доходят до HTTP-запроса; для чата с агентом включите
`capabilities.tools: true` у модели.

## Релизы

Релизы публикуются на GitHub автоматически workflow
`.github/workflows/release.yml` (Windows: NSIS `.exe`, `.msi`,
`SHA256SUMS.txt`).

Порядок выпуска:

1. Внести изменения в `CHANGELOG.md` (секция `## [Unreleased]`).
2. Переименовать её в `## [X.Y.Z] - YYYY-MM-DD` (оставив пустой
   `## [Unreleased]`) и поднять версию: `pnpm version:set X.Y.Z` —
   синхронизирует `package.json`, `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.
3. Закоммитить изменения, поставить тег и запушить его:
   `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. Workflow проверит типы и тесты, соберёт бандлы и создаст GitHub Release
   `vX.Y.Z` с notes из `CHANGELOG.md`. Теги с числовым суффиксом
   (`vX.Y.Z-1`) публикуются как prerelease (Windows MSI принимает только
   числовые prerelease-идентификаторы ≤ 65535 — `-rc.1` отклоняется до
   сборки); если секции в CHANGELOG нет — notes генерируются GitHub.

Ручной запуск: Actions → **Release** → *Run workflow* (версия `X.Y.Z`;
тег `vX.Y.Z` создаётся от выбранного коммита).

## Документация

Технические детали, архитектура и история решений:

- `LESSONS_LEARNED.md` — уроки отладки (обязательно к прочтению перед доработками).
- `harness_docs/harness_checkpoints/` — снапшоты текущего состояния проекта.
- `harness_docs/harness_phases/` — своды по завершённым фазам (что сделано, решения, ограничения).
- `harness_docs/harness_tasks/` — идея проекта, планы и результаты по задачам.
