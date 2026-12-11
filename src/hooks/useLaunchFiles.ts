import {useEffect} from "react";
import {invoke} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";
import {openPaths} from "./openPaths";

/**
 * Файлы запуска из проводника (задача 20261129_001): argv «Открыть с
 * помощью». Первый запуск — pull через take_launch_files (emit из setup
 * теряется, т.к. подписок фронтенда ещё нет); повторный запуск — событие
 * open-file-request от single-instance (вторая инстанция гасится, пути
 * пересылаются в первую). Открытие — общий openPaths (как drag-and-drop).
 */
export function useLaunchFiles() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    // try/catch: в браузере (Edge-диагностика) Tauri-API недоступно — не падаем
    const pull = async () => {
      try {
        const paths = await invoke<string[]>("take_launch_files");
        if (paths.length > 0) await openPaths(paths);
      } catch (e) {
        console.warn("launch files unavailable:", e);
      }
    };
    void pull();

    try {
      listen<{paths: string[]}>("open-file-request", (event) => {
        void openPaths(event.payload.paths);
      }).then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      });
    } catch (e) {
      console.warn("launch files listener unavailable:", e);
    }

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
