# Сохранение настроек проверки орфографии — план

**Дата:** 2026-12-15
**Тип:** plan · **Статус:** выполнен; GUI-приёмка владельцем пройдена
(result — `20261215_003_spellcheck_persistence_result.md`)

> Контекст:
> - `harness_docs/harness_tasks/2026-12-15/20261215_003_spellcheck_persistence_plan.md` (этот файл)
> - `harness_docs/REFRESH_CONTEXT.md` / `LESSONS_LEARNED.md` / `harness_docs/harness_tasks/TASK_CONVENTIONS.md`
> - Требование трека (мастер-репозиторий, вне этого репо):
>   `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00010.md`
>   (`VSV-REQ-00010` v1, `01M9W4RH71PD8XVQWDKZNAXYGF`, approved 15.12.2026)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_908_vasyavig-spellcheck-persistence_plan.md`
> - Требования-основание: `20261215_418_vasyavig-feedback-reqs` (мастер),
>   Hex-аннотация 14.12.2026 `1797242298378-…hexannotation`

## Контекст

`src/store/spellStore.ts` хранит глобальные `enabled: true` и `lang: "both"`
в zustand-store без персиста: после перезапуска vasyavig настройки
сбрасываются к умолчаниям (ON и RU+EN). Требование — сохранять ON/OFF и
выбранный словарь (RU / EN / RU+EN) между запусками, глобально (независимо от
workspace).

## Цели (VSV-REQ-00010)

1. **ON/OFF** сохраняется между перезапусками; после OFF и перезапуска
   проверка остаётся выключенной.
2. **Словарь** (RU / EN / RU+EN) сохраняется между перезапусками.
3. После OFF → ON восстанавливается последний выбранный словарь, а не
   умолчание.
4. Настройка глобальная: смена/открытие workspace её не сбрасывает.
5. При отсутствии сохранённых значений — умолчания **ON** и **RU+EN**.
6. Настройки не пишутся в workspace-файл и не делают его dirty.

## Решения (дизайн)

1. **Персист в `spellStore`** через zustand `persist` в `localStorage`
   (ключ `vasyavig.spellcheck`, по аналогии с `vasyavig.settings` uiStore).
   `partialize` сохраняет только `{enabled, lang}`; эфемерные `blocks` и
   `version` не персистятся.
2. **Валидация при гидратации:** `merge` принимает только `enabled` boolean и
   `lang` из `["ru", "en", "both"]`; отсутствующие/битые значения остаются
   умолчаниями (`enabled: true`, `lang: "both"`).
3. **Семантика OFF/ON:** `setEnabled(false)` не меняет `lang`; `setEnabled(true)`
   использует сохранённый `lang` — последний словарь сохраняется.
4. **Глобальность:** настройки живут в `localStorage` приложения и не связаны
   с workspace-файлом/`fileStore`; смена workspace их не трогает.
5. **UI** (`SpellcheckToggle`) не меняется: уже использует `spellStore` и
   сразу отражает восстановленные значения после старта.

## План работ

1. `src/store/spellStore.ts`: `persist`, `partialize`, `merge`-валидация.
2. `src/store/spellStore.test.ts` (`@vitest-environment jsdom`): умолчания,
   персист enabled/lang, OFF после перезапуска, OFF→ON сохраняет словарь,
   валидация битого хранилища, отсутствие blocks/version в storage.
3. Проверки: targeted tests, `pnpm test`, `pnpm exec tsc --noEmit`,
   `pnpm build`.
4. Result/plan в vasyavig; GUI-приёмка владельцем (перезапуск приложения).

## Проверки

- `spellStore.test.ts` — зелёные;
- `pnpm test` — без регрессий;
- `pnpm exec tsc --noEmit` — чисто;
- GUI-приёмка: переключить OFF/словарь, перезапустить приложение — состояние
  сохраняется; OFF остаётся OFF; OFF→ON возвращает выбранный словарь.

## Риски

- В тестовом окружении Node без `localStorage` persist может предупреждать —
  тесты персиста идут в jsdom-окружении.
- Значения из старого/битого `localStorage` не должны ломать старт — валидация
  в `merge`.
- `spellcheckExtension` подписан на `useSpellStore` и перепроверяет документ
  при смене `enabled`/`lang` — поведение сохраняется без изменений.

## Ссылки

- Требование: `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00010.md`
  (`01M9W4RH71PD8XVQWDKZNAXYGF`), индекс — `…/vasyavig.md`.
- Постановка (мастер): `harness_docs/harness_tasks/2026-12-15/20261215_908_vasyavig-spellcheck-persistence_plan.md`.
- Код-точки: `src/store/spellStore.ts`, `src/components/StatusBar/SpellcheckToggle.tsx`,
  `src/lib/spellcheckExtension.ts`, `src/store/uiStore.ts` (образец persist).

## История

| Дата | Что |
|---|---|
| 2026-12-15 | план создан по VSV-REQ-00010; реализация начата отдельной сессией |
| 2026-12-15 | реализация выполнена (persist в `spellStore` + jsdom-тесты 8 passed, всего 869 passed, tsc чисто, `pnpm build` успешно); result — `20261215_003_spellcheck_persistence_result.md`; дальше GUI-приёмка владельцем с перезапуском |
| 2026-12-15 | GUI-приёмка владельцем пройдена («отлично все работает»); `pnpm tauri build` успешен, артефакты скопированы в Yandex Disk → `00_Onboarding/vasya` |
