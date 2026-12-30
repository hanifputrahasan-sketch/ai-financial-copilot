use thiserror::Error;

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("missing required environment variable: {0}")]
    MissingVar(&'static str),
    #[error("invalid value for environment variable {var}: {reason}")]
    InvalidVar { var: &'static str, reason: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JwtMode {
    Hs256,
    Jwks,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LlmProvider {
    Gemini,
    OpenAiCompatible,
}

#[derive(Debug, Clone)]
pub struct SupabaseConfig {
    pub url: String,
    pub service_role_key: String,
    pub storage_bucket: String,
    pub jwt_mode: JwtMode,
    pub jwt_secret: Option<String>,
    pub jwt_audience: Option<String>,
    pub jwt_issuer: Option<String>,
}

impl SupabaseConfig {
    pub fn jwks_url(&self) -> String {
        format!(
            "{}/auth/v1/.well-known/jwks.json",
            self.url.trim_end_matches('/')
        )
    }
}

#[derive(Debug, Clone)]
pub struct LlmConfig {
    pub provider: LlmProvider,
    pub base_url: String,
    pub api_key: Option<String>,
    /// Intentionally has no hardcoded default model version in code.
    pub model: Option<String>,
    pub timeout_secs: u64,
    pub max_retries: u32,
    pub rate_limit_per_minute: u32,
    pub daily_quota_per_business: u32,
    /// `0` disables the global daily quota cap.
    pub global_daily_quota: u32,
    /// `0` omits `maxOutputTokens` / `max_tokens` from outbound requests.
    pub max_output_tokens: u32,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub app_host: String,
    pub app_port: u16,
    pub cors_allowed_origins: Vec<String>,
    pub max_upload_mb: usize,
    pub database_url: String,
    pub supabase: SupabaseConfig,
    pub llm: LlmConfig,
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup<F>(get: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let non_empty = |key: &str| {
            get(key)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };

        let required = |key: &'static str| non_empty(key).ok_or(ConfigError::MissingVar(key));

        let app_host = non_empty("APP_HOST").unwrap_or_else(|| "0.0.0.0".to_string());
        let app_port = parse_u16("APP_PORT", non_empty("APP_PORT"), 8080)?;
        let max_upload_mb = parse_positive_usize("MAX_UPLOAD_MB", non_empty("MAX_UPLOAD_MB"), 5)?;

        let cors_allowed_origins = non_empty("CORS_ALLOWED_ORIGINS")
            .map(|raw| {
                raw.split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        let database_url = required("DATABASE_URL")?;

        let supabase_url = required("SUPABASE_URL")?;
        let supabase_url_trimmed = supabase_url.trim_end_matches('/').to_string();
        let service_role_key = required("SUPABASE_SERVICE_ROLE_KEY")?;
        let storage_bucket =
            non_empty("SUPABASE_STORAGE_BUCKET").unwrap_or_else(|| "documents".to_string());

        let jwt_mode = match non_empty("SUPABASE_JWT_MODE")
            .unwrap_or_else(|| "jwks".to_string())
            .to_ascii_lowercase()
            .as_str()
        {
            "hs256" => JwtMode::Hs256,
            "jwks" => JwtMode::Jwks,
            other => {
                return Err(ConfigError::InvalidVar {
                    var: "SUPABASE_JWT_MODE",
                    reason: format!("expected 'hs256' or 'jwks', got '{other}'"),
                });
            }
        };

        let jwt_secret = non_empty("SUPABASE_JWT_SECRET");
        if jwt_mode == JwtMode::Hs256 && jwt_secret.is_none() {
            return Err(ConfigError::MissingVar("SUPABASE_JWT_SECRET"));
        }

        let jwt_audience = match non_empty("SUPABASE_JWT_AUD") {
            Some(v) => Some(v),
            None => Some("authenticated".to_string()),
        };
        let jwt_issuer = non_empty("SUPABASE_JWT_ISS")
            .or_else(|| Some(format!("{supabase_url_trimmed}/auth/v1")));

        let llm_provider = match non_empty("LLM_PROVIDER")
            .unwrap_or_else(|| "gemini".to_string())
            .to_ascii_lowercase()
            .as_str()
        {
            "gemini" => LlmProvider::Gemini,
            "openai_compatible" | "openai-compatible" => LlmProvider::OpenAiCompatible,
            other => {
                return Err(ConfigError::InvalidVar {
                    var: "LLM_PROVIDER",
                    reason: format!("expected 'gemini' or 'openai_compatible', got '{other}'"),
                });
            }
        };

        let llm_base_url = non_empty("LLM_BASE_URL").unwrap_or_else(|| match llm_provider {
            LlmProvider::Gemini => "https://generativelanguage.googleapis.com/v1beta".to_string(),
            LlmProvider::OpenAiCompatible => "https://api.openai.com/v1".to_string(),
        });

        let llm_timeout_secs =
            parse_positive_u64("LLM_TIMEOUT_SECS", non_empty("LLM_TIMEOUT_SECS"), 30)?;
        let llm_max_retries = parse_u32("LLM_MAX_RETRIES", non_empty("LLM_MAX_RETRIES"), 2)?;
        let llm_rate_limit_per_minute = parse_positive_u32(
            "LLM_RATE_LIMIT_PER_MINUTE",
            non_empty("LLM_RATE_LIMIT_PER_MINUTE"),
            10,
        )?;
        let llm_daily_quota_per_business = parse_positive_u32(
            "LLM_DAILY_QUOTA_PER_BUSINESS",
            non_empty("LLM_DAILY_QUOTA_PER_BUSINESS"),
            50,
        )?;
        let llm_global_daily_quota =
            parse_u32("LLM_GLOBAL_DAILY_QUOTA", non_empty("LLM_GLOBAL_DAILY_QUOTA"), 200)?;
        let llm_max_output_tokens =
            parse_u32("LLM_MAX_OUTPUT_TOKENS", non_empty("LLM_MAX_OUTPUT_TOKENS"), 4096)?;

        Ok(Self {
            app_host,
            app_port,
            cors_allowed_origins,
            max_upload_mb,
            database_url,
            supabase: SupabaseConfig {
                url: supabase_url_trimmed,
                service_role_key,
                storage_bucket,
                jwt_mode,
                jwt_secret,
                jwt_audience,
                jwt_issuer,
            },
            llm: LlmConfig {
                provider: llm_provider,
                base_url: llm_base_url.trim_end_matches('/').to_string(),
                api_key: non_empty("LLM_API_KEY"),
                model: non_empty("LLM_MODEL"),
                timeout_secs: llm_timeout_secs,
                max_retries: llm_max_retries,
                rate_limit_per_minute: llm_rate_limit_per_minute,
                daily_quota_per_business: llm_daily_quota_per_business,
                global_daily_quota: llm_global_daily_quota,
                max_output_tokens: llm_max_output_tokens,
            },
        })
    }

    pub fn max_upload_bytes(&self) -> usize {
        self.max_upload_mb.saturating_mul(1024 * 1024)
    }
}

fn parse_u16(var: &'static str, raw: Option<String>, default: u16) -> Result<u16, ConfigError> {
    match raw {
        None => Ok(default),
        Some(v) => v.parse::<u16>().map_err(|e| ConfigError::InvalidVar {
            var,
            reason: e.to_string(),
        }),
    }
}

fn parse_u32(var: &'static str, raw: Option<String>, default: u32) -> Result<u32, ConfigError> {
    match raw {
        None => Ok(default),
        Some(v) => v.parse::<u32>().map_err(|e| ConfigError::InvalidVar {
            var,
            reason: e.to_string(),
        }),
    }
}

fn parse_positive_u32(
    var: &'static str,
    raw: Option<String>,
    default: u32,
) -> Result<u32, ConfigError> {
    match raw {
        None => Ok(default),
        Some(v) => {
            let parsed = v.parse::<u32>().map_err(|e| ConfigError::InvalidVar {
                var,
                reason: e.to_string(),
            })?;
            if parsed == 0 {
                return Err(ConfigError::InvalidVar {
                    var,
                    reason: "must be greater than 0".to_string(),
                });
            }
            Ok(parsed)
        }
    }
}

fn parse_positive_u64(
    var: &'static str,
    raw: Option<String>,
    default: u64,
) -> Result<u64, ConfigError> {
    match raw {
        None => Ok(default),
        Some(v) => {
            let parsed = v.parse::<u64>().map_err(|e| ConfigError::InvalidVar {
                var,
                reason: e.to_string(),
            })?;
            if parsed == 0 {
                return Err(ConfigError::InvalidVar {
                    var,
                    reason: "must be greater than 0".to_string(),
                });
            }
            Ok(parsed)
        }
    }
}

fn parse_positive_usize(
    var: &'static str,
    raw: Option<String>,
    default: usize,
) -> Result<usize, ConfigError> {
    match raw {
        None => Ok(default),
        Some(v) => {
            let parsed = v.parse::<usize>().map_err(|e| ConfigError::InvalidVar {
                var,
                reason: e.to_string(),
            })?;
            if parsed == 0 {
                return Err(ConfigError::InvalidVar {
                    var,
                    reason: "must be greater than 0".to_string(),
                });
            }
            Ok(parsed)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn base_env() -> HashMap<&'static str, &'static str> {
        HashMap::from([
            ("DATABASE_URL", "postgres://user:pass@localhost:5432/db"),
            ("SUPABASE_URL", "https://example.supabase.co/"),
            ("SUPABASE_SERVICE_ROLE_KEY", "test-service-role"),
        ])
    }

    #[test]
    fn defaults_use_jwks_documents_and_gemini_without_hardcoded_model() {
        let env = base_env();
        let cfg = Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).unwrap();

        assert_eq!(cfg.supabase.url, "https://example.supabase.co");
        assert_eq!(cfg.supabase.storage_bucket, "documents");
        assert_eq!(cfg.supabase.jwt_mode, JwtMode::Jwks);
        assert_eq!(
            cfg.supabase.jwks_url(),
            "https://example.supabase.co/auth/v1/.well-known/jwks.json"
        );
        assert_eq!(cfg.max_upload_mb, 5);
        assert_eq!(cfg.max_upload_bytes(), 5 * 1024 * 1024);
        assert_eq!(cfg.llm.provider, LlmProvider::Gemini);
        assert_eq!(cfg.llm.model, None);
        assert_eq!(cfg.llm.api_key, None);
        assert_eq!(cfg.llm.rate_limit_per_minute, 10);
        assert_eq!(cfg.llm.daily_quota_per_business, 50);
        assert_eq!(cfg.llm.global_daily_quota, 200);
        assert_eq!(cfg.llm.max_output_tokens, 4096);
    }

    #[test]
    fn supports_llm_quota_overrides_and_disabling_global_cap_with_zero() {
        let mut env = base_env();
        env.insert("LLM_RATE_LIMIT_PER_MINUTE", "3");
        env.insert("LLM_DAILY_QUOTA_PER_BUSINESS", "12");
        env.insert("LLM_GLOBAL_DAILY_QUOTA", "0");
        env.insert("LLM_MAX_OUTPUT_TOKENS", "2048");

        let cfg = Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).unwrap();
        assert_eq!(cfg.llm.rate_limit_per_minute, 3);
        assert_eq!(cfg.llm.daily_quota_per_business, 12);
        assert_eq!(cfg.llm.global_daily_quota, 0);
        assert_eq!(cfg.llm.max_output_tokens, 2048);

        env.insert("LLM_RATE_LIMIT_PER_MINUTE", "0");
        assert!(Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).is_err());
    }

    #[test]
    fn hs256_requires_jwt_secret() {
        let mut env = base_env();
        env.insert("SUPABASE_JWT_MODE", "hs256");

        let err = Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).unwrap_err();
        assert!(matches!(err, ConfigError::MissingVar("SUPABASE_JWT_SECRET")));

        env.insert("SUPABASE_JWT_SECRET", "super-secret-for-test");
        let cfg = Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).unwrap();
        assert_eq!(cfg.supabase.jwt_mode, JwtMode::Hs256);
    }

    #[test]
    fn rejects_invalid_jwt_mode_and_llm_provider() {
        let mut env = base_env();
        env.insert("SUPABASE_JWT_MODE", "rs999");
        assert!(Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).is_err());

        let mut env = base_env();
        env.insert("LLM_PROVIDER", "unknown_provider");
        assert!(Config::from_lookup(|k| env.get(k).map(|v| (*v).to_string())).is_err());
    }
}
