use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use uuid::Uuid;

use crate::{
    features::review::rules::TransactionDirection,
    shared::{
        error::AppError,
        llm_client::{parse_json_payload, parse_strict_json_decimal, InlineMedia, LlmClient, LlmRequest},
    },
};

#[derive(Debug, Clone, Serialize)]
pub struct IngredientCatalogHint {
    pub id: Uuid,
    pub code: Option<String>,
    pub name: String,
    pub base_unit: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtractedCandidateRow {
    pub matched_ingredient_id: Option<Uuid>,
    pub matched_ingredient_code: Option<String>,
    pub category: Option<String>,
    pub tx_date: Option<NaiveDate>,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub total_amount: Option<Decimal>,
    pub direction: Option<TransactionDirection>,
    pub description: Option<String>,
    pub field_confidences: BTreeMap<String, Decimal>,
    pub arithmetic_mismatch: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractionOutput {
    pub rows: Vec<ExtractedCandidateRow>,
    pub raw_summary: Value,
}

/// Calls the configured multimodal LLM to extract structured transaction candidates
/// from a receipt photo or chat screenshot. All numeric values are requested as strings,
/// strictly parsed into `Decimal`, and never written directly to `ledger_entries`.
pub async fn extract_transactions(
    llm: &LlmClient,
    source_type: &str,
    image_bytes: &[u8],
    mime_type: &str,
    ingredient_catalog: &[IngredientCatalogHint],
) -> Result<ExtractionOutput, AppError> {
    let catalog_json = serde_json::to_string(ingredient_catalog).unwrap_or_else(|_| "[]".into());
    let system_prompt = "Anda adalah agen ekstraksi dokumen keuangan UMKM kuliner. \
        Ekstrak data apa adanya dari gambar tanpa menghitung, menebak, atau menjumlah ulang angka yang tidak terlihat. \
        Keluarkan HANYA objek JSON valid dengan skema: \
        {\"items\":[{\"tx_date\":\"YYYY-MM-DD\"|null,\"category\":string|null,\"direction\":\"INCOME\"|\"EXPENSE\"|null,\
        \"qty\":\"decimal_string\"|null,\"unit_price\":\"decimal_string\"|null,\"total_amount\":\"signed_decimal_string\"|null,\
        \"ingredient_code\":string|null,\"description\":string|null,\
        \"field_confidences\":{\"tx_date\":\"0.00-1.00\",\"category\":\"0.00-1.00\",\"qty\":\"0.00-1.00\",\"unit_price\":\"0.00-1.00\",\"total_amount\":\"0.00-1.00\"}}]}. \
        WAJIB: semua angka uang, kuantitas, dan confidence ditulis sebagai STRING desimal (bukan float JSON). \
        Jika suatu angka tidak jelas/buram, turunkan confidence di bawah 0.85 atau isi null. \
        Untuk pengeluaran, total_amount wajib bertanda negatif ('-'). Untuk pemasukan, bertanda positif. \
        qty dan unit_price selalu positif.";

    let user_prompt = format!(
        "Sumber dokumen: {source_type}. Katalog bahan baku aktif (untuk pencocokan ingredient_code jika terlihat jelas): {catalog_json}. \
         Ekstrak semua transaksi yang terlihat pada gambar ini ke format JSON."
    );

    let req = LlmRequest {
        system_prompt: Some(system_prompt.to_string()),
        user_prompt,
        media: vec![InlineMedia {
            mime_type: mime_type.to_string(),
            base64_data: BASE64.encode(image_bytes),
        }],
        expect_json: true,
    };

    let response = llm.generate(&req).await?;
    parse_extraction_response(&response.raw_text, ingredient_catalog)
        .map_err(|reason| AppError::upstream("EXTRACTION_INVALID_OUTPUT", reason))
}

/// Pure strict validator/sanitizer for LLM extraction JSON output.
/// Rejects float JSON numbers, invalid dates, negative qty/unit_price, and out-of-range confidences.
pub fn parse_extraction_response(
    raw_text: &str,
    ingredient_catalog: &[IngredientCatalogHint],
) -> Result<ExtractionOutput, String> {
    let value = parse_json_payload(raw_text).map_err(|e| e.message)?;
    let items = value
        .get("items")
        .and_then(Value::as_array)
        .ok_or_else(|| "field 'items' berupa array wajib ada pada output ekstraksi LLM".to_string())?;

    if items.is_empty() {
        return Err("output ekstraksi LLM tidak memuat satu pun item transaksi".to_string());
    }

    let mut rows = Vec::with_capacity(items.len());
    for (idx, item) in items.iter().enumerate() {
        let obj = item
            .as_object()
            .ok_or_else(|| format!("item[{idx}] bukan objek JSON"))?;

        let tx_date = match opt_non_empty_str(obj.get("tx_date"))? {
            Some(s) => Some(
                NaiveDate::parse_from_str(&s, "%Y-%m-%d")
                    .map_err(|_| format!("item[{idx}].tx_date '{s}' bukan format YYYY-MM-DD"))?,
            ),
            None => None,
        };

        let category = opt_non_empty_str(obj.get("category"))?;
        let description = opt_non_empty_str(obj.get("description"))?;
        let ingredient_code = opt_non_empty_str(obj.get("ingredient_code"))?;

        let direction = match opt_non_empty_str(obj.get("direction"))? {
            Some(d) => match d.to_ascii_uppercase().as_str() {
                "INCOME" => Some(TransactionDirection::Income),
                "EXPENSE" => Some(TransactionDirection::Expense),
                other => return Err(format!("item[{idx}].direction tidak valid: '{other}'")),
            },
            None => None,
        };

        let qty = match opt_value(obj.get("qty")) {
            Some(v) => {
                let parsed = parse_strict_json_decimal(v, &format!("item[{idx}].qty"))?;
                if parsed <= Decimal::ZERO {
                    return Err(format!("item[{idx}].qty harus > 0, got {parsed}"));
                }
                Some(parsed)
            }
            None => None,
        };

        let unit_price = match opt_value(obj.get("unit_price")) {
            Some(v) => {
                let parsed =
                    parse_strict_json_decimal(v, &format!("item[{idx}].unit_price"))?;
                if parsed < Decimal::ZERO {
                    return Err(format!("item[{idx}].unit_price tidak boleh negatif, got {parsed}"));
                }
                Some(parsed)
            }
            None => None,
        };

        let total_amount = match opt_value(obj.get("total_amount")) {
            Some(v) => {
                let parsed =
                    parse_strict_json_decimal(v, &format!("item[{idx}].total_amount"))?;
                if parsed.is_zero() {
                    return Err(format!("item[{idx}].total_amount tidak boleh 0"));
                }
                Some(parsed)
            }
            None => None,
        };

        let resolved_direction = direction.or_else(|| {
            total_amount.map(|amt| {
                if amt > Decimal::ZERO {
                    TransactionDirection::Income
                } else {
                    TransactionDirection::Expense
                }
            })
        });

        if let (Some(dir), Some(amt)) = (resolved_direction, total_amount) {
            if dir == TransactionDirection::Income && amt < Decimal::ZERO {
                return Err(format!(
                    "item[{idx}]: direction INCOME tidak cocok dengan total_amount negatif ({amt})"
                ));
            }
            if dir == TransactionDirection::Expense && amt > Decimal::ZERO {
                return Err(format!(
                    "item[{idx}]: direction EXPENSE tidak cocok dengan total_amount positif ({amt})"
                ));
            }
        }

        let mut field_confidences = BTreeMap::new();
        if let Some(conf_obj) = obj.get("field_confidences").and_then(Value::as_object) {
            for (k, v) in conf_obj {
                if v.is_null() {
                    continue;
                }
                let conf = parse_strict_json_decimal(
                    v,
                    &format!("item[{idx}].field_confidences.{k}"),
                )?;
                if conf < Decimal::ZERO || conf > Decimal::ONE {
                    return Err(format!(
                        "item[{idx}].field_confidences.{k} harus berada di rentang [0, 1], got {conf}"
                    ));
                }
                field_confidences.insert(k.clone(), conf);
            }
        }

        // Deterministic arithmetic cross-check: do not trust LLM math blindly.
        let arithmetic_mismatch = match (qty, unit_price, total_amount) {
            (Some(q), Some(p), Some(total)) => (q * p - total.abs()).abs() > Decimal::ONE,
            _ => false,
        };

        let matched_ingredient_id = ingredient_code.as_deref().and_then(|code| {
            let lower = code.trim().to_ascii_lowercase();
            ingredient_catalog.iter().find_map(|hint| {
                hint.code
                    .as_deref()
                    .filter(|c| c.trim().to_ascii_lowercase() == lower)
                    .map(|_| hint.id)
            })
        });

        rows.push(ExtractedCandidateRow {
            matched_ingredient_id,
            matched_ingredient_code: ingredient_code,
            category,
            tx_date,
            qty,
            unit_price,
            total_amount,
            direction: resolved_direction,
            description,
            field_confidences,
            arithmetic_mismatch,
        });
    }

    Ok(ExtractionOutput {
        rows,
        raw_summary: value,
    })
}

fn opt_value(val: Option<&Value>) -> Option<&Value> {
    val.filter(|v| !v.is_null())
}

fn opt_non_empty_str(val: Option<&Value>) -> Result<Option<String>, String> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(trimmed.to_string()))
            }
        }
        Some(other) => Err(format!("expected string or null, got {other}")),
    }
}

/// Validates allowed image MIME type and magic bytes for `receipt_photo` / `chat_screenshot`.
pub fn detect_allowed_image_format(
    filename: Option<&str>,
    content_type: Option<&str>,
    bytes: &[u8],
) -> Result<(&'static str, &'static str), String> {
    let is_jpeg_magic = bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
    let is_png_magic = bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n";
    let is_webp_magic =
        bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP";

    let mime_hint = content_type.unwrap_or("").to_ascii_lowercase();
    let name_hint = filename.unwrap_or("").to_ascii_lowercase();

    if is_jpeg_magic && (mime_hint.is_empty() || mime_hint.contains("jpeg") || mime_hint.contains("jpg") || name_hint.ends_with(".jpg") || name_hint.ends_with(".jpeg")) {
        return Ok(("image/jpeg", "jpg"));
    }
    if is_png_magic && (mime_hint.is_empty() || mime_hint.contains("png") || name_hint.ends_with(".png")) {
        return Ok(("image/png", "png"));
    }
    if is_webp_magic && (mime_hint.is_empty() || mime_hint.contains("webp") || name_hint.ends_with(".webp")) {
        return Ok(("image/webp", "webp"));
    }

    Err("format gambar tidak valid atau tidak didukung (gunakan JPG, PNG, atau WebP)".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn parses_valid_string_decimal_extraction_and_matches_ingredient() {
        let ing_id = Uuid::new_v4();
        let catalog = vec![IngredientCatalogHint {
            id: ing_id,
            code: Some("AYM-01".to_string()),
            name: "Ayam Fillet".to_string(),
            base_unit: "kilogram".to_string(),
        }];

        let raw = r#"{
            "items": [{
                "tx_date": "2026-12-29",
                "category": "Bahan baku",
                "direction": "EXPENSE",
                "qty": "5.000",
                "unit_price": "42000.00",
                "total_amount": "-210000.00",
                "ingredient_code": "aym-01",
                "description": "Nota pasar",
                "field_confidences": {
                    "tx_date": "0.95",
                    "total_amount": "0.78"
                }
            }]
        }"#;

        let parsed = parse_extraction_response(raw, &catalog).unwrap();
        assert_eq!(parsed.rows.len(), 1);
        let row = &parsed.rows[0];
        assert_eq!(row.matched_ingredient_id, Some(ing_id));
        assert_eq!(row.total_amount, Some(dec("-210000.00")));
        assert_eq!(row.qty, Some(dec("5.000")));
        assert_eq!(row.field_confidences.get("total_amount"), Some(&dec("0.78")));
        assert!(!row.arithmetic_mismatch);
    }

    #[test]
    fn rejects_float_numbers_bad_sign_and_invalid_confidence() {
        let float_json = r#"{"items":[{"total_amount":-210000.5,"field_confidences":{}}]}"#;
        assert!(parse_extraction_response(float_json, &[]).is_err());

        let float_conf = r#"{"items":[{"total_amount":"-1000","field_confidences":{"total_amount":0.91}}]}"#;
        assert!(parse_extraction_response(float_conf, &[]).is_err());

        let bad_sign = r#"{"items":[{"direction":"EXPENSE","total_amount":"10000","field_confidences":{}}]}"#;
        assert!(parse_extraction_response(bad_sign, &[]).is_err());

        let bad_conf_range = r#"{"items":[{"total_amount":"-1000","field_confidences":{"total_amount":"1.5"}}]}"#;
        assert!(parse_extraction_response(bad_conf_range, &[]).is_err());
    }

    #[test]
    fn detects_arithmetic_mismatch_and_validates_image_magic_bytes() {
        let raw = r#"{
            "items": [{
                "qty": "5",
                "unit_price": "42000",
                "total_amount": "-200000",
                "field_confidences": {"total_amount": "0.95"}
            }]
        }"#;
        let parsed = parse_extraction_response(raw, &[]).unwrap();
        assert!(parsed.rows[0].arithmetic_mismatch);

        assert_eq!(
            detect_allowed_image_format(Some("nota.jpg"), Some("image/jpeg"), &[0xFF, 0xD8, 0xFF, 0xE0]).unwrap(),
            ("image/jpeg", "jpg")
        );
        assert!(detect_allowed_image_format(Some("fake.jpg"), Some("image/jpeg"), b"not-an-image").is_err());
    }
}
