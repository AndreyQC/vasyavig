import {readFileTextAuto} from "./useTauriFS";
import {isSyncedKind, pathAffectsTab} from "../lib/tabDiskSync";
import {useEditorStore} from "../store/editorStore";

/**
 * Счётчики версий чтения по пути вкладки: гасят гонки async-чтений
 * (результат более старого события не перетирает более свежий).
 */
const readVersions = new Map<string, number>();

/** Читает содержимое вкладки с диска; ошибка чтения = null (файл отсутствует). */
export async function readTabDiskContent(path: string): Promise<string | null> {
  try {
    // VSV-REQ-00013: все text/markdown-вкладки читаются с автоопределением
    // кодировки (BOM UTF-8/UTF-16, strict UTF-8, Windows-1251; NUL → бинарный).
    return await readFileTextAuto(path);
  } catch {
    return null;
  }
}

/**
 * Синхронизация открытых вкладок с изменениями на диске (VSV-REQ-00012):
 * для затронутых событием watcher'а markdown/text-вкладок читает диск и
 * передаёт результат в editorStore. Фоновые вкладки обновляются сразу.
 */
export function syncOpenTabsForPath(eventPath: string): void {
  const tabs = useEditorStore
    .getState()
    .tabs.filter((t) => isSyncedKind(t.kind) && pathAffectsTab(eventPath, t.path));
  for (const tab of tabs) {
    const key = tab.path;
    const version = (readVersions.get(key) ?? 0) + 1;
    readVersions.set(key, version);
    void readTabDiskContent(key).then((diskContent) => {
      if (readVersions.get(key) !== version) return;
      useEditorStore.getState().syncTabWithDisk(key, diskContent);
    });
  }
}
