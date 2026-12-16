import type {FileKind} from "./utils";

/** Внешнее состояние файла вкладки относительно диска (VSV-REQ-00012). */
export type TabDiskStatus = "changed" | "missing";

export interface DiskSyncTabLike {
  content: string;
  savedContent: string;
  dirty: boolean;
  diskStatus?: TabDiskStatus;
}

export type DiskSyncDecision =
  | {action: "noop"}
  | {action: "mark-missing"}
  | {action: "clear-status"}
  | {action: "reload"; content: string}
  | {action: "mark-changed"; content: string};

/** Канон сравнения путей из разных источников: слеши вперёд + lowercase (D-15). */
export function canonicalFsPath(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

/** Синхронизируемые с диском виды вкладок первой версии VSV-REQ-00012. */
export function isSyncedKind(kind: FileKind): boolean {
  return kind === "markdown" || kind === "text";
}

/** Событие watcher'а по пути затрагивает вкладку: тот же файл или вложенный. */
export function pathAffectsTab(eventPath: string, tabPath: string): boolean {
  const event = canonicalFsPath(eventPath).replace(/\/+$/, "");
  const tab = canonicalFsPath(tabPath).replace(/\/+$/, "");
  if (!event || !tab) return false;
  return tab === event || tab.startsWith(`${event}/`);
}

/**
 * Чистое решение о синхронизации вкладки с прочитанным с диска содержимым.
 * `diskContent === null` — файл отсутствует/не читается.
 *
 * - собственное сохранение и неизменное содержимое → noop;
 * - preview и !dirty → reload (без подтверждения);
 * - dirty → mark-changed (конфликт, пользователь выбирает действие);
 * - удаление/переименование → mark-missing;
 * - возврат файла, совпадающего с текущим текстом, → clear-status.
 */
export function decideDiskSync(tab: DiskSyncTabLike, diskContent: string | null): DiskSyncDecision {
  if (diskContent === null) {
    return tab.diskStatus === "missing" ? {action: "noop"} : {action: "mark-missing"};
  }
  if (diskContent === tab.content) {
    return tab.diskStatus ? {action: "clear-status"} : {action: "noop"};
  }
  if (!tab.dirty) {
    return {action: "reload", content: diskContent};
  }
  return {action: "mark-changed", content: diskContent};
}
