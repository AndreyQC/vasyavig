/**
 * Локальный поисковый движок и индекс в памяти (VSV-REQ-00017…00019).
 *
 * - охват: открытые workspace-корни (файлы markdown/text), harness-документы
 *   реестра (documents.jsonl + task-yaml), открытые вкладки (буфер, включая
 *   dirty);
 * - индекс в памяти, ленивое построение, инкрементальное обновление по
 *   событиям watcher (`handleFsChange`);
 * - результаты наружу отдаются без абсолютных путей (см. `toPublicResult`).
 */

import type {EditorTab} from "../../../store/editorStore";
import type {FileNode} from "../../../types";
import type {RootInfo} from "../../rootColors";
import type {HarnessIndexEntry} from "../../harnessIndex";
import {repoRelativePath} from "../../harnessIndex";
import {canonicalStatus, type TaskSource, type TaskVocabulary} from "../../harnessTasks";
import {normalizePath, resolveRoot} from "../../roots";
import {getExtension, getFileName, normalizeJoin} from "../../utils";
import {isConfigFileName} from "../config";
import {matchDocument, parseSearchQuery, type MatchInfo} from "./query";
import {
  hasHarnessFilters,
  type SearchFilters,
  type SearchHit,
  type SearchHitsResponse,
  type SearchProgressCallback,
  type SearchRequest,
  type SearchResponse,
  type SearchResult,
  toPublicResult,
} from "./types";

export * from "./types";

export const MAX_INDEX_FILE_CHARS = 2_000_000;
export const MAX_SEARCH_LIMIT = 50;

const BASE_SEARCHABLE_EXTENSIONS = new Set(["md", "markdown", "yfm", "mdx", "txt"]);
const EXCLUDED_DIRS = new Set([".git", "node_modules", "target", "dist", "build", "vendor"]);

export interface SearchHarnessIndex {
  repoRoot: string;
  entries: HarnessIndexEntry[];
}

export interface SearchIndexSources {
  getRoots(): readonly RootInfo[];
  getTabs(): readonly EditorTab[];
  getHarnessIndexes(): readonly SearchHarnessIndex[];
  getFileTree(rootPath: string): readonly FileNode[] | undefined;
  readFile(path: string): Promise<string>;
  /** Может бросать, если task source недоступен — фолбэк на отсутствие метаданных. */
  getTaskSource(): TaskSource;
  getExtraExtensions?: () => readonly string[];
}

interface IndexedFile {
  path: string;
  relativePath: string;
  title: string;
  content: string;
  oversized: boolean;
}

interface RootCache {
  built: boolean;
  files: Map<string, IndexedFile>;
  building: Promise<void> | null;
}

interface TaskMeta {
  status: string | null;
  assignee: string | null;
}

interface RepoCache {
  contentByPath: Map<string, string>;
  contentBuilt: boolean;
  contentBuilding: Promise<void> | null;
  taskMeta: Map<string, TaskMeta>;
  taskBuilt: boolean;
  taskBuilding: Promise<void> | null;
}

function isWithin(path: string, root: string): boolean {
  const p = normalizePath(path);
  const r = normalizePath(root);
  return p === r || p.startsWith(`${r}/`);
}

function isHiddenSegment(segment: string): boolean {
  return segment.startsWith(".");
}

function isConfigLike(name: string): boolean {
  return (
    isConfigFileName(name) ||
    /^config_.*\.vasyavig\.ya?ml$/i.test(name) ||
    /^vasyavig\.ya?ml$/i.test(name) ||
    /^\.env(?:\.|$)/i.test(name)
  );
}

/** Исключения из индекса (VSV-REQ-00017): скрытые/служебные/конфиги. */
export function isExcludedRelativePath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized === "") return false;
  const parts = normalized.split("/");
  if (parts.some(isHiddenSegment)) return true;
  if (parts.some((part) => EXCLUDED_DIRS.has(part))) return true;
  return isConfigLike(parts[parts.length - 1]);
}

function relativeFromRoot(rootPath: string, filePath: string): string {
  const root = rootPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const file = filePath.replace(/\\/g, "/");
  if (file.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
    return file.slice(root.length + 1);
  }
  return getFileName(filePath);
}

function relativePathFor(
  path: string,
  roots: readonly RootInfo[],
  indexes: readonly SearchHarnessIndex[],
): string {
  const target = normalizePath(path);
  let bestRepo: string | null = null;
  for (const index of indexes) {
    const repo = normalizePath(index.repoRoot);
    if ((target === repo || target.startsWith(`${repo}/`)) && (!bestRepo || repo.length > bestRepo.length)) {
      bestRepo = index.repoRoot;
    }
  }
  if (bestRepo) {
    const relative = repoRelativePath(bestRepo, path);
    if (relative) return relative;
  }
  const owner = resolveRoot(path, roots);
  if (owner) return relativeFromRoot(owner.path, path);
  return getFileName(path);
}

function fileNameOf(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || path;
}

function collectTreeFiles(nodes: readonly FileNode[], out: string[]): void {
  for (const node of nodes) {
    const name = getFileName(node.path);
    if (node.isDir) {
      if (isHiddenSegment(name) || EXCLUDED_DIRS.has(name)) continue;
      if (node.children) collectTreeFiles(node.children, out);
      continue;
    }
    if (isHiddenSegment(name)) continue;
    out.push(node.path);
  }
}

function allowedExtension(path: string, allowed: ReadonlySet<string>): boolean {
  return allowed.has(getExtension(path).toLowerCase());
}

interface ScoredHit {
  hit: SearchHit;
  created: string;
  updated: string;
}

/**
 * Индекс и поиск в памяти. Экземпляр живёт в приложении (или в фейковых
 * deps тестов); на диск ничего не пишется.
 */
export class SearchIndex {
  private readonly roots = new Map<string, RootCache>();
  private readonly repos = new Map<string, RepoCache>();

  constructor(private readonly sources: SearchIndexSources) {}

  private rootCache(rootPath: string): RootCache {
    const key = normalizePath(rootPath);
    let cache = this.roots.get(key);
    if (!cache) {
      cache = {built: false, files: new Map(), building: null};
      this.roots.set(key, cache);
    }
    return cache;
  }

  private repoCache(repoRoot: string): RepoCache {
    const key = normalizePath(repoRoot);
    let cache = this.repos.get(key);
    if (!cache) {
      cache = {
        contentByPath: new Map(),
        contentBuilt: false,
        contentBuilding: null,
        taskMeta: new Map(),
        taskBuilt: false,
        taskBuilding: null,
      };
      this.repos.set(key, cache);
    }
    return cache;
  }

  /** Закрыть/сменить workspace: очистить кэши корней, которых больше нет. */
  pruneRoots(): void {
    const open = new Set(this.sources.getRoots().map((root) => normalizePath(root.path)));
    for (const key of [...this.roots.keys()]) {
      if (!open.has(key)) this.roots.delete(key);
    }
  }

  /** Полностью очистить индекс (выход/смена workspace). */
  clear(): void {
    this.roots.clear();
    this.repos.clear();
  }

  /** Инвалидировать индекс одного корня (например, при закрытии). */
  invalidateRoot(rootPath: string): void {
    this.roots.delete(normalizePath(rootPath));
  }

  /** Инвалидировать кэш harness-репозитория (реестр/документ изменился). */
  invalidateHarness(repoRoot?: string): void {
    if (!repoRoot) {
      this.repos.clear();
      return;
    }
    this.repos.delete(normalizePath(repoRoot));
  }

  /**
   * Событие watcher (VSV-REQ-00018): точечное обновление затронутого файла.
   * Если корень ещё не индексировался — no-op (ленивое построение).
   */
  async handleFsChange(path: string, kind: "change" | "delete" = "change"): Promise<void> {
    const abs = normalizePath(path);
    // harness-документ/реестр изменился — сбрасываем кэш контента/метаданных
    if (abs.endsWith("/documents.jsonl") || abs.includes("/harness_docs/")) {
      for (const cache of this.repos.values()) {
        cache.taskMeta.clear();
        cache.taskBuilt = false;
        cache.taskBuilding = null;
        if (abs.endsWith("/documents.jsonl")) {
          cache.contentByPath.clear();
          cache.contentBuilt = false;
          cache.contentBuilding = null;
        } else {
          for (const key of [...cache.contentByPath.keys()]) {
            const lower = key.toLowerCase();
            if (abs.endsWith(`/${lower}`)) cache.contentByPath.delete(key);
          }
        }
      }
    }

    for (const [rootKey, cache] of this.roots) {
      if (!cache.built) continue;
      if (!isWithin(path, rootKey)) continue;
      const relative = relativeFromRoot(rootKey, path);
      if (isExcludedRelativePath(relative)) {
        cache.files.delete(abs);
        continue;
      }
      const allowed = this.allowedExtensions();
      if (!allowedExtension(path, allowed)) {
        cache.files.delete(abs);
        continue;
      }
      if (kind === "delete") {
        cache.files.delete(abs);
        continue;
      }
      try {
        const content = await this.sources.readFile(path);
        const oversized = content.length > MAX_INDEX_FILE_CHARS;
        cache.files.set(abs, {
          path,
          relativePath: relative.replace(/\\/g, "/"),
          title: getFileName(path),
          content: oversized ? "" : content,
          oversized,
        });
      } catch {
        cache.files.delete(abs);
      }
    }
  }

  /** Удалить путь из индекса (delete/rename-событие). */
  removePath(path: string): void {
    void this.handleFsChange(path, "delete");
  }

  private allowedExtensions(): Set<string> {
    const allowed = new Set(BASE_SEARCHABLE_EXTENSIONS);
    try {
      const extra = this.sources.getExtraExtensions?.() ?? [];
      for (const ext of extra) {
        const clean = ext.trim().replace(/^\./, "").toLowerCase();
        if (clean) allowed.add(clean);
      }
    } catch {
      // конфиг недоступен — базовый набор
    }
    return allowed;
  }

  private async ensureRoot(
    rootPath: string,
    onProgress?: SearchProgressCallback,
  ): Promise<RootCache> {
    const key = normalizePath(rootPath);
    const cache = this.rootCache(rootPath);
    if (cache.built) return cache;
    if (cache.building) {
      await cache.building;
      return cache;
    }
    cache.building = (async () => {
      const tree = this.sources.getFileTree(rootPath) ?? [];
      const paths: string[] = [];
      collectTreeFiles(tree, paths);
      const allowed = this.allowedExtensions();
      const filtered = paths.filter((path) => {
        const relative = relativeFromRoot(rootPath, path);
        return !isExcludedRelativePath(relative) && allowedExtension(path, allowed);
      });
      const total = filtered.length;
      let done = 0;
      onProgress?.({done, total});
      for (const path of filtered) {
        const relative = relativeFromRoot(rootPath, path).replace(/\\/g, "/");
        try {
          const content = await this.sources.readFile(path);
          const oversized = content.length > MAX_INDEX_FILE_CHARS;
          cache.files.set(normalizePath(path), {
            path,
            relativePath: relative,
            title: getFileName(path),
            content: oversized ? "" : content,
            oversized,
          });
        } catch {
          // нечитаемый файл пропускается
        }
        done++;
        onProgress?.({done, total});
      }
      cache.built = true;
      void key;
    })();
    try {
      await cache.building;
    } finally {
      cache.building = null;
    }
    return cache;
  }

  private async ensureRepoContent(
    index: SearchHarnessIndex,
    onProgress?: SearchProgressCallback,
  ): Promise<RepoCache> {
    const cache = this.repoCache(index.repoRoot);
    if (cache.contentBuilt) return cache;
    if (cache.contentBuilding) {
      await cache.contentBuilding;
      return cache;
    }
    cache.contentBuilding = (async () => {
      const total = index.entries.length;
      let done = 0;
      onProgress?.({done, total});
      for (const entry of index.entries) {
        const absolute = normalizeJoin(index.repoRoot, entry.path);
        try {
          const content = await this.sources.readFile(absolute);
          if (content.length <= MAX_INDEX_FILE_CHARS) {
            cache.contentByPath.set(entry.path, content);
          }
        } catch {
          // файл мог отсутствовать/не читаться — документ ищется по метаданным
        }
        done++;
        if (done % 25 === 0 || done === total) onProgress?.({done, total});
      }
      cache.contentBuilt = true;
    })();
    try {
      await cache.contentBuilding;
    } finally {
      cache.contentBuilding = null;
    }
    return cache;
  }

  private async ensureTaskMeta(index: SearchHarnessIndex): Promise<RepoCache> {
    const cache = this.repoCache(index.repoRoot);
    if (cache.taskBuilt) return cache;
    if (cache.taskBuilding) {
      await cache.taskBuilding;
      return cache;
    }
    cache.taskBuilding = (async () => {
      try {
        const source = this.sources.getTaskSource();
        const vocab: TaskVocabulary = await source.loadVocabulary(index.repoRoot);
        const docs = source.listTaskDocs(index.repoRoot, vocab).slice(0, 500);
        for (const doc of docs) {
          try {
            const details = await source.loadTaskDetails(index.repoRoot, doc.path);
            if (!details) continue;
            cache.taskMeta.set(doc.path.toLowerCase(), {
              status: canonicalStatus(details.status, vocab),
              assignee: details.assignee,
            });
          } catch {
            // битый task-yaml не роняет поиск
          }
        }
      } catch {
        // task source недоступен — статусы/исполнители отсутствуют
      }
      cache.taskBuilt = true;
    })();
    try {
      await cache.taskBuilding;
    } finally {
      cache.taskBuilding = null;
    }
    return cache;
  }

  private resolveDomainCard(slugOrUlid: string): {
    ulid: string;
    path: string | null;
  } | null {
    const value = slugOrUlid.trim();
    if (value === "") return null;
    if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(value)) {
      return {ulid: value.toUpperCase(), path: null};
    }
    const target = `harness_docs/harness_domains/${value.toLowerCase()}.md`;
    for (const index of this.sources.getHarnessIndexes()) {
      for (const entry of index.entries) {
        if (entry.path.toLowerCase() === target) {
          return {ulid: entry.ulid, path: entry.path};
        }
      }
    }
    return null;
  }

  private matchesHarnessFilters(
    entry: HarnessIndexEntry,
    filters: SearchFilters,
    repoCache: RepoCache | null,
    content: string,
    domainCard: {ulid: string; path: string | null} | null,
  ): boolean {
    if (filters.type && (entry.type ?? "").toLowerCase() !== filters.type.trim().toLowerCase()) {
      return false;
    }
    if (filters.project) {
      if ((entry.project ?? "").toLowerCase() !== filters.project.trim().toLowerCase()) return false;
    }
    if (filters.dateFrom || filters.dateTo) {
      const created = entry.created ?? "";
      if (!created) return false;
      if (filters.dateFrom && created < filters.dateFrom.trim()) return false;
      if (filters.dateTo && created > filters.dateTo.trim()) return false;
    }
    if (filters.ulid) {
      const prefix = filters.ulid.trim().toUpperCase();
      if (!entry.ulid.toUpperCase().startsWith(prefix)) return false;
    }
    if (filters.status || filters.assignee) {
      const meta = repoCache?.taskMeta.get(entry.path.toLowerCase());
      if (!meta) return false;
      if (filters.status && (meta.status ?? "").toLowerCase() !== filters.status.trim().toLowerCase()) {
        return false;
      }
      if (filters.assignee && (meta.assignee ?? "").toLowerCase() !== filters.assignee.trim().toLowerCase()) {
        return false;
      }
    }
    if (filters.domain) {
      if (!domainCard) return false;
      const isCard =
        entry.ulid === domainCard.ulid ||
        (domainCard.path !== null && entry.path.toLowerCase() === domainCard.path.toLowerCase());
      if (isCard) return true;
      const needle = `harness-ulid:${domainCard.ulid}`.toLowerCase();
      return content.toLowerCase().includes(needle);
    }
    return true;
  }

  /** Основной поиск (VSV-REQ-00017…00019). */
  async search(
    request: SearchRequest,
    onProgress?: SearchProgressCallback,
  ): Promise<SearchHitsResponse> {
    this.pruneRoots();
    const parsed = parseSearchQuery(request.query ?? "");
    const filters = request.filters ?? {};
    const harnessOnly = hasHarnessFilters(filters);
    const limit = Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(request.limit || 10)));
    if (parsed.terms.length === 0 && !harnessOnly) return {hits: [], total: 0};

    const allRoots = this.sources.getRoots();
    const rootFilterPath = request.rootPath ?? null;
    const roots = rootFilterPath
      ? allRoots.filter((root) => isWithin(root.path, rootFilterPath))
      : allRoots;
    const indexesAll = this.sources.getHarnessIndexes();
    const indexes = rootFilterPath
      ? indexesAll.filter(
          (index) =>
            isWithin(index.repoRoot, rootFilterPath) || isWithin(rootFilterPath, index.repoRoot),
        )
      : indexesAll;

    const scored: ScoredHit[] = [];
    const claimed = new Set<string>();
    const registryPaths = new Set<string>();
    const openTabs = new Map<string, {tab: EditorTab; relative: string}>();

    for (const tab of this.sources.getTabs()) {
      if (tab.kind !== "markdown" && tab.kind !== "text") continue;
      if (rootFilterPath && !isWithin(tab.path, rootFilterPath)) continue;
      const relative = relativePathFor(tab.path, roots, indexes);
      if (isExcludedRelativePath(relative)) continue;
      openTabs.set(normalizePath(tab.path), {tab, relative});
    }

    // 1) Открытые вкладки (буфер, включая dirty) — только без harness-фильтров.
    if (!harnessOnly) {
      for (const [abs, {tab, relative}] of openTabs) {
        claimed.add(abs);
        if (parsed.terms.length === 0) continue;
        const info = matchDocument({title: tab.name, path: relative, content: tab.content}, parsed);
        if (!info.matched) continue;
        scored.push({
          hit: {
            source: "open",
            path: relative,
            title: tab.name,
            snippet: info.snippet,
            score: info.score,
            ...location(info),
            _path: tab.path,
          },
          created: "",
          updated: "",
        });
      }
    }

    // 2) Harness-документы (реестр + task-yaml).
    const needContent = parsed.terms.length > 0 || Boolean(filters.domain);
    const needTaskMeta = Boolean(filters.status || filters.assignee);
    const domainCard = filters.domain ? this.resolveDomainCard(filters.domain) : null;
    for (const index of indexes) {
      const repoCache = await (async () => {
        let cache: RepoCache | null = null;
        if (needContent) cache = await this.ensureRepoContent(index, onProgress);
        if (needTaskMeta) cache = await this.ensureTaskMeta(index);
        return cache;
      })();
      for (const entry of index.entries) {
        const absolute = normalizeJoin(index.repoRoot, entry.path);
        const absKey = normalizePath(absolute);
        if (rootFilterPath && !isWithin(absolute, rootFilterPath)) continue;
        if (isExcludedRelativePath(entry.path)) continue;
        if (!harnessOnly && openTabs.has(absKey)) {
          // Открытая вкладка уже представлена (буфер приоритетнее); метаданные
          // реестра для неё не дублируют запись.
          registryPaths.add(absKey);
          continue;
        }
        const content = openTabs.get(absKey)?.tab.content ?? repoCache?.contentByPath.get(entry.path) ?? "";
        if (!this.matchesHarnessFilters(entry, filters, repoCache, content, domainCard)) continue;

        const title = entry.title?.trim() || fileNameOf(entry.path);
        let info: MatchInfo | null = null;
        if (parsed.terms.length > 0) {
          info = matchDocument({title, path: entry.path, content}, parsed);
          if (!info.matched) continue;
        }
        registryPaths.add(absKey);
        const meta = needTaskMeta ? repoCache?.taskMeta.get(entry.path.toLowerCase()) : undefined;
        scored.push({
          hit: {
            source: "registry",
            path: entry.path,
            title,
            snippet: info ? info.snippet : `${title} — ${entry.path}`.slice(0, 200),
            ...(info ? {score: info.score, ...location(info)} : {}),
            ...(entry.ulid ? {ulid: entry.ulid} : {}),
            ...(entry.type ? {type: entry.type} : {}),
            ...(meta?.status ? {status: meta.status} : {}),
            ...(entry.created ? {created: entry.created} : {}),
            ...(entry.updated ? {updated: entry.updated} : {}),
            _path: absolute,
          },
          created: entry.created ?? "",
          updated: entry.updated ?? "",
        });
      }
    }

    // 3) Файлы открытых корней (индекс в памяти).
    if (!harnessOnly) {
      for (const root of roots) {
        const cache = await this.ensureRoot(root.path, onProgress);
        for (const [absKey, file] of cache.files) {
          if (claimed.has(absKey) || registryPaths.has(absKey)) continue;
          if (isExcludedRelativePath(file.relativePath)) continue;
          if (parsed.terms.length === 0) continue;
          const info = matchDocument(
            {title: file.title, path: file.relativePath, content: file.content},
            parsed,
          );
          if (!info.matched) continue;
          claimed.add(absKey);
          scored.push({
            hit: {
              source: "file",
              path: file.relativePath,
              title: file.title,
              snippet: info.snippet,
              score: info.score,
              ...location(info),
              _path: file.path,
            },
            created: "",
            updated: "",
          });
        }
      }
    }

    const filterOnly = parsed.terms.length === 0;
    scored.sort((a, b) => {
      if (filterOnly) {
        const dateA = a.updated || a.created;
        const dateB = b.updated || b.created;
        if (dateA !== dateB) return dateB.localeCompare(dateA);
        return a.hit.path.localeCompare(b.hit.path);
      }
      const scoreA = a.hit.score ?? 0;
      const scoreB = b.hit.score ?? 0;
      if (scoreA !== scoreB) return scoreB - scoreA;
      return a.hit.path.localeCompare(b.hit.path);
    });

    const total = scored.length;
    const hits = scored.slice(0, limit).map((item) => item.hit);
    return {hits, total};
  }

  /** Поиск в форме порта `SearchBackend` (без абсолютных путей). */
  async searchPublic(
    request: SearchRequest,
    onProgress?: SearchProgressCallback,
  ): Promise<SearchResponse> {
    const {hits, total} = await this.search(request, onProgress);
    return {results: hits.map(toPublicResult), total};
  }
}

function location(info: MatchInfo): Pick<SearchResult, "line" | "column" | "matchLength"> {
  if (info.line === undefined || info.column === undefined) return {};
  return {line: info.line, column: info.column, matchLength: info.matchLength ?? 0};
}
