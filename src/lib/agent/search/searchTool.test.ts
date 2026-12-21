import {describe, expect, it} from "vitest";
import type {FileNode} from "../../../types";
import type {HarnessIndexEntry} from "../../harnessIndex";
import {createSessionIds} from "../ids";
import {createToolBudget, DEFAULT_POLICY_LIMITS} from "../policy";
import {executeTool} from "../tools";
import {fakeDeps, makeIndex, makeTab} from "../tools/testDeps";
import type {RootInfo} from "../../rootColors";

const ROOT = "C:\\ws";
const ROOT_INFO: RootInfo = {path: ROOT, color: "blue", alias: "Workspace", harness: true};
const ULID_A = "01JG2S4H6K" + "A".repeat(16);
const ULID_B = "01JG2S4H6K" + "B".repeat(16);
const FILE_A = "C:\\ws\\docs\\a.md";
const FILE_B = "C:\\ws\\docs\\b.md";

function leaf(path: string): FileNode {
  return {name: path.split("\\").pop() ?? path, path, isDir: false, children: null};
}

function base() {
  const entries: HarnessIndexEntry[] = [
    {
      ulid: ULID_A,
      path: "docs/a.md",
      title: "Alpha Plan",
      type: "plan",
      project: "p",
      created: "2026-12-10",
      updated: "2026-12-18",
    },
    {
      ulid: ULID_B,
      path: "docs/b.md",
      title: "Beta Result",
      type: "result",
      project: "p",
      created: "2026-12-15",
      updated: "2026-12-15",
    },
  ];
  return fakeDeps({
    tabs: [makeTab(FILE_A, "# Alpha\n\nneedle text\n")],
    activePath: FILE_A,
    roots: [ROOT_INFO],
    files: {[FILE_A]: "# Alpha\n\nneedle text\n", [FILE_B]: "# Beta\n"},
    indexes: [makeIndex(ROOT, entries)],
    trees: {[ROOT]: [leaf(FILE_A), leaf(FILE_B)]},
  });
}

function context(deps: ReturnType<typeof fakeDeps>["deps"]) {
  return {
    tier: "read" as const,
    ids: createSessionIds(),
    deps,
    budget: createToolBudget(),
    limits: DEFAULT_POLICY_LIMITS,
  };
}

describe("search_documents: расширенный контракт (VSV-REQ-00021)", () => {
  it("принимает query + фильтры и возвращает единый формат без абсолютных путей", async () => {
    const {deps} = base();
    const result = await executeTool(
      "search_documents",
      {query: "beta", type: "result", dateFrom: "2026-12-01", dateTo: "2026-12-31", limit: 5},
      context(deps),
    );
    expect(result.ok).toBe(true);
    const list = result.result as Array<Record<string, unknown>>;
    expect(list[0]).toMatchObject({path: "docs/b.md", source: "registry", type: "result", ulid: ULID_B});
    expect(JSON.stringify(result.result)).not.toContain("C:\\\\ws");
    expect(JSON.stringify(result.result)).not.toContain("C:/ws");
  });

  it("запрос без query и фильтров — ошибка валидации", async () => {
    const {deps} = base();
    const result = await executeTool("search_documents", {}, context(deps));
    expect(result).toMatchObject({ok: false, code: "invalid_argument"});
  });

  it("фильтр без query допустим; invalid date / неизвестный аргумент — ошибки", async () => {
    const {deps} = base();
    const filterOnly = await executeTool(
      "search_documents",
      {type: "plan"},
      context(deps),
    );
    expect(filterOnly.ok).toBe(true);
    expect((filterOnly.result as Array<Record<string, unknown>>)[0]).toMatchObject({
      path: "docs/a.md",
      ulid: ULID_A,
    });

    const badDate = await executeTool(
      "search_documents",
      {query: "alpha", dateFrom: "2026-13-45"},
      context(deps),
    );
    expect(badDate).toMatchObject({ok: false, code: "invalid_argument"});

    const badKey = await executeTool(
      "search_documents",
      {query: "alpha", stage: "x"},
      context(deps),
    );
    expect(badKey).toMatchObject({ok: false, code: "unknown_argument"});

    const badRange = await executeTool(
      "search_documents",
      {query: "alpha", dateFrom: "2026-12-31", dateTo: "2026-12-01"},
      context(deps),
    );
    expect(badRange).toMatchObject({ok: false, code: "invalid_argument"});
  });

  it("ulid и rootId работают вместе с фильтрами", async () => {
    const {deps} = base();
    const ctx = context(deps);
    const rootId = ctx.ids.rootId(ROOT);
    const byUlid = await executeTool(
      "search_documents",
      {ulid: ULID_B.slice(0, 12), rootId},
      ctx,
    );
    expect(byUlid.ok).toBe(true);
    expect((byUlid.result as Array<Record<string, unknown>>)[0]).toMatchObject({
      path: "docs/b.md",
      ulid: ULID_B,
    });

    const unknownRoot = await executeTool(
      "search_documents",
      {query: "alpha", rootId: "root-99"},
      context(deps),
    );
    expect(unknownRoot).toMatchObject({ok: false, code: "unknown_root_id"});
  });
});
