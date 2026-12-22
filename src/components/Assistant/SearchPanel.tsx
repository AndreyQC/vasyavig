import {useMemo, useState, type KeyboardEvent} from "react";
import {Button, Icon, Text} from "@gravity-ui/uikit";
import {Xmark} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {parseSearchQuery} from "../../lib/agent/search/query";
import {useSearchStore, type SearchUiResult} from "../../store/searchStore";

const TYPE_OPTIONS = [
  "",
  "plan",
  "result",
  "checkpoint",
  "requirement",
  "backlog",
  "domain",
  "spec",
  "decision",
  "doc",
  "analysis",
  "task",
];
const STATUS_OPTIONS = ["", "open", "in_progress", "done", "cancelled"];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Подсветка совпавших слов/фраз в сниппете (регистр и ё/е не важны). */
function HighlightedSnippet({text, query}: {text: string; query: string}) {
  const parts = useMemo(() => {
    const parsed = parseSearchQuery(query);
    const terms = [...new Set(parsed.terms)].filter((term) => term !== "").sort((a, b) => b.length - a.length);
    if (terms.length === 0) return [text];
    const normalized = text.toLowerCase().replace(/ё/g, "е");
    // Сопоставление по нормализованной строке сохраняет длину — индексы
    // совпадают с исходным сниппетом.
    const regex = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
    void normalized;
    return text.split(regex).filter((part) => part !== "");
  }, [text, query]);
  const normalizedTerms = useMemo(
    () => new Set(parseSearchQuery(query).terms),
    [query],
  );
  return (
    <>
      {parts.map((part, index) =>
        normalizedTerms.has(part.toLowerCase().replace(/ё/g, "е")) ? (
          <mark key={index} className="assistant-search__mark">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function sourceLabelKey(source: SearchUiResult["source"]): string {
  return `assistant.search.source.${source}`;
}

export function SearchPanel() {
  const {t} = useTranslation();
  const [showFilters, setShowFilters] = useState(false);
  const query = useSearchStore((s) => s.query);
  const filters = useSearchStore((s) => s.filters);
  const results = useSearchStore((s) => s.results);
  const total = useSearchStore((s) => s.total);
  const searching = useSearchStore((s) => s.searching);
  const progress = useSearchStore((s) => s.progress);
  const error = useSearchStore((s) => s.error);
  const notice = useSearchStore((s) => s.notice);
  const selectedIndex = useSearchStore((s) => s.selectedIndex);
  const ran = useSearchStore((s) => s.ran);
  const setQuery = useSearchStore((s) => s.setQuery);
  const setFilter = useSearchStore((s) => s.setFilter);
  const resetFilters = useSearchStore((s) => s.resetFilters);
  const runSearch = useSearchStore((s) => s.runSearch);
  const cancel = useSearchStore((s) => s.cancel);
  const select = useSearchStore((s) => s.select);
  const moveSelection = useSearchStore((s) => s.moveSelection);
  const openResult = useSearchStore((s) => s.openResult);
  const openSelected = useSearchStore((s) => s.openSelected);

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      void openSelected();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (query !== "") setQuery("");
      else useSearchStore.setState({results: [], total: 0, ran: false, notice: null});
    }
  };

  const activeFilterCount = Object.values(filters).filter((value) => Boolean(value)).length;

  return (
    <div className="assistant-search">
      <div className="assistant-search__bar">
        <input
          className="assistant-search__input"
          type="text"
          value={query}
          maxLength={200}
          aria-label={t("assistant.search.placeholder")}
          placeholder={t("assistant.search.placeholder")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void runSearch();
            }
          }}
        />
        <Button view="action" size="s" onClick={() => void runSearch()} disabled={searching}>
          {t("assistant.search.run")}
        </Button>
        <Button
          view="flat"
          size="s"
          onClick={() => setShowFilters((value) => !value)}
          selected={showFilters}
        >
          {activeFilterCount > 0
            ? t("assistant.search.filtersCount", {count: activeFilterCount})
            : t("assistant.search.filters")}
        </Button>
      </div>
      <Text variant="caption-2" color="secondary">
        {t("assistant.search.hint")}
      </Text>

      {showFilters && (
        <div className="assistant-search__filters">
          <label className="assistant-search__field">
            <span>{t("assistant.search.filter.type")}</span>
            <select
              value={filters.type ?? ""}
              onChange={(event) => setFilter("type", event.target.value)}
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option || "any"} value={option}>
                  {option || t("assistant.search.filter.any")}
                </option>
              ))}
            </select>
          </label>
          <label className="assistant-search__field">
            <span>{t("assistant.search.filter.status")}</span>
            <select
              value={filters.status ?? ""}
              onChange={(event) => setFilter("status", event.target.value)}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option || "any"} value={option}>
                  {option ? t(`assistant.search.status.${option}`) : t("assistant.search.filter.any")}
                </option>
              ))}
            </select>
          </label>
          <div className="assistant-search__field assistant-search__field--row">
            <label>
              <span>{t("assistant.search.filter.dateFrom")}</span>
              <input
                type="date"
                value={filters.dateFrom ?? ""}
                onChange={(event) => setFilter("dateFrom", event.target.value)}
              />
            </label>
            <label>
              <span>{t("assistant.search.filter.dateTo")}</span>
              <input
                type="date"
                value={filters.dateTo ?? ""}
                onChange={(event) => setFilter("dateTo", event.target.value)}
              />
            </label>
          </div>
          <label className="assistant-search__field">
            <span>{t("assistant.search.filter.project")}</span>
            <input
              type="text"
              value={filters.project ?? ""}
              onChange={(event) => setFilter("project", event.target.value)}
            />
          </label>
          <label className="assistant-search__field">
            <span>{t("assistant.search.filter.domain")}</span>
            <input
              type="text"
              value={filters.domain ?? ""}
              onChange={(event) => setFilter("domain", event.target.value)}
            />
          </label>
          <label className="assistant-search__field">
            <span>{t("assistant.search.filter.assignee")}</span>
            <input
              type="text"
              value={filters.assignee ?? ""}
              onChange={(event) => setFilter("assignee", event.target.value)}
            />
          </label>
          <div className="assistant-search__filters-actions">
            <Button view="flat" size="xs" onClick={resetFilters} disabled={activeFilterCount === 0}>
              {t("assistant.search.filter.reset")}
            </Button>
            <Button view="action" size="xs" onClick={() => void runSearch()}>
              {t("assistant.search.run")}
            </Button>
          </div>
        </div>
      )}

      {searching && (
        <div className="assistant-search__stage">
          <Text variant="caption-2" color="secondary">
            {progress && progress.total > 0
              ? t("assistant.search.indexing", {done: progress.done, total: progress.total})
              : t("assistant.search.searching")}
          </Text>
          <Button view="flat" size="xs" onClick={cancel}>
            <Icon data={Xmark} size={12} />
            {t("assistant.search.cancel")}
          </Button>
        </div>
      )}

      {error && (
        <Text variant="caption-2" color="danger" className="assistant-panel__error">
          {t("assistant.search.error", {error})}
        </Text>
      )}
      {notice && !searching && (
        <Text variant="caption-2" color="secondary">
          {t(notice.key, notice.params ?? {})}
        </Text>
      )}

      {ran && !searching && results.length > 0 && (
        <Text variant="caption-2" color="secondary">
          {total > results.length
            ? t("assistant.search.shown", {shown: results.length, total})
            : t("assistant.search.found", {total})}
        </Text>
      )}
      {ran && !searching && results.length === 0 && !error && !notice && (
        <Text variant="caption-2" color="secondary">
          {t("assistant.search.empty")}
        </Text>
      )}

      {results.length > 0 && (
        <div
          className="assistant-search__results"
          role="listbox"
          tabIndex={0}
          aria-label={t("assistant.search.results")}
          onKeyDown={onListKeyDown}
        >
          {results.map((result, index) => (
            <button
              key={`${result.source}-${result.path}-${result.ulid ?? index}`}
              type="button"
              role="option"
              aria-selected={index === selectedIndex}
              className={`assistant-search__result${index === selectedIndex ? " assistant-search__result--selected" : ""}`}
              onMouseEnter={() => select(index)}
              onClick={() => void openResult(result)}
            >
              <div className="assistant-search__result-head">
                <span className="assistant-search__result-title">{result.title}</span>
                <span className="assistant-search__badge">{t(sourceLabelKey(result.source))}</span>
              </div>
              <div className="assistant-search__result-path">{result.path}</div>
              <div className="assistant-search__result-meta">
                {result.type && <span>{result.type}</span>}
                {result.status && <span>{result.status}</span>}
                {result.created && <span>{result.created}</span>}
                {result.ulid && <span className="assistant-search__ulid">{result.ulid}</span>}
              </div>
              <div className="assistant-search__snippet">
                <HighlightedSnippet text={result.snippet} query={query} />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
