# CSV открывается как текст (Monaco) + автоопределение кодировки — результат

> Дата: 2026-11-28 | План: `20261128_001_csv-text-view_plan.md` |
> Коммит кода: `97d8c16` | Коммит плана: `46a291b`

## Что сделано

| Файл | Изменение |
|---|---|
| `src/lib/constants.ts` | `"csv"` перенесён из `OFFICE_EXTENSIONS` в `TEXT_EXTENSIONS` |
| `src/hooks/useTauriFS.ts` | фильтр Ctrl+O: дубль списка Text заменён на `[...TEXT_EXTENSIONS]`; новый хук `readFileTextAuto` → `invoke("read_file_text_auto")` |
| `src/store/fileStore.ts` | `openFile`: для csv (`kind === "text" && ext === "csv"`) — `readFileTextAuto` (рядом с `readFileLatin1` для eml) |
| `src/lib/utils.test.ts` | `csv` в группе text-тестов; из office-группы убран |
| `src-tauri/src/services/file_service.rs` | `read_file_text_auto` + `decode_text_auto`: BOM UTF-16LE/BE → `encoding_rs` decode (BOM снимает `decode`); без UTF-16 BOM — строгий UTF-8 (UTF-8 BOM → `\u{FEFF}` срезается); при ошибке — Windows-1251. Бинарная проверка (ноль) — вне UTF-16 BOM-ветки: UTF-16-текст легитимно содержит нули |
| `src-tauri/src/commands/fs.rs` + `lib.rs` | команда `read_file_text_auto`, регистрация |
| `src-tauri/Cargo.toml` | `encoding_rs = "0.8.35"` (версия повторяет anydoc; до этого был только транзитивным) |

Модал anydoc-конвертации для csv исчез без отдельного кода: `getFileKind`
проверяет TEXT раньше OFFICE, ветка `office` в `openFile` больше не
срабатывает. Вкладка editable/savable через существующий `isSavableKind`
("text"). Monaco-язык — plaintext fallback (csv не в `MONACO_LANG_MAP`).

## Проверки

- `cd src-tauri && cargo test` — **35 passed** (было 30; +5: plain UTF-8,
  UTF-8 BOM strip, UTF-16LE BOM с нулями в байтах, cp1251 «имя,x», бинарный
  без BOM → ошибка).
- `pnpm test` — **772 passed / 64 файла** (utils.test обновлён).
- `npx tsc --noEmit` — чисто.

## Поведение

- Клик по `.csv` в дереве / drag-and-drop / Ctrl+P → вкладка Monaco,
  редактирование + Ctrl+S (сохранение в UTF-8).
- Excel-csv в cp1251/UTF-16 открывается с читаемой кириллицей.
- Конвертация csv→md из UI больше недоступна (решение пользователя); anydoc
  для остальных office-форматов не тронут, csv-ветка vendor осталась.

## Известные ограничения / NOT done

- Сохранение отредактированного csv — всегда UTF-8; исходная cp1251 не
  сохраняется.
- cp1252-файлы с западными диакритиками без BOM декодируются через 1251.
- Правка plaintext'ом может ломать RFC 4180-квотирование — осознанное
  ограничение текстового вида.
- Guard на размер файла отсутствует — как у всех text-файлов.
- **Табличный вид csv — отдельная будущая задача** (набросок в плане: Tauri
  `parse_csv` на `csv`-крейте anydoc + виртуализированная таблица,
  переключатель текст/таблица на вкладке).
- GUI-приёмка (клик/правка/Ctrl+S/drag-drop/Ctrl+P) — за пользователем при
  `pnpm tauri dev`; юнит-покрытие: kind-роутинг и Rust-декодер.
