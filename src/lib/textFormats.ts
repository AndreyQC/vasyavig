import {DEFAULT_TEXT_EXTENSIONS, DEFAULT_TEXT_NAMES} from "./constants";

/**
 * Эффективный набор текстовых форматов (VSV-REQ-00013):
 * встроенный дефолт ∪ дополнения из `app.files.text` текущего конфига.
 *
 * Модуль намеренно без зависимостей от config/store: `getFileKind` синхронный
 * и используется в дереве, quick open и диалогах. Конфиг-стор вызывает
 * `setTextFormatOverrides` при загрузке/обновлении/сбросе конфига.
 */
export interface TextFormatOverrides {
  extensions?: readonly string[];
  names?: readonly string[];
}

export function normalizeTextExtension(value: string): string {
  return value.trim().toLowerCase().replace(/^\.+/, "");
}

export function normalizeTextName(value: string): string {
  return value.trim().toLowerCase();
}

/** Нормализует список из конфига: trim/lower, без пустых, без дублей (порядок сохраняется). */
export function normalizeTextExtensions(values: readonly string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values ?? []) {
    if (typeof raw !== "string") continue;
    const value = normalizeTextExtension(raw);
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

export function normalizeTextNames(values: readonly string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values ?? []) {
    if (typeof raw !== "string") continue;
    const value = normalizeTextName(raw);
    if (value === "" || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

let effectiveExtensions: string[] = normalizeTextExtensions(DEFAULT_TEXT_EXTENSIONS);
let effectiveNames: string[] = normalizeTextNames(DEFAULT_TEXT_NAMES);
let extensionSet = new Set<string>(effectiveExtensions);
let nameSet = new Set<string>(effectiveNames);

/** Устанавливает дополнения из конфига; `null`/пусто — только встроенный дефолт. */
export function setTextFormatOverrides(overrides: TextFormatOverrides | null | undefined): void {
  const extrasExt = normalizeTextExtensions(overrides?.extensions);
  const extrasNames = normalizeTextNames(overrides?.names);
  const mergedExt = new Set<string>([...DEFAULT_TEXT_EXTENSIONS, ...extrasExt]);
  const mergedNames = new Set<string>([...DEFAULT_TEXT_NAMES, ...extrasNames]);
  effectiveExtensions = Array.from(mergedExt);
  effectiveNames = Array.from(mergedNames);
  extensionSet = mergedExt;
  nameSet = mergedNames;
}

export function resetTextFormatOverrides(): void {
  setTextFormatOverrides(null);
}

/** Эффективный список расширений (дефолт ∪ конфиг) — для фильтра Ctrl+O. */
export function getEffectiveTextExtensions(): string[] {
  return [...effectiveExtensions];
}

/** Эффективный список точных имён (дефолт ∪ конфиг). */
export function getEffectiveTextNames(): string[] {
  return [...effectiveNames];
}

export function isSupportedTextExtension(ext: string): boolean {
  return ext !== "" && extensionSet.has(ext.toLowerCase());
}

export function isSupportedTextName(name: string): boolean {
  return nameSet.has(normalizeTextName(name));
}
