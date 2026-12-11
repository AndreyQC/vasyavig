use tauri::State;

use crate::launch::LaunchState;

/// Пути первого запуска (argv «Открыть с помощью», задача 20261129_001) —
/// фронт забирает их после маунта; state очищается (pull-then-listen).
#[tauri::command]
pub fn take_launch_files(state: State<'_, LaunchState>) -> Vec<String> {
    let mut guard = state.0.lock().expect("launch state poisoned");
    std::mem::take(&mut *guard)
}
