/**
 * Лексический разбор запроса и поиск совпадений (VSV-REQ-00017).
 *
 * - регистронезависимо, `ё` = `е` (нормализация сохраняет длину строки —
 *   позиции совпадений совпадают с исходным текстом);
 * - слова через пробел — AND; фраза в двойных кавычках — точная подстрока;
 * - без регулярных выражений и без морфологии/лемматизации.
 */

export const MAX_SNIPPET_CHARS = 200;

export function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е");
}

export interface ParsedQuery {
  /** Все токены запроса (слова и фразы) в нижнем регистре. */
  terms: string[];
  /** Фразы из кавычек (подстроки). */
  phrases: string[];
}

/**
 * Разбор строки запроса: `"точная фраза" слово1 слово2`.
 * Незакрытая кавычка трактуется как обычный текст до конца строки.
 */
export function parseSearchQuery(query: string): ParsedQuery {
  const normalized = normalizeSearchText(query.trim());
  const terms: string[] = [];
  const phrases: string[] = [];
  let current = "";
  let inQuote = false;

  const flush = () => {
    const value = current.trim();
    if (value !== "") terms.push(value);
    current = "";
  };

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '"') {
      if (inQuote) {
        const phrase = current.trim();
        if (phrase !== "") {
          phrases.push(phrase);
          terms.push(phrase);
        }
        current = "";
        inQuote = false;
      } else {
        flush();
        inQuote = true;
      }
      continue;
    }
    if (!inQuote && /\s/.test(ch)) {
      flush();
      continue;
    }
    current += ch;
  }
  if (current.trim() !== "") {
    const value = current.trim();
    terms.push(value);
    if (inQuote) phrases.push(value);
  }
  return {terms, phrases};
}

export function countOccurrences(haystack: string, needle: string): number {
  if (needle === "") return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index < 0) break;
    count++;
    from = index + needle.length;
    if (count >= 1000) break;
  }
  return count;
}

export interface MatchInfo {
  matched: boolean;
  score: number;
  snippet: string;
  snippetOffset: number;
  snippetLength: number;
  line?: number;
  column?: number;
  matchLength?: number;
  contentHits: number;
  titleHits: number;
  pathHits: number;
}

export interface MatchInput {
  title: string;
  path: string;
  content: string;
}

function collapsedSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 80);
  const end = Math.min(text.length, index + length + 120);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  const prefixed = `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
  return prefixed.slice(0, MAX_SNIPPET_CHARS);
}

/** 1-based строка и колонка позиции в тексте. */
export function lineColumnAt(text: string, offset: number): {line: number; column: number} {
  const before = text.slice(0, offset);
  const line = countChar(before, "\n") + 1;
  const lineStart = before.lastIndexOf("\n") + 1;
  return {line, column: offset - lineStart + 1};
}

function countChar(text: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === ch) count++;
  return count;
}

/**
 * Проверка AND по всем токенам и расчёт детерминированной релевантности:
 * заголовок/имя > путь > содержимое, среди содержимого — число вхождений.
 */
export function matchDocument(input: MatchInput, parsed: ParsedQuery): MatchInfo {
  const empty: MatchInfo = {
    matched: false,
    score: 0,
    snippet: "",
    snippetOffset: -1,
    snippetLength: 0,
    contentHits: 0,
    titleHits: 0,
    pathHits: 0,
  };
  if (parsed.terms.length === 0) return empty;

  const normalizedTitle = normalizeSearchText(input.title);
  const normalizedPath = normalizeSearchText(input.path);
  const normalizedContent = normalizeSearchText(input.content);

  let titleHits = 0;
  let pathHits = 0;
  let contentHits = 0;
  let firstContentIndex = -1;
  let firstContentLength = 0;

  for (const term of parsed.terms) {
    const inTitle = normalizedTitle.includes(term);
    const inPath = normalizedPath.includes(term);
    const contentIndex = normalizedContent.indexOf(term);
    if (!inTitle && !inPath && contentIndex < 0) return empty;

    if (inTitle) titleHits += countOccurrences(normalizedTitle, term);
    if (inPath) pathHits += countOccurrences(normalizedPath, term);
    if (contentIndex >= 0) {
      contentHits += countOccurrences(normalizedContent, term);
      if (firstContentIndex < 0 || contentIndex < firstContentIndex) {
        firstContentIndex = contentIndex;
        firstContentLength = term.length;
      }
    }
  }

  let score = 0;
  if (titleHits > 0) score += 100 + titleHits * 10;
  if (pathHits > 0) score += 50 + pathHits * 5;
  if (contentHits > 0) score += Math.min(contentHits, 200);
  for (const phrase of parsed.phrases) {
    if (normalizedTitle.includes(phrase) || normalizedPath.includes(phrase)) score += 20;
  }

  const matchedAnyPhrase = parsed.phrases.length > 0;
  void matchedAnyPhrase;

  if (firstContentIndex >= 0) {
    const {line, column} = lineColumnAt(input.content, firstContentIndex);
    return {
      matched: true,
      score,
      snippet: collapsedSnippet(input.content, firstContentIndex, firstContentLength),
      snippetOffset: firstContentIndex,
      snippetLength: firstContentLength,
      line,
      column,
      matchLength: firstContentLength,
      contentHits,
      titleHits,
      pathHits,
    };
  }

  // Метаданные (заголовок/путь) без совпадения в содержимом.
  const location = `${input.title} — ${input.path}`;
  return {
    matched: true,
    score,
    snippet: location.slice(0, MAX_SNIPPET_CHARS),
    snippetOffset: -1,
    snippetLength: 0,
    contentHits: 0,
    titleHits,
    pathHits,
  };
}

/** Подходит ли фраза (для UI-подсветки не используется; отдельная проверка). */
export function containsAllPhrases(text: string, phrases: readonly string[]): boolean {
  if (phrases.length === 0) return true;
  const normalized = normalizeSearchText(text);
  return phrases.every((phrase) => normalized.includes(phrase));
}
