use sqlx::PgPool;
use uuid::Uuid;

use crate::features::copilot_chat::dto::CopilotMessageDto;

pub async fn insert_message(
    pool: &PgPool,
    business_id: Uuid,
    role: &str,
    content: &str,
) -> Result<CopilotMessageDto, sqlx::Error> {
    sqlx::query_as::<_, CopilotMessageDto>(
        "INSERT INTO copilot_messages (business_id, role, content) \
         VALUES ($1, $2, $3) \
         RETURNING id, business_id, role, content, created_at",
    )
    .bind(business_id)
    .bind(role)
    .bind(content)
    .fetch_one(pool)
    .await
}

pub async fn list_recent_messages(
    pool: &PgPool,
    business_id: Uuid,
    limit: i64,
) -> Result<Vec<CopilotMessageDto>, sqlx::Error> {
    let mut rows = sqlx::query_as::<_, CopilotMessageDto>(
        "SELECT id, business_id, role, content, created_at \
         FROM copilot_messages \
         WHERE business_id = $1 \
         ORDER BY created_at DESC, id DESC \
         LIMIT $2",
    )
    .bind(business_id)
    .bind(limit)
    .fetch_all(pool)
    .await?;

    rows.reverse();
    Ok(rows)
}
