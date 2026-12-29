use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActorType {
    Agent,
    Human,
    System,
}

impl ActorType {
    pub fn as_str(&self) -> &'static str {
        match self {
            ActorType::Agent => "AGENT",
            ActorType::Human => "HUMAN",
            ActorType::System => "SYSTEM",
        }
    }
}

#[derive(Debug, Clone)]
pub struct NewAuditLog {
    pub business_id: Uuid,
    pub actor_type: ActorType,
    pub entity_type: String,
    pub entity_id: Uuid,
    pub action: String,
    pub before_state: Option<serde_json::Value>,
    pub after_state: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AuditLogQuery {
    pub entity_id: Option<Uuid>,
    pub entity_type: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct AuditLogItem {
    pub id: i64,
    pub business_id: Uuid,
    pub actor_type: String,
    pub entity_type: String,
    pub entity_id: Uuid,
    pub action: String,
    pub before_state: Option<serde_json::Value>,
    pub after_state: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}
