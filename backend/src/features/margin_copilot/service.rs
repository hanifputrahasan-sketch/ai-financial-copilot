use sqlx::PgPool;
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_in_tx, record_audit_with_pool, ActorType, NewAuditLog},
        margin_copilot::{
            drafting_agent,
            dto::{
                ActionProposalDto, AlertListQuery, ApproveProposalRequest, ApproveProposalResponse,
                MarginAlertDetailDto,
            },
            error, repository,
        },
    },
    shared::{
        error::AppError,
        events::{EventBus, PipelineEvent},
        llm_client::{parse_strict_json_decimal, LlmClient},
    },
};

pub fn normalize_alert_status_filter(raw: Option<&str>) -> Result<Option<String>, AppError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let upper = val.to_ascii_uppercase();
    if matches!(upper.as_str(), "OPEN" | "RESOLVED" | "DISMISSED") {
        Ok(Some(upper))
    } else {
        Err(error::invalid_copilot_input(format!(
            "Filter status alert '{val}' tidak valid."
        )))
    }
}

/// Validates override payload contains no forbidden JSON floating-point numbers on known numeric fields.
pub fn reject_float_fields(value: &serde_json::Value) -> Result<(), AppError> {
    match value {
        serde_json::Value::Number(n) if n.as_i64().is_none() && n.as_u64().is_none() => {
            Err(error::invalid_copilot_input(
                "Override payload tidak boleh menggunakan angka floating-point JSON; gunakan string desimal.",
            ))
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                reject_float_fields(item)?;
            }
            Ok(())
        }
        serde_json::Value::Object(map) => {
            for v in map.values() {
                reject_float_fields(v)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

pub async fn list_alerts(
    pool: &PgPool,
    business_id: Uuid,
    query: AlertListQuery,
) -> Result<Vec<MarginAlertDetailDto>, AppError> {
    let status = normalize_alert_status_filter(query.status.as_deref())?;
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let alerts = repository::list_alerts(pool, business_id, status.as_deref(), limit).await?;
    if alerts.is_empty() {
        return Ok(Vec::new());
    }

    let alert_ids: Vec<Uuid> = alerts.iter().map(|a| a.id).collect();
    let proposals = repository::list_proposals_for_alerts(pool, business_id, &alert_ids).await?;
    let mut by_alert: HashMap<Uuid, Vec<ActionProposalDto>> = HashMap::new();
    for p in proposals {
        by_alert.entry(p.alert_id).or_default().push(p);
    }

    Ok(alerts
        .into_iter()
        .map(|alert| {
            let props = by_alert.remove(&alert.id).unwrap_or_default();
            MarginAlertDetailDto {
                alert,
                proposals: props,
            }
        })
        .collect())
}

pub async fn get_alert_detail(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<MarginAlertDetailDto, AppError> {
    let alert = repository::find_alert(pool, business_id, alert_id)
        .await?
        .ok_or_else(error::alert_not_found)?;
    let proposals = repository::list_proposals_for_alerts(pool, business_id, &[alert_id]).await?;
    Ok(MarginAlertDetailDto { alert, proposals })
}

pub async fn dismiss_alert(
    pool: &PgPool,
    events: &EventBus,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<MarginAlertDetailDto, AppError> {
    let mut tx = pool.begin().await?;
    let before = repository::lock_alert_tx(&mut tx, business_id, alert_id)
        .await?
        .ok_or_else(error::alert_not_found)?;
    if before.status != "OPEN" {
        return Err(error::alert_already_closed());
    }

    repository::update_alert_status_tx(&mut tx, business_id, alert_id, "DISMISSED").await?;
    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "margin_alert".to_string(),
            entity_id: alert_id,
            action: "MARGIN_ALERT_DISMISSED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::json!({ "status": "DISMISSED" })),
        },
    )
    .await?;

    tx.commit().await?;

    events.publish(PipelineEvent::domain_event(
        business_id,
        "margin_alert_dismissed",
        None,
        None,
        serde_json::json!({ "alert_id": alert_id }),
    ));

    get_alert_detail(pool, business_id, alert_id).await
}

pub async fn reject_proposal(
    pool: &PgPool,
    business_id: Uuid,
    alert_id: Uuid,
    proposal_id: Uuid,
) -> Result<ActionProposalDto, AppError> {
    let mut tx = pool.begin().await?;
    let alert = repository::lock_alert_tx(&mut tx, business_id, alert_id)
        .await?
        .ok_or_else(error::alert_not_found)?;
    if alert.status != "OPEN" {
        return Err(error::alert_already_closed());
    }

    let before = repository::lock_proposal_tx(&mut tx, business_id, alert_id, proposal_id)
        .await?
        .ok_or_else(error::proposal_not_found)?;
    if before.approval_status != "PENDING_APPROVAL" {
        return Err(error::proposal_already_decided());
    }

    let after = repository::update_proposal_decision_tx(
        &mut tx,
        business_id,
        alert_id,
        proposal_id,
        "REJECTED",
        &before.simulation_payload,
    )
    .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "action_proposal".to_string(),
            entity_id: proposal_id,
            action: "PROPOSAL_REJECTED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&after).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(after)
}

pub async fn approve_proposal(
    pool: &PgPool,
    llm: &LlmClient,
    events: &EventBus,
    business_id: Uuid,
    alert_id: Uuid,
    proposal_id: Uuid,
    req: ApproveProposalRequest,
) -> Result<ApproveProposalResponse, AppError> {
    let mut is_override = false;
    if let Some(ref ov) = req.override_payload {
        reject_float_fields(ov)?;
        is_override = true;
    }
    if let Some(disc) = req.supplier_discount_pct {
        let zero = rust_decimal::Decimal::ZERO;
        let hundred = rust_decimal::Decimal::from(100);
        if disc < zero || disc >= hundred {
            return Err(error::invalid_copilot_input(
                "supplier_discount_pct harus berada di rentang [0, 100).",
            ));
        }
        is_override = true;
    }

    let mut tx = pool.begin().await?;
    let mut alert = repository::lock_alert_tx(&mut tx, business_id, alert_id)
        .await?
        .ok_or_else(error::alert_not_found)?;
    if alert.status != "OPEN" {
        return Err(error::alert_already_closed());
    }

    let before = repository::lock_proposal_tx(&mut tx, business_id, alert_id, proposal_id)
        .await?
        .ok_or_else(error::proposal_not_found)?;
    if before.approval_status != "PENDING_APPROVAL" {
        return Err(error::proposal_already_decided());
    }

    let mut next_payload = req
        .override_payload
        .clone()
        .unwrap_or_else(|| before.simulation_payload.clone());

    if let Some(disc) = req.supplier_discount_pct {
        if let Some(obj) = next_payload.as_object_mut() {
            obj.insert(
                "discount_pct".to_string(),
                serde_json::Value::String(disc.to_string()),
            );
        }
    }
    if let Some(note) = req
        .resolution_note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Some(obj) = next_payload.as_object_mut() {
            obj.insert(
                "resolution_note".to_string(),
                serde_json::Value::String(note.to_string()),
            );
        }
    }

    if let Some(val) = next_payload.get("discount_pct") {
        let _ = parse_strict_json_decimal(val, "discount_pct")
            .map_err(error::invalid_copilot_input)?;
    }

    let approval_status = if is_override { "OVERRIDDEN" } else { "APPROVED" };
    let decided_proposal = repository::update_proposal_decision_tx(
        &mut tx,
        business_id,
        alert_id,
        proposal_id,
        approval_status,
        &next_payload,
    )
    .await?;

    repository::reject_sibling_proposals_tx(&mut tx, business_id, alert_id, proposal_id).await?;
    repository::update_alert_status_tx(&mut tx, business_id, alert_id, "RESOLVED").await?;
    alert.status = "RESOLVED".to_string();

    let document_id = repository::fetch_document_id_for_alert_tx(&mut tx, business_id, alert_id).await?;
    let mut doc_status = None;
    if let Some(doc_id) = document_id {
        let remaining_open = repository::count_open_alerts_for_doc_tx(&mut tx, business_id, doc_id).await?;
        if remaining_open == 0 {
            repository::mark_document_executed_tx(&mut tx, business_id, doc_id).await?;
            doc_status = Some("EXECUTED".to_string());
        } else {
            doc_status = Some("PENDING_APPROVAL".to_string());
        }
    }

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "action_proposal".to_string(),
            entity_id: proposal_id,
            action: if is_override {
                "PROPOSAL_OVERRIDDEN"
            } else {
                "PROPOSAL_APPROVED"
            }
            .to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&decided_proposal).unwrap_or_default()),
        },
    )
    .await?;

    // Commit DB transaction BEFORE calling drafting_agent LLM.
    tx.commit().await?;

    let facts = repository::fetch_alert_context_facts(pool, business_id, alert_id).await?;
    let mut final_proposal = decided_proposal;
    let mut draft_generated_by_llm = false;

    if let Some(alert_facts) = facts {
        let stats = if let Some(ing_id) = alert_facts.ingredient_id {
            repository::fetch_ingredient_purchase_stats(pool, business_id, ing_id)
                .await
                .ok()
        } else {
            None
        };

        let (draft_text, used_llm) = drafting_agent::generate_draft_message(
            llm,
            business_id,
            &final_proposal.strategy_type,
            &alert_facts,
            &final_proposal.simulation_payload,
            stats.as_ref(),
        )
        .await;
        draft_generated_by_llm = used_llm;

        final_proposal = repository::update_proposal_draft_message(
            pool,
            business_id,
            alert_id,
            proposal_id,
            &draft_text,
        )
        .await?;

        let _ = record_audit_with_pool(
            pool,
            NewAuditLog {
                business_id,
                actor_type: ActorType::Agent,
                entity_type: "action_proposal".to_string(),
                entity_id: proposal_id,
                action: "DRAFT_MESSAGE_GENERATED".to_string(),
                before_state: None,
                after_state: Some(serde_json::json!({
                    "used_llm": used_llm,
                    "strategy_type": &final_proposal.strategy_type
                })),
            },
        )
        .await;
    }

    events.publish(PipelineEvent::domain_event(
        business_id,
        "proposal_executed",
        document_id,
        doc_status.clone(),
        serde_json::json!({
            "alert_id": alert_id,
            "proposal_id": proposal_id,
            "approval_status": approval_status,
            "draft_generated_by_llm": draft_generated_by_llm
        }),
    ));

    Ok(ApproveProposalResponse {
        alert,
        proposal: final_proposal,
        draft_generated_by_llm,
        document_pipeline_status: doc_status,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_alert_status_and_rejects_float_override_payloads() {
        assert_eq!(normalize_alert_status_filter(Some("open")).unwrap(), Some("OPEN".to_string()));
        assert!(normalize_alert_status_filter(Some("BAD")).is_err());

        assert!(reject_float_fields(&serde_json::json!({ "discount_pct": "12.5" })).is_ok());
        assert!(reject_float_fields(&serde_json::json!({ "discount_pct": 12.5 })).is_err());
        assert!(reject_float_fields(&serde_json::json!({ "nested": [{ "x": 1.25 }] })).is_err());
    }
}
