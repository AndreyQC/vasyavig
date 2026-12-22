import {normalizePath, resolveRoot} from "../../roots";
import {SearchIndex, toPublicResult} from "../search";
import type {SearchFilters, SearchResult} from "../search";
import type {SessionIds} from "../ids";
import type {ToolDeps} from "./deps";
import {ToolError} from "./errors";

/**
 * Инструмент модели `search_documents` (VSV-REQ-00021) поверх общего
 * поискового движка (VSV-REQ-00017…00019). Наружу — только публичная
 * проекция результата без абсолютных путей.
 */

export interface SearchToolArgs extends SearchFilters {
  query?: string;
  rootId?: string;
  limit: number;
}

function indexFor(deps: ToolDeps): SearchIndex {
  if (deps.searchIndex) return deps.searchIndex;
  return new SearchIndex({
    getRoots: deps.getRoots,
    getTabs: deps.getTabs,
    getHarnessIndexes: deps.getHarnessIndexes,
    getFileTree: deps.getFileTree,
    readFile: deps.readFile,
    getTaskSource: deps.getTaskSource,
  });
}

export async function searchDocuments(
  deps: ToolDeps,
  ids: SessionIds,
  args: SearchToolArgs,
): Promise<SearchResult[]> {
  const roots = deps.getRoots();
  let rootPath: string | undefined;
  if (args.rootId) {
    const path = ids.pathForRoot(args.rootId);
    if (!path) throw new ToolError("unknown_root_id", "Неизвестный rootId");
    const root = roots.find((item) => normalizePath(item.path) === normalizePath(path));
    if (!root) throw new ToolError("root_not_open", "Корень больше не открыт");
    rootPath = root.path;
  }

  const filters: SearchFilters = {};
  if (args.type) filters.type = args.type;
  if (args.status) filters.status = args.status;
  if (args.dateFrom) filters.dateFrom = args.dateFrom;
  if (args.dateTo) filters.dateTo = args.dateTo;
  if (args.project) filters.project = args.project;
  if (args.domain) filters.domain = args.domain;
  if (args.assignee) filters.assignee = args.assignee;
  if (args.ulid) filters.ulid = args.ulid;

  const index = indexFor(deps);
  const {hits} = await index.search({
    query: args.query ?? "",
    ...(rootPath ? {rootPath} : {}),
    limit: args.limit,
    filters,
  });

  return hits.map((hit) => {
    const publicHit = toPublicResult(hit);
    if (hit.source === "open") {
      const docId = ids.docIdForPath(hit._path) ?? ids.docId(hit._path);
      return {...publicHit, docId};
    }
    if (hit.source === "file") {
      const owner = resolveRoot(hit._path, roots);
      if (owner) return {...publicHit, rootId: ids.rootId(owner.path)};
    }
    return publicHit;
  });
}
