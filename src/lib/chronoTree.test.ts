import {describe, expect, it} from "vitest";
import {
  buildChronoTree,
  buildChronoSegments,
  checkpointDateFromPath,
  collapseChronoDaysInMonth,
  COLLAPSE_THRESHOLD,
  CHRONO_TYPES,
  daysBetweenIso,
  digestDateFromPath,
  formatMonthParts,
  groupByMonth,
  isDateInMonth,
  isMonthExpanded,
  isValidIsoDate,
  localTodayIso,
  monthKey,
  planDateFromPath,
  taskDateFromPath,
  toggleChronoDate,
  toggleChronoMonthState,
  type ChronoDay,
  type ChronoSegment,
} from "./chronoTree";

const PLAN = "harness_docs/harness_plans/2026-12-10.md";
const PLAN_ARCHIVE = "harness_docs/harness_plans/archive/2026-11/2026-11-07.md";
const TASK = "harness_docs/harness_tasks/2026-12-10/20261210_001_plan.md";
const TASK_ARCHIVE =
  "harness_docs/harness_tasks/archive/2026-11/2026-11-04/20261104_001_task.md";
const CHECKPOINT = "harness_docs/harness_checkpoints/20261210_485_checkpoint.md";
const CHECKPOINT_ARCHIVE =
  "harness_docs/harness_checkpoints/archive/2026-11/20261104_355_checkpoint.md";

describe("chronoTree: даты из путей (VSV-REQ-00003)", () => {
  it("план — из имени файла, обычный и архивный путь", () => {
    expect(planDateFromPath(PLAN)).toBe("2026-12-10");
    expect(planDateFromPath(PLAN_ARCHIVE)).toBe("2026-11-07");
    expect(planDateFromPath("harness_docs/harness_plans/README.md")).toBeNull();
    expect(planDateFromPath("harness_docs/harness_plans/2026-13-01.md")).toBeNull();
  });

  it("задача — из каталога даты, обычный и архивный путь", () => {
    expect(taskDateFromPath(TASK)).toBe("2026-12-10");
    expect(taskDateFromPath(TASK_ARCHIVE)).toBe("2026-11-04");
    expect(taskDateFromPath("harness_docs/harness_tasks/2026-12-10")).toBe("2026-12-10");
    expect(taskDateFromPath("harness_docs/harness_tasks/TASK_CONVENTIONS.md")).toBeNull();
    expect(taskDateFromPath("harness_docs/harness_tasks/archive/2026-11")).toBeNull();
  });

  it("чекпойнт — из 8-значного префикса, архив прозрачен", () => {
    expect(checkpointDateFromPath(CHECKPOINT)).toBe("2026-12-10");
    expect(checkpointDateFromPath(CHECKPOINT_ARCHIVE)).toBe("2026-11-04");
    expect(checkpointDateFromPath("harness_docs/harness_checkpoints/CHECKPOINTS_CONVENTION.md")).toBeNull();
    expect(checkpointDateFromPath("harness_docs/harness_checkpoints/20261301_001_checkpoint.md")).toBeNull();
  });

  it("дайджесты чатов и писем — дата из имени файла YYYY-MM-DD.md (VSV-REQ-00014)", () => {
    expect(digestDateFromPath("docs/13_communication/chats/2026-12-15.md")).toBe("2026-12-15");
    expect(digestDateFromPath("docs/13_communication/mails/2026-12-01.md")).toBe("2026-12-01");
    expect(digestDateFromPath("docs/13_communication/chats/2026-13-01.md")).toBeNull();
    expect(digestDateFromPath("docs/13_communication/chats/README.md")).toBeNull();
    expect(digestDateFromPath("docs/13_communication/chats/2026-12-15.txt")).toBeNull();
  });

  it("дата и месяц — календарные, без ролловера", () => {
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(daysBetweenIso("2026-11-30", "2026-12-03")).toBe(3);
    expect(monthKey("2026-12-10")).toBe("2026-12");
  });
});

describe("buildChronoTree: раскладка по датам и типам (VSV-REQ-00002/00003)", () => {
  it("только даты с документами, новые сверху", () => {
    const days = buildChronoTree({
      plans: [PLAN, PLAN_ARCHIVE],
      tasks: [TASK, TASK_ARCHIVE],
      checkpoints: [CHECKPOINT, CHECKPOINT_ARCHIVE],
    });
    expect(days.map((d) => d.date)).toEqual(["2026-12-10", "2026-11-07", "2026-11-04"]);
  });

  it("порядок типов фиксирован, пустые типы не показываются", () => {
    const days = buildChronoTree({
      plans: [PLAN],
      tasks: [TASK],
      checkpoints: [CHECKPOINT],
      chats: ["docs/13_communication/chats/2026-12-10.md"],
      emails: ["docs/13_communication/mails/2026-12-10.md"],
    });
    expect(days[0].types.map((t) => t.type)).toEqual([
      "plan",
      "task",
      "checkpoint",
      "chat",
      "email",
    ]);
    expect(CHRONO_TYPES).toEqual(["plan", "task", "checkpoint", "chat", "email"]);

    const planOnly = buildChronoTree({plans: [PLAN], tasks: [], checkpoints: []});
    expect(planOnly[0].types.map((t) => t.type)).toEqual(["plan"]);
  });

  it("дайджесты: пустые типы скрыты, дата только с дайджестом активна", () => {
    const days = buildChronoTree({
      plans: [],
      tasks: [],
      checkpoints: [],
      chats: ["docs/13_communication/chats/2026-12-15.md"],
      emails: ["docs/13_communication/mails/2026-12-01.md"],
    });
    expect(days.map((d) => d.date)).toEqual(["2026-12-15", "2026-12-01"]);
    expect(days[0].types.map((t) => t.type)).toEqual(["chat"]);
    expect(days[0].types[0].files.map((f) => f.path)).toEqual([
      "docs/13_communication/chats/2026-12-15.md",
    ]);
    expect(days[1].types.map((t) => t.type)).toEqual(["email"]);
    expect(days[1].types[0].files[0].name).toBe("2026-12-01.md");

    // дата только с дайджестом в той же дате склеивается с планом
    const merged = buildChronoTree({
      plans: [PLAN],
      tasks: [],
      checkpoints: [],
      chats: ["docs/13_communication/chats/2026-12-10.md"],
      emails: [],
    });
    expect(merged).toHaveLength(1);
    expect(merged[0].types.map((t) => t.type)).toEqual(["plan", "chat"]);

    // невалидное имя файла/не тот формат не создаёт дат и групп
    const ignored = buildChronoTree({
      plans: [],
      tasks: [],
      checkpoints: [],
      chats: ["docs/13_communication/chats/README.md"],
      emails: ["docs/13_communication/mails/2026-12-01.txt"],
    });
    expect(ignored).toEqual([]);
  });

  it("дата только с дайджестом участвует в расчёте пропусков", () => {
    const days = buildChronoTree({
      plans: [PLAN],
      tasks: [],
      checkpoints: [],
      chats: ["docs/13_communication/chats/2026-12-01.md"],
      emails: [],
    });
    expect(days.map((d) => d.date)).toEqual(["2026-12-10", "2026-12-01"]);
    const segments = buildChronoSegments(days);
    expect(segments.map((s) => s.kind)).toEqual(["day", "gap", "day"]);
    const gap = segments[1];
    expect(gap.kind === "gap" ? gap.gap.days : null).toBe(8);
  });

  it("архивные документы попадают на свою дату, узла archive нет", () => {
    const days = buildChronoTree({
      plans: [PLAN_ARCHIVE],
      tasks: [TASK_ARCHIVE],
      checkpoints: [CHECKPOINT_ARCHIVE],
    });
    expect(days).toHaveLength(2);
    const nov4 = days.find((d) => d.date === "2026-11-04");
    expect(nov4?.types.map((t) => t.type)).toEqual(["task", "checkpoint"]);
    const nov7 = days.find((d) => d.date === "2026-11-07");
    expect(nov7?.types.map((t) => t.type)).toEqual(["plan"]);
  });

  it("нечитаемые имена не создают дат", () => {
    const days = buildChronoTree({
      plans: ["harness_docs/harness_plans/README.md"],
      tasks: ["harness_docs/harness_tasks/TASK_CONVENTIONS.md"],
      checkpoints: ["harness_docs/harness_checkpoints/CHECKPOINTS_CONVENTION.md"],
    });
    expect(days).toEqual([]);
  });

  it("каталог задачи без прочитанных файлов даёт бусину даты", () => {
    const days = buildChronoTree({
      plans: [],
      tasks: [],
      checkpoints: [],
      taskDirs: ["harness_docs/harness_tasks/2026-12-10", "harness_docs/harness_tasks/archive/2026-11/2026-11-04"],
    });
    expect(days.map((d) => d.date)).toEqual(["2026-12-10", "2026-11-04"]);
    expect(days[0].types).toEqual([]);
  });

  it("файл плана и каталог задачи на одну дату склеиваются, дубликаты убираются", () => {
    const days = buildChronoTree({
      plans: [PLAN, PLAN],
      tasks: [TASK, TASK],
      checkpoints: [],
      taskDirs: ["harness_docs/harness_tasks/2026-12-10"],
    });
    expect(days).toHaveLength(1);
    expect(days[0].types[0].files).toHaveLength(1);
    expect(days[0].types[1].files).toHaveLength(1);
  });

  it("файлы внутри типа отсортированы по пути", () => {
    const days = buildChronoTree({
      plans: [],
      tasks: [
        "harness_docs/harness_tasks/2026-12-10/20261210_002_b.md",
        "harness_docs/harness_tasks/2026-12-10/20261210_001_a.md",
      ],
      checkpoints: [],
    });
    expect(days[0].types[0].files.map((f) => f.name)).toEqual([
      "20261210_001_a.md",
      "20261210_002_b.md",
    ]);
  });
});

describe("buildChronoSegments: плейсхолдер больших пропусков (VSV-REQ-00005)", () => {
  const day = (date: string): ChronoDay => ({date, types: []});

  it("порог — 5 дней", () => {
    expect(COLLAPSE_THRESHOLD).toBe(5);
  });

  it("разрыв ≤ 5 пропущенных дней не даёт плейсхолдера", () => {
    // 6 календарных дней между датами = 5 пропущенных
    const segments = buildChronoSegments([day("2026-12-10"), day("2026-12-04")]);
    expect(segments.map((s) => s.kind)).toEqual(["day", "day"]);
  });

  it("разрыв > 5 дней даёт N = разрыв минус один", () => {
    // 7 календарных дней = 6 пропущенных
    const segments = buildChronoSegments([day("2026-12-10"), day("2026-12-03")]);
    expect(segments.map((s) => s.kind)).toEqual(["day", "gap", "day"]);
    const gap = segments[1];
    if (gap.kind !== "gap") throw new Error("ожидался gap");
    expect(gap.gap).toEqual({
      afterDate: "2026-12-10",
      beforeDate: "2026-12-03",
      days: 6,
    });
  });

  it("разрыв через границу месяца считается календарно", () => {
    // 20 ноября → 3 декабря: 13 календарных дней, 12 пропущенных
    const segments = buildChronoSegments([day("2026-12-03"), day("2026-11-20")]);
    const gap = segments.find((s) => s.kind === "gap");
    expect(gap?.kind === "gap" ? gap.gap.days : null).toBe(12);
  });

  it("соседние дни не дают плейсхолдера", () => {
    const segments = buildChronoSegments([day("2026-12-10"), day("2026-12-09")]);
    expect(segments.map((s) => s.kind)).toEqual(["day", "day"]);
  });
});

describe("группы месяцев (VSV-REQ-00008)", () => {
  const day = (date: string): ChronoSegment => ({kind: "day", day: {date, types: []}});
  const gap = (afterDate: string, beforeDate: string, days: number): ChronoSegment => ({
    kind: "gap",
    gap: {afterDate, beforeDate, days},
  });

  it("сегменты группируются по месяцам в исходном порядке — новые сверху", () => {
    const groups = groupByMonth([
      day("2026-12-10"),
      day("2026-12-01"),
      day("2026-11-20"),
      day("2026-10-15"),
    ]);
    expect(groups.map((g) => g.month)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(groups[0].segments).toHaveLength(2);
    expect(groups[1].segments).toHaveLength(1);
    // текущий (самый новый) месяц — первый в списке
    expect(groups[0].month).toBe("2026-12");
  });

  it("пропуск относится к месяцу более старой даты (beforeDate)", () => {
    // 20 ноября → 3 декабря: пропуск визуально стоит уже в ноябрьской части
    const groups = groupByMonth([day("2026-12-03"), gap("2026-12-03", "2026-11-20", 12)]);
    expect(groups.map((g) => g.month)).toEqual(["2026-12", "2026-11"]);
    expect(groups[1].segments).toEqual([gap("2026-12-03", "2026-11-20", 12)]);
    expect(groups[1].segments[0].kind).toBe("gap");
  });

  it("пустой список сегментов даёт пустой список месяцев", () => {
    expect(groupByMonth([])).toEqual([]);
  });
});

describe("раскрытие месяцев (VSV-REQ-00008)" + " и дат (VSV-REQ-00015)", () => {
  it("по умолчанию раскрыт только самый новый месяц", () => {
    expect(isMonthExpanded("2026-12", "2026-12", {})).toBe(true);
    expect(isMonthExpanded("2026-11", "2026-12", {})).toBe(false);
    expect(isMonthExpanded("2026-11", null, {})).toBe(false);
  });

  it("явное переключение пользователя приоритетнее значения по умолчанию", () => {
    expect(isMonthExpanded("2026-11", "2026-12", {"2026-11": true})).toBe(true);
    expect(isMonthExpanded("2026-12", "2026-12", {"2026-12": false})).toBe(false);
  });

  it("свёртка месяца закрывает все раскрытые даты внутри него", () => {
    const next = toggleChronoMonthState(
      {overrides: {}, expandedDates: ["2026-12-10", "2026-12-09", "2026-11-20"]},
      "2026-12",
      "2026-12",
    );
    expect(next.overrides).toEqual({"2026-12": false});
    expect(next.expandedDates).toEqual(["2026-11-20"]);
  });

  it("свёртка месяца не трогает раскрытые даты другого месяца", () => {
    const next = toggleChronoMonthState(
      {overrides: {}, expandedDates: ["2026-11-20", "2026-11-19"]},
      "2026-12",
      "2026-12",
    );
    expect(next.expandedDates).toEqual(["2026-11-20", "2026-11-19"]);
  });

  it("повторный клик снова раскрывает месяц, раскрытые даты не восстанавливаются", () => {
    const collapsed = toggleChronoMonthState(
      {overrides: {}, expandedDates: ["2026-12-10"]},
      "2026-12",
      "2026-12",
    );
    const reopened = toggleChronoMonthState(collapsed, "2026-12", "2026-12");
    expect(reopened.overrides).toEqual({"2026-12": true});
    expect(reopened.expandedDates).toEqual([]);
  });

  it("раскрытие даты: несколько дат одновременно, повторный клик сворачивает одну", () => {
    const one = toggleChronoDate([], "2026-12-10");
    expect(one).toEqual(["2026-12-10"]);
    const two = toggleChronoDate(one, "2026-12-09");
    expect(two).toEqual(["2026-12-10", "2026-12-09"]);
    expect(toggleChronoDate(two, "2026-12-10")).toEqual(["2026-12-09"]);
  });

  it("«свернуть все дни» месяца убирает только дни этого месяца", () => {
    expect(
      collapseChronoDaysInMonth(
        ["2026-12-10", "2026-11-20", "2026-12-09"],
        "2026-12",
      ),
    ).toEqual(["2026-11-20"]);
  });

  it("дата принадлежит месяцу по префиксу YYYY-MM", () => {
    expect(isDateInMonth("2026-12-10", "2026-12")).toBe(true);
    expect(isDateInMonth("2026-11-30", "2026-12")).toBe(false);
    // «2026-1» не должен совпасть с октябрём (2026-10) — сравнение по ключу целиком
    expect(isDateInMonth("2026-10-01", "2026-1")).toBe(false);
  });
});

describe("«сегодня» и ярлык месяца (VSV-REQ-00002 v3 / 00009)", () => {
  it("сегодня берётся по локальным часам, а не по UTC", () => {
    // локальная полночь: UTC-дата может быть предыдущей, локальная — нет
    expect(localTodayIso(new Date(2026, 0, 1, 0, 5))).toBe("2026-01-01");
    // конец локальных суток
    expect(localTodayIso(new Date(2026, 11, 11, 23, 59))).toBe("2026-12-11");
    // месяц и день дополняются нулями
    expect(localTodayIso(new Date(2026, 2, 5, 12, 0))).toBe("2026-03-05");
  });

  it("название месяца — с заглавной буквы, год — по локали", () => {
    const ru = formatMonthParts("2026-12", "ru");
    expect(ru.month).toBe("Декабрь");
    expect(ru.year).toContain("2026");

    const en = formatMonthParts("2026-12", "en");
    expect(en.month).toBe("December");
    expect(en.year).toBe("2026");
  });

  it("невалидный ключ месяца возвращается как есть", () => {
    expect(formatMonthParts("not-a-month", "ru")).toEqual({month: "not-a-month", year: ""});
    expect(formatMonthParts("2026-13", "en")).toEqual({month: "2026-13", year: ""});
  });
});
