use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use uuid::Uuid;

use crate::{
    features::review::{
        dto::{
            ApproveStagingRequest, ApproveStagingResponse, CreateManualStagingRequest,
            RejectStagingRequest, RejectStagingResponse, StagingListQuery, StagingTransactionDto,
        },
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/staging", get(list_staging_handler))
        .route("/staging/manual", post(create_manual_staging_handler))
        .route("/staging/{id}", get(get_staging_handler))
        .route("/staging/{id}/approve", post(approve_staging_handler))
        .route("/staging/{id}/reject", post(reject_staging_handler))
}

async fn create_manual_staging_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<CreateManualStagingRequest>,
) -> Result<(StatusCode, Json<StagingTransactionDto>), AppError> {
    let created =
        service::create_manual_staging(&state.db, &state.events, auth.business_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn list_staging_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<StagingListQuery>,
) -> Result<Json<Vec<StagingTransactionDto>>, AppError> {
    Ok(Json(
        service::list_staging(&state.db, auth.business_id, query).await?,
    ))
}

async fn get_staging_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<StagingTransactionDto>, AppError> {
    Ok(Json(
        service::get_staging(&state.db, auth.business_id, id).await?,
    ))
}

async fn approve_staging_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
    Json(req): Json<ApproveStagingRequest>,
) -> Result<Json<ApproveStagingResponse>, AppError> {
    Ok(Json(
        service::approve_staging(&state.db, &state.events, auth.business_id, id, req).await?,
    ))
}

async fn reject_staging_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
    body: Option<Json<RejectStagingRequest>>,
) -> Result<Json<RejectStagingResponse>, AppError> {
    let req = body.map(|Json(v)| v).unwrap_or_default();
    Ok(Json(
        service::reject_staging(&state.db, &state.events, auth.business_id, id, req).await?,
    ))
}
