use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};

use crate::{
    features::copilot_chat::{
        dto::{ChatHistoryQuery, CopilotMessageDto, SendChatRequest, SendChatResponse},
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new().route(
        "/copilot/chat",
        get(list_messages_handler).post(send_message_handler),
    )
}

async fn list_messages_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<ChatHistoryQuery>,
) -> Result<Json<Vec<CopilotMessageDto>>, AppError> {
    Ok(Json(
        service::list_messages(&state.db, auth.business_id, query).await?,
    ))
}

async fn send_message_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<SendChatRequest>,
) -> Result<Json<SendChatResponse>, AppError> {
    Ok(Json(
        service::send_message(&state.db, &state.llm, auth.business_id, &req.message).await?,
    ))
}
