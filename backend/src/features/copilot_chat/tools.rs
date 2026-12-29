use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    features::{
        ledger::{
            dto::{LedgerQuery, PnlQuery},
            service as ledger_service,
        },
        margin_copilot::{dto::AlertListQuery, service as copilot_service},
        master_data::service as master_data_service,
        review::{dto::StagingListQuery, service as review_service},
    },
    shared::error::AppError,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReadOnlyTool {
    GetCashSummary,
    ListMenuMargins,
    ListOpenMarginAlerts,
    ListPendingStaging,
    GetPnlRange,
    GetRecentLedger,
    GetIngredientCosts,
}

impl ReadOnlyTool {
    pub fn as_str(&self) -> &'static str {
        match self {
            ReadOnlyTool::GetCashSummary => "get_cash_summary",
            ReadOnlyTool::ListMenuMargins => "list_menu_margins",
            ReadOnlyTool::ListOpenMarginAlerts => "list_open_margin_alerts",
            ReadOnlyTool::ListPendingStaging => "list_pending_staging",
            ReadOnlyTool::GetPnlRange => "get_pnl_range",
            ReadOnlyTool::GetRecentLedger => "get_recent_ledger",
            ReadOnlyTool::GetIngredientCosts => "get_ingredient_costs",
        }
    }
}

/// Strictly validates LLM-selected tool calls against the read-only allowlist.
/// Rejects raw SQL payloads, write verbs, and any unknown tool names.
pub fn parse_and_validate_tool_call(
    tool_name: &str,
    tool_args: &Value,
) -> Result<ReadOnlyTool, String> {
    let normalized = tool_name.trim().to_ascii_lowercase();
    let tool = match normalized.as_str() {
        "get_cash_summary" => ReadOnlyTool::GetCashSummary,
        "list_menu_margins" => ReadOnlyTool::ListMenuMargins,
        "list_open_margin_alerts" => ReadOnlyTool::ListOpenMarginAlerts,
        "list_pending_staging" => ReadOnlyTool::ListPendingStaging,
        "get_pnl_range" => ReadOnlyTool::GetPnlRange,
        "get_recent_ledger" => ReadOnlyTool::GetRecentLedger,
        "get_ingredient_costs" => ReadOnlyTool::GetIngredientCosts,
        other => return Err(format!("tool '{other}' tidak diizinkan (hanya tool baca-saja)")),
    };

    if let Some(obj) = tool_args.as_object() {
        for forbidden_key in ["sql", "query", "raw_sql", "statement", "business_id"] {
            if obj.contains_key(forbidden_key) {
                return Err(format!(
                    "argumen '{forbidden_key}' dilarang pada tool baca-saja"
                ));
            }
        }
    } else if !tool_args.is_null() {
        return Err("tool_args harus berupa objek JSON atau null".to_string());
    }

    Ok(tool)
}

pub fn tool_catalog_description() -> &'static str {
    "Daftar tool baca-saja (WAJIB pilih dari daftar ini; dilarang menulis SQL): \
     1) get_cash_summary {} — saldo kas akhir, hpp_kas, opex, net_profit, assume_hpp. \
     2) list_menu_margins {} — daftar hpp_menu, food cost %, margin offline & online. \
     3) list_open_margin_alerts {} — daftar margin_alerts berstatus OPEN beserta 3 proposal. \
     4) list_pending_staging {} — daftar staging_transactions berstatus PENDING_REVIEW. \
     5) get_pnl_range {\"from\":\"YYYY-MM-DD\",\"to\":\"YYYY-MM-DD\"} — laba rugi basis kas per rentang tanggal. \
     6) get_recent_ledger {\"limit\":10} — transaksi terbaru buku besar (maks 50). \
     7) get_ingredient_costs {} — daftar bahan baku aktif & avg_unit_cost terbaru."
}

pub async fn execute_read_only_tool(
    pool: &PgPool,
    business_id: Uuid,
    tool: ReadOnlyTool,
    args: &Value,
) -> Result<Value, AppError> {
    match tool {
        ReadOnlyTool::GetCashSummary => {
            let summary = ledger_service::get_dashboard_summary(pool, business_id).await?;
            Ok(serde_json::to_value(summary).unwrap_or_default())
        }
        ReadOnlyTool::ListMenuMargins => {
            let menus = master_data_service::list_menus(pool, business_id).await?;
            Ok(serde_json::to_value(menus).unwrap_or_default())
        }
        ReadOnlyTool::ListOpenMarginAlerts => {
            let alerts = copilot_service::list_alerts(
                pool,
                business_id,
                AlertListQuery {
                    status: Some("OPEN".to_string()),
                    limit: Some(20),
                },
            )
            .await?;
            Ok(serde_json::to_value(alerts).unwrap_or_default())
        }
        ReadOnlyTool::ListPendingStaging => {
            let rows = review_service::list_staging(
                pool,
                business_id,
                StagingListQuery {
                    status: Some("PENDING_REVIEW".to_string()),
                    document_id: None,
                    limit: Some(20),
                },
            )
            .await?;
            Ok(serde_json::to_value(rows).unwrap_or_default())
        }
        ReadOnlyTool::GetPnlRange => {
            let from_raw = args
                .get("from")
                .and_then(Value::as_str)
                .ok_or_else(|| AppError::bad_request("INVALID_TOOL_ARGS", "Argumen 'from' wajib ada."))?;
            let to_raw = args
                .get("to")
                .and_then(Value::as_str)
                .ok_or_else(|| AppError::bad_request("INVALID_TOOL_ARGS", "Argumen 'to' wajib ada."))?;
            let from = NaiveDate::parse_from_str(from_raw, "%Y-%m-%d").map_err(|_| {
                AppError::bad_request("INVALID_TOOL_ARGS", "Format 'from' harus YYYY-MM-DD.")
            })?;
            let to = NaiveDate::parse_from_str(to_raw, "%Y-%m-%d").map_err(|_| {
                AppError::bad_request("INVALID_TOOL_ARGS", "Format 'to' harus YYYY-MM-DD.")
            })?;
            let report = ledger_service::get_pnl_report(pool, business_id, PnlQuery { from, to }).await?;
            Ok(serde_json::to_value(report).unwrap_or_default())
        }
        ReadOnlyTool::GetRecentLedger => {
            let limit = args
                .get("limit")
                .and_then(Value::as_i64)
                .unwrap_or(10)
                .clamp(1, 50);
            let rows = ledger_service::list_entries(
                pool,
                business_id,
                LedgerQuery {
                    from: None,
                    to: None,
                    category: None,
                    limit: Some(limit),
                },
            )
            .await?;
            Ok(serde_json::to_value(rows).unwrap_or_default())
        }
        ReadOnlyTool::GetIngredientCosts => {
            let items = master_data_service::list_ingredients(pool, business_id).await?;
            Ok(serde_json::to_value(items).unwrap_or_default())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_read_only_tools_and_blocks_raw_sql_or_business_id_override() {
        assert_eq!(
            parse_and_validate_tool_call("get_cash_summary", &serde_json::json!({})).unwrap(),
            ReadOnlyTool::GetCashSummary
        );
        assert_eq!(
            parse_and_validate_tool_call("GET_PNL_RANGE", &serde_json::json!({"from": "2026-12-01", "to": "2026-12-29"})).unwrap(),
            ReadOnlyTool::GetPnlRange
        );

        assert!(parse_and_validate_tool_call("delete_ledger_entry", &serde_json::json!({})).is_err());
        assert!(parse_and_validate_tool_call("execute_sql", &serde_json::json!({"sql": "DROP TABLE ledger_entries"})).is_err());
        assert!(parse_and_validate_tool_call("get_cash_summary", &serde_json::json!({"sql": "SELECT 1"})).is_err());
        assert!(parse_and_validate_tool_call("get_cash_summary", &serde_json::json!({"business_id": "other-tenant"})).is_err());
    }
}
