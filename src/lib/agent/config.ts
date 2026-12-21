import {Document, parseDocument} from "yaml";
import {DEFAULT_TEXT_EXTENSIONS, DEFAULT_TEXT_NAMES} from "../constants";
import {normalizeTextExtensions, normalizeTextNames} from "../textFormats";
import {getFileName, getParentDir, joinPath} from "../utils";

/**
 * Глобальный конфиг приложения vasyavig (VSV-REQ-00013).
 *
 * - Имя файла: `config_<slug>.vasyavig.yaml` (или `.yml`) рядом с
 *   `.vasyavig-workspace`; slug — env `VASYAVIG_CONFIG_SLUG` (дефолт `default`).
 * - Legacy `vasyavig.yaml` / `.yml` читается как fallback; запись всегда идёт
 *   в новый файл `config_<slug>.vasyavig.yaml`.
 * - Секция `llm` — схема data-graph-tauri (providers/models/roles/api_format…),
 *   плюс `retry` и `neo4j`; `app` (editor/files/assistant) сохраняется,
 *   в `app.files.text` — дополнения к встроенному списку текстовых форматов.
 * - В памяти — camelCase; в файле — snake_case.
 * - Неизвестные секции и ключи YAML сохраняются при записи.
 * - Секреты (`api_key`, `password`) — только `crypto__<ENV>__<ciphertext>`.
 */

export const CONFIG_VERSION = 1;
export const CONFIG_FILE_PREFIX = "config_";
export const CONFIG_FILE_SUFFIX = ".vasyavig.yaml";
export const DEFAULT_CONFIG_SLUG = "default";
export const LEGACY_CONFIG_FILE_NAMES = ["vasyavig.yaml", "vasyavig.yml"] as const;
/** @deprecated legacy-имя; новое имя — `config_<slug>.vasyavig.yaml`. */
export const CONFIG_FILE_NAME = "vasyavig.yaml";

export type DataScope = "perimeter" | "local" | "external";
export type EditorSpellcheck = "off" | "ru" | "en" | "ru+en";
export type EditorDefaultMode = "wysiwyg" | "markup" | "split";
export type ContextChunking = "headings" | "none";
export type MaskingMode = "off" | "preview";
export type MaskingDetector = "secrets" | "email" | "phone" | "url_credentials" | "ner" | "rules";
export type ApiFormat = "openai_chat" | "anthropic_messages" | "openai_responses";
export type AuthKind = "bearer" | "x_api_key";

/**
 * Дефолтный набор детекторов (T1b/T2/T6-9): единый источник для
 * `createDefaultConfig` и fallback'а парсера (D-17: легаси-список без
 * `rules` молча отключал правила при `masking:` без `detectors:`).
 */
export const DEFAULT_MASKING_DETECTORS: readonly MaskingDetector[] = [
  "secrets",
  "email",
  "phone",
  "ner",
  "rules",
];

// ---------------------------------------------------------------------------
// Схема конфига (data-graph-tauri)
// ---------------------------------------------------------------------------

export interface LlmProviderConfig {
  label: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  apiKey: string;
  auth?: AuthKind;
  anthropicVersion?: string;
  enabled: boolean;
  verifySsl: boolean;
  sslCaBundle?: string;
  headers: Record<string, string>;
}

export interface LlmModelConfig {
  label: string;
  provider?: string;
  enabled: boolean;
  contextWindow?: number;
  vision: boolean;
  baseUrl: string;
  model: string;
  apiFormat?: ApiFormat;
  apiPath?: string;
  auth?: AuthKind;
  anthropicVersion?: string;
  temperature?: number;
  maxTokens?: number;
  apiKey: string;
  external: boolean;
  systemPromptPath?: string;
  userPromptTemplate?: string;
  verifySsl: boolean;
  sslCaBundle?: string;
  /** Capabilities runtime-ассистента (VSV-REQ-00022: tools для чата). */
  capabilities?: ModelCapabilities;
  dataScope?: DataScope;
  headers: Record<string, string>;
}

export interface LlmConfig {
  defaultModel: string;
  roles: Record<string, string>;
  providers: Record<string, LlmProviderConfig>;
  models: Record<string, LlmModelConfig>;
  startupProbe: boolean;
  startupProbeTimeoutS: number;
}

export interface RetryConfig {
  maxAttempts: number;
  delaySeconds: number;
}

export interface Neo4jConfig {
  uri: string;
  user: string;
  password: string;
  database: string;
  databaseTest: string;
  enabled: boolean;
}

// ---------------------------------------------------------------------------
// Runtime-представление модели для ассистента (совместимость до адаптации
// ассистента к новой схеме — см. беклог 20261216_550_bkg)
// ---------------------------------------------------------------------------

export interface ModelCapabilities {
  streaming: boolean;
  jsonMode: boolean;
  tools: boolean;
}

export interface RuntimeLlmModel {
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  contextLimit: number;
  timeoutMs: number;
  capabilities: ModelCapabilities;
  dataScope: DataScope;
  /** Протокол API (model override → provider → openai_chat). */
  apiFormat?: ApiFormat;
  /** Явный override пути эндпоинта (api_path модели). */
  apiPath?: string;
  /** Вид авторизации; по умолчанию по формату (bearer / x-api-key). */
  auth?: AuthKind;
  /** anthropic-version для anthropic_messages (дефолт 2023-06-01). */
  anthropicVersion?: string;
  /** Доп. заголовки провайдера/модели (служебные, не секреты). */
  headers?: Record<string, string>;
}

export interface LlmRequestConfig {
  timeoutMs: number;
  retries: number;
  retryBackoffMs: number;
}

export interface EditorSettings {
  spellcheck: EditorSpellcheck;
  defaultMode: EditorDefaultMode;
  fontSize: number;
}

export interface TextFormatsSettings {
  extensions: string[];
  names: string[];
}

export interface FilesSettings {
  hidden: boolean;
  text: TextFormatsSettings;
}

export interface AssistantContextSettings {
  includeDocument: boolean;
  includeSelection: boolean;
  maxChars: number;
  chunking: ContextChunking;
}

export interface AssistantWritesSettings {
  requireConfirmation: boolean;
}

export interface AssistantMaskingSettings {
  mode: MaskingMode;
  detectors: MaskingDetector[];
}

export interface AssistantAuditSettings {
  enabled: boolean;
  retainRuns: number;
}

export interface AssistantSettings {
  enabled: boolean;
  context: AssistantContextSettings;
  writes: AssistantWritesSettings;
  masking: AssistantMaskingSettings;
  audit: AssistantAuditSettings;
}

export interface AppSettings {
  editor: EditorSettings;
  files: FilesSettings;
  assistant: AssistantSettings;
}

export interface VasyavigConfig {
  version: typeof CONFIG_VERSION;
  llm: LlmConfig;
  retry: RetryConfig;
  neo4j: Neo4jConfig;
  app: AppSettings;
}

/** Ошибка схемы/формата конфига. Сообщение пригодно для показа пользователю. */
export class ConfigError extends Error {
  readonly path?: string;

  constructor(message: string, path?: string) {
    super(path ? `${path}: ${message}` : message);
    this.name = "ConfigError";
    this.path = path;
  }
}

export function createDefaultConfig(): VasyavigConfig {
  return {
    version: CONFIG_VERSION,
    llm: {
      defaultModel: "",
      roles: {},
      providers: {},
      models: {},
      startupProbe: true,
      startupProbeTimeoutS: 20,
    },
    retry: {maxAttempts: 3, delaySeconds: 2},
    neo4j: {
      uri: "bolt://localhost:7687",
      user: "neo4j",
      password: "",
      database: "neo4j",
      databaseTest: "neo4j_test",
      enabled: true,
    },
    app: {
      editor: {spellcheck: "ru+en", defaultMode: "wysiwyg", fontSize: 14},
      files: {
        hidden: false,
        // Встроенный дефолт дублируется в конфиге с пометкой (VSV-REQ-00013).
        text: {
          extensions: normalizeTextExtensions(DEFAULT_TEXT_EXTENSIONS),
          names: normalizeTextNames(DEFAULT_TEXT_NAMES),
        },
      },
      assistant: {
        enabled: true,
        context: {
          includeDocument: true,
          includeSelection: true,
          maxChars: 120000,
          chunking: "headings",
        },
        writes: {requireConfirmation: true},
        // T1b (R1): превью отправки — дефолт; без подтверждения модель не зовётся.
        // T2 (N8): ner включён по умолчанию — preview с подтверждением делает
        // это безопасным, персоны/организации ловятся из коробки.
        masking: {mode: "preview", detectors: [...DEFAULT_MASKING_DETECTORS]},
        audit: {enabled: true, retainRuns: 50},
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Имя файла конфига и пути
// ---------------------------------------------------------------------------

export function normalizeConfigSlug(slug?: string | null): string {
  const value = (slug ?? "").trim();
  if (
    value === "" ||
    value.includes("..") ||
    /[/\\:\0]/.test(value)
  ) {
    return DEFAULT_CONFIG_SLUG;
  }
  return value;
}

/** Имя файла глобального конфига по slug: `config_<slug>.vasyavig.yaml`. */
export function configFileNameForSlug(slug?: string | null): string {
  return `${CONFIG_FILE_PREFIX}${normalizeConfigSlug(slug)}${CONFIG_FILE_SUFFIX}`;
}

/** Кандидаты имён нового конфига для slug (`.yaml`, затем `.yml`). */
export function configFileCandidatesForSlug(slug?: string | null): string[] {
  const safe = normalizeConfigSlug(slug);
  return [`${CONFIG_FILE_PREFIX}${safe}${CONFIG_FILE_SUFFIX}`, `${CONFIG_FILE_PREFIX}${safe}.vasyavig.yml`];
}

/** Путь к основному конфигу (новое имя) рядом с `.vasyavig-workspace`. */
export function configPathForWorkspace(workspaceFilePath: string, slug?: string | null): string {
  return joinPath(getParentDir(workspaceFilePath), configFileNameForSlug(slug));
}

export function configPathsForWorkspace(
  workspaceFilePath: string,
  slug?: string | null,
): {primary: string; primaryCandidates: string[]; legacyCandidates: string[]} {
  const dir = getParentDir(workspaceFilePath);
  const primaryCandidates = configFileCandidatesForSlug(slug).map((name) => joinPath(dir, name));
  const legacyCandidates = LEGACY_CONFIG_FILE_NAMES.map((name) => joinPath(dir, name));
  return {primary: primaryCandidates[0], primaryCandidates, legacyCandidates};
}

/** Это файл конфига (открывается read-only, правится только через форму)? */
export function isConfigFileName(path: string): boolean {
  const name = getFileName(path).toLowerCase();
  if ((LEGACY_CONFIG_FILE_NAMES as readonly string[]).includes(name)) return true;
  return /^config_.+\.vasyavig\.ya?ml$/.test(name);
}

/** Проверка формата `crypto__<ENV>__<ciphertext>`. */
export function isCryptoToken(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed.startsWith("crypto__")) return false;
  const rest = trimmed.slice("crypto__".length);
  const sep = rest.indexOf("__");
  return sep > 0 && sep + 2 < rest.length;
}

/** Разбор crypto-токена: имя env-переменной и ciphertext (может содержать `__`). */
export function parseCryptoToken(value: string): {env: string; ciphertext: string} | null {
  if (!isCryptoToken(value)) return null;
  const rest = value.trim().slice("crypto__".length);
  const sep = rest.indexOf("__");
  return {env: rest.slice(0, sep), ciphertext: rest.slice(sep + 2)};
}

// ---------------------------------------------------------------------------
// Парсинг
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown, path: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ConfigError("ожидается объект", path);
  return value;
}

function readString(value: unknown, path: string, fallback?: string): string {
  if (value === undefined || value === null) {
    if (fallback !== undefined) return fallback;
    throw new ConfigError("ожидается строка", path);
  }
  if (typeof value !== "string") throw new ConfigError("ожидается строка", path);
  return value;
}

function readNonEmptyString(value: unknown, path: string): string {
  const result = readString(value, path);
  if (result.trim() === "") throw new ConfigError("пустое значение", path);
  return result;
}

function readOptionalString(value: unknown, path: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ConfigError("ожидается строка", path);
  return value;
}

function readBoolean(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") throw new ConfigError("ожидается true/false", path);
  return value;
}

function readNumber(
  value: unknown,
  path: string,
  opts: {fallback: number; min: number; max: number; integer?: boolean},
): number {
  if (value === undefined || value === null) return opts.fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ConfigError("ожидается число", path);
  }
  if (opts.integer && !Number.isInteger(value)) {
    throw new ConfigError("ожидается целое число", path);
  }
  if (value < opts.min || value > opts.max) {
    throw new ConfigError(`значение вне диапазона ${opts.min}..${opts.max}`, path);
  }
  return value;
}

function readOptionalNumber(
  value: unknown,
  path: string,
  opts: {min: number; max: number; integer?: boolean},
): number | undefined {
  if (value === undefined || value === null) return undefined;
  return readNumber(value, path, {...opts, fallback: opts.min});
}

function readEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
  fallback: T,
): T {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ConfigError(`ожидается одно из: ${allowed.join(", ")}`, path);
  }
  return value as T;
}

function readOptionalEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ConfigError(`ожидается одно из: ${allowed.join(", ")}`, path);
  }
  return value as T;
}

function validateEndpoint(value: string, path: string): void {
  if (isCryptoToken(value)) return;
  if (!/^https?:\/\/[^\s?#]+$/i.test(value)) {
    throw new ConfigError(
      "base_url должен начинаться с http:// или https:// (или быть crypto-токеном)",
      path,
    );
  }
}

function readHeaderMap(value: unknown, path: string): Record<string, string> {
  const raw = readRecord(value, path);
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val !== "string") {
      throw new ConfigError("ожидается string", `${path}.${key}`);
    }
    out[key] = val;
  }
  return out;
}

function readSecret(value: unknown, path: string, fallback = ""): string {
  const result = readString(value, path, fallback).trim();
  if (result !== "" && !isCryptoToken(result)) {
    throw new ConfigError(
      "секрет должен быть crypto__<ENV>__<ciphertext>; plain-значения в конфиге не хранятся",
      path,
    );
  }
  return result;
}

const MASKING_MODES: readonly MaskingMode[] = ["off", "preview"];
const MASKING_DETECTORS: readonly MaskingDetector[] = [
  "secrets",
  "email",
  "phone",
  "url_credentials",
  "ner",
  "rules",
];
const API_FORMATS: readonly ApiFormat[] = [
  "openai_chat",
  "anthropic_messages",
  "openai_responses",
];
const AUTH_KINDS: readonly AuthKind[] = ["bearer", "x_api_key"];

function parseProvider(key: string, value: unknown): LlmProviderConfig {
  const path = `llm.providers.${key}`;
  const raw = readRecord(value, path);
  const baseUrl = readNonEmptyString(raw.base_url, `${path}.base_url`);
  validateEndpoint(baseUrl, `${path}.base_url`);
  const label = readString(raw.label, `${path}.label`, key);
  const apiFormat = readEnum(raw.api_format, `${path}.api_format`, API_FORMATS, "openai_chat");
  const auth = readOptionalEnum(raw.auth, `${path}.auth`, AUTH_KINDS);
  const anthropicVersion = readOptionalString(raw.anthropic_version, `${path}.anthropic_version`);
  const sslCaBundle = readOptionalString(raw.ssl_ca_bundle, `${path}.ssl_ca_bundle`);
  return {
    label,
    baseUrl,
    apiFormat,
    apiKey: readSecret(raw.api_key, `${path}.api_key`),
    ...(auth !== undefined ? {auth} : {}),
    ...(anthropicVersion !== undefined ? {anthropicVersion} : {}),
    enabled: readBoolean(raw.enabled, `${path}.enabled`, true),
    verifySsl: readBoolean(raw.verify_ssl, `${path}.verify_ssl`, true),
    ...(sslCaBundle !== undefined ? {sslCaBundle} : {}),
    headers: readHeaderMap(raw.headers, `${path}.headers`),
  };
}

function parseDgtModel(id: string, value: unknown, providers: Record<string, LlmProviderConfig>): LlmModelConfig {
  const path = `llm.models.${id}`;
  const raw = readRecord(value, path);
  const model = readNonEmptyString(raw.model, `${path}.model`);
  const provider = readOptionalString(raw.provider, `${path}.provider`);
  if (provider !== undefined && provider !== "" && !(provider in providers)) {
    throw new ConfigError(`провайдер "${provider}" не найден в llm.providers`, `${path}.provider`);
  }
  const baseUrl = readString(raw.base_url, `${path}.base_url`, "");
  if (baseUrl !== "") validateEndpoint(baseUrl, `${path}.base_url`);
  if ((provider === undefined || provider === "") && baseUrl.trim() === "") {
    throw new ConfigError("base_url обязателен для модели без provider", `${path}.base_url`);
  }
  const apiFormat = readOptionalEnum(raw.api_format, `${path}.api_format`, API_FORMATS);
  const auth = readOptionalEnum(raw.auth, `${path}.auth`, AUTH_KINDS);
  const anthropicVersion = readOptionalString(raw.anthropic_version, `${path}.anthropic_version`);
  const apiPath = readOptionalString(raw.api_path, `${path}.api_path`);
  const contextWindow = readOptionalNumber(raw.context_window, `${path}.context_window`, {
    min: 1,
    max: 10_000_000,
    integer: true,
  });
  const temperature = readOptionalNumber(raw.temperature, `${path}.temperature`, {min: 0, max: 2});
  const maxTokens = readOptionalNumber(raw.max_tokens, `${path}.max_tokens`, {
    min: 1,
    max: 1_000_000,
    integer: true,
  });
  const systemPromptPath = readOptionalString(raw.system_prompt_path, `${path}.system_prompt_path`);
  const userPromptTemplate = readOptionalString(raw.user_prompt_template, `${path}.user_prompt_template`);
  const sslCaBundle = readOptionalString(raw.ssl_ca_bundle, `${path}.ssl_ca_bundle`);
  let capabilities: ModelCapabilities | undefined;
  if (raw.capabilities !== undefined && raw.capabilities !== null) {
    const caps = readRecord(raw.capabilities, `${path}.capabilities`);
    capabilities = {
      streaming: readBoolean(caps.streaming, `${path}.capabilities.streaming`, true),
      jsonMode: readBoolean(caps.json_mode, `${path}.capabilities.json_mode`, false),
      tools: readBoolean(caps.tools, `${path}.capabilities.tools`, false),
    };
  }
  const dataScope = readOptionalEnum(raw.data_scope, `${path}.data_scope`, [
    "perimeter",
    "local",
    "external",
  ] as const);
  return {
    label: readString(raw.label, `${path}.label`, id),
    ...(provider !== undefined && provider !== "" ? {provider} : {}),
    enabled: readBoolean(raw.enabled, `${path}.enabled`, true),
    ...(contextWindow !== undefined ? {contextWindow} : {}),
    vision: readBoolean(raw.vision, `${path}.vision`, false),
    baseUrl,
    model,
    ...(apiFormat !== undefined ? {apiFormat} : {}),
    ...(apiPath !== undefined ? {apiPath} : {}),
    ...(auth !== undefined ? {auth} : {}),
    ...(anthropicVersion !== undefined ? {anthropicVersion} : {}),
    ...(temperature !== undefined ? {temperature} : {}),
    ...(maxTokens !== undefined ? {maxTokens} : {}),
    apiKey: readSecret(raw.api_key, `${path}.api_key`),
    external: readBoolean(raw.external, `${path}.external`, false),
    ...(systemPromptPath !== undefined ? {systemPromptPath} : {}),
    ...(userPromptTemplate !== undefined ? {userPromptTemplate} : {}),
    verifySsl: readBoolean(raw.verify_ssl, `${path}.verify_ssl`, true),
    ...(sslCaBundle !== undefined ? {sslCaBundle} : {}),
    ...(capabilities !== undefined ? {capabilities} : {}),
    ...(dataScope !== undefined ? {dataScope} : {}),
    headers: readHeaderMap(raw.headers, `${path}.headers`),
  };
}

function parseLlm(value: unknown): LlmConfig {
  const raw = readRecord(value, "llm");
  const providersRaw = readRecord(raw.providers, "llm.providers");
  const providers: Record<string, LlmProviderConfig> = {};
  for (const [key, providerRaw] of Object.entries(providersRaw)) {
    const trimmed = key.trim();
    if (trimmed === "") throw new ConfigError("пустой ключ провайдера", "llm.providers");
    providers[trimmed] = parseProvider(trimmed, providerRaw);
  }
  const modelsRaw = readRecord(raw.models, "llm.models");
  const models: Record<string, LlmModelConfig> = {};
  for (const [id, modelRaw] of Object.entries(modelsRaw)) {
    const trimmedId = id.trim();
    if (trimmedId === "") throw new ConfigError("пустой ключ модели", "llm.models");
    models[trimmedId] = parseDgtModel(trimmedId, modelRaw, providers);
  }
  const rolesRaw = readRecord(raw.roles, "llm.roles");
  const roles: Record<string, string> = {};
  for (const [role, modelId] of Object.entries(rolesRaw)) {
    if (typeof modelId !== "string" || modelId.trim() === "") {
      throw new ConfigError("ожидается id модели", `llm.roles.${role}`);
    }
    const id = modelId.trim();
    if (!(id in models)) {
      throw new ConfigError(`модель "${id}" отсутствует в llm.models`, `llm.roles.${role}`);
    }
    roles[role] = id;
  }
  let defaultModel = readString(raw.default_model, "llm.default_model", "").trim();
  if (defaultModel === "") {
    defaultModel = Object.keys(models)[0] ?? "";
  }
  if (defaultModel !== "" && !(defaultModel in models)) {
    throw new ConfigError(
      `default_model "${defaultModel}" отсутствует в llm.models`,
      "llm.default_model",
    );
  }
  return {
    defaultModel,
    roles,
    providers,
    models,
    startupProbe: readBoolean(raw.startup_probe, "llm.startup_probe", true),
    startupProbeTimeoutS: readNumber(raw.startup_probe_timeout_s, "llm.startup_probe_timeout_s", {
      fallback: 20,
      min: 1,
      max: 3600,
    }),
  };
}

function parseRetry(value: unknown): RetryConfig {
  const raw = readRecord(value, "retry");
  return {
    maxAttempts: readNumber(raw.max_attempts, "retry.max_attempts", {
      fallback: 3,
      min: 1,
      max: 10,
      integer: true,
    }),
    delaySeconds: readNumber(raw.delay_seconds, "retry.delay_seconds", {
      fallback: 2,
      min: 0,
      max: 600,
    }),
  };
}

function parseNeo4j(value: unknown): Neo4jConfig {
  const raw = readRecord(value, "neo4j");
  return {
    uri: readString(raw.uri, "neo4j.uri", "bolt://localhost:7687"),
    user: readString(raw.user, "neo4j.user", "neo4j"),
    password: readSecret(raw.password, "neo4j.password"),
    database: readString(raw.database, "neo4j.database", "neo4j"),
    databaseTest: readString(raw.database_test, "neo4j.database_test", "neo4j_test"),
    enabled: readBoolean(raw.enabled, "neo4j.enabled", true),
  };
}

function parseEditor(value: unknown): EditorSettings {
  const raw = readRecord(value, "app.editor");
  return {
    spellcheck: readEnum(raw.spellcheck, "app.editor.spellcheck", ["off", "ru", "en", "ru+en"], "ru+en"),
    defaultMode: readEnum(raw.default_mode, "app.editor.default_mode", ["wysiwyg", "markup", "split"], "wysiwyg"),
    fontSize: readNumber(raw.font_size, "app.editor.font_size", {
      fallback: 14,
      min: 8,
      max: 32,
      integer: true,
    }),
  };
}

function readStringArray(value: unknown, path: string): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new ConfigError("ожидается массив строк", path);
  return value.map((item, index) => {
    if (typeof item !== "string") throw new ConfigError("ожидается строка", `${path}[${index}]`);
    return item;
  });
}

function parseTextFormats(value: unknown): TextFormatsSettings {
  const raw = readRecord(value, "app.files.text");
  const rawExt = readStringArray(raw.extensions, "app.files.text.extensions");
  const rawNames = readStringArray(raw.names, "app.files.text.names");
  return {
    extensions: rawExt === undefined ? [...DEFAULT_TEXT_EXTENSIONS] : normalizeTextExtensions(rawExt),
    names: rawNames === undefined ? [...DEFAULT_TEXT_NAMES] : normalizeTextNames(rawNames),
  };
}

function parseFiles(value: unknown): FilesSettings {
  const raw = readRecord(value, "app.files");
  return {
    hidden: readBoolean(raw.hidden, "app.files.hidden", false),
    text: parseTextFormats(raw.text),
  };
}

function parseAssistant(value: unknown): AssistantSettings {
  const raw = readRecord(value, "app.assistant");
  const context = readRecord(raw.context, "app.assistant.context");
  const writes = readRecord(raw.writes, "app.assistant.writes");
  const masking = readRecord(raw.masking, "app.assistant.masking");
  const audit = readRecord(raw.audit, "app.assistant.audit");

  const detectorsRaw = masking.detectors;
  let detectors: MaskingDetector[] = [...DEFAULT_MASKING_DETECTORS];
  if (detectorsRaw !== undefined && detectorsRaw !== null) {
    if (!Array.isArray(detectorsRaw)) {
      throw new ConfigError("ожидается массив", "app.assistant.masking.detectors");
    }
    detectors = detectorsRaw.map((value, index) => {
      const path = `app.assistant.masking.detectors[${index}]`;
      if (typeof value !== "string" || !MASKING_DETECTORS.includes(value as MaskingDetector)) {
        throw new ConfigError(`ожидается одно из: ${MASKING_DETECTORS.join(", ")}`, path);
      }
      return value as MaskingDetector;
    });
  }

  return {
    enabled: readBoolean(raw.enabled, "app.assistant.enabled", true),
    context: {
      includeDocument: readBoolean(context.include_document, "app.assistant.context.include_document", true),
      includeSelection: readBoolean(context.include_selection, "app.assistant.context.include_selection", true),
      maxChars: readNumber(context.max_chars, "app.assistant.context.max_chars", {
        fallback: 120000,
        min: 1000,
        max: 10_000_000,
        integer: true,
      }),
      chunking: readEnum(context.chunking, "app.assistant.context.chunking", ["headings", "none"], "headings"),
    },
    writes: {
      requireConfirmation: readBoolean(
        writes.require_confirmation,
        "app.assistant.writes.require_confirmation",
        true,
      ),
    },
    masking: {
      mode: readEnum(masking.mode, "app.assistant.masking.mode", MASKING_MODES, "preview"),
      detectors,
    },
    audit: {
      enabled: readBoolean(audit.enabled, "app.assistant.audit.enabled", true),
      retainRuns: readNumber(audit.retain_runs, "app.assistant.audit.retain_runs", {
        fallback: 50,
        min: 0,
        max: 10_000,
        integer: true,
      }),
    },
  };
}

function parseApp(value: unknown): AppSettings {
  const raw = readRecord(value, "app");
  return {
    editor: parseEditor(raw.editor),
    files: parseFiles(raw.files),
    assistant: parseAssistant(raw.assistant),
  };
}

function configFromRaw(raw: unknown): VasyavigConfig {
  if (raw === undefined || raw === null) return createDefaultConfig();
  if (!isRecord(raw)) throw new ConfigError("корень конфига должен быть объектом");

  if (raw.version !== undefined && raw.version !== CONFIG_VERSION) {
    throw new ConfigError(`поддерживается version: ${CONFIG_VERSION}`, "version");
  }

  return {
    version: CONFIG_VERSION,
    llm: parseLlm(raw.llm),
    retry: parseRetry(raw.retry),
    neo4j: parseNeo4j(raw.neo4j),
    app: parseApp(raw.app),
  };
}

/**
 * Разбор текста конфига. Пустой документ — defaults.
 * Любое несоответствие схеме — ConfigError (файл не трогаем).
 */
export function parseConfig(text: string): VasyavigConfig {
  const doc = parseDocument(text, {uniqueKeys: true});
  if (doc.errors.length > 0) {
    throw new ConfigError(`невалидный YAML: ${doc.errors[0].message}`);
  }
  return configFromRaw(doc.toJS());
}

// ---------------------------------------------------------------------------
// Сериализация
// ---------------------------------------------------------------------------

function providerToRaw(provider: LlmProviderConfig): Record<string, unknown> {
  const raw: Record<string, unknown> = {
    label: provider.label,
    base_url: provider.baseUrl,
    api_format: provider.apiFormat,
    api_key: provider.apiKey,
    enabled: provider.enabled,
    verify_ssl: provider.verifySsl,
  };
  if (provider.auth !== undefined) raw.auth = provider.auth;
  if (provider.anthropicVersion !== undefined) raw.anthropic_version = provider.anthropicVersion;
  if (provider.sslCaBundle !== undefined) raw.ssl_ca_bundle = provider.sslCaBundle;
  raw.headers = {...provider.headers};
  return raw;
}

function modelToRaw(model: LlmModelConfig): Record<string, unknown> {
  const raw: Record<string, unknown> = {
    label: model.label,
    enabled: model.enabled,
    vision: model.vision,
    base_url: model.baseUrl,
    model: model.model,
    api_key: model.apiKey,
    external: model.external,
    verify_ssl: model.verifySsl,
  };
  if (model.provider !== undefined) raw.provider = model.provider;
  if (model.contextWindow !== undefined) raw.context_window = model.contextWindow;
  if (model.apiFormat !== undefined) raw.api_format = model.apiFormat;
  if (model.apiPath !== undefined) raw.api_path = model.apiPath;
  if (model.auth !== undefined) raw.auth = model.auth;
  if (model.anthropicVersion !== undefined) raw.anthropic_version = model.anthropicVersion;
  if (model.temperature !== undefined) raw.temperature = model.temperature;
  if (model.maxTokens !== undefined) raw.max_tokens = model.maxTokens;
  if (model.systemPromptPath !== undefined) raw.system_prompt_path = model.systemPromptPath;
  if (model.userPromptTemplate !== undefined) raw.user_prompt_template = model.userPromptTemplate;
  if (model.sslCaBundle !== undefined) raw.ssl_ca_bundle = model.sslCaBundle;
  if (model.capabilities !== undefined) {
    raw.capabilities = {
      streaming: model.capabilities.streaming,
      json_mode: model.capabilities.jsonMode,
      tools: model.capabilities.tools,
    };
  }
  if (model.dataScope !== undefined) raw.data_scope = model.dataScope;
  raw.headers = {...model.headers};
  return raw;
}

/** Типизированный конфиг → snake_case-объект для YAML. */
export function configToRaw(config: VasyavigConfig): Record<string, unknown> {
  const providers: Record<string, unknown> = {};
  for (const [id, provider] of Object.entries(config.llm.providers)) {
    providers[id] = providerToRaw(provider);
  }
  const models: Record<string, unknown> = {};
  for (const [id, model] of Object.entries(config.llm.models)) {
    models[id] = modelToRaw(model);
  }
  return {
    version: config.version,
    llm: {
      default_model: config.llm.defaultModel,
      roles: {...config.llm.roles},
      providers,
      models,
      startup_probe: config.llm.startupProbe,
      startup_probe_timeout_s: config.llm.startupProbeTimeoutS,
    },
    retry: {
      max_attempts: config.retry.maxAttempts,
      delay_seconds: config.retry.delaySeconds,
    },
    neo4j: {
      uri: config.neo4j.uri,
      user: config.neo4j.user,
      password: config.neo4j.password,
      database: config.neo4j.database,
      database_test: config.neo4j.databaseTest,
      enabled: config.neo4j.enabled,
    },
    app: {
      editor: {
        spellcheck: config.app.editor.spellcheck,
        default_mode: config.app.editor.defaultMode,
        font_size: config.app.editor.fontSize,
      },
      files: {
        hidden: config.app.files.hidden,
        text: {
          extensions: [...config.app.files.text.extensions],
          names: [...config.app.files.text.names],
        },
      },
      assistant: {
        enabled: config.app.assistant.enabled,
        context: {
          include_document: config.app.assistant.context.includeDocument,
          include_selection: config.app.assistant.context.includeSelection,
          max_chars: config.app.assistant.context.maxChars,
          chunking: config.app.assistant.context.chunking,
        },
        writes: {
          require_confirmation: config.app.assistant.writes.requireConfirmation,
        },
        masking: {
          mode: config.app.assistant.masking.mode,
          detectors: [...config.app.assistant.masking.detectors],
        },
        audit: {
          enabled: config.app.assistant.audit.enabled,
          retain_runs: config.app.assistant.audit.retainRuns,
        },
      },
    },
  };
}

/** Валидация типизированного конфига (для формы и стора). Бросает ConfigError. */
export function validateConfig(config: VasyavigConfig): void {
  configFromRaw(configToRaw(config));
}

/** Валидация runtime-модели формы настроек (совместимость до адаптации UI). */
export function validateModelConfig(id: string, model: RuntimeLlmModel): void {
  if (id.trim() === "") throw new ConfigError("id модели не может быть пустым", "llm.models");
  const raw: Record<string, unknown> = {
    label: model.label,
    base_url: model.baseUrl,
    model: model.model,
    api_key: model.apiKey,
    temperature: model.temperature,
    max_tokens: model.maxTokens,
  };
  parseDgtModel(id.trim(), raw, {});
  if (!Number.isInteger(model.maxTokens) || model.maxTokens < 1 || model.maxTokens > 1_000_000) {
    throw new ConfigError("значение вне диапазона 1..1000000", "max_tokens");
  }
  if (!Number.isFinite(model.temperature) || model.temperature < 0 || model.temperature > 2) {
    throw new ConfigError("значение вне диапазона 0..2", "temperature");
  }
}

// ---------------------------------------------------------------------------
// Runtime-адаптер для ассистента (совместимость до бэклога 20261216_550_bkg)
// ---------------------------------------------------------------------------

/** Разрешает DGT-модели в runtime-форму, которую пока ждёт ассистент. */
export function resolveRuntimeModels(llm: LlmConfig): Record<string, RuntimeLlmModel> {
  const out: Record<string, RuntimeLlmModel> = {};
  for (const [id, model] of Object.entries(llm.models)) {
    const provider = model.provider ? llm.providers[model.provider] : undefined;
    const apiFormat = model.apiFormat ?? provider?.apiFormat;
    const auth = model.auth ?? provider?.auth;
    const anthropicVersion = model.anthropicVersion ?? provider?.anthropicVersion;
    const headers = {...(provider?.headers ?? {}), ...(model.headers ?? {})};
    out[id] = {
      label: model.label || id,
      baseUrl: model.baseUrl || provider?.baseUrl || "",
      model: model.model,
      apiKey: model.apiKey || provider?.apiKey || "",
      temperature: model.temperature ?? 0.2,
      maxTokens: model.maxTokens ?? 4096,
      contextLimit: model.contextWindow ?? 32000,
      timeoutMs: 60000,
      capabilities: model.capabilities ?? {streaming: true, jsonMode: false, tools: false},
      dataScope: model.dataScope ?? "perimeter",
      ...(apiFormat !== undefined ? {apiFormat} : {}),
      ...(model.apiPath !== undefined ? {apiPath: model.apiPath} : {}),
      ...(auth !== undefined ? {auth} : {}),
      ...(anthropicVersion !== undefined ? {anthropicVersion} : {}),
      ...(Object.keys(headers).length > 0 ? {headers} : {}),
    };
  }
  return out;
}

/** Runtime-запрос ассистента: legacy-поля, выведенные из `retry` новой схемы. */
export function llmRuntimeRequest(config: VasyavigConfig): LlmRequestConfig {
  return {
    timeoutMs: 60000,
    retries: config.retry.maxAttempts,
    retryBackoffMs: Math.round(config.retry.delaySeconds * 1000),
  };
}

/** Конвертация runtime-модели формы в запись DGT-модели (без provider). */
export function runtimeModelToConfigModel(model: RuntimeLlmModel): LlmModelConfig {
  return {
    label: model.label,
    enabled: true,
    vision: false,
    baseUrl: model.baseUrl,
    model: model.model,
    temperature: model.temperature,
    maxTokens: model.maxTokens,
    apiKey: model.apiKey,
    external: false,
    verifySsl: true,
    capabilities: {
      streaming: model.capabilities.streaming,
      jsonMode: model.capabilities.jsonMode,
      tools: model.capabilities.tools,
    },
    dataScope: model.dataScope,
    ...(model.apiFormat !== undefined ? {apiFormat: model.apiFormat} : {}),
    ...(model.apiPath !== undefined ? {apiPath: model.apiPath} : {}),
    ...(model.auth !== undefined ? {auth: model.auth} : {}),
    ...(model.anthropicVersion !== undefined ? {anthropicVersion: model.anthropicVersion} : {}),
    headers: {...(model.headers ?? {})},
  };
}

function mergeRecord(existing: unknown, known: Record<string, unknown>): Record<string, unknown> {
  return isRecord(existing) ? {...existing, ...known} : known;
}

/**
 * Сериализация конфига. Если передан baseText — меняются только известные
 * ключи в исходном YAML Document: неизвестные секции/ключи и порядок сохраняются.
 * В новом документе блок `app.files.text` помечается как встроенный дефолт.
 */
export function serializeConfig(config: VasyavigConfig, baseText?: string | null): string {
  validateConfig(config);

  const doc =
    baseText && baseText.trim() !== "" ? parseDocument(baseText, {uniqueKeys: true}) : new Document({});
  if (doc.errors.length > 0) {
    throw new ConfigError(`невалидный YAML: ${doc.errors[0].message}`);
  }

  const existing = doc.toJS();
  if (existing !== undefined && existing !== null && !isRecord(existing)) {
    throw new ConfigError("корень конфига должен быть объектом");
  }
  const root = isRecord(existing) ? existing : {};
  const raw = configToRaw(config);
  const rawLlm = raw.llm as Record<string, unknown>;
  const rawRetry = raw.retry as Record<string, unknown>;
  const rawNeo4j = raw.neo4j as Record<string, unknown>;
  const rawApp = raw.app as Record<string, unknown>;

  const existingLlm = isRecord(root.llm) ? root.llm : {};
  const existingProviders = isRecord(existingLlm.providers) ? existingLlm.providers : {};
  const existingModels = isRecord(existingLlm.models) ? existingLlm.models : {};

  try {
    doc.set("version", config.version);

    doc.setIn(["llm", "default_model"], rawLlm.default_model);
    doc.setIn(["llm", "roles"], rawLlm.roles);
    for (const id of Object.keys(existingProviders)) {
      if (!(id in config.llm.providers)) doc.deleteIn(["llm", "providers", id]);
    }
    for (const [id, providerRaw] of Object.entries(
      rawLlm.providers as Record<string, Record<string, unknown>>,
    )) {
      doc.setIn(["llm", "providers", id], mergeRecord(existingProviders[id], providerRaw));
    }
    // Удалённые в UI модели убираем; остальным сохраняем неизвестные поля.
    for (const id of Object.keys(existingModels)) {
      if (!(id in config.llm.models)) doc.deleteIn(["llm", "models", id]);
    }
    for (const [id, modelRaw] of Object.entries(
      rawLlm.models as Record<string, Record<string, unknown>>,
    )) {
      doc.setIn(["llm", "models", id], mergeRecord(existingModels[id], modelRaw));
    }
    doc.setIn(["llm", "startup_probe"], rawLlm.startup_probe);
    doc.setIn(["llm", "startup_probe_timeout_s"], rawLlm.startup_probe_timeout_s);

    doc.setIn(["retry"], mergeRecord(root.retry, rawRetry));
    doc.setIn(["neo4j"], mergeRecord(root.neo4j, rawNeo4j));

    const existingApp = isRecord(root.app) ? root.app : {};
    const existingFiles = isRecord(existingApp.files) ? existingApp.files : {};
    const existingFilesText = isRecord(existingFiles.text) ? existingFiles.text : {};
    const existingAssistant = isRecord(existingApp.assistant) ? existingApp.assistant : {};
    const rawAssistant = rawApp.assistant as Record<string, unknown>;
    const rawFiles = rawApp.files as Record<string, unknown>;

    doc.setIn(["app", "editor"], mergeRecord(existingApp.editor, rawApp.editor as Record<string, unknown>));
    doc.setIn(["app", "files", "hidden"], rawFiles.hidden);
    doc.setIn(
      ["app", "files", "text"],
      mergeRecord(existingFilesText, rawFiles.text as Record<string, unknown>),
    );
    doc.setIn(["app", "assistant", "enabled"], rawAssistant.enabled);
    for (const section of ["context", "writes", "masking", "audit"] as const) {
      doc.setIn(
        ["app", "assistant", section],
        mergeRecord(existingAssistant[section], rawAssistant[section] as Record<string, unknown>),
      );
    }

    if (!baseText || baseText.trim() === "") {
      const textNode = doc.getIn(["app", "files", "text"], true) as
        | {commentBefore?: string}
        | undefined;
      if (textNode && typeof textNode === "object" && textNode.commentBefore === undefined) {
        textNode.commentBefore =
          " встроенный дефолт (продублирован для наглядности и действует всегда; список дополняемый)";
      }
    }
  } catch (e) {
    if (e instanceof ConfigError) throw e;
    throw new ConfigError(`не удалось обновить YAML: ${String(e)}`);
  }

  // lineWidth: 0 — не переносить длинные crypto-токены; indentSeq: false — как в образце.
  return doc.toString({indentSeq: false, lineWidth: 0});
}
