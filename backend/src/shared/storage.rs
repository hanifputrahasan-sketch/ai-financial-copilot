use reqwest::header::CONTENT_TYPE;
use sha2::{Digest, Sha256};
use std::time::Duration;

use crate::shared::{config::SupabaseConfig, error::AppError};

#[derive(Debug, Clone)]
pub struct UploadResult {
    pub storage_path: String,
    pub checksum_sha256: String,
}

#[derive(Clone)]
pub struct StorageClient {
    supabase_url: String,
    service_role_key: String,
    bucket: String,
    http: reqwest::Client,
}

impl StorageClient {
    pub fn new(config: &SupabaseConfig) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            supabase_url: config.url.trim_end_matches('/').to_string(),
            service_role_key: config.service_role_key.clone(),
            bucket: config.storage_bucket.clone(),
            http,
        }
    }

    pub fn bucket(&self) -> &str {
        &self.bucket
    }

    pub async fn upload_bytes(
        &self,
        object_path: &str,
        bytes: Vec<u8>,
        content_type: &str,
    ) -> Result<UploadResult, AppError> {
        let clean_path = sanitize_object_path(object_path)?;
        let checksum_sha256 = sha256_hex(&bytes);
        let url = format!(
            "{}/storage/v1/object/{}/{}",
            self.supabase_url, self.bucket, clean_path
        );

        let response = self
            .http
            .post(&url)
            .bearer_auth(&self.service_role_key)
            .header("apikey", &self.service_role_key)
            .header("x-upsert", "false")
            .header(CONTENT_TYPE, content_type)
            .body(bytes)
            .send()
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "failed to upload object to Supabase Storage");
                AppError::upstream(
                    "STORAGE_UPLOAD_FAILED",
                    "Gagal mengunggah file ke penyimpanan dokumen.",
                )
            })?;

        if !response.status().is_success() {
            tracing::error!(status = %response.status(), "Supabase Storage upload rejected");
            return Err(AppError::upstream(
                "STORAGE_UPLOAD_FAILED",
                "Penyimpanan dokumen menolak permintaan unggah.",
            ));
        }

        Ok(UploadResult {
            storage_path: clean_path,
            checksum_sha256,
        })
    }

    pub async fn download_bytes(&self, object_path: &str) -> Result<Vec<u8>, AppError> {
        let clean_path = sanitize_object_path(object_path)?;
        let url = format!(
            "{}/storage/v1/object/authenticated/{}/{}",
            self.supabase_url, self.bucket, clean_path
        );

        let response = self
            .http
            .get(&url)
            .bearer_auth(&self.service_role_key)
            .header("apikey", &self.service_role_key)
            .send()
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "failed to download object from Supabase Storage");
                AppError::upstream(
                    "STORAGE_DOWNLOAD_FAILED",
                    "Gagal mengunduh file dari penyimpanan dokumen.",
                )
            })?;

        if !response.status().is_success() {
            tracing::error!(status = %response.status(), "Supabase Storage download failed");
            return Err(AppError::upstream(
                "STORAGE_DOWNLOAD_FAILED",
                "File tidak dapat diunduh dari penyimpanan dokumen.",
            ));
        }

        let bytes = response.bytes().await.map_err(|err| {
            tracing::error!(error = %err, "failed to read Supabase Storage response body");
            AppError::upstream(
                "STORAGE_DOWNLOAD_FAILED",
                "Gagal membaca isi file dari penyimpanan dokumen.",
            )
        })?;

        Ok(bytes.to_vec())
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn sanitize_object_path(raw: &str) -> Result<String, AppError> {
    if raw.is_empty() || raw.starts_with('/') || raw.ends_with('/') || raw.contains('\\') {
        return Err(AppError::bad_request(
            "INVALID_STORAGE_PATH",
            "Path penyimpanan dokumen tidak valid.",
        ));
    }

    let mut clean_segments = Vec::new();
    for seg in raw.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(AppError::bad_request(
                "INVALID_STORAGE_PATH",
                "Path penyimpanan dokumen tidak valid.",
            ));
        }
        if !seg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        {
            return Err(AppError::bad_request(
                "INVALID_STORAGE_PATH",
                "Path penyimpanan dokumen mengandung karakter yang tidak diizinkan.",
            ));
        }
        clean_segments.push(seg);
    }

    Ok(clean_segments.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_deterministic_sha256_hex() {
        assert_eq!(
            sha256_hex(b"hello"),
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
    }

    #[test]
    fn sanitizes_valid_paths_and_rejects_traversal() {
        assert_eq!(
            sanitize_object_path("biz_1/2026/nota-01.jpg").unwrap(),
            "biz_1/2026/nota-01.jpg"
        );
        assert!(sanitize_object_path("../secret.jpg").is_err());
        assert!(sanitize_object_path("biz_1/../other/nota.jpg").is_err());
        assert!(sanitize_object_path("/leading.jpg").is_err());
        assert!(sanitize_object_path("biz_1//nota.jpg").is_err());
        assert!(sanitize_object_path("biz_1\\nota.jpg").is_err());
        assert!(sanitize_object_path("biz_1/nota?.jpg").is_err());
    }
}
