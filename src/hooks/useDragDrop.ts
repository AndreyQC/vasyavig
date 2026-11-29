import {useEffect} from "react";
import {getCurrentWebviewWindow} from "@tauri-apps/api/webviewWindow";
import {openPaths} from "./openPaths";

/**
 * Drag-and-drop файлов и папок в окно приложения (идея §9):
 * папка — ДОБАВЛЯЕТСЯ как корень workspace (не заменяет), файлы — в табы.
 * Открытие путей — общий openPaths (с «Открыть с помощью», 20261129_001).
 */
export function useDragDrop() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    // try/catch: в браузере (Edge-диагностика) Tauri-API недоступно — не падаем
    try {
      getCurrentWebviewWindow()
        .onDragDropEvent((event) => {
          if (event.payload.type !== "drop") return;
          void openPaths(event.payload.paths);
        })
        .then((fn) => {
          if (cancelled) {
            fn();
          } else {
            unlisten = fn;
          }
        });
    } catch (e) {
      console.warn("drag-drop listener unavailable:", e);
    }

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
