use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Пути файлов/папок, переданные приложению при первом запуске (argv из
/// «Открыть с помощью» / двойного клика в проводнике). Фронт забирает их
/// командой `take_launch_files` после маунта — emit из setup теряется,
/// т.к. подписки фронтенда ещё нет (задача 20261129_001).
pub struct LaunchState(pub Mutex<Vec<String>>);

/// Пути запуска из argv: отбрасываем флаги и несуществующие пути,
/// относительные резолвим к cwd, exe-путь исключаем (argv[0] присутствует
/// на первом запуске; в callback'е single-instance его наличие зависит от
/// платформы). Директории пропускаем — их обработает фронт как drag-and-drop
/// (addRootInteractive). Дедупликация с сохранением порядка.
pub fn collect_launch_paths(args: &[String], cwd: &Path) -> Vec<String> {
    let exe = current_exe_canonical();
    let mut seen = Vec::new();
    for arg in args {
        if arg.starts_with('-') {
            continue;
        }
        let path = resolve(arg, cwd);
        let Some(path) = path else { continue };
        if !path.exists() {
            continue;
        }
        // Сравнение с exe в канонической форме (на Windows canonicalize даёт
        // `\\?\`-verbatim, отличающийся от сырого argv)
        let canonical = path.canonicalize().ok();
        if exe.is_some() && exe == canonical {
            continue;
        }
        let s = path.to_string_lossy().into_owned();
        if !seen.contains(&s) {
            seen.push(s);
        }
    }
    seen
}

/// Резолв относительного пути к cwd (проводник передаёт абсолютные пути,
/// но argv из других источников может быть относительным).
fn resolve(arg: &str, cwd: &Path) -> Option<PathBuf> {
    let path = PathBuf::from(arg);
    if path.is_absolute() {
        Some(path)
    } else {
        Some(cwd.join(path))
    }
}

fn current_exe_canonical() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.canonicalize().ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn strings(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn test_flags_and_nonexistent_skipped() {
        let tmp = tempdir();
        let cwd = tmp.path();
        let args = strings(&["--flag", "-x", "missing.md"]);
        assert!(collect_launch_paths(&args, cwd).is_empty());
    }

    #[test]
    fn test_absolute_file_collected() {
        let tmp = tempdir();
        let file = tmp.path().join("note.md");
        fs::write(&file, "# t").unwrap();
        let args = strings(&[file.to_str().unwrap()]);
        let expected = strings(&[file.to_str().unwrap()]);
        assert_eq!(collect_launch_paths(&args, tmp.path()), expected);
    }

    #[test]
    fn test_relative_resolved_to_cwd() {
        let tmp = tempdir();
        let file = tmp.path().join("rel.md");
        fs::write(&file, "x").unwrap();
        let args = strings(&["rel.md"]);
        let expected = strings(&[file.to_str().unwrap()]);
        assert_eq!(collect_launch_paths(&args, tmp.path()), expected);
    }

    #[test]
    fn test_directory_collected() {
        let tmp = tempdir();
        let dir = tmp.path().join("folder");
        fs::create_dir(&dir).unwrap();
        let args = strings(&[dir.to_str().unwrap()]);
        let expected = strings(&[dir.to_str().unwrap()]);
        assert_eq!(collect_launch_paths(&args, tmp.path()), expected);
    }

    #[test]
    fn test_exe_path_skipped() {
        let tmp = tempdir();
        let exe = std::env::current_exe().unwrap();
        let args = strings(&[exe.to_str().unwrap()]);
        assert!(collect_launch_paths(&args, tmp.path()).is_empty());
    }

    #[test]
    fn test_duplicates_collapsed_order_kept() {
        let tmp = tempdir();
        let a = tmp.path().join("a.md");
        let b = tmp.path().join("b.md");
        fs::write(&a, "a").unwrap();
        fs::write(&b, "b").unwrap();
        let a_s = a.to_str().unwrap();
        let b_s = b.to_str().unwrap();
        let args = strings(&[a_s, b_s, a_s, b_s]);
        let expected = strings(&[a_s, b_s]);
        assert_eq!(collect_launch_paths(&args, tmp.path()), expected);
    }

    fn tempdir() -> tempfile::TempDir {
        tempfile::tempdir().expect("tempdir")
    }
}
