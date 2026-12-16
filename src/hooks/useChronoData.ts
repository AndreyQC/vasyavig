import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import type {FileNode} from "../types";
import {listDirectory} from "./useTauriFS";
import {repoRelativePath} from "../lib/harnessIndex";
import {normalizePath} from "../lib/roots";
import {normalizeJoin, getExtension} from "../lib/utils";
import {
  buildChronoTree,
  buildChronoSegments,
  digestDateFromPath,
  taskDateFromPath,
  type ChronoDay,
  type ChronoSegment,
} from "../lib/chronoTree";

/**
 * Данные хронографа (VSV-REQ-00003, план R3): читаются ТОЛЬКО из структуры
 * `harness_docs/` командами `listDirectory` (реестр `documents.jsonl` и git не
 * используются). Верхний уровень (имена планов, каталоги дат задач, имена
 * чекпойнтов) читается сразу; содержимое каталогов задач — лениво при
 * раскрытии даты. Кэш живёт на сессию и сбрасывается, когда watcher
 * перезагружает дерево корня (меняется ссылка `treeRef`).
 */

const HARNESS_DOCS = "harness_docs";
const PLANS_DIR = `${HARNESS_DOCS}/harness_plans`;
const TASKS_DIR = `${HARNESS_DOCS}/harness_tasks`;
const CHECKPOINTS_DIR = `${HARNESS_DOCS}/harness_checkpoints`;
const ARCHIVE_DIR = "archive";
const COMMUNICATION_DIR = "docs/13_communication";
const CHATS_DIR = `${COMMUNICATION_DIR}/chats`;
const MAILS_DIR = `${COMMUNICATION_DIR}/mails`;

export interface ChronoRootData {
  plans: string[];
  checkpoints: string[];
  /** Каталоги дат задач (repo-relative), содержимое ещё не читалось. */
  taskDirs: string[];
  /** Прочитанные файлы задач (repo-relative). */
  taskFiles: string[];
  /** Файлы-дайджесты чатов/писем (repo-relative, VSV-REQ-00014). */
  chats: string[];
  emails: string[];
  /** Даты, для которых каталоги задач уже прочитаны. */
  loadedDates: Set<string>;
}

interface CacheEntry {
  treeRef: unknown;
  data: ChronoRootData;
}

const cache = new Map<string, CacheEntry>();

function isMarkdown(name: string): boolean {
  return getExtension(name) === "md";
}

function toRepoPath(repoRoot: string, absolute: string): string {
  return (repoRelativePath(repoRoot, absolute) ?? absolute).replace(/\\/g, "/");
}

/** Чтение каталога: отсутствие/ошибка — пустой список (структура неполная). */
async function listSafe(path: string): Promise<FileNode[]> {
  try {
    return await listDirectory(path);
  } catch {
    return [];
  }
}

/** Все `.md` каталога рекурсивно до `depth` уровней вложенности. */
async function collectMarkdown(dir: string, depth: number): Promise<string[]> {
  const nodes = await listSafe(dir);
  const files: string[] = [];
  const dirs: string[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      if (depth > 0) dirs.push(node.path);
    } else if (isMarkdown(node.name)) {
      files.push(node.path);
    }
  }
  const nested = await Promise.all(dirs.map((path) => collectMarkdown(path, depth - 1)));
  return [...files, ...nested.flat()];
}

/** Каталоги дат задач внутри `harness_tasks` (обычные и архивные). */
async function collectTaskDirs(repoRoot: string): Promise<string[]> {
  const rootsTasks = normalizeJoin(repoRoot, TASKS_DIR);
  const nodes = await listSafe(rootsTasks);
  const dirs: string[] = [];
  const archiveDirs: string[] = [];
  for (const node of nodes) {
    if (!node.isDir) continue;
    if (node.name.toLowerCase() === ARCHIVE_DIR) {
      archiveDirs.push(node.path);
    } else if (taskDateFromPath(node.path)) {
      dirs.push(toRepoPath(repoRoot, node.path));
    }
  }

  // archive/<YYYY-MM>/<YYYY-MM-DD>/ — читаем только имена месяцев и дат,
  // содержимое каталогов дат остаётся ленивым
  for (const archive of archiveDirs) {
    const months = await listSafe(archive);
    for (const month of months) {
      if (!month.isDir) continue;
      const dateDirs = await listSafe(month.path);
      for (const dateDir of dateDirs) {
        if (dateDir.isDir && taskDateFromPath(dateDir.path)) {
          dirs.push(toRepoPath(repoRoot, dateDir.path));
        }
      }
    }
  }
  return dirs;
}

/** Планы: файлы дат в корне каталога + месяцы архива. */
async function collectPlans(repoRoot: string): Promise<string[]> {
  const dir = normalizeJoin(repoRoot, PLANS_DIR);
  const nodes = await listSafe(dir);
  const files: string[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      if (node.name.toLowerCase() === ARCHIVE_DIR) {
        const months = await listSafe(node.path);
        const nested = await Promise.all(
          months.filter((month) => month.isDir).map((month) => collectMarkdown(month.path, 1)),
        );
        files.push(...nested.flat());
      }
    } else if (isMarkdown(node.name)) {
      files.push(node.path);
    }
  }
  return files.map((path) => toRepoPath(repoRoot, path));
}

/** Чекпойнты: файлы дат в корне каталога + месяцы архива. */
async function collectCheckpoints(repoRoot: string): Promise<string[]> {
  const dir = normalizeJoin(repoRoot, CHECKPOINTS_DIR);
  const nodes = await listSafe(dir);
  const files: string[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      if (node.name.toLowerCase() === ARCHIVE_DIR) {
        const months = await listSafe(node.path);
        const nested = await Promise.all(
          months.filter((month) => month.isDir).map((month) => collectMarkdown(month.path, 1)),
        );
        files.push(...nested.flat());
      }
    } else if (isMarkdown(node.name)) {
      files.push(node.path);
    }
  }
  return files.map((path) => toRepoPath(repoRoot, path));
}

/**
 * Дайджесты коммуникаций (VSV-REQ-00014): только `.md` с именем
 * `<YYYY-MM-DD>.md` непосредственно в каталоге; остальные файлы и подкаталоги
 * игнорируются.
 */
async function collectDigests(repoRoot: string, relativeDir: string): Promise<string[]> {
  const nodes = await listSafe(normalizeJoin(repoRoot, relativeDir));
  const files: string[] = [];
  for (const node of nodes) {
    if (node.isDir || !isMarkdown(node.name)) continue;
    if (digestDateFromPath(node.name) == null) continue;
    files.push(toRepoPath(repoRoot, node.path));
  }
  return files;
}

async function readRoot(repoRoot: string): Promise<ChronoRootData> {
  const [plans, taskDirs, checkpoints, chats, emails] = await Promise.all([
    collectPlans(repoRoot),
    collectTaskDirs(repoRoot),
    collectCheckpoints(repoRoot),
    collectDigests(repoRoot, CHATS_DIR),
    collectDigests(repoRoot, MAILS_DIR),
  ]);
  return {
    plans,
    checkpoints,
    taskDirs,
    taskFiles: [],
    chats,
    emails,
    loadedDates: new Set(),
  };
}

/** Прочитать содержимое каталогов задач для одной даты (лениво). */
async function readTaskFiles(repoRoot: string, dirs: readonly string[]): Promise<string[]> {
  const lists = await Promise.all(
    dirs.map(async (dir) => {
      const nodes = await listSafe(normalizeJoin(repoRoot, dir));
      return nodes
        .filter((node) => !node.isDir && isMarkdown(node.name))
        .map((node) => toRepoPath(repoRoot, node.path));
    }),
  );
  return lists.flat();
}

export interface UseChronoDataResult {
  days: ChronoDay[];
  segments: ChronoSegment[];
  loading: boolean;
  error: string | null;
  /** Ленивая догрузка файлов задач для раскрытой даты. */
  requestDate: (date: string) => void;
}

/**
 * Хук данных одного harness-корня. `treeRef` — ссылка на дерево корня из
 * fileStore: её смена (watcher/«Обновить») инвалидирует кэш.
 */
export function useChronoData(repoRoot: string, treeRef: unknown): UseChronoDataResult {
  const rootKey = normalizePath(repoRoot);
  const [data, setData] = useState<ChronoRootData | null>(() => {
    const entry = cache.get(rootKey);
    return entry && entry.treeRef === treeRef ? entry.data : null;
  });
  const [loading, setLoading] = useState(data === null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    const cached = cache.get(rootKey);
    if (cached && cached.treeRef === treeRef) {
      setData(cached.data);
      setLoading(false);
      setError(null);
      return;
    }
    const current = ++generation.current;
    setLoading(true);
    setError(null);
    void readRoot(repoRoot).then(
      (next) => {
        if (current !== generation.current) return;
        cache.set(rootKey, {treeRef, data: next});
        setData(next);
        setLoading(false);
      },
      (reason: unknown) => {
        if (current !== generation.current) return;
        setError(String(reason));
        setLoading(false);
      },
    );
  }, [repoRoot, rootKey, treeRef]);

  // data в зависимостях: после первой загрузки requestDate обновляется и
  // эффект раскрытой даты в ChronoTree повторяется
  const requestDate = useCallback(
    (date: string) => {
      const entry = cache.get(rootKey);
      if (!entry || entry.treeRef !== treeRef || entry.data.loadedDates.has(date)) return;
      entry.data.loadedDates.add(date);
      const dirs = entry.data.taskDirs.filter((dir) => taskDateFromPath(dir) === date);
      if (dirs.length === 0) return;
      void readTaskFiles(repoRoot, dirs).then((files) => {
        const latest = cache.get(rootKey);
        if (!latest || latest.treeRef !== treeRef) return;
        const merged: ChronoRootData = {
          ...latest.data,
          taskFiles: [...new Set([...latest.data.taskFiles, ...files])],
        };
        cache.set(rootKey, {treeRef, data: merged});
        setData(merged);
      });
    },
    // data в зависимостях: после первой загрузки requestDate обновляется и
    // эффект раскрытой даты в ChronoTree повторяется (кэш читается внутри)
    [repoRoot, rootKey, treeRef, data],
  );

  const days = useMemo(
    () =>
      data
        ? buildChronoTree({
            plans: data.plans,
            tasks: data.taskFiles,
            checkpoints: data.checkpoints,
            taskDirs: data.taskDirs,
            chats: data.chats,
            emails: data.emails,
          })
        : [],
    [data],
  );
  const segments = useMemo(() => buildChronoSegments(days), [days]);

  return {days, segments, loading, error, requestDate};
}
