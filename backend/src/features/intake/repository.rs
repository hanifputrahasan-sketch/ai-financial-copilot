use chrono::NaiveDate;
use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::features::{
    intake::dto::DocumentDto,
    review::rules::{DuplicateContext, DuplicateKey},
};

pub async fn insert_document(
    pool: &PgPool,
    id: Uuid,
    business_id: Uuid,
    source_type: &str,
    storage_path: &str,
    checksum_sha256: &str,
) -> Result<DocumentDto, sqlx::Error> {
    sqlx::query_as::<_, DocumentDto>(
        "INSERT INTO raw_documents \
            (id, business_id, source_type, storage_path, checksum_sha256, pipeline_status) \
         VALUES ($1, $2, $3, $4, $5, 'UPLOADED') \
         RETURNING id, business_id, source_type, storage_path, checksum_sha256, \
                   pipeline_status, error_message, created_at",
    )
    .bind(id)
    .bind(business_id)
    .bind(source_type)
    .bind(storage_path)
    .bind(checksum_sha256)
    .fetch_one(pool)
    .await
}

pub async fn mark_document_failed(
    pool: &PgPool,
    business_id: Uuid,
    document_id: Uuid,
    error_message: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE raw_documents \
         SET pipeline_status = 'EXTRACTION_FAILED', error_message = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(document_id)
    .bind(business_id)
    .bind(error_message)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_document_status_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
    status: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE raw_documents \
         SET pipeline_status = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(document_id)
    .bind(business_id)
    .bind(status)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn list_documents(
    pool: &PgPool,
    business_id: Uuid,
    limit: i64,
) -> Result<Vec<DocumentDto>, sqlx::Error> {
    sqlx::query_as::<_, DocumentDto>(
        "SELECT id, business_id, source_type, storage_path, checksum_sha256, \
                pipeline_status, error_message, created_at \
         FROM raw_documents \
         WHERE business_id = $1 \
         ORDER BY created_at DESC, id DESC \
         LIMIT $2",
    )
    .bind(business_id)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn find_document(
    pool: &PgPool,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<Option<DocumentDto>, sqlx::Error> {
    sqlx::query_as::<_, DocumentDto>(
        "SELECT id, business_id, source_type, storage_path, checksum_sha256, \
                pipeline_status, error_message, created_at \
         FROM raw_documents \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(document_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn fetch_business_settings_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
) -> Result<serde_json::Value, sqlx::Error> {
    sqlx::query_scalar::<_, serde_json::Value>("SELECT settings FROM businesses WHERE id = $1")
        .bind(business_id)
        .fetch_one(&mut **tx)
        .await
}

pub async fn load_duplicate_context_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    current_document_id: Uuid,
) -> Result<DuplicateContext, sqlx::Error> {
    let checksums = sqlx::query_scalar::<_, String>(
        "SELECT checksum_sha256 \
         FROM raw_documents \
         WHERE business_id = $1 AND id <> $2",
    )
    .bind(business_id)
    .bind(current_document_id)
    .fetch_all(&mut **tx)
    .await?;

    let existing_checksums: HashSet<(Uuid, String)> = checksums
        .into_iter()
        .map(|c| (business_id, c.trim().to_ascii_lowercase()))
        .collect();

    let ledger_keys = sqlx::query_as::<_, (NaiveDate, Decimal, String)>(
        "SELECT tx_date, total_amount, category \
         FROM ledger_entries \
         WHERE business_id = $1",
    )
    .bind(business_id)
    .fetch_all(&mut **tx)
    .await?;

    let staging_keys = sqlx::query_as::<_, (NaiveDate, Decimal, String)>(
        "SELECT tx_date, total_amount, category \
         FROM staging_transactions \
         WHERE business_id = $1 \
           AND review_status <> 'REJECTED' \
           AND tx_date IS NOT NULL \
           AND total_amount IS NOT NULL \
           AND category IS NOT NULL",
    )
    .bind(business_id)
    .fetch_all(&mut **tx)
    .await?;

    let mut existing_tx_keys = HashSet::new();
    for (tx_date, total_amount, category) in ledger_keys.into_iter().chain(staging_keys) {
        existing_tx_keys.insert(DuplicateKey::new(business_id, tx_date, total_amount, &category));
    }

    Ok(DuplicateContext {
        existing_checksums,
        existing_tx_keys,
    })
}

pub async fn reset_document_for_retry(
    pool: &PgPool,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<Option<DocumentDto>, sqlx::Error> {
    sqlx::query_as::<_, DocumentDto>(
        "UPDATE raw_documents \
         SET pipeline_status = 'UPLOADED', error_message = NULL \
         WHERE id = $1 AND business_id = $2 \
           AND source_type IN ('receipt_photo', 'chat_screenshot') \
           AND pipeline_status = 'EXTRACTION_FAILED' \
         RETURNING id, business_id, source_type, storage_path, checksum_sha256, \
                   pipeline_status, error_message, created_at",
    )
    .bind(document_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn load_ingredient_catalog_hints(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<crate::features::intake::agent::IngredientCatalogHint>, sqlx::Error> {
    let rows = sqlx::query_as::<_, (Uuid, Option<String>, String, String)>(
        "SELECT id, code, name, base_unit \
         FROM ingredients \
         WHERE business_id = $1 AND is_deleted = false \
         ORDER BY name ASC",
    )
    .bind(business_id)
    .fetch_all(pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|(id, code, name, base_unit)| {
            crate::features::intake::agent::IngredientCatalogHint {
                id,
                code,
                name,
                base_unit,
            }
        })
        .collect())
}

pub async fn load_active_ingredients_by_id_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
) -> Result<HashMap<Uuid, Decimal>, sqlx::Error> {
    let rows = sqlx::query_as::<_, (Uuid, Decimal)>(
        "SELECT id, avg_unit_cost \
         FROM ingredients \
         WHERE business_id = $1 AND is_deleted = false",
    )
    .bind(business_id)
    .fetch_all(&mut **tx)
    .await?;

    Ok(rows.into_iter().collect())
}

pub async fn load_active_ingredients_by_code_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
) -> Result<HashMap<String, (Uuid, Decimal)>, sqlx::Error> {
    let rows = sqlx::query_as::<_, (String, Uuid, Decimal)>(
        "SELECT code, id, avg_unit_cost \
         FROM ingredients \
         WHERE business_id = $1 AND is_deleted = false AND code IS NOT NULL",
    )
    .bind(business_id)
    .fetch_all(&mut **tx)
    .await?;

    Ok(rows
        .into_iter()
        .map(|(code, id, avg_cost)| (code.trim().to_ascii_lowercase(), (id, avg_cost)))
        .collect())
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_staging_row_tx(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
    business_id: Uuid,
    ingredient_id: Option<Uuid>,
    category: Option<&str>,
    tx_date: Option<NaiveDate>,
    qty: Option<Decimal>,
    unit_price: Option<Decimal>,
    total_amount: Option<Decimal>,
    extracted_payload: &serde_json::Value,
    field_confidences: &serde_json::Value,
    flag_reasons: &serde_json::Value,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO staging_transactions \
            (document_id, business_id, ingredient_id, category, tx_date, qty, unit_price, \
             total_amount, extracted_payload, field_confidences, flag_reasons, review_status) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING_REVIEW') \
         RETURNING id",
    )
    .bind(document_id)
    .bind(business_id)
    .bind(ingredient_id)
    .bind(category)
    .bind(tx_date)
    .bind(qty)
    .bind(unit_price)
    .bind(total_amount)
    .bind(extracted_payload)
    .bind(field_confidences)
    .bind(flag_reasons)
    .fetch_one(&mut **tx)
    .await
}
