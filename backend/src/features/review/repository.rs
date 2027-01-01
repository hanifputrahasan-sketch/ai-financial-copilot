use chrono::NaiveDate;
use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::features::{
    margin_copilot::calculator::PurchaseHistoryPoint,
    master_data::dto::{MenuItemDto, RecipeIngredientRowDto},
    review::dto::{LedgerEntryRecord, StagingTransactionDto},
};

pub async fn list_staging(
    pool: &PgPool,
    business_id: Uuid,
    status: Option<&str>,
    document_id: Option<Uuid>,
    limit: i64,
) -> Result<Vec<StagingTransactionDto>, sqlx::Error> {
    sqlx::query_as::<_, StagingTransactionDto>(
        "SELECT id, document_id, business_id, ingredient_id, category, tx_date, \
                qty, unit_price, total_amount, extracted_payload, field_confidences, \
                flag_reasons, review_status \
         FROM staging_transactions \
         WHERE business_id = $1 \
           AND ($2::text IS NULL OR review_status = $2) \
           AND ($3::uuid IS NULL OR document_id = $3) \
         ORDER BY id DESC \
         LIMIT $4",
    )
    .bind(business_id)
    .bind(status)
    .bind(document_id)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn find_staging(
    pool: &PgPool,
    business_id: Uuid,
    staging_id: Uuid,
) -> Result<Option<StagingTransactionDto>, sqlx::Error> {
    sqlx::query_as::<_, StagingTransactionDto>(
        "SELECT id, document_id, business_id, ingredient_id, category, tx_date, \
                qty, unit_price, total_amount, extracted_payload, field_confidences, \
                flag_reasons, review_status \
         FROM staging_transactions \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(staging_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn lock_staging_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    staging_id: Uuid,
) -> Result<Option<StagingTransactionDto>, sqlx::Error> {
    sqlx::query_as::<_, StagingTransactionDto>(
        "SELECT id, document_id, business_id, ingredient_id, category, tx_date, \
                qty, unit_price, total_amount, extracted_payload, field_confidences, \
                flag_reasons, review_status \
         FROM staging_transactions \
         WHERE id = $1 AND business_id = $2 \
         FOR UPDATE",
    )
    .bind(staging_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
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

#[allow(clippy::too_many_arguments)]
pub async fn update_staging_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    staging_id: Uuid,
    ingredient_id: Option<Uuid>,
    category: Option<&str>,
    tx_date: Option<NaiveDate>,
    qty: Option<Decimal>,
    unit_price: Option<Decimal>,
    total_amount: Option<Decimal>,
    extracted_payload: &serde_json::Value,
    review_status: &str,
) -> Result<StagingTransactionDto, sqlx::Error> {
    sqlx::query_as::<_, StagingTransactionDto>(
        "UPDATE staging_transactions \
         SET ingredient_id = $3, category = $4, tx_date = $5, qty = $6, \
             unit_price = $7, total_amount = $8, extracted_payload = $9, review_status = $10 \
         WHERE id = $1 AND business_id = $2 \
         RETURNING id, document_id, business_id, ingredient_id, category, tx_date, \
                   qty, unit_price, total_amount, extracted_payload, field_confidences, \
                   flag_reasons, review_status",
    )
    .bind(staging_id)
    .bind(business_id)
    .bind(ingredient_id)
    .bind(category)
    .bind(tx_date)
    .bind(qty)
    .bind(unit_price)
    .bind(total_amount)
    .bind(extracted_payload)
    .bind(review_status)
    .fetch_one(&mut **tx)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_ledger_entry_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    source_staging_id: Uuid,
    idempotency_key: &str,
    category: &str,
    tx_date: NaiveDate,
    ingredient_id: Option<Uuid>,
    qty: Option<Decimal>,
    unit_cost: Option<Decimal>,
    total_amount: Decimal,
) -> Result<LedgerEntryRecord, sqlx::Error> {
    sqlx::query_as::<_, LedgerEntryRecord>(
        "INSERT INTO ledger_entries \
            (business_id, source_staging_id, idempotency_key, category, tx_date, \
             ingredient_id, qty, unit_cost, total_amount) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         RETURNING id, business_id, source_staging_id, idempotency_key, category, \
                   tx_date, ingredient_id, qty, unit_cost, total_amount",
    )
    .bind(business_id)
    .bind(source_staging_id)
    .bind(idempotency_key)
    .bind(category)
    .bind(tx_date)
    .bind(ingredient_id)
    .bind(qty)
    .bind(unit_cost)
    .bind(total_amount)
    .fetch_one(&mut **tx)
    .await
}

pub async fn lock_ingredient_avg_cost_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Option<Decimal>, sqlx::Error> {
    sqlx::query_scalar::<_, Decimal>(
        "SELECT avg_unit_cost \
         FROM ingredients \
         WHERE id = $1 AND business_id = $2 AND is_deleted = false \
         FOR UPDATE",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn fetch_purchase_history_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Vec<PurchaseHistoryPoint>, sqlx::Error> {
    let rows = sqlx::query_as::<_, (Decimal, Decimal)>(
        "SELECT qty, unit_cost \
         FROM ledger_entries \
         WHERE business_id = $1 \
           AND ingredient_id = $2 \
           AND total_amount < 0 \
           AND qty IS NOT NULL \
           AND unit_cost IS NOT NULL",
    )
    .bind(business_id)
    .bind(ingredient_id)
    .fetch_all(&mut **tx)
    .await?;

    Ok(rows
        .into_iter()
        .map(|(qty, unit_cost)| PurchaseHistoryPoint { qty, unit_cost })
        .collect())
}

pub async fn update_ingredient_avg_cost_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
    avg_unit_cost: Decimal,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE ingredients \
         SET avg_unit_cost = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .bind(avg_unit_cost)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn fetch_affected_menus_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Vec<MenuItemDto>, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "SELECT DISTINCT m.id, m.business_id, m.name, m.price_offline, m.price_online, \
                m.online_commission_pct, m.target_margin_pct \
         FROM menu_items m \
         JOIN recipe_ingredients ri ON ri.menu_item_id = m.id \
         WHERE m.business_id = $1 AND ri.ingredient_id = $2 \
         ORDER BY m.id ASC",
    )
    .bind(business_id)
    .bind(ingredient_id)
    .fetch_all(&mut **tx)
    .await
}

pub async fn fetch_menu_recipe_rows_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Vec<RecipeIngredientRowDto>, sqlx::Error> {
    sqlx::query_as::<_, RecipeIngredientRowDto>(
        "SELECT ri.menu_item_id, ri.ingredient_id, i.name AS ingredient_name, \
                i.base_unit AS ingredient_base_unit, i.avg_unit_cost, i.is_deleted, \
                ri.qty_required, ri.recipe_unit \
         FROM recipe_ingredients ri \
         JOIN menu_items m ON m.id = ri.menu_item_id \
         JOIN ingredients i ON i.id = ri.ingredient_id \
         WHERE m.business_id = $1 AND i.business_id = $1 AND ri.menu_item_id = $2 \
         ORDER BY i.name ASC",
    )
    .bind(business_id)
    .bind(menu_id)
    .fetch_all(&mut **tx)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_margin_alert_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_item_id: Uuid,
    ledger_id: Uuid,
    channel: &str,
    old_hpp: Decimal,
    new_hpp: Decimal,
    old_margin_pct: Decimal,
    new_margin_pct: Decimal,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO margin_alerts \
            (business_id, menu_item_id, ledger_id, channel, old_hpp, new_hpp, \
             old_margin_pct, new_margin_pct, narrative, status) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, 'OPEN') \
         RETURNING id",
    )
    .bind(business_id)
    .bind(menu_item_id)
    .bind(ledger_id)
    .bind(channel)
    .bind(old_hpp)
    .bind(new_hpp)
    .bind(old_margin_pct)
    .bind(new_margin_pct)
    .fetch_one(&mut **tx)
    .await
}

pub async fn insert_action_proposal_tx(
    tx: &mut Transaction<'_, Postgres>,
    alert_id: Uuid,
    strategy_type: &str,
    simulation_payload: &serde_json::Value,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO action_proposals \
            (alert_id, strategy_type, simulation_payload, draft_message, approval_status) \
         VALUES ($1, $2, $3, NULL, 'PENDING_APPROVAL') \
         RETURNING id",
    )
    .bind(alert_id)
    .bind(strategy_type)
    .bind(simulation_payload)
    .fetch_one(&mut **tx)
    .await
}

pub async fn count_pending_staging_for_doc_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) \
         FROM staging_transactions \
         WHERE business_id = $1 AND document_id = $2 AND review_status = 'PENDING_REVIEW'",
    )
    .bind(business_id)
    .bind(document_id)
    .fetch_one(&mut **tx)
    .await
}

pub async fn count_alerts_for_doc_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) \
         FROM margin_alerts ma \
         JOIN ledger_entries le ON le.id = ma.ledger_id \
         JOIN staging_transactions st ON st.id = le.source_staging_id \
         WHERE ma.business_id = $1 AND st.document_id = $2",
    )
    .bind(business_id)
    .bind(document_id)
    .fetch_one(&mut **tx)
    .await
}

pub async fn update_document_status_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
    pipeline_status: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE raw_documents \
         SET pipeline_status = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(document_id)
    .bind(business_id)
    .bind(pipeline_status)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn insert_manual_anchor_document_tx(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    business_id: Uuid,
    storage_path: &str,
    checksum_sha256: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO raw_documents \
            (id, business_id, source_type, storage_path, checksum_sha256, pipeline_status) \
         VALUES ($1, $2, 'manual_entry', $3, $4, 'PENDING_REVIEW')",
    )
    .bind(id)
    .bind(business_id)
    .bind(storage_path)
    .bind(checksum_sha256)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_manual_staging_row_tx(
    tx: &mut Transaction<'_, Postgres>,
    document_id: Uuid,
    business_id: Uuid,
    ingredient_id: Option<Uuid>,
    category: &str,
    tx_date: NaiveDate,
    qty: Option<Decimal>,
    unit_price: Option<Decimal>,
    total_amount: Decimal,
    extracted_payload: &serde_json::Value,
    field_confidences: &serde_json::Value,
    flag_reasons: &serde_json::Value,
) -> Result<StagingTransactionDto, sqlx::Error> {
    sqlx::query_as::<_, StagingTransactionDto>(
        "INSERT INTO staging_transactions \
            (document_id, business_id, ingredient_id, category, tx_date, qty, unit_price, \
             total_amount, extracted_payload, field_confidences, flag_reasons, review_status) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING_REVIEW') \
         RETURNING id, document_id, business_id, ingredient_id, category, tx_date, \
                   qty, unit_price, total_amount, extracted_payload, field_confidences, \
                   flag_reasons, review_status",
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
