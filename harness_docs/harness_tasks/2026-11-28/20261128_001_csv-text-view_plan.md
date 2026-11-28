# CSV открывается как текст (Monaco) + автоопределение кодировки — план

> Дата: 2026-11-28
> Контекст:
> - Фидбек пользователей: «нужен просмотр csv файлов — сначала в виде текста,
>   но в последствии просмотр в виде таблицы»; подсветка код-блоков —
>   отдельная задача `20261128_002_code-highlighting_plan.md`.
> - `harness_docs/harness_checkpoints/20261109_002_checkpoint.md` — состояние до этой задачи.

## Symptom (текущее поведение)

`.csv` входит в `OFFICE_EXTENSIONS` (`src/lib/constants.ts:25`) →
`getFileKind` возвращает `"office"` (`src/lib/utils.ts:68`) → `openFile`
(`src/store/fileStore.ts:406-410`) не открывает вкладку, а поднимает
`ConvertModal` → anydoc конвертирует csv в GFM-таблицу в соседний `.md`.
Сам csv пользователь не видит никогда; конвертация для просмотра избыточна.

## Решение (согласовано с пользователем)

1. **csv → редактируемый текст** (как json/yaml/py): переносим `"csv"` из
   `OFFICE_EXTENSIONS` в `TEXT_EXTENSIONS`. `getFileKind` проверяет TEXT
   раньше OFFICE (`utils.ts:66-68`) — kind станет `"text"`, вкладка Monaco
   editable/savable через существующий `isSavableKind` ("text")
   (`editorStore.ts:36-38`); модал конвертации исчезает сам — ветка office
   в `openFile` больше не срабатывает. Monaco-язык: csv не в
   `MONACO_LANG_MAP` → plaintext fallback (штатный, отдельный
   monarch-токенайзер не делаем).
2. **Конвертация csv→md из UI убирается** (решение пользователя): табличный
   вид позже закроет потребность лучше, чем генерируемый .md. anydoc и
   команда `convert_to_markdown` остаются для остальных office-форматов;
   csv-ветка vendor не трогается.
3. **Кодировки csv — автоопределение в Rust** (решение пользователя): Excel
   сохраняет csv в cp1251/UTF-16 — `read_file_utf8` упадёт «Файл не в UTF-8».
   Новая команда `read_file_text_auto` декодирует по образцу
   `vendor/anydoc/src/formats/csv.rs:51-72`: BOM UTF-8/UTF-16LE/BE →
   соответствующая кодировка; без BOM — строгая попытка UTF-8; при ошибке —
   Windows-1251 (`encoding_rs` 0.8.35 уже в дереве через anydoc). Ведущий
   `\u{FEFF}` срезается. Вызов — из `openFile` для csv (прецедент:
   `readFileLatin1` для eml, `fileStore.ts:423`).

## Шаги

1. Фронтенд:
   - `constants.ts`: перенести `"csv"` в `TEXT_EXTENSIONS`;
   - `useTauriFS.ts`: фильтр диалога Ctrl+O — захардкоженный дубль списка
     Text (строка 21) заменить на `[...TEXT_EXTENSIONS]` (устраняет дрейф,
     csv попадает в фильтр); хук `readFileTextAuto(path)` → `invoke`;
   - `fileStore.ts` `openFile`: для csv — `readFileTextAuto`;
   - `utils.test.ts:47-51`: assertion `csv → "office"` → `csv → "text"`.
2. Rust:
   - `file_service.rs`: `read_file_text_auto(path)` — decode-функция по
     образцу anydoc (BOM → UTF-16LE/BE; UTF-8 BOM strip; строгий UTF-8;
     fallback WINDOWS_1251), команда в `commands/fs.rs`, регистрация в
     `lib.rs`;
   - Rust-тесты: utf-8, utf-8 BOM, utf-16LE/BE BOM, cp1251-кириллица,
     бинарный (ноль) — ошибка.
3. Проверки: `pnpm test` / `npx tsc --noEmit` / `cd src-tauri && cargo test`.
4. GUI-приёмка (user): клик по csv в дереве — вкладка без модала; правка +
   Ctrl+S; drag-and-drop csv в окно; Ctrl+P находит csv.
5. Result-док; коммиты код/docs раздельно.

## Риски / ограничения

- Сохранение отредактированного csv идёт в UTF-8 (`write_file`) — исходная
  cp1251 не сохраняется; приемлемо (Excel читает UTF-8 c BOM/без).
- cp1252-файлы с западными символами без BOM декодируются через 1251 —
  отдельные диакритики могут исказиться; приоритет — кириллица (аудитория RU).
- Больших файлов guard нет — как у всех text-файлов (существующее поведение).
- Квотирование CSV: правка plaintext'ом может ломать RFC 4180-квотирование —
  осознанное ограничение текстового вида.

## Next (отдельная будущая задача)

Табличный вид csv: Tauri-команда `parse_csv` (на базе `csv`-крейта anydoc,
delimiter-сниффинг уже реализован в `vendor/anydoc/src/formats/csv.rs`) →
JSON-строки; фронт — виртуализированная таблица (sticky header, колонки по
ширипе контента). Переключатель текст/таблица — на вкладке csv.
