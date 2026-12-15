# 20261215_002 — сохранение позиции прокрутки вкладки (result)

**Дата:** 2026-12-15
**Тип:** result · **Статус:** выполнен; GUI-приёмка владельцем пройдена

> Контекст:
> - `20261215_002_scroll_position_plan.md` (этот каталог)
> - `../../harness_tasks/TASK_CONVENTIONS.md`, `../../../LESSONS_LEARNED.md`
> - Требование трека (мастер): `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00011.md`
>   (`VSV-REQ-00011` v1, `01M9W65TCHVT9J7D13JMA1C5AM`)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_893_vasyavig-scroll-position_plan.md`

## Что сделано

- **Сессионное хранилище** `src/lib/scrollPositions.ts` + тесты
  `scrollPositions.test.ts`: позиции по каноническому пути вкладки и панели
  (`wysiwyg`, `markup`, `split-editor`, `split-preview`, `monaco`); save/get,
  clear/clearAll, перенос при Save As / rename. Без persist — перезапуск
  сбрасывает.
- **editorStore** (`src/store/editorStore.ts`): `openTab` по свежему пути
  сбрасывает позицию (и позиции замещаемых preview-вкладок), `closeTab` /
  `closeAllTabs` чистят, `remapPath` и `writeAndMove` («Сохранить как»)
  переносят позиции на новый путь.
- **Хук** `src/hooks/useScrollPersistence.ts`: ждёт скроллер (до 10 rAF),
  восстанавливает `scrollTop/scrollLeft` (повтор в rAF), пишет позицию на
  `scroll`-событие без React-состояния/ререндеров; cleanup снимает слушатель.
- **MarkdownEditor**: `MarkdownEditorView` с `ref`; панель по режиму —
  `split` → `split-editor`, `markup` → `markup`, иначе `wysiwyg`; скроллер
  `.g-md-wysiwyg-editor__editor` / `.cm-scroller`.
- **SplitView**: `previewRef` на `.split-view__preview` + `split-preview` —
  панели редактора и превью помнят позиции независимо.
- **MonacoViewer**: `saveViewState={false}`, восстановление из карты при
  монтировании/смене `path`, сохранение по `onDidScrollChange` и `onDidDispose`
  (только пока вкладка открыта), внешнее обновление `content` (REQ-00012)
  сохраняет/восстанавливает позицию.

## Сверка с VSV-REQ-00011: критерий → как проверено

| Критерий | Как проверено |
|---|---|
| Markdown WYSIWYG: A→B→A возвращает позицию | `useScrollPersistence` + панель `wysiwyg`; unit-тесты карты; GUI-приёмка |
| Markdown Markup: A→B→A возвращает позицию | панель `markup` + `.cm-scroller`; GUI-приёмка |
| Split: редактор и превью независимо | `split-editor` (MarkdownEditor) и `split-preview` (SplitView) раздельно; тесты карты |
| Monaco-текст: A→B→A возвращает позицию | карта `monaco`, `onDidScrollChange`/`onDidDispose`, `saveViewState={false}`; GUI-приёмка |
| preview-вкладка сохраняет позицию, пока открыта | позиция пишется в карту, fresh-open её не сбрасывает; замещение preview чистит старую; тесты editorStore |
| после закрытия и повторного открытия — сверху | `closeTab`/`openTab` чистят карту; тесты editorStore |
| переключение не дёргает вкладки | восстановление в rAF до paint, позиции пишутся в память без реактивных обновлений |

## Проверки

- `pnpm exec vitest run src/lib/scrollPositions.test.ts src/store/editorStore.test.ts` — **52 passed**.
- `pnpm test` — **861 passed / 70 файлов** (без регрессий).
- `pnpm exec tsc --noEmit` — **чисто**.
- `pnpm build` — **успешно** (Vite 7.3.6; pre-existing предупреждения о чанках/динамических импортах).
- `pnpm tauri build` — **успешно**: `src-tauri/target/release/vasyavig.exe`,
  `bundle/nsis/Vasyavig_0.1.0_x64-setup.exe`, `bundle/msi/Vasyavig_0.1.0_x64_en-US.msi`;
  артефакты скопированы в `C:\YandexDisk\Yandex.Disk\KZ.Nutricia.2026.Project.NTRC-EASM\00_Onboarding\vasya`.
- GUI-приёмка владельцем 15.12.2026 — **пройдена**: «все проверил. задача выполнена».

## Известные ограничения

- Позиция хранится только в памяти сеанса (не между перезапусками) — по требованию.
- Позиция курсора/выделение не сохраняются — вне скоупа VSV-REQ-00011.
- Для Markdown позиция привязана к режиму (`wysiwyg`/`markup`/`split-editor`):
  переключение режима восстанавливает позицию соответствующего режима.
- В репо остаются несвязанные незакоммиченные правки (`src-tauri/Cargo.toml`,
  email-снапшот, `repository.md`) — не трогались.

## Next

1. Коммиты: код (`feat(app)`) и документы (`docs(tasks)`) — раздельно, после
   подтверждения владельца.
2. Закрыть result координационной задачи мастера `20261215_893`.
