use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::features::{
    margin_copilot::calculator::{CashPnlResult, PeriodChange},
    master_data::MenuHppSummaryDto,
};

#[derive(Debug, Clone, Deserialize)]
pub struct LedgerQuery {
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
    pub category: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PnlQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct LedgerEntryDto {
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
    pub recorded_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DashboardSummaryResponse {
    pub opening_balance: Decimal,
    pub ending_cash_balance: Decimal,
    /// Cash-basis totals containing `hpp_kas` (strictly distinct from `menu_hpp_summaries[].hpp_menu`).
    pub cash_pnl_all_time: CashPnlResult,
    pub pending_review_count: i64,
    pub open_margin_alerts_count: i64,
    /// Recipe-based cost per portion (`hpp_menu`), strictly distinct from `hpp_kas`.
    pub menu_hpp_summaries: Vec<MenuHppSummaryDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PnlComparisonDto {
    pub previous_from: NaiveDate,
    pub previous_to: NaiveDate,
    pub income: PeriodChange,
    pub total_outflow: PeriodChange,
    pub hpp_kas: PeriodChange,
    pub opex: PeriodChange,
    pub net_profit: PeriodChange,
}

#[derive(Debug, Clone, Serialize)]
pub struct PnlReportResponse {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub current: CashPnlResult,
    pub previous: CashPnlResult,
    pub comparison: PnlComparisonDto,
}
