use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};

use crate::{
    features::ledger::{
        dto::{
            DashboardSummaryResponse, LedgerEntryDto, LedgerQuery, PnlQuery, PnlReportResponse,
        },
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/ledger", get(list_ledger_handler))
        .route("/dashboard/summary", get(dashboard_summary_handler))
        .route("/reports/pnl", get(pnl_report_handler))
}

async fn list_ledger_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<LedgerQuery>,
) -> Result<Json<Vec<LedgerEntryDto>>, AppError> {
    Ok(Json(
        service::list_entries(&state.db, auth.business_id, query).await?,
    ))
}

async fn dashboard_summary_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<DashboardSummaryResponse>, AppError> {
    Ok(Json(
        service::get_dashboard_summary(&state.db, auth.business_id).await?,
    ))
}

async fn pnl_report_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<PnlQuery>,
) -> Result<Json<PnlReportResponse>, AppError> {
    Ok(Json(
        service::get_pnl_report(&state.db, auth.business_id, query).await?,
    ))
}
