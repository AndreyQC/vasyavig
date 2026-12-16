import {describe, expect, it} from "vitest";
import {readFileSync} from "node:fs";
import {parseDocument} from "yaml";
import {
  CONFIG_FILE_NAME,
  ConfigError,
  configFileCandidatesForSlug,
  configFileNameForSlug,
  configPathForWorkspace,
  configPathsForWorkspace,
  createDefaultConfig,
  DEFAULT_MASKING_DETECTORS,
  isConfigFileName,
  isCryptoToken,
  llmRuntimeRequest,
  normalizeConfigSlug,
  parseConfig,
  parseCryptoToken,
  resolveRuntimeModels,
  serializeConfig,
  validateConfig,
  validateModelConfig,
  type RuntimeLlmModel,
} from "./config";

const CRYPTO_KEY = "crypto__VASYAVIG_LLM_KEY__gAAAAABsample";
const CRYPTO_PASSWORD = "crypto__TEST_ENV__neo4jpass";

const FULL_YAML = `
# комментарий должен пережить запись известных ключей
version: 1
custom_top:
  keep: me
llm:
  default_model: fast
  custom_llm: keep
  startup_probe: false
  startup_probe_timeout_s: 12
  roles:
    orchestrator: fast
    fallback: strong
  providers:
    perimeter:
      label: Perimeter
      base_url: "https://llm.perimeter.example/v1"
      api_format: openai_chat
      api_key: "${CRYPTO_KEY}"
      auth: bearer
      anthropic_version: "2023-06-01"
      enabled: true
      verify_ssl: false
      ssl_ca_bundle: certs/corp.pem
      headers:
        x-extra: yes
      custom_provider: keep
  models:
    fast:
      label: "Быстрая"
      provider: perimeter
      enabled: true
      context_window: 16000
      vision: true
      model: "qwen2.5-7b-instruct"
      temperature: 0.15
      max_tokens: 2048
      external: true
      system_prompt_path: prompts/fast_system.md
      user_prompt_template: prompts/fast_user.md
      custom_model: keep
    strong:
      base_url: "https://llm.perimeter.example/v1/"
      model: "qwen2.5-72b-instruct"
      api_key: ""
      api_format: anthropic_messages
      api_path: /messages
      auth: x_api_key
retry:
  max_attempts: 4
  delay_seconds: 1.5
  custom_retry: keep
neo4j:
  uri: bolt://db.example:7687
  user: neo4j
  password: "${CRYPTO_PASSWORD}"
  database: data-graph
  database_test: data-graph-test
  enabled: false
  custom_neo4j: keep
app:
  custom_app: keep
  editor:
    spellcheck: en
    custom_editor: keep
  files:
    hidden: true
    text:
      extensions: [MK, ".custom"]
      names: [".env", "MyFile"]
  assistant:
    enabled: false
    context:
      include_document: false
      include_selection: true
      max_chars: 5000
      chunking: none
    writes:
      require_confirmation: true
    masking:
      mode: preview
      detectors: [email, phone]
    audit:
      enabled: false
      retain_runs: 7
`;

function parseYaml(text: string): Record<string, unknown> {
  return parseDocument(text).toJS() as Record<string, unknown>;
}

describe("config defaults", () => {
  it("returns defaults for an empty document", () => {
    const config = parseConfig("");
    expect(config.version).toBe(1);
    expect(config.llm.models).toEqual({});
    expect(config.llm.providers).toEqual({});
    expect(config.llm.roles).toEqual({});
    expect(config.llm.defaultModel).toBe("");
    expect(config.llm.startupProbe).toBe(true);
    expect(config.llm.startupProbeTimeoutS).toBe(20);
    expect(config.retry).toEqual({maxAttempts: 3, delaySeconds: 2});
    expect(config.neo4j).toEqual({
      uri: "bolt://localhost:7687",
      user: "neo4j",
      password: "",
      database: "neo4j",
      databaseTest: "neo4j_test",
      enabled: true,
    });
    expect(config.app.editor).toEqual({spellcheck: "ru+en", defaultMode: "wysiwyg", fontSize: 14});
    expect(config.app.files.hidden).toBe(false);
    expect(config.app.assistant.masking).toEqual({
      // T1b: превью — дефолт (R1); T2 (N8): ner включён из коробки.
      mode: "preview",
      detectors: ["secrets", "email", "phone", "ner", "rules"],
    });
  });

  it("built-in text formats include safe dotfiles/extensions and exclude .env/env", () => {
    const {extensions, names} = parseConfig("").app.files.text;
    expect(extensions).toContain("txt");
    expect(extensions).toContain("mk");
    expect(extensions).toContain("toml");
    expect(extensions).toContain("sh");
    expect(extensions).not.toContain("env");
    expect(names).toContain(".gitignore");
    expect(names).toContain(".editorconfig");
    expect(names).toContain("makefile");
    expect(names).toContain("dockerfile");
    expect(names).not.toContain(".env");
    expect(names).not.toContain(".env.local");
  });

  it("D-17: секция masking без detectors — полный дефолт (включая rules)", () => {
    // Легаси-fallback ["secrets","email","phone","ner"] молча отключал
    // правила T6-9 в конфигах, где mode задан, а список детекторов — нет.
    const config = parseConfig(`
version: 1
app:
  assistant:
    masking:
      mode: preview
`);
    expect(config.app.assistant.masking.detectors).toEqual(DEFAULT_MASKING_DETECTORS);
  });

  it("fills optional DGT model fields with defaults and labels the model by id", () => {
    const config = parseConfig(`
version: 1
llm:
  models:
    minimal:
      base_url: https://example.test/v1
      model: test-model
`);
    const model = config.llm.models.minimal;
    expect(config.llm.defaultModel).toBe("minimal");
    expect(model.label).toBe("minimal");
    expect(model.apiKey).toBe("");
    expect(model.enabled).toBe(true);
    expect(model.vision).toBe(false);
    expect(model.external).toBe(false);
    expect(model.verifySsl).toBe(true);
    expect(model.headers).toEqual({});
  });
});

describe("config parsing", () => {
  it("parses full DGT-schema YAML with providers, models, roles, retry and neo4j", () => {
    const config = parseConfig(FULL_YAML);
    expect(config.llm.defaultModel).toBe("fast");
    expect(config.llm.startupProbe).toBe(false);
    expect(config.llm.startupProbeTimeoutS).toBe(12);
    expect(config.llm.roles).toEqual({orchestrator: "fast", fallback: "strong"});
    expect(config.llm.providers.perimeter).toMatchObject({
      label: "Perimeter",
      baseUrl: "https://llm.perimeter.example/v1",
      apiFormat: "openai_chat",
      apiKey: CRYPTO_KEY,
      auth: "bearer",
      anthropicVersion: "2023-06-01",
      enabled: true,
      verifySsl: false,
      sslCaBundle: "certs/corp.pem",
      headers: {"x-extra": "yes"},
    });
    expect(config.llm.models.fast).toMatchObject({
      label: "Быстрая",
      provider: "perimeter",
      enabled: true,
      contextWindow: 16000,
      vision: true,
      model: "qwen2.5-7b-instruct",
      temperature: 0.15,
      maxTokens: 2048,
      external: true,
      systemPromptPath: "prompts/fast_system.md",
      userPromptTemplate: "prompts/fast_user.md",
    });
    expect(config.llm.models.strong).toMatchObject({
      label: "strong",
      model: "qwen2.5-72b-instruct",
      apiFormat: "anthropic_messages",
      apiPath: "/messages",
      auth: "x_api_key",
    });
    expect(config.retry).toEqual({maxAttempts: 4, delaySeconds: 1.5});
    expect(config.neo4j).toEqual({
      uri: "bolt://db.example:7687",
      user: "neo4j",
      password: CRYPTO_PASSWORD,
      database: "data-graph",
      databaseTest: "data-graph-test",
      enabled: false,
    });
    expect(config.app.editor.spellcheck).toBe("en");
    expect(config.app.files.hidden).toBe(true);
    expect(config.app.files.text.extensions).toEqual(["mk", "custom"]);
    expect(config.app.files.text.names).toEqual([".env", "myfile"]);
    expect(config.app.assistant.enabled).toBe(false);
    expect(config.app.assistant.audit).toEqual({enabled: false, retainRuns: 7});
  });

  it("recognizes crypto tokens and extracts the env name", () => {
    expect(isCryptoToken(CRYPTO_KEY)).toBe(true);
    expect(isCryptoToken("sk-plain")).toBe(false);
    expect(isCryptoToken("crypto__ENV__")).toBe(false);
    expect(isCryptoToken("crypto__ENV__abc__def")).toBe(true);
    expect(isCryptoToken("crypto____empty")).toBe(false);
    expect(parseCryptoToken(CRYPTO_KEY)).toEqual({
      env: "VASYAVIG_LLM_KEY",
      ciphertext: "gAAAAABsample",
    });
    expect(parseCryptoToken("crypto__ENV__abc__def")).toEqual({
      env: "ENV",
      ciphertext: "abc__def",
    });
    expect(parseCryptoToken("plain")).toBeNull();
  });
});

describe("config validation", () => {
  it("rejects plain API keys and plain neo4j password", () => {
    expect(() =>
      parseConfig(`
version: 1
llm:
  providers:
    p:
      base_url: https://example.test/v1
      api_key: sk-plain-secret
  models:
    m:
      provider: p
      model: test
`),
    ).toThrow(/api_key/);

    expect(() =>
      parseConfig(`
version: 1
neo4j:
  password: plain-password
`),
    ).toThrow(/password/);
  });

  it("rejects invalid scalar values and missing references with the failing path", () => {
    expect(() =>
      parseConfig(`
version: 1
llm:
  models:
    m:
      base_url: https://example.test/v1
      model: test
      temperature: 3
`),
    ).toThrow(/llm\.models\.m\.temperature/);

    expect(() =>
      parseConfig(`
version: 1
llm:
  default_model: missing
  models:
    m:
      base_url: https://example.test/v1
      model: test
`),
    ).toThrow(/default_model/);

    expect(() =>
      parseConfig(`
version: 1
llm:
  roles:
    orchestrator: missing
  models:
    m:
      base_url: https://example.test/v1
      model: test
`),
    ).toThrow(/roles\.orchestrator/);

    expect(() =>
      parseConfig(`
version: 1
llm:
  models:
    m:
      provider: missing
      model: test
`),
    ).toThrow(/provider/);

    expect(() =>
      parseConfig(`
version: 1
llm:
  models:
    m:
      model: test
`),
    ).toThrow(/base_url/);

    expect(() => parseConfig("version: 2\n")).toThrow(/version/);
    expect(() =>
      parseConfig(`
version: 1
llm:
  models:
    m:
      base_url: ftp://example.test/v1
      model: test
`),
    ).toThrow(/base_url/);

    expect(() =>
      parseConfig(`
version: 1
app:
  assistant:
    masking:
      detectors: [email, dna]
`),
    ).toThrow(/detectors/);
  });

  it("rejects malformed YAML and duplicate keys", () => {
    expect(() => parseConfig("llm: [unclosed")).toThrow(ConfigError);
    expect(() => parseConfig("version: 1\nversion: 1\n")).toThrow(/YAML/);
  });

  it("validates a runtime model independently (form path)", () => {
    const model: RuntimeLlmModel = {
      label: "M",
      baseUrl: "https://example.test/v1",
      model: "test",
      apiKey: "plain",
      temperature: 0.1,
      maxTokens: 100,
      contextLimit: 1000,
      timeoutMs: 5000,
      capabilities: {streaming: true, jsonMode: false, tools: false},
      dataScope: "perimeter",
    };
    expect(() => validateModelConfig("m", model)).toThrow(/api_key/);
    expect(() => validateModelConfig("", {...model, apiKey: ""})).toThrow(/id/);
    expect(() => validateModelConfig("m", {...model, apiKey: "", maxTokens: 0})).toThrow(
      /max_tokens/,
    );
    expect(() => validateModelConfig("m", {...model, apiKey: ""})).not.toThrow();
  });
});

describe("config serialization", () => {
  it("preserves unknown sections and keys while updating known values", () => {
    const config = parseConfig(FULL_YAML);
    config.app.assistant.audit.retainRuns = 99;
    config.llm.models.fast.temperature = 0.5;

    const text = serializeConfig(config, FULL_YAML);
    expect(text).toContain("# комментарий");
    const raw = parseYaml(text);

    expect(raw.custom_top).toEqual({keep: "me"});
    const llm = raw.llm as Record<string, unknown>;
    expect(llm.custom_llm).toBe("keep");
    const providers = llm.providers as Record<string, Record<string, unknown>>;
    expect(providers.perimeter.custom_provider).toBe("keep");
    const models = llm.models as Record<string, Record<string, unknown>>;
    expect(models.fast.custom_model).toBe("keep");
    expect(models.fast.temperature).toBe(0.5);
    const retry = raw.retry as Record<string, unknown>;
    expect(retry.custom_retry).toBe("keep");
    expect(retry.max_attempts).toBe(4);
    const neo4j = raw.neo4j as Record<string, unknown>;
    expect(neo4j.custom_neo4j).toBe("keep");
    const app = raw.app as Record<string, unknown>;
    expect(app.custom_app).toBe("keep");
    const editor = app.editor as Record<string, unknown>;
    expect(editor.custom_editor).toBe("keep");
    expect(editor.spellcheck).toBe("en");
    const assistant = app.assistant as Record<string, unknown>;
    const audit = assistant.audit as Record<string, unknown>;
    expect(audit.retain_runs).toBe(99);
  });

  it("round-trips through parse without losing known values", () => {
    const config = parseConfig(FULL_YAML);
    const roundTripped = parseConfig(serializeConfig(config, FULL_YAML));
    expect(roundTripped).toEqual(config);
  });

  it("writes a complete file from defaults with built-in text defaults marked", () => {
    const config = createDefaultConfig();
    const text = serializeConfig(config);
    expect(text).toContain("version: 1");
    expect(text).toContain("default_model:");
    expect(text).toContain("assistant:");
    expect(text).toContain("max_attempts:");
    expect(text).toContain("neo4j:");
    expect(text).toContain("встроенный дефолт");
    expect(text).toContain("- mk");
    expect(text).toContain("- .gitignore");
    expect(text).not.toContain("- .env\n");
    expect(parseConfig(text)).toEqual(config);
  });

  it("removes models deleted in the UI but keeps unknown keys", () => {
    const config = parseConfig(FULL_YAML);
    delete config.llm.models.strong;
    config.llm.roles = {orchestrator: "fast"};
    config.llm.defaultModel = "fast";

    const raw = parseYaml(serializeConfig(config, FULL_YAML));
    const llm = raw.llm as Record<string, unknown>;
    const models = llm.models as Record<string, unknown>;
    expect(Object.keys(models)).toEqual(["fast"]);
    expect((models.fast as Record<string, unknown>).custom_model).toBe("keep");
    const providers = llm.providers as Record<string, Record<string, unknown>>;
    expect(providers.perimeter.custom_provider).toBe("keep");
  });

  it("refuses to serialize an invalid typed config", () => {
    const config = createDefaultConfig();
    config.llm.models.bad = {
      label: "bad",
      enabled: true,
      vision: false,
      baseUrl: "not a url",
      model: "m",
      apiKey: "",
      external: false,
      verifySsl: true,
      headers: {},
    };
    expect(() => validateConfig(config)).toThrow(/base_url/);
    expect(() => serializeConfig(config)).toThrow(/base_url/);
  });
});

describe("runtime adapter", () => {
  it("resolves model fields through provider inheritance", () => {
    const config = parseConfig(FULL_YAML);
    const models = resolveRuntimeModels(config.llm);
    expect(models.fast).toMatchObject({
      label: "Быстрая",
      baseUrl: "https://llm.perimeter.example/v1",
      model: "qwen2.5-7b-instruct",
      apiKey: CRYPTO_KEY,
      temperature: 0.15,
      maxTokens: 2048,
      contextLimit: 16000,
      dataScope: "perimeter",
    });
    expect(models.strong).toMatchObject({
      baseUrl: "https://llm.perimeter.example/v1/",
      apiKey: "",
      temperature: 0.2,
      maxTokens: 4096,
      contextLimit: 32000,
    });
  });

  it("derives runtime request config from retry", () => {
    const config = parseConfig(FULL_YAML);
    expect(llmRuntimeRequest(config)).toEqual({
      timeoutMs: 60000,
      retries: 4,
      retryBackoffMs: 1500,
    });
  });
});

describe("config.example.vasyavig.yaml", () => {
  it("is valid, marks the built-in text defaults and duplicates them", () => {
    const text = readFileSync(
      new URL("../../../config.example.vasyavig.yaml", import.meta.url),
      "utf8",
    );
    expect(text).toContain("встроенный дефолт");
    const config = parseConfig(text);
    expect(config.llm.providers.example).toBeTruthy();
    expect(config.llm.models.example.provider).toBe("example");
    expect(config.llm.roles.orchestrator).toBe("example");
    expect(config.app.files.text.extensions).toContain("mk");
    expect(config.app.files.text.names).toContain(".gitignore");
    expect(config.app.files.text.names).not.toContain(".env");
  });
});

describe("config path helpers", () => {
  it("puts config_<slug>.vasyavig.yaml next to the workspace file", () => {
    expect(configPathForWorkspace("C:\\work\\project.vasyavig-workspace")).toBe(
      "C:\\work\\config_default.vasyavig.yaml",
    );
    expect(configPathForWorkspace("C:\\work\\project.vasyavig-workspace", "andrey")).toBe(
      "C:\\work\\config_andrey.vasyavig.yaml",
    );
    expect(configPathForWorkspace("/home/user/project.vasyavig-workspace")).toBe(
      "/home/user/config_default.vasyavig.yaml",
    );
    expect(configFileNameForSlug("default")).toBe("config_default.vasyavig.yaml");
    expect(configFileCandidatesForSlug("default")).toEqual([
      "config_default.vasyavig.yaml",
      "config_default.vasyavig.yml",
    ]);
    expect(configPathsForWorkspace("C:\\work\\w.vasyavig-workspace", "andrey")).toEqual({
      primary: "C:\\work\\config_andrey.vasyavig.yaml",
      primaryCandidates: [
        "C:\\work\\config_andrey.vasyavig.yaml",
        "C:\\work\\config_andrey.vasyavig.yml",
      ],
      legacyCandidates: ["C:\\work\\vasyavig.yaml", "C:\\work\\vasyavig.yml"],
    });
  });

  it("sanitizes invalid slugs to default", () => {
    expect(normalizeConfigSlug("")).toBe("default");
    expect(normalizeConfigSlug("  ")).toBe("default");
    expect(normalizeConfigSlug("../evil")).toBe("default");
    expect(normalizeConfigSlug("a/b")).toBe("default");
    expect(normalizeConfigSlug("andrey.p")).toBe("andrey.p");
  });

  it("recognizes the config file name for read-only mode", () => {
    expect(isConfigFileName("C:\\work\\config_default.vasyavig.yaml")).toBe(true);
    expect(isConfigFileName("C:\\work\\config_andrey.vasyavig.yml")).toBe(true);
    expect(isConfigFileName("C:\\work\\vasyavig.yaml")).toBe(true);
    expect(isConfigFileName("C:\\work\\VASYAVIG.YML")).toBe(true);
    expect(isConfigFileName("C:\\work\\other.yaml")).toBe(false);
    expect(CONFIG_FILE_NAME).toBe("vasyavig.yaml");
  });
});
