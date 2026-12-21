import {create} from "zustand";
import {defaultSearchIndex} from "../lib/agent/tools/deps";
import {
  hasHarnessFilters,
  toPublicResult,
  type SearchFilters,
  type SearchProgress,
  type SearchResult,
} from "../lib/agent/search";
import {sessionIds} from "../lib/agent/ids";
import {revealInEditor} from "../lib/revealRegistry";
import {resolveRoot} from "../lib/roots";
import {getFileKind, joinPath, normalizeJoin} from "../lib/utils";
import {useFileStore} from "./fileStore";
import {useHarnessStore} from "./harnessStore";

/**
 * UI-поиск в панели ассистента (VSV-REQ-00020): запрос, фильтры, выдача,
 * прогресс/отмена, открытие результата с переходом к совпадению.
 * Состояние сессионное; результаты не содержат абсолютных путей для модели
 * (внутренний `_abs` — только для открытия файла в приложении).
 */

export interface SearchUiResult extends SearchResult {
  /** Абсолютный путь — только внутри приложения, не отображается и не уходит модели. */
  _abs?: string;
}

export interface SearchNotice {
  key: string;
  params?: Record<string, unknown>;
}

export interface SearchState {
  query: string;
  filters: SearchFilters;
  results: SearchUiResult[];
  total: number;
  searching: boolean;
  progress: SearchProgress | null;
  error: string | null;
  notice: SearchNotice | null;
  selectedIndex: number;
  ran: boolean;

  setQuery: (query: string) => void;
  setFilter: (key: keyof SearchFilters, value: string) => void;
  resetFilters: () => void;
  runSearch: () => Promise<void>;
  cancel: () => void;
  select: (index: number) => void;
  moveSelection: (delta: number) => void;
  openResult: (result: SearchUiResult) => Promise<void>;
  openSelected: () => Promise<void>;
}

const EMPTY_FILTERS: SearchFilters = {};
const UI_LIMIT = 20;

let searchSeq = 0;

function resolveResultPath(result: SearchUiResult): string | null {
  if (result._abs) return result._abs;
  if (result.source === "open" && result.docId) {
    const path = sessionIds().pathForDoc(result.docId);
    if (path) return path;
  }
  if (result.source === "file" && result.rootId) {
    const root = sessionIds().pathForRoot(result.rootId);
    if (root) return normalizeJoin(root, result.path);
  }
  if (result.source === "registry") {
    const indexes = useHarnessStore.getState().indexes;
    for (const index of Object.values(indexes)) {
      const entry = result.ulid
        ? index.byUlid[result.ulid]
        : index.entries.find((item) => item.path.toLowerCase() === result.path.toLowerCase());
      if (entry) return normalizeJoin(index.repoRoot, entry.path);
    }
  }
  return null;
}

export const useSearchStore = create<SearchState>((set, get) => ({
  query: "",
  filters: EMPTY_FILTERS,
  results: [],
  total: 0,
  searching: false,
  progress: null,
  error: null,
  notice: null,
  selectedIndex: 0,
  ran: false,

  setQuery: (query) => set({query}),

  setFilter: (key, value) => {
    const next = {...get().filters};
    const trimmed = value.trim();
    if (trimmed === "") delete next[key];
    else next[key] = trimmed;
    set({filters: next});
  },

  resetFilters: () => set({filters: EMPTY_FILTERS}),

  runSearch: async () => {
    const seq = ++searchSeq;
    const {query, filters} = get();
    const trimmed = query.trim();
    const harnessOnly = hasHarnessFilters(filters);
    if (trimmed === "" && !harnessOnly) {
      set({
        results: [],
        total: 0,
        ran: false,
        error: null,
        progress: null,
        notice: {key: "assistant.search.emptyQuery"},
      });
      return;
    }
    set({
      searching: true,
      progress: null,
      error: null,
      notice: null,
      selectedIndex: 0,
    });
    try {
      const {hits, total} = await defaultSearchIndex().search(
        {query: trimmed, limit: UI_LIMIT, filters},
        (progress) => {
          if (seq === searchSeq) set({progress});
        },
      );
      if (seq !== searchSeq) return;
      const roots = useFileStore.getState().roots;
      const results: SearchUiResult[] = hits.map((hit) => {
        const result: SearchUiResult = {...toPublicResult(hit), _abs: hit._path};
        if (hit.source === "open") {
          result.docId = sessionIds().docIdForPath(hit._path) ?? sessionIds().docId(hit._path);
        }
        if (hit.source === "open" || hit.source === "file") {
          const owner = resolveRoot(hit._path, roots);
          if (owner) result.rootId = sessionIds().rootId(owner.path);
        }
        return result;
      });
      set({
        searching: false,
        progress: null,
        results,
        total,
        ran: true,
        selectedIndex: 0,
      });
    } catch (e) {
      if (seq !== searchSeq) return;
      set({
        searching: false,
        progress: null,
        results: [],
        total: 0,
        ran: true,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  },

  cancel: () => {
    ++searchSeq;
    set({
      searching: false,
      progress: null,
      notice: {key: "assistant.search.cancelled"},
    });
  },

  select: (index) => {
    const {results} = get();
    if (index < 0 || index >= results.length) return;
    set({selectedIndex: index});
  },

  moveSelection: (delta) => {
    const {results, selectedIndex} = get();
    if (results.length === 0) return;
    const next = Math.min(results.length - 1, Math.max(0, selectedIndex + delta));
    set({selectedIndex: next});
  },

  openResult: async (result) => {
    const path = resolveResultPath(result);
    if (!path) {
      set({error: "Документ не найден в открытых корнях"});
      return;
    }
    set({error: null, notice: null});
    await useFileStore.getState().openFile(path);
    const target = {
      line: result.line,
      column: result.column,
      matchLength: result.matchLength,
      query: get().query.trim(),
    };
    const tryReveal = () => revealInEditor(path, target);
    if (tryReveal()) return;
    const kind = getFileKind(path);
    const retry = (attempt: number) => {
      const timer = setTimeout(() => {
        if (tryReveal()) return;
        if (attempt < 4) retry(attempt + 1);
      }, 120 + attempt * 120);
      void timer;
    };
    retry(0);
    if (kind === "markdown") {
      // WYSIWYG не поддерживает позиционирование — открываем документ и
      // показываем ненавязчивое уведомление (VSV-REQ-00020).
      const timer = setTimeout(() => {
        if (!revealInEditor(path, target)) {
          set({notice: {key: "assistant.search.revealUnavailable"}});
        }
      }, 180);
      void timer;
    }
  },

  openSelected: async () => {
    const {results, selectedIndex} = get();
    const result = results[selectedIndex];
    if (result) await get().openResult(result);
  },
}));

/** Для тестов: сброс счётчика запросов (не обязателен в рантайме). */
export function resetSearchSeqForTests(): void {
  searchSeq = 0;
}

/** Экспорт для UI: путь вкладки из результата (без показа пользователю). */
export function resultDisplayPath(result: SearchResult): string {
  return result.path || result.title;
}

// re-export для удобства компонентов
export {joinPath};
