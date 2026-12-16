import {beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("./useTauriFS", () => ({
  readFile: vi.fn(),
  readFileTextAuto: vi.fn(),
  writeFile: vi.fn(async () => {}),
  saveFileDialog: vi.fn(),
}));

vi.mock("../lib/entitiesIndex", () => ({
  updateEntitiesIndexForContent: vi.fn(async () => {}),
}));

const {readFileTextAuto, writeFile} = await import("./useTauriFS");
const {useEditorStore} = await import("../store/editorStore");
const {syncOpenTabsForPath} = await import("./syncTabsWithDisk");

const initialState = useEditorStore.getState();

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

beforeEach(() => {
  useEditorStore.setState(initialState, true);
  vi.clearAllMocks();
  (writeFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
});

describe("syncOpenTabsForPath", () => {
  it("обновляет открытую !dirty вкладку после внешнего изменения", async () => {
    const path = "C:/sync-test/a.md";
    useEditorStore.getState().openTab({path, kind: "markdown", content: "old"});
    (readFileTextAuto as ReturnType<typeof vi.fn>).mockResolvedValueOnce("new");
    syncOpenTabsForPath(path);
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      content: "new",
      savedContent: "new",
      dirty: false,
    });
    expect(readFileTextAuto).toHaveBeenCalledWith(path);
  });

  it("dirty-вкладка получает конфликт, а не перезапись", async () => {
    const path = "C:/sync-test/b.md";
    useEditorStore.getState().openTab({path, kind: "markdown", content: "old"});
    useEditorStore.getState().updateContent(path, "mine");
    (readFileTextAuto as ReturnType<typeof vi.fn>).mockResolvedValueOnce("external");
    syncOpenTabsForPath(path);
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      content: "mine",
      dirty: true,
      diskStatus: "changed",
      diskContent: "external",
    });
  });

  it("ошибка чтения помечает вкладку как отсутствующую", async () => {
    const path = "C:/sync-test/c.md";
    useEditorStore.getState().openTab({path, kind: "markdown", content: "old"});
    (readFileTextAuto as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("not found"));
    syncOpenTabsForPath(path);
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      content: "old",
      diskStatus: "missing",
    });
  });

  it("событие каталога синхронизирует вложенные открытые вкладки", async () => {
    const path = "C:/sync-test/docs/sub/d.md";
    useEditorStore.getState().openTab({path, kind: "text", content: "old"});
    (readFileTextAuto as ReturnType<typeof vi.fn>).mockResolvedValueOnce("new");
    syncOpenTabsForPath("C:\\sync-test\\docs");
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({content: "new"});
  });

  it("все text/markdown-вкладки (в т.ч. csv) читаются через readFileTextAuto", async () => {
    for (const [path, kind, content] of [
      ["C:/sync-test/e.csv", "text", "a;b"],
      ["C:/sync-test/e.cfg", "text", "x=1"],
    ] as const) {
      useEditorStore.getState().openTab({path, kind, content});
      (readFileTextAuto as ReturnType<typeof vi.fn>).mockResolvedValueOnce("a;c");
      syncOpenTabsForPath(path);
      await flush();
      expect(readFileTextAuto).toHaveBeenCalledWith(path);
      expect(useEditorStore.getState().tabs.find((t) => t.path === path)).toMatchObject({
        content: "a;c",
      });
    }
  });

  it("вкладки вне скоупа (image/email) не читаются", async () => {
    const path = "C:/sync-test/f.png";
    useEditorStore.getState().openTab({path, kind: "image", content: ""});
    syncOpenTabsForPath(path);
    await flush();
    expect(readFileTextAuto).not.toHaveBeenCalled();
    expect(useEditorStore.getState().tabs[0].diskStatus).toBeUndefined();
  });

  it("гонка async-чтений: старый результат не перетирает более свежий", async () => {
    const path = "C:/sync-test/g.md";
    useEditorStore.getState().openTab({path, kind: "markdown", content: "old"});
    const first = deferred<string>();
    const second = deferred<string>();
    (readFileTextAuto as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    syncOpenTabsForPath(path);
    syncOpenTabsForPath(path);
    second.resolve("latest");
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({content: "latest"});
    first.resolve("stale");
    await flush();
    expect(useEditorStore.getState().tabs[0]).toMatchObject({content: "latest"});
  });

  it("собственное сохранение: watcher с тем же текстом — noop без конфликта", async () => {
    const path = "C:/sync-test/h.md";
    useEditorStore.getState().openTab({path, kind: "markdown", content: "old"});
    useEditorStore.getState().updateContent(path, "mine");
    await useEditorStore.getState().saveTab(path);
    (readFileTextAuto as ReturnType<typeof vi.fn>).mockResolvedValueOnce("mine");
    syncOpenTabsForPath(path);
    await flush();
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({content: "mine", dirty: false});
    expect(tab.diskStatus).toBeUndefined();
  });
});
