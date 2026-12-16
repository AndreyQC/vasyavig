use crate::services::file_service::{list_dir_tree, read_file_utf8, write_file_atomic, FileNode};
use serde::Serialize;
use std::path::Path;
use tauri::Manager;

/// Возвращает дерево файлов/папок (рекурсивно, с лимитом глубины).
/// FileNode: { name, path, isDir, children }
#[tauri::command]
pub async fn list_directory(path: String) -> Result<Vec<FileNode>, String> {
    list_dir_tree(Path::new(&path))
}

/// Читает файл как UTF-8 текст. Ошибка, если бинарный или не-UTF-8.
#[tauri::command]
pub async fn read_file(path: String) -> Result<String, String> {
    read_file_utf8(Path::new(&path))
}

/// Читает файл побайтово latin-1 (байт = символ) — транспорт для побайтового
/// декодирования на фронте (.eml с произвольной кодировкой).
#[tauri::command]
pub async fn read_file_latin1(path: String) -> Result<String, String> {
    crate::services::file_service::read_file_latin1(Path::new(&path))
}

/// Читает текстовый файл с автоопределением кодировки: BOM UTF-8/UTF-16LE/BE,
/// иначе строгий UTF-8, иначе Windows-1251 (csv из Excel, task 20261128_001).
#[tauri::command]
pub async fn read_file_text_auto(path: String) -> Result<String, String> {
    crate::services::file_service::read_file_text_auto(Path::new(&path))
}

/// Slug глобального конфига `config_<slug>.vasyavig.yaml` из env
/// `VASYAVIG_CONFIG_SLUG` (дефолт `default`, VSV-REQ-00013). Недопустимые
/// символы пути отбрасываются в пользу дефолта.
#[tauri::command]
pub fn config_slug() -> String {
    if let Ok(raw) = std::env::var("VASYAVIG_CONFIG_SLUG") {
        let slug = raw.trim();
        if !slug.is_empty()
            && !slug.contains("..")
            && !slug.chars().any(|c| c == '/' || c == '\\' || c == ':' || c == '\0')
        {
            return slug.to_string();
        }
    }
    "default".to_string()
}

/// Атомарно записывает UTF-8 текст в файл.
#[tauri::command]
pub async fn write_file(path: String, content: String) -> Result<(), String> {
    write_file_atomic(Path::new(&path), &content)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMeta {
    pub name: String,
    pub extension: String,
    pub is_dir: bool,
    pub size: u64,
}

/// Метаданные файла (идея §6.1). Используется drag-and-drop для различения файл/папка.
#[tauri::command]
pub async fn get_file_metadata(path: String) -> Result<FileMeta, String> {
    let p = Path::new(&path);
    let meta = std::fs::metadata(p).map_err(|e| format!("cannot stat {path}: {e}"))?;
    Ok(FileMeta {
        name: p
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        extension: p
            .extension()
            .map(|e| e.to_string_lossy().into_owned().to_lowercase())
            .unwrap_or_default(),
        is_dir: meta.is_dir(),
        size: meta.len(),
    })
}

/// Создаёт пустой файл по указанному пути (ошибка, если файл существует).
#[tauri::command]
pub async fn create_file(path: String) -> Result<(), String> {
    crate::services::file_service::create_file(Path::new(&path))
}

/// Создаёт каталог по указанному пути (ошибка, если существует).
#[tauri::command]
pub async fn create_dir(path: String) -> Result<(), String> {
    crate::services::file_service::create_dir(Path::new(&path))
}

/// Удаляет файл или папку (папки — рекурсивно, безвозвратно).
#[tauri::command]
pub async fn delete_path(path: String) -> Result<(), String> {
    crate::services::file_service::delete_path(Path::new(&path))
}

/// Переименовывает/перемещает файл или папку.
#[tauri::command]
pub async fn rename_path(from: String, to: String) -> Result<(), String> {
    crate::services::file_service::rename_path(Path::new(&from), Path::new(&to))
}

/// Разрешает asset protocol доступ к каталогу (рекурсивно). Гранты выдаются
/// в рантайме при открытии пользователем папки/файла — статический scope пуст
/// (phase 5: отображение локальных изображений).
#[tauri::command]
pub fn grant_asset_scope(app: tauri::AppHandle, path: String) -> Result<(), String> {
    app.asset_protocol_scope()
        .allow_directory(path, true)
        .map_err(|e| e.to_string())
}
