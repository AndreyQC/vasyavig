# Подсветка синтаксиса код-блоков в обеих темах — результат

> Дата: 2026-11-28 | План: `20261128_002_code-highlighting_plan.md` |
> Коммиты: `7144c6f` (deps), `15d5326` (код), `576c8a6` (план)

## Что сделано

| Файл | Изменение |
|---|---|
| `package.json` / `pnpm-lock.yaml` | `highlight.js 11.12.0` + `lowlight 3.3.0` (peer-диапазоны Gravity: `^11.8` / `^3`) |
| `vite.config.ts` | alias `/^highlight\.js$/` → `highlight.js/lib/common` (37 базовых языков; точный матч — `lib/core` Gravity не тронут) |
| `src/styles/codeHighlight.css` (новый) | палитры `--yfm-color-hljs-*` на `.g-root_theme_light` / `.g-root_theme_dark` (конвенция `root-colors.css`, GitHub Light/Dark Default) + прямые правила `.md-editor .hljs*` (зеркала групп yfm.css) для WYSIWYG |
| `src/main.tsx` | импорт `codeHighlight.css` после `global.css` |
| `src/lib/previewLinks.ts` | `sanitizeOptions` расширяет `defaultOptions` transform'а (сабпуть `@diplodoc/transform/lib/sanitize`), меняя только `allowedSchemes` |
| `src/lib/previewHighlight.test.ts` (новый) | 5 тестов: sql/js подсветка + DOMPurify, fence без языка, неизвестный язык, регрессия class/id |
| `src/lib/agent/email/render.ts` | разворачивание hljs-спанов в текст в `cleanTransformChrome` (в письме палитры нет) |

## Механика

- **WYSIWYG**: Gravity-плагин `CodeBlockHighlight` активировался автоматически —
  ленивый `import('lowlight')` c `lowlight.all` (192 языка) + декорации в
  contentDOM нашего `FallbackCodeNodeView`; пикер языков получил список.
  Полный набор — отдельный ленивый чанк `index-Czw4Hg8U.js` **956 KB / 302 KB
  gzip**, грузится по требованию.
- **Превью**: transform'овский `require('highlight.js')` резолвится через alias
  на `lib/common` — базовые языки (sql/js/ts/py/json/bash/yaml/xml/css и др.).
  Проверено: полный набор в main-чанк не попал (`brainfuck` отсутствует).

## Побочный фикс: частичные sanitizeOptions срезали class/id

`md.js` transform'а: `sanitizeOptions = options || defaultOptions` — **без
слияния**. Превью передавало `{allowedSchemes: [...]}` → весь allowlist
заменён дефолтами sanitize-html → срезались ВСЕ `class`/`id`: `hljs`,
`language-*`, `id` у заголовков (github-якоря), классы yfm-note. Email-рендер
уже знал об этом (коммент в `render.ts:46` — «не передаём») — превью теперь
выровнено. Регрессия закрыта тестом; побочно исправлены github-якоря в превью.

## Проверки

- `pnpm test` — **777 passed / 64 файла** (было 772; +5 `previewHighlight`).
- `npx tsc --noEmit` — чисто; `npx vite build` — собран (2m06s).
- В сбое были 2 теста email-рендера (`render.test.ts`: hljs-спаны в письме) —
  закрыты разворачиванием спанов; снапшот сошёлся без правок.

## Известные ограничения / NOT done

- **Markup-режим (CodeMirror 6)**: подсветки содержимого fence нет — Gravity
  не отдаёт `codeLanguages` (свой CM-extension — отдельная задача).
- **Набор языков WYSIWYG не курируется**: плагин жёстко
  `{...lowlight.all, ...opts.langs}` (только добавление) — полный чанк 956 KB
  (ленивый, локальный диск — приемлемо).
- **Расхождение превью/WYSIWYG**: экзотический язык подсвечен в WYSIWYG, но
  не в превью (common); расширение — через опцию `highlightLangs` transform'а
  (регистрация грамматик точечно).
- **Найдено (pre-existing, не фиксировалось)**: селектор мермаид-постобработки
  `pre > code.language-mermaid` (`SplitPreview.tsx:101`) не матчится никогда —
  transform не выдаёт `language-*` для языков вне hljs (вывод highlight'ера
  markdown-it использует verbatim, класс `language-mermaid` не добавляется).
  Мермаид в split-превью рендерится как обычный код-блок; в WYSIWYG — свой
  nodeView, работает. Кандидат в отдельную задачу.
- GUI-приёмка в обеих темах (светлая/тёмная × превью/WYSIWYG × sql/js/py/bash,
  живое переключение темы) — за пользователем (`pnpm tauri dev`).
