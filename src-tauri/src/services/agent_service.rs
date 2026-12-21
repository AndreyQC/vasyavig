//! HTTP/SSE-транспорт ассистента (Phase 8.1).
//!
//! Сеть — POST на endpoint модели по `api_format`:
//! - `openai_chat` — `{base_url}/chat/completions`, Bearer (дефолт);
//! - `anthropic_messages` — `{base_url}/messages`, `x-api-key`, заголовок
//!   `anthropic-version`;
//! - `openai_responses` — `{base_url}/responses`.
//!
//! `api_path` — явный override пути; в `base_url` допускается как корень API,
//! так и полный endpoint (суффикс добавляется, только если его ещё нет).
//! Никаких shell/FS-операций здесь нет.
//!
//! - `base_url`/`api_key`/значения `headers` могут быть
//!   `crypto__<ENV>__<ciphertext>` и расшифровываются ключом из env;
//!   plain-значения тоже принимаются.
//! - Сырые байты ответа уходят во фронтенд через `Channel` (SSE-парсинг —
//!   на фронте, толерантный к границам чанков).
//! - Отмена — флагом run id: проверяется перед отправкой каждого чанка.
//! - Таймаут/лимит размера ответа защищают от зависшего endpoint'а.

use crate::services::crypto;
use futures_util::StreamExt;
use serde::Serialize;
use std::collections::HashMap;
use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;

/// Как часто проверяем флаг отмены, пока ждём ответ/чанк.
const CANCEL_POLL_MS: u64 = 200;

/// Ошибка отмены, которую фронтенд отличает от обычного сбоя.
pub const CANCELED: &str = "cancelled";

const DEFAULT_TIMEOUT_MS: u64 = 60_000;
const MIN_TIMEOUT_MS: u64 = 1_000;
const MAX_TIMEOUT_MS: u64 = 600_000;
const CONNECT_TIMEOUT_SECS: u64 = 10;
/// Тело HTTP-ошибки обрезаем: не тащим мегабайты в UI/логи.
const MAX_ERROR_BODY: usize = 4 * 1024;
/// Суммарный лимит SSE-ответа одного запуска.
const MAX_STREAM_BYTES: usize = 8 * 1024 * 1024;

/// Один чанк ответа: сырые байты, фронтенд сам режет на SSE-строки.
/// `end: true` — маркер конца потока: Tauri доставляет крупные сообщения
/// канала асинхронно (fetch), и без маркера фронтенд успевает закрыть буфер
/// раньше ответа (T4, D-4).
#[derive(Clone, Serialize)]
pub struct StreamChunk {
    pub data: Vec<u8>,
    pub end: bool,
}

/// Реестр активных запусков для отмены.
pub struct AgentService {
    runs: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl AgentService {
    pub fn new() -> Self {
        Self {
            runs: Mutex::new(HashMap::new()),
        }
    }

    fn register(&self, run_id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut runs = self
            .runs
            .lock()
            .map_err(|_| "agent state poisoned".to_string())?;
        if runs.contains_key(run_id) {
            return Err(format!("Запуск {run_id} уже активен"));
        }
        let token = Arc::new(AtomicBool::new(false));
        runs.insert(run_id.to_string(), token.clone());
        Ok(token)
    }

    fn unregister(&self, run_id: &str) {
        if let Ok(mut runs) = self.runs.lock() {
            runs.remove(run_id);
        }
    }

    /// Устанавливает флаг отмены. false — запуска с таким id уже нет.
    pub fn cancel_run(&self, run_id: &str) -> bool {
        let Ok(runs) = self.runs.lock() else {
            return false;
        };
        match runs.get(run_id) {
            Some(token) => {
                token.store(true, Ordering::SeqCst);
                true
            }
            None => false,
        }
    }

    /// POST в OpenAI-совместимый endpoint; байты ответа — в `on_event`.
    ///
    /// `self: Arc<Self>`, чтобы guard снял регистрацию запуска на любом выходе
    /// (в том числе при early-return по ошибке/отмене).
    pub async fn stream_chat(
        self: Arc<Self>,
        run_id: String,
        base_url: String,
        api_key: String,
        body: serde_json::Value,
        timeout_ms: Option<u64>,
        api_format: Option<String>,
        api_path: Option<String>,
        auth: Option<String>,
        anthropic_version: Option<String>,
        headers: Option<HashMap<String, String>>,
        on_event: Channel<StreamChunk>,
    ) -> Result<(), String> {
        let cancel_token = self.register(&run_id)?;
        let _guard = RunGuard {
            service: Arc::clone(&self),
            run_id: run_id.clone(),
        };

        let base_url =
            crypto::resolve_value(&base_url).map_err(|e| format!("Ошибка base_url: {e}"))?;
        let api_key =
            crypto::resolve_value(&api_key).map_err(|e| format!("Ошибка api_key: {e}"))?;
        let format = api_format.unwrap_or_else(|| "openai_chat".to_string());
        let url = build_endpoint(&base_url, &format, api_path.as_deref())?;

        let timeout = Duration::from_millis(
            timeout_ms
                .unwrap_or(DEFAULT_TIMEOUT_MS)
                .clamp(MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
        );
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
            .timeout(timeout)
            .build()
            .map_err(|e| format!("Не удалось создать HTTP-клиент: {e}"))?;

        let request = apply_auth_and_headers(
            client.post(&url).json(&body),
            &format,
            &api_key,
            auth.as_deref(),
            anthropic_version.as_deref(),
            headers.as_ref(),
        )?;

        let response = wait_cancellable(request.send(), &cancel_token)
            .await?
            .map_err(|e| {
                if e.is_timeout() {
                    "Таймаут запроса к модели".to_string()
                } else if e.is_connect() {
                    "Не удалось подключиться к endpoint модели".to_string()
                } else {
                    format!("HTTP-запрос упал: {e}")
                }
            })?;

        let status = response.status();
        if !status.is_success() {
            let bytes = response.bytes().await.unwrap_or_default();
            let limit = bytes.len().min(MAX_ERROR_BODY);
            let text = String::from_utf8_lossy(&bytes[..limit]);
            return Err(format!("HTTP {status}: {}", text.trim()));
        }

        let mut stream = response.bytes_stream();
        let mut total = 0usize;
        loop {
            let Some(chunk) = wait_cancellable(stream.next(), &cancel_token).await? else {
                break;
            };
            if cancel_token.load(Ordering::SeqCst) {
                return Err(CANCELED.to_string());
            }
            let bytes = chunk.map_err(|e| format!("Чтение стрима: {e}"))?;
            total += bytes.len();
            if total > MAX_STREAM_BYTES {
                return Err("Ответ модели превысил допустимый размер".to_string());
            }
            on_event
                .send(StreamChunk {
                    data: bytes.to_vec(),
                    end: false,
                })
                .map_err(|e| format!("Отправка чанка: {e}"))?;
        }
        // Маркер конца потока: фронтенд ждёт его, чтобы закрыть буфер ответа.
        on_event
            .send(StreamChunk {
                data: Vec::new(),
                end: true,
            })
            .map_err(|e| format!("Отправка маркера конца: {e}"))?;

        if cancel_token.load(Ordering::SeqCst) {
            return Err(CANCELED.to_string());
        }
        Ok(())
    }
}

impl Default for AgentService {
    fn default() -> Self {
        Self::new()
    }
}

struct RunGuard {
    service: Arc<AgentService>,
    run_id: String,
}

impl Drop for RunGuard {
    fn drop(&mut self) {
        self.service.unregister(&self.run_id);
    }
}

/// Ждёт future, но раз в CANCEL_POLL_MS проверяет флаг отмены — чтобы
/// `cancel_run` срабатывал и на «зависшем» endpoint'е до истечения таймаута.
async fn wait_cancellable<T, F>(future: F, cancel: &AtomicBool) -> Result<T, String>
where
    F: Future<Output = T>,
{
    tokio::pin!(future);
    loop {
        tokio::select! {
            value = &mut future => return Ok(value),
            _ = tokio::time::sleep(Duration::from_millis(CANCEL_POLL_MS)) => {
                if cancel.load(Ordering::SeqCst) {
                    return Err(CANCELED.to_string());
                }
            }
        }
    }
}

const DEFAULT_ANTHROPIC_VERSION: &str = "2023-06-01";

fn default_suffix(api_format: &str) -> &'static str {
    match api_format {
        "anthropic_messages" => "/messages",
        "openai_responses" => "/responses",
        _ => "/chat/completions",
    }
}

fn validate_base_url(base_url: &str) -> Result<String, String> {
    let base = base_url.trim();
    if base.is_empty() {
        return Err("Пустой base_url модели".to_string());
    }
    if base.contains(char::is_whitespace) || base.contains('?') || base.contains('#') {
        return Err("base_url не должен содержать пробелы, query или fragment".to_string());
    }
    let lower = base.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return Err("base_url должен начинаться с http:// или https://".to_string());
    }
    Ok(base.to_string())
}

/// Endpoint по формату: `api_path` (override) → дефолтный суффикс формата,
/// если его ещё нет в `base_url` (база может быть полным endpoint'ом).
fn build_endpoint(
    base_url: &str,
    api_format: &str,
    api_path: Option<&str>,
) -> Result<String, String> {
    let base = validate_base_url(base_url)?;
    let base = base.trim_end_matches('/');
    if let Some(path) = api_path.map(str::trim).filter(|p| !p.is_empty()) {
        return Ok(if path.starts_with('/') {
            format!("{base}{path}")
        } else {
            format!("{base}/{path}")
        });
    }
    let suffix = default_suffix(api_format);
    if base.ends_with(suffix) {
        Ok(base.to_string())
    } else {
        Ok(format!("{base}{suffix}"))
    }
}

/// Авторизация и заголовки: `bearer` (дефолт) / `x-api-key` (дефолт для
/// `anthropic_messages`), `anthropic-version`, доп. `headers` провайдера/модели.
fn apply_auth_and_headers(
    request: reqwest::RequestBuilder,
    api_format: &str,
    api_key: &str,
    auth: Option<&str>,
    anthropic_version: Option<&str>,
    headers: Option<&HashMap<String, String>>,
) -> Result<reqwest::RequestBuilder, String> {
    let mut request = request;
    let key = api_key.trim();
    if !key.is_empty() {
        let kind = auth
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(if api_format == "anthropic_messages" {
                "x_api_key"
            } else {
                "bearer"
            });
        request = if kind == "x_api_key" {
            request.header("x-api-key", key)
        } else {
            request.bearer_auth(key)
        };
    }
    if api_format == "anthropic_messages" {
        let version = anthropic_version
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_ANTHROPIC_VERSION);
        request = request.header("anthropic-version", version);
    }
    if let Some(map) = headers {
        for (raw_name, raw_value) in map {
            let name = raw_name.trim();
            if name.is_empty() {
                continue;
            }
            let value = crypto::resolve_value(raw_value)
                .map_err(|e| format!("Ошибка заголовка {name}: {e}"))?;
            if value.trim().is_empty() {
                continue;
            }
            let header_name = reqwest::header::HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| format!("Некорректное имя заголовка: {name}"))?;
            let header_value = reqwest::header::HeaderValue::from_str(&value)
                .map_err(|_| format!("Некорректное значение заголовка: {name}"))?;
            request = request.header(header_name, header_value);
        }
    }
    Ok(request)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_chat_url() {
        assert_eq!(
            build_endpoint("https://llm.example/v1", "openai_chat", None).unwrap(),
            "https://llm.example/v1/chat/completions"
        );
        assert_eq!(
            build_endpoint("https://llm.example/v1/", "openai_chat", None).unwrap(),
            "https://llm.example/v1/chat/completions"
        );
        assert!(build_endpoint("ftp://llm.example/v1", "openai_chat", None).is_err());
        assert!(build_endpoint("https://llm.example/v1?x=1", "openai_chat", None).is_err());
        assert!(build_endpoint("https://llm.example/v1 #frag", "openai_chat", None).is_err());
        assert!(build_endpoint("", "openai_chat", None).is_err());
    }

    #[test]
    fn builds_endpoint_per_format() {
        assert_eq!(
            build_endpoint("https://llm.example/v1", "openai_chat", None).unwrap(),
            "https://llm.example/v1/chat/completions"
        );
        assert_eq!(
            build_endpoint("https://opencode.ai/inference/go/anthropic/v1", "anthropic_messages", None)
                .unwrap(),
            "https://opencode.ai/inference/go/anthropic/v1/messages"
        );
        // Полный endpoint в base_url — суффикс не дублируется.
        assert_eq!(
            build_endpoint("https://api.deepseek.com/anthropic/v1/messages", "anthropic_messages", None)
                .unwrap(),
            "https://api.deepseek.com/anthropic/v1/messages"
        );
        assert_eq!(
            build_endpoint("https://opencode.ai/zen/v1", "openai_responses", None).unwrap(),
            "https://opencode.ai/zen/v1/responses"
        );
        // api_path — явный override (со слешем и без).
        assert_eq!(
            build_endpoint("https://gw.example/api/v1/", "anthropic_messages", Some("/custom/chat"))
                .unwrap(),
            "https://gw.example/api/v1/custom/chat"
        );
        assert_eq!(
            build_endpoint("https://gw.example/api/v1", "openai_chat", Some("custom/chat")).unwrap(),
            "https://gw.example/api/v1/custom/chat"
        );
        assert!(build_endpoint("https://llm.example/v1", "openai_chat", Some("   ")).is_ok());
    }

    fn request_headers(
        api_format: &str,
        api_key: &str,
        auth: Option<&str>,
        anthropic_version: Option<&str>,
        headers: Option<&HashMap<String, String>>,
    ) -> reqwest::header::HeaderMap {
        let client = reqwest::Client::new();
        apply_auth_and_headers(
            client.post("https://llm.example/messages"),
            api_format,
            api_key,
            auth,
            anthropic_version,
            headers,
        )
        .unwrap()
        .build()
        .unwrap()
        .headers()
        .clone()
    }

    #[test]
    fn applies_auth_and_headers_per_format() {
        // openai_chat: Bearer по умолчанию, без anthropic-version.
        let h = request_headers("openai_chat", "secret", None, None, None);
        assert_eq!(h.get("authorization").unwrap(), "Bearer secret");
        assert!(h.get("anthropic-version").is_none());

        // anthropic_messages: x-api-key и anthropic-version по умолчанию.
        let h = request_headers("anthropic_messages", "secret", None, None, None);
        assert_eq!(h.get("x-api-key").unwrap(), "secret");
        assert!(h.get("authorization").is_none());
        assert_eq!(h.get("anthropic-version").unwrap(), "2023-06-01");

        // явные override: bearer + своя версия + кастомный заголовок.
        let mut extra = HashMap::new();
        extra.insert("x-opencode-session".to_string(), "ses-1".to_string());
        extra.insert("x-empty".to_string(), "  ".to_string());
        let h = request_headers(
            "anthropic_messages",
            "secret",
            Some("bearer"),
            Some("2024-01-01"),
            Some(&extra),
        );
        assert_eq!(h.get("authorization").unwrap(), "Bearer secret");
        assert!(h.get("x-api-key").is_none());
        assert_eq!(h.get("anthropic-version").unwrap(), "2024-01-01");
        assert_eq!(h.get("x-opencode-session").unwrap(), "ses-1");
        assert!(h.get("x-empty").is_none());

        // пустой api_key — без auth-заголовка.
        let h = request_headers("openai_chat", "  ", None, None, None);
        assert!(h.get("authorization").is_none());
    }

    #[test]
    fn register_cancel_and_unregister() {
        let service = AgentService::new();
        let token = service.register("run-1").unwrap();
        assert!(!token.load(Ordering::SeqCst));
        assert!(service.register("run-1").is_err());

        assert!(service.cancel_run("run-1"));
        assert!(token.load(Ordering::SeqCst));
        assert!(!service.cancel_run("unknown"));

        service.unregister("run-1");
        assert!(!service.cancel_run("run-1"));
    }
}
