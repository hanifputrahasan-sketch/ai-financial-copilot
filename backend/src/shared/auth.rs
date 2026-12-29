use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, HeaderMap},
};
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::shared::{
    config::{JwtMode, SupabaseConfig},
    error::AppError,
};

const JWKS_CACHE_TTL: Duration = Duration::from_secs(3600);

pub trait AuthState: Send + Sync {
    fn jwt_verifier(&self) -> &JwtVerifier;
    fn db(&self) -> &PgPool;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthContext {
    pub user_id: Uuid,
    pub business_id: Uuid,
    pub role: String,
}

/// Verified Supabase JWT identity before checking whether a `user_profiles` row exists.
/// Used exclusively by `POST /api/onboarding`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VerifiedJwt {
    pub user_id: Uuid,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct JwtClaims {
    pub sub: String,
    #[serde(default)]
    pub aud: Option<serde_json::Value>,
    #[serde(default)]
    pub iss: Option<String>,
    pub exp: usize,
}

#[derive(Debug, Default)]
struct JwksCache {
    fetched_at: Option<Instant>,
    jwks: Option<JwkSet>,
}

#[derive(Clone)]
pub struct JwtVerifier {
    config: SupabaseConfig,
    http: reqwest::Client,
    jwks_cache: Arc<RwLock<JwksCache>>,
}

impl JwtVerifier {
    pub fn new(config: SupabaseConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            config,
            http,
            jwks_cache: Arc::new(RwLock::new(JwksCache::default())),
        }
    }

    pub async fn verify_token(&self, token: &str) -> Result<Uuid, AppError> {
        let claims = match self.config.jwt_mode {
            JwtMode::Hs256 => self.verify_hs256(token)?,
            JwtMode::Jwks => self.verify_jwks(token).await?,
        };

        Uuid::parse_str(&claims.sub).map_err(|_| {
            AppError::unauthorized("INVALID_JWT_SUBJECT", "Claim 'sub' pada JWT bukan UUID valid.")
        })
    }

    fn base_validation(&self, algorithm: Algorithm) -> Validation {
        let mut validation = Validation::new(algorithm);
        validation.validate_exp = true;
        validation.leeway = 5;

        match &self.config.jwt_audience {
            Some(aud) if !aud.is_empty() => {
                validation.set_audience(&[aud.as_str()]);
            }
            _ => {
                validation.validate_aud = false;
            }
        }

        if let Some(iss) = &self.config.jwt_issuer {
            if !iss.is_empty() {
                validation.set_issuer(&[iss.as_str()]);
            }
        }

        validation
    }

    fn verify_hs256(&self, token: &str) -> Result<JwtClaims, AppError> {
        let secret = self.config.jwt_secret.as_deref().ok_or_else(|| {
            AppError::internal(
                "JWT_CONFIG_ERROR",
                "SUPABASE_JWT_SECRET belum dikonfigurasi untuk mode HS256.",
            )
        })?;

        let header = decode_header(token)
            .map_err(|_| AppError::unauthorized("INVALID_JWT", "Format JWT tidak valid."))?;
        if header.alg != Algorithm::HS256 {
            return Err(AppError::unauthorized(
                "INVALID_JWT_ALGORITHM",
                "Algoritma JWT tidak sesuai konfigurasi HS256.",
            ));
        }

        let key = DecodingKey::from_secret(secret.as_bytes());
        let validation = self.base_validation(Algorithm::HS256);

        decode::<JwtClaims>(token, &key, &validation)
            .map(|data| data.claims)
            .map_err(|_| {
                AppError::unauthorized("INVALID_JWT", "JWT tidak valid atau sudah kedaluwarsa.")
            })
    }

    async fn verify_jwks(&self, token: &str) -> Result<JwtClaims, AppError> {
        let header = decode_header(token)
            .map_err(|_| AppError::unauthorized("INVALID_JWT", "Format JWT tidak valid."))?;

        // Strictly allow asymmetric Supabase JWKS algorithms to prevent algorithm confusion.
        if !matches!(
            header.alg,
            Algorithm::RS256 | Algorithm::ES256 | Algorithm::EdDSA
        ) {
            return Err(AppError::unauthorized(
                "INVALID_JWT_ALGORITHM",
                "Algoritma JWT tidak diizinkan untuk mode JWKS.",
            ));
        }

        let kid = header.kid.as_deref().ok_or_else(|| {
            AppError::unauthorized("INVALID_JWT_KID", "Header 'kid' tidak ditemukan pada JWT.")
        })?;

        let jwk = match self.find_jwk(kid, false).await? {
            Some(found) => found,
            None => self.find_jwk(kid, true).await?.ok_or_else(|| {
                AppError::unauthorized(
                    "JWT_KEY_NOT_FOUND",
                    "Kunci verifikasi JWT tidak ditemukan di JWKS.",
                )
            })?,
        };

        let key = DecodingKey::from_jwk(&jwk).map_err(|_| {
            AppError::unauthorized("INVALID_JWK", "Kunci JWKS tidak dapat digunakan.")
        })?;

        let validation = self.base_validation(header.alg);
        decode::<JwtClaims>(token, &key, &validation)
            .map(|data| data.claims)
            .map_err(|_| {
                AppError::unauthorized("INVALID_JWT", "JWT tidak valid atau sudah kedaluwarsa.")
            })
    }

    async fn find_jwk(
        &self,
        kid: &str,
        force_refresh: bool,
    ) -> Result<Option<jsonwebtoken::jwk::Jwk>, AppError> {
        if !force_refresh {
            let guard = self.jwks_cache.read().await;
            if let (Some(fetched_at), Some(jwks)) = (guard.fetched_at, guard.jwks.as_ref()) {
                if fetched_at.elapsed() < JWKS_CACHE_TTL {
                    return Ok(jwks.find(kid).cloned());
                }
            }
        }

        let url = self.config.jwks_url();
        let response = self.http.get(&url).send().await.map_err(|err| {
            tracing::error!(error = %err, "failed to fetch Supabase JWKS");
            AppError::upstream(
                "JWKS_FETCH_FAILED",
                "Gagal mengambil kunci verifikasi JWT dari penyedia autentikasi.",
            )
        })?;

        if !response.status().is_success() {
            tracing::error!(status = %response.status(), "non-success response from Supabase JWKS");
            return Err(AppError::upstream(
                "JWKS_FETCH_FAILED",
                "Penyedia autentikasi mengembalikan respons error saat mengambil JWKS.",
            ));
        }

        let jwks = response.json::<JwkSet>().await.map_err(|err| {
            tracing::error!(error = %err, "failed to parse Supabase JWKS payload");
            AppError::upstream("JWKS_INVALID", "Respons JWKS tidak valid.")
        })?;

        let found = jwks.find(kid).cloned();
        let mut guard = self.jwks_cache.write().await;
        guard.fetched_at = Some(Instant::now());
        guard.jwks = Some(jwks);

        Ok(found)
    }
}

pub fn extract_bearer_token(headers: &HeaderMap) -> Result<&str, AppError> {
    let raw = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| {
            AppError::unauthorized(
                "MISSING_AUTH_HEADER",
                "Header Authorization Bearer wajib disertakan.",
            )
        })?;

    let (scheme, token) = raw.split_once(' ').ok_or_else(|| {
        AppError::unauthorized(
            "INVALID_AUTH_HEADER",
            "Format header Authorization harus 'Bearer <token>'.",
        )
    })?;

    if !scheme.eq_ignore_ascii_case("Bearer") || token.trim().is_empty() || token.contains(' ') {
        return Err(AppError::unauthorized(
            "INVALID_AUTH_HEADER",
            "Format header Authorization harus 'Bearer <token>'.",
        ));
    }

    Ok(token.trim())
}

pub async fn resolve_auth_context(pool: &PgPool, user_id: Uuid) -> Result<AuthContext, AppError> {
    let row = sqlx::query_as::<_, (Uuid, String)>(
        "SELECT business_id, role FROM user_profiles WHERE id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    let Some((business_id, role)) = row else {
        return Err(AppError::forbidden(
            "USER_PROFILE_NOT_FOUND",
            "Profil bisnis untuk akun ini tidak ditemukan.",
        ));
    };

    Ok(AuthContext {
        user_id,
        business_id,
        role,
    })
}

impl<S> FromRequestParts<S> for VerifiedJwt
where
    S: AuthState,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let token = extract_bearer_token(&parts.headers)?;
        let user_id = state.jwt_verifier().verify_token(token).await?;
        Ok(Self { user_id })
    }
}

impl<S> FromRequestParts<S> for AuthContext
where
    S: AuthState,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let jwt = VerifiedJwt::from_request_parts(parts, state).await?;
        resolve_auth_context(state.db(), jwt.user_id).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use chrono::Utc;
    use jsonwebtoken::{encode, EncodingKey, Header};

    fn hs256_config(secret: &str) -> SupabaseConfig {
        SupabaseConfig {
            url: "https://example.supabase.co".to_string(),
            service_role_key: "test-key".to_string(),
            storage_bucket: "documents".to_string(),
            jwt_mode: JwtMode::Hs256,
            jwt_secret: Some(secret.to_string()),
            jwt_audience: Some("authenticated".to_string()),
            jwt_issuer: Some("https://example.supabase.co/auth/v1".to_string()),
        }
    }

    fn make_token(secret: &str, claims: &JwtClaims) -> String {
        encode(
            &Header::new(Algorithm::HS256),
            claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap()
    }

    #[test]
    fn extracts_valid_bearer_token_and_rejects_malformed() {
        let mut headers = HeaderMap::new();
        assert!(extract_bearer_token(&headers).is_err());

        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Basic abc123"),
        );
        assert!(extract_bearer_token(&headers).is_err());

        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer token-123"),
        );
        assert_eq!(extract_bearer_token(&headers).unwrap(), "token-123");
    }

    #[tokio::test]
    async fn verifies_valid_hs256_token() {
        let user_id = Uuid::new_v4();
        let verifier = JwtVerifier::new(hs256_config("secret-123"));
        let claims = JwtClaims {
            sub: user_id.to_string(),
            aud: Some(serde_json::json!("authenticated")),
            iss: Some("https://example.supabase.co/auth/v1".to_string()),
            exp: (Utc::now().timestamp() + 3600) as usize,
        };

        let token = make_token("secret-123", &claims);
        assert_eq!(verifier.verify_token(&token).await.unwrap(), user_id);
    }

    #[tokio::test]
    async fn rejects_wrong_secret_expired_wrong_aud_and_invalid_sub() {
        let verifier = JwtVerifier::new(hs256_config("secret-123"));
        let future = (Utc::now().timestamp() + 3600) as usize;

        let wrong_secret = make_token(
            "other-secret",
            &JwtClaims {
                sub: Uuid::new_v4().to_string(),
                aud: Some(serde_json::json!("authenticated")),
                iss: Some("https://example.supabase.co/auth/v1".to_string()),
                exp: future,
            },
        );
        assert!(verifier.verify_token(&wrong_secret).await.is_err());

        let expired = make_token(
            "secret-123",
            &JwtClaims {
                sub: Uuid::new_v4().to_string(),
                aud: Some(serde_json::json!("authenticated")),
                iss: Some("https://example.supabase.co/auth/v1".to_string()),
                exp: (Utc::now().timestamp() - 30) as usize,
            },
        );
        assert!(verifier.verify_token(&expired).await.is_err());

        let wrong_aud = make_token(
            "secret-123",
            &JwtClaims {
                sub: Uuid::new_v4().to_string(),
                aud: Some(serde_json::json!("anon")),
                iss: Some("https://example.supabase.co/auth/v1".to_string()),
                exp: future,
            },
        );
        assert!(verifier.verify_token(&wrong_aud).await.is_err());

        let bad_sub = make_token(
            "secret-123",
            &JwtClaims {
                sub: "not-a-uuid".to_string(),
                aud: Some(serde_json::json!("authenticated")),
                iss: Some("https://example.supabase.co/auth/v1".to_string()),
                exp: future,
            },
        );
        assert!(verifier.verify_token(&bad_sub).await.is_err());
    }

    #[tokio::test]
    async fn jwks_mode_rejects_hs256_algorithm_confusion() {
        let mut cfg = hs256_config("secret-123");
        cfg.jwt_mode = JwtMode::Jwks;
        cfg.jwt_secret = None;
        let verifier = JwtVerifier::new(cfg);

        let token = make_token(
            "secret-123",
            &JwtClaims {
                sub: Uuid::new_v4().to_string(),
                aud: Some(serde_json::json!("authenticated")),
                iss: Some("https://example.supabase.co/auth/v1".to_string()),
                exp: (Utc::now().timestamp() + 3600) as usize,
            },
        );
        let err = verifier.verify_token(&token).await.unwrap_err();
        assert_eq!(err.error_code, "INVALID_JWT_ALGORITHM");
    }
}
