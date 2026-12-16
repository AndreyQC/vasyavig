/**
 * Сессионное хранилище позиций прокрутки открытых вкладок (VSV-REQ-00011).
 * Живёт только в памяти процесса: закрытие вкладки/перезапуск сбрасывают
 * позиции. Ключ — канонический путь вкладки (слеши/регистр, как в openTab
 * D-15), внутри — независимые позиции по панелям.
 */
export type ScrollPanel = "wysiwyg" | "markup" | "split-editor" | "split-preview" | "monaco";

export interface ScrollPosition {
  top: number;
  left: number;
}

const positions = new Map<string, Map<ScrollPanel, ScrollPosition>>();

function canonicalPath(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

function clamp(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function saveScrollPosition(
  path: string,
  panel: ScrollPanel,
  position: ScrollPosition,
): void {
  const key = canonicalPath(path);
  let entry = positions.get(key);
  if (!entry) {
    entry = new Map();
    positions.set(key, entry);
  }
  entry.set(panel, {top: clamp(position.top), left: clamp(position.left)});
}

export function getScrollPosition(path: string, panel: ScrollPanel): ScrollPosition | null {
  const position = positions.get(canonicalPath(path))?.get(panel);
  return position ? {...position} : null;
}

export function clearScrollPositions(path: string): void {
  positions.delete(canonicalPath(path));
}

export function clearAllScrollPositions(): void {
  positions.clear();
}

/** Перенос позиций вкладки при «Сохранить как» или переименовании пути. */
export function moveScrollPositions(oldPath: string, newPath: string): void {
  const from = canonicalPath(oldPath);
  const to = canonicalPath(newPath);
  if (from === to) return;
  const entry = positions.get(from);
  if (!entry) return;
  positions.delete(from);
  const existing = positions.get(to);
  if (existing) {
    for (const [panel, position] of entry) existing.set(panel, position);
  } else {
    positions.set(to, entry);
  }
}
