// @vitest-environment jsdom
import {beforeEach, describe, expect, it} from "vitest";
import {
  ASSISTANT_WIDTH_STORAGE_KEY,
  clampAssistantWidth,
  DEFAULT_ASSISTANT_WIDTH,
  loadAssistantWidth,
  maxAssistantWidth,
  MAX_ASSISTANT_WIDTH,
  MIN_ASSISTANT_WIDTH,
  saveAssistantWidth,
} from "./assistantPanelWidth";

beforeEach(() => {
  localStorage.clear();
});

describe("assistantPanelWidth (20261222_412)", () => {
  it("клампит ширину в границы MIN/MAX и округляет", () => {
    expect(clampAssistantWidth(100)).toBe(MIN_ASSISTANT_WIDTH);
    expect(clampAssistantWidth(9999)).toBe(MAX_ASSISTANT_WIDTH);
    expect(clampAssistantWidth(412.6)).toBe(413);
    expect(clampAssistantWidth(420, 300)).toBe(300);
    expect(clampAssistantWidth(Number.NaN)).toBe(DEFAULT_ASSISTANT_WIDTH);
  });

  it("maxAssistantWidth учитывает окно, сайдбар и минимум основной области", () => {
    // 1280 - 260 - 10 - 360 = 650
    expect(maxAssistantWidth(1280, 260)).toBe(650);
    // слишком узкое окно — не опускаемся ниже MIN
    expect(maxAssistantWidth(500, 260)).toBe(MIN_ASSISTANT_WIDTH);
    // очень широкое окно — не выше MAX
    expect(maxAssistantWidth(4000, 260)).toBe(MAX_ASSISTANT_WIDTH);
  });

  it("сохраняет и восстанавливает ширину из localStorage", () => {
    expect(loadAssistantWidth()).toBe(DEFAULT_ASSISTANT_WIDTH);
    saveAssistantWidth(480);
    expect(localStorage.getItem(ASSISTANT_WIDTH_STORAGE_KEY)).toBe("480");
    expect(loadAssistantWidth()).toBe(480);
  });

  it("нечисловое и выходящее за границы значение при восстановлении чинится", () => {
    localStorage.setItem(ASSISTANT_WIDTH_STORAGE_KEY, "abc");
    expect(loadAssistantWidth()).toBe(DEFAULT_ASSISTANT_WIDTH);
    localStorage.setItem(ASSISTANT_WIDTH_STORAGE_KEY, "10");
    expect(loadAssistantWidth()).toBe(MIN_ASSISTANT_WIDTH);
    localStorage.setItem(ASSISTANT_WIDTH_STORAGE_KEY, "9999");
    expect(loadAssistantWidth()).toBe(MAX_ASSISTANT_WIDTH);
  });
});
