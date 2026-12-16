import {beforeEach, describe, expect, it} from "vitest";
import {parseDocument} from "yaml";
import {createConfigStore, type ConfigIo} from "./configStore";
import {getFileKind} from "../lib/utils";
import {resetTextFormatOverrides} from "../lib/textFormats";
import type {RuntimeLlmModel} from "../lib/agent/config";

const WS = "C:\\ws\\project.vasyavig-workspace";
const CONFIG_PATH = "C:\\ws\\config_default.vasyavig.yaml";
const LEGACY_PATH = "C:\\ws\\vasyavig.yaml";

const BASE_CONFIG = `version: 1
unknown_top: keep
llm:
  default_model: fast
  providers:
    p:
      base_url: https://llm.example/v1
      api_key: crypto__TEST_ENV__abc
  models:
    fast:
      provider: p
      label: Fast
      model: small
    strong:
      label: Strong
      base_url: https://llm.example/v1
      model: large
      api_key: crypto__TEST_ENV__def
app:
  files:
    hidden: false
    text:
      extensions: [custom]
      names: [.env]
`;

const RUNTIME_MODEL: RuntimeLlmModel = {
  label: "Fast",
  baseUrl: "https://llm.example/v1",
  model: "small",
  apiKey: "crypto__TEST_ENV__abc",
  temperature: 0.2,
  maxTokens: 4096,
  contextLimit: 32000,
  timeoutMs: 60000,
  capabilities: {streaming: true, jsonMode: false, tools: false},
  dataScope: "perimeter",
};

function fakeIo(initial: Record<string, string> = {}, opts: {slug?: string} = {}) {
  const files = {...initial};
  const writes: Array<{path: string; content: string}> = [];
  const io: ConfigIo = {
    readFile: async (path) => {
      if (!(path in files)) {
        throw new Error(`cannot read ${path}: The system cannot find the file specified. (os error 2)`);
      }
      return files[path];
    },
    writeFile: async (path, content) => {
      files[path] = content;
      writes.push({path, content});
    },
    ...(opts.slug !== undefined ? {getSlug: async () => opts.slug as string} : {}),
  };
  return {io, files, writes};
}

function rawConfig(text: string): Record<string, unknown> {
  return parseDocument(text).toJS() as Record<string, unknown>;
}

beforeEach(() => {
  resetTextFormatOverrides();
});

describe("configStore loading", () => {
  it("loads models and default model from config_default.vasyavig.yaml next to workspace", async () => {
    const {io} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);

    await store.getState().loadForWorkspace(WS);

    const state = store.getState();
    expect(state.status).toBe("ready");
    expect(state.configPath).toBe(CONFIG_PATH);
    expect(Object.keys(state.models)).toEqual(["fast", "strong"]);
    expect(state.selectedModel).toBe("fast");
    expect(state.getSelectedModel()).toMatchObject({
      model: "small",
      baseUrl: "https://llm.example/v1",
      apiKey: "crypto__TEST_ENV__abc",
    });
    expect(state.writable).toBe(true);
    // app.files.text из конфига дополняет встроенный дефолт.
    expect(getFileKind("C:/docs/a.custom")).toBe("text");
    expect(getFileKind("C:/docs/.env")).toBe("text");
    expect(getFileKind("C:/docs/a.mk")).toBe("text");
  });

  it("uses slug from VASYAVIG_CONFIG_SLUG (стор получает его из Rust)", async () => {
    const slugPath = "C:\\ws\\config_andrey.vasyavig.yaml";
    const {io} = fakeIo({[slugPath]: BASE_CONFIG}, {slug: "andrey"});
    const store = createConfigStore(io);

    await store.getState().loadForWorkspace(WS);

    expect(store.getState().status).toBe("ready");
    expect(store.getState().configPath).toBe(slugPath);
  });

  it("uses defaults without a file and creates config_default.vasyavig.yaml on the first save", async () => {
    const {io, files, writes} = fakeIo();
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    expect(store.getState().status).toBe("missing");
    expect(store.getState().models).toEqual({});
    expect(store.getState().writable).toBe(true);

    const result = await store.getState().addModel("fast", RUNTIME_MODEL);

    expect(result.ok).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe(CONFIG_PATH);
    expect(files[CONFIG_PATH]).toContain("version: 1");
    expect(files[CONFIG_PATH]).toContain("default_model: fast");
    expect(files[CONFIG_PATH]).toContain("встроенный дефолт");
    expect(store.getState().selectedModel).toBe("fast");
    expect(store.getState().status).toBe("ready");
  });

  it("falls back to legacy vasyavig.yaml and writes to the new file on save", async () => {
    const {io, files, writes} = fakeIo({[LEGACY_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);

    await store.getState().loadForWorkspace(WS);

    expect(store.getState().status).toBe("ready");
    expect(store.getState().configPath).toBe(CONFIG_PATH);
    expect(Object.keys(store.getState().models)).toEqual(["fast", "strong"]);

    const result = await store.getState().setSelectedModel("strong");

    expect(result.ok).toBe(true);
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe(CONFIG_PATH);
    expect(files[LEGACY_PATH]).toBe(BASE_CONFIG);
    expect(rawConfig(files[CONFIG_PATH]).unknown_top).toBe("keep");
  });

  it("does not overwrite an invalid config and stays on defaults", async () => {
    const invalid =
      "version: 1\nllm:\n  models:\n    m:\n      base_url: https://llm.example/v1\n      model: x\n      api_key: plain-secret\n";
    const {io, files, writes} = fakeIo({[CONFIG_PATH]: invalid});
    const store = createConfigStore(io);

    await store.getState().loadForWorkspace(WS);

    expect(store.getState().status).toBe("error");
    expect(store.getState().writable).toBe(false);
    expect(store.getState().error).toMatch(/api_key/);
    expect(files[CONFIG_PATH]).toBe(invalid);

    const result = await store.getState().addModel("m", {...RUNTIME_MODEL, apiKey: ""});
    expect(result.ok).toBe(false);
    expect(writes).toHaveLength(0);
    expect(files[CONFIG_PATH]).toBe(invalid);
  });

  it("resets to defaults when the workspace is closed", async () => {
    const {io} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);
    expect(getFileKind("C:/docs/a.custom")).toBe("text");

    await store.getState().loadForWorkspace(null);

    expect(store.getState().status).toBe("idle");
    expect(store.getState().configPath).toBeNull();
    expect(store.getState().models).toEqual({});
    expect(getFileKind("C:/docs/a.custom")).toBe("unsupported");
  });
});

describe("configStore model switching", () => {
  it("writes default_model while preserving unknown keys", async () => {
    const {io, files, writes} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    const result = await store.getState().setSelectedModel("strong");

    expect(result.ok).toBe(true);
    expect(store.getState().selectedModel).toBe("strong");
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe(CONFIG_PATH);

    const raw = rawConfig(files[CONFIG_PATH]);
    const llm = raw.llm as Record<string, unknown>;
    expect(llm.default_model).toBe("strong");
    expect(raw.unknown_top).toBe("keep");
    expect((llm.models as Record<string, unknown>).fast).toBeTruthy();
  });

  it("ignores an unknown model id and does not write", async () => {
    const {io, writes} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    const result = await store.getState().setSelectedModel("missing");

    expect(result.ok).toBe(false);
    expect(store.getState().selectedModel).toBe("fast");
    expect(writes).toHaveLength(0);
  });

  it("keeps the in-memory choice but reports a write error", async () => {
    const {io} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const failing: ConfigIo = {
      readFile: io.readFile,
      writeFile: async () => {
        throw new Error("disk full");
      },
    };
    const store = createConfigStore(failing);
    await store.getState().loadForWorkspace(WS);

    const result = await store.getState().setSelectedModel("strong");

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/disk full/);
    expect(store.getState().selectedModel).toBe("strong");
    expect(store.getState().error).toMatch(/disk full/);
  });

  it("falls back to the first remaining model after removing the default", async () => {
    const {io} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    const result = await store.getState().removeModel("fast");

    expect(result.ok).toBe(true);
    expect(Object.keys(store.getState().models)).toEqual(["strong"]);
    expect(store.getState().selectedModel).toBe("strong");
  });

  it("addModel rejects a plain API key", async () => {
    const {io, writes} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    const result = await store.getState().addModel("plain", {
      ...RUNTIME_MODEL,
      label: "Plain",
      model: "x",
      apiKey: "sk-plain",
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/api_key/);
    expect(writes).toHaveLength(0);
  });
});

describe("configStore reload", () => {
  it("picks up external edits on reload", async () => {
    const {io, files} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    files[CONFIG_PATH] = BASE_CONFIG.replace("default_model: fast", "default_model: strong");
    await store.getState().reload();

    expect(store.getState().selectedModel).toBe("strong");
  });

  it("keeps the last valid config if an external edit breaks the file", async () => {
    const {io, files} = fakeIo({[CONFIG_PATH]: BASE_CONFIG});
    const store = createConfigStore(io);
    await store.getState().loadForWorkspace(WS);

    files[CONFIG_PATH] = "version: 1\nllm: [broken";
    await store.getState().reload();

    expect(store.getState().status).toBe("error");
    expect(store.getState().writable).toBe(false);
    expect(Object.keys(store.getState().models)).toEqual(["fast", "strong"]);
  });
});
