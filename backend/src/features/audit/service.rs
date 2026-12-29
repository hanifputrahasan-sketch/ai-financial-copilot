use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::{
    features::audit::{
        dto::{AuditLogItem, AuditLogQuery, NewAuditLog},
        error::map_audit_error,
        repository,
    },
    shared::error::AppError,
};

pub fn clamp_audit_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(50).clamp(1, 200)
}

pub async fn record_audit_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    entry: NewAuditLog,
) -> Result<i64, AppError> {
    repository::insert_in_tx(tx, &entry)
        .await
        .map_err(map_audit_error)
}

#[allow(dead_code)]
pub async fn record_audit_with_pool(pool: &PgPool, entry: NewAuditLog) -> Result<i64, AppError> {
    repository::insert_with_pool(pool, &entry)
        .await
        .map_err(map_audit_error)
}

pub async fn list_logs(
    pool: &PgPool,
    business_id: Uuid,
    query: AuditLogQuery,
) -> Result<Vec<AuditLogItem>, AppError> {
    let entity_type = query
        .entity_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let limit = clamp_audit_limit(query.limit);
    repository::list_audit_logs(pool, business_id, query.entity_id, entity_type, limit)
        .await
        .map_err(map_audit_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_audit_log_limit() {
        assert_eq!(clamp_audit_limit(None), 50);
        assert_eq!(clamp_audit_limit(Some(0)), 1);
        assert_eq!(clamp_audit_limit(Some(-10)), 1);
        assert_eq!(clamp_audit_limit(Some(500)), 200);
        assert_eq!(clamp_audit_limit(Some(25)), 25);
    }
}
