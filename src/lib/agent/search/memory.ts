/**
 * Подключаемый поисковый слой и задел под asisay_memory_service
 * (`agent_memory_service`, VSV-REQ-00023).
 *
 * Порт `SearchBackend` (types.ts) отделяет UI-поиск, инструмент модели и чат
 * от реализации. MVP — локальный лексический движок (`LocalLexicalBackend`).
 * Будущий клиент сервиса памяти подключается как второй бэкенд через
 * `MemorySearchBackend` + транспорт (сеть — только через Rust-слой), а при
 * недоступности/выключенном сервисе `FallbackSearchBackend` деградирует на
 * локальный движок без блокировки UI.
 */

import type {SearchIndex} from "./index";
import type {
  SearchBackend,
  SearchProgressCallback,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from "./types";

/** Конфигурация подключения к asisay_memory_service (секция `memory`). */
export interface MemoryConnectionConfig {
  enabled: boolean;
  baseUrl: string;
  space: string;
  /** Только crypto-формат `crypto__<ENV>__<ciphertext>` (plain-секреты запрещены). */
  token: string;
}

const CRYPTO_TOKEN_RE = /^crypto__[A-Z0-9_]+__\S+$/;

/** Разбор секции подключения памяти; по умолчанию выключено и безопасно. */
export function parseMemoryConnection(raw: unknown): MemoryConnectionConfig {
  if (raw === undefined || raw === null) {
    return {enabled: false, baseUrl: "", space: "", token: ""};
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("memory: ожидается объект");
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const baseUrl = typeof obj.base_url === "string" ? obj.base_url.trim() : "";
  const space = typeof obj.space === "string" ? obj.space.trim() : "";
  const token = typeof obj.token === "string" ? obj.token.trim() : "";
  if (enabled) {
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new Error("memory.base_url: ожидается http(s)-адрес сервиса");
    }
    if (space === "") throw new Error("memory.space: обязательно пространство");
    if (!CRYPTO_TOKEN_RE.test(token)) {
      throw new Error("memory.token: ожидается crypto__<ENV>__<ciphertext> (plain-секреты запрещены)");
    }
  }
  return {enabled, baseUrl, space, token};
}

/** Элемент ответа /search сервиса памяти (общий ULID-адресный формат). */
export interface MemorySearchItem {
  ulid?: string;
  title: string;
  path?: string;
  snippet?: string;
  score?: number;
}

/** Транспорт к сервису памяти (будущая реализация — через Rust-слой). */
export interface MemoryTransport {
  search(
    config: MemoryConnectionConfig,
    request: {spaces: string[]; query: string; mode: "fulltext" | "vector" | "hybrid"; limit: number},
  ): Promise<MemorySearchItem[]>;
}

/** Локальный движок как бэкенд порта (MVP, VSV-REQ-00017…00019). */
export class LocalLexicalBackend implements SearchBackend {
  readonly id = "local-lexical";

  constructor(private readonly index: SearchIndex) {}

  search(request: SearchRequest, onProgress?: SearchProgressCallback): Promise<SearchResponse> {
    return this.index.searchPublic(request, onProgress);
  }
}

/** Внешний бэкенд asisay_memory_service (задел; клиент — отдельная задача). */
export class MemorySearchBackend implements SearchBackend {
  readonly id = "memory";

  constructor(
    private readonly config: MemoryConnectionConfig,
    private readonly transport: MemoryTransport,
  ) {}

  async search(request: SearchRequest): Promise<SearchResponse> {
    if (!this.config.enabled) throw new Error("memory backend disabled");
    const items = await this.transport.search(this.config, {
      spaces: [this.config.space],
      query: request.query,
      mode: "fulltext",
      limit: request.limit,
    });
    const results: SearchResult[] = items.map((item) => ({
      source: "memory",
      path: item.path ?? "",
      title: item.title,
      snippet: (item.snippet ?? "").slice(0, 200),
      ...(item.ulid ? {ulid: item.ulid} : {}),
      ...(typeof item.score === "number" ? {score: item.score} : {}),
    }));
    return {results, total: results.length};
  }
}

/**
 * Композит: если внешний бэкенд настроен и доступен — используется он; при
 * любой ошибке/выключенном сервисе — локальный движок (graceful degradation).
 */
export class FallbackSearchBackend implements SearchBackend {
  readonly id = "fallback";

  constructor(
    private readonly local: SearchBackend,
    private readonly remote?: SearchBackend | null,
  ) {}

  async search(request: SearchRequest, onProgress?: SearchProgressCallback): Promise<SearchResponse> {
    if (this.remote) {
      try {
        return await this.remote.search(request, onProgress);
      } catch {
        // сервис недоступен/ошибка — работаем на локальном движке
      }
    }
    return this.local.search(request, onProgress);
  }
}

/** Собрать бэкенд приложения: локальный движок + (позже) сервис памяти. */
export function createAppSearchBackend(index: SearchIndex): SearchBackend {
  return new FallbackSearchBackend(new LocalLexicalBackend(index), null);
}
