/**
 * Ширина панели ассистента (vasyavig 20261222_412): границы и персист.
 * Вынесено из Layout.tsx, чтобы клампинг и восстановление покрывались юнит-тестами.
 */

export const ASSISTANT_WIDTH_STORAGE_KEY = "vasyavig.assistantWidth";
export const DEFAULT_ASSISTANT_WIDTH = 340;
export const MIN_ASSISTANT_WIDTH = 260;
export const MAX_ASSISTANT_WIDTH = 720;
/** Минимальная ширина основной области: за этим порогом панель ассистента не растёт. */
export const MIN_MAIN_WIDTH = 360;
/** Ширины двух вертикальных разделителей layout (sidebar|main и main|assistant). */
export const LAYOUT_DIVIDER_WIDTH = 5;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Верхняя граница ширины панели ассистента при текущем окне и ширине сайдбара:
 * `min(MAX, window - sidebar - два разделителя - MIN_MAIN)`, но не меньше MIN.
 */
export function maxAssistantWidth(windowWidth: number, sidebarWidth: number): number {
  const byWindow = windowWidth - sidebarWidth - LAYOUT_DIVIDER_WIDTH * 2 - MIN_MAIN_WIDTH;
  if (!Number.isFinite(byWindow)) return MAX_ASSISTANT_WIDTH;
  return clampNumber(byWindow, MIN_ASSISTANT_WIDTH, MAX_ASSISTANT_WIDTH);
}

/** Привести ширину панели к [MIN, min(MAX, maxWidth)]; нечисловое — дефолт. */
export function clampAssistantWidth(value: number, maxWidth = MAX_ASSISTANT_WIDTH): number {
  if (!Number.isFinite(value)) return DEFAULT_ASSISTANT_WIDTH;
  const upper = clampNumber(maxWidth, MIN_ASSISTANT_WIDTH, MAX_ASSISTANT_WIDTH);
  return Math.round(clampNumber(value, MIN_ASSISTANT_WIDTH, upper));
}

/** Восстановить ширину из localStorage (с клампингом); при ошибке — дефолт. */
export function loadAssistantWidth(): number {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_ASSISTANT_WIDTH;
    const raw = localStorage.getItem(ASSISTANT_WIDTH_STORAGE_KEY);
    if (raw === null) return DEFAULT_ASSISTANT_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_ASSISTANT_WIDTH;
    return clampAssistantWidth(parsed);
  } catch {
    return DEFAULT_ASSISTANT_WIDTH;
  }
}

/** Сохранить ширину панели в localStorage; ошибки хранилища не роняют UI. */
export function saveAssistantWidth(width: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(ASSISTANT_WIDTH_STORAGE_KEY, String(Math.round(width)));
  } catch {
    // localStorage может быть переполнен/запрещён — не роняем UI
  }
}
