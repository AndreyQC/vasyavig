# 20261215_003 — сохранение настроек проверки орфографии (result)

**Дата:** 2026-12-15
**Тип:** result · **Статус:** выполнен; GUI-приёмка владельцем пройдена

> Контекст:
> - `20261215_003_spellcheck_persistence_plan.md` (этот каталог)
> - `../../harness_tasks/TASK_CONVENTIONS.md`, `../../../LESSONS_LEARNED.md`
> - Требование трека (мастер): `personal-tasks-mirror/docs/01_requirements/vasyavig/vasyavig-req-00010.md`
>   (`VSV-REQ-00010` v1, `01M9W4RH71PD8XVQWDKZNAXYGF`)
> - Постановка в мастере:
>   `personal-tasks-mirror/harness_docs/harness_tasks/2026-12-15/20261215_908_vasyavig-spellcheck-persistence_plan.md`

## Что сделано

- `src/store/spellStore.ts`: zustand `persist` в `localStorage` под ключом
  `vasyavig.spellcheck`; `partialize` сохраняет только `{enabled, lang}`
  (`blocks`/`version` эфемерны); `merge` валидирует значения при гидратации
  (`enabled` — boolean, `lang` — `ru|en|both`), отсутствующие/битые —
  умолчания `enabled: true`, `lang: "both"`. `setEnabled(false)` не меняет
  `lang`, поэтому OFF → ON возвращает последний словарь.
- `src/store/spellStore.test.ts` (`jsdom`): умолчания; персист ON/OFF и словаря;
  OFF остаётся OFF после перезапуска; OFF → ON восстанавливает словарь;
  все словари переживают перезапуск; `blocks`/`version` не пишутся; битое
  хранилище не ломает старт; ключ глобальный и отдельный от workspace-настроек.
- Настройки не связаны с workspace-файлом/`fileStore`: смена workspace их не
  сбрасывает, в workspace-файл они не пишутся.

## Сверка с VSV-REQ-00010: критерий → как проверено

| Критерий | Как проверено |
|---|---|
| ON/OFF сохраняется между перезапусками | `spellStore.test.ts`: setEnabled(false) → reloadModules → enabled false |
| Словарь RU / EN / RU+EN сохраняется | `spellStore.test.ts`: цикл по `en`, `ru`, `both` с перезагрузкой store |
| После OFF проверка остаётся выключенной | тест: OFF + lang `en` → перезапуск → `enabled: false` |
| OFF → ON возвращает последний словарь | тест: lang `ru` → OFF → перезапуск → ON → `lang: "ru"` |
| Настройка глобальная, смена workspace не сбрасывает | хранение в `localStorage` приложения (`vasyavig.spellcheck`), не в workspace; отдельный ключ от `vasyavig.settings`; GUI-приёмка |
| Нет сохранённых значений — ON и RU+EN | тест умолчаний на пустом `localStorage` |
| Не пишутся в workspace-файл и не делают его dirty | код не трогает `fileStore`/workspace-файл; хранение только в localStorage; GUI-приёмка |

## Проверки

- `pnpm exec vitest run src/store/spellStore.test.ts` — **8 passed**.
- `pnpm test` — **869 passed / 71 файлов** (без регрессий).
- `pnpm exec tsc --noEmit` — **чисто**.
- `pnpm build` — **успешно** (Vite 7.3.6; pre-existing предупреждения о чанках/динамических импортах).
- `pnpm tauri build` — **успешно**: `src-tauri/target/release/vasyavig.exe`,
  `bundle/nsis/Vasyavig_0.1.0_x64-setup.exe`, `bundle/msi/Vasyavig_0.1.0_x64_en-US.msi`;
  артефакты скопированы в `C:\YandexDisk\Yandex.Disk\KZ.Nutricia.2026.Project.NTRC-EASM\00_Onboarding\vasya`.
- GUI-приёмка владельцем 15.12.2026 — **пройдена**: «отлично все работает».

## Известные ограничения

- Настройки хранятся в `localStorage` приложения (глобально), не между
  машинами/профилями — по требованию «глобальная, не зависит от workspace».
- Состояние `blocks`/`version` по-прежнему сессионное (не персистится).

## Next

1. Коммиты: код (`feat(app)`) и документы (`docs(tasks)`) — раздельно, после
   подтверждения владельца.
2. Закрыть result координационной задачи мастера `20261215_908`.
