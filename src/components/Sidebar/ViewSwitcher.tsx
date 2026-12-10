import {Button, Icon, Tooltip} from "@gravity-ui/uikit";
import {BookOpen, Files, ListTimeline} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useUiStore, type TreeView} from "../../store/uiStore";
import "./ViewSwitcher.css";

const VIEWS: {view: TreeView; icon: typeof Files; labelKey: string}[] = [
  {view: "files", icon: Files, labelKey: "chrono.viewFiles"},
  {view: "chrono", icon: ListTimeline, labelKey: "chrono.viewChrono"},
  {view: "docs", icon: BookOpen, labelKey: "chrono.viewDocs"},
];

/**
 * Сегмент из трёх кнопок под строкой пути harness-корня (VSV-REQ-00001, R1):
 * файлы / хронограф / «только docs». «Docs» зарезервирована и неактивна (R9);
 * хронограф — вид внутри режима tree, а не четвёртый `SidebarMode`.
 */
export function ViewSwitcher() {
  const {t} = useTranslation();
  const treeView = useUiStore((s) => s.treeView);
  const setTreeView = useUiStore((s) => s.setTreeView);

  return (
    <div className="view-switcher" role="group" aria-label={t("chrono.switcher")}>
      {VIEWS.map(({view, icon, labelKey}) => {
        const label = t(labelKey);
        const button = (
          <Button
            view={treeView === view ? "normal" : "flat"}
            size="s"
            disabled={view === "docs"}
            aria-pressed={treeView === view}
            aria-label={label}
            onClick={() => setTreeView(view)}
          >
            <Icon data={icon} size={14} />
          </Button>
        );
        // у disabled-кнопки Tooltip не срабатывает — оборачиваем в span
        return view === "docs" ? (
          <Tooltip key={view} content={t("chrono.docsSoon")}>
            <span className="view-switcher__soon">{button}</span>
          </Tooltip>
        ) : (
          <Tooltip key={view} content={label}>
            {button}
          </Tooltip>
        );
      })}
    </div>
  );
}
