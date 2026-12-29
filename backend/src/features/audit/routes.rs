use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};

use crate::{
    features::audit::{
        dto::{AuditLogItem, AuditLogQuery},
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new().route("/audit-logs", get(list_audit_logs_handler))
}

async fn list_audit_logs_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<AuditLogQuery>,
) -> Result<Json<Vec<AuditLogItem>>, AppError> {
    let items = service::list_logs(&state.db, auth.business_id, query).await?;
    Ok(Json(items))
}
