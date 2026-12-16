import {useEffect, useRef} from "react";
import "../../lib/monacoSetup";
import Editor, {type OnMount} from "@monaco-editor/react";
import {useThemeValue} from "@gravity-ui/uikit";
import {getMonacoLanguage} from "../../lib/utils";
import {getScrollPosition, saveScrollPosition} from "../../lib/scrollPositions";
import {canonicalFsPath} from "../../lib/tabDiskSync";
import {useEditorStore} from "../../store/editorStore";

interface Props {
  content: string;
  path: string;
  /** Редактируемый режим (text-вкладки); по умолчанию — read-only просмотр. */
  editable?: boolean;
  onChange?: (value: string) => void;
}

function hasOpenTab(path: string): boolean {
  const key = canonicalFsPath(path);
  return useEditorStore.getState().tabs.some((t) => canonicalFsPath(t.path) === key);
}

/** Позиция Monaco сохраняется только пока вкладка открыта (VSV-REQ-00011). */
function saveMonacoScroll(path: string, top: number, left: number): void {
  if (!hasOpenTab(path)) return;
  saveScrollPosition(path, "monaco", {top, left});
}

/** Monaco: подсветка по расширению; read-only viewer или редактор (идея §4.2.3). */
export function MonacoViewer({content, path, editable = false, onChange}: Props) {
  const themeValue = useThemeValue();
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const pathRef = useRef(path);
  const pendingRestore = useRef(false);
  const disposing = useRef(false);
  const prevContent = useRef(content);
  const prevPath = useRef(path);

  // VSV-REQ-00011: смена вкладки в том же инстансе MonacoViewer (без
  // размонтирования) — запоминаем позицию старой, планируем восстановление новой.
  const pathChanged = prevPath.current !== path;
  if (pathChanged) {
    const editor = editorRef.current;
    if (editor) {
      saveMonacoScroll(prevPath.current, editor.getScrollTop(), editor.getScrollLeft());
    }
    prevPath.current = path;
    pathRef.current = path;
    pendingRestore.current = true;
  }

  // VSV-REQ-00012: внешняя смена содержимого — фиксируем текущий скролл
  // до обновления модели и возвращаем его после коммита.
  if (prevContent.current !== content) {
    prevContent.current = content;
    if (!pathChanged && !pendingRestore.current) {
      const editor = editorRef.current;
      if (editor) {
        saveMonacoScroll(path, editor.getScrollTop(), editor.getScrollLeft());
      }
      pendingRestore.current = true;
    }
  }

  useEffect(() => {
    if (!pendingRestore.current) return;
    const editor = editorRef.current;
    if (!editor) {
      pendingRestore.current = false;
      return;
    }
    const saved = getScrollPosition(path, "monaco");
    const target = saved ?? {top: 0, left: 0};
    const restore = () => {
      if (!editorRef.current) return;
      editor.setScrollPosition({scrollTop: target.top, scrollLeft: target.left});
    };
    restore();
    const frame = requestAnimationFrame(() => {
      restore();
      pendingRestore.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [path, content]);

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor;
    disposing.current = false;
    pendingRestore.current = true;
    const saved = getScrollPosition(pathRef.current, "monaco");
    const target = saved ?? {top: 0, left: 0};
    requestAnimationFrame(() => {
      if (!editorRef.current) return;
      editorRef.current.setScrollPosition({scrollTop: target.top, scrollLeft: target.left});
      pendingRestore.current = false;
    });
    editor.onDidScrollChange(() => {
      if (pendingRestore.current || disposing.current) return;
      saveMonacoScroll(pathRef.current, editor.getScrollTop(), editor.getScrollLeft());
    });
    editor.onDidDispose(() => {
      if (disposing.current) return;
      disposing.current = true;
      saveMonacoScroll(pathRef.current, editor.getScrollTop(), editor.getScrollLeft());
    });
  };

  return (
    <Editor
      height="100%"
      path={path}
      language={getMonacoLanguage(path)}
      value={content}
      theme={themeValue === "dark" ? "vs-dark" : "vs"}
      saveViewState={false}
      onMount={handleMount}
      onChange={editable ? (value) => onChange?.(value ?? "") : undefined}
      options={{
        readOnly: !editable,
        minimap: {enabled: false},
        wordWrap: "on",
        scrollBeyondLastLine: false,
        automaticLayout: true,
      }}
    />
  );
}
