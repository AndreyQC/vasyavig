import {getFileMetadata} from "./useTauriFS";
import {useFileStore} from "../store/fileStore";

/**
 * Открытие внешних путей (задача 20261129_001): drag-and-drop и «Открыть
 * с помощью» из проводника ведут себя одинаково — папка ДОБАВЛЯЕТСЯ как
 * корень workspace (не заменяет), файлы открываются в табы.
 */
export async function openPaths(paths: string[]) {
  const fileStore = useFileStore.getState();
  for (const path of paths) {
    try {
      const meta = await getFileMetadata(path);
      if (meta.isDir) {
        await fileStore.addRootInteractive(path);
      } else {
        await fileStore.openFile(path);
      }
    } catch (e) {
      fileStore.setError(String(e));
    }
  }
}
