/**
 * Модель хронографа («дерево дат», VSV-REQ-00002…00005): чистая раскладка
 * harness-документов по датам и типам, без React и без файловой системы.
 *
 * Источник — структура `harness_docs/` (планы, задачи, чекпойнты). Пути на
 * входе — от корня репозитория с posix-разделителями (как в реестре
 * `documents.jsonl`): `harness_docs/harness_plans/2026-12-10.md` и т.п.
 *
 * Правила:
 * - дата плана — из имени файла `YYYY-MM-DD.md`;
 * - дата задачи — из каталога `harness_tasks/<YYYY-MM-DD>/`;
 * - дата чекпойнта — из 8-значного префикса имени `YYYYMMDD_<NNN>_…md`;
 * - каталог `archive` прозрачен: файлы попадают на свою дату, узла нет;
 * - тип без файлов на дате не показывается; порядок типов фиксирован
 *   `plan → task → checkpoint`;
 * - даты — новые сверху; пропуск больше `COLLAPSE_THRESHOLD` дней даёт
 *   сегмент-плейсхолдер «N дн.» (VSV-REQ-00005).
 */

/**
 * Порядок подбусин типов (VSV-REQ-00003, VSV-REQ-00014):
 * plan → task → checkpoint → chat → email.
 */
export const CHRONO_TYPES = ["plan", "task", "checkpoint", "chat", "email"] as const;

export type ChronoDocType = (typeof CHRONO_TYPES)[number];

/**
 * Порог большого пропуска в днях (VSV-REQ-00005; как в прототипе
 * `chrono-graph`): если между соседними датами пропущено больше 5 дней,
 * рисуется плейсхолдер «N дн.» вместо длинной линии. Правка порога не меняет
 * логику — только это значение.
 */
export const COLLAPSE_THRESHOLD = 5;

/** Документы хронографа; пути от корня репозитория (posix). */
export interface ChronoSource {
  plans: string[];
  /** Файлы задач; дата берётся из каталога-предка. */
  tasks: string[];
  checkpoints: string[];
  /**
   * Каталоги задач (`harness_tasks/<дата>/`), содержимое которых ещё не
   * прочитано (ленивое чтение). Дают бусину даты до раскрытия; тип `task`
   * появляется, когда файлы каталога загружены.
   */
  taskDirs?: string[];
  /** Дайджесты чатов: `docs/13_communication/chats/<YYYY-MM-DD>.md` (VSV-REQ-00014). */
  chats?: string[];
  /** Дайджесты писем: `docs/13_communication/mails/<YYYY-MM-DD>.md` (VSV-REQ-00014). */
  emails?: string[];
}

export interface ChronoFile {
  /** Путь от корня репозитория (posix) — для `fileStore.openFile`. */
  path: string;
  name: string;
}

export interface ChronoTypeGroup {
  type: ChronoDocType;
  files: ChronoFile[];
}

/** Активная дата хронографа; `types` — только непустые типы. */
export interface ChronoDay {
  /** `YYYY-MM-DD`. */
  date: string;
  types: ChronoTypeGroup[];
}

export interface ChronoGap {
  /** Более новая дата до пропуска (в порядке «новые сверху» выше). */
  afterDate: string;
  /** Более старая дата после пропуска. */
  beforeDate: string;
  /** Число пропущенных дней без документов (разрыв минус один). */
  days: number;
}

export type ChronoSegment =
  | {kind: "day"; day: ChronoDay}
  | {kind: "gap"; gap: ChronoGap};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EIGHT_DIGIT_DATE_RE = /^(\d{4})(\d{2})(\d{2})_/;

/** Проверка календарной даты `YYYY-MM-DD` (без ролловера 31 февраля). */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  return isoToUtcMs(value) !== null;
}

function basename(path: string): string {
  return path.replace(/\\/g, "/").split("/").pop() ?? path;
}

function toPosix(path: string): string {
  return path.replace(/\\/g, "/");
}

function isoToUtcMs(value: string): number | null {
  if (!ISO_DATE_RE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/** Дата плана — из имени файла (`2026-12-10.md`), архив не мешает. */
export function planDateFromPath(path: string): string | null {
  const match = basename(path).match(/(\d{4}-\d{2}-\d{2})/);
  return match && isValidIsoDate(match[1]) ? match[1] : null;
}

/**
 * Дата задачи — из каталога `YYYY-MM-DD` (обычный или архивный путь).
 * Смотрим последний сегмент-дату: для файла это родительский каталог, для
 * каталога задачи — он сам. Служебные файлы (`TASK_CONVENTIONS.md`) даты не
 * дают.
 */
export function taskDateFromPath(path: string): string | null {
  const segments = toPosix(path).split("/").filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i--) {
    if (ISO_DATE_RE.test(segments[i]) && isValidIsoDate(segments[i])) {
      return segments[i];
    }
  }
  return null;
}

/** Дата чекпойнта — из 8-значного префикса имени (`20261210_485_…md`). */
export function checkpointDateFromPath(path: string): string | null {
  const match = basename(path).match(EIGHT_DIGIT_DATE_RE);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidIsoDate(iso) ? iso : null;
}

/**
 * Дата дайджеста коммуникаций — только из имени `<YYYY-MM-DD>.md`
 * (VSV-REQ-00014); прочие имена и невалидные даты не дают даты.
 */
export function digestDateFromPath(path: string): string | null {
  const match = basename(path).match(/^(\d{4}-\d{2}-\d{2})\.md$/i);
  if (!match) return null;
  return isValidIsoDate(match[1]) ? match[1] : null;
}

/** Дата документа по типу (или null, если имя/каталог не по шаблону). */
export function chronoDateFromPath(type: ChronoDocType, path: string): string | null {
  if (type === "plan") return planDateFromPath(path);
  if (type === "task") return taskDateFromPath(path);
  if (type === "checkpoint") return checkpointDateFromPath(path);
  return digestDateFromPath(path);
}

/** Число календарных дней между датами (later - earlier), UTC — без DST. */
export function daysBetweenIso(earlier: string, later: string): number | null {
  const a = isoToUtcMs(earlier);
  const b = isoToUtcMs(later);
  if (a == null || b == null) return null;
  return Math.round((b - a) / 86_400_000);
}

interface DayBucket {
  date: string;
  files: Record<ChronoDocType, Map<string, ChronoFile>>;
}

function emptyBucket(date: string): DayBucket {
  const files = {} as Record<ChronoDocType, Map<string, ChronoFile>>;
  for (const type of CHRONO_TYPES) {
    files[type] = new Map();
  }
  return {date, files};
}

function addFile(bucket: DayBucket, type: ChronoDocType, path: string): void {
  const normalized = toPosix(path);
  bucket.files[type].set(normalized, {path: normalized, name: basename(normalized)});
}

/**
 * Собрать дни хронографа: только даты с документами (или известными
 * каталогами задач), новые сверху, типы в фиксированном порядке.
 */
export function buildChronoTree(source: ChronoSource): ChronoDay[] {
  const buckets = new Map<string, DayBucket>();
  const ensure = (date: string): DayBucket => {
    let bucket = buckets.get(date);
    if (!bucket) {
      bucket = emptyBucket(date);
      buckets.set(date, bucket);
    }
    return bucket;
  };

  const add = (type: ChronoDocType, paths: readonly string[] | undefined) => {
    for (const path of paths ?? []) {
      const date = chronoDateFromPath(type, path);
      if (!date) continue;
      addFile(ensure(date), type, path);
    }
  };

  add("plan", source.plans);
  add("task", source.tasks);
  add("checkpoint", source.checkpoints);
  add("chat", source.chats);
  add("email", source.emails);

  // каталоги задач дают бусину даты, даже если файлы ещё не прочитаны
  for (const dir of source.taskDirs ?? []) {
    const date = taskDateFromPath(dir);
    if (date) ensure(date);
  }

  return [...buckets.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((bucket) => ({
      date: bucket.date,
      types: CHRONO_TYPES.map((type) => ({
        type,
        files: [...bucket.files[type].values()].sort((a, b) => a.path.localeCompare(b.path)),
      })).filter((group) => group.files.length > 0),
    }));
}

/**
 * Разложить дни в сегменты с плейсхолдерами больших пропусков. `days` —
 * в порядке «новые сверху». Пропуск считается между новее (afterDate) и
 * старее (beforeDate); `days` = разрыв минус один.
 */
export function buildChronoSegments(days: readonly ChronoDay[]): ChronoSegment[] {
  const segments: ChronoSegment[] = [];
  for (let i = 0; i < days.length; i++) {
    segments.push({kind: "day", day: days[i]});
    const next = days[i + 1];
    if (!next) continue;
    const diff = daysBetweenIso(next.date, days[i].date);
    if (diff == null) continue;
    const missed = diff - 1;
    if (missed > COLLAPSE_THRESHOLD) {
      segments.push({
        kind: "gap",
        gap: {afterDate: days[i].date, beforeDate: next.date, days: missed},
      });
    }
  }
  return segments;
}

/** Ключ месяца `YYYY-MM` для липкого заголовка. */
export function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** Месяц хронографа: сегменты в порядке «новые сверху» (VSV-REQ-00008). */
export interface ChronoMonth {
  /** `YYYY-MM`. */
  month: string;
  /** Сегменты месяца; пропуск относится к месяцу `beforeDate`. */
  segments: ChronoSegment[];
}

/**
 * Сгруппировать плоские сегменты в месяцы. Группы идут в исходном порядке
 * (новые сверху); сегмент-пропуск попадает в месяц более старой даты
 * (`beforeDate`), то есть в тот месяц, где он визуально и находится.
 */
export function groupByMonth(segments: readonly ChronoSegment[]): ChronoMonth[] {
  const groups: ChronoMonth[] = [];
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
 * `YYYY-MM-DD` по локальным часам машины (VSV-REQ-00009): «сегодня» не
 * зависит от UTC-смещения и совпадает с календарём пользователя.
 * `now` — для тестов; по умолчанию текущий момент.
 */
export function localTodayIso(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Название месяца (с заглавной буквы) и год по локали приложения для
 * липкого ярлыка (VSV-REQ-00002 v3). Невалидный ключ возвращается как есть.
 */
export function formatMonthParts(
  month: string,
  locale: string,
): {month: string; year: string} {
  const ms = isoToUtcMs(`${month}-01`);
  if (ms == null) return {month, year: ""};
  const value = new Date(ms);
  const long = new Intl.DateTimeFormat(locale, {month: "long", timeZone: "UTC"}).format(value);
  const year = new Intl.DateTimeFormat(locale, {year: "numeric", timeZone: "UTC"}).format(value);
  return {month: long.charAt(0).toUpperCase() + long.slice(1), year};
}

/** Дата `YYYY-MM-DD` принадлежит месяцу `YYYY-MM`. */
export function isDateInMonth(date: string, month: string): boolean {
  return date.slice(0, 7) === month;
}

/**
 * Раскрыт ли месяц: явное переключение пользователя приоритетнее; по
 * умолчанию раскрыт только самый новый месяц в данных (VSV-REQ-00008).
 */
export function isMonthExpanded(
  month: string,
  newestMonth: string | null,
  overrides: Readonly<Record<string, boolean>>,
): boolean {
  return overrides[month] ?? month === newestMonth;
}

/** Сеансовое состояние месяцев и раскрытых дат (VSV-REQ-00008/00015). */
export interface ChronoMonthState {
  overrides: Record<string, boolean>;
  /** Раскрытые даты (`YYYY-MM-DD`); одновременно может быть раскрыто несколько. */
  expandedDates: string[];
}

/**
 * Переключить раскрытие одной даты (VSV-REQ-00015): несколько дат могут быть
 * раскрыты одновременно, повторный клик сворачивает только эту дату.
 */
export function toggleChronoDate(
  expandedDates: readonly string[],
  date: string,
): string[] {
  return expandedDates.includes(date)
    ? expandedDates.filter((d) => d !== date)
    : [...expandedDates, date];
}

/** Убрать из раскрытых все даты указанного месяца (кнопка «Свернуть все дни»). */
export function collapseChronoDaysInMonth(
  expandedDates: readonly string[],
  month: string,
): string[] {
  return expandedDates.filter((date) => !isDateInMonth(date, month));
}

/**
 * Клик по карточке месяца: переключает раскрытие; свёртка месяца закрывает
 * все раскрытые даты внутри него, чтобы состояние не оставалось «в воздухе»
 * (VSV-REQ-00008/00015). Раскрытые даты других месяцев не затрагиваются.
 */
export function toggleChronoMonthState(
  state: ChronoMonthState,
  month: string,
  newestMonth: string | null,
): ChronoMonthState {
  const expanded = isMonthExpanded(month, newestMonth, state.overrides);
  const overrides = {...state.overrides, [month]: !expanded};
  // месяц был раскрыт и теперь сворачивается — закрываем все даты внутри него
  const expandedDates = expanded
    ? collapseChronoDaysInMonth(state.expandedDates, month)
    : [...state.expandedDates];
  return {overrides, expandedDates};
}
