/** Расширения, открываемые в редакторе Markdown (WYSIWYG/Markup). */
export const MARKDOWN_EXTENSIONS = ["md", "markdown", "yfm", "mdx"] as const;

/** Расширения офисных документов, конвертируемых в Markdown (anydoc). */
export const OFFICE_EXTENSIONS = [
  "doc",
  "docx",
  "docm",
  "ppt",
  "pps",
  "pot",
  "pptx",
  "pptm",
  "ppsx",
  "ppsm",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "odt",
  "ods",
  "odp",
  "rtf",
  "epub",
  "pdf",
] as const;

/** Расширения графических файлов, открываемых в вкладке-просмотрщике. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"] as const;

/** Расширения писем (MIME), открываемых в вкладке-просмотрщике. */
export const EML_EXTENSIONS = ["eml"] as const;

/** Расширения HTML-документов (письма-черновики), открываемых в вкладке-просмотрщике. */
export const HTML_EXTENSIONS = ["html", "htm"] as const;

/**
 * Встроенный дефолт текстовых форматов (VSV-REQ-00013).
 * Список дополняется из `app.files.text` конфига (объединение, не замена);
 * продублирован в `config.example.vasyavig.yaml` с пометкой «встроенный дефолт».
 */
export const DEFAULT_TEXT_EXTENSIONS = [
  "txt",
  "csv",
  "json",
  "py",
  "sql",
  "js",
  "ts",
  "jsx",
  "tsx",
  "yaml",
  "yml",
  "xml",
  "log",
  "rs",
  "go",
  "java",
  "cpp",
  "c",
  "h",
  "mk",
  "toml",
  "ini",
  "cfg",
  "conf",
  "sh",
  "ps1",
  "bat",
  "cmd",
] as const;

/**
 * Встроенный дефолт точных имён файлов без расширения и безопасных dotfiles.
 * `.env`/`.env.local` сознательно не входят — только явным добавлением в конфиг.
 */
export const DEFAULT_TEXT_NAMES = [
  ".gitignore",
  ".gitattributes",
  ".editorconfig",
  "Makefile",
  "Dockerfile",
  "LICENSE",
  "README",
  "CHANGELOG",
] as const;

/** @deprecated используйте эффективный список из `textFormats.ts`; оставлено для совместимости. */
export const TEXT_EXTENSIONS = DEFAULT_TEXT_EXTENSIONS;
