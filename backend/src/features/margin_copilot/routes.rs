use axum::{
    extract::{Path, Query, State},
    routing::{get, post},
    Json, Router,
};
use uuid::Uuid;

use crate::{
    features::margin_copilot::{
        dto::{
            ActionProposalDto, AlertListQuery, ApproveProposalRequest, ApproveProposalResponse,
            MarginAlertDetailDto,
        },
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/alerts", get(list_alerts_handler))
        .route("/alerts/{id}", get(get_alert_handler))
        .route("/alerts/{id}/dismiss", post(dismiss_alert_handler))
        .route(
            "/alerts/{id}/proposals/{pid}/approve",
            post(approve_proposal_handler),
        )
        .route(
            "/alerts/{id}/proposals/{pid}/reject",
            post(reject_proposal_handler),
        )
}

async fn list_alerts_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<AlertListQuery>,
) -> Result<Json<Vec<MarginAlertDetailDto>>, AppError> {
    Ok(Json(
        service::list_alerts(&state.db, auth.business_id, query).await?,
    ))
}

async fn get_alert_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<MarginAlertDetailDto>, AppError> {
    Ok(Json(
        service::get_alert_detail(&state.db, auth.business_id, id).await?,
    ))
}

async fn dismiss_alert_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<MarginAlertDetailDto>, AppError> {
    Ok(Json(
        service::dismiss_alert(&state.db, &state.events, auth.business_id, id).await?,
    ))
}

async fn approve_proposal_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path((alert_id, proposal_id)): Path<(Uuid, Uuid)>,
    body: Option<Json<ApproveProposalRequest>>,
) -> Result<Json<ApproveProposalResponse>, AppError> {
    let req = body.map(|Json(v)| v).unwrap_or_default();
    Ok(Json(
        service::approve_proposal(
            &state.db,
            &state.llm,
            &state.events,
            auth.business_id,
            alert_id,
            proposal_id,
            req,
        )
        .await?,
    ))
}

async fn reject_proposal_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path((alert_id, proposal_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<ActionProposalDto>, AppError> {
    Ok(Json(
        service::reject_proposal(&state.db, auth.business_id, alert_id, proposal_id).await?,
    ))
}
