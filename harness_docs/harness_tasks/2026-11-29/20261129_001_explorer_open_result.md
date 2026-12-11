# 20261129_001 — «Открыть с помощью» из проводника: файл открывается во вкладке (result)

> Контекст:
> - `20261129_001_explorer_open_plan.md`
> - `../../harness_checkpoints/20261128_001_checkpoint.md`

Дата: 2026-11-29 | Ветка: dev | Коммиты: план `7c7bc75`, deps `a704f86`, код `86383be`

## Что сделано

### Rust (`src-tauri`)

- **`Cargo.toml`:** `tauri-plugin-single-instance = "2"` (+ dev-dep `tempfile = 3`,
  версия повторяет транзитивную).
- **`src/launch.rs`** (новый): `LaunchState(Mutex<Vec<String>>)` — пути первого
  запуска; `collect_launch_paths(args, cwd)` — фильтр argv: флаги `-...`
  отбрасываются, относительные пути резолвятся к cwd, несуществующие
  отбрасываются, exe-путь исключается, дедупликация с сохранением порядка.
  6 юнит-тестов.
- **`src/commands/launch.rs`** (новый): команда `take_launch_files` — вернуть
  пути и очистить state.
- **`lib.rs`:** `tauri_plugin_single_instance::init` **первым** плагином —
  вторая инстанция гасится, её argv проходит фильтр и уходит событием
  `open-file-request` (payload `{paths: [...]}`) в окно `main`; в `setup`
  argv первого запуска кладётся в `LaunchState`; state + команда
  зарегистрированы.
- **`tauri.conf.json`:** `bundle.fileAssociations` — `md`/`markdown` и
  `txt`/`csv`/`json`/`yaml`/`yml`/`log` (роль Editor по умолчанию).

### Фронтенд

- **`src/hooks/openPaths.ts`** (новый): общее открытие внешних путей —
  директория → `addRootInteractive`, файл → `openFile`, ошибка → `setError`
  (вынос из `useDragDrop.ts`, drag-and-drop не изменился).
- **`src/hooks/useLaunchFiles.ts`** (новый): на маунте pull
  `take_launch_files` → `openPaths`, затем подписка `open-file-request`
  (прецедент try/catch-браузера — `useDragDrop.ts`).
- **`App.tsx`:** `useLaunchFiles()` рядом с `useDragDrop()`.

### Тесты

- **cargo +6** (`launch::tests`): флаги/несуществующие, абсолютный файл,
  относительный к cwd, директория, exe-путь, дедупликация.
- **vitest +4** (`openPaths.test.ts`): папка → корень, файл → вкладка,
  ошибка metadata → setError с продолжением списка, порядок путей.
  Моки по образцу `agentStore.test.ts`: `../lib/i18n` (тянет gravity-ui,
  externalized — мимо stub-css) + full-list `./useTauriFS`.

## Найдено в ходе реализации

- **Дефект фильтра exe-пути** (поймал тест до компиляции фичи): на Windows
  `canonicalize()` даёт `\\?\`-verbatim путь, не равный сырому argv —
  сравнение exe требует канонизации обеих сторон. Возвращаемый путь —
  исходный (не verbatim), чтобы во вкладке/дереве не торчал `\\?\`.

## Проверки

`pnpm test` → **781 passed / 66 файлов** (777 → 781) · `npx tsc --noEmit` —
чисто · `npx vite build` — собран (размеры чанков без изменений) ·
`cd src-tauri && cargo test` — **41 passed** (35 → 41).

## Известные ограничения

1. **GUI-приёмка за пользователем** (чеклист в плане): закрыто → двойной
   клик .md; открыто → двойной клик (2-я инстанция гасится, файл вкладкой);
   папка → корень; несколько файлов; правка + Ctrl+S. Dev-exe без
   ассоциации — тест запуском `target/debug/vasyavig.exe "C:\path\file.md"`
   (после `cargo build`) либо release-сборка.
2. `fileAssociations` вступают в силу при следующей установке (NSIS/MSI);
   текущая ручная ассоциация пользователя заработала сразу от фикса argv.
3. В dev-режиме повторный `pnpm tauri dev` при живом приложении погасится и
   перешлёт argv в первое (ожидаемо, single-instance на identifier).
4. Office-расширения в fileAssociations не включены (их сценарий —
   конвертация); deep-link/URI — вне задачи.
5. Pre-existing предупреждения cargo (не от этой задачи): unused `PathBuf` в
   `path_policy.rs:11`; `is_watched` в `watcher.rs` используется только
   в тестах.

## Next

1. GUI-приёмка 20261129_001 + хвост приёмки 20261128_001/002 (csv,
   подсветка) — при претензиях правки.
2. Mermaid в split-превью (`SplitPreview.tsx:101`) — отдельная задача.
3. Push `dev` в `origin` — при приёмке.
