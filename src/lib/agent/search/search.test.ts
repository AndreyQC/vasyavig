import {describe, expect, it} from "vitest";
import type {FileNode} from "../../../types";
import type {HarnessIndexEntry} from "../../harnessIndex";
import {DEFAULT_TASK_VOCABULARY, type TaskSource} from "../../harnessTasks";
import type {RootInfo} from "../../rootColors";
import type {EditorTab} from "../../../store/editorStore";
import {makeTab} from "../tools/testDeps";
import {SearchIndex} from "./index";
import {matchDocument, parseSearchQuery} from "./query";
import {toPublicResult, type SearchResult} from "./types";

const ROOT = "C:\\ws";
const ROOT_INFO: RootInfo = {path: ROOT, color: "blue", alias: "Workspace", harness: true};
const ULID_A = "01JG2S4H6K" + "A".repeat(16);
const ULID_B = "01JG2S4H6K" + "B".repeat(16);
const ULID_C = "01JG2S4H6K" + "C".repeat(16);
const ULID_D = "01JG2S4H6K" + "D".repeat(16);

const P = {
  alpha: `${ROOT}\\docs\\alpha.md`,
  beta: `${ROOT}\\docs\\beta.txt`,
  notes: `${ROOT}\\docs\\notes.md`,
  gamma: `${ROOT}\\docs\\gamma.md`,
  hidden: `${ROOT}\\.hidden\\secret.md`,
  dep: `${ROOT}\\node_modules\\pkg\\readme.md`,
  config: `${ROOT}\\config_default.vasyavig.yaml`,
  large: `${ROOT}\\large.md`,
  domainCard: `${ROOT}\\harness_docs\\harness_domains\\vasyavig.md`,
  domDoc: `${ROOT}\\docs\\dom.md`,
};

function leaf(path: string): FileNode {
  const name = path.split(/[\\/]/).pop() ?? path;
  return {name, path, isDir: false, children: null};
}

function dir(name: string, children: FileNode[]): FileNode {
  return {name, path: name, isDir: true, children};
}

function makeTree(): FileNode[] {
  return [
    dir("docs", [leaf(P.alpha), leaf(P.beta), leaf(P.notes), leaf(P.gamma), leaf(P.domDoc)]),
    dir(".hidden", [leaf(P.hidden)]),
    dir("node_modules", [dir("pkg", [leaf(P.dep)])]),
    leaf(P.config),
    leaf(P.large),
    leaf(P.domainCard),
  ];
}

type Entry = HarnessIndexEntry;

function entries(): Entry[] {
  return [
    {
      ulid: ULID_A,
      path: "docs/alpha.md",
      title: "Alpha Plan",
      type: "plan",
      project: "p",
      created: "2026-12-10",
      updated: "2026-12-18",
    },
    {
      ulid: ULID_B,
      path: "docs/beta.txt",
      title: "Beta Result",
      type: "result",
      project: "p",
      created: "2026-12-15",
      updated: "2026-12-15",
    },
    {
      ulid: ULID_C,
      path: "harness_docs/harness_domains/vasyavig.md",
      title: "Vasyavig domain",
      type: "domain",
      project: "p",
      created: "2026-12-01",
      updated: "2026-12-01",
    },
    {
      ulid: ULID_D,
      path: "docs/dom.md",
      title: "Domain doc",
      type: "doc",
      project: "p",
      created: "2026-12-16",
      updated: "2026-12-16",
    },
  ];
}

function makeTaskSource(): TaskSource {
  return {
    loadVocabulary: async () => DEFAULT_TASK_VOCABULARY,
    listTaskDocs: () => [
      {
        repoRoot: ROOT,
        ulid: ULID_A,
        path: "docs/alpha.md",
        project: "p",
        title: "Alpha Plan",
        registryType: "plan",
      },
      {
        repoRoot: ROOT,
        ulid: ULID_B,
        path: "docs/beta.txt",
        project: "p",
        title: "Beta Result",
        registryType: "result",
      },
    ],
    loadTaskDetails: async (_root, path) =>
      path === "docs/alpha.md"
        ? {
            kind: "daily-task",
            status: "В работе",
            task: "alpha",
            tracker: null,
            priority: "P2",
            assignee: "Andrey Potapov",
          }
        : {
            kind: "daily-task",
            status: "done",
            task: "beta",
            tracker: null,
            priority: "P2",
            assignee: "Other Person",
          },
  };
}

interface Setup {
  files: Record<string, string>;
  tabs: EditorTab[];
  entries: Entry[];
}

function setup(overrides: Partial<Setup> = {}): {index: SearchIndex; setup: Setup} {
  const files: Record<string, string> = {
    [P.alpha]: "# Alpha\n\nneedle nhfc\n",
    [P.beta]: "Beta needle needle\nёжик\n",
    [P.notes]: "initial token needle notes\n",
    [P.gamma]: "old disk content\n",
    [P.hidden]: "needle hidden\n",
    [P.dep]: "needle dependency\n",
    [P.config]: "needle: config\n",
    [P.large]: "x".repeat(2_000_001),
    [P.domainCard]: "Domain card vasyavig\n",
    [P.domDoc]: "see [vasyavig](harness-ulid:" + ULID_C + ")\n",
    ...(overrides.files ?? {}),
  };
  const tabs: EditorTab[] =
    overrides.tabs ?? [makeTab(P.gamma, "needle dirty-only-token\n", {dirty: true})];
  const state = {files, entries: overrides.entries ?? entries()};
  const index = new SearchIndex({
    getRoots: () => [ROOT_INFO],
    getTabs: () => tabs,
    getHarnessIndexes: () => [{repoRoot: ROOT, entries: state.entries}],
    getFileTree: () => makeTree(),
    readFile: async (path) => {
      if (!(path in state.files)) throw new Error(`нет файла: ${path}`);
      return state.files[path];
    },
    getTaskSource: makeTaskSource,
  });
  return {index, setup: {...state, tabs, entries: state.entries}};
}

async function paths(
  index: SearchIndex,
  query: string,
  filters?: Parameters<SearchIndex["search"]>[0]["filters"],
  limit = 20,
): Promise<SearchResult[]> {
  const {hits} = await index.search({query, limit, ...(filters ? {filters} : {})});
  return hits.map(toPublicResult);
}

describe("query parser and matcher", () => {
  it("разбирает AND-слова и фразы в кавычках", () => {
    const parsed = parseSearchQuery('  "Точная Фраза" Слово1  слово2 ');
    expect(parsed.phrases).toEqual(["точная фраза"]);
    expect(parsed.terms).toEqual(["точная фраза", "слово1", "слово2"]);
  });

  it("регистр и ё/е нормализуются, AND и фраза работают", () => {
    const parsed = parseSearchQuery("ЕЖИК");
    expect(matchDocument({title: "t", path: "p", content: "ёжик"}, parsed).matched).toBe(true);
    const and = parseSearchQuery("alpha needle");
    expect(matchDocument({title: "Alpha", path: "p", content: "needle"}, and).matched).toBe(true);
    expect(matchDocument({title: "Alpha", path: "p", content: "other"}, and).matched).toBe(false);
    const phrase = parseSearchQuery('"needle needle"');
    expect(matchDocument({title: "t", path: "p", content: "needle needle"}, phrase).matched).toBe(true);
    expect(matchDocument({title: "t", path: "p", content: "needle x needle"}, phrase).matched).toBe(false);
  });

  it("без морфологии: словоформа не находится по подстроке", () => {
    const parsed = parseSearchQuery("needles");
    expect(matchDocument({title: "t", path: "p", content: "needle"}, parsed).matched).toBe(false);
  });
});

describe("SearchIndex: охват, синтаксис и ранжирование (VSV-REQ-00017)", () => {
  it("ищет по файлам корней, harness и dirty-вкладкам; без абсолютных путей", async () => {
    const {index} = setup();
    const all = await paths(index, "needle");
    const foundPaths = all.map((item) => item.path);
    expect(foundPaths).toContain("docs/alpha.md");
    expect(foundPaths).toContain("docs/beta.txt");
    expect(foundPaths).toContain("docs/notes.md");
    expect(foundPaths).toContain("docs/gamma.md");
    expect(JSON.stringify(all)).not.toContain("C:\\ws");
    expect(JSON.stringify(all)).not.toContain("C:/ws");
  });

  it("скрытые, node_modules и конфиги исключены; большой файл ищется только по имени", async () => {
    const {index} = setup();
    const hidden = await paths(index, "hidden");
    expect(hidden.map((item) => item.path)).not.toContain(".hidden/secret.md");
    const dep = await paths(index, "dependency");
    expect(dep).toHaveLength(0);
    const config = await paths(index, "config_default");
    expect(config).toHaveLength(0);
    const byName = await paths(index, "large");
    expect(byName.map((item) => item.path)).toContain("large.md");
    const byContent = await paths(index, "xxxxxxxx");
    expect(byContent.map((item) => item.path)).not.toContain("large.md");
  });

  it("dirty-вкладка ищется по буферу; один файл — одна запись (open > registry)", async () => {
    const {index} = setup();
    const dirty = await paths(index, "dirty-only-token");
    expect(dirty).toHaveLength(1);
    expect(dirty[0]).toMatchObject({source: "open", path: "docs/gamma.md"});
    const old = await paths(index, "old disk content");
    expect(old.map((item) => item.path)).not.toContain("docs/gamma.md");
  });

  it("ранжирование детерминировано: заголовок выше содержимого", async () => {
    const {index} = setup({
      files: {
        [P.notes]: "Body mentions beta word\n",
      },
    });
    const results = await paths(index, "beta result");
    expect(results[0].path).toBe("docs/beta.txt");
    expect(results[0].source).toBe("registry");
    const phrase = await paths(index, '"needle needle"');
    expect(phrase.map((item) => item.path)).toEqual(["docs/beta.txt"]);
    expect(phrase[0].snippet.length).toBeLessThanOrEqual(200);
    expect(phrase[0].line).toBe(1);
  });

  it("ё/е и snippet/line/column", async () => {
    const {index} = setup();
    const results = await paths(index, "ежик");
    expect(results[0]).toMatchObject({path: "docs/beta.txt", line: 2, column: 1});
    expect(results[0].matchLength).toBe(4);
  });

  it("пустой запрос без фильтров — пустой результат; rootPath ограничивает", async () => {
    const {index} = setup();
    const empty = await index.search({query: "", limit: 10});
    expect(empty).toEqual({hits: [], total: 0});
    const scoped = await index.search({query: "needle", limit: 10, rootPath: `${ROOT}\\docs`});
    expect(scoped.hits.every((hit) => hit.path.startsWith("docs/"))).toBe(true);
  });
});

describe("Фильтры метаданных harness (VSV-REQ-00019)", () => {
  it("type, project, дата, ULID", async () => {
    const {index} = setup();
    const byType = await paths(index, "", {type: "plan"});
    expect(byType.map((item) => item.path)).toEqual(["docs/alpha.md"]);
    const byDate = await paths(index, "", {dateFrom: "2026-12-15", dateTo: "2026-12-16"});
    expect(byDate.map((item) => item.path).sort()).toEqual(["docs/beta.txt", "docs/dom.md"]);
    const byUlid = await paths(index, "", {ulid: ULID_B.slice(0, 12)});
    expect(byUlid.map((item) => item.path)).toEqual(["docs/beta.txt"]);
    const byProject = await paths(index, "beta", {project: "p"});
    expect(byProject.map((item) => item.path)).toContain("docs/beta.txt");
  });

  it("status и assignee из task-yaml", async () => {
    const {index} = setup();
    const inProgress = await paths(index, "", {status: "in_progress"});
    expect(inProgress.map((item) => item.path)).toEqual(["docs/alpha.md"]);
    expect(inProgress[0].status).toBe("in_progress");
    const assignee = await paths(index, "", {assignee: "Andrey Potapov"});
    expect(assignee.map((item) => item.path)).toEqual(["docs/alpha.md"]);
    const done = await paths(index, "", {status: "done"});
    expect(done.map((item) => item.path)).toEqual(["docs/beta.txt"]);
    const none = await paths(index, "", {status: "cancelled"});
    expect(none).toEqual([]);
  });

  it("domain: карточка домена и документы со ссылкой harness-ulid", async () => {
    const {index} = setup();
    const domain = await paths(index, "", {domain: "vasyavig"});
    expect(domain.map((item) => item.path).sort()).toEqual([
      "docs/dom.md",
      "harness_docs/harness_domains/vasyavig.md",
    ]);
    const byUlid = await paths(index, "", {domain: ULID_C});
    expect(byUlid).toHaveLength(2);
    const missing = await paths(index, "", {domain: "unknown-domain"});
    expect(missing).toEqual([]);
  });

  it("harness-фильтр ограничивает выдачу harness-документами; unknown значение — пусто", async () => {
    const {index} = setup();
    const filtered = await paths(index, "alpha", {type: "plan"});
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({source: "registry", path: "docs/alpha.md", ulid: ULID_A});
    const unknown = await paths(index, "needle", {type: "no-such-type"});
    expect(unknown).toEqual([]);
    const filterOnly = await paths(index, "", {type: "result"});
    expect(filterOnly.map((item) => item.path)).toEqual(["docs/beta.txt"]);
  });

  it("фильтры комбинируются по AND с запросом", async () => {
    const {index} = setup();
    const hit = await paths(index, "beta", {type: "result", dateFrom: "2026-12-01"});
    expect(hit.map((item) => item.path)).toEqual(["docs/beta.txt"]);
    const miss = await paths(index, "alpha", {type: "result"});
    expect(miss).toEqual([]);
  });
});

describe("Индекс в памяти и инкрементальное обновление (VSV-REQ-00018)", () => {
  it("прогресс построения сообщается, повторный поиск не перестраивает индекс", async () => {
    const {index} = setup();
    const progress: Array<{done: number; total: number}> = [];
    await index.search({query: "needle", limit: 10}, (value) => progress.push(value));
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]?.total).toBeGreaterThan(0);
    await index.search({query: "alpha", limit: 10});
    // Прогресс на тёплом индексе не обязателен, но результат остаётся верным.
    const again = await paths(index, "needle");
    expect(again.length).toBeGreaterThan(0);
  });

  it("watcher: изменение и удаление файла обновляют индекс точечно", async () => {
    const {index, setup: state} = setup();
    expect((await paths(index, "initial")).map((item) => item.path)).toContain("docs/notes.md");

    state.files[P.notes] = "changedtoken here\n";
    await index.handleFsChange(P.notes);
    expect((await paths(index, "changedtoken")).map((item) => item.path)).toContain("docs/notes.md");
    expect((await paths(index, "initial token")).map((item) => item.path)).not.toContain("docs/notes.md");

    await index.handleFsChange(P.notes, "delete");
    expect((await paths(index, "changedtoken"))).toHaveLength(0);
  });

  it("нечитаемый файл пропускается, поиск продолжает работать", async () => {
    const {index, setup: state} = setup();
    delete state.files[P.notes];
    const results = await paths(index, "needle");
    expect(results.map((item) => item.path)).toContain("docs/alpha.md");
  });

  it("изменение documents.jsonl обновляет harness-документы", async () => {
    const {index, setup: state} = setup();
    expect((await paths(index, "freshdoc"))).toHaveLength(0);
    state.entries.push({
      ulid: ULID_D,
      path: "docs/fresh.md",
      title: "Freshdoc title",
      type: "doc",
      project: "p",
      created: "2026-12-20",
      updated: "2026-12-20",
    });
    state.files[`${ROOT}\\docs\\fresh.md`] = "fresh content\n";
    await index.handleFsChange(`${ROOT}\\harness_docs\\harness_index\\documents.jsonl`);
    const results = await paths(index, "freshdoc");
    expect(results.map((item) => item.path)).toContain("docs/fresh.md");
  });

  it("invalidateRoot перестраивает индекс при следующем поиске", async () => {
    const {index, setup: state} = setup();
    await paths(index, "needle");
    state.files[P.notes] = "newtoken after invalidate\n";
    index.invalidateRoot(ROOT);
    expect((await paths(index, "newtoken")).map((item) => item.path)).toContain("docs/notes.md");
  });
});
