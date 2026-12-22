/**
 * Массовое закрытие вкладок (VSV-REQ-00016): закреплённые (`pinned`) вкладки
 * не закрываются командами «Закрыть другие / справа / все». Явное закрытие
 * (крестик, средний клик, «Закрыть» в меню) сюда не попадает и выполняется
 * как обычно.
 */

export interface TabPinInfo {
  path: string;
  pinned?: boolean;
}

/**
 * Отфильтровать целевой список массового закрытия: убрать закреплённые.
 * Порядок целей сохраняется; отсутствующие в `tabs` пути не добавляются.
 */
export function filterClosableTabPaths(
  tabs: readonly TabPinInfo[],
  targets: readonly string[],
): string[] {
  const pinned = new Set(tabs.filter((t) => t.pinned).map((t) => t.path));
  return targets.filter((path) => !pinned.has(path));
}
