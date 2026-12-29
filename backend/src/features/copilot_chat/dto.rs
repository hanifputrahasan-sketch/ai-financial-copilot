use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct ChatHistoryQuery {
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SendChatRequest {
    pub message: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct CopilotMessageDto {
    pub id: Uuid,
    pub business_id: Uuid,
    pub role: String,
    pub content: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SendChatResponse {
    pub user_message: CopilotMessageDto,
    pub assistant_message: CopilotMessageDto,
    pub tools_used: Vec<String>,
}
