use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct StagingListQuery {
    pub status: Option<String>,
    pub document_id: Option<Uuid>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct StagingTransactionDto {
    pub id: Uuid,
    pub document_id: Uuid,
    pub business_id: Uuid,
    pub ingredient_id: Option<Uuid>,
    pub category: Option<String>,
    pub tx_date: Option<NaiveDate>,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub total_amount: Option<Decimal>,
    pub extracted_payload: serde_json::Value,
    pub field_confidences: serde_json::Value,
    pub flag_reasons: serde_json::Value,
    pub review_status: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct LedgerEntryRecord {
    pub id: Uuid,
    pub business_id: Uuid,
    pub source_staging_id: Uuid,
    pub idempotency_key: String,
    pub category: String,
    pub tx_date: NaiveDate,
    pub ingredient_id: Option<Uuid>,
    pub qty: Option<Decimal>,
    pub unit_cost: Option<Decimal>,
    pub total_amount: Decimal,
}

/// Matches PRD Section 6 `POST /api/staging/{id}/approve` payload.
/// Never accepts `business_id` from client input.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ApproveStagingRequest {
    pub ingredient_id: Option<Uuid>,
    pub tx_date: Option<NaiveDate>,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub total_amount: Option<Decimal>,
    pub category: Option<String>,
    pub resolution_note: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct RejectStagingRequest {
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateManualStagingRequest {
    pub tx_date: NaiveDate,
    /// `"INCOME"` or `"EXPENSE"` (case-insensitive). Backend applies sign to `amount`.
    pub direction: String,
    /// Strictly positive decimal amount (`> 0`). Never send negative amounts here.
    pub amount: Decimal,
    pub category: String,
    pub description: Option<String>,
    pub merchant_name: Option<String>,
    pub notes: Option<String>,
    pub payment_method: Option<String>,
    pub ingredient_id: Option<Uuid>,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ApproveStagingResponse {
    pub staging: StagingTransactionDto,
    pub ledger_entry: LedgerEntryRecord,
    pub updated_avg_unit_cost: Option<Decimal>,
    pub margin_alert_ids: Vec<Uuid>,
    pub document_pipeline_status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RejectStagingResponse {
    pub staging: StagingTransactionDto,
    pub document_pipeline_status: String,
}
