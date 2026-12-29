use axum::{
    extract::State,
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};

use crate::{
    features::auth::{
        dto::{OnboardingRequest, ProfileResponse, UpdateProfileRequest},
        service,
    },
    shared::{
        auth::{AuthContext, VerifiedJwt},
        error::AppError,
    },
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/me", get(me_handler))
        .route("/onboarding", post(onboarding_handler))
        .route("/profile", get(get_profile_handler).patch(update_profile_handler))
}

async fn me_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ProfileResponse>, AppError> {
    let profile = service::get_profile(&state.db, &auth).await?;
    Ok(Json(profile))
}

async fn onboarding_handler(
    State(state): State<AppState>,
    jwt: VerifiedJwt,
    Json(req): Json<OnboardingRequest>,
) -> Result<(StatusCode, Json<ProfileResponse>), AppError> {
    let profile = service::onboard_user(&state.db, jwt.user_id, req).await?;
    Ok((StatusCode::CREATED, Json(profile)))
}

async fn get_profile_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<ProfileResponse>, AppError> {
    let profile = service::get_profile(&state.db, &auth).await?;
    Ok(Json(profile))
}

async fn update_profile_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<UpdateProfileRequest>,
) -> Result<Json<ProfileResponse>, AppError> {
    let profile = service::update_profile(&state.db, &auth, req).await?;
    Ok(Json(profile))
}
