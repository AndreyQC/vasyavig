import {describe, expect, it} from "vitest";
import type {FileNode} from "../../../types";
import type {RootInfo} from "../../rootColors";
import {SearchIndex} from "./index";
import {
  FallbackSearchBackend,
  LocalLexicalBackend,
  MemorySearchBackend,
  createAppSearchBackend,
  parseMemoryConnection,
  type MemoryTransport,
} from "./memory";
import type {SearchBackend, SearchResponse} from "./types";

const ROOT = "C:\\ws";
const INFO: RootInfo = {path: ROOT, color: "blue", alias: "Workspace", harness: false};

function leaf(path: string): FileNode {
  return {name: path.split("\\").pop() ?? path, path, isDir: false, children: null};
}

function localBackend(): SearchBackend {
  const index = new SearchIndex({
    getRoots: () => [INFO],
    getTabs: () => [],
    getHarnessIndexes: () => [],
    getFileTree: () => [leaf(`${ROOT}\\notes.md`)],
    readFile: async () => "needle local content\n",
    getTaskSource: () => {
      throw new Error("no task source");
    },
  });
  return new LocalLexicalBackend(index);
}

describe("порт поиска и задел под asisay_memory_service (VSV-REQ-00023)", () => {
  it("по умолчанию подключение памяти выключено и безопасно", () => {
    expect(parseMemoryConnection(undefined)).toEqual({
      enabled: false,
      baseUrl: "",
      space: "",
      token: "",
    });
  });

  it("включённое подключение требует http(s), space и crypto-токен (plain отклоняется)", () => {
    const valid = parseMemoryConnection({
      enabled: true,
      base_url: "https://memory.internal",
      space: "personal-tasks",
      token: "crypto__MEMORY_TOKEN__ciphertext-part",
    });
    expect(valid).toMatchObject({enabled: true, space: "personal-tasks"});
    expect(() =>
      parseMemoryConnection({
        enabled: true,
        base_url: "https://memory.internal",
        space: "personal-tasks",
        token: "plain-secret-token",
      }),
    ).toThrow(/crypto__/);
    expect(() =>
      parseMemoryConnection({enabled: true, base_url: "ftp://x", space: "s", token: "crypto__A__b"}),
    ).toThrow(/base_url/);
  });

  it("локальный бэкенд работает через порт без абсолютных путей", async () => {
    const backend = localBackend();
    const response = await backend.search({query: "needle", limit: 10});
    expect(response.total).toBe(1);
    expect(response.results[0]).toMatchObject({source: "file", path: "notes.md"});
    expect(JSON.stringify(response)).not.toContain("C:\\\\ws");
  });

  it("MemorySearchBackend приводит ответ сервиса к единому формату", async () => {
    const transport: MemoryTransport = {
      search: async (_config, request) => {
        expect(request).toMatchObject({spaces: ["personal-tasks"], mode: "fulltext"});
        return [
          {ulid: "01JG2S4H6KAAAAAAAAAAAAAAAA", title: "Memory doc", snippet: "x".repeat(400), score: 0.9},
        ];
      },
    };
    const backend = new MemorySearchBackend(
      {enabled: true, baseUrl: "https://memory.internal", space: "personal-tasks", token: "crypto__A__b"},
      transport,
    );
    const response = await backend.search({query: "needle", limit: 5});
    expect(response.results[0]).toMatchObject({
      source: "memory",
      title: "Memory doc",
      ulid: "01JG2S4H6KAAAAAAAAAAAAAAAA",
    });
    expect(response.results[0].snippet.length).toBeLessThanOrEqual(200);
  });

  it("при недоступном сервисе памяти поиск деградирует на локальный движок", async () => {
    const local = localBackend();
    const failing: SearchBackend = {
      id: "memory-failing",
      search: async (): Promise<SearchResponse> => {
        throw new Error("service unavailable");
      },
    };
    const backend = new FallbackSearchBackend(local, failing);
    const response = await backend.search({query: "needle", limit: 10});
    expect(response.results[0]).toMatchObject({source: "file", path: "notes.md"});

    // Без настроенного сервиса памяти (remote=null) локальный движок работает.
    const appBackend = createAppSearchBackend(
      new SearchIndex({
        getRoots: () => [INFO],
        getTabs: () => [],
        getHarnessIndexes: () => [],
        getFileTree: () => [leaf(`${ROOT}\\notes.md`)],
        readFile: async () => "needle local content\n",
        getTaskSource: () => {
          throw new Error("no task source");
        },
      }),
    );
    const localOnly = await appBackend.search({query: "needle", limit: 10});
    expect(localOnly.total).toBe(1);
  });
});
