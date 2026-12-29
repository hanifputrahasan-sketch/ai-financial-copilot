use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use thiserror::Error;
use uuid::Uuid;

use crate::features::margin_copilot::calculator::{
    calculate_margin_drop_pp, calculate_price_deviation_pct,
};

fn default_true() -> bool {
    true
}

fn default_food_cost_low_pct() -> Decimal {
    Decimal::from(35)
}

fn default_food_cost_high_pct() -> Decimal {
    Decimal::from(45)
}

fn default_price_spike_threshold_pct() -> Decimal {
    Decimal::from(30)
}

fn default_confidence_threshold() -> Decimal {
    Decimal::new(85, 2)
}

fn default_margin_drop_alert_pp() -> Decimal {
    Decimal::from(5)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BusinessRuleSettings {
    #[serde(default = "default_true")]
    pub assume_hpp: bool,
    #[serde(default = "default_food_cost_low_pct")]
    pub food_cost_low_pct: Decimal,
    #[serde(default = "default_food_cost_high_pct")]
    pub food_cost_high_pct: Decimal,
    #[serde(default = "default_price_spike_threshold_pct")]
    pub price_spike_threshold_pct: Decimal,
    #[serde(default = "default_confidence_threshold")]
    pub confidence_threshold: Decimal,
    #[serde(default = "default_margin_drop_alert_pp")]
    pub margin_drop_alert_pp: Decimal,
}

impl Default for BusinessRuleSettings {
    fn default() -> Self {
        Self {
            assume_hpp: default_true(),
            food_cost_low_pct: default_food_cost_low_pct(),
            food_cost_high_pct: default_food_cost_high_pct(),
            price_spike_threshold_pct: default_price_spike_threshold_pct(),
            confidence_threshold: default_confidence_threshold(),
            margin_drop_alert_pp: default_margin_drop_alert_pp(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FlagReason {
    MissingRequiredField,
    LowConfidence,
    Duplicate,
    PriceSpike,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReviewStatus {
    PendingReview,
    AutoApproved,
    Approved,
    Rejected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TransactionDirection {
    Income,
    Expense,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum RuleError {
    #[error("income total_amount must be positive, got {0}")]
    InvalidIncomeSign(Decimal),
    #[error("expense total_amount must be negative, got {0}")]
    InvalidExpenseSign(Decimal),
    #[error("qty must be greater than zero, got {0}")]
    InvalidQuantity(Decimal),
    #[error("unit_price must not be negative, got {0}")]
    InvalidUnitPrice(Decimal),
}

pub fn validate_sign_convention(
    direction: Option<TransactionDirection>,
    total_amount: Option<Decimal>,
    qty: Option<Decimal>,
    unit_price: Option<Decimal>,
) -> Result<(), RuleError> {
    if let Some(q) = qty {
        if q <= Decimal::ZERO {
            return Err(RuleError::InvalidQuantity(q));
        }
    }
    if let Some(p) = unit_price {
        if p < Decimal::ZERO {
            return Err(RuleError::InvalidUnitPrice(p));
        }
    }
    if let (Some(dir), Some(amount)) = (direction, total_amount) {
        match dir {
            TransactionDirection::Income if amount <= Decimal::ZERO => {
                return Err(RuleError::InvalidIncomeSign(amount));
            }
            TransactionDirection::Expense if amount >= Decimal::ZERO => {
                return Err(RuleError::InvalidExpenseSign(amount));
            }
            _ => {}
        }
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DuplicateKey {
    pub business_id: Uuid,
    pub tx_date: NaiveDate,
    pub total_amount: Decimal,
    pub category_normalized: String,
}

impl DuplicateKey {
    pub fn new(
        business_id: Uuid,
        tx_date: NaiveDate,
        total_amount: Decimal,
        category: &str,
    ) -> Self {
        Self {
            business_id,
            tx_date,
            total_amount: total_amount.normalize(),
            category_normalized: category.trim().to_ascii_lowercase(),
        }
    }
}

#[derive(Debug, Default, Clone)]
pub struct DuplicateContext {
    pub existing_checksums: HashSet<(Uuid, String)>,
    pub existing_tx_keys: HashSet<DuplicateKey>,
}

impl DuplicateContext {
    pub fn with_checksum(mut self, business_id: Uuid, checksum_sha256: &str) -> Self {
        self.existing_checksums
            .insert((business_id, checksum_sha256.trim().to_ascii_lowercase()));
        self
    }

    pub fn with_tx_key(mut self, key: DuplicateKey) -> Self {
        self.existing_tx_keys.insert(key);
        self
    }

    pub fn is_duplicate_checksum(&self, business_id: Uuid, checksum_sha256: &str) -> bool {
        self.existing_checksums
            .contains(&(business_id, checksum_sha256.trim().to_ascii_lowercase()))
    }

    pub fn is_duplicate_tx(
        &self,
        business_id: Uuid,
        tx_date: NaiveDate,
        total_amount: Decimal,
        category: &str,
    ) -> bool {
        let key = DuplicateKey::new(business_id, tx_date, total_amount, category);
        self.existing_tx_keys.contains(&key)
    }
}

#[derive(Debug, Clone)]
pub struct StagingRuleInput {
    pub business_id: Uuid,
    pub direction: Option<TransactionDirection>,
    pub document_checksum_sha256: String,
    pub tx_date: Option<NaiveDate>,
    pub category: Option<String>,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub total_amount: Option<Decimal>,
    pub current_avg_unit_cost: Option<Decimal>,
    pub field_confidences: BTreeMap<String, Decimal>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuleEvaluation {
    pub status: ReviewStatus,
    pub flag_reasons: Vec<FlagReason>,
    pub price_deviation_pct: Option<Decimal>,
}

/// Builds the deterministic idempotency key for posting a staging transaction to `ledger_entries`.
pub fn build_idempotency_key(business_id: Uuid, source_staging_id: Uuid) -> String {
    format!("staging:{business_id}:{source_staging_id}")
}

/// Returns `true` when a cash outflow represents an ingredient purchase that updates `avg_unit_cost`.
pub fn is_purchase_transaction(ingredient_id: Option<Uuid>, total_amount: Decimal) -> bool {
    ingredient_id.is_some() && total_amount < Decimal::ZERO
}

/// Pure validator for staging transactions.
/// Holds to `PENDING_REVIEW` if any of:
/// 1. Any critical field (`tx_date`, `total_amount`, `category`) is missing/blank -> `MISSING_REQUIRED_FIELD`
/// 2. Any critical numeric confidence `< settings.confidence_threshold` -> `LOW_CONFIDENCE`
/// 3. Duplicate file checksum or `(business_id, tx_date, total_amount, category)` -> `DUPLICATE`
/// 4. Purchase unit price deviation `> settings.price_spike_threshold_pct` -> `PRICE_SPIKE`
pub fn evaluate_staging_rules(
    input: &StagingRuleInput,
    settings: &BusinessRuleSettings,
    duplicates: &DuplicateContext,
) -> Result<RuleEvaluation, RuleError> {
    validate_sign_convention(input.direction, input.total_amount, input.qty, input.unit_price)?;

    let mut flag_reasons = Vec::new();

    let missing_required = input.tx_date.is_none()
        || input.total_amount.is_none()
        || input
            .category
            .as_deref()
            .is_none_or(|c| c.trim().is_empty());
    if missing_required {
        flag_reasons.push(FlagReason::MissingRequiredField);
    }

    if input
        .field_confidences
        .values()
        .any(|c| *c < settings.confidence_threshold)
    {
        flag_reasons.push(FlagReason::LowConfidence);
    }

    let dup_by_checksum = duplicates
        .is_duplicate_checksum(input.business_id, &input.document_checksum_sha256);
    let dup_by_tx = match (input.tx_date, input.total_amount, input.category.as_deref()) {
        (Some(tx_date), Some(total_amount), Some(category)) if !category.trim().is_empty() => {
            duplicates.is_duplicate_tx(input.business_id, tx_date, total_amount, category)
        }
        _ => false,
    };
    if dup_by_checksum || dup_by_tx {
        flag_reasons.push(FlagReason::Duplicate);
    }

    let price_deviation_pct = match (input.unit_price, input.current_avg_unit_cost) {
        (Some(new_price), Some(avg_cost)) => calculate_price_deviation_pct(new_price, avg_cost),
        _ => None,
    };
    if let Some(deviation) = price_deviation_pct {
        if deviation > settings.price_spike_threshold_pct {
            flag_reasons.push(FlagReason::PriceSpike);
        }
    }

    let status = if flag_reasons.is_empty() {
        ReviewStatus::AutoApproved
    } else {
        ReviewStatus::PendingReview
    };

    Ok(RuleEvaluation {
        status,
        flag_reasons,
        price_deviation_pct,
    })
}

/// Returns `true` when margin dropped by at least `settings.margin_drop_alert_pp` (`>= 5 pp`).
pub fn should_trigger_margin_alert(
    old_margin_pct: Decimal,
    new_margin_pct: Decimal,
    settings: &BusinessRuleSettings,
) -> bool {
    calculate_margin_drop_pp(old_margin_pct, new_margin_pct) >= settings.margin_drop_alert_pp
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    fn base_input(business_id: Uuid) -> StagingRuleInput {
        let mut conf = BTreeMap::new();
        conf.insert("total_amount".to_string(), dec("0.95"));
        conf.insert("unit_price".to_string(), dec("0.85"));
        StagingRuleInput {
            business_id,
            direction: Some(TransactionDirection::Expense),
            document_checksum_sha256: "abc123".to_string(),
            tx_date: Some(NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()),
            category: Some("Bahan baku".to_string()),
            qty: Some(dec("5")),
            unit_price: Some(dec("39000")),
            total_amount: Some(dec("-195000")),
            current_avg_unit_cost: Some(dec("30000")),
            field_confidences: conf,
        }
    }

    #[test]
    fn auto_approves_clean_transaction_at_exact_thresholds() {
        let biz = Uuid::new_v4();
        let input = base_input(biz); // confidence=0.85, deviation=30.00%
        let result =
            evaluate_staging_rules(&input, &BusinessRuleSettings::default(), &DuplicateContext::default())
                .unwrap();

        assert_eq!(result.status, ReviewStatus::AutoApproved);
        assert!(result.flag_reasons.is_empty());
        assert_eq!(result.price_deviation_pct, Some(dec("30.00")));
    }

    #[test]
    fn flags_low_confidence_duplicate_and_price_spike() {
        let biz = Uuid::new_v4();
        let mut input = base_input(biz);
        input.field_confidences.insert("unit_price".to_string(), dec("0.8499"));
        input.unit_price = Some(dec("42000")); // 40% spike vs 30000

        let dups = DuplicateContext::default().with_checksum(biz, "ABC123");
        let result =
            evaluate_staging_rules(&input, &BusinessRuleSettings::default(), &dups).unwrap();

        assert_eq!(result.status, ReviewStatus::PendingReview);
        assert_eq!(
            result.flag_reasons,
            vec![
                FlagReason::LowConfidence,
                FlagReason::Duplicate,
                FlagReason::PriceSpike
            ]
        );
        assert_eq!(result.price_deviation_pct, Some(dec("40.00")));
    }

    #[test]
    fn duplicate_check_is_tenant_scoped_and_ignores_decimal_scale() {
        let biz_a = Uuid::new_v4();
        let biz_b = Uuid::new_v4();
        let date = NaiveDate::from_ymd_opt(2026, 12, 29).unwrap();

        let dups = DuplicateContext::default().with_tx_key(DuplicateKey::new(
            biz_a,
            date,
            dec("-195000.00"),
            "bahan baku",
        ));

        assert!(dups.is_duplicate_tx(biz_a, date, dec("-195000"), " Bahan Baku "));
        assert!(!dups.is_duplicate_tx(biz_b, date, dec("-195000.00"), "Bahan baku"));
    }

    #[test]
    fn enforces_sign_conventions_explicitly() {
        let biz = Uuid::new_v4();
        let mut wrong_expense = base_input(biz);
        wrong_expense.total_amount = Some(dec("195000"));
        assert!(matches!(
            evaluate_staging_rules(
                &wrong_expense,
                &BusinessRuleSettings::default(),
                &DuplicateContext::default()
            ),
            Err(RuleError::InvalidExpenseSign(_))
        ));

        let mut wrong_income = base_input(biz);
        wrong_income.direction = Some(TransactionDirection::Income);
        wrong_income.total_amount = Some(dec("-50000"));
        assert!(matches!(
            evaluate_staging_rules(
                &wrong_income,
                &BusinessRuleSettings::default(),
                &DuplicateContext::default()
            ),
            Err(RuleError::InvalidIncomeSign(_))
        ));

        let mut bad_qty = base_input(biz);
        bad_qty.qty = Some(dec("0"));
        assert!(matches!(
            evaluate_staging_rules(
                &bad_qty,
                &BusinessRuleSettings::default(),
                &DuplicateContext::default()
            ),
            Err(RuleError::InvalidQuantity(_))
        ));
    }

    #[test]
    fn margin_alert_triggers_at_or_above_threshold_pp() {
        let settings = BusinessRuleSettings::default();
        assert!(!should_trigger_margin_alert(dec("50.00"), dec("45.01"), &settings));
        assert!(should_trigger_margin_alert(dec("50.00"), dec("45.00"), &settings));
        assert!(should_trigger_margin_alert(dec("50.00"), dec("40.00"), &settings));
    }

    #[test]
    fn holds_missing_required_fields_even_with_high_confidence() {
        let biz = Uuid::new_v4();
        let mut missing_date = base_input(biz);
        missing_date.tx_date = None;
        missing_date.field_confidences.insert("total_amount".to_string(), dec("0.99"));
        let res = evaluate_staging_rules(
            &missing_date,
            &BusinessRuleSettings::default(),
            &DuplicateContext::default(),
        )
        .unwrap();
        assert_eq!(res.status, ReviewStatus::PendingReview);
        assert_eq!(res.flag_reasons, vec![FlagReason::MissingRequiredField]);

        let mut blank_category = base_input(biz);
        blank_category.category = Some("   ".to_string());
        let res2 = evaluate_staging_rules(
            &blank_category,
            &BusinessRuleSettings::default(),
            &DuplicateContext::default(),
        )
        .unwrap();
        assert_eq!(res2.status, ReviewStatus::PendingReview);
        assert_eq!(res2.flag_reasons, vec![FlagReason::MissingRequiredField]);

        let mut missing_total = base_input(biz);
        missing_total.total_amount = None;
        let res3 = evaluate_staging_rules(
            &missing_total,
            &BusinessRuleSettings::default(),
            &DuplicateContext::default(),
        )
        .unwrap();
        assert_eq!(res3.status, ReviewStatus::PendingReview);
        assert_eq!(res3.flag_reasons, vec![FlagReason::MissingRequiredField]);
    }

    #[test]
    fn builds_deterministic_idempotency_key_and_purchase_detection() {
        let biz = Uuid::new_v4();
        let staging = Uuid::new_v4();
        let key1 = build_idempotency_key(biz, staging);
        let key2 = build_idempotency_key(biz, staging);
        assert_eq!(key1, key2);
        assert_eq!(key1, format!("staging:{biz}:{staging}"));

        let ing = Uuid::new_v4();
        assert!(is_purchase_transaction(Some(ing), dec("-10000")));
        assert!(!is_purchase_transaction(Some(ing), dec("10000")));
        assert!(!is_purchase_transaction(None, dec("-10000")));
    }

    #[test]
    fn settings_deserialize_partial_json_with_prd_defaults() {
        let parsed: BusinessRuleSettings =
            serde_json::from_str(r#"{"assume_hpp": false}"#).unwrap();
        assert!(!parsed.assume_hpp);
        assert_eq!(parsed.food_cost_low_pct, dec("35"));
        assert_eq!(parsed.food_cost_high_pct, dec("45"));
        assert_eq!(parsed.price_spike_threshold_pct, dec("30"));
        assert_eq!(parsed.confidence_threshold, dec("0.85"));
        assert_eq!(parsed.margin_drop_alert_pp, dec("5"));
    }
}
