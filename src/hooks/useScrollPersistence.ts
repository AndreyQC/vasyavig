import {useEffect, type DependencyList} from "react";
import {
  getScrollPosition,
  saveScrollPosition,
  type ScrollPanel,
} from "../lib/scrollPositions";

const MAX_ATTACH_ATTEMPTS = 10;

/**
 * Сохранение/восстановление позиции прокрутки панели вкладки (VSV-REQ-00011).
 * Скроллер может появиться не сразу (внутренний ререндер Gravity при смене
 * режима) — до MAX_ATTACH_ATTEMPTS кадров ждём его через rAF. Позиция пишется
 * в сессионную карту по scroll-событию (без React-состояния и ререндеров) и
 * восстанавливается при монтировании/возврате на панель.
 */
export function useScrollPersistence(
  path: string,
  panel: ScrollPanel,
  getElement: () => HTMLElement | null,
  deps: DependencyList,
): void {
  useEffect(() => {
    let cancelled = false;
    let element: HTMLElement | null = null;
    let onScroll: (() => void) | null = null;
    let frame = 0;
    let attempts = 0;

    const attach = () => {
      if (cancelled) return;
      const next = getElement();
      if (!next) {
        if (attempts++ < MAX_ATTACH_ATTEMPTS) {
          frame = requestAnimationFrame(attach);
        }
        return;
      }
      element = next;
      const saved = getScrollPosition(path, panel);
      if (saved) {
        element.scrollTop = saved.top;
        element.scrollLeft = saved.left;
        // повтор после отрисовки контента/лейаута (rAF может сработать до paint)
        frame = requestAnimationFrame(() => {
          if (cancelled || !element) return;
          element.scrollTop = saved.top;
          element.scrollLeft = saved.left;
        });
      }
      onScroll = () => {
        if (!element) return;
        saveScrollPosition(path, panel, {
          top: element.scrollTop,
          left: element.scrollLeft,
        });
      };
      element.addEventListener("scroll", onScroll, {passive: true});
    };

    frame = requestAnimationFrame(attach);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (element && element.isConnected && onScroll) {
        saveScrollPosition(path, panel, {
          top: element.scrollTop,
          left: element.scrollLeft,
        });
      }
      if (element && onScroll) element.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
