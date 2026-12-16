import {useEffect, useRef} from "react";
import {MarkdownEditorView, useMarkdownEditor} from "@gravity-ui/markdown-editor";
import {useThemeValue} from "@gravity-ui/uikit";
import {useEditorStore} from "../../store/editorStore";
import {useFileStore} from "../../store/fileStore";
import {useUiStore} from "../../store/uiStore";
import {spellcheckExtension} from "../../lib/spellcheckExtension";
import {preserveUrlsExtension} from "../../lib/preserveUrlsExtension";
import {anchorNavigationExtension} from "../../lib/anchorNavigationExtension";
import {imageSrcExtension} from "../../lib/imageSrcExtension";
import {mermaidWysiwygExtension} from "../../lib/mermaidWysiwygExtension";
import {harnessUlidExtension} from "../../lib/harnessUlidExtension";
import {harnessUlidMarkupExtension} from "../../lib/harnessUlidMarkupExtension";
import {vasEntityExtension} from "../../lib/vasEntityExtension";
import {vasEntityMarkupExtension} from "../../lib/vasEntityMarkupExtension";
import {registryHighlightExtension} from "../../lib/registryHighlightExtension";
import {cursorPosExtension, cursorPosMarkupExtension} from "../../lib/cursorPosExtension";
import {
  selectionMarkupExtension,
  selectionPmExtension,
} from "../../lib/agent/selectionExtension";
import {useSelectionStore} from "../../store/selectionStore";
import {useHarnessStore} from "../../store/harnessStore";
import {setMermaidTheme} from "../../lib/mermaidRenderer";
import {combineExtensions} from "../../lib/combineExtensions";
import {registerEditor, unregisterEditor} from "../../lib/editorRegistry";
import {getParentDir} from "../../lib/utils";
import {resolveRoot} from "../../lib/roots";
import type {ScrollPanel} from "../../lib/scrollPositions";
import {useScrollPersistence} from "../../hooks/useScrollPersistence";

interface Props {
  path: string;
  initialContent: string;
}

interface SavedScroll {
  element: HTMLElement;
  top: number;
  left: number;
}

/** Запоминает прокрутку скроллеров панели (редактор/превью) перед заменой контента. */
function captureScrollPositions(root: ParentNode): SavedScroll[] {
  const saved: SavedScroll[] = [];
  root.querySelectorAll<HTMLElement>("*").forEach((element) => {
    if (element.scrollTop !== 0 || element.scrollLeft !== 0) {
      saved.push({element, top: element.scrollTop, left: element.scrollLeft});
    }
  });
  return saved;
}

function restoreScrollPositions(saved: SavedScroll[]): void {
  for (const {element, top, left} of saved) {
    if (element.scrollTop !== top) element.scrollTop = top;
    if (element.scrollLeft !== left) element.scrollLeft = left;
  }
}

/**
 * Обёртка над Gravity UI Markdown Editor.
 * Компонент монтируется один раз на файл (key={path} снаружи) —
 * initialContent читается только при монтировании, дальше источник правды — store.
 */
export function MarkdownEditor({path, initialContent}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const editor = useMarkdownEditor(
    {
      preset: "full",
      md: {html: true, breaks: true, linkify: true},
      initial: {markup: initialContent, mode: "wysiwyg"},
      experimental: {preserveEmptyRows: true},
      // Markup-режим: подсветка/клики по harness-ulid:-ссылкам (task 20261027_004)
      // + позиция курсора для статус-бара (план 20261028_004, D5)
      markupConfig: {
        extensions: [
          harnessUlidMarkupExtension(path),
          cursorPosMarkupExtension(),
          selectionMarkupExtension(path),
          // сущности vas-entity: чипы + команды разметки (T3)
          vasEntityMarkupExtension(path),
        ],
      },
      wysiwygConfig: {
        extensions: combineExtensions(
          spellcheckExtension(),
          preserveUrlsExtension(),
          anchorNavigationExtension(),
          // rootPath читается лениво — корни могут добавиться после файла
          imageSrcExtension(getParentDir(path), () => {
            const roots = useFileStore.getState().roots;
            return resolveRoot(path, roots)?.path ?? null;
          }),
          // mermaid-диаграммы (design D2); ownerPath — для закрытия модалки с вкладкой
          mermaidWysiwygExtension(path),
          // harness-yaml: ULID-ссылки в WYSIWYG (task 20261025_001, D7)
          harnessUlidExtension(path),
          // позиция курсора для статус-бара (план 20261028_004, D5)
          cursorPosExtension(),
          // выделение для get_selection / контекст-чипов (Phase 8.2)
          selectionPmExtension(path),
          // сущности vas-entity: чипы + команды разметки (T3)
          vasEntityExtension(path),
          // подсветка форм справочника в неразмеченном тексте (T6-3)
          registryHighlightExtension(getParentDir(path)),
        ),
      },
    },
    [path],
  );

  // editor-instance доступен кнопкам тулбара (phase 4)
  useEffect(() => {
    registerEditor(path, editor);
    return () => {
      unregisterEditor(path);
      useSelectionStore.getState().clearFor(path);
    };
  }, [editor, path]);

  // harness-репозиторий: лениво загрузить реестр ULID для каталога файла (D4)
  useEffect(() => {
    void useHarnessStore.getState().ensureIndex(getParentDir(path));
  }, [path]);

  // закрытие вкладки закрывает модалку правки её диаграммы (design D3)
  useEffect(() => {
    return () => {
      const ui = useUiStore.getState();
      if (ui.pendingMermaidEdit?.ownerPath === path) ui.setPendingMermaidEdit(null);
    };
  }, [path]);

  // тема диаграмм следует теме приложения (спека); ленивость — библиотека
  // грузится только при первом рендере диаграммы (design D1)
  const themeValue = useThemeValue();
  useEffect(() => {
    setMermaidTheme(themeValue === "dark");
  }, [themeValue]);

  // change -> store (урок §5: состояние текста живёт в Zustand, не в компоненте)
  const applyingExternal = useRef(false);
  useEffect(() => {
    const onChange = () => {
      // программный editor.replace при внешней перечитке не должен помечать
      // вкладку dirty из-за нормализации разметки сериализатором (VSV-REQ-00012)
      if (applyingExternal.current) return;
      useEditorStore.getState().updateContent(path, editor.getValue());
    };
    editor.on("change", onChange);
    return () => {
      editor.off("change", onChange);
    };
  }, [editor, path]);

  // Внешнее обновление содержимого (VSV-REQ-00012): авто-перечитка !dirty /
  // preview и «Перечитать с диска». Компонент не пересоздаём — заменяем
  // контент в editor и возвращаем прокрутку скроллеров панели.
  const syncRevision = useEditorStore(
    (s) => s.tabs.find((t) => t.path === path)?.externalRevision ?? 0,
  );
  const appliedRevision = useRef(syncRevision);
  useEffect(() => {
    if (syncRevision === appliedRevision.current) return;
    appliedRevision.current = syncRevision;
    const latest = useEditorStore.getState().tabs.find((t) => t.path === path);
    if (!latest || editor.getValue() === latest.content) return;
    const root = document.querySelector(".editor-area__content");
    const savedScroll = root ? captureScrollPositions(root) : [];
    applyingExternal.current = true;
    try {
      editor.replace(latest.content);
    } finally {
      queueMicrotask(() => {
        applyingExternal.current = false;
      });
    }
    restoreScrollPositions(savedScroll);
    if (root) {
      requestAnimationFrame(() => restoreScrollPositions(savedScroll));
    }
  }, [editor, path, syncRevision]);

  // Синхронизация режима из store (переключается через ModeSwitcher).
  // split = редактор WYSIWYG + отдельная панель превью (рендерится снаружи).
  const mode = useEditorStore((s) => s.tabs.find((t) => t.path === path)?.mode ?? "wysiwyg");
  useEffect(() => {
    const editorMode = mode === "markup" ? "markup" : "wysiwyg";
    if (editor.currentMode !== editorMode) {
      editor.setEditorMode(editorMode, {emit: false});
    }
  }, [editor, mode]);

  // VSV-REQ-00011: позиция прокрутки вкладки по панели/режиму.
  // Split хранит панель редактора отдельно от панели превью.
  const scrollPanel: ScrollPanel =
    mode === "split" ? "split-editor" : mode === "markup" ? "markup" : "wysiwyg";
  useScrollPersistence(
    path,
    scrollPanel,
    () => {
      const root = rootRef.current;
      if (!root) return null;
      const selector =
        scrollPanel === "markup" ? ".cm-scroller" : ".g-md-wysiwyg-editor__editor";
      return root.querySelector<HTMLElement>(selector);
    },
    [path, scrollPanel],
  );

  // stickyToolbar=false: тулбар Gravity и так не уезжает (он сиблинг скроллера,
  // а не его содержимое), а sticky-измерения дёргаются на каждый resize/scroll
  // и являются главным подозреваемым пропадания панелей (спека layout-stability)
  return (
    <MarkdownEditorView
      ref={rootRef}
      autofocus
      stickyToolbar={false}
      editor={editor}
      className="md-editor"
    />
  );
}
