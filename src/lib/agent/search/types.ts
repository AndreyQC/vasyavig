/**
 * Контракт поисковой подсистемы агента (VSV-REQ-00017…00019, VSV-REQ-00023).
 *
 * Бэкенд поиска отделён портом `SearchBackend`: UI-поиск, инструмент модели и
 * чат работают с единым запросом/результатом и не зависят от реализации.
 * Локальный лексический движок — MVP; `asisay_memory_service` подключается
 * позже как второй бэкенд (см. `memory.ts`).
 */

export type SearchSource = "open" | "registry" | "file" | "memory";

export interface SearchFilters {
  /** Тип harness-документа из реестра (plan, result, requirement…). */
  type?: string;
  /** Канонический статус задачи из task-yaml (open/in_progress/done/cancelled). */
  status?: string;
  /** Включительная нижняя граница по `created` (YYYY-MM-DD). */
  dateFrom?: string;
  /** Включительная верхняя граница по `created` (YYYY-MM-DD). */
  dateTo?: string;
  /** Поле `project` реестра. */
  project?: string;
  /** Слаг домена или ULID его карточки. */
  domain?: string;
  /** Исполнитель задачи из task-yaml. */
  assignee?: string;
  /** Полный ULID или уникальный префикс от 4 символов. */
  ulid?: string;
}

export interface SearchRequest {
  query: string;
  /** Ограничить поиск одним открытым корнем (абсолютный путь; резолвится выше). */
  rootPath?: string;
  limit: number;
  filters?: SearchFilters;
}

/** Публичная запись результата (без абсолютных путей). */
export interface SearchResult {
  source: SearchSource;
  /** Относительный путь от корня (posix) или harness-репо. */
  path: string;
  title: string;
  snippet: string;
  score?: number;
  /** Строка 1-based первого совпадения в содержимом (для перехода в редактор). */
  line?: number;
  /** Колонка 1-based первого совпадения. */
  column?: number;
  /** Длина совпавшего фрагмента. */
  matchLength?: number;
  docId?: string;
  rootId?: string;
  ulid?: string;
  type?: string;
  status?: string;
  created?: string;
  updated?: string;
}

/** Внутренняя запись: абсолютный путь остаётся внутри приложения. */
export interface SearchHit extends SearchResult {
  _path: string;
}

export interface SearchResponse {
  results: SearchResult[];
  total: number;
}

export interface SearchHitsResponse {
  hits: SearchHit[];
  total: number;
}

export interface SearchProgress {
  done: number;
  total: number;
}

export type SearchProgressCallback = (progress: SearchProgress) => void;

/** Порт поискового бэкенда (VSV-REQ-00023). */
export interface SearchBackend {
  readonly id: string;
  search(request: SearchRequest, onProgress?: SearchProgressCallback): Promise<SearchResponse>;
}

export interface SearchFiltersActive {
  harness: boolean;
  any: boolean;
}

const HARNESS_FILTER_KEYS = [
  "type",
  "status",
  "dateFrom",
  "dateTo",
  "project",
  "domain",
  "assignee",
  "ulid",
] as const;

export function hasHarnessFilters(filters: SearchFilters | undefined): boolean {
  if (!filters) return false;
  return HARNESS_FILTER_KEYS.some((key) => {
    const value = filters[key];
    return typeof value === "string" && value.trim() !== "";
  });
}

export function filtersActivity(filters: SearchFilters | undefined): SearchFiltersActive {
  const harness = hasHarnessFilters(filters);
  return {harness, any: harness};
}

/** Публичная проекция внутреннего результата (без `_path`). */
export function toPublicResult(hit: SearchHit): SearchResult {
  const {_path: _internal, ...rest} = hit;
  void _internal;
  return rest;
}
