import {beforeEach, describe, expect, it} from "vitest";
import {useUiStore} from "./uiStore";

const initialUi = useUiStore.getState();

beforeEach(() => {
  useUiStore.setState(initialUi, true);
});

describe("uiStore.recentWorkspaces (план 20261028_004, D8)", () => {
  it("setLastWorkspacePath добавляет путь в недавние", () => {
    useUiStore.getState().setLastWorkspacePath("C:/a.vasyavig-workspace");
    expect(useUiStore.getState().recentWorkspaces).toEqual(["C:/a.vasyavig-workspace"]);
  });

  it("повторное открытие поднимает путь наверх без дубликата", () => {
    const s = useUiStore.getState();
    s.setLastWorkspacePath("C:/a.vasyavig-workspace");
    s.setLastWorkspacePath("C:/b.vasyavig-workspace");
    s.setLastWorkspacePath("C:/a.vasyavig-workspace");
    expect(useUiStore.getState().recentWorkspaces).toEqual([
      "C:/a.vasyavig-workspace",
      "C:/b.vasyavig-workspace",
    ]);
  });

  it("список ограничен пятью", () => {
    const s = useUiStore.getState();
    for (let i = 0; i < 7; i++) {
      s.setLastWorkspacePath(`C:/ws${i}.vasyavig-workspace`);
    }
    const recents = useUiStore.getState().recentWorkspaces;
    expect(recents).toHaveLength(5);
    expect(recents[0]).toBe("C:/ws6.vasyavig-workspace");
  });

  it("null не трогает список недавних", () => {
    const s = useUiStore.getState();
    s.setLastWorkspacePath("C:/a.vasyavig-workspace");
    s.setLastWorkspacePath(null);
    expect(useUiStore.getState().recentWorkspaces).toEqual(["C:/a.vasyavig-workspace"]);
    expect(useUiStore.getState().lastWorkspacePath).toBeNull();
  });
});

describe("uiStore.pendingCreateKind (план 20261028_004, D3)", () => {
  it("setPendingCreateDir по умолчанию — файл", () => {
    useUiStore.getState().setPendingCreateDir("C:/docs");
    expect(useUiStore.getState().pendingCreateKind).toBe("file");
  });

  it("режим папки передаётся явно", () => {
    useUiStore.getState().setPendingCreateDir("C:/docs", "dir");
    expect(useUiStore.getState().pendingCreateKind).toBe("dir");
    useUiStore.getState().setPendingCreateDir(null);
    expect(useUiStore.getState().pendingCreateDir).toBeNull();
    // kind остаётся до следующего запроса — читается до сброса в confirmCreate
    expect(useUiStore.getState().pendingCreateKind).toBe("dir");
  });
});

describe("uiStore.treeViews / chronoSession (VSV-REQ-00001/00004/00015)", () => {
  it("вид по умолчанию — файлы, сессия хронографа пустая", () => {
    expect(useUiStore.getState().treeViews).toEqual({});
    expect(useUiStore.getState().chronoSession).toEqual({});
  });

  it("смена вида не сбрасывает сессионное состояние хронографа", () => {
    const s = useUiStore.getState();
    s.setChronoSession("/repo", () => ({
      expandedDates: ["2026-12-10"],
      openTypes: {"2026-12-10": "plan"},
      monthOverrides: {},
    }));
    s.setTreeView("/repo", "chrono");
    expect(useUiStore.getState().treeViews["/repo"]).toBe("chrono");
    expect(useUiStore.getState().chronoSession["/repo"]?.expandedDates).toEqual(["2026-12-10"]);
    s.setTreeView("/repo", "files");
    expect(useUiStore.getState().chronoSession["/repo"]?.expandedDates).toEqual(["2026-12-10"]);
  });

  it("вид просмотра независим по корням (VSV-REQ-00001 v4)", () => {
    const s = useUiStore.getState();
    s.setTreeView("/a", "chrono");
    s.setTreeView("/b", "files");
    const views = useUiStore.getState().treeViews;
    expect(views["/a"]).toBe("chrono");
    expect(views["/b"]).toBe("files");
    // корень без настройки использует дефолт — файлы
    expect(views["/c"] ?? "files").toBe("files");
  });

  it("сессия хронографа разделена по корням", () => {
    const s = useUiStore.getState();
    s.setChronoSession("/a", (prev) => ({...prev, expandedDates: ["2026-12-10"]}));
    s.setChronoSession("/b", (prev) => ({...prev, expandedDates: ["2026-11-20"]}));
    const sessions = useUiStore.getState().chronoSession;
    expect(sessions["/a"].expandedDates).toEqual(["2026-12-10"]);
    expect(sessions["/b"].expandedDates).toEqual(["2026-11-20"]);
  });

});

describe("uiStore.quickOpenOpen / cursorPos (план 20261028_004, D5/D7)", () => {
  it("открытие/закрытие палитры", () => {
    useUiStore.getState().setQuickOpenOpen(true);
    expect(useUiStore.getState().quickOpenOpen).toBe(true);
    useUiStore.getState().setQuickOpenOpen(false);
    expect(useUiStore.getState().quickOpenOpen).toBe(false);
  });

  it("позиция курсора ставится и сбрасывается", () => {
    useUiStore.getState().setCursorPos({line: 3, col: 7});
    expect(useUiStore.getState().cursorPos).toEqual({line: 3, col: 7});
    useUiStore.getState().setCursorPos(null);
    expect(useUiStore.getState().cursorPos).toBeNull();
  });
});
