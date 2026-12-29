use chrono::NaiveDate;
use rust_decimal::Decimal;
use sqlx::PgPool;
use uuid::Uuid;

use crate::features::ledger::dto::LedgerEntryDto;

pub async fn list_ledger_entries(
    pool: &PgPool,
    business_id: Uuid,
    from: Option<NaiveDate>,
    to: Option<NaiveDate>,
    category: Option<&str>,
    limit: i64,
) -> Result<Vec<LedgerEntryDto>, sqlx::Error> {
    sqlx::query_as::<_, LedgerEntryDto>(
        "SELECT id, business_id, source_staging_id, idempotency_key, category, tx_date, \
                ingredient_id, qty, unit_cost, total_amount, recorded_at \
         FROM ledger_entries \
         WHERE business_id = $1 \
           AND ($2::date IS NULL OR tx_date >= $2) \
           AND ($3::date IS NULL OR tx_date <= $3) \
           AND ($4::text IS NULL OR LOWER(TRIM(category)) = LOWER(TRIM($4))) \
         ORDER BY tx_date DESC, recorded_at DESC, id DESC \
         LIMIT $5",
    )
    .bind(business_id)
    .bind(from)
    .bind(to)
    .bind(category)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn fetch_business_balance_and_settings(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<(Decimal, serde_json::Value), sqlx::Error> {
    sqlx::query_as::<_, (Decimal, serde_json::Value)>(
        "SELECT opening_balance, settings FROM businesses WHERE id = $1",
    )
    .bind(business_id)
    .fetch_one(pool)
    .await
}

pub async fn fetch_signed_cash_sum(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Decimal, sqlx::Error> {
    sqlx::query_scalar::<_, Decimal>(
        "SELECT COALESCE(SUM(total_amount), 0) \
         FROM ledger_entries \
         WHERE business_id = $1",
    )
    .bind(business_id)
    .fetch_one(pool)
    .await
}

/// Returns `(income, total_outflow_magnitude, hpp_kas_magnitude)` for optional `[from, to]` range.
pub async fn fetch_cash_pnl_aggregates(
    pool: &PgPool,
    business_id: Uuid,
    from: Option<NaiveDate>,
    to: Option<NaiveDate>,
) -> Result<(Decimal, Decimal, Decimal), sqlx::Error> {
    sqlx::query_as::<_, (Decimal, Decimal, Decimal)>(
        "SELECT \
            COALESCE(SUM(CASE WHEN total_amount > 0 THEN total_amount ELSE 0 END), 0), \
            COALESCE(SUM(CASE WHEN total_amount < 0 THEN -total_amount ELSE 0 END), 0), \
            COALESCE(SUM(CASE WHEN total_amount < 0 AND LOWER(TRIM(category)) IN ('bahan baku', 'kemasan') THEN -total_amount ELSE 0 END), 0) \
         FROM ledger_entries \
         WHERE business_id = $1 \
           AND ($2::date IS NULL OR tx_date >= $2) \
           AND ($3::date IS NULL OR tx_date <= $3)",
    )
    .bind(business_id)
    .bind(from)
    .bind(to)
    .fetch_one(pool)
    .await
}

pub async fn count_pending_review(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) \
         FROM staging_transactions \
         WHERE business_id = $1 AND review_status = 'PENDING_REVIEW'",
    )
    .bind(business_id)
    .fetch_one(pool)
    .await
}

pub async fn count_open_margin_alerts(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) \
         FROM margin_alerts \
         WHERE business_id = $1 AND status = 'OPEN'",
    )
    .bind(business_id)
    .fetch_one(pool)
    .await
}
