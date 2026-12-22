import {useCallback, useEffect, useRef, useState} from "react";
import {
  clampAssistantWidth,
  loadAssistantWidth,
  maxAssistantWidth,
  saveAssistantWidth,
} from "../lib/assistantPanelWidth";
import "./Layout.css";

interface LayoutProps {
  sidebar: React.ReactNode;
  statusbar?: React.ReactNode;
  /** Панель ассистента справа; null/undefined — панель закрыта. */
  assistant?: React.ReactNode;
  children: React.ReactNode;
}

const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 600;
const DEFAULT_SIDEBAR_WIDTH = 260;
const LAYOUT_DIVIDER = 5;

/** Корневой layout: resizable sidebar + main area + optional assistant + status bar. */
export function Layout({sidebar, statusbar, assistant, children}: LayoutProps) {
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const widthRef = useRef(sidebarWidth);
  widthRef.current = sidebarWidth;
  const [assistantWidth, setAssistantWidth] = useState<number>(loadAssistantWidth);
  const assistantWidthRef = useRef(assistantWidth);
  assistantWidthRef.current = assistantWidth;
  const assistantOpen = assistant !== undefined && assistant !== null;

  /** Клампит ширину ассистента под текущее окно и ширину сайдбара. */
  const clampAssistantForWindow = useCallback(
    (value: number, sidebar = widthRef.current) => {
      const windowWidth = typeof window === "undefined" ? Number.POSITIVE_INFINITY : window.innerWidth;
      return clampAssistantWidth(value, maxAssistantWidth(windowWidth, sidebar));
    },
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      const next = clampAssistantForWindow(assistantWidthRef.current);
      if (next !== assistantWidthRef.current) {
        assistantWidthRef.current = next;
        setAssistantWidth(next);
        saveAssistantWidth(next);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampAssistantForWindow]);

  const columns = assistantOpen
    ? `${sidebarWidth}px ${LAYOUT_DIVIDER}px minmax(0, 1fr) ${LAYOUT_DIVIDER}px ${assistantWidth}px`
    : `${sidebarWidth}px ${LAYOUT_DIVIDER}px minmax(0, 1fr)`;

  const onDividerMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = widthRef.current;
      const onMouseMove = (ev: MouseEvent) => {
        const width = Math.min(
          Math.max(startWidth + (ev.clientX - startX), MIN_SIDEBAR_WIDTH),
          MAX_SIDEBAR_WIDTH,
        );
        widthRef.current = width;
        setSidebarWidth(width);
        const nextAssistant = clampAssistantForWindow(assistantWidthRef.current, width);
        if (nextAssistant !== assistantWidthRef.current) {
          assistantWidthRef.current = nextAssistant;
          setAssistantWidth(nextAssistant);
          saveAssistantWidth(nextAssistant);
        }
      };
      const onMouseUp = () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    },
    [clampAssistantForWindow],
  );

  const onAssistantDividerMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = assistantWidthRef.current;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.userSelect = "none";
      const onMouseMove = (ev: MouseEvent) => {
        // Драггер слева от панели: движение влево расширяет панель.
        const next = clampAssistantForWindow(startWidth + (startX - ev.clientX));
        if (next !== assistantWidthRef.current) {
          assistantWidthRef.current = next;
          setAssistantWidth(next);
        }
      };
      const onMouseUp = () => {
        document.body.style.userSelect = prevUserSelect;
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
        saveAssistantWidth(assistantWidthRef.current);
      };
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    },
    [clampAssistantForWindow],
  );

  return (
    <div
      className={assistantOpen ? "layout layout--assistant" : "layout"}
      style={{gridTemplateColumns: columns}}
    >
      <aside className="layout__sidebar">{sidebar}</aside>
      <div className="layout__divider" onMouseDown={onDividerMouseDown} />
      <main className="layout__main">{children}</main>
      {assistantOpen && (
        <>
          <div
            className="layout__assistant-divider"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize assistant panel"
            onMouseDown={onAssistantDividerMouseDown}
          />
          <aside className="layout__assistant">{assistant}</aside>
        </>
      )}
      <footer className="layout__statusbar">{statusbar}</footer>
    </div>
  );
}
