use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct AlertListQuery {
    pub status: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct ActionProposalDto {
    pub id: Uuid,
    pub alert_id: Uuid,
    pub strategy_type: String,
    pub simulation_payload: serde_json::Value,
    pub draft_message: Option<String>,
    pub approval_status: String,
    pub decided_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct MarginAlertRow {
    pub id: Uuid,
    pub business_id: Uuid,
    pub menu_item_id: Uuid,
    pub menu_name: String,
    pub ledger_id: Uuid,
    pub channel: String,
    pub old_hpp: Decimal,
    pub new_hpp: Decimal,
    pub old_margin_pct: Decimal,
    pub new_margin_pct: Decimal,
    pub narrative: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MarginAlertDetailDto {
    #[serde(flatten)]
    pub alert: MarginAlertRow,
    pub proposals: Vec<ActionProposalDto>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ApproveProposalRequest {
    pub override_payload: Option<serde_json::Value>,
    pub supplier_discount_pct: Option<Decimal>,
    pub resolution_note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ApproveProposalResponse {
    pub alert: MarginAlertRow,
    pub proposal: ActionProposalDto,
    pub draft_generated_by_llm: bool,
    pub document_pipeline_status: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct AlertContextFacts {
    pub alert_id: Uuid,
    pub business_id: Uuid,
    pub menu_name: String,
    pub channel: String,
    pub old_hpp: Decimal,
    pub new_hpp: Decimal,
    pub old_margin_pct: Decimal,
    pub new_margin_pct: Decimal,
    pub ingredient_id: Option<Uuid>,
    pub ingredient_name: Option<String>,
    pub ingredient_base_unit: Option<String>,
    pub supplier_name: Option<String>,
    pub supplier_wa: Option<String>,
    pub avg_unit_cost: Option<Decimal>,
    pub document_id: Uuid,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct PurchaseStatsDto {
    pub purchase_count: i64,
    pub total_qty: Decimal,
    pub total_spent: Decimal,
}
