use rust_decimal::Decimal;
use sqlx::PgPool;
use std::collections::BTreeMap;
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_in_tx, record_audit_with_pool, ActorType, NewAuditLog},
        intake::{
            agent::{detect_allowed_image_format, extract_transactions},
            csv_parser::parse_mutation_csv,
            dto::{DocumentDto, DocumentListQuery, UploadDocumentResponse},
            error, repository,
        },
        review::{
            dto::ApproveStagingRequest,
            post_staging_in_tx,
            rules::{
                evaluate_staging_rules, is_purchase_transaction, BusinessRuleSettings,
                DuplicateKey, FlagReason, ReviewStatus, StagingRuleInput, TransactionDirection,
            },
        },
    },
    shared::{
        error::AppError,
        events::{EventBus, PipelineEvent},
        llm_client::LlmClient,
        llm_limiter::QuotaTicket,
        storage::StorageClient,
    },
};

pub fn infer_source_type(
    explicit: Option<&str>,
    filename: Option<&str>,
    content_type: Option<&str>,
) -> Result<String, AppError> {
    if let Some(raw) = explicit.map(str::trim).filter(|s| !s.is_empty()) {
        let lower = raw.to_ascii_lowercase();
        return match lower.as_str() {
            "csv_mutation" | "receipt_photo" | "chat_screenshot" => Ok(lower),
            _ => Err(error::invalid_upload(format!(
                "source_type '{raw}' tidak valid (gunakan: csv_mutation, receipt_photo, chat_screenshot)."
            ))),
        };
    }

    let is_csv_name = filename
        .map(|f| f.to_ascii_lowercase().ends_with(".csv"))
        .unwrap_or(false);
    let is_csv_mime = content_type
        .map(|m| m.to_ascii_lowercase().contains("csv"))
        .unwrap_or(false);

    if is_csv_name || is_csv_mime {
        Ok("csv_mutation".to_string())
    } else {
        Err(error::invalid_upload(
            "source_type wajib diisi untuk file selain CSV.",
        ))
    }
}

pub fn mime_from_storage_path(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

pub fn sanitize_extraction_error_message(err: &AppError) -> String {
    format!("{}: {}", err.error_code, err.message)
}

pub async fn list_documents(
    pool: &PgPool,
    business_id: Uuid,
    query: DocumentListQuery,
) -> Result<Vec<DocumentDto>, AppError> {
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    Ok(repository::list_documents(pool, business_id, limit).await?)
}

pub async fn get_document(
    pool: &PgPool,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<DocumentDto, AppError> {
    repository::find_document(pool, business_id, document_id)
        .await?
        .ok_or_else(error::document_not_found)
}

#[allow(clippy::too_many_arguments)]
pub async fn upload_document(
    pool: &PgPool,
    storage: &StorageClient,
    llm: &LlmClient,
    events: &EventBus,
    business_id: Uuid,
    source_type: &str,
    filename: Option<&str>,
    content_type: Option<&str>,
    bytes: Vec<u8>,
    max_upload_bytes: usize,
    max_upload_mb: usize,
) -> Result<UploadDocumentResponse, AppError> {
    if bytes.is_empty() {
        return Err(error::invalid_upload("File upload tidak boleh kosong."));
    }
    if bytes.len() > max_upload_bytes {
        return Err(error::file_too_large(max_upload_mb));
    }

    if source_type == "csv_mutation" {
        return process_csv_upload(pool, storage, events, business_id, bytes).await;
    }

    if !matches!(source_type, "receipt_photo" | "chat_screenshot") {
        return Err(error::invalid_upload(format!(
            "source_type '{source_type}' tidak didukung."
        )));
    }

    let (mime_type, ext) = detect_allowed_image_format(filename, content_type, &bytes)
        .map_err(error::invalid_upload)?;

    // Check and reserve LLM quota synchronously before uploading to Storage or spawning extraction.
    let quota_ticket = llm.acquire_quota(business_id)?;

    let document_id = Uuid::new_v4();
    let object_path = format!("{business_id}/{document_id}/source.{ext}");
    let uploaded = match storage
        .upload_bytes(&object_path, bytes.clone(), mime_type)
        .await
    {
        Ok(res) => res,
        Err(err) => {
            llm.release_quota(quota_ticket);
            return Err(err);
        }
    };

    let doc = match repository::insert_document(
        pool,
        document_id,
        business_id,
        source_type,
        &uploaded.storage_path,
        &uploaded.checksum_sha256,
    )
    .await
    {
        Ok(res) => res,
        Err(err) => {
            llm.release_quota(quota_ticket);
            return Err(err.into());
        }
    };

    events.publish(PipelineEvent::document_status(
        business_id,
        doc.id,
        "UPLOADED",
        serde_json::json!({
            "source_type": source_type,
            "checksum_sha256": &uploaded.checksum_sha256
        }),
    ));

    spawn_image_extraction(
        pool.clone(),
        llm.clone(),
        events.clone(),
        business_id,
        doc.id,
        source_type.to_string(),
        mime_type.to_string(),
        uploaded.checksum_sha256.clone(),
        bytes,
        quota_ticket,
    );

    Ok(UploadDocumentResponse {
        document_id: doc.id,
        source_type: source_type.to_string(),
        checksum_sha256: uploaded.checksum_sha256,
        pipeline_status: "UPLOADED".to_string(),
        total_rows: 0,
        auto_approved_count: 0,
        pending_review_count: 0,
        row_error_count: 0,
        margin_alert_ids: Vec::new(),
    })
}

pub fn validate_retry_source_type(source_type: &str) -> Result<(), AppError> {
    if source_type == "manual_entry" {
        return Err(error::retry_not_allowed(
            "Retry ekstraksi tidak berlaku untuk transaksi input manual (manual_entry).",
        ));
    }
    if !matches!(source_type, "receipt_photo" | "chat_screenshot") {
        return Err(error::retry_not_allowed(
            "Retry ekstraksi LLM hanya berlaku untuk receipt_photo dan chat_screenshot.",
        ));
    }
    Ok(())
}

pub async fn retry_document_extraction(
    pool: &PgPool,
    storage: &StorageClient,
    llm: &LlmClient,
    events: &EventBus,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<UploadDocumentResponse, AppError> {
    let existing = repository::find_document(pool, business_id, document_id)
        .await?
        .ok_or_else(error::document_not_found)?;

    validate_retry_source_type(&existing.source_type)?;
    if existing.pipeline_status != "EXTRACTION_FAILED" {
        return Err(error::retry_not_allowed(
            "Retry hanya diizinkan untuk dokumen berstatus EXTRACTION_FAILED.",
        ));
    }

    let quota_ticket = llm.acquire_quota(business_id)?;

    let bytes = match storage.download_bytes(&existing.storage_path).await {
        Ok(b) => b,
        Err(err) => {
            llm.release_quota(quota_ticket);
            return Err(err);
        }
    };
    let mime_type = mime_from_storage_path(&existing.storage_path).to_string();

    let reset_doc = match repository::reset_document_for_retry(pool, business_id, document_id).await
    {
        Ok(Some(doc)) => doc,
        Ok(None) => {
            llm.release_quota(quota_ticket);
            return Err(error::retry_not_allowed(
                "Dokumen tidak lagi berstatus EXTRACTION_FAILED.",
            ));
        }
        Err(err) => {
            llm.release_quota(quota_ticket);
            return Err(err.into());
        }
    };

    events.publish(PipelineEvent::document_status(
        business_id,
        reset_doc.id,
        "UPLOADED",
        serde_json::json!({ "retried": true }),
    ));

    spawn_image_extraction(
        pool.clone(),
        llm.clone(),
        events.clone(),
        business_id,
        reset_doc.id,
        reset_doc.source_type.clone(),
        mime_type,
        reset_doc.checksum_sha256.clone(),
        bytes,
        quota_ticket,
    );

    Ok(UploadDocumentResponse {
        document_id: reset_doc.id,
        source_type: reset_doc.source_type,
        checksum_sha256: reset_doc.checksum_sha256,
        pipeline_status: "UPLOADED".to_string(),
        total_rows: 0,
        auto_approved_count: 0,
        pending_review_count: 0,
        row_error_count: 0,
        margin_alert_ids: Vec::new(),
    })
}

#[allow(clippy::too_many_arguments)]
fn spawn_image_extraction(
    pool: PgPool,
    llm: LlmClient,
    events: EventBus,
    business_id: Uuid,
    document_id: Uuid,
    source_type: String,
    mime_type: String,
    checksum_sha256: String,
    bytes: Vec<u8>,
    quota_ticket: QuotaTicket,
) {
    tokio::spawn(async move {
        if let Err(err) = run_image_extraction_job(
            &pool,
            &llm,
            &events,
            business_id,
            document_id,
            &source_type,
            &mime_type,
            &checksum_sha256,
            &bytes,
            quota_ticket,
        )
        .await
        {
            let msg = sanitize_extraction_error_message(&err);
            tracing::error!(
                %business_id,
                %document_id,
                error = %msg,
                "async image extraction failed"
            );
            let _ = repository::mark_document_failed(&pool, business_id, document_id, &msg).await;
            let _ = record_audit_with_pool(
                &pool,
                NewAuditLog {
                    business_id,
                    actor_type: ActorType::Agent,
                    entity_type: "raw_document".to_string(),
                    entity_id: document_id,
                    action: "EXTRACTION_FAILED".to_string(),
                    before_state: None,
                    after_state: Some(serde_json::json!({ "error_message": &msg })),
                },
            )
            .await;
            events.publish(PipelineEvent::document_status(
                business_id,
                document_id,
                "EXTRACTION_FAILED",
                serde_json::json!({ "error": msg }),
            ));
        }
    });
}

#[allow(clippy::too_many_arguments)]
async fn run_image_extraction_job(
    pool: &PgPool,
    llm: &LlmClient,
    events: &EventBus,
    business_id: Uuid,
    document_id: Uuid,
    source_type: &str,
    mime_type: &str,
    checksum_sha256: &str,
    bytes: &[u8],
    quota_ticket: QuotaTicket,
) -> Result<(), AppError> {
    // Load ingredient catalog briefly and release DB connection before calling the LLM API.
    let catalog = match repository::load_ingredient_catalog_hints(pool, business_id).await {
        Ok(items) => items,
        Err(err) => {
            llm.release_quota(quota_ticket);
            return Err(err.into());
        }
    };
    let extraction =
        extract_transactions(llm, source_type, bytes, mime_type, &catalog).await?;

    let mut tx = pool.begin().await?;
    let raw_settings = repository::fetch_business_settings_tx(&mut tx, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();
    let mut duplicates =
        repository::load_duplicate_context_tx(&mut tx, business_id, document_id).await?;
    let ing_costs = repository::load_active_ingredients_by_id_tx(&mut tx, business_id).await?;

    repository::update_document_status_tx(&mut tx, business_id, document_id, "EXTRACTED").await?;

    let mut staged_count = 0usize;
    for row in &extraction.rows {
        let current_avg_cost = row
            .matched_ingredient_id
            .and_then(|id| ing_costs.get(&id).copied());

        let eval_input = StagingRuleInput {
            business_id,
            direction: row.direction,
            document_checksum_sha256: checksum_sha256.to_string(),
            tx_date: row.tx_date,
            category: row.category.clone(),
            qty: row.qty,
            unit_price: row.unit_price,
            total_amount: row.total_amount,
            current_avg_unit_cost: current_avg_cost,
            field_confidences: row.field_confidences.clone(),
        };

        let mut flags = match evaluate_staging_rules(&eval_input, &settings, &duplicates) {
            Ok(eval) => eval.flag_reasons,
            Err(_) => vec![FlagReason::LowConfidence],
        };

        if row.arithmetic_mismatch && !flags.contains(&FlagReason::LowConfidence) {
            flags.push(FlagReason::LowConfidence);
        }
        if is_purchase_transaction(row.matched_ingredient_id, row.total_amount.unwrap_or(Decimal::ZERO))
            && row.qty.is_none()
            && !flags.contains(&FlagReason::MissingRequiredField)
        {
            flags.push(FlagReason::MissingRequiredField);
        }

        if let (Some(d), Some(amt), Some(cat)) = (row.tx_date, row.total_amount, row.category.as_deref()) {
            duplicates
                .existing_tx_keys
                .insert(DuplicateKey::new(business_id, d, amt, cat));
        }

        let payload_json = serde_json::json!({
            "source": source_type,
            "ingredient_code": &row.matched_ingredient_code,
            "description": &row.description,
            "arithmetic_mismatch": row.arithmetic_mismatch,
        });
        let conf_json = serde_json::to_value(&row.field_confidences).unwrap_or_default();
        let flags_json = serde_json::to_value(&flags).unwrap_or_default();

        // Hard constraint: LLM extraction ALWAYS lands in staging_transactions (PENDING_REVIEW),
        // NEVER directly in ledger_entries.
        repository::insert_staging_row_tx(
            &mut tx,
            document_id,
            business_id,
            row.matched_ingredient_id,
            row.category.as_deref(),
            row.tx_date,
            row.qty,
            row.unit_price,
            row.total_amount,
            &payload_json,
            &conf_json,
            &flags_json,
        )
        .await?;
        staged_count += 1;
    }

    repository::update_document_status_tx(&mut tx, business_id, document_id, "PENDING_REVIEW")
        .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Agent,
            entity_type: "raw_document".to_string(),
            entity_id: document_id,
            action: "IMAGE_EXTRACTED_TO_STAGING".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "source_type": source_type,
                "staged_rows": staged_count,
                "pipeline_status": "PENDING_REVIEW"
            })),
        },
    )
    .await?;

    tx.commit().await?;

    // Emit SSE status transitions strictly after COMMIT succeeds.
    events.publish(PipelineEvent::document_status(
        business_id,
        document_id,
        "EXTRACTED",
        serde_json::json!({ "staged_rows": staged_count }),
    ));
    events.publish(PipelineEvent::document_status(
        business_id,
        document_id,
        "PENDING_REVIEW",
        serde_json::json!({ "staged_rows": staged_count }),
    ));

    Ok(())
}

async fn process_csv_upload(
    pool: &PgPool,
    storage: &StorageClient,
    events: &EventBus,
    business_id: Uuid,
    bytes: Vec<u8>,
) -> Result<UploadDocumentResponse, AppError> {
    let document_id = Uuid::new_v4();
    let object_path = format!("{business_id}/{document_id}/mutation.csv");
    let uploaded = storage
        .upload_bytes(&object_path, bytes.clone(), "text/csv")
        .await?;

    let doc = repository::insert_document(
        pool,
        document_id,
        business_id,
        "csv_mutation",
        &uploaded.storage_path,
        &uploaded.checksum_sha256,
    )
    .await?;

    let parsed = match parse_mutation_csv(&bytes) {
        Ok(res) => res,
        Err(csv_err) => {
            let msg = csv_err.to_string();
            repository::mark_document_failed(pool, business_id, doc.id, &msg).await?;
            events.publish(PipelineEvent::document_status(
                business_id,
                doc.id,
                "EXTRACTION_FAILED",
                serde_json::json!({ "error": msg }),
            ));
            return Err(error::invalid_csv_format(msg));
        }
    };

    let mut tx = pool.begin().await?;
    let raw_settings = repository::fetch_business_settings_tx(&mut tx, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();
    let mut duplicates =
        repository::load_duplicate_context_tx(&mut tx, business_id, doc.id).await?;
    let ing_by_code = repository::load_active_ingredients_by_code_tx(&mut tx, business_id).await?;

    repository::update_document_status_tx(&mut tx, business_id, doc.id, "EXTRACTED").await?;

    let mut auto_approved_count = 0usize;
    let mut pending_review_count = 0usize;
    let mut margin_alert_ids = Vec::new();
    let mut deferred_events = vec![
        PipelineEvent::document_status(
            business_id,
            doc.id,
            "UPLOADED",
            serde_json::json!({ "checksum_sha256": &uploaded.checksum_sha256 }),
        ),
        PipelineEvent::document_status(
            business_id,
            doc.id,
            "EXTRACTED",
            serde_json::json!({
                "valid_rows": parsed.rows.len(),
                "row_errors": parsed.errors.len()
            }),
        ),
    ];

    let mut auto_approve_ids = Vec::new();

    for row in &parsed.rows {
        let matched_ingredient = row
            .ingredient_code
            .as_deref()
            .map(|c| c.trim().to_ascii_lowercase())
            .and_then(|key| ing_by_code.get(&key).copied());

        let ingredient_id = matched_ingredient.map(|(id, _)| id);
        let avg_unit_cost = matched_ingredient.map(|(_, avg)| avg);

        let mut confidences = BTreeMap::new();
        confidences.insert("tx_date".to_string(), Decimal::ONE);
        confidences.insert("category".to_string(), Decimal::ONE);
        confidences.insert("total_amount".to_string(), Decimal::ONE);
        if row.qty.is_some() {
            confidences.insert("qty".to_string(), Decimal::ONE);
        }
        if row.unit_price.is_some() {
            confidences.insert("unit_price".to_string(), Decimal::ONE);
        }

        let direction = if row.total_amount > Decimal::ZERO {
            TransactionDirection::Income
        } else {
            TransactionDirection::Expense
        };

        let eval_input = StagingRuleInput {
            business_id,
            direction: Some(direction),
            document_checksum_sha256: uploaded.checksum_sha256.clone(),
            tx_date: Some(row.tx_date),
            category: Some(row.category.clone()),
            qty: row.qty,
            unit_price: row.unit_price,
            total_amount: Some(row.total_amount),
            current_avg_unit_cost: avg_unit_cost,
            field_confidences: confidences.clone(),
        };

        let mut eval = evaluate_staging_rules(&eval_input, &settings, &duplicates)
            .map_err(|err| error::invalid_csv_format(err.to_string()))?;

        duplicates.existing_tx_keys.insert(DuplicateKey::new(
            business_id,
            row.tx_date,
            row.total_amount,
            &row.category,
        ));

        if is_purchase_transaction(ingredient_id, row.total_amount) && row.qty.is_none() {
            if !eval.flag_reasons.contains(&FlagReason::MissingRequiredField) {
                eval.flag_reasons.push(FlagReason::MissingRequiredField);
            }
            eval.status = ReviewStatus::PendingReview;
        }

        let payload_json = serde_json::json!({
            "source": "csv_mutation",
            "row_number": row.row_number,
            "ingredient_code": &row.ingredient_code,
            "description": &row.description,
        });
        let conf_json = serde_json::to_value(&confidences).unwrap_or_default();
        let flags_json = serde_json::to_value(&eval.flag_reasons).unwrap_or_default();

        let staging_id = repository::insert_staging_row_tx(
            &mut tx,
            doc.id,
            business_id,
            ingredient_id,
            Some(&row.category),
            Some(row.tx_date),
            row.qty,
            row.unit_price,
            Some(row.total_amount),
            &payload_json,
            &conf_json,
            &flags_json,
        )
        .await?;

        if eval.status == ReviewStatus::AutoApproved {
            auto_approve_ids.push(staging_id);
        } else {
            pending_review_count += 1;
        }
    }

    for err_row in &parsed.errors {
        let payload_json = serde_json::json!({
            "source": "csv_mutation",
            "row_number": err_row.row_number,
            "csv_error": &err_row.reason,
            "raw_values": &err_row.raw_values,
        });
        let flags_json = serde_json::json!(["MISSING_REQUIRED_FIELD"]);
        repository::insert_staging_row_tx(
            &mut tx,
            doc.id,
            business_id,
            None,
            None,
            None,
            None,
            None,
            None,
            &payload_json,
            &serde_json::json!({}),
            &flags_json,
        )
        .await?;
        pending_review_count += 1;
    }

    let mut final_status = if pending_review_count > 0 {
        "PENDING_REVIEW".to_string()
    } else if auto_approve_ids.is_empty() {
        "EXTRACTED".to_string()
    } else {
        "POSTED".to_string()
    };

    for staging_id in auto_approve_ids {
        let (posted, mut evs) = post_staging_in_tx(
            &mut tx,
            business_id,
            staging_id,
            &ApproveStagingRequest::default(),
            ReviewStatus::AutoApproved,
            ActorType::System,
            &settings,
        )
        .await?;
        auto_approved_count += 1;
        margin_alert_ids.extend(posted.margin_alert_ids);
        final_status = posted.document_pipeline_status;
        deferred_events.append(&mut evs);
    }

    repository::update_document_status_tx(&mut tx, business_id, doc.id, &final_status).await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::System,
            entity_type: "raw_document".to_string(),
            entity_id: doc.id,
            action: "CSV_DOCUMENT_PROCESSED".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "pipeline_status": &final_status,
                "auto_approved_count": auto_approved_count,
                "pending_review_count": pending_review_count,
                "row_error_count": parsed.errors.len(),
                "checksum_sha256": &uploaded.checksum_sha256
            })),
        },
    )
    .await?;

    tx.commit().await?;

    for event in deferred_events {
        events.publish(event);
    }

    Ok(UploadDocumentResponse {
        document_id: doc.id,
        source_type: "csv_mutation".to_string(),
        checksum_sha256: uploaded.checksum_sha256,
        pipeline_status: final_status,
        total_rows: parsed.rows.len() + parsed.errors.len(),
        auto_approved_count,
        pending_review_count,
        row_error_count: parsed.errors.len(),
        margin_alert_ids,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn infers_and_validates_source_type() {
        assert_eq!(
            infer_source_type(None, Some("mutasi.CSV"), None).unwrap(),
            "csv_mutation"
        );
        assert_eq!(
            infer_source_type(None, None, Some("text/csv")).unwrap(),
            "csv_mutation"
        );
        assert_eq!(
            infer_source_type(Some("receipt_photo"), Some("nota.jpg"), None).unwrap(),
            "receipt_photo"
        );
        assert!(infer_source_type(None, Some("nota.jpg"), Some("image/jpeg")).is_err());
        assert!(infer_source_type(Some("pdf"), None, None).is_err());
    }

    #[test]
    fn maps_extraction_failed_message_without_secret_leaks() {
        let err = AppError::upstream("LLM_TIMEOUT", "Permintaan ke layanan LLM kehabisan waktu.");
        assert_eq!(
            sanitize_extraction_error_message(&err),
            "LLM_TIMEOUT: Permintaan ke layanan LLM kehabisan waktu."
        );
        assert_eq!(mime_from_storage_path("biz/doc/source.png"), "image/png");
        assert_eq!(mime_from_storage_path("biz/doc/source.webp"), "image/webp");
        assert_eq!(mime_from_storage_path("biz/doc/source.jpg"), "image/jpeg");
    }

    #[test]
    fn rejects_retry_for_manual_entry_and_csv_mutation() {
        assert!(validate_retry_source_type("receipt_photo").is_ok());
        assert!(validate_retry_source_type("chat_screenshot").is_ok());

        let manual_err = validate_retry_source_type("manual_entry").unwrap_err();
        assert_eq!(manual_err.status, axum::http::StatusCode::CONFLICT);
        assert!(manual_err.message.contains("manual_entry"));

        let csv_err = validate_retry_source_type("csv_mutation").unwrap_err();
        assert_eq!(csv_err.status, axum::http::StatusCode::CONFLICT);
    }
}
