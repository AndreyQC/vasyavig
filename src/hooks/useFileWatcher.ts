import {useEffect} from "react";
import {listen} from "@tauri-apps/api/event";
import {useFileStore} from "../store/fileStore";
import {useHarnessStore} from "../store/harnessStore";
import {useHarnessTasksStore} from "../store/harnessTasksStore";
import {invalidateEntitiesIndex} from "../lib/entitiesIndex";
import {invalidateRelationsIndex} from "../lib/entityRelations";
import {resolveRoot} from "../lib/roots";
import {defaultSearchIndex} from "../lib/agent/tools/deps";
import {syncOpenTabsForPath} from "./syncTabsWithDisk";

const DEBOUNCE_MS = 300;

/**
 * Подписка на события файловой системы ("fs-change" из Rust-watcher, design D5).
 * Событие несёт путь; резолвим его в корень и обновляем ТОЛЬКО затронутое
 * дерево. Дебаунс 300 мс на корень — шквал событий в одном корне даёт одну
 * перезагрузку (идея §13), корни не мешают друг другу.
 */
export function useFileWatcher() {
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    // try/catch: в браузере (Edge-диагностика) Tauri-API недоступно — не падаем
    // (см. LESSONS_LEARNED §6).
    try {
      listen<{path: string}>("fs-change", (event) => {
        const path = event.payload?.path;
        if (!path) return;
        // реестр harness (documents.jsonl) изменился — сбросить кэш ULID (D4);
        // до резолва корня: индекс может лежать и вне корней дерева
        useHarnessStore.getState().invalidatePath(path);
        // дашборд задач: .md — точечный патч строки, реестр — сброс корня
        useHarnessTasksStore.getState().invalidatePath(path);
        // словарь сущностей и граф связей изменились извне (make/git) —
        // сбросить кэши (B-5; D-9 — зеркалирование для relations)
        invalidateEntitiesIndex(path);
        invalidateRelationsIndex(path);
        // открытые вкладки синхронизируются с диском (VSV-REQ-00012):
        // !dirty/preview перечитываются автоматически, dirty — конфликт
        syncOpenTabsForPath(path);
        // индекс поиска (VSV-REQ-00018): точечно обновить затронутый файл
        void defaultSearchIndex().handleFsChange(path);
        const root = resolveRoot(path, useFileStore.getState().roots);
        if (!root) return; // изменения вне корней не инициируют обновление деревьев
        if (timers.has(root.path)) clearTimeout(timers.get(root.path));
        timers.set(
          root.path,
          setTimeout(() => {
            timers.delete(root.path);
            void useFileStore.getState().refreshRoot(root.path);
          }, DEBOUNCE_MS),
        );
      }).then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    } catch (e) {
      console.warn("fs watcher listen unavailable:", e);
    }

    return () => {
      cancelled = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      unlisten?.();
    };
  }, []);
}
