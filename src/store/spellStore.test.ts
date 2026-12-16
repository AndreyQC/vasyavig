// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from "vitest";

const STORAGE_KEY = "vasyavig.spellcheck";

async function loadStore() {
  vi.resetModules();
  const mod = await import("./spellStore");
  return mod.useSpellStore;
}

function storedState(): Record<string, unknown> {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as {state: Record<string, unknown>}).state : {};
}

beforeEach(() => {
  localStorage.clear();
});

describe("spellStore persistence (VSV-REQ-00010)", () => {
  it("при отсутствии сохранённых значений — умолчания ON и RU+EN", async () => {
    const store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: true, lang: "both"});
  });

  it("сохраняет ON/OFF и словарь в localStorage и восстанавливает после перезапуска", async () => {
    let store = await loadStore();
    store.getState().setEnabled(false);
    store.getState().setLang("ru");
    expect(storedState()).toMatchObject({enabled: false, lang: "ru"});

    store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: false, lang: "ru"});
  });

  it("если пользователь поставил OFF, после перезапуска проверка остаётся выключенной", async () => {
    let store = await loadStore();
    store.getState().setLang("en");
    store.getState().setEnabled(false);

    store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: false, lang: "en"});
  });

  it("после OFF → ON восстанавливается последний выбранный словарь, а не умолчание", async () => {
    let store = await loadStore();
    store.getState().setLang("ru");
    store.getState().setEnabled(false);

    store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: false, lang: "ru"});
    store.getState().setEnabled(true);
    expect(store.getState()).toMatchObject({enabled: true, lang: "ru"});

    store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: true, lang: "ru"});
  });

  it("выбранный словарь EN/RU/RU+EN сохраняется между перезапусками", async () => {
    for (const lang of ["en", "ru", "both"] as const) {
      let store = await loadStore();
      store.getState().setLang(lang);
      store = await loadStore();
      expect(store.getState().lang).toBe(lang);
    }
  });

  it("эфемерные blocks и version не пишутся в localStorage", async () => {
    const store = await loadStore();
    store.getState().setBlocks([{pos: 0, errors: [{word: "слово", start: 0, end: 5}]}]);
    expect(storedState()).toEqual({enabled: true, lang: "both"});
  });

  it("битые сохранённые значения не ломают старт — действуют умолчания", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({state: {enabled: "nope", lang: "de"}, version: 0}),
    );
    const store = await loadStore();
    expect(store.getState()).toMatchObject({enabled: true, lang: "both"});
  });

  it("настройки лежат в глобальном ключе приложения, отдельном от workspace", async () => {
    const store = await loadStore();
    store.getState().setEnabled(false);
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem("vasyavig.settings")).toBeNull();
  });
});
