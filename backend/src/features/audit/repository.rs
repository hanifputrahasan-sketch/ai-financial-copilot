use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::features::audit::dto::{AuditLogItem, NewAuditLog};

pub async fn insert_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    entry: &NewAuditLog,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "INSERT INTO audit_logs \
            (business_id, actor_type, entity_type, entity_id, action, before_state, after_state) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         RETURNING id",
    )
    .bind(entry.business_id)
    .bind(entry.actor_type.as_str())
    .bind(&entry.entity_type)
    .bind(entry.entity_id)
    .bind(&entry.action)
    .bind(&entry.before_state)
    .bind(&entry.after_state)
    .fetch_one(&mut **tx)
    .await
}

pub async fn insert_with_pool(pool: &PgPool, entry: &NewAuditLog) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "INSERT INTO audit_logs \
            (business_id, actor_type, entity_type, entity_id, action, before_state, after_state) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) \
         RETURNING id",
    )
    .bind(entry.business_id)
    .bind(entry.actor_type.as_str())
    .bind(&entry.entity_type)
    .bind(entry.entity_id)
    .bind(&entry.action)
    .bind(&entry.before_state)
    .bind(&entry.after_state)
    .fetch_one(pool)
    .await
}

pub async fn list_audit_logs(
    pool: &PgPool,
    business_id: Uuid,
    entity_id: Option<Uuid>,
    entity_type: Option<&str>,
    limit: i64,
) -> Result<Vec<AuditLogItem>, sqlx::Error> {
    sqlx::query_as::<_, AuditLogItem>(
        "SELECT id, business_id, actor_type, entity_type, entity_id, action, \
                before_state, after_state, created_at \
         FROM audit_logs \
         WHERE business_id = $1 \
           AND ($2::uuid IS NULL OR entity_id = $2) \
           AND ($3::text IS NULL OR entity_type = $3) \
         ORDER BY created_at DESC, id DESC \
         LIMIT $4",
    )
    .bind(business_id)
    .bind(entity_id)
    .bind(entity_type)
    .bind(limit)
    .fetch_all(pool)
    .await
}
