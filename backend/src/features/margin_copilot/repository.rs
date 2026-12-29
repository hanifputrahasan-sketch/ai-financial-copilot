use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::features::margin_copilot::dto::{
    ActionProposalDto, AlertContextFacts, MarginAlertRow, PurchaseStatsDto,
};

pub async fn list_alerts(
    pool: &PgPool,
    business_id: Uuid,
    status: Option<&str>,
    limit: i64,
) -> Result<Vec<MarginAlertRow>, sqlx::Error> {
    sqlx::query_as::<_, MarginAlertRow>(
        "SELECT ma.id, ma.business_id, ma.menu_item_id, m.name AS menu_name, \
                ma.ledger_id, ma.channel, ma.old_hpp, ma.new_hpp, \
                ma.old_margin_pct, ma.new_margin_pct, ma.narrative, ma.status \
         FROM margin_alerts ma \
         JOIN menu_items m ON m.id = ma.menu_item_id AND m.business_id = $1 \
         WHERE ma.business_id = $1 \
           AND ($2::text IS NULL OR ma.status = $2) \
         ORDER BY ma.id DESC \
         LIMIT $3",
    )
    .bind(business_id)
    .bind(status)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn find_alert(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<Option<MarginAlertRow>, sqlx::Error> {
    sqlx::query_as::<_, MarginAlertRow>(
        "SELECT ma.id, ma.business_id, ma.menu_item_id, m.name AS menu_name, \
                ma.ledger_id, ma.channel, ma.old_hpp, ma.new_hpp, \
                ma.old_margin_pct, ma.new_margin_pct, ma.narrative, ma.status \
         FROM margin_alerts ma \
         JOIN menu_items m ON m.id = ma.menu_item_id AND m.business_id = $1 \
         WHERE ma.id = $2 AND ma.business_id = $1",
    )
    .bind(business_id)
    .bind(alert_id)
    .fetch_optional(pool)
    .await
}

pub async fn list_proposals_for_alerts(
    pool: &PgPool,
    business_id: Uuid,
    alert_ids: &[Uuid],
) -> Result<Vec<ActionProposalDto>, sqlx::Error> {
    sqlx::query_as::<_, ActionProposalDto>(
        "SELECT ap.id, ap.alert_id, ap.strategy_type, ap.simulation_payload, \
                ap.draft_message, ap.approval_status, ap.decided_at \
         FROM action_proposals ap \
         JOIN margin_alerts ma ON ma.id = ap.alert_id \
         WHERE ma.business_id = $1 AND ap.alert_id = ANY($2) \
         ORDER BY ap.strategy_type ASC",
    )
    .bind(business_id)
    .bind(alert_ids)
    .fetch_all(pool)
    .await
}

pub async fn lock_alert_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<Option<MarginAlertRow>, sqlx::Error> {
    sqlx::query_as::<_, MarginAlertRow>(
        "SELECT ma.id, ma.business_id, ma.menu_item_id, m.name AS menu_name, \
                ma.ledger_id, ma.channel, ma.old_hpp, ma.new_hpp, \
                ma.old_margin_pct, ma.new_margin_pct, ma.narrative, ma.status \
         FROM margin_alerts ma \
         JOIN menu_items m ON m.id = ma.menu_item_id AND m.business_id = $1 \
         WHERE ma.id = $2 AND ma.business_id = $1 \
         FOR UPDATE OF ma",
    )
    .bind(business_id)
    .bind(alert_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn lock_proposal_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
    proposal_id: Uuid,
) -> Result<Option<ActionProposalDto>, sqlx::Error> {
    sqlx::query_as::<_, ActionProposalDto>(
        "SELECT ap.id, ap.alert_id, ap.strategy_type, ap.simulation_payload, \
                ap.draft_message, ap.approval_status, ap.decided_at \
         FROM action_proposals ap \
         JOIN margin_alerts ma ON ma.id = ap.alert_id \
         WHERE ma.business_id = $1 AND ap.alert_id = $2 AND ap.id = $3 \
         FOR UPDATE OF ap",
    )
    .bind(business_id)
    .bind(alert_id)
    .bind(proposal_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn update_alert_status_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
    status: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE margin_alerts \
         SET status = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(alert_id)
    .bind(business_id)
    .bind(status)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn update_alert_narrative(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
    narrative: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE margin_alerts \
         SET narrative = $3 \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(alert_id)
    .bind(business_id)
    .bind(narrative)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_proposal_decision_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
    proposal_id: Uuid,
    approval_status: &str,
    simulation_payload: &serde_json::Value,
) -> Result<ActionProposalDto, sqlx::Error> {
    sqlx::query_as::<_, ActionProposalDto>(
        "UPDATE action_proposals ap \
         SET approval_status = $4, simulation_payload = $5, decided_at = now() \
         FROM margin_alerts ma \
         WHERE ap.alert_id = ma.id \
           AND ma.business_id = $1 \
           AND ap.alert_id = $2 \
           AND ap.id = $3 \
         RETURNING ap.id, ap.alert_id, ap.strategy_type, ap.simulation_payload, \
                   ap.draft_message, ap.approval_status, ap.decided_at",
    )
    .bind(business_id)
    .bind(alert_id)
    .bind(proposal_id)
    .bind(approval_status)
    .bind(simulation_payload)
    .fetch_one(&mut **tx)
    .await
}

pub async fn reject_sibling_proposals_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
    chosen_proposal_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE action_proposals ap \
         SET approval_status = 'REJECTED', decided_at = now() \
         FROM margin_alerts ma \
         WHERE ap.alert_id = ma.id \
           AND ma.business_id = $1 \
           AND ap.alert_id = $2 \
           AND ap.id <> $3 \
           AND ap.approval_status = 'PENDING_APPROVAL'",
    )
    .bind(business_id)
    .bind(alert_id)
    .bind(chosen_proposal_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn update_proposal_draft_message(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
    proposal_id: Uuid,
    draft_message: &str,
) -> Result<ActionProposalDto, sqlx::Error> {
    sqlx::query_as::<_, ActionProposalDto>(
        "UPDATE action_proposals ap \
         SET draft_message = $4 \
         FROM margin_alerts ma \
         WHERE ap.alert_id = ma.id \
           AND ma.business_id = $1 \
           AND ap.alert_id = $2 \
           AND ap.id = $3 \
         RETURNING ap.id, ap.alert_id, ap.strategy_type, ap.simulation_payload, \
                   ap.draft_message, ap.approval_status, ap.decided_at",
    )
    .bind(business_id)
    .bind(alert_id)
    .bind(proposal_id)
    .bind(draft_message)
    .fetch_one(pool)
    .await
}

pub async fn fetch_alert_context_facts(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<Option<AlertContextFacts>, sqlx::Error> {
    sqlx::query_as::<_, AlertContextFacts>(
        "SELECT ma.id AS alert_id, ma.business_id, m.name AS menu_name, ma.channel, \
                ma.old_hpp, ma.new_hpp, ma.old_margin_pct, ma.new_margin_pct, \
                le.ingredient_id, i.name AS ingredient_name, i.base_unit AS ingredient_base_unit, \
                i.supplier_name, i.supplier_wa, i.avg_unit_cost, st.document_id \
         FROM margin_alerts ma \
         JOIN menu_items m ON m.id = ma.menu_item_id AND m.business_id = $1 \
         JOIN ledger_entries le ON le.id = ma.ledger_id AND le.business_id = $1 \
         JOIN staging_transactions st ON st.id = le.source_staging_id AND st.business_id = $1 \
         LEFT JOIN ingredients i ON i.id = le.ingredient_id AND i.business_id = $1 \
         WHERE ma.id = $2 AND ma.business_id = $1",
    )
    .bind(business_id)
    .bind(alert_id)
    .fetch_optional(pool)
    .await
}

pub async fn fetch_ingredient_purchase_stats(
    pool: &PgPool,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<PurchaseStatsDto, sqlx::Error> {
    sqlx::query_as::<_, PurchaseStatsDto>(
        "SELECT COUNT(*) AS purchase_count, \
                COALESCE(SUM(qty), 0) AS total_qty, \
                COALESCE(SUM(-total_amount), 0) AS total_spent \
         FROM ledger_entries \
         WHERE business_id = $1 AND ingredient_id = $2 AND total_amount < 0",
    )
    .bind(business_id)
    .bind(ingredient_id)
    .fetch_one(pool)
    .await
}

pub async fn fetch_document_id_for_alert_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<Option<Uuid>, sqlx::Error> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT st.document_id \
         FROM margin_alerts ma \
         JOIN ledger_entries le ON le.id = ma.ledger_id AND le.business_id = $1 \
         JOIN staging_transactions st ON st.id = le.source_staging_id AND st.business_id = $1 \
         WHERE ma.id = $2 AND ma.business_id = $1",
    )
    .bind(business_id)
    .bind(alert_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn count_open_alerts_for_doc_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) \
         FROM margin_alerts ma \
         JOIN ledger_entries le ON le.id = ma.ledger_id AND le.business_id = $1 \
         JOIN staging_transactions st ON st.id = le.source_staging_id AND st.business_id = $1 \
         WHERE ma.business_id = $1 AND st.document_id = $2 AND ma.status = 'OPEN'",
    )
    .bind(business_id)
    .bind(document_id)
    .fetch_one(&mut **tx)
    .await
}

pub async fn mark_document_executed_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE raw_documents \
         SET pipeline_status = 'EXECUTED' \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(document_id)
    .bind(business_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
