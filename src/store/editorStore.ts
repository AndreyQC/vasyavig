import {create} from "zustand";
import {getExtension, getFileName, getParentDir, isMdYfmSwap, remapPath, type FileKind} from "../lib/utils";
import {saveFileDialog, writeFile} from "../hooks/useTauriFS";
import {updateEntitiesIndexForContent} from "../lib/entitiesIndex";
import {decideDiskSync, type TabDiskStatus} from "../lib/tabDiskSync";
import {
  clearAllScrollPositions,
  clearScrollPositions,
  moveScrollPositions,
} from "../lib/scrollPositions";
import {useUiStore} from "./uiStore";
import {useSelectionStore} from "./selectionStore";

export type EditorMode = "wysiwyg" | "markup" | "split";

export interface EditorTab {
  path: string;
  name: string;
  kind: FileKind;
  /** Текущее содержимое вкладки (урок §5: хранится в store, не в useState). */
  content: string;
  /** Содержимое на момент последнего сохранения/открытия. */
  savedContent: string;
  dirty: boolean;
  mode: EditorMode;
  /**
   * Эфемерная вкладка просмотра (спека preview-tabs): открывается одиночным
   * кликом по дереву, замещает предыдущую preview-вкладку, закрепляется
   * двойным кликом или первой правкой. Preview-вкладка никогда не dirty.
   */
  preview: boolean;
  /**
   * Закреплённая вкладка (VSV-REQ-00016): не закрывается массовыми командами
   * («Закрыть другие/справа/все»); живет до перезапуска приложения.
   */
  pinned: boolean;
  /** Внешнее состояние файла на диске (VSV-REQ-00012): конфликт или отсутствие. */
  diskStatus?: TabDiskStatus;
  /** Снимок содержимого с диска для «Перечитать с диска» при конфликте. */
  diskContent?: string;
  /**
   * Счётчик внешних обновлений содержимого (авто-перечитка/«Перечитать»).
   * Монтируется редактор один раз на path, поэтому по смене счётчика он
   * заменяет контент через editor.replace без пересоздания компонента.
   */
  externalRevision?: number;
}

/** Результат «Сохранить как»: saved — записано; confirm — нужна модалка md↔yfm; cancelled — отмена. */
export type SaveAsResult =
  | {type: "saved"; newPath: string}
  | {type: "confirm"; newPath: string}
  | {type: "cancelled"}
  | {type: "error"; error: string};

/** Вкладки с полным циклом правки/сохранения; image/email — только просмотр. */
function isSavableKind(kind: FileKind): boolean {
  return kind === "markdown" || kind === "text";
}

/** Убирает поля внешнего состояния диска (после сохранения/снятия конфликта). */
function clearDiskFields(tab: EditorTab): EditorTab {
  if (tab.diskStatus === undefined && tab.diskContent === undefined) return tab;
  const {diskStatus: _diskStatus, diskContent: _diskContent, ...rest} = tab;
  return rest;
}

interface EditorState {
  tabs: EditorTab[];
  activePath: string | null;

  openTab: (tab: {path: string; kind: FileKind; content: string}, opts?: {preview?: boolean}) => void;
  closeTab: (path: string) => void;
  setActiveTab: (path: string) => void;
  /** Переключить закрепление вкладки (сессионно, VSV-REQ-00016). */
  toggleTabPin: (path: string) => void;
  updateContent: (path: string, content: string) => void;
  setMode: (path: string, mode: EditorMode) => void;

  /** Сохраняет конкретную вкладку (markdown/text и только dirty). */
  saveTab: (path: string) => Promise<string | null>;
  /** Сохраняет все dirty вкладки (markdown/text); возвращает первую ошибку (или null). */
  saveAllDirty: () => Promise<string | null>;
  /** Закрывает все вкладки без промптов (промпт строится в UI ДО вызова). */
  closeAllTabs: () => void;
  /** Переименование/перемещение: пересчитывает пути вкладок и activePath. */
  remapPath: (oldPath: string, newPath: string) => void;
  /** Ctrl+S: прямое сохранение, расширение не меняется никогда (идея §4.1.3). */
  saveActive: () => Promise<string | null>;
  /** Ctrl+Shift+S: диалог «Сохранить как». */
  saveActiveAs: () => Promise<SaveAsResult>;
  /** Подтверждённое «Сохранить как» (после модалки или без смены формата). */
  confirmSaveAs: (newPath: string) => Promise<string | null>;
  /** Внешнее содержимое с диска (null — файл отсутствует); VSV-REQ-00012. */
  syncTabWithDisk: (path: string, diskContent: string | null) => void;
  /** «Перечитать с диска»: заменить содержимое снимком диска и снять dirty. */
  reloadTabFromDisk: (path: string) => void;
  /** «Оставить мои»: снять конфликт, сохранив правки пользователя. */
  keepTabVersion: (path: string) => void;
}

export const useEditorStore = create<EditorState>((set, get) => {
  /** Записывает содержимое активной вкладки в newPath и переносит вкладку на новый путь. */
  async function writeAndMove(newPath: string): Promise<string | null> {
    const {tabs, activePath} = get();
    const tab = tabs.find((t) => t.path === activePath);
    if (!tab) return null;
    try {
      await writeFile(newPath, tab.content);
    } catch (e) {
      return String(e);
    }
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.path === tab.path
          ? clearDiskFields({
              ...t,
              path: newPath,
              name: getFileName(newPath),
              savedContent: t.content,
              dirty: false,
            })
          : t,
      ),
      activePath: s.activePath === tab.path ? newPath : s.activePath,
    }));
    moveScrollPositions(tab.path, newPath);
    return null;
  }

  return {
    tabs: [],
    activePath: null,

    openTab: ({path, kind, content}, opts) => {
      // D-15 (приёмка 20261108_001): пути из разных источников (дерево, скан
      // репо, drag-and-drop) различаются сепараторами/регистром — точное
      // сравнение плодило дубли вкладок одного файла. Канон для поиска —
      // как в readDocContents скана: слеши вперёд + lowercase.
      const canonical = (p: string) => p.replace(/\\/g, "/").toLowerCase();
      const existing = get().tabs.find((t) => canonical(t.path) === canonical(path));
      if (existing) {
        // закреплённое открытие уже открытого файла (двойной клик) закрепляет
        // вкладку; preview-открытие лишь активирует её, статус не меняя
        set((s) => ({
          tabs: opts?.preview
            ? s.tabs
            : s.tabs.map((t) => (t.path === existing.path ? {...t, preview: false} : t)),
          activePath: existing.path,
        }));
        return;
      }
      // VSV-REQ-00011: свежее открытие файла стартует сверху — сбрасываем
      // возможный устаревший след позиции (после закрытия/замещения preview)
      clearScrollPositions(path);
      if (opts?.preview) {
        for (const replaced of get().tabs.filter((t) => t.preview)) {
          clearScrollPositions(replaced.path);
        }
      }
      const tab: EditorTab = {
        path,
        name: getFileName(path),
        kind,
        content,
        savedContent: content,
        dirty: false,
        mode: "wysiwyg",
        preview: opts?.preview ?? false,
        pinned: false,
        externalRevision: 0,
      };
      set((s) => ({
        // новая preview-вкладка замещает предыдущую (та не бывает dirty —
        // первая правка закрепляет, поэтому промпт не нужен)
        tabs: [...(opts?.preview ? s.tabs.filter((t) => !t.preview) : s.tabs), tab],
        activePath: path,
      }));
    },

    closeTab: (path) => {
      clearScrollPositions(path);
      set((s) => {
        const tabs = s.tabs.filter((t) => t.path !== path);
        const activePath =
          s.activePath === path ? (tabs.length > 0 ? tabs[tabs.length - 1].path : null) : s.activePath;
        return {tabs, activePath};
      });
    },

    setActiveTab: (path) => {
      // курсор и выделение прошлой вкладки больше не актуальны; новый
      // редактор пришлёт своё состояние при монтировании (8.2)
      useUiStore.getState().setCursorPos(null);
      useSelectionStore.getState().clearFor();
      set({activePath: path});
    },

    toggleTabPin: (path) => {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.path !== path) return t;
          // закрепление снимает preview-статус (вкладка становится постоянной)
          return {...t, pinned: !t.pinned, preview: t.pinned ? t.preview : false};
        }),
      }));
    },

    updateContent: (path, content) => {
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.path !== path) return t;
          // вкладки-просмотрщики (image/email) не редактируются (design D1)
          if (t.kind === "image" || t.kind === "email") return t;
          const dirty = content !== t.savedContent;
          // переход в dirty закрепляет preview-вкладку (первая правка);
          // закрепление необратимо — возврат текста к saved не возвращает preview
          return {...t, content, dirty, preview: dirty ? false : t.preview};
        }),
      }));
    },

    setMode: (path, mode) => {
      set((s) => ({tabs: s.tabs.map((t) => (t.path === path ? {...t, mode} : t))}));
    },

    saveTab: async (path) => {
      const tab = get().tabs.find((t) => t.path === path);
      if (!tab || !isSavableKind(tab.kind) || !tab.dirty) return null;
      try {
        await writeFile(tab.path, tab.content);
      } catch (e) {
        return String(e);
      }
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.path === path
            ? clearDiskFields({...t, savedContent: t.content, dirty: false})
            : t,
        ),
      }));
      // T3 (план 20261105_001, T3-11): инкремент словаря сущностей разметкой
      // сохранённого документа; сбой не ломает сохранение (индекс — кэш).
      if (tab.kind === "markdown") {
        void updateEntitiesIndexForContent(getParentDir(path), tab.content);
      }
      return null;
    },

    saveAllDirty: async () => {
      const dirty = get().tabs.filter((t) => t.dirty && isSavableKind(t.kind));
      let firstError: string | null = null;
      for (const tab of dirty) {
        const error = await get().saveTab(tab.path);
        if (error && firstError === null) firstError = error;
      }
      return firstError;
    },

    closeAllTabs: () => {
      clearAllScrollPositions();
      set({tabs: [], activePath: null});
    },

    remapPath: (oldPath, newPath) => {
      set((s) => {
        const tabs = s.tabs.map((t) => {
          const np = remapPath(t.path, oldPath, newPath);
          if (np && np !== t.path) {
            moveScrollPositions(t.path, np);
            return {...t, path: np, name: getFileName(np)};
          }
          return t;
        });
        const activePath = s.activePath
          ? (remapPath(s.activePath, oldPath, newPath) ?? s.activePath)
          : s.activePath;
        return {tabs, activePath};
      });
    },

    saveActive: async () => {
      const {activePath} = get();
      if (!activePath) return null;
      return get().saveTab(activePath);
    },

    saveActiveAs: async () => {
      const {tabs, activePath} = get();
      const tab = tabs.find((t) => t.path === activePath);
      if (!tab || !isSavableKind(tab.kind)) return {type: "cancelled"};

      const newPath = await saveFileDialog(tab.path);
      if (!newPath) return {type: "cancelled"};

      // Защита от случайной смены формата md ↔ yfm (идея §10.3) — только markdown
      if (tab.kind === "markdown" && isMdYfmSwap(getExtension(tab.path), getExtension(newPath))) {
        return {type: "confirm", newPath};
      }

      const error = await writeAndMove(newPath);
      return error ? {type: "error", error} : {type: "saved", newPath};
    },

    confirmSaveAs: async (newPath) => writeAndMove(newPath),

    syncTabWithDisk: (path, diskContent) => {
      const tab = get().tabs.find((t) => t.path === path);
      if (!tab) return;
      const decision = decideDiskSync(tab, diskContent);
      if (decision.action === "noop") return;
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.path !== path) return t;
          switch (decision.action) {
            case "mark-missing":
              return {...t, diskStatus: "missing"};
            case "clear-status":
              return clearDiskFields(t);
            case "reload":
              return {
                ...clearDiskFields(t),
                content: decision.content,
                savedContent: decision.content,
                dirty: false,
                externalRevision: (t.externalRevision ?? 0) + 1,
              };
            case "mark-changed":
              return {...t, diskStatus: "changed", diskContent: decision.content};
          }
        }),
      }));
      if (decision.action === "reload" && tab.kind === "markdown") {
        void updateEntitiesIndexForContent(getParentDir(path), decision.content);
      }
    },

    reloadTabFromDisk: (path) => {
      const tab = get().tabs.find((t) => t.path === path);
      if (!tab || tab.diskContent === undefined) return;
      const content = tab.diskContent;
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.path === path
            ? {
                ...clearDiskFields(t),
                content,
                savedContent: content,
                dirty: false,
                externalRevision: (t.externalRevision ?? 0) + 1,
              }
            : t,
        ),
      }));
      if (tab.kind === "markdown") {
        void updateEntitiesIndexForContent(getParentDir(path), content);
      }
    },

    keepTabVersion: (path) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.path === path && t.diskStatus === "changed" ? clearDiskFields(t) : t,
        ),
      }));
    },
  };
});
