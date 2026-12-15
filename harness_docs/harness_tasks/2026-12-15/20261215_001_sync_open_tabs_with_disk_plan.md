# Синхронизация открытых вкладок с изменениями на диске — план

**Дата:** 2026-12-15
**Тип:** plan · **Статус:** выполнен; GUI-приёмка владельцем пройдена
(result — `20261215_001_sync_open_tabs_with_disk_result.md`)

> Контекст:
> - `harness_docs/harness_tasks/2026-12-15/20261215_001_sync_open_tabs_with_disk_plan.md` (этот файл)
> - `harness_docs/REFRESH_CONTEXT.md` / `LESSONS_LEARNED.md` / `harness_docs/harness_tasks/TASK_CONVENTIONS.md`
> - Требование трека (мастер-репозиторий, вне этого репо):
>   `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00012.md`
>   (`VSV-REQ-00012` v1, `01M9W69MQ2MDDV5D3FPZ16DV48`, approved 15.12.2026)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_865_vasyavig-sync-tabs-with-disk_plan.md`
> - Требования-основание: `20261215_418_vasyavig-feedback-reqs` (мастер),
>   Hex-аннотация 14.12.2026 `1797242298378-…hexannotation`

## Контекст

Сейчас `useFileWatcher` (`src/hooks/useFileWatcher.ts`) реагирует на события
`fs-change` от Rust-watcher только обновлением дерева (`fileStore.refreshRoot`)
и инвалидацией кэшей. Открытые вкладки (`editorStore`) о внешних изменениях не
знают: `MarkdownEditor` инициализируется из `initialContent` один раз, а
`MonacoViewer` получает `value` из `content` вкладки, не отслеживая его
внешнее изменение отдельно от собственного ввода.

Из-за этого файл, изменённый на диске (git pull, другой редактор, скрипт),
не обновляется в уже открытой вкладке; при сохранении из vasyavig внешние
правки затираются без предупреждения.

## Цели (VSV-REQ-00012)

1. **preview-вкладка и !dirty** — перечитывать содержимое с диска
   автоматически, без модального подтверждения; сохранять позицию прокрутки
   (REQ-00011: вкладки Markdown WYSIWYG/Markup/Split, Monaco-текст, превью).
2. **dirty-вкладка** — содержимое не перезаписывать; помечать состояние
   «изменён на диске» и давать выбор: «Перечитать с диска» (потерять правки,
   снять dirty) или «Оставить мои» (сохранить правки, при сохранении
   перезаписать внешнюю версию).
3. **Фоновые (неактивные) вкладки** — обновлять сразу, без переключения на них.
4. **Собственные сохранения** vasyavig не вызывают повторного чтения и ложного
   конфликта: сравнение по содержимому (`content === diskContent`), а не по
   факту события watcher'а.
5. **Удаление/переименование** файла — вкладка помечается как отсутствующая;
   несохранённые правки не теряются и доступны для «Сохранить как»;
   автоматическое закрытие без подтверждения не выполняется.
6. **Split** — обновление синхронизирует панель редактора и превью.
7. **Границы v1:** Markdown-вкладки (WYSIWYG/Markup/Split), текстовые файлы
   (Monaco), preview-вкладки этих типов. Прочие kind (image/email/html) не
   трогаем.

## Решения (дизайн)

1. **Чистое решение — `src/lib/tabDiskSync.ts`.** Функции:
   - `canonicalPath`, `pathAffectsTab` — сравнение путей с учётом
     сепараторов/регистра (как в `openTab` D-15) и вложенных каталогов;
   - `isSyncedKind` — markdown/text;
   - `decideDiskSync(tab, diskContent | null)` → `noop | mark-missing |
     clear-status | reload | mark-changed` — вся логика переходов без DOM и
     Tauri, покрывается unit-тестами.
2. **Состояние вкладки в `editorStore`.** Поля `diskStatus?: "changed" |
   "missing"` и `diskContent?: string` (снимок диска для «Перечитать»).
   Экшены:
   - `syncTabWithDisk(path, diskContent | null)` — применяет решение (вызывается
     watcher-хуком; для `!dirty` сразу обновляет `content`/`savedContent`,
     снимает `dirty`, для `dirty` ставит `diskStatus: "changed"`);
   - `reloadTabFromDisk(path)` — «Перечитать с диска»: `content`/`savedContent`
     из `diskContent`, `dirty: false`, статус снимается;
   - `keepTabVersion(path)` — «Оставить мои»: снимает `diskStatus: "changed"`,
     правки и `dirty` остаются; последующее `saveTab` перезаписывает диск и
     clears статус.
   - `saveTab`/`writeAndMove` (Save As) снимают `diskStatus`/`diskContent`;
     `updateContent` не трогает `diskStatus` (dirty-конфликт сохраняется).
3. **Watcher-хук.** `useFileWatcher` на каждый `fs-change` дополнительно ищет
   открытые вкладки, затронутые путём (точное совпадение или вложенный
   файл), для markdown/text читает диск (`readFile`, для csv —
   `readFileTextAuto`) и вызывает `syncTabWithDisk`. Гонки async-чтений гасятся
   счётчиком версий по пути; ошибка чтения = `null` (missing). Собственное
   сохранение: после записи `content === diskContent` → `noop`.
4. **Синхронизация редакторов.**
   - `MarkdownEditor`: эффект следит за `content` вкладки; если
     `editor.getValue() !== content`, вызывает `editor.replace(content)` и
     сохраняет/восстанавливает `scrollTop/scrollLeft` скроллеров внутри
     `.editor-area__content` (`.g-md-wysiwyg-editor__editor`, `.cm-scroller`,
     `.split-view__preview`). Смена контента не пересоздаёт компонент (без
     потери скролла); Split-превью получает новый `content` из стора.
   - `MonacoViewer`: при внешней смене `value` сохраняет/восстанавливает
     позицию скролла редактора (через `onMount`/`onDidScrollChange`/
     `setScrollPosition`).
   - Превью (`SplitPreview`) обновляется реактивно из `content` стора.
5. **UI.**
   - `DiskSyncBanner` в области редактора для активной вкладки с
     `diskStatus`: для `changed` — текст + кнопки «Перечитать с диска» /
     «Оставить мои»; для `missing` — текст + «Сохранить как…».
   - `EditorTabs`: маркер у вкладки с `diskStatus` (`changed`/`missing`) +
     tooltip/aria-label; dirty-точка остаётся.
   - i18n ключи `diskSync.*` в `ru`/`en`; CSS в `EditorArea.css`.
6. **Подтверждение/закрытие.** Dirty-вкладка с конфликтом или missing
   закрывается по обычному промпту (`requestCloseTab`), автоматического
   закрытия нет. Missing-вкладка сохраняет `content`/`dirty`; «Сохранить как»
   работает через существующий `saveActiveAs`/`writeAndMove`.

## План работ

1. `src/lib/tabDiskSync.ts` + тесты `tabDiskSync.test.ts` (переходы решений,
   пути, synced kind).
2. `editorStore`: поля/экшены/сброс в save; тесты в `editorStore.test.ts`
   (авто-перечитка clean/preview, фоновые вкладки, conflict, reload/keep,
   own-save noop, missing/reappear, Save As).
3. `useFileWatcher`: вызов синхронизации вкладок + гашение гонок; при
   необходимости — тестируемый передатчик/чистые функции.
4. `MarkdownEditor`: эффект внешнего обновления + сохранение скролла.
5. `MonacoViewer`: сохранение скролла при обновлении `value`.
6. `DiskSyncBanner` + `App.tsx` + `EditorTabs` маркеры + i18n + CSS.
7. Проверки: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm tauri build`
   (если требуется); GUI-приёмка владельцем по критериям VSV-REQ-00012.
8. Result/checkpoint в vasyavig; отчёт в мастер (задача 865).

## Проверки

- `src/lib/tabDiskSync.test.ts` — зелёные;
- `editorStore.test.ts` — новые кейсы зелёные, существующие не сломаны;
- `pnpm test` — без регрессий;
- `pnpm exec tsc --noEmit` — чисто;
- GUI-приёмка владельцем: внешнее изменение (git pull/другой редактор),
  переключение вкладок, dirty-конфликт, «Перечитать»/«Оставить мои», удаление/
  переименование, Split, светлая/тёмная темы.

## Риски

- `editor.replace()` в WYSIWYG/Markup может сдвигать курсор/скролл — проверить
  восстановление скролла и отсутствие ложного `dirty` (change от replace не
  должен помечать вкладку грязной: `savedContent` уже равен новому контенту).
- Watcher на Windows может слать события каталогов/повторы — фильтр по
  затронутым путям и счётчик версий должны исключать лишние чтения и гонки;
  сравнение по содержимому — главный барьер ложных конфликтов.
- Событие `rename` меняет путь: старый путь даёт missing, новый путь
  обрабатывается только если открыт; авто-переименования вкладки нет по
  требованию.
- Monaco обновляет `value` через `executeEdits`/`setValue` — проверить
  сохранение скролла в обеих ветках (editable/read-only config).

## Ссылки

- Требование: `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00012.md`
  (`01M9W69MQ2MDDV5D3FPZ16DV48`), индекс — `…/vasyavig.md`.
- Постановка (мастер): `harness_docs/harness_tasks/2026-12-15/20261215_865_vasyavig-sync-tabs-with-disk_plan.md`.
- Код-точки: `src/hooks/useFileWatcher.ts`, `src/store/editorStore.ts`,
  `src/components/EditorArea/MarkdownEditor.tsx`,
  `src/components/EditorArea/MonacoViewer.tsx`,
  `src/components/EditorArea/SplitView.tsx`,
  `src/components/EditorArea/EditorTabs.tsx`, `src/App.tsx`.

## История

| Дата | Что |
|---|---|
| 2026-12-15 | план создан по VSV-REQ-00012; реализация начата отдельной сессией |
| 2026-12-15 | реализация выполнена (tabDiskSync, editorStore, watcher, MarkdownEditor / MonacoViewer, баннер/маркеры/i18n); тесты 844 passed, tsc чисто, `pnpm build` успешно; result — `20261215_001_sync_open_tabs_with_disk_result.md`; дальше GUI-приёмка владельцем |
| 2026-12-15 | GUI-приёмка владельцем пройдена («проверил. все работает»); `pnpm tauri build` успешен, артефакты скопированы в Yandex Disk → `00_Onboarding/vasya` |
