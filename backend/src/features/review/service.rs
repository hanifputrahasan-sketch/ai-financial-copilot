use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use std::collections::BTreeMap;
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_in_tx, ActorType, NewAuditLog},
        intake::repository as intake_repo,
        margin_copilot::calculator::{
            calculate_bundling_proposal, calculate_margin_offline_pct, calculate_margin_online_pct,
            calculate_menu_hpp, calculate_price_adjust_proposal,
            calculate_supplier_negotiation_proposal, calculate_weighted_avg_unit_cost,
            normalize_unit, round_money, round_unit_cost, Channel, PurchaseHistoryPoint,
            RecipeIngredientInput,
        },
        master_data::dto::{MenuItemDto, RecipeIngredientRowDto},
        review::{
            dto::{
                ApproveStagingRequest, ApproveStagingResponse, CreateManualStagingRequest,
                RejectStagingRequest, RejectStagingResponse, StagingListQuery,
                StagingTransactionDto,
            },
            error, repository,
            rules::{
                build_idempotency_key, evaluate_staging_rules, is_purchase_transaction,
                should_trigger_margin_alert, validate_sign_convention, BusinessRuleSettings,
                FlagReason, ReviewStatus, StagingRuleInput, TransactionDirection,
            },
        },
    },
    shared::{
        error::{is_unique_violation, AppError},
        events::{EventBus, PipelineEvent},
        storage::sha256_hex,
    },
};

const DEFAULT_NEGOTIATION_DISCOUNT_PCT: i64 = 10;

pub fn clamp_staging_limit(limit: Option<i64>) -> i64 {
    limit.unwrap_or(50).clamp(1, 200)
}

pub fn normalize_review_status_filter(raw: Option<&str>) -> Result<Option<String>, AppError> {
    let Some(val) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let upper = val.to_ascii_uppercase();
    if matches!(
        upper.as_str(),
        "PENDING_REVIEW" | "AUTO_APPROVED" | "APPROVED" | "REJECTED"
    ) {
        Ok(Some(upper))
    } else {
        Err(error::invalid_review_input(format!(
            "Filter status '{val}' tidak valid."
        )))
    }
}

pub async fn list_staging(
    pool: &PgPool,
    business_id: Uuid,
    query: StagingListQuery,
) -> Result<Vec<StagingTransactionDto>, AppError> {
    let status = normalize_review_status_filter(query.status.as_deref())?;
    let limit = clamp_staging_limit(query.limit);
    Ok(
        repository::list_staging(pool, business_id, status.as_deref(), query.document_id, limit)
            .await?,
    )
}

pub async fn get_staging(
    pool: &PgPool,
    business_id: Uuid,
    staging_id: Uuid,
) -> Result<StagingTransactionDto, AppError> {
    repository::find_staging(pool, business_id, staging_id)
        .await?
        .ok_or_else(error::staging_not_found)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedManualEntry {
    pub direction: TransactionDirection,
    pub signed_total_amount: Decimal,
    pub category: String,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub description: Option<String>,
    pub merchant_name: Option<String>,
    pub notes: Option<String>,
    pub payment_method: Option<String>,
}

pub fn validate_manual_staging_request(
    req: &CreateManualStagingRequest,
) -> Result<ValidatedManualEntry, AppError> {
    let dir_raw = req.direction.trim().to_ascii_uppercase();
    let direction = match dir_raw.as_str() {
        "INCOME" => TransactionDirection::Income,
        "EXPENSE" => TransactionDirection::Expense,
        other => {
            return Err(error::invalid_review_input(format!(
                "direction '{other}' tidak valid (gunakan: INCOME atau EXPENSE)."
            )));
        }
    };

    if req.amount <= Decimal::ZERO {
        return Err(error::invalid_review_input(
            "amount harus berupa nominal positif lebih besar dari 0.",
        ));
    }
    let rounded_amount = round_money(req.amount);
    if rounded_amount <= Decimal::ZERO {
        return Err(error::invalid_review_input(
            "amount harus lebih besar dari 0 setelah pembulatan 2 desimal.",
        ));
    }
    let signed_total_amount = match direction {
        TransactionDirection::Income => rounded_amount,
        TransactionDirection::Expense => -rounded_amount,
    };

    let category = req.category.trim();
    if category.is_empty() {
        return Err(error::invalid_review_input("category wajib diisi."));
    }

    let unit_price = req.unit_price.map(round_unit_cost);
    validate_sign_convention(
        Some(direction),
        Some(signed_total_amount),
        req.qty,
        unit_price,
    )
    .map_err(|err| error::invalid_review_input(err.to_string()))?;

    let clean_opt = |v: &Option<String>| {
        v.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };

    Ok(ValidatedManualEntry {
        direction,
        signed_total_amount,
        category: category.to_string(),
        qty: req.qty,
        unit_price,
        description: clean_opt(&req.description),
        merchant_name: clean_opt(&req.merchant_name),
        notes: clean_opt(&req.notes),
        payment_method: clean_opt(&req.payment_method),
    })
}

/// Inserts a manual entry anchored to a `raw_documents` row (`source_type = 'manual_entry'`)
/// and ALWAYS lands in `staging_transactions` with `review_status = 'PENDING_REVIEW'`.
pub async fn create_manual_staging(
    pool: &PgPool,
    events: &EventBus,
    business_id: Uuid,
    req: CreateManualStagingRequest,
) -> Result<StagingTransactionDto, AppError> {
    let valid = validate_manual_staging_request(&req)?;
    let document_id = Uuid::new_v4();
    let storage_path = format!("manual/{business_id}/{document_id}");
    let checksum_input = format!(
        "manual|{business_id}|{tx_date}|{category}|{total}|{desc}|{merchant}|{method}",
        tx_date = req.tx_date,
        category = valid.category,
        total = valid.signed_total_amount,
        desc = valid.description.as_deref().unwrap_or(""),
        merchant = valid.merchant_name.as_deref().unwrap_or(""),
        method = valid.payment_method.as_deref().unwrap_or(""),
    );
    let checksum_sha256 = sha256_hex(checksum_input.as_bytes());

    let mut tx = pool.begin().await?;
    let raw_settings = repository::fetch_business_settings_tx(&mut tx, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();

    let current_avg_unit_cost = match req.ingredient_id {
        Some(ing_id) => Some(
            repository::lock_ingredient_avg_cost_tx(&mut tx, business_id, ing_id)
                .await?
                .ok_or_else(error::ingredient_not_found)?,
        ),
        None => None,
    };

    repository::insert_manual_anchor_document_tx(
        &mut tx,
        document_id,
        business_id,
        &storage_path,
        &checksum_sha256,
    )
    .await?;

    let duplicates = intake_repo::load_duplicate_context_tx(&mut tx, business_id, document_id).await?;

    let mut field_confidences = BTreeMap::new();
    field_confidences.insert("tx_date".to_string(), Decimal::ONE);
    field_confidences.insert("category".to_string(), Decimal::ONE);
    field_confidences.insert("total_amount".to_string(), Decimal::ONE);
    if valid.qty.is_some() {
        field_confidences.insert("qty".to_string(), Decimal::ONE);
    }
    if valid.unit_price.is_some() {
        field_confidences.insert("unit_price".to_string(), Decimal::ONE);
    }

    let eval_input = StagingRuleInput {
        business_id,
        direction: Some(valid.direction),
        document_checksum_sha256: checksum_sha256,
        tx_date: Some(req.tx_date),
        category: Some(valid.category.clone()),
        qty: valid.qty,
        unit_price: valid.unit_price,
        total_amount: Some(valid.signed_total_amount),
        current_avg_unit_cost,
        field_confidences: field_confidences.clone(),
    };

    let mut flag_reasons = evaluate_staging_rules(&eval_input, &settings, &duplicates)
        .map_err(|err| error::invalid_review_input(err.to_string()))?
        .flag_reasons;

    if is_purchase_transaction(req.ingredient_id, valid.signed_total_amount)
        && valid.qty.is_none()
        && !flag_reasons.contains(&FlagReason::MissingRequiredField)
    {
        flag_reasons.push(FlagReason::MissingRequiredField);
    }

    let payload_json = serde_json::json!({
        "source": "manual_entry",
        "description": valid.description,
        "merchant_name": valid.merchant_name,
        "notes": valid.notes,
        "payment_method": valid.payment_method,
    });
    let conf_json = serde_json::to_value(&field_confidences).unwrap_or_default();
    let flags_json = serde_json::to_value(&flag_reasons).unwrap_or_default();

    // Always force PENDING_REVIEW — manual input must pass human review before ledger posting.
    let staging = repository::insert_manual_staging_row_tx(
        &mut tx,
        document_id,
        business_id,
        req.ingredient_id,
        &valid.category,
        req.tx_date,
        valid.qty,
        valid.unit_price,
        valid.signed_total_amount,
        &payload_json,
        &conf_json,
        &flags_json,
    )
    .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "staging_transaction".to_string(),
            entity_id: staging.id,
            action: "MANUAL_STAGING_CREATED".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "document_id": document_id,
                "source_type": "manual_entry",
                "staging": &staging,
                "flag_reasons": &flag_reasons,
            })),
        },
    )
    .await?;

    tx.commit().await?;

    events.publish(PipelineEvent::document_status(
        business_id,
        document_id,
        "PENDING_REVIEW",
        serde_json::json!({
            "source_type": "manual_entry",
            "staging_id": staging.id,
            "flag_reasons": flag_reasons,
        }),
    ));

    Ok(staging)
}

pub async fn approve_staging(
    pool: &PgPool,
    events: &EventBus,
    business_id: Uuid,
    staging_id: Uuid,
    req: ApproveStagingRequest,
) -> Result<ApproveStagingResponse, AppError> {
    let mut tx = pool.begin().await?;
    let raw_settings = repository::fetch_business_settings_tx(&mut tx, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();

    let (response, pending_events) = post_staging_in_tx(
        &mut tx,
        business_id,
        staging_id,
        &req,
        ReviewStatus::Approved,
        ActorType::Human,
        &settings,
    )
    .await?;

    tx.commit().await?;

    // Emit SSE events strictly after COMMIT succeeds.
    for event in pending_events {
        events.publish(event);
    }

    Ok(response)
}

pub async fn reject_staging(
    pool: &PgPool,
    events: &EventBus,
    business_id: Uuid,
    staging_id: Uuid,
    req: RejectStagingRequest,
) -> Result<RejectStagingResponse, AppError> {
    let mut tx = pool.begin().await?;
    let before = repository::lock_staging_tx(&mut tx, business_id, staging_id)
        .await?
        .ok_or_else(error::staging_not_found)?;

    if before.review_status != "PENDING_REVIEW" {
        return Err(error::already_decided());
    }

    let mut payload = before.extracted_payload.clone();
    if let Some(reason) = req.reason.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert(
                "rejection_reason".to_string(),
                serde_json::Value::String(reason.to_string()),
            );
        }
    }

    let after = repository::update_staging_tx(
        &mut tx,
        business_id,
        staging_id,
        before.ingredient_id,
        before.category.as_deref(),
        before.tx_date,
        before.qty,
        before.unit_price,
        before.total_amount,
        &payload,
        "REJECTED",
    )
    .await?;

    let doc_status = resolve_document_pipeline_status(&mut tx, business_id, before.document_id).await?;
    repository::update_document_status_tx(&mut tx, business_id, before.document_id, &doc_status)
        .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "staging_transaction".to_string(),
            entity_id: staging_id,
            action: "STAGING_REJECTED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&after).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;

    events.publish(PipelineEvent::document_status(
        business_id,
        after.document_id,
        &doc_status,
        serde_json::json!({ "staging_id": staging_id, "review_status": "REJECTED" }),
    ));

    Ok(RejectStagingResponse {
        staging: after,
        document_pipeline_status: doc_status,
    })
}

/// Posts a single staging transaction atomically within an open DB transaction.
/// Returns `(response, deferred_events)`; caller MUST commit before publishing `deferred_events`.
pub async fn post_staging_in_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    staging_id: Uuid,
    override_req: &ApproveStagingRequest,
    target_status: ReviewStatus,
    actor_type: ActorType,
    settings: &BusinessRuleSettings,
) -> Result<(ApproveStagingResponse, Vec<PipelineEvent>), AppError> {
    let before = repository::lock_staging_tx(tx, business_id, staging_id)
        .await?
        .ok_or_else(error::staging_not_found)?;

    if before.review_status != "PENDING_REVIEW" {
        return Err(error::already_approved());
    }

    let ingredient_id = override_req.ingredient_id.or(before.ingredient_id);
    let tx_date = override_req
        .tx_date
        .or(before.tx_date)
        .ok_or_else(|| error::invalid_review_input("tx_date wajib diisi sebelum pengesahan."))?;
    let category = override_req
        .category
        .as_deref()
        .or(before.category.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| error::invalid_review_input("category wajib diisi sebelum pengesahan."))?
        .to_string();
    let total_amount = round_money(
        override_req
            .total_amount
            .or(before.total_amount)
            .ok_or_else(|| {
                error::invalid_review_input("total_amount wajib diisi sebelum pengesahan.")
            })?,
    );
    if total_amount.is_zero() {
        return Err(error::invalid_review_input(
            "total_amount tidak boleh bernilai 0.",
        ));
    }

    let qty = override_req.qty.or(before.qty);
    let mut unit_price = override_req.unit_price.or(before.unit_price);

    let direction = if total_amount > Decimal::ZERO {
        TransactionDirection::Income
    } else {
        TransactionDirection::Expense
    };
    validate_sign_convention(Some(direction), Some(total_amount), qty, unit_price)
        .map_err(|err| error::invalid_review_input(err.to_string()))?;

    let is_purchase = is_purchase_transaction(ingredient_id, total_amount);
    if is_purchase {
        let purchase_qty = qty.ok_or_else(|| {
            error::invalid_review_input(
                "qty wajib diisi dan > 0 untuk transaksi pembelian bahan baku.",
            )
        })?;
        if unit_price.is_none() {
            unit_price = Some(round_unit_cost(total_amount.abs() / purchase_qty));
        }
    }
    let unit_cost = unit_price.map(round_unit_cost);

    let mut payload = before.extracted_payload.clone();
    if let Some(note) = override_req
        .resolution_note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert(
                "resolution_note".to_string(),
                serde_json::Value::String(note.to_string()),
            );
        }
    }

    let status_str = match target_status {
        ReviewStatus::Approved => "APPROVED",
        ReviewStatus::AutoApproved => "AUTO_APPROVED",
        _ => {
            return Err(error::invalid_review_input(
                "Status target pengesahan tidak valid.",
            ));
        }
    };

    // Snapshot ingredient & affected menu recipes before updating avg_unit_cost.
    let mut old_avg_cost: Option<Decimal> = None;
    let mut purchase_history: Vec<PurchaseHistoryPoint> = Vec::new();
    let mut affected_snapshots: Vec<(MenuItemDto, Vec<RecipeIngredientRowDto>)> = Vec::new();

    if let (true, Some(ing_id)) = (is_purchase, ingredient_id) {
        let locked_avg = repository::lock_ingredient_avg_cost_tx(tx, business_id, ing_id)
            .await?
            .ok_or_else(error::ingredient_not_found)?;
        old_avg_cost = Some(locked_avg);
        purchase_history = repository::fetch_purchase_history_tx(tx, business_id, ing_id).await?;
        let menus = repository::fetch_affected_menus_tx(tx, business_id, ing_id).await?;
        for menu in menus {
            let rows = repository::fetch_menu_recipe_rows_tx(tx, business_id, menu.id).await?;
            affected_snapshots.push((menu, rows));
        }
    }

    let after_staging = repository::update_staging_tx(
        tx,
        business_id,
        staging_id,
        ingredient_id,
        Some(&category),
        Some(tx_date),
        qty,
        unit_cost,
        Some(total_amount),
        &payload,
        status_str,
    )
    .await?;

    let idempotency_key = build_idempotency_key(business_id, staging_id);
    let ledger_entry = match repository::insert_ledger_entry_tx(
        tx,
        business_id,
        staging_id,
        &idempotency_key,
        &category,
        tx_date,
        ingredient_id,
        qty,
        unit_cost,
        total_amount,
    )
    .await
    {
        Ok(entry) => entry,
        Err(err) if is_unique_violation(&err) => return Err(error::already_approved()),
        Err(err) => return Err(AppError::from(err)),
    };

    let mut updated_avg_unit_cost = None;
    let mut margin_alert_ids = Vec::new();
    let mut deferred_events = Vec::new();

    if let (true, Some(ing_id), Some(purchase_qty), Some(purchase_cost)) =
        (is_purchase, ingredient_id, qty, unit_cost)
    {
        let new_avg = calculate_weighted_avg_unit_cost(
            &purchase_history,
            PurchaseHistoryPoint {
                qty: purchase_qty,
                unit_cost: purchase_cost,
            },
        )
        .map_err(|err| error::invalid_review_input(err.to_string()))?;

        repository::update_ingredient_avg_cost_tx(tx, business_id, ing_id, new_avg).await?;
        updated_avg_unit_cost = Some(new_avg);

        record_audit_in_tx(
            tx,
            NewAuditLog {
                business_id,
                actor_type: ActorType::System,
                entity_type: "ingredient".to_string(),
                entity_id: ing_id,
                action: "AVG_UNIT_COST_UPDATED".to_string(),
                before_state: Some(serde_json::json!({ "avg_unit_cost": old_avg_cost })),
                after_state: Some(serde_json::json!({
                    "avg_unit_cost": new_avg,
                    "ledger_id": ledger_entry.id
                })),
            },
        )
        .await?;

        for (menu, recipe_rows) in affected_snapshots {
            let Some(old_inputs) = to_calc_inputs(&recipe_rows) else {
                continue;
            };
            let Ok(old_hpp) = calculate_menu_hpp(&old_inputs) else {
                continue;
            };

            let mut new_inputs = old_inputs.clone();
            for item in &mut new_inputs {
                if item.ingredient_id == ing_id {
                    item.avg_unit_cost = new_avg;
                }
            }
            let Ok(new_hpp) = calculate_menu_hpp(&new_inputs) else {
                continue;
            };

            for (channel, selling_price) in [
                (Channel::Offline, menu.price_offline),
                (Channel::Online, menu.price_online),
            ] {
                if selling_price <= Decimal::ZERO {
                    continue;
                }

                let (old_margin, new_margin) = match channel {
                    Channel::Offline => (
                        calculate_margin_offline_pct(old_hpp, selling_price),
                        calculate_margin_offline_pct(new_hpp, selling_price),
                    ),
                    Channel::Online => (
                        calculate_margin_online_pct(
                            old_hpp,
                            selling_price,
                            menu.online_commission_pct,
                        )
                        .ok()
                        .flatten(),
                        calculate_margin_online_pct(
                            new_hpp,
                            selling_price,
                            menu.online_commission_pct,
                        )
                        .ok()
                        .flatten(),
                    ),
                };

                let (Some(old_m), Some(new_m)) = (old_margin, new_margin) else {
                    continue;
                };
                if !should_trigger_margin_alert(old_m, new_m, settings) {
                    continue;
                }

                let channel_str = match channel {
                    Channel::Offline => "OFFLINE",
                    Channel::Online => "ONLINE",
                };

                let alert_id = repository::insert_margin_alert_tx(
                    tx,
                    business_id,
                    menu.id,
                    ledger_entry.id,
                    channel_str,
                    round_money(old_hpp),
                    round_money(new_hpp),
                    old_m,
                    new_m,
                )
                .await?;
                margin_alert_ids.push(alert_id);

                insert_three_action_proposals_tx(
                    tx,
                    alert_id,
                    channel,
                    &menu,
                    &new_inputs,
                    new_hpp,
                    selling_price,
                    ing_id,
                )
                .await?;

                record_audit_in_tx(
                    tx,
                    NewAuditLog {
                        business_id,
                        actor_type: ActorType::System,
                        entity_type: "margin_alert".to_string(),
                        entity_id: alert_id,
                        action: "MARGIN_ALERT_CREATED".to_string(),
                        before_state: Some(serde_json::json!({
                            "menu_item_id": menu.id,
                            "channel": channel_str,
                            "hpp_menu": old_hpp,
                            "margin_pct": old_m
                        })),
                        after_state: Some(serde_json::json!({
                            "menu_item_id": menu.id,
                            "channel": channel_str,
                            "hpp_menu": new_hpp,
                            "margin_pct": new_m,
                            "proposals_created": 3
                        })),
                    },
                )
                .await?;

                deferred_events.push(PipelineEvent::domain_event(
                    business_id,
                    "margin_alert_created",
                    Some(after_staging.document_id),
                    Some("PENDING_APPROVAL".to_string()),
                    serde_json::json!({
                        "alert_id": alert_id,
                        "menu_item_id": menu.id,
                        "channel": channel_str,
                        "old_margin_pct": old_m,
                        "new_margin_pct": new_m
                    }),
                ));
            }
        }
    }

    let doc_status =
        resolve_document_pipeline_status(tx, business_id, after_staging.document_id).await?;
    repository::update_document_status_tx(tx, business_id, after_staging.document_id, &doc_status)
        .await?;

    let action = if target_status == ReviewStatus::Approved {
        "STAGING_APPROVED"
    } else {
        "STAGING_AUTO_APPROVED"
    };
    record_audit_in_tx(
        tx,
        NewAuditLog {
            business_id,
            actor_type,
            entity_type: "staging_transaction".to_string(),
            entity_id: staging_id,
            action: action.to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::json!({
                "staging": &after_staging,
                "ledger_entry": &ledger_entry,
                "margin_alert_ids": &margin_alert_ids
            })),
        },
    )
    .await?;

    deferred_events.push(PipelineEvent::document_status(
        business_id,
        after_staging.document_id,
        &doc_status,
        serde_json::json!({
            "staging_id": staging_id,
            "ledger_id": ledger_entry.id,
            "margin_alert_ids": &margin_alert_ids
        }),
    ));

    Ok((
        ApproveStagingResponse {
            staging: after_staging,
            ledger_entry,
            updated_avg_unit_cost,
            margin_alert_ids,
            document_pipeline_status: doc_status,
        },
        deferred_events,
    ))
}

fn to_calc_inputs(rows: &[RecipeIngredientRowDto]) -> Option<Vec<RecipeIngredientInput>> {
    rows.iter()
        .map(|row| {
            Some(RecipeIngredientInput {
                ingredient_id: row.ingredient_id,
                qty_required: row.qty_required,
                recipe_unit: normalize_unit(&row.recipe_unit).ok()?,
                ingredient_base_unit: normalize_unit(&row.ingredient_base_unit).ok()?,
                avg_unit_cost: row.avg_unit_cost,
                is_deleted: row.is_deleted,
            })
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
async fn insert_three_action_proposals_tx(
    tx: &mut Transaction<'_, Postgres>,
    alert_id: Uuid,
    channel: Channel,
    menu: &MenuItemDto,
    new_recipe: &[RecipeIngredientInput],
    new_hpp: Decimal,
    selling_price: Decimal,
    target_ingredient_id: Uuid,
) -> Result<(), AppError> {
    let commission = match channel {
        Channel::Offline => Decimal::ZERO,
        Channel::Online => menu.online_commission_pct,
    };

    let price_adjust =
        calculate_price_adjust_proposal(channel, new_hpp, menu.target_margin_pct, commission)
            .map_err(|err| error::invalid_review_input(err.to_string()))?;
    let price_adjust_json = serde_json::to_value(&price_adjust).unwrap_or_default();
    repository::insert_action_proposal_tx(tx, alert_id, "PRICE_ADJUST", &price_adjust_json).await?;

    let bundling = calculate_bundling_proposal(channel, &[new_hpp], selling_price, commission)
        .map_err(|err| error::invalid_review_input(err.to_string()))?;
    let mut bundling_json = serde_json::to_value(&bundling).unwrap_or_default();
    if let Some(obj) = bundling_json.as_object_mut() {
        obj.insert("single_item_baseline".to_string(), serde_json::json!(true));
        obj.insert(
            "note".to_string(),
            serde_json::json!(
                "Baseline 1 menu; tambahkan menu pendamping untuk simulasi paket bundling."
            ),
        );
    }
    repository::insert_action_proposal_tx(tx, alert_id, "BUNDLING", &bundling_json).await?;

    let negotiation = calculate_supplier_negotiation_proposal(
        channel,
        new_recipe,
        target_ingredient_id,
        Decimal::from(DEFAULT_NEGOTIATION_DISCOUNT_PCT),
        selling_price,
        commission,
    )
    .map_err(|err| error::invalid_review_input(err.to_string()))?;
    let negotiation_json = serde_json::to_value(&negotiation).unwrap_or_default();
    repository::insert_action_proposal_tx(
        tx,
        alert_id,
        "SUPPLIER_NEGOTIATION",
        &negotiation_json,
    )
    .await?;

    Ok(())
}

async fn resolve_document_pipeline_status(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    document_id: Uuid,
) -> Result<String, AppError> {
    let pending = repository::count_pending_staging_for_doc_tx(tx, business_id, document_id).await?;
    if pending > 0 {
        return Ok("PENDING_REVIEW".to_string());
    }
    let alerts = repository::count_alerts_for_doc_tx(tx, business_id, document_id).await?;
    if alerts > 0 {
        Ok("PENDING_APPROVAL".to_string())
    } else {
        Ok("ANALYZED".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_and_validates_review_status_filter() {
        assert_eq!(normalize_review_status_filter(None).unwrap(), None);
        assert_eq!(normalize_review_status_filter(Some("  ")).unwrap(), None);
        assert_eq!(
            normalize_review_status_filter(Some("pending_review")).unwrap(),
            Some("PENDING_REVIEW".to_string())
        );
        assert_eq!(
            normalize_review_status_filter(Some("APPROVED")).unwrap(),
            Some("APPROVED".to_string())
        );
        assert!(normalize_review_status_filter(Some("UNKNOWN")).is_err());
    }

    #[test]
    fn clamps_staging_limit() {
        assert_eq!(clamp_staging_limit(None), 50);
        assert_eq!(clamp_staging_limit(Some(0)), 1);
        assert_eq!(clamp_staging_limit(Some(999)), 200);
    }

    #[test]
    fn validates_manual_staging_direction_and_positive_amount() {
        use std::str::FromStr;

        let base_date = chrono::NaiveDate::from_ymd_opt(2027, 1, 2).unwrap();
        let income = validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "income".to_string(),
            amount: Decimal::from_str("150000.00").unwrap(),
            category: " Penjualan ".to_string(),
            description: Some(" Penjualan kasir pagi ".to_string()),
            merchant_name: None,
            notes: None,
            payment_method: Some("QRIS".to_string()),
            ingredient_id: None,
            qty: None,
            unit_price: None,
        })
        .unwrap();
        assert_eq!(income.direction, TransactionDirection::Income);
        assert_eq!(income.signed_total_amount, Decimal::from_str("150000.00").unwrap());
        assert_eq!(income.category, "Penjualan");

        let expense = validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "EXPENSE".to_string(),
            amount: Decimal::from_str("42000.50").unwrap(),
            category: "Bahan baku".to_string(),
            description: Some("Beli ayam".to_string()),
            merchant_name: Some("Toko Ayam".to_string()),
            notes: None,
            payment_method: None,
            ingredient_id: None,
            qty: Some(Decimal::from_str("1.000").unwrap()),
            unit_price: Some(Decimal::from_str("42000.50").unwrap()),
        })
        .unwrap();
        assert_eq!(expense.direction, TransactionDirection::Expense);
        assert_eq!(expense.signed_total_amount, Decimal::from_str("-42000.50").unwrap());

        // Reject negative/zero amount, empty category, invalid direction, and qty <= 0.
        assert!(validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "INCOME".to_string(),
            amount: Decimal::ZERO,
            category: "Penjualan".to_string(),
            description: None,
            merchant_name: None,
            notes: None,
            payment_method: None,
            ingredient_id: None,
            qty: None,
            unit_price: None,
        })
        .is_err());

        assert!(validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "EXPENSE".to_string(),
            amount: Decimal::from(-5000),
            category: "Operasional".to_string(),
            description: None,
            merchant_name: None,
            notes: None,
            payment_method: None,
            ingredient_id: None,
            qty: None,
            unit_price: None,
        })
        .is_err());

        assert!(validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "TRANSFER".to_string(),
            amount: Decimal::from(5000),
            category: "Lainnya".to_string(),
            description: None,
            merchant_name: None,
            notes: None,
            payment_method: None,
            ingredient_id: None,
            qty: None,
            unit_price: None,
        })
        .is_err());

        assert!(validate_manual_staging_request(&CreateManualStagingRequest {
            tx_date: base_date,
            direction: "INCOME".to_string(),
            amount: Decimal::from(5000),
            category: "   ".to_string(),
            description: None,
            merchant_name: None,
            notes: None,
            payment_method: None,
            ingredient_id: None,
            qty: None,
            unit_price: None,
        })
        .is_err());
    }
}
