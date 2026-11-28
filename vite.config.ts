import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react()],

  resolve: {
    alias: [
      // @diplodoc/transform делает require('highlight.js') — полный пакет
      // (~190 языков) утяжелил бы основной чанк (SplitPreview статический).
      // Базовые языки (sql/js/ts/py/json/bash/yaml/xml/css и др.) — common.
      // Точный матч по спецификатору: 'highlight.js/lib/core' не трогаем.
      {find: /^highlight\.js$/, replacement: "highlight.js/lib/common"},
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    // явно IPv4, не false — иначе белое окно на Windows (см. LESSONS_LEARNED.md §2)
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
