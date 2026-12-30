use uuid::Uuid;

use crate::{
    features::margin_copilot::dto::{AlertContextFacts, PurchaseStatsDto},
    shared::llm_client::{LlmClient, LlmRequest},
};

/// Generates a copy-paste ready WhatsApp draft message for the owner.
/// NEVER calls any external WhatsApp API or sends messages automatically.
pub async fn generate_draft_message(
    llm: &LlmClient,
    business_id: Uuid,
    strategy_type: &str,
    facts: &AlertContextFacts,
    simulation_payload: &serde_json::Value,
    purchase_stats: Option<&PurchaseStatsDto>,
) -> (String, bool) {
    let fallback = build_deterministic_draft(strategy_type, facts, simulation_payload, purchase_stats);
    let stats_text = purchase_stats
        .map(|s| {
            format!(
                "Histori belanja aktual: {} transaksi, total kuantitas {}, total belanja Rp{}.",
                s.purchase_count, s.total_qty, s.total_spent
            )
        })
        .unwrap_or_else(|| "Histori belanja belum tersedia.".to_string());

    let prompt = format!(
        "Strategi terpilih: {strategy_type}\n\
         Menu: {} (kanal {})\n\
         HPP lama: Rp{}, HPP baru: Rp{}, Margin lama: {}%, Margin baru: {}%\n\
         Bahan: {} (supplier: {})\n\
         {stats_text}\n\
         Payload simulasi deterministik: {}\n\
         Buat draf pesan WhatsApp siap salin (bukan otomatis terkirim) dalam Bahasa Indonesia yang sopan, singkat, dan langsung bisa dipakai pemilik UMKM. \
         Jangan menghitung ulang atau mengarang angka di luar data di atas.",
        facts.menu_name,
        facts.channel,
        facts.old_hpp,
        facts.new_hpp,
        facts.old_margin_pct,
        facts.new_margin_pct,
        facts.ingredient_name.as_deref().unwrap_or("-"),
        facts.supplier_name.as_deref().unwrap_or("Supplier"),
        simulation_payload
    );

    match llm.try_acquire_quota_raw(business_id) {
        Ok(_ticket) => match llm
            .generate(&LlmRequest {
                system_prompt: Some(
                    "Anda adalah asisten komunikasi UMKM kuliner. Hanya hasilkan teks draf pesan WhatsApp siap salin; jangan pernah mengklaim pesan sudah terkirim."
                        .to_string(),
                ),
                user_prompt: prompt,
                media: Vec::new(),
                expect_json: false,
            })
            .await
        {
            Ok(resp) if !resp.raw_text.trim().is_empty() => (resp.raw_text.trim().to_string(), true),
            Ok(_) => (fallback, false),
            Err(err) => {
                tracing::warn!(%business_id, error = %err, strategy_type, "drafting_agent failed; using deterministic WA draft template");
                (fallback, false)
            }
        },
        Err(exceeded) => {
            tracing::warn!(
                %business_id,
                strategy_type,
                limit_kind = ?exceeded.kind,
                limit = exceeded.limit,
                used = exceeded.used,
                retry_after_secs = exceeded.retry_after_secs,
                "LLM quota exhausted for drafting_agent; using deterministic WA draft template"
            );
            (fallback, false)
        }
    }
}

pub fn build_deterministic_draft(
    strategy_type: &str,
    facts: &AlertContextFacts,
    simulation_payload: &serde_json::Value,
    purchase_stats: Option<&PurchaseStatsDto>,
) -> String {
    match strategy_type {
        "SUPPLIER_NEGOTIATION" => {
            let supplier = facts.supplier_name.as_deref().unwrap_or("Bapak/Ibu");
            let ingredient = facts.ingredient_name.as_deref().unwrap_or("bahan baku");
            let discount = simulation_payload
                .get("discount_pct")
                .and_then(|v| v.as_str())
                .unwrap_or("10");
            let history = purchase_stats
                .map(|s| {
                    format!(
                        " Selama ini kami sudah bertransaksi {} kali (total kuantitas {}, nilai belanja Rp{}).",
                        s.purchase_count, s.total_qty, s.total_spent
                    )
                })
                .unwrap_or_default();
            format!(
                "Halo {supplier}, semoga sehat selalu. Kami ingin menindaklanjuti kenaikan harga {ingredient}.{history} \
                 Apakah memungkinkan diberikan penyesuaian/diskon sekitar {discount}% untuk pemesanan berikutnya agar kerja sama kita tetap berjalan lancar? Terima kasih."
            )
        }
        "BUNDLING" => {
            let bundle_price = simulation_payload
                .get("bundle_price")
                .and_then(|v| v.as_str())
                .unwrap_or("-");
            format!(
                "Promo Paket Hemat! Nikmati {} (kanal {}) mulai Rp{bundle_price}. Yuk pesan sekarang selagi promo tersedia!",
                facts.menu_name, facts.channel
            )
        }
        _ => {
            let suggested = simulation_payload
                .get("suggested_price_rounded_500")
                .and_then(|v| v.as_str())
                .unwrap_or("-");
            format!(
                "Halo pelanggan setia, untuk menjaga kualitas rasa dan bahan baku, mulai berlaku penyesuaian harga menu {} (kanal {}) menjadi Rp{suggested}. Terima kasih atas dukungannya!",
                facts.menu_name, facts.channel
            )
        }
    }
}
