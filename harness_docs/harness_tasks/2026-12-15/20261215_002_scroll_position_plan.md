# Сохранение позиции прокрутки вкладки — план

**Дата:** 2026-12-15
**Тип:** plan · **Статус:** выполнен; GUI-приёмка владельцем пройдена
(result — `20261215_002_scroll_position_result.md`)

> Контекст:
> - `harness_docs/harness_tasks/2026-12-15/20261215_002_scroll_position_plan.md` (этот файл)
> - `harness_docs/REFRESH_CONTEXT.md` / `LESSONS_LEARNED.md` / `harness_docs/harness_tasks/TASK_CONVENTIONS.md`
> - Требование трека (мастер-репозиторий, вне этого репо):
>   `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00011.md`
>   (`VSV-REQ-00011` v1, `01M9W65TCHVT9J7D13JMA1C5AM`, approved 15.12.2026)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_893_vasyavig-scroll-position_plan.md`
> - Требования-основание: `20261215_418_vasyavig-feedback-reqs` (мастер),
>   Hex-аннотация 14.12.2026 `1797242298378-…hexannotation`
> - Связанное требование: `VSV-REQ-00012` (`01M9W69MQ2MDDV5D3FPZ16DV48`)

## Контекст

`App.tsx` рендерит только активную вкладку; `MarkdownEditor` и `SplitView`
получают `key={activeTab.path}` — при переключении A → B редактор
размонтируется, DOM-скроллер уничтожается, и при возврате в A позиция
прокрутки теряется (скроллится наверх). В `MonacoViewer` то же самое при
переключении на markdown-вкладку и обратно.

## Цели (VSV-REQ-00011)

1. **Markdown WYSIWYG** (`.g-md-wysiwyg-editor__editor`): A→B→A возвращает
   ту же позицию прокрутки.
2. **Markdown Markup** (`.cm-scroller`): A→B→A возвращает ту же позицию.
3. **Split**: позиции панели редактора и панели превью хранятся и
   восстанавливаются независимо.
4. **Monaco-текст**: A→B→A возвращает ту же позицию прокрутки.
5. **Preview-вкладка**, пока открыта, сохраняет позицию; при замещении
   preview-вкладки её позиция сбрасывается.
6. После закрытия вкладки и повторного открытия файла позиция — сверху
   (сброс при закрытии); перезапуск приложения также сбрасывает (память только
   на сеанс, без persist).
7. Переключение вкладок не прокручивает наверх и не дёргает соседние вкладки.
8. Вне скоупа: позиция курсора и выделение (отдельное требование).

## Решения (дизайн)

1. **Хранилище — `src/lib/scrollPositions.ts`.** Модульная `Map` по
   каноническому пути вкладки (слеши/регистр как в `openTab` D-15) →
   `Partial<Record<ScrollPanel, {top, left}>>`, где `ScrollPanel`:
   `wysiwyg` | `markup` | `split-editor` | `split-preview` | `monaco`.
   Экспорт: `saveScrollPosition`, `getScrollPosition`, `clearScrollPositions`,
   `clearAllScrollPositions`, `moveScrollPositions` (перенос при Save As /
   rename). Без persist — перезапуск сбрасывает.
2. **Жизненный цикл в `editorStore`.** `closeTab`/`closeAllTabs` и замещение
   preview-вкладки в `openTab` чистят позиции; новый `openTab` по свежему пути
   также сбрасывает возможный устаревший след (гарантия «сверху после
   повторного открытия»); `remapPath`/`writeAndMove` (Save As) переносят
   позиции на новый путь.
3. **Хук `src/hooks/useScrollPersistence.ts`.** При монтировании/смене
   панели: ждёт появления скроллера (до 10 rAF), восстанавливает
   `scrollTop/scrollLeft` из хранилища (повтор в rAF после layout), вешает
   `scroll`-слушатель, который пишет позицию в хранилище; cleanup снимает
   слушатель. Ничего не пишет в React-состояние (нет ререндеров на скролл).
4. **MarkdownEditor.** `MarkdownEditorView` получает `ref`; панель по режиму:
   `split` → `split-editor`, `markup` → `markup`, иначе `wysiwyg`; скроллер —
   `.g-md-wysiwyg-editor__editor` или `.cm-scroller` внутри root. При смене
   режима эффект перезапускается и восстанавливает позицию соответствующего
   режима.
5. **SplitView.** Реф на `.split-view__preview` + хук с панелью
   `split-preview`; редакторная панель покрыта `MarkdownEditor` с
   `split-editor`.
6. **MonacoViewer.** `Editor` с `saveViewState={false}` (собственная карта —
   истина, память не тянется из внутреннего кэша `@monaco-editor/react`).
   `onMount` восстанавливает позицию из карты (или top 0 для новой вкладки) и
   подписывается на `onDidScrollChange` для сохранения; смена `path` в том же
   инстансе сохраняет старую позицию (только если вкладка ещё открыта) и
   восстанавливает новую после смены модели; внешнее обновление `content`
   (REQ-00012) сохраняет/восстанавливает позицию так же. При dispose
   сохраняет позицию, только если вкладка ещё открыта.

## План работ

1. `src/lib/scrollPositions.ts` + `scrollPositions.test.ts`.
2. `editorStore`: чистка/перенос позиций в `openTab`, `closeTab`,
   `closeAllTabs`, `remapPath`, `writeAndMove`; тесты в `editorStore.test.ts`.
3. `src/hooks/useScrollPersistence.ts`.
4. `MarkdownEditor`, `SplitView`, `MonacoViewer` — подключение хука/логики.
5. Проверки: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm build`,
   `pnpm tauri build` (для GUI-приёмки), GUI-приёмка владельцем по критериям.
6. Result в vasyavig; результат в мастере.

## Проверки

- `src/lib/scrollPositions.test.ts` — зелёные;
- `editorStore.test.ts` — новые кейсы зелёные, существующие не сломаны;
- `pnpm test` — без регрессий;
- `pnpm exec tsc --noEmit` — чисто;
- GUI-приёмка владельцем: WYSIWYG, Markup, Split (обе панели), Monaco,
  preview-вкладка, закрытие → повторное открытие (сверху), переключение без
  рывков.

## Риски

- WYSIWYG/Markup scroller появляется после внутреннего ререндера Gravity при
  смене режима — повторные rAF-попытки в хуке.
- Восстановление до отрисовки контента может зажаться нулём — повтор в rAF и
  ограниченные попытки; проверить GUI.
- Monaco при смене `path` без размонтирования — отдельная ветка сохранения
  старой позиции/восстановления новой; `saveViewState={false}` убирает
  двойной источник истины и возврат старой позиции после закрытия вкладки.
- Сохранение в dispose/смене path после закрытия вкладки может воскресить
  запись — проверка «вкладка ещё открыта» + сброс в `openTab` по свежему пути.

## Ссылки

- Требование: `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00011.md`
  (`01M9W65TCHVT9J7D13JMA1C5AM`), индекс — `…/vasyavig.md`.
- Постановка (мастер): `harness_docs/harness_tasks/2026-12-15/20261215_893_vasyavig-scroll-position_plan.md`.
- Код-точки: `src/App.tsx`, `src/components/EditorArea/MarkdownEditor.tsx`,
  `src/components/EditorArea/SplitView.tsx`,
  `src/components/EditorArea/MonacoViewer.tsx`,
  `src/store/editorStore.ts`.

## История

| Дата | Что |
|---|---|
| 2026-12-15 | план создан по VSV-REQ-00011; реализация начата отдельной сессией |
| 2026-12-15 | реализация выполнена (scrollPositions, editorStore, useScrollPersistence, MarkdownEditor / SplitView / MonacoViewer); тесты 861 passed, tsc чисто, `pnpm build` успешно; result — `20261215_002_scroll_position_result.md`; дальше GUI-приёмка владельцем |
| 2026-12-15 | GUI-приёмка владельцем пройдена («все проверил. задача выполнена»); `pnpm tauri build` успешен, артефакты скопированы в Yandex Disk → `00_Onboarding/vasya` |
