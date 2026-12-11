import {defineConfig} from "vitest/config";

/**
 * Конфигурация vitest.
 * - stub-css: пакеты (gravity-ui) тянут .css-импорты, которые vite-node не умеет
 *   исполнять как JS; в юнит-тестах стили не нужны — заменяем на пустой модуль.
 * - environment: node по умолчанию; тестам с DOM нужна прагма
 *   `// @vitest-environment jsdom` в шапке файла (devDep jsdom установлен).
 * - NODE_OPTIONS: Node 25+ объявляет глобальные localStorage/sessionStorage (без
 *   --localstorage-file их значение — undefined), а vitest не перекрывает уже
 *   существующие глобалы — jsdom-хранилище теряется, и persist-стор падает на
 *   setItem. Флаг снимает встроенное Web Storage. Через NODE_OPTIONS, а не
 *   poolOptions.*.execArgv: vitest пробрасывает в воркеры только известные ему флаги.
 */
if ("localStorage" in globalThis) {
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --no-experimental-webstorage`.trim();
}

export default defineConfig({
  plugins: [
    {
      name: "stub-css",
      enforce: "pre",
      resolveId(source) {
        if (source.endsWith(".css")) return "\0stub-css";
        return null;
      },
      load(id) {
        if (id === "\0stub-css") return "";
      },
    },
  ],
});
