import {canonicalFsPath} from "./tabDiskSync";

/**
 * Реестр «перейти к совпадению» для редакторов (VSV-REQ-00020): текстовые/
 * Monaco-вкладки регистрируют обработчик; Markdown (WYSIWYG) обработчика не
 * имеет — UI показывает уведомление о недоступности позиционирования.
 */

export interface RevealTarget {
  line?: number;
  column?: number;
  matchLength?: number;
  query?: string;
}

export type RevealHandler = (target: RevealTarget) => boolean;

const handlers = new Map<string, RevealHandler>();

export function registerRevealHandler(path: string, handler: RevealHandler): void {
  handlers.set(canonicalFsPath(path), handler);
}

export function unregisterRevealHandler(path: string, handler?: RevealHandler): void {
  const key = canonicalFsPath(path);
  if (handler && handlers.get(key) !== handler) return;
  handlers.delete(key);
}

export function hasRevealHandler(path: string): boolean {
  return handlers.has(canonicalFsPath(path));
}

/** Прокрутить/выделить совпадение в зарегистрированном редакторе. */
export function revealInEditor(path: string, target: RevealTarget): boolean {
  const handler = handlers.get(canonicalFsPath(path));
  if (!handler) return false;
  try {
    return handler(target);
  } catch {
    return false;
  }
}
