import {invoke} from "@tauri-apps/api/core";
import {open, save} from "@tauri-apps/plugin-dialog";
import type {FileNode} from "../types";
import {EML_EXTENSIONS, HTML_EXTENSIONS, IMAGE_EXTENSIONS, OFFICE_EXTENSIONS} from "../lib/constants";
import {getEffectiveTextExtensions} from "../lib/textFormats";
import {getExtension} from "../lib/utils";

/** Slug глобального конфига из env `VASYAVIG_CONFIG_SLUG` (дефолт `default`, читает Rust). */
export function configSlug(): Promise<string> {
  return invoke<string>("config_slug");
}

/** Нативный диалог выбора папки. Возвращает абсолютный путь или null (отмена). */
export async function openFolderDialog(): Promise<string | null> {
  const selected = await open({directory: true});
  return typeof selected === "string" ? selected : null;
}

/** Нативный диалог выбора файла (Ctrl+O). Путь или null. */
export async function openFileDialog(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      {name: "Markdown", extensions: ["md", "markdown", "yfm", "mdx"]},
      {
        name: "Text",
        extensions: getEffectiveTextExtensions(),
      },
      {name: "Office", extensions: [...OFFICE_EXTENSIONS]},
      {name: "Images", extensions: [...IMAGE_EXTENSIONS]},
      {name: "Email", extensions: [...EML_EXTENSIONS]},
      {name: "HTML", extensions: [...HTML_EXTENSIONS]},
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export interface FileMeta {
  name: string;
  extension: string;
  isDir: boolean;
  size: number;
}

export function getFileMetadata(path: string): Promise<FileMeta> {
  return invoke<FileMeta>("get_file_metadata", {path});
}

export function listDirectory(path: string): Promise<FileNode[]> {
  return invoke<FileNode[]>("list_directory", {path});
}

export function readFile(path: string): Promise<string> {
  return invoke<string>("read_file", {path});
}

/**
 * Читает файл побайтово в latin-1-строку (байт = символ U+00XX): транспорт
 * не-UTF-8 текста (.eml с 8bit-кодировкой) для декодирования на фронте.
 */
export function readFileLatin1(path: string): Promise<string> {
  return invoke<string>("read_file_latin1", {path});
}

/**
 * Читает текстовый файл с автоопределением кодировки (Rust): BOM
 * UTF-8/UTF-16, иначе строгий UTF-8, иначе Windows-1251. Для csv — Excel
 * часто сохраняет в cp1251/UTF-16 (task 20261128_001).
 */
export function readFileTextAuto(path: string): Promise<string> {
  return invoke<string>("read_file_text_auto", {path});
}

export function writeFile(path: string, content: string): Promise<void> {
  return invoke("write_file", {path, content});
}

/** Создаёт пустой файл (ошибка, если уже существует). */
export function createFile(path: string): Promise<void> {
  return invoke("create_file", {path});
}

/** Создаёт каталог (ошибка, если уже существует). */
export function createDir(path: string): Promise<void> {
  return invoke("create_dir", {path});
}

export interface CreateTarget {
  /** Абсолютный путь от исходного корня; родитель проверен канонизацией. */
  absolutePath: string;
  relativePath: string;
}

/**
 * Проверка цели `propose_create` в Rust (Phase 8.2): родитель существует и
 * канонизируется внутри корня, symlink-выход/абсолютные пути/`..` запрещены,
 * файла ещё нет, расширение разрешено. Команда ничего не пишет.
 */
export function validateCreateTarget(
  root: string,
  relativePath: string,
): Promise<CreateTarget> {
  return invoke("validate_create_target", {root, relativePath});
}

/** Удаляет файл или папку (папки — рекурсивно). */
export function deletePath(path: string): Promise<void> {
  return invoke("delete_path", {path});
}

/** Переименовывает/перемещает файл или папку. */
export function renamePath(from: string, to: string): Promise<void> {
  return invoke("rename_path", {from, to});
}

/** Конвертирует офисный документ в Markdown (anydoc). */
export function convertToMarkdown(path: string): Promise<string> {
  return invoke<string>("convert_to_markdown", {path});
}

/**
 * Диалог «Сохранить как». Возвращает выбранный путь или null (отмена).
 * Фильтры — по расширению текущего файла: markdown-семейство как раньше,
 * прочие текстовые — текущее расширение + все текстовые + все файлы.
 */
export async function saveFileDialog(defaultPath: string): Promise<string | null> {
  const ext = getExtension(defaultPath);
  const isMd = ["md", "markdown", "yfm"].includes(ext);
  const filters = isMd
    ? [
        {name: "Markdown", extensions: ["md", "markdown"]},
        {name: "YFM", extensions: ["yfm"]},
      ]
    : [
        {
          name: "Text",
          extensions: Array.from(new Set([ext || "txt", ...getEffectiveTextExtensions()])),
        },
        {name: "All files", extensions: ["*"]},
      ];
  const selected = await save({defaultPath, filters});
  return typeof selected === "string" ? selected : null;
}

export function watchFolder(path: string): Promise<void> {
  return invoke("watch_folder", {path});
}

/** Перестаёт следить за папкой (мульти-root watcher). */
export function unwatchFolder(path: string): Promise<void> {
  return invoke("unwatch_folder", {path});
}

/** Диалог выбора файла workspace. Путь или null. */
export async function openWorkspaceDialog(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [{name: "Vasyavig workspace", extensions: ["vasyavig-workspace"]}],
  });
  return typeof selected === "string" ? selected : null;
}

/** Диалог выбора места файла workspace. Путь или null (отмена). */
export async function saveWorkspaceFileDialog(defaultPath?: string): Promise<string | null> {
  const selected = await save({
    defaultPath,
    filters: [{name: "Vasyavig workspace", extensions: ["vasyavig-workspace"]}],
  });
  return typeof selected === "string" ? selected : null;
}

/**
 * Диалог «Сохранить письмо HTML» (Phase 8.4): экспорт .html — действие
 * пользователя, в propose_* путь не входит.
 */
export async function saveEmailHtmlDialog(defaultPath: string): Promise<string | null> {
  const selected = await save({
    defaultPath,
    filters: [
      {name: "HTML", extensions: ["html"]},
      {name: "All files", extensions: ["*"]},
    ],
  });
  return typeof selected === "string" ? selected : null;
}

/** Разрешает asset protocol доступ к каталогу (рекурсивно) — картинки phase 5. */
export function grantAssetScope(path: string): Promise<void> {
  return invoke("grant_asset_scope", {path});
}
