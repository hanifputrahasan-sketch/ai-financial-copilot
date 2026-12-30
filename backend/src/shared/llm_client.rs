use reqwest::StatusCode as ReqwestStatus;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{str::FromStr, sync::Arc, time::Duration};
use uuid::Uuid;

use crate::shared::{
    config::{LlmConfig, LlmProvider},
    error::AppError,
    llm_limiter::{LlmQuotaLimits, LlmQuotaLimiter, QuotaExceeded, QuotaTicket},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InlineMedia {
    pub mime_type: String,
    pub base64_data: String,
}

#[derive(Debug, Clone)]
pub struct LlmRequest {
    pub system_prompt: Option<String>,
    pub user_prompt: String,
    pub media: Vec<InlineMedia>,
    pub expect_json: bool,
}

#[derive(Debug, Clone)]
pub struct LlmResponse {
    pub raw_text: String,
    pub provider: LlmProvider,
    pub model: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LlmTokenUsage {
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub total_tokens: Option<u64>,
}

#[derive(Clone)]
pub struct LlmClient {
    config: LlmConfig,
    http: reqwest::Client,
    limiter: Arc<LlmQuotaLimiter>,
}

impl LlmClient {
    pub fn new(config: LlmConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(config.timeout_secs))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let limiter = Arc::new(LlmQuotaLimiter::new(LlmQuotaLimits {
            rate_limit_per_minute: config.rate_limit_per_minute,
            daily_quota_per_business: config.daily_quota_per_business,
            global_daily_quota: config.global_daily_quota,
        }));

        Self {
            config,
            http,
            limiter,
        }
    }

    pub fn provider(&self) -> LlmProvider {
        self.config.provider
    }

    /// Reserves one LLM quota unit for `business_id` or returns HTTP 429 (`AppError`).
    pub fn acquire_quota(&self, business_id: Uuid) -> Result<QuotaTicket, AppError> {
        self.limiter
            .try_acquire(business_id)
            .map_err(QuotaExceeded::into_app_error)
    }

    /// Reserves one LLM quota unit and returns structured limit metadata (for graceful async degradation).
    pub fn try_acquire_quota_raw(&self, business_id: Uuid) -> Result<QuotaTicket, QuotaExceeded> {
        self.limiter.try_acquire(business_id)
    }

    /// Returns a previously acquired slot when a pre-LLM step fails before calling the provider.
    pub fn release_quota(&self, ticket: QuotaTicket) {
        self.limiter.release(ticket);
    }

    fn require_credentials(&self) -> Result<(&str, &str), AppError> {
        let api_key = self.config.api_key.as_deref().ok_or_else(|| {
            AppError::internal("LLM_NOT_CONFIGURED", "LLM_API_KEY belum dikonfigurasi.")
        })?;
        let model = self.config.model.as_deref().ok_or_else(|| {
            AppError::internal("LLM_NOT_CONFIGURED", "LLM_MODEL belum dikonfigurasi.")
        })?;
        Ok((api_key, model))
    }

    fn endpoint_url(&self, model: &str) -> String {
        let base = self.config.base_url.trim_end_matches('/');
        match self.config.provider {
            LlmProvider::Gemini => format!("{base}/models/{model}:generateContent"),
            LlmProvider::OpenAiCompatible => format!("{base}/chat/completions"),
        }
    }

    pub async fn generate(&self, req: &LlmRequest) -> Result<LlmResponse, AppError> {
        let (api_key, model) = self.require_credentials()?;
        let url = self.endpoint_url(model);
        let body = self.build_body(req, model);

        let max_attempts = self.config.max_retries.saturating_add(1);
        let mut last_err = None;

        for attempt in 0..max_attempts {
            if attempt > 0 {
                let backoff_ms = 250u64.saturating_mul(1u64 << attempt.min(5));
                tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            }

            let mut request_builder = self.http.post(&url).json(&body);
            request_builder = match self.config.provider {
                // Pass Gemini key in header instead of URL query parameter to avoid log leaks.
                LlmProvider::Gemini => request_builder.header("x-goog-api-key", api_key),
                LlmProvider::OpenAiCompatible => request_builder.bearer_auth(api_key),
            };

            match request_builder.send().await {
                Ok(resp) => {
                    let status = resp.status();
                    if status.is_success() {
                        let json_value = resp.json::<serde_json::Value>().await.map_err(|err| {
                            tracing::error!(error = %err, "failed to parse LLM JSON response");
                            AppError::upstream(
                                "LLM_INVALID_RESPONSE",
                                "Respons JSON dari layanan LLM tidak dapat dibaca.",
                            )
                        })?;
                        if let Some(usage) = extract_token_usage(self.config.provider, &json_value) {
                            tracing::info!(
                                provider = ?self.config.provider,
                                model = %model,
                                input_tokens = usage.input_tokens,
                                output_tokens = usage.output_tokens,
                                total_tokens = usage.total_tokens,
                                "LLM usage metadata"
                            );
                        }
                        let raw_text = self.extract_text(&json_value)?;
                        return Ok(LlmResponse {
                            raw_text,
                            provider: self.config.provider,
                            model: model.to_string(),
                        });
                    }

                    let retryable =
                        status == ReqwestStatus::TOO_MANY_REQUESTS || status.is_server_error();
                    let err = AppError::upstream(
                        "LLM_REQUEST_FAILED",
                        format!("Layanan LLM mengembalikan status HTTP {}.", status.as_u16()),
                    );
                    if !retryable || attempt + 1 >= max_attempts {
                        tracing::error!(status = %status, attempt, "LLM request failed");
                        return Err(err);
                    }
                    last_err = Some(err);
                }
                Err(err) => {
                    tracing::warn!(error = %err, attempt, "LLM transport error");
                    let app_err = if err.is_timeout() {
                        AppError::upstream("LLM_TIMEOUT", "Permintaan ke layanan LLM kehabisan waktu.")
                    } else {
                        AppError::upstream("LLM_REQUEST_FAILED", "Gagal menghubungi layanan LLM.")
                    };
                    if attempt + 1 >= max_attempts {
                        return Err(app_err);
                    }
                    last_err = Some(app_err);
                }
            }
        }

        Err(last_err.unwrap_or_else(|| {
            AppError::upstream("LLM_REQUEST_FAILED", "Gagal menghubungi layanan LLM.")
        }))
    }

    fn build_body(&self, req: &LlmRequest, model: &str) -> serde_json::Value {
        match self.config.provider {
            LlmProvider::Gemini => {
                let mut parts = vec![json!({ "text": req.user_prompt })];
                for item in &req.media {
                    parts.push(json!({
                        "inline_data": {
                            "mime_type": item.mime_type,
                            "data": item.base64_data,
                        }
                    }));
                }

                let mut body = json!({
                    "contents": [{ "role": "user", "parts": parts }],
                });
                if let Some(sys) = &req.system_prompt {
                    body["system_instruction"] = json!({
                        "parts": [{ "text": sys }],
                    });
                }
                let mut gen_config = serde_json::Map::new();
                if req.expect_json {
                    gen_config.insert("response_mime_type".to_string(), json!("application/json"));
                }
                if self.config.max_output_tokens > 0 {
                    gen_config
                        .entry("maxOutputTokens".to_string())
                        .or_insert_with(|| json!(self.config.max_output_tokens));
                }
                if !gen_config.is_empty() {
                    body["generationConfig"] = serde_json::Value::Object(gen_config);
                }
                body
            }
            LlmProvider::OpenAiCompatible => {
                let mut messages = Vec::new();
                if let Some(sys) = &req.system_prompt {
                    messages.push(json!({ "role": "system", "content": sys }));
                }
                if req.media.is_empty() {
                    messages.push(json!({ "role": "user", "content": req.user_prompt }));
                } else {
                    let mut content = vec![json!({ "type": "text", "text": req.user_prompt })];
                    for item in &req.media {
                        content.push(json!({
                            "type": "image_url",
                            "image_url": {
                                "url": format!("data:{};base64,{}", item.mime_type, item.base64_data),
                            }
                        }));
                    }
                    messages.push(json!({ "role": "user", "content": content }));
                }

                let mut body = json!({
                    "model": model,
                    "messages": messages,
                });
                if req.expect_json {
                    body["response_format"] = json!({ "type": "json_object" });
                }
                if self.config.max_output_tokens > 0 && body.get("max_tokens").is_none() {
                    body["max_tokens"] = json!(self.config.max_output_tokens);
                }
                body
            }
        }
    }

    fn extract_text(&self, payload: &serde_json::Value) -> Result<String, AppError> {
        let extracted = match self.config.provider {
            LlmProvider::Gemini => payload
                .pointer("/candidates/0/content/parts/0/text")
                .and_then(|v| v.as_str()),
            LlmProvider::OpenAiCompatible => payload
                .pointer("/choices/0/message/content")
                .and_then(|v| v.as_str()),
        };

        extracted.map(str::to_string).ok_or_else(|| {
            AppError::upstream(
                "LLM_EMPTY_RESPONSE",
                "Layanan LLM tidak mengembalikan teks output.",
            )
        })
    }
}

/// Extracts integer token counts from Gemini `usageMetadata` or OpenAI `usage`.
pub fn extract_token_usage(
    provider: LlmProvider,
    payload: &serde_json::Value,
) -> Option<LlmTokenUsage> {
    let usage = match provider {
        LlmProvider::Gemini => {
            let meta = payload.get("usageMetadata")?;
            LlmTokenUsage {
                input_tokens: meta.get("promptTokenCount").and_then(|v| v.as_u64()),
                output_tokens: meta.get("candidatesTokenCount").and_then(|v| v.as_u64()),
                total_tokens: meta.get("totalTokenCount").and_then(|v| v.as_u64()),
            }
        }
        LlmProvider::OpenAiCompatible => {
            let meta = payload.get("usage")?;
            LlmTokenUsage {
                input_tokens: meta.get("prompt_tokens").and_then(|v| v.as_u64()),
                output_tokens: meta.get("completion_tokens").and_then(|v| v.as_u64()),
                total_tokens: meta.get("total_tokens").and_then(|v| v.as_u64()),
            }
        }
    };

    if usage.input_tokens.is_none() && usage.output_tokens.is_none() && usage.total_tokens.is_none()
    {
        None
    } else {
        Some(usage)
    }
}

/// Strips optional ```json ... ``` markdown fences and parses JSON strictly.
pub fn parse_json_payload(raw_text: &str) -> Result<serde_json::Value, AppError> {
    let trimmed = raw_text.trim();
    let candidate = if let Some(rest) = trimmed.strip_prefix("```") {
        let without_lang = rest
            .strip_prefix("json")
            .or_else(|| rest.strip_prefix("JSON"))
            .unwrap_or(rest);
        without_lang
            .trim()
            .strip_suffix("```")
            .unwrap_or(without_lang)
            .trim()
    } else {
        trimmed
    };

    serde_json::from_str::<serde_json::Value>(candidate).map_err(|_| {
        AppError::upstream(
            "LLM_INVALID_JSON",
            "Output JSON dari layanan LLM tidak valid.",
        )
    })
}

/// Strictly converts a JSON value into `Decimal` without ever using `f32`/`f64`.
/// Accepts quoted decimal strings (e.g. `"-210000.00"`) or exact integer JSON numbers.
/// Explicitly rejects non-integer JSON floating-point numbers.
pub fn parse_strict_json_decimal(
    value: &serde_json::Value,
    field_name: &str,
) -> Result<Decimal, String> {
    match value {
        serde_json::Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() || trimmed.contains('_') {
                return Err(format!("invalid decimal string for '{field_name}': '{s}'"));
            }
            Decimal::from_str(trimmed)
                .map_err(|_| format!("invalid decimal string for '{field_name}': '{s}'"))
        }
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Ok(Decimal::from(i))
            } else if let Some(u) = n.as_u64() {
                Ok(Decimal::from(u))
            } else {
                Err(format!(
                    "floating-point JSON number rejected for '{field_name}'; must be string or integer"
                ))
            }
        }
        other => Err(format!(
            "expected decimal string or integer for '{field_name}', got {other}"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_config(provider: LlmProvider, model: Option<&str>, api_key: Option<&str>) -> LlmConfig {
        let base_url = match provider {
            LlmProvider::Gemini => "https://generativelanguage.googleapis.com/v1beta/",
            LlmProvider::OpenAiCompatible => "https://api.example.com/v1/",
        };
        LlmConfig {
            provider,
            base_url: base_url.to_string(),
            api_key: api_key.map(str::to_string),
            model: model.map(str::to_string),
            timeout_secs: 15,
            max_retries: 0,
            rate_limit_per_minute: 10,
            daily_quota_per_business: 50,
            global_daily_quota: 200,
            max_output_tokens: 4096,
        }
    }

    #[test]
    fn builds_provider_endpoint_urls_without_trailing_slash_duplication() {
        let gemini = LlmClient::new(test_config(
            LlmProvider::Gemini,
            Some("configured-model"),
            Some("test-key"),
        ));
        assert_eq!(
            gemini.endpoint_url("configured-model"),
            "https://generativelanguage.googleapis.com/v1beta/models/configured-model:generateContent"
        );

        let openai = LlmClient::new(test_config(
            LlmProvider::OpenAiCompatible,
            Some("configured-model"),
            Some("test-key"),
        ));
        assert_eq!(
            openai.endpoint_url("configured-model"),
            "https://api.example.com/v1/chat/completions"
        );
    }

    #[test]
    fn fails_when_model_or_api_key_is_missing() {
        let missing_model = LlmClient::new(test_config(
            LlmProvider::Gemini,
            None,
            Some("test-key"),
        ));
        assert!(missing_model.require_credentials().is_err());

        let missing_key = LlmClient::new(test_config(
            LlmProvider::Gemini,
            Some("configured-model"),
            None,
        ));
        assert!(missing_key.require_credentials().is_err());
    }

    #[test]
    fn parses_json_fences_and_rejects_float_numbers_for_decimal() {
        let fenced = "```json\n{\"total_amount\": \"-210000.50\", \"qty\": 5, \"bad\": 12.34}\n```";
        let val = parse_json_payload(fenced).unwrap();
        assert_eq!(
            parse_strict_json_decimal(&val["total_amount"], "total_amount").unwrap(),
            Decimal::from_str("-210000.50").unwrap()
        );
        assert_eq!(
            parse_strict_json_decimal(&val["qty"], "qty").unwrap(),
            Decimal::from(5)
        );
        assert!(parse_strict_json_decimal(&val["bad"], "bad").is_err());
    }

    #[test]
    fn applies_max_output_tokens_and_extracts_integer_usage_metadata() {
        let gemini = LlmClient::new(test_config(
            LlmProvider::Gemini,
            Some("configured-model"),
            Some("test-key"),
        ));
        let body_plain = gemini.build_body(
            &LlmRequest {
                system_prompt: None,
                user_prompt: "Halo".to_string(),
                media: Vec::new(),
                expect_json: false,
            },
            "configured-model",
        );
        assert_eq!(body_plain["generationConfig"]["maxOutputTokens"], json!(4096));

        let body_json = gemini.build_body(
            &LlmRequest {
                system_prompt: None,
                user_prompt: "Halo".to_string(),
                media: Vec::new(),
                expect_json: true,
            },
            "configured-model",
        );
        assert_eq!(
            body_json["generationConfig"]["response_mime_type"],
            json!("application/json")
        );
        assert_eq!(body_json["generationConfig"]["maxOutputTokens"], json!(4096));

        let usage = extract_token_usage(
            LlmProvider::Gemini,
            &json!({
                "usageMetadata": {
                    "promptTokenCount": 120,
                    "candidatesTokenCount": 45,
                    "totalTokenCount": 165
                }
            }),
        )
        .unwrap();
        assert_eq!(usage.input_tokens, Some(120));
        assert_eq!(usage.output_tokens, Some(45));
        assert_eq!(usage.total_tokens, Some(165));
    }
}
