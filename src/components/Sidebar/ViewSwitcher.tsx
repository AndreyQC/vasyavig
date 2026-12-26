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

interface Props {
  repoRoot: string;
}

/**
 * Сегмент кнопок под строкой пути harness-корня (VSV-REQ-00001, R1):
 * файлы / хронограф / «только docs». Вид независим для каждого корня
 * (v4: `treeViews[repoRoot]`, по умолчанию `files`). «Docs» зарезервирована
 * и неактивна (R9); хронограф — вид внутри режима tree, а не четвёртый
 * `SidebarMode`. Список `VIEWS` расширяемый под будущие кнопки (задачи,
 * документация — VSV-REQ-00024).
 */
export function ViewSwitcher({repoRoot}: Props) {
  const {t} = useTranslation();
  const treeView = useUiStore((s) => s.treeViews[repoRoot] ?? "files");
  const setTreeView = useUiStore((s) => s.setTreeView);

  return (
    <div className="view-switcher" role="group" aria-label={t("chrono.switcher")}>
      {VIEWS.map(({view, icon, labelKey}) => {
        const label = t(labelKey);
        const active = treeView === view;
        const button = (
          <Button
            className={`view-switcher__button${active ? " view-switcher__button--active" : ""}`}
            view={active ? "normal" : "flat"}
            size="s"
            disabled={view === "docs"}
            aria-pressed={active}
            aria-label={label}
            onClick={() => setTreeView(repoRoot, view)}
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
