// @vitest-environment jsdom
import {describe, expect, it} from "vitest";
import transform from "@diplodoc/transform";
import DOMPurify from "dompurify";
import {PREVIEW_TRANSFORM_OPTIONS} from "./previewLinks";

/**
 * Подсветка код-блоков в превью (task 20261128_002). transform создаёт
 * markdown-it с highlight=makeHighlight(...) безусловно; с установленным
 * highlight.js (alias на lib/common в vite.config) fence'ы получают
 * `hljs <lang>` классы и токен-спаны. DOMPurify (как в SplitPreview) обязан
 * эти классы/спаны сохранять.
 */

function renderPreviewHtml(markdown: string): string {
  const {result} = transform(markdown, PREVIEW_TRANSFORM_OPTIONS);
  return DOMPurify.sanitize(result.html);
}

describe("подсветка код-блоков в превью", () => {
  it("sql: класс hljs sql + токен-спаны переживают DOMPurify", () => {
    const html = renderPreviewHtml("```sql\nSELECT id FROM users WHERE name = 'иван';\n```");
    expect(html).toContain('class="hljs sql"');
    expect(html).toContain("hljs-keyword"); // SELECT / FROM / WHERE
    expect(html).toContain("hljs-string"); // 'иван'
  });

  it("js: alias резолвится, токены есть", () => {
    const html = renderPreviewHtml("```js\nconst x = 42;\n```");
    expect(html).toContain('class="hljs js"');
    expect(html).toMatch(/hljs-(keyword|number)/);
  });

  it("fence без info-строки: hljs класс, токен-спанов нет", () => {
    const html = renderPreviewHtml("```\nplain text\n```");
    expect(html).toContain('class="hljs"');
    expect(html).not.toContain("hljs-keyword");
  });

  it("неизвестный язык: hljs без языка, текст экранирован", () => {
    const html = renderPreviewHtml("```nosuchlang\nSELECT 1;\n```");
    expect(html).toContain('class="hljs"');
    expect(html).not.toContain("hljs-keyword");
    expect(html).toContain("SELECT 1;");
  });

  it("регрессия sanitizeOptions: class и id не срезаются", () => {
    // частичные sanitizeOptions заменяли дефолты transform (без слияния) —
    // срезались ВСЕ class/id; теперь расширяем defaultOptions.
    // NB: `language-mermaid` transform не выдаёт вовсе (hljs не знает язык,
    // markdown-it использует вывод highlight'ера verbatim) — селектор
    // mermaid-постобработки в SplitPreview не матчится: отдельная проблема.
    const html = renderPreviewHtml("```mermaid\ngraph TD; A-->B;\n```\n\n# Заголовок\n");
    expect(html).toContain('class="hljs"');
    expect(html).toMatch(/<h1[^>]*id="/);
  });
});
