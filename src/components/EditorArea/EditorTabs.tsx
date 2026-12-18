import {useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import type {CSSProperties} from "react";
import {Button, Icon, Text} from "@gravity-ui/uikit";
import {GraphNode, PinFill, Xmark} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useEditorStore} from "../../store/editorStore";
import {useFileStore} from "../../store/fileStore";
import {useUiStore} from "../../store/uiStore";
import {useFileActions} from "../../hooks/useFileActions";
import {resolveRoot} from "../../lib/roots";
import {filterClosableTabPaths} from "../../lib/tabClose";
import type {RootColor} from "../../lib/rootColors";
import {HARNESS_ICON} from "../harnessIcon";

interface TabMenuState {
  x: number;
  y: number;
  path: string;
}

/**
 * Горизонтальные табы открытых файлов: точка ● у «грязных», крестик закрытия.
 * Фон вкладки — тинт цвета корня файла (вне корней — нейтральный серый),
 * активная вкладка — широкая рамка насыщенного цвета корня (спека folder-colors).
 * Цвет всегда производен от (путь → корень), в табах не хранится (design D2).
 * Файлы harness-репозитория помечены значком (план 20261027_005, D10).
 *
 * Вкладка «Граф» (план 20261028_001, Q1) — не файл, а панель в главной
 * области: своя вкладка в той же полосе, закрывается крестиком.
 */
export function EditorTabs() {
  const {t} = useTranslation();
  const tabs = useEditorStore((s) => s.tabs);
  const activePath = useEditorStore((s) => s.activePath);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const toggleTabPin = useEditorStore((s) => s.toggleTabPin);
  const roots = useFileStore((s) => s.roots);
  const graphTabOpen = useUiStore((s) => s.graphTabOpen);
  const mainPane = useUiStore((s) => s.mainPane);
  const openGraphTab = useUiStore((s) => s.openGraphTab);
  const closeGraphTab = useUiStore((s) => s.closeGraphTab);
  const {requestCloseTab} = useFileActions();
  const [menu, setMenu] = useState<TabMenuState | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<string, HTMLDivElement>());

  // VSV-REQ-00016: активная вкладка всегда остаётся в видимой области полосы
  // (при открытии файла, переключении вкладки, смене числа вкладок).
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const el = activePath ? tabRefs.current.get(activePath) : null;
    if (!strip || !el) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = el.getBoundingClientRect();
    const margin = 8;
    if (tabRect.left < stripRect.left + margin) {
      strip.scrollLeft += tabRect.left - (stripRect.left + margin);
    } else if (tabRect.right > stripRect.right - margin) {
      strip.scrollLeft += tabRect.right - (stripRect.right - margin);
    }
  }, [activePath, tabs.length, mainPane, graphTabOpen]);

  // Закрытие контекстного меню вкладки по клику вне и по Escape.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  /**
   * Закрыть набор вкладок (план 20261028_004, D2): чистые закрываются сразу,
   * первая dirty — через промпт; остальные dirty после подтверждения
   * (повторный вызов команды). Несколько промптов подряд не наслаиваем.
   */
  const closeMany = (targets: string[]) => {
    const editor = useEditorStore.getState();
    // VSV-REQ-00016: закреплённые вкладки массовым закрытием не затрагиваются
    const closable = filterClosableTabPaths(editor.tabs, targets);
    let firstDirtyAsked = false;
    for (const path of closable) {
      const tab = editor.tabs.find((t) => t.path === path);
      if (!tab) continue;
      if (tab.dirty && !firstDirtyAsked) {
        firstDirtyAsked = true;
        requestCloseTab(path);
      } else if (!tab.dirty) {
        editor.closeTab(path);
      }
    }
  };

  // производная коллекция — useMemo, не селектор (урок §3)
  const tabRoots = useMemo(() => {
    const map = new Map<string, {color: RootColor; harness: boolean}>();
    for (const tab of tabs) {
      const root = resolveRoot(tab.path, roots);
      map.set(tab.path, {color: root?.color ?? "neutral", harness: root?.harness ?? false});
    }
    return map;
  }, [tabs, roots]);

  if (tabs.length === 0 && !graphTabOpen) return null;

  return (
    <div className="editor-tabs" ref={stripRef}>
      {tabs.map((tab) => {
        const info = tabRoots.get(tab.path) ?? {color: "neutral" as RootColor, harness: false};
        const style = {
          "--tint": `var(--root-tint-${info.color})`,
          "--accent": `var(--root-accent-${info.color})`,
        } as CSSProperties;
        const isActive = mainPane === "doc" && tab.path === activePath;
        return (
          <div
            key={tab.path}
            ref={(el) => {
              if (el) tabRefs.current.set(tab.path, el);
              else tabRefs.current.delete(tab.path);
            }}
            className={`editor-tabs__tab${isActive ? " editor-tabs__tab--active" : ""}${tab.pinned ? " editor-tabs__tab--pinned" : ""}`}
            style={style}
            title={tab.path}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                requestCloseTab(tab.path);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({x: e.clientX, y: e.clientY, path: tab.path});
            }}
          >
            <button
              type="button"
              className={`editor-tabs__label${tab.preview ? " editor-tabs__label--preview" : ""}`}
              onClick={() => {
                setActiveTab(tab.path);
                useUiStore.getState().setMainPane("doc");
              }}
            >
              {tab.pinned && (
                <span
                  className="editor-tabs__pin"
                  title={t("tabs.pinned")}
                  aria-label={t("tabs.pinned")}
                >
                  <Icon data={PinFill} size={11} />
                </span>
              )}
              {info.harness && (
                <span className="editor-tabs__harness" aria-label={t("sidebar.harnessRepo")}>
                  <Icon data={HARNESS_ICON} size={12} />
                </span>
              )}
              <Text variant="body-1" ellipsis>
                {tab.name}
              </Text>
              {tab.diskStatus === "changed" && (
                <span
                  className="editor-tabs__disk-status editor-tabs__disk-status--changed"
                  title={t("diskSync.changedShort")}
                  aria-label={t("diskSync.changedShort")}
                >
                  ⟳
                </span>
              )}
              {tab.diskStatus === "missing" && (
                <span
                  className="editor-tabs__disk-status editor-tabs__disk-status--missing"
                  title={t("diskSync.missingShort")}
                  aria-label={t("diskSync.missingShort")}
                >
                  ⚠
                </span>
              )}
              {tab.dirty && <span className="editor-tabs__dirty">●</span>}
            </button>
            <Button
              view="flat"
              size="s"
              className="editor-tabs__close"
              onClick={() => requestCloseTab(tab.path)}
              title={t("tabs.close")}
            >
              <Icon data={Xmark} size={12} />
            </Button>
          </div>
        );
      })}
      {graphTabOpen && (
        <div
          className={`editor-tabs__tab editor-tabs__tab--graph${
            mainPane === "graph" ? " editor-tabs__tab--active" : ""
          }`}
          style={{"--accent": "var(--g-color-line-brand)"} as CSSProperties}
          title={t("harness.graph.tabTitle")}
        >
          <button type="button" className="editor-tabs__label" onClick={openGraphTab}>
            <span className="editor-tabs__harness" aria-label={t("harness.graph.tabTitle")}>
              <Icon data={GraphNode} size={12} />
            </span>
            <Text variant="body-1" ellipsis>
              {t("harness.graph.tab")}
            </Text>
          </button>
          <Button
            view="flat"
            size="s"
            className="editor-tabs__close"
            onClick={closeGraphTab}
            title={t("tabs.close")}
          >
            <Icon data={Xmark} size={12} />
          </Button>
        </div>
      )}
      {menu && (
        <div
          className="file-tree-context-menu"
          style={{left: menu.x, top: menu.y}}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="file-tree-context-menu__item"
            onClick={() => {
              setMenu(null);
              toggleTabPin(menu.path);
            }}
          >
            {tabs.find((t2) => t2.path === menu.path)?.pinned ? t("tabs.unpin") : t("tabs.pin")}
          </button>
          <button
            type="button"
            className="file-tree-context-menu__item"
            onClick={() => {
              setMenu(null);
              requestCloseTab(menu.path);
            }}
          >
            {t("tabs.close")}
          </button>
          <button
            type="button"
            className="file-tree-context-menu__item"
            disabled={tabs.length <= 1}
            onClick={() => {
              setMenu(null);
              closeMany(tabs.filter((t2) => t2.path !== menu.path).map((t2) => t2.path));
            }}
          >
            {t("tabs.closeOthers")}
          </button>
          <button
            type="button"
            className="file-tree-context-menu__item"
            disabled={tabs.findIndex((t2) => t2.path === menu.path) >= tabs.length - 1}
            onClick={() => {
              setMenu(null);
              const index = tabs.findIndex((t2) => t2.path === menu.path);
              closeMany(tabs.slice(index + 1).map((t2) => t2.path));
            }}
          >
            {t("tabs.closeRight")}
          </button>
          <button
            type="button"
            className="file-tree-context-menu__item"
            onClick={() => {
              setMenu(null);
              closeMany(tabs.map((t2) => t2.path));
            }}
          >
            {t("tabs.closeAll")}
          </button>
        </div>
      )}
    </div>
  );
}
