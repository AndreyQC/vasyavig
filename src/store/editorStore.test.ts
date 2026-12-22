import {beforeEach, describe, expect, it, vi} from "vitest";
import {useEditorStore} from "./editorStore";
import {
  clearAllScrollPositions,
  getScrollPosition,
  saveScrollPosition,
} from "../lib/scrollPositions";

vi.mock("../hooks/useTauriFS", () => ({
  saveFileDialog: vi.fn(),
  writeFile: vi.fn(async () => {}),
}));

// T3: инкремент словаря сущностей — отдельный контур (vasEntity.test);
// здесь изолируем, чтобы не менять счётчик writeFile в кейсах сохранения.
vi.mock("../lib/entitiesIndex", () => ({
  updateEntitiesIndexForContent: vi.fn(async () => {}),
}));

const {writeFile, saveFileDialog} = await import("../hooks/useTauriFS");

const initialState = useEditorStore.getState();

beforeEach(() => {
  useEditorStore.setState(initialState, true);
  clearAllScrollPositions();
  vi.clearAllMocks();
  (writeFile as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
});

describe("editorStore.openTab", () => {
  it("добавляет вкладку и делает её активной", () => {
    useEditorStore.getState().openTab({path: "/a.md", kind: "markdown", content: "# A"});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({path: "/a.md", name: "a.md", dirty: false, mode: "wysiwyg"});
    expect(s.activePath).toBe("/a.md");
  });

  it("повторное открытие не дублирует вкладку, а активирует существующую", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.activePath).toBe("/a.md");
  });

  // D-15 (приёмка 20261108_001): пути из разных источников различаются
  // сепараторами/регистром — сравнение должно быть по канону, иначе дубль.
  it("активирует вкладку при несовпадении сепараторов/регистра пути (D-15)", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "C:\\repos\\repo\\docs\\a.md", kind: "markdown", content: "A"});
    st.openTab({path: "c:/repos/REPO/docs/A.MD", kind: "markdown", content: "A"});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.activePath).toBe("C:\\repos\\repo\\docs\\a.md");
  });
});

describe("editorStore.updateContent", () => {
  it("dirty=true при изменении и false при возврате к сохранённому", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "orig"});
    st.updateContent("/a.md", "changed");
    expect(useEditorStore.getState().tabs[0].dirty).toBe(true);
    st.updateContent("/a.md", "orig");
    expect(useEditorStore.getState().tabs[0].dirty).toBe(false);
  });

  it("не трогает другие вкладки", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.updateContent("/a.md", "A2");
    const s = useEditorStore.getState();
    expect(s.tabs.find((t) => t.path === "/b.md")?.content).toBe("B");
    expect(s.tabs.find((t) => t.path === "/b.md")?.dirty).toBe(false);
  });
});

describe("editorStore.closeTab", () => {
  it("при закрытии активной вкладки активирует последнюю оставшуюся", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.closeTab("/b.md");
    expect(useEditorStore.getState().activePath).toBe("/a.md");
  });

  it("при закрытии последней вкладки activePath=null", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.closeTab("/a.md");
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(0);
    expect(s.activePath).toBeNull();
  });

  it("закрытие неактивной вкладки не меняет activePath", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.closeTab("/a.md");
    expect(useEditorStore.getState().activePath).toBe("/b.md");
  });
});

describe("editorStore.setMode", () => {
  it("переключает режим конкретной вкладки", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.setMode("/a.md", "markup");
    expect(useEditorStore.getState().tabs[0].mode).toBe("markup");
  });
});

describe("editorStore.saveTab", () => {
  it("не сохраняет чистую вкладку", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    await expect(st.saveTab("/a.md")).resolves.toBeNull();
    expect(useEditorStore.getState().tabs[0].dirty).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("сохраняет dirty текстовую вкладку и снимает dirty (спека text-file-editing)", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.sql", kind: "text", content: "SELECT 1"});
    st.updateContent("/a.sql", "SELECT 2");
    await expect(st.saveTab("/a.sql")).resolves.toBeNull();
    expect(writeFile).toHaveBeenCalledWith("/a.sql", "SELECT 2");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab.dirty).toBe(false);
    expect(tab.savedContent).toBe("SELECT 2");
  });

  it("ошибка записи возвращает ошибку и сохраняет dirty", async () => {
    (writeFile as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("file locked"));
    const st = useEditorStore.getState();
    st.openTab({path: "/a.txt", kind: "text", content: "A"});
    st.updateContent("/a.txt", "B");
    await expect(st.saveTab("/a.txt")).resolves.toContain("file locked");
    expect(useEditorStore.getState().tabs[0].dirty).toBe(true);
  });

  it("вкладки-просмотрщики (image/email) не сохраняются даже при dirty", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.png", kind: "image", content: ""});
    st.openTab({path: "/a.eml", kind: "email", content: "Subject: x\r\n\r\ny"});
    useEditorStore.setState((s) => ({
      tabs: s.tabs.map((t) => ({...t, dirty: true})),
    }));
    await expect(st.saveTab("/a.png")).resolves.toBeNull();
    await expect(st.saveTab("/a.eml")).resolves.toBeNull();
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("editorStore.saveAllDirty", () => {
  it("сохраняет markdown и text, вкладки-просмотрщики пропускает", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.sql", kind: "text", content: "B"});
    st.openTab({path: "/c.png", kind: "image", content: ""});
    st.updateContent("/a.md", "A2");
    st.updateContent("/b.sql", "B2");
    useEditorStore.getState().setActiveTab("/c.png");
    useEditorStore.setState((s) => ({
      tabs: s.tabs.map((t) => (t.path === "/c.png" ? {...t, dirty: true} : t)),
    }));
    await expect(st.saveAllDirty()).resolves.toBeNull();
    const calls = (writeFile as ReturnType<typeof vi.fn>).mock.calls as [string, string][];
    expect(calls).toEqual([
      ["/a.md", "A2"],
      ["/b.sql", "B2"],
    ]);
  });
});

describe("editorStore.updateContent: вкладки-просмотрщики (design D1)", () => {
  it("image/email вкладки не меняют контент и не становятся dirty", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.png", kind: "image", content: ""});
    st.updateContent("/a.png", "hacked");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab.content).toBe("");
    expect(tab.dirty).toBe(false);
  });

  it("первая правка закрепляет preview text-вкладку (спека preview-tabs)", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.json", kind: "text", content: "{}"}, {preview: true});
    st.updateContent("/a.json", '{"x":1}');
    const tab = useEditorStore.getState().tabs[0];
    expect(tab.preview).toBe(false);
    expect(tab.dirty).toBe(true);
  });
});

describe("editorStore.closeAllTabs", () => {
  it("закрывает все вкладки", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.closeAllTabs();
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(0);
    expect(s.activePath).toBeNull();
  });
});

describe("editorStore preview-вкладки (спека preview-tabs)", () => {
  it("preview-открытие закрывает предыдущую preview-вкладку, закреплённые не трогает", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}); // закреплённая
    st.openTab({path: "/b.md", kind: "markdown", content: "B"}, {preview: true});
    st.openTab({path: "/c.md", kind: "markdown", content: "C"}, {preview: true});
    const s = useEditorStore.getState();
    expect(s.tabs.map((t) => t.path)).toEqual(["/a.md", "/c.md"]);
    expect(s.tabs[1].preview).toBe(true);
    expect(s.activePath).toBe("/c.md");
  });

  it("последовательные preview A→B→C оставляют одну preview-вкладку", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"}, {preview: true});
    st.openTab({path: "/c.md", kind: "markdown", content: "C"}, {preview: true});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0].path).toBe("/c.md");
  });

  it("повторный preview-клик по тому же файлу не создаёт дубль и не меняет статус", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0].preview).toBe(true);
  });

  it("закреплённое открытие существующей preview-вкладки закрепляет её (двойной клик)", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0].preview).toBe(false);
    // закреплённая больше не замещается следующим preview
    st.openTab({path: "/b.md", kind: "markdown", content: "B"}, {preview: true});
    expect(useEditorStore.getState().tabs.map((t) => t.path)).toEqual(["/a.md", "/b.md"]);
  });

  it("первая правка (переход в dirty) закрепляет preview-вкладку необратимо", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "orig"}, {preview: true});
    st.updateContent("/a.md", "changed");
    let s = useEditorStore.getState();
    expect(s.tabs[0].dirty).toBe(true);
    expect(s.tabs[0].preview).toBe(false);
    st.updateContent("/a.md", "orig"); // dirty снова false — закрепление остаётся
    s = useEditorStore.getState();
    expect(s.tabs[0].preview).toBe(false);
  });

  it("программный updateContent без изменения текста не закрепляет", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "orig"}, {preview: true});
    st.updateContent("/a.md", "orig");
    expect(useEditorStore.getState().tabs[0].preview).toBe(true);
  });

  it("preview-вкладка не бывает dirty до закрепления", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    expect(useEditorStore.getState().tabs[0].dirty).toBe(false);
  });
});

describe("editorStore: синхронизация с диском (VSV-REQ-00012)", () => {
  it("!dirty вкладка перечитывается автоматически и остаётся чистой", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.syncTabWithDisk("/a.md", "new");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({
      content: "new",
      savedContent: "new",
      dirty: false,
      externalRevision: 1,
    });
    expect(tab.diskStatus).toBeUndefined();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("preview-вкладка обновляется автоматически и остаётся preview", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"}, {preview: true});
    st.syncTabWithDisk("/a.md", "new");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({content: "new", dirty: false, preview: true});
  });

  it("фоновая (неактивная) вкладка обновляется без переключения на неё", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"});
    st.syncTabWithDisk("/a.md", "A2");
    const s = useEditorStore.getState();
    expect(s.activePath).toBe("/b.md");
    expect(s.tabs.find((t) => t.path === "/a.md")).toMatchObject({
      content: "A2",
      savedContent: "A2",
      dirty: false,
    });
  });

  it("текстовая (Monaco) вкладка синхронизируется как markdown", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.sql", kind: "text", content: "SELECT 1"});
    st.syncTabWithDisk("/a.sql", "SELECT 2");
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      content: "SELECT 2",
      savedContent: "SELECT 2",
      dirty: false,
    });
  });

  it("dirty-вкладка не перезаписывается: диск → конфликт changed", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    st.syncTabWithDisk("/a.md", "external");
    expect(useEditorStore.getState().tabs[0]).toMatchObject({
      content: "mine",
      savedContent: "old",
      dirty: true,
      diskStatus: "changed",
      diskContent: "external",
    });
    // дальнейшие правки не сбрасывают конфликт
    st.updateContent("/a.md", "mine2");
    expect(useEditorStore.getState().tabs[0].diskStatus).toBe("changed");
  });

  it("«Перечитать с диска» заменяет содержимое и снимает dirty (Split/превью получат content)", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    st.syncTabWithDisk("/a.md", "external");
    useEditorStore.getState().reloadTabFromDisk("/a.md");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({
      content: "external",
      savedContent: "external",
      dirty: false,
      externalRevision: 1,
    });
    expect(tab.diskStatus).toBeUndefined();
    expect(tab.diskContent).toBeUndefined();
  });

  it("«Оставить мои» сохраняет правки; последующее сохранение перезаписывает диск", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    st.syncTabWithDisk("/a.md", "external");
    useEditorStore.getState().keepTabVersion("/a.md");
    const afterKeep = useEditorStore.getState().tabs[0];
    expect(afterKeep).toMatchObject({content: "mine", dirty: true});
    expect(afterKeep.diskStatus).toBeUndefined();
    expect(afterKeep.diskContent).toBeUndefined();
    await expect(useEditorStore.getState().saveTab("/a.md")).resolves.toBeNull();
    expect(writeFile).toHaveBeenCalledWith("/a.md", "mine");
    expect(useEditorStore.getState().tabs[0]).toMatchObject({dirty: false, savedContent: "mine"});
  });

  it("собственное сохранение не вызывает повторного чтения и ложного конфликта", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    await useEditorStore.getState().saveTab("/a.md");
    // watcher прочитал тот же текст, что записали мы сами
    useEditorStore.getState().syncTabWithDisk("/a.md", "mine");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({content: "mine", savedContent: "mine", dirty: false});
    expect(tab.diskStatus).toBeUndefined();
    expect(tab.externalRevision).toBe(0);
  });

  it("удаление/переименование: вкладка помечается missing, правки не теряются, авто-закрытия нет", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    st.syncTabWithDisk("/a.md", null);
    const s = useEditorStore.getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0]).toMatchObject({
      content: "mine",
      dirty: true,
      diskStatus: "missing",
    });
    // повторное событие отсутствия — noop, статус не меняется
    st.syncTabWithDisk("/a.md", null);
    expect(useEditorStore.getState().tabs[0].diskStatus).toBe("missing");
  });

  it("missing-вкладка с правками сохраняется через «Сохранить как»", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.updateContent("/a.md", "mine");
    st.syncTabWithDisk("/a.md", null);
    (saveFileDialog as ReturnType<typeof vi.fn>).mockResolvedValueOnce("/b.md");
    await expect(useEditorStore.getState().saveActiveAs()).resolves.toEqual({
      type: "saved",
      newPath: "/b.md",
    });
    expect(writeFile).toHaveBeenCalledWith("/b.md", "mine");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({path: "/b.md", name: "b.md", savedContent: "mine", dirty: false});
    expect(tab.diskStatus).toBeUndefined();
  });

  it("вернувшийся файл снимает missing: тот же текст → clear, другой у clean → reload", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "old"});
    st.syncTabWithDisk("/a.md", null);
    expect(useEditorStore.getState().tabs[0].diskStatus).toBe("missing");
    st.syncTabWithDisk("/a.md", "old");
    expect(useEditorStore.getState().tabs[0].diskStatus).toBeUndefined();
    st.syncTabWithDisk("/a.md", null);
    st.syncTabWithDisk("/a.md", "restored");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab).toMatchObject({
      content: "restored",
      savedContent: "restored",
      dirty: false,
    });
    expect(tab.diskStatus).toBeUndefined();
  });
});

describe("editorStore: позиции прокрутки вкладок (VSV-REQ-00011)", () => {
  it("закрытие вкладки сбрасывает её позицию прокрутки", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    saveScrollPosition("/a.md", "wysiwyg", {top: 120, left: 0});
    st.closeTab("/a.md");
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
  });

  it("после закрытия и повторного открытия файл стартует сверху", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    saveScrollPosition("/a.md", "wysiwyg", {top: 120, left: 0});
    st.closeTab("/a.md");
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
  });

  it("свежее открытие сбрасывает устаревший след позиции пути", () => {
    const st = useEditorStore.getState();
    saveScrollPosition("/a.md", "wysiwyg", {top: 99, left: 0});
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
  });

  it("повторное открытие уже открытой вкладки не сбрасывает позицию", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    saveScrollPosition("/a.md", "wysiwyg", {top: 55, left: 0});
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    expect(getScrollPosition("/a.md", "wysiwyg")).toEqual({top: 55, left: 0});
  });

  it("closeAllTabs сбрасывает позиции всех вкладок", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.openTab({path: "/b.sql", kind: "text", content: "B"});
    saveScrollPosition("/a.md", "wysiwyg", {top: 10, left: 0});
    saveScrollPosition("/b.sql", "monaco", {top: 20, left: 0});
    st.closeAllTabs();
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.sql", "monaco")).toBeNull();
  });

  it("preview-замещение сбрасывает позицию замещённой preview-вкладки", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    saveScrollPosition("/a.md", "wysiwyg", {top: 77, left: 0});
    st.openTab({path: "/b.md", kind: "markdown", content: "B"}, {preview: true});
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.md", "wysiwyg")).toBeNull();
  });

  it("remapPath переносит позиции на новый путь", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    saveScrollPosition("/a.md", "wysiwyg", {top: 40, left: 0});
    saveScrollPosition("/a.md", "markup", {top: 60, left: 0});
    st.remapPath("/a.md", "/b.md");
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.md", "wysiwyg")).toEqual({top: 40, left: 0});
    expect(getScrollPosition("/b.md", "markup")).toEqual({top: 60, left: 0});
  });

  it("«Сохранить как» переносит позиции на новый путь", async () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.updateContent("/a.md", "A2");
    saveScrollPosition("/a.md", "wysiwyg", {top: 33, left: 0});
    (saveFileDialog as ReturnType<typeof vi.fn>).mockResolvedValueOnce("/b.md");
    await expect(useEditorStore.getState().saveActiveAs()).resolves.toEqual({
      type: "saved",
      newPath: "/b.md",
    });
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.md", "wysiwyg")).toEqual({top: 33, left: 0});
  });
});

describe("editorStore: закрепление вкладок (VSV-REQ-00016)", () => {
  it("новая вкладка не закреплена; toggleTabPin переключает флаг", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    expect(useEditorStore.getState().tabs[0].pinned).toBe(false);
    st.toggleTabPin("/a.md");
    expect(useEditorStore.getState().tabs[0].pinned).toBe(true);
    st.toggleTabPin("/a.md");
    expect(useEditorStore.getState().tabs[0].pinned).toBe(false);
  });

  it("закрепление preview-вкладки делает её постоянной", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"}, {preview: true});
    st.toggleTabPin("/a.md");
    const tab = useEditorStore.getState().tabs[0];
    expect(tab.pinned).toBe(true);
    expect(tab.preview).toBe(false);
    // следующая preview-вкладка не замещает закреплённую
    st.openTab({path: "/b.md", kind: "markdown", content: "B"}, {preview: true});
    expect(useEditorStore.getState().tabs.map((t) => t.path)).toEqual(["/a.md", "/b.md"]);
  });

  it("закреплённая вкладка закрывается явно (closeTab)", () => {
    const st = useEditorStore.getState();
    st.openTab({path: "/a.md", kind: "markdown", content: "A"});
    st.toggleTabPin("/a.md");
    st.closeTab("/a.md");
    expect(useEditorStore.getState().tabs).toHaveLength(0);
  });
});
