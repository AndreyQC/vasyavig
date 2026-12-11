import {useEffect, useMemo, useRef, useState} from "react";
import {Icon, Loader, Text} from "@gravity-ui/uikit";
import {ChevronDown, ChevronRight, FileText} from "@gravity-ui/icons";
import {useTranslation} from "react-i18next";
import {useFileStore} from "../../store/fileStore";
import {useUiStore} from "../../store/uiStore";
import {useChronoData} from "../../hooks/useChronoData";
import {normalizePath} from "../../lib/roots";
import {normalizeJoin} from "../../lib/utils";
import {
  monthKey,
  type ChronoDocType,
  type ChronoFile,
  type ChronoSegment,
} from "../../lib/chronoTree";
import "./ChronoTree.css";

interface Props {
  repoRoot: string;
}

interface MonthGroup {
  /** `YYYY-MM`. */
  month: string;
  /** Сегменты месяца в порядке «новые сверху»; пропуск относится к месяцу `beforeDate`. */
  segments: ChronoSegment[];
}

function utcDate(date: string): Date | null {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

/** `YYYY-MM-DD` по локальным часам — для подсветки «сегодня». */
function localTodayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatMonthParts(month: string, locale: string): {month: string; year: string} {
  const value = utcDate(`${month}-01`);
  if (!value) return {month, year: ""};
  const long = new Intl.DateTimeFormat(locale, {month: "long", timeZone: "UTC"}).format(value);
  const year = new Intl.DateTimeFormat(locale, {year: "numeric", timeZone: "UTC"}).format(value);
  return {month: long.charAt(0).toUpperCase() + long.slice(1), year};
}

function formatWeekday(date: string, locale: string): string {
  const value = utcDate(date);
  if (!value) return "";
  return new Intl.DateTimeFormat(locale, {weekday: "short", timeZone: "UTC"}).format(value);
}

/** Сгруппировать плоские сегменты в месяцы; разрыв уходит в месяц более старой даты. */
function groupByMonth(segments: readonly ChronoSegment[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const segment of segments) {
    const date = segment.kind === "day" ? segment.day.date : segment.gap.beforeDate;
    const month = monthKey(date);
    const last = groups[groups.length - 1];
    if (last && last.month === month) {
      last.segments.push(segment);
    } else {
      groups.push({month, segments: [segment]});
    }
  }
  return groups;
}

/**
 * Хронограф («дерево дат», VSV-REQ-00002…00006, план R6): бусины активных
 * дат (новые сверху), крупные липкие ярлыки месяцев, плейсхолдеры больших
 * пропусков, аккордеон «дата → тип → файл», автоскролл к самой новой дате.
 * Клик по файлу открывает его тем же путём, что дерево (`fileStore.openFile`).
 *
 * Месяцы: текущий (самый новый в данных) раскрыт, прошедшие свёрнуты в
 * карточку с шевроном и раскрываются по клику; сегодняшний день подсвечен.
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
  const [monthOverrides, setMonthOverrides] = useState<Record<string, boolean>>({});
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

  const isMonthExpanded = (month: string) => monthOverrides[month] ?? month === newestMonth;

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

  const toggleMonth = (month: string) => {
    const next = !isMonthExpanded(month);
    setMonthOverrides((prev) => ({...prev, [month]: next}));
    // сворачиваем месяц — прячем раскрытую дату, чтобы она не осталась «в воздухе»
    if (!next && expandedDate?.startsWith(month)) setChronoExpandedDate(null);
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
        const isMonthOpen = isMonthExpanded(group.month);
        const {month, year} = formatMonthParts(group.month, locale);
        return (
          <section
            className={`chrono-tree__month-section${isMonthOpen ? "" : " chrono-tree__month-section--collapsed"}`}
            key={group.month}
          >
            <button
              type="button"
              className="chrono-tree__month"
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
                  const isDateOpen = expandedDate === day.date;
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
                        onClick={() => setChronoExpandedDate(isDateOpen ? null : day.date)}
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
                              const typeOpen = openType === typeGroup.type;
                              return (
                                <div className="chrono-tree__type" key={typeGroup.type}>
                                  <button
                                    type="button"
                                    className={`chrono-tree__type-button${typeOpen ? " chrono-tree__type-button--open" : ""}`}
                                    aria-expanded={typeOpen}
                                    onClick={() => setOpenType(typeOpen ? null : typeGroup.type)}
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
