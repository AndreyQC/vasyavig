import {beforeEach, describe, expect, it} from "vitest";
import {
  clearAllScrollPositions,
  clearScrollPositions,
  getScrollPosition,
  moveScrollPositions,
  saveScrollPosition,
} from "./scrollPositions";

beforeEach(() => {
  clearAllScrollPositions();
});

describe("scrollPositions", () => {
  it("сохраняет и возвращает позицию панели", () => {
    saveScrollPosition("/docs/a.md", "wysiwyg", {top: 120, left: 0});
    expect(getScrollPosition("/docs/a.md", "wysiwyg")).toEqual({top: 120, left: 0});
  });

  it("панели одной вкладки независимы (Split: редактор и превью)", () => {
    saveScrollPosition("/a.md", "split-editor", {top: 100, left: 0});
    saveScrollPosition("/a.md", "split-preview", {top: 250, left: 0});
    expect(getScrollPosition("/a.md", "split-editor")).toEqual({top: 100, left: 0});
    expect(getScrollPosition("/a.md", "split-preview")).toEqual({top: 250, left: 0});
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
  });

  it("режимы WYSIWYG и Markup хранятся раздельно", () => {
    saveScrollPosition("/a.md", "wysiwyg", {top: 40, left: 0});
    saveScrollPosition("/a.md", "markup", {top: 90, left: 12});
    expect(getScrollPosition("/a.md", "wysiwyg")).toEqual({top: 40, left: 0});
    expect(getScrollPosition("/a.md", "markup")).toEqual({top: 90, left: 12});
  });

  it("пути сравниваются канонически (сепараторы/регистр, D-15)", () => {
    saveScrollPosition("C:\\Repo\\Docs\\A.MD", "monaco", {top: 42, left: 0});
    expect(getScrollPosition("c:/repo/docs/a.md", "monaco")).toEqual({top: 42, left: 0});
  });

  it("вкладки независимы; clearScrollPositions чистит только одну", () => {
    saveScrollPosition("/a.md", "wysiwyg", {top: 10, left: 0});
    saveScrollPosition("/b.md", "wysiwyg", {top: 20, left: 0});
    clearScrollPositions("/a.md");
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.md", "wysiwyg")).toEqual({top: 20, left: 0});
  });

  it("отрицательные/невалидные значения клампятся к нулю", () => {
    saveScrollPosition("/a.md", "monaco", {top: -5, left: Number.NaN});
    expect(getScrollPosition("/a.md", "monaco")).toEqual({top: 0, left: 0});
  });

  it("moveScrollPositions переносит позиции на новый путь (Save As / rename)", () => {
    saveScrollPosition("/a.md", "wysiwyg", {top: 10, left: 0});
    saveScrollPosition("/a.md", "markup", {top: 30, left: 0});
    moveScrollPositions("/a.md", "/b.md");
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.md", "wysiwyg")).toEqual({top: 10, left: 0});
    expect(getScrollPosition("/b.md", "markup")).toEqual({top: 30, left: 0});
  });

  it("moveScrollPositions мержит панели при совпадении цели", () => {
    saveScrollPosition("/a.md", "wysiwyg", {top: 10, left: 0});
    saveScrollPosition("/b.md", "markup", {top: 30, left: 0});
    moveScrollPositions("/a.md", "/b.md");
    expect(getScrollPosition("/b.md", "wysiwyg")).toEqual({top: 10, left: 0});
    expect(getScrollPosition("/b.md", "markup")).toEqual({top: 30, left: 0});
  });

  it("clearAllScrollPositions сбрасывает всё (перезапуск/закрытие всех)", () => {
    saveScrollPosition("/a.md", "wysiwyg", {top: 10, left: 0});
    saveScrollPosition("/b.sql", "monaco", {top: 20, left: 0});
    clearAllScrollPositions();
    expect(getScrollPosition("/a.md", "wysiwyg")).toBeNull();
    expect(getScrollPosition("/b.sql", "monaco")).toBeNull();
  });
});
