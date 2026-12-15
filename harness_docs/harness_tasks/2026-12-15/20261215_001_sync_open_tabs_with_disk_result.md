# 20261215_001 — синхронизация открытых вкладок с изменениями на диске (result)

**Дата:** 2026-12-15
**Тип:** result · **Статус:** выполнен; GUI-приёмка владельцем пройдена

> Контекст:
> - `20261215_001_sync_open_tabs_with_disk_plan.md` (этот каталог)
> - `../../harness_tasks/TASK_CONVENTIONS.md`, `../../../LESSONS_LEARNED.md`
> - Требование трека (мастер): `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00012.md`
>   (`VSV-REQ-00012` v1, `01M9W69MQ2MDDV5D3FPZ16DV48`)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_865_vasyavig-sync-tabs-with-disk_plan.md`

## Что сделано

- **Чистая логика** `src/lib/tabDiskSync.ts` + тесты `tabDiskSync.test.ts`:
  `canonicalFsPath`, `isSyncedKind` (markdown/text), `pathAffectsTab`
  (файл или вложенный каталог), `decideDiskSync` (noop / mark-missing /
  clear-status / reload / mark-changed).
- **`editorStore`** (`src/store/editorStore.ts`): поля вкладки `diskStatus`
  (`changed` | `missing`), `diskContent`, `externalRevision`; экшены
  `syncTabWithDisk`, `reloadTabFromDisk`, `keepTabVersion`; `saveTab` и
  `writeAndMove` (Save As) сбрасывают внешнее состояние. `openTab` инициализирует
  счётчик ревизии; `externalRevision` опционален для существующих фикстур.
- **Watcher** (`src/hooks/useFileWatcher.ts` + `src/hooks/syncTabsWithDisk.ts`):
  на `fs-change` открытые markdown/text-вкладки, затронутые путём, читаются с
  диска (`readFile`, csv — `readFileTextAuto`), гонки async-чтений гасятся
  счётчиком версий по пути; ошибка чтения → `null` (missing). Собственное
  сохранение даёт `noop` по равенству содержимого.
- **Синхронизация редакторов:**
  - `MarkdownEditor.tsx` — по смене `externalRevision` вызывает
    `editor.replace()` с подавлением `change` (нет ложного dirty из-за
    нормализации) и восстановлением прокрутки скроллеров панели (редактор/
    превью); Split обновляет обе панели через `content` стора;
  - `MonacoViewer.tsx` — сохраняет/восстанавливает позицию скролла при смене
    `value` (editable и read-only).
- **UI:** `DiskSyncBanner.tsx` (баннер активной вкладки: «Перечитать с диска» /
  «Оставить мои» для `changed`; «Сохранить как…» для `missing`) подключён в
  `App.tsx`; маркеры `⟳`/`⚠` у вкладок в `EditorTabs.tsx`; i18n `diskSync.*`
  в `ru`/`en`; стили в `EditorArea.css`.

## Сверка с VSV-REQ-00012: критерий → как проверено

| Критерий | Как проверено |
|---|---|
| preview-вкладка обновляется автоматически | `decideDiskSync` + `editorStore`: preview `!dirty` → `reload`, `preview` сохраняется |
| !dirty обновляется автоматически, прокрутка сохраняется | `editorStore` reload + `MarkdownEditor`/`MonacoViewer` capture/restore scroll |
| фоновая вкладка получает контент без переключения | store-тест: activePath не меняется, контент неактивной вкладки обновлён |
| dirty не перезаписывается: «изменён на диске» + выбор | store-тест: `diskStatus: "changed"`, `diskContent`, контент `mine`; баннер в UI |
| «Перечитать» заменяет и снимает dirty; «Оставить мои» позволяет сохранить поверх | store-тесты `reloadTabFromDisk`, `keepTabVersion` + `saveTab` → `writeFile` |
| сохранение из vasyavig — без перечитки и конфликта | store-тест (`syncTabWithDisk` с тем же текстом → noop, `externalRevision` не растёт) |
| удаление/переименование → missing, правки доступны для «Сохранить как» | store-тесты missing + `saveActiveAs` → новый путь; авто-закрытия нет |
| Split обновляет редактор и превью | `SplitView` читает `content` стора; `SplitPreview` реактивен; `MarkdownEditor` replace |

## Проверки

- `pnpm exec vitest run src/lib/tabDiskSync.test.ts src/store/editorStore.test.ts src/hooks/syncTabsWithDisk.test.ts` — **55 passed**.
- `pnpm test` — **844 passed / 69 файлов** (без регрессий).
- `pnpm exec tsc --noEmit` — **чисто**.
- `pnpm build` — **успешно** (Vite 7.3.6; предупреждения о размере чанков/динамических импортах — pre-existing).
- `pnpm tauri build` — **успешно**: `src-tauri/target/release/vasyavig.exe`,
  `bundle/nsis/Vasyavig_0.1.0_x64-setup.exe`, `bundle/msi/Vasyavig_0.1.0_x64_en-US.msi`;
  артефакты скопированы в `C:\YandexDisk\Yandex.Disk\KZ.Nutricia.2026.Project.NTRC-EASM\00_Onboarding\vasya`.
- GUI-приёмка владельцем 15.12.2026 — **пройдена**: «проверил. все работает».

## Известные ограничения

- Скоуп v1 — markdown/text и preview-вкладки этих типов; html/email/image
  вкладки не синхронизируются (по требованию).
- Переименование файла вне vasyavig не переназначает путь вкладки: вкладка
  помечается missing, новый файл открывается отдельно (по требованию).
- Проверка «изменён на диске» для dirty-вкладки хранит снимок диска на момент
  последнего события watcher'а; повторное событие обновляет снимок.
- `MarkdownEditor` подавляет `change` от программного `replace` на время
  внешней перечитки, чтобы сериализатор не пометил вкладку dirty; курсор после
  replace может переместиться в конец документа.
- В репо остаются несвязанные незакоммиченные правки (`src-tauri/Cargo.toml`,
  email-снапшот, `repository.md`) — не трогались.

## Next

1. Коммиты: код (`feat(app)`) и документы (`docs(tasks)`) — раздельно, после
   подтверждения владельца.
2. Закрыть result координационной задачи мастера `20261215_865`.
