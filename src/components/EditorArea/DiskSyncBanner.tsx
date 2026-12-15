import {Button} from "@gravity-ui/uikit";
import {useTranslation} from "react-i18next";
import {useEditorStore} from "../../store/editorStore";
import {useSaveActions} from "../../hooks/useSaveActions";

/**
 * Баннер внешних изменений активной вкладки (VSV-REQ-00012):
 * - changed: файл изменён на диске при несохранённых правках — выбор
 *   «Перечитать с диска» / «Оставить мои»;
 * - missing: файл удалён/переименован — правки остаются, доступно «Сохранить как».
 */
export function DiskSyncBanner() {
  const {t} = useTranslation();
  const activeTab = useEditorStore((s) => s.tabs.find((tab) => tab.path === s.activePath));
  const reloadTabFromDisk = useEditorStore((s) => s.reloadTabFromDisk);
  const keepTabVersion = useEditorStore((s) => s.keepTabVersion);
  const {saveActiveAs} = useSaveActions();

  if (!activeTab?.diskStatus) return null;

  if (activeTab.diskStatus === "changed") {
    return (
      <div className="disk-sync-banner disk-sync-banner--changed" role="status">
        <span className="disk-sync-banner__text">{t("diskSync.changed")}</span>
        <div className="disk-sync-banner__actions">
          <Button
            size="s"
            view="action"
            onClick={() => reloadTabFromDisk(activeTab.path)}
          >
            {t("diskSync.reload")}
          </Button>
          <Button size="s" view="flat" onClick={() => keepTabVersion(activeTab.path)}>
            {t("diskSync.keepMine")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="disk-sync-banner disk-sync-banner--missing" role="alert">
      <span className="disk-sync-banner__text">{t("diskSync.missing")}</span>
      <div className="disk-sync-banner__actions">
        <Button size="s" view="flat" onClick={() => void saveActiveAs()}>
          {t("diskSync.saveAs")}
        </Button>
      </div>
    </div>
  );
}
