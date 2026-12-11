# Подсветка синтаксиса код-блоков в обеих темах — план

> Дата: 2026-11-28
> Контекст:
> - Фидбек пользователей: в тёмной схеме фрагменты кода (```sql``` и другие)
>   «очень плохо читаемы», просят подсветку по базовым типам кода — в обеих
>   темах; csv-просмотр — отдельная задача `20261128_001_csv-text-view_plan.md`.
> - `harness_docs/harness_checkpoints/20261109_002_checkpoint.md` — состояние до задачи.

## Диагностика (2026-11-28)

- Подсветки нет нигде: `highlight.js` и `lowlight` — **optional peerDeps**
  `@gravity-ui/markdown-editor` 15.44 и `@diplodoc/transform` 4.77.5, в
  node_modules отсутствуют.
- **Превью** (`SplitPreview.tsx:65` + опции `previewLinks.ts:34-37`):
  `transform` создаёт markdown-it с `highlight = makeHighlight(highlightLangs)`
  БЕЗУСЛОВНО (`transform/lib/md.js:52`); `makeHighlight` делает
  `require('highlight.js')` в try/catch (`lib/highlight.js:6`) → без пакета
  тихий fallback на escapeHtml. С пакетом — `<pre><code class="hljs sql">` +
  токен-спаны (DOMPurify class сохраняет).
- **WYSIWYG**: Gravity-плагин `CodeBlockHighlight` лениво
  `import('highlight.js/lib/core')` + `import('lowlight')`, строит
  lowlight-декорации (`codeBlockLangsPlugin.js:35-74`); языки =
  `{...lowlight.all, ...opts.langs}` — **полный набор всегда** (курирование
  невозможно, только добавление). Декорации попадают в contentDOM нашего
  `FallbackCodeNodeView` (`mermaidWysiwygExtension.ts:129-160`) — nodeView
  менять не надо (LESSONS §10: приоритет Highest не мешает плагину).
- **Цвета**: единственный источник — глобальный
  `@diplodoc/transform/dist/css/yfm.css` (импорт в `SplitPreview.tsx:14`),
  правила `.yfm .hljs*`: базовый текст `var(--yfm-color-hljs-subst, #444)`,
  токены через `var(--yfm-color-hljs-<token>, <светлый fallback>)`
  (`yfm.css:98-107, 650-712`). Тёмных переопределений не существует → в
  тёмной теме #444 на тёмном фоне — корень жалобы.
  В WYSIWYG эти правила НЕ действуют: у код-блоков редактора нет предка
  `.yfm` (в бандле класс `yfm` есть только как ключ пресета) → токен-спаны
  редактора без наших правил бесцветны.

## Решение

1. **Зависимости**: `pnpm add highlight.js@^11.8.0 lowlight@^3.0.0`
   (версии = peer-диапазоны Gravity).
2. **Размер бандла**: `require('highlight.js')` transform'а тянет полный
   пакет (все ~190 языков) в **основной** чанк (SplitPreview статический).
   Alias в `vite.config.ts`: `/^highlight\.js$/` → `highlight.js/lib/common`
   (37 базовых языков, sql/js/ts/py/json/bash/yaml/xml/css/rust/go/java
   включены) — «базовые типы кода» из запроса, минус ~600 KB min из main
   чанка. WYSIWYG-чанк остаётся полным (lowlight.all лениво, отдельный chunk).
   Расхождение: экзотический язык подсвечен в WYSIWYG, но не в превью —
   осознанно.
3. **CSS-палитры обеих тем** (новый `src/styles/codeHighlight.css`, импорт в
   `main.tsx` после `global.css`):
   - Конвенция — как `root-colors.css`: наборы переменных на
     `.g-root_theme_light` / `.g-root_theme_dark` (body — перебивает `:root`
     yfm.css для всего дерева).
   - Публичные `--yfm-color-hljs-*` (subst/comment/deletion/section/pseudo/
     literal/addition/meta/meta-string) → превью получает палитру в обеих
     темах (public var перебивает `-private` fallback в каждом правиле
     `yfm.css`). Палитра — по образцу GitHub Light / GitHub Dark Default:
     светлая — тёмно-серый текст, синие строки/числа, зелёные built_in,
     фиолетовые title; тёмная — `subst: var(--g-color-text-primary)`,
     читаемые токены на тёмном фоне кода.
   - WYSIWYG: в том же файле — прямые правила для `.md-editor .hljs*`
     (зеркала групп yfm.css: keyword-группа — bold, string/number —
     deletion-цвет, и т.д.), значения через те же переменные → палитры
     темизируются автоматически. Без этого токен-спаны редактора бесцветны.
   - mermaid-блоки не трогаются (`isMermaidCodeBlock` ветка остаётся).
4. **Тесты**: vitest `src/lib/previewHighlight.test.ts` — transform с
   `PREVIEW_TRANSFORM_OPTIONS` на ```sql```/```js``` блоках → HTML содержит
   `hljs`, `language-sql`, токен-спаны; без языка (fence без info) — escape
   без подсветки.

## Шаги

1. План-док (этот), коммит `docs(tasks)`.
2. `pnpm add highlight.js lowlight`; alias в `vite.config.ts`.
3. `codeHighlight.css` + импорт; `previewHighlight.test.ts`.
4. Проверки: `pnpm test`, `npx tsc --noEmit`, `npx vite build` (сравнить
   размер main-чанка до/после — в result-док), коммиты кода.
5. GUI-приёмка (user): тёмная + светлая тема × превью/WYSIWYG × sql/js/py/
   bash-блоки; переключение темы на живом редакторе.
6. Result-док, коммит `docs(tasks)`.

## Риски / NOT done

- Markup-режим (CodeMirror 6): Gravity не отдаёт `codeLanguages` — подсветка
  содержимого fence в markup не делается (отдельная задача, свой CM-extension).
- Декорации WYSIWYG строятся lowlight'ом на полном наборе языков — чанк
  ~1 MB, ленивый (локальный диск, приемлемо для desktop).
- DOMPurify-конфиг не меняется (span/class проходят по умолчанию) — проверить
  тестом.
- Еслиalias Common не покроет какой-то язык из практики пользователей —
  расширить точечно через transform-опцию `highlightLangs` (регистрация
  отдельных грамматик).
