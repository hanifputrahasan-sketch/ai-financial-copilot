use sqlx::PgPool;
use tokio::sync::broadcast::error::RecvError;
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_with_pool, ActorType, NewAuditLog},
        margin_copilot::{calculator::calculate_margin_drop_pp, dto::AlertContextFacts, repository},
    },
    shared::{
        events::{EventBus, PipelineEvent},
        llm_client::{LlmClient, LlmRequest},
    },
};

/// Background subscriber triggered strictly AFTER `approve` commits.
/// Reads deterministic alert facts, releases DB connection before calling the LLM,
/// saves the generated Indonesian narrative, and publishes an SSE update.
pub async fn run_listener(pool: PgPool, llm: LlmClient, events: EventBus) {
    let mut rx = events.subscribe();
    loop {
        match rx.recv().await {
            Ok(event) => {
                if event.event_type != "margin_alert_created" {
                    continue;
                }
                let Some(alert_id) = event
                    .payload
                    .get("alert_id")
                    .and_then(|v| v.as_str())
                    .and_then(|s| Uuid::parse_str(s).ok())
                else {
                    continue;
                };

                let pool_clone = pool.clone();
                let llm_clone = llm.clone();
                let events_clone = events.clone();
                let business_id = event.business_id;
                tokio::spawn(async move {
                    if let Err(err) =
                        generate_and_save_narrative(&pool_clone, &llm_clone, &events_clone, business_id, alert_id)
                            .await
                    {
                        tracing::warn!(%business_id, %alert_id, error = %err, "margin_analyst_agent skipped or failed");
                    }
                });
            }
            Err(RecvError::Lagged(skipped)) => {
                tracing::warn!(skipped, "margin_analyst_agent lagged behind EventBus");
            }
            Err(RecvError::Closed) => break,
        }
    }
}

pub fn build_fallback_narrative(facts: &AlertContextFacts) -> String {
    let drop_pp = calculate_margin_drop_pp(facts.old_margin_pct, facts.new_margin_pct);
    let ingredient_note = facts
        .ingredient_name
        .as_deref()
        .map(|name| format!(" akibat perubahan biaya bahan '{name}'"))
        .unwrap_or_default();
    format!(
        "Margin menu '{}' (kanal {}) turun {} pp dari {}% menjadi {}%{}. \
         HPP per porsi naik dari Rp{} menjadi Rp{}. Tinjau 3 opsi strategi sebelum mengambil keputusan.",
        facts.menu_name,
        facts.channel,
        drop_pp,
        facts.old_margin_pct,
        facts.new_margin_pct,
        ingredient_note,
        facts.old_hpp,
        facts.new_hpp
    )
}

async fn generate_and_save_narrative(
    pool: &PgPool,
    llm: &LlmClient,
    events: &EventBus,
    business_id: Uuid,
    alert_id: Uuid,
) -> Result<(), String> {
    // Release DB connection before calling the external LLM API.
    let facts = repository::fetch_alert_context_facts(pool, business_id, alert_id)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "margin alert not found".to_string())?;

    let drop_pp = calculate_margin_drop_pp(facts.old_margin_pct, facts.new_margin_pct);
    let prompt = format!(
        "Menu: {}\nKanal: {}\nBahan pemicu: {}\nHPP lama: Rp{}\nHPP baru: Rp{}\n\
         Margin lama: {}%\nMargin baru: {}%\nPenurunan margin: {} pp\n\
         Tulis ringkasan peringatan margin 2-3 kalimat dalam Bahasa Indonesia yang jelas untuk pemilik UMKM kuliner. \
         Jangan menghitung ulang atau mengubah angka apa pun.",
        facts.menu_name,
        facts.channel,
        facts.ingredient_name.as_deref().unwrap_or("tidak diketahui"),
        facts.old_hpp,
        facts.new_hpp,
        facts.old_margin_pct,
        facts.new_margin_pct,
        drop_pp
    );

    let (narrative, used_llm) = match llm.try_acquire_quota_raw(business_id) {
        Ok(_ticket) => match llm
            .generate(&LlmRequest {
                system_prompt: Some(
                    "Anda adalah analis margin kuliner. Susun narasi singkat, objektif, dan akurat hanya dari angka yang diberikan."
                        .to_string(),
                ),
                user_prompt: prompt,
                media: Vec::new(),
                expect_json: false,
            })
            .await
        {
            Ok(resp) if !resp.raw_text.trim().is_empty() => (resp.raw_text.trim().to_string(), true),
            Ok(_) => (build_fallback_narrative(&facts), false),
            Err(err) => {
                tracing::warn!(%business_id, %alert_id, error = %err, "LLM narrative failed; using deterministic fallback");
                (build_fallback_narrative(&facts), false)
            }
        },
        Err(exceeded) => {
            tracing::warn!(
                %business_id,
                %alert_id,
                limit_kind = ?exceeded.kind,
                limit = exceeded.limit,
                used = exceeded.used,
                retry_after_secs = exceeded.retry_after_secs,
                "LLM quota exhausted for analyst_agent; using deterministic fallback"
            );
            (build_fallback_narrative(&facts), false)
        }
    };

    repository::update_alert_narrative(pool, business_id, alert_id, &narrative)
        .await
        .map_err(|e| e.to_string())?;

    let _ = record_audit_with_pool(
        pool,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Agent,
            entity_type: "margin_alert".to_string(),
            entity_id: alert_id,
            action: "MARGIN_NARRATIVE_GENERATED".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "used_llm": used_llm,
                "narrative": &narrative
            })),
        },
    )
    .await;

    events.publish(PipelineEvent::domain_event(
        business_id,
        "margin_alert_narrative_ready",
        Some(facts.document_id),
        None,
        serde_json::json!({
            "alert_id": alert_id,
            "narrative": narrative,
            "used_llm": used_llm
        }),
    ));

    Ok(())
}
