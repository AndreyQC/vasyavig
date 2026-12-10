import {useEffect, useMemo, useRef, useState} from "react";
import {Icon, Loader, Text} from "@gravity-ui/uikit";
import {ChevronDown, ChevronRight, FileText} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useFileStore} from "../../store/fileStore";
import {useUiStore} from "../../store/uiStore";
import {useChronoData} from "../../hooks/useChronoData";
import {normalizePath} from "../../lib/roots";
import {normalizeJoin} from "../../lib/utils";
import {monthKey, type ChronoDocType, type ChronoFile} from "../../lib/chronoTree";
import "./ChronoTree.css";

interface Props {
  repoRoot: string;
}

function utcDate(date: string): Date | null {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

function formatMonth(date: string, locale: string): string {
  const value = utcDate(date);
  if (!value) return date.slice(0, 7);
  return new Intl.DateTimeFormat(locale, {month: "long", year: "numeric", timeZone: "UTC"}).format(value);
}

function formatWeekday(date: string, locale: string): string {
  const value = utcDate(date);
  if (!value) return "";
  return new Intl.DateTimeFormat(locale, {weekday: "short", timeZone: "UTC"}).format(value);
}

/**
 * Хронограф («дерево дат», VSV-REQ-00002…00006, план R6): бусины активных
 * дат (новые сверху), липкие заголовки месяцев, плейсхолдеры больших
 * пропусков, аккордеон «дата → тип → файл», автоскролл к самой новой дате.
 * Клик по файлу открывает его тем же путём, что дерево (`fileStore.openFile`).
 */
export function ChronoTree({repoRoot}: Props) {
  const {t, i18n} = useTranslation();
  const tree = useFileStore((s) => s.trees[repoRoot]);
  const openFile = useFileStore((s) => s.openFile);
  const activeFilePath = useFileStore((s) => s.activeFilePath);
  const expandedDate = useUiStore((s) => s.chronoExpandedDate);
  const setChronoExpandedDate = useUiStore((s) => s.setChronoExpandedDate);
  const {segments, loading, error, requestDate} = useChronoData(repoRoot, tree);
  const [openType, setOpenType] = useState<ChronoDocType | null>(null);
  const newestRef = useRef<HTMLDivElement>(null);
  const didAutoScroll = useRef(false);

  const locale = i18n.language || "ru";

  const newestDate = useMemo(() => {
    const first = segments[0];
    return first?.kind === "day" ? first.day.date : null;
  }, [segments]);

  // аккордеон дат: при смене даты тип-«гармошка» закрывается
  useEffect(() => {
    setOpenType(null);
  }, [expandedDate]);

  // R5: раскрытие не запоминается между сессиями и закрывается при смене
  // корня/вида (компонент монтируется заново)
  useEffect(() => {
    setChronoExpandedDate(null);
  }, [setChronoExpandedDate]);

  // ленивая догрузка файлов задач раскрытой даты
  useEffect(() => {
    if (expandedDate) requestDate(expandedDate);
  }, [expandedDate, requestDate]);

  // автоскролл к последней (самой новой) активной дате — один раз на монтирование
  useEffect(() => {
    if (didAutoScroll.current || newestDate == null) return;
    didAutoScroll.current = true;
    newestRef.current?.scrollIntoView?.({block: "start"});
  }, [newestDate]);

  const handleFile = (file: ChronoFile) => {
    void openFile(normalizeJoin(repoRoot, file.path));
  };

  if (loading && segments.length === 0) {
    return (
      <div className="chrono-tree__status">
        <Loader size="s" />
        <Text variant="caption-2" color="secondary">
          {t("chrono.loading")}
        </Text>
      </div>
    );
  }

  if (error) {
    return (
      <Text variant="caption-2" color="danger" className="chrono-tree__status">
        {t("chrono.error")}
      </Text>
    );
  }

  if (segments.length === 0) {
    return (
      <Text variant="caption-2" color="secondary" className="chrono-tree__status">
        {t("chrono.empty")}
      </Text>
    );
  }

  let lastMonth = "";

  return (
    <div className="chrono-tree">
      {segments.map((segment) => {
        if (segment.kind === "gap") {
          return (
            <div className="chrono-tree__gap" key={`gap-${segment.gap.afterDate}`}>
              <span className="chrono-tree__gap-dot" />
              <span className="chrono-tree__gap-line" />
              <span className="chrono-tree__gap-dot" />
              <Text variant="caption-2" color="secondary" className="chrono-tree__gap-label">
                {t("chrono.gapDays", {count: segment.gap.days})}
              </Text>
            </div>
          );
        }

        const {day} = segment;
        const month = monthKey(day.date);
        const showMonth = month !== lastMonth;
        lastMonth = month;
        const isExpanded = expandedDate === day.date;

        return (
          <div className="chrono-tree__day-block" key={day.date}>
            {showMonth && (
              <div className="chrono-tree__month">
                <Text variant="caption-2" color="secondary" className="chrono-tree__month-label">
                  {formatMonth(day.date, locale)}
                </Text>
              </div>
            )}
            <div
              className="chrono-tree__day"
              ref={day.date === newestDate ? newestRef : undefined}
            >
              <span className="chrono-tree__dot" />
              <button
                type="button"
                className={`chrono-tree__bead${isExpanded ? " chrono-tree__bead--expanded" : ""}`}
                aria-expanded={isExpanded}
                title={day.date}
                onClick={() => setChronoExpandedDate(isExpanded ? null : day.date)}
              >
                <span className="chrono-tree__date">{day.date}</span>
                <span className="chrono-tree__weekday">{formatWeekday(day.date, locale)}</span>
                <Icon
                  data={isExpanded ? ChevronDown : ChevronRight}
                  size={12}
                  className="chrono-tree__chevron"
                />
              </button>

              {isExpanded && (
                <div className="chrono-tree__types">
                  {day.types.length === 0 ? (
                    <Text variant="caption-2" color="secondary">
                      {t("chrono.emptyDay")}
                    </Text>
                  ) : (
                    day.types.map((group) => {
                      const typeOpen = openType === group.type;
                      return (
                        <div className="chrono-tree__type" key={group.type}>
                          <button
                            type="button"
                            className={`chrono-tree__type-button${typeOpen ? " chrono-tree__type-button--open" : ""}`}
                            aria-expanded={typeOpen}
                            onClick={() => setOpenType(typeOpen ? null : group.type)}
                          >
                            <span
                              className={`chrono-tree__type-dot chrono-tree__type-dot--${group.type}`}
                            />
                            <span className="chrono-tree__type-name">{t(`chrono.types.${group.type}`)}</span>
                            <span className="chrono-tree__count">{group.files.length}</span>
                            <Icon data={typeOpen ? ChevronDown : ChevronRight} size={12} />
                          </button>
                          {typeOpen && (
                            <ul className="chrono-tree__files">
                              {group.files.map((file) => {
                                const absolute = normalizeJoin(repoRoot, file.path);
                                const isActive = activeFilePath != null && normalizePath(activeFilePath) === normalizePath(absolute);
                                return (
                                  <li key={file.path}>
                                    <button
                                      type="button"
                                      className={`chrono-tree__file${isActive ? " chrono-tree__file--active" : ""}`}
                                      title={file.path}
                                      onClick={() => handleFile(file)}
                                    >
                                      <Icon data={FileText} size={13} className="chrono-tree__file-icon" />
                                      <Text variant="caption-2" ellipsis className="chrono-tree__file-name">
                                        {file.name}
                                      </Text>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
