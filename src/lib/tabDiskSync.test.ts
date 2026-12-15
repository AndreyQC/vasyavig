import {describe, expect, it} from "vitest";
import {
  canonicalFsPath,
  decideDiskSync,
  isSyncedKind,
  pathAffectsTab,
} from "./tabDiskSync";

const base = {
  content: "old",
  savedContent: "old",
  dirty: false,
};

describe("tabDiskSync paths", () => {
  it("канонизирует сепараторы и регистр пути (D-15)", () => {
    expect(canonicalFsPath("C:\\Repo\\Docs\\A.MD")).toBe("c:/repo/docs/a.md");
  });

  it("событие того же файла затрагивает вкладку (сепараторы/регистр)", () => {
    expect(pathAffectsTab("C:\\repo\\a.md", "c:/repo/A.MD")).toBe(true);
  });

  it("событие каталога затрагивает вложенные вкладки", () => {
    expect(pathAffectsTab("C:/repo/docs", "C:/repo/docs/sub/a.md")).toBe(true);
  });

  it("событие соседнего файла/каталога не затрагивает вкладку", () => {
    expect(pathAffectsTab("C:/repo/docs/a.md", "C:/repo/docs/ab.md")).toBe(false);
    expect(pathAffectsTab("C:/repo/docs2", "C:/repo/docs/a.md")).toBe(false);
  });

  it("синхронизируются markdown и text, прочие kind — нет", () => {
    expect(isSyncedKind("markdown")).toBe(true);
    expect(isSyncedKind("text")).toBe(true);
    expect(isSyncedKind("image")).toBe(false);
    expect(isSyncedKind("email")).toBe(false);
    expect(isSyncedKind("html")).toBe(false);
  });
});

describe("decideDiskSync", () => {
  it("clean/preview → reload с новым содержимым", () => {
    expect(decideDiskSync(base, "external")).toEqual({action: "reload", content: "external"});
  });

  it("содержимое совпадает с вкладкой → noop (собственное сохранение)", () => {
    expect(decideDiskSync(base, "old")).toEqual({action: "noop"});
  });

  it("dirty → mark-changed с внешним содержимым", () => {
    const dirty = {...base, content: "mine", dirty: true, savedContent: "old"};
    expect(decideDiskSync(dirty, "external")).toEqual({
      action: "mark-changed",
      content: "external",
    });
  });

  it("чтение не удалось → mark-missing; повторно — noop", () => {
    expect(decideDiskSync(base, null)).toEqual({action: "mark-missing"});
    expect(decideDiskSync({...base, diskStatus: "missing"}, null)).toEqual({action: "noop"});
  });

  it("файл вернулся с тем же содержимым → clear-status", () => {
    expect(decideDiskSync({...base, diskStatus: "missing"}, "old")).toEqual({
      action: "clear-status",
    });
    expect(decideDiskSync({...base, diskStatus: "changed"}, "old")).toEqual({
      action: "clear-status",
    });
  });

  it("dirty + внешнее содержимое совпало с текущим → noop", () => {
    const dirty = {...base, content: "mine", dirty: true, savedContent: "old"};
    expect(decideDiskSync(dirty, "mine")).toEqual({action: "noop"});
  });

  it("файл вернулся другим у clean → reload, у dirty → mark-changed", () => {
    expect(decideDiskSync({...base, diskStatus: "missing"}, "external")).toEqual({
      action: "reload",
      content: "external",
    });
    const dirty = {...base, content: "mine", dirty: true, savedContent: "old"};
    expect(decideDiskSync({...dirty, diskStatus: "missing"}, "external")).toEqual({
      action: "mark-changed",
      content: "external",
    });
  });
});
