import {useEffect, useMemo, useRef} from "react";
import {Icon, Loader, Text} from "@gravity-ui/uikit";
import {
  ChevronDown,
  ChevronRight,
  ChevronsCollapseVerticalToLine,
  FileText,
} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useFileStore} from "../../store/fileStore";
import {EMPTY_CHRONO_SESSION, useUiStore} from "../../store/uiStore";
import {useChronoData} from "../../hooks/useChronoData";
import {normalizePath} from "../../lib/roots";
import {normalizeJoin} from "../../lib/utils";
import {
  collapseChronoDaysInMonth,
  formatMonthParts,
  groupByMonth,
  isMonthExpanded,
  localTodayIso,
  toggleChronoDate,
  toggleChronoMonthState,
  type ChronoDocType,
  type ChronoFile,
} from "../../lib/chronoTree";
import "./ChronoTree.css";

interface Props {
  repoRoot: string;
}

function formatWeekday(date: string, locale: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return "";
  const value = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat(locale, {weekday: "short", timeZone: "UTC"}).format(value);
}

/**
 * Хронограф («дерево дат», VSV-REQ-00002…00006, план R6): бусины активных
 * дат (новые сверху), крупные липкие ярлыки месяцев, плейсхолдеры больших
 * пропусков, аккордеон «дата → тип → файл», автоскролл к самой новой дате.
 * Клик по файлу открывает его тем же путём, что дерево (`fileStore.openFile`).
 *
 * Раскрытых дат может быть несколько одновременно (VSV-REQ-00015); состояние
 * (даты, типы, месяцы) хранится в сессионном uiStore по корню и не сбрасывается
 * при переключении вида/перемонтировании, но не переживает перезапуск.
 *
 * Месяцы: текущий (самый новый в данных) раскрыт, прошедшие свёрнуты в
 * карточку с шевроном и раскрываются по клику; в заголовке месяца — кнопка
 * «Свернуть все дни» (только даты этого месяца); сегодняшний день подсвечен.
 */
export function ChronoTree({repoRoot}: Props) {
  const {t, i18n} = useTranslation();
  const tree = useFileStore((s) => s.trees[repoRoot]);
  const openFile = useFileStore((s) => s.openFile);
  const activeFilePath = useFileStore((s) => s.activeFilePath);
  const chronoSession = useUiStore((s) => s.chronoSession[repoRoot]) ?? EMPTY_CHRONO_SESSION;
  const setChronoSession = useUiStore((s) => s.setChronoSession);
  const {segments, loading, error, requestDate} = useChronoData(repoRoot, tree);
  const {expandedDates, openTypes, monthOverrides} = chronoSession;
  const expandedDateSet = useMemo(() => new Set(expandedDates), [expandedDates]);
  const newestRef = useRef<HTMLDivElement>(null);
  const didAutoScroll = useRef(false);

  const locale = i18n.language || "ru";
  const today = localTodayIso();

  const monthGroups = useMemo(() => groupByMonth(segments), [segments]);
  // текущий месяц = самый новый в данных; прошедшие месяцы — свёрнуты
  const newestMonth = monthGroups[0]?.month ?? null;

  const newestDate = useMemo(() => {
    const first = segments[0];
    return first?.kind === "day" ? first.day.date : null;
  }, [segments]);

  // ленивая догрузка файлов задач всех раскрытых дат
  useEffect(() => {
    for (const date of expandedDates) requestDate(date);
  }, [expandedDates, requestDate]);

  // автоскролл к последней (самой новой) активной дате — один раз на монтирование
  useEffect(() => {
    if (didAutoScroll.current || newestDate == null) return;
    didAutoScroll.current = true;
    newestRef.current?.scrollIntoView?.({block: "start"});
  }, [newestDate]);

  const handleFile = (file: ChronoFile) => {
    void openFile(normalizeJoin(repoRoot, file.path));
  };

  const toggleMonth = (month: string) => {
    setChronoSession(repoRoot, (state) => {
      const next = toggleChronoMonthState(
        {overrides: state.monthOverrides, expandedDates: state.expandedDates},
        month,
        newestMonth,
      );
      return {...state, monthOverrides: next.overrides, expandedDates: next.expandedDates};
    });
  };

  const collapseDaysInMonth = (month: string) => {
    setChronoSession(repoRoot, (state) => ({
      ...state,
      expandedDates: collapseChronoDaysInMonth(state.expandedDates, month),
    }));
  };

  const toggleDate = (date: string) => {
    setChronoSession(repoRoot, (state) => ({
      ...state,
      expandedDates: toggleChronoDate(state.expandedDates, date),
    }));
  };

  const toggleType = (date: string, type: ChronoDocType) => {
    setChronoSession(repoRoot, (state) => {
      const openTypesNext = {...state.openTypes};
      if (openTypesNext[date] === type) {
        delete openTypesNext[date];
      } else {
        openTypesNext[date] = type;
      }
      return {...state, openTypes: openTypesNext};
    });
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

  return (
    <div className="chrono-tree">
      {monthGroups.map((group) => {
        const isMonthOpen = isMonthExpanded(group.month, newestMonth, monthOverrides);
        const {month, year} = formatMonthParts(group.month, locale);
        const hasOpenDays = expandedDates.some((date) => date.startsWith(`${group.month}-`));
        return (
          <section
            className={`chrono-tree__month-section${isMonthOpen ? "" : " chrono-tree__month-section--collapsed"}`}
            key={group.month}
          >
            <div className="chrono-tree__month">
              <button
                type="button"
                className="chrono-tree__month-toggle"
                aria-expanded={isMonthOpen}
                title={t(isMonthOpen ? "chrono.collapseMonth" : "chrono.expandMonth", {month})}
                onClick={() => toggleMonth(group.month)}
              >
                <span className="chrono-tree__month-name">{month}</span>
                <span className="chrono-tree__month-year">{year}</span>
                <Icon
                  data={isMonthOpen ? ChevronDown : ChevronRight}
                  size={14}
                  className="chrono-tree__month-chevron"
                />
              </button>
              <button
                type="button"
                className="chrono-tree__month-collapse-days"
                title={t("chrono.collapseDays")}
                aria-label={t("chrono.collapseDays")}
                disabled={!hasOpenDays}
                onClick={() => collapseDaysInMonth(group.month)}
              >
                <Icon data={ChevronsCollapseVerticalToLine} size={14} />
              </button>
            </div>

            {isMonthOpen && (
              <div className="chrono-tree__month-body">
                {group.segments.map((segment) => {
                  if (segment.kind === "gap") {
                    return (
                      <div className="chrono-tree__gap" key={`gap-${segment.gap.afterDate}`}>
                        <span className="chrono-tree__gap-dot" />
                        <span className="chrono-tree__gap-line" />
                        <span className="chrono-tree__gap-dot" />
                        <Text
                          variant="caption-2"
                          color="secondary"
                          className="chrono-tree__gap-label"
                        >
                          {t("chrono.gapDays", {count: segment.gap.days})}
                        </Text>
                      </div>
                    );
                  }

                  const {day} = segment;
                  const isDateOpen = expandedDateSet.has(day.date);
                  const isToday = day.date === today;

                  return (
                    <div
                      className={`chrono-tree__day${isToday ? " chrono-tree__day--today" : ""}`}
                      key={day.date}
                      ref={day.date === newestDate ? newestRef : undefined}
                    >
                      <span className="chrono-tree__dot" />
                      <button
                        type="button"
                        className={`chrono-tree__bead${isDateOpen ? " chrono-tree__bead--expanded" : ""}${isToday ? " chrono-tree__bead--today" : ""}`}
                        aria-expanded={isDateOpen}
                        title={day.date}
                        onClick={() => toggleDate(day.date)}
                      >
                        <span className="chrono-tree__date">{day.date}</span>
                        {isToday ? (
                          <span className="chrono-tree__today-label">{t("chrono.today")}</span>
                        ) : (
                          <span className="chrono-tree__weekday">{formatWeekday(day.date, locale)}</span>
                        )}
                        <Icon
                          data={isDateOpen ? ChevronDown : ChevronRight}
                          size={12}
                          className="chrono-tree__chevron"
                        />
                      </button>

                      {isDateOpen && (
                        <div className="chrono-tree__types">
                          {day.types.length === 0 ? (
                            <Text variant="caption-2" color="secondary">
                              {t("chrono.emptyDay")}
                            </Text>
                          ) : (
                            day.types.map((typeGroup) => {
                              const typeOpen = openTypes[day.date] === typeGroup.type;
                              return (
                                <div className="chrono-tree__type" key={typeGroup.type}>
                                  <button
                                    type="button"
                                    className={`chrono-tree__type-button${typeOpen ? " chrono-tree__type-button--open" : ""}`}
                                    aria-expanded={typeOpen}
                                    onClick={() => toggleType(day.date, typeGroup.type)}
                                  >
                                    <span
                                      className={`chrono-tree__type-dot chrono-tree__type-dot--${typeGroup.type}`}
                                    />
                                    <span className="chrono-tree__type-name">
                                      {t(`chrono.types.${typeGroup.type}`)}
                                    </span>
                                    <span className="chrono-tree__count">{typeGroup.files.length}</span>
                                    <Icon data={typeOpen ? ChevronDown : ChevronRight} size={12} />
                                  </button>
                                  {typeOpen && (
                                    <ul className="chrono-tree__files">
                                      {typeGroup.files.map((file) => {
                                        const absolute = normalizeJoin(repoRoot, file.path);
                                        const isActive =
                                          activeFilePath != null &&
                                          normalizePath(activeFilePath) === normalizePath(absolute);
                                        return (
                                          <li key={file.path}>
                                            <button
                                              type="button"
                                              className={`chrono-tree__file${isActive ? " chrono-tree__file--active" : ""}`}
                                              title={file.path}
                                              onClick={() => handleFile(file)}
                                            >
                                              <Icon
                                                data={FileText}
                                                size={13}
                                                className="chrono-tree__file-icon"
                                              />
                                              <Text
                                                variant="caption-2"
                                                ellipsis
                                                className="chrono-tree__file-name"
                                              >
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
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
