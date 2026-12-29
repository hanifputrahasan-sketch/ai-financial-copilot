use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct DocumentDto {
    pub id: Uuid,
    pub business_id: Uuid,
    pub source_type: String,
    pub storage_path: String,
    pub checksum_sha256: String,
    pub pipeline_status: String,
    pub error_message: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DocumentListQuery {
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UploadDocumentResponse {
    pub document_id: Uuid,
    pub source_type: String,
    pub checksum_sha256: String,
    pub pipeline_status: String,
    pub total_rows: usize,
    pub auto_approved_count: usize,
    pub pending_review_count: usize,
    pub row_error_count: usize,
    pub margin_alert_ids: Vec<Uuid>,
}
