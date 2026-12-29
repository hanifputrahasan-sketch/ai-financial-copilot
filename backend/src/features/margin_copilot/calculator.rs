use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use std::str::FromStr;
use thiserror::Error;
use uuid::Uuid;

const ROUNDING: RoundingStrategy = RoundingStrategy::MidpointAwayFromZero;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum CalcError {
    #[error("unsupported unit: '{0}' (allowed: gram, kilogram, ml, liter, pcs)")]
    UnsupportedUnit(String),
    #[error("incompatible units: cannot convert from '{from}' to '{to}'")]
    IncompatibleUnits { from: Unit, to: Unit },
    #[error("cannot calculate cost for soft-deleted ingredient")]
    DeletedIngredient,
    #[error("quantity must be greater than zero")]
    InvalidQuantity,
    #[error("unit cost must be greater than zero for recipe costing")]
    InvalidUnitCost,
    #[error("price or cost must not be negative")]
    NegativeAmount,
    #[error("percentage '{field}' must satisfy {rule}")]
    InvalidPercentage {
        field: &'static str,
        rule: &'static str,
    },
    #[error("recipe must contain at least one ingredient")]
    EmptyRecipe,
    #[error("division by zero")]
    DivisionByZero,
    #[error("target ingredient '{0}' not found in recipe")]
    IngredientNotFound(Uuid),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Unit {
    Gram,
    Kilogram,
    Ml,
    Liter,
    Pcs,
}

impl Unit {
    pub fn as_str(&self) -> &'static str {
        match self {
            Unit::Gram => "gram",
            Unit::Kilogram => "kilogram",
            Unit::Ml => "ml",
            Unit::Liter => "liter",
            Unit::Pcs => "pcs",
        }
    }
}

impl std::fmt::Display for Unit {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for Unit {
    type Err = CalcError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        normalize_unit(s)
    }
}

pub fn normalize_unit(raw: &str) -> Result<Unit, CalcError> {
    let trimmed = raw.trim();
    match trimmed.to_ascii_lowercase().as_str() {
        "gram" | "g" | "gr" => Ok(Unit::Gram),
        "kilogram" | "kg" => Ok(Unit::Kilogram),
        "ml" => Ok(Unit::Ml),
        "liter" | "l" => Ok(Unit::Liter),
        "pcs" => Ok(Unit::Pcs),
        _ => Err(CalcError::UnsupportedUnit(trimmed.to_string())),
    }
}

pub fn conversion_factor(from: Unit, to: Unit) -> Result<Decimal, CalcError> {
    match (from, to) {
        (a, b) if a == b => Ok(Decimal::ONE),
        (Unit::Gram, Unit::Kilogram) | (Unit::Ml, Unit::Liter) => Ok(Decimal::new(1, 3)),
        (Unit::Kilogram, Unit::Gram) | (Unit::Liter, Unit::Ml) => Ok(Decimal::from(1000)),
        _ => Err(CalcError::IncompatibleUnits { from, to }),
    }
}

pub fn round_rupiah(value: Decimal) -> Decimal {
    value.round_dp_with_strategy(0, ROUNDING)
}

pub fn round_money(value: Decimal) -> Decimal {
    value.round_dp_with_strategy(2, ROUNDING)
}

pub fn round_unit_cost(value: Decimal) -> Decimal {
    value.round_dp_with_strategy(4, ROUNDING)
}

pub fn round_pct(value: Decimal) -> Decimal {
    value.round_dp_with_strategy(2, ROUNDING)
}

/// Rounds up to the nearest multiple of Rp500 after normalizing to 2 decimal places
/// so exact multiples (e.g. 15000.0000000000) never bump to Rp15.500.
pub fn ceil_to_multiple_of_500(value: Decimal) -> Decimal {
    let normalized = round_money(value);
    if normalized <= Decimal::ZERO {
        return Decimal::ZERO;
    }
    let step = Decimal::from(500);
    (normalized / step).ceil() * step
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PurchaseHistoryPoint {
    pub qty: Decimal,
    pub unit_cost: Decimal,
}

/// Initial `avg_unit_cost` when creating a new ingredient (`pack_price / pack_qty`).
pub fn initial_avg_unit_cost(pack_qty: Decimal, pack_price: Decimal) -> Result<Decimal, CalcError> {
    if pack_qty <= Decimal::ZERO {
        return Err(CalcError::InvalidQuantity);
    }
    if pack_price < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }
    Ok(round_unit_cost(pack_price / pack_qty))
}

/// Weighted average from posted `PURCHASE` history in `ledger_entries`:
/// `SUM(qty * unit_cost) / SUM(qty)`. Falls back directly to `new_purchase.unit_cost`
/// when there is no prior purchase history for the ingredient.
pub fn calculate_weighted_avg_unit_cost(
    history: &[PurchaseHistoryPoint],
    new_purchase: PurchaseHistoryPoint,
) -> Result<Decimal, CalcError> {
    if new_purchase.qty <= Decimal::ZERO {
        return Err(CalcError::InvalidQuantity);
    }
    if new_purchase.unit_cost < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }
    if history.is_empty() {
        return Ok(round_unit_cost(new_purchase.unit_cost));
    }

    let mut total_qty = new_purchase.qty;
    let mut total_cost = new_purchase.qty * new_purchase.unit_cost;

    for point in history {
        if point.qty <= Decimal::ZERO {
            return Err(CalcError::InvalidQuantity);
        }
        if point.unit_cost < Decimal::ZERO {
            return Err(CalcError::NegativeAmount);
        }
        total_qty += point.qty;
        total_cost += point.qty * point.unit_cost;
    }

    if total_qty.is_zero() {
        return Err(CalcError::DivisionByZero);
    }

    Ok(round_unit_cost(total_cost / total_qty))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecipeIngredientInput {
    pub ingredient_id: Uuid,
    pub qty_required: Decimal,
    pub recipe_unit: Unit,
    pub ingredient_base_unit: Unit,
    pub avg_unit_cost: Decimal,
    pub is_deleted: bool,
}

/// Calculates one recipe line cost using the latest `avg_unit_cost` per base unit,
/// rounded to 0 decimal places (whole rupiah) with `MidpointAwayFromZero`.
pub fn calculate_recipe_ingredient_cost(item: &RecipeIngredientInput) -> Result<Decimal, CalcError> {
    if item.is_deleted {
        return Err(CalcError::DeletedIngredient);
    }
    if item.qty_required <= Decimal::ZERO {
        return Err(CalcError::InvalidQuantity);
    }
    if item.avg_unit_cost <= Decimal::ZERO {
        return Err(CalcError::InvalidUnitCost);
    }

    let factor = conversion_factor(item.recipe_unit, item.ingredient_base_unit)?;
    Ok(round_rupiah(item.qty_required * factor * item.avg_unit_cost))
}

/// Calculates `hpp_menu` (recipe-based cost per portion). Fails if the recipe is empty
/// or any single ingredient line is deleted, non-positive, or has incompatible units.
pub fn calculate_menu_hpp(items: &[RecipeIngredientInput]) -> Result<Decimal, CalcError> {
    if items.is_empty() {
        return Err(CalcError::EmptyRecipe);
    }

    let mut total = Decimal::ZERO;
    for item in items {
        total += calculate_recipe_ingredient_cost(item)?;
    }
    Ok(round_rupiah(total))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FoodCostStatus {
    Terkendali,
    PerluDiperhatikan,
    Tinggi,
}

/// `(hpp_menu / NULLIF(selling_price, 0)) * 100`.
pub fn calculate_food_cost_pct(hpp_menu: Decimal, selling_price: Decimal) -> Option<Decimal> {
    if selling_price.is_zero() {
        return None;
    }
    Some(round_pct((hpp_menu / selling_price) * Decimal::from(100)))
}

pub fn classify_food_cost(
    food_cost_pct: Decimal,
    low_pct: Decimal,
    high_pct: Decimal,
) -> FoodCostStatus {
    if food_cost_pct <= low_pct {
        FoodCostStatus::Terkendali
    } else if food_cost_pct <= high_pct {
        FoodCostStatus::PerluDiperhatikan
    } else {
        FoodCostStatus::Tinggi
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Channel {
    Offline,
    Online,
}

/// `((price_offline - hpp_menu) / NULLIF(price_offline, 0)) * 100`.
pub fn calculate_margin_offline_pct(hpp_menu: Decimal, price_offline: Decimal) -> Option<Decimal> {
    if price_offline.is_zero() {
        return None;
    }
    Some(round_pct(
        ((price_offline - hpp_menu) / price_offline) * Decimal::from(100),
    ))
}

fn validate_commission_pct(commission_pct: Decimal) -> Result<(), CalcError> {
    if commission_pct < Decimal::ZERO || commission_pct >= Decimal::from(100) {
        return Err(CalcError::InvalidPercentage {
            field: "online_commission_pct",
            rule: "0 <= value < 100",
        });
    }
    Ok(())
}

/// `price_online * (1 - k/100)`.
pub fn calculate_net_rev_online(
    price_online: Decimal,
    commission_pct: Decimal,
) -> Result<Decimal, CalcError> {
    if price_online < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }
    validate_commission_pct(commission_pct)?;
    let keep_ratio = Decimal::ONE - (commission_pct / Decimal::from(100));
    Ok(round_money(price_online * keep_ratio))
}

/// `((net_rev_online - hpp_menu) / NULLIF(net_rev_online, 0)) * 100`.
pub fn calculate_margin_online_pct(
    hpp_menu: Decimal,
    price_online: Decimal,
    commission_pct: Decimal,
) -> Result<Option<Decimal>, CalcError> {
    if price_online < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }
    validate_commission_pct(commission_pct)?;
    let net_rev = price_online * (Decimal::ONE - (commission_pct / Decimal::from(100)));
    if net_rev.is_zero() {
        return Ok(None);
    }
    Ok(Some(round_pct(
        ((net_rev - hpp_menu) / net_rev) * Decimal::from(100),
    )))
}

/// `(|new_price - avg_unit_cost| / NULLIF(avg_unit_cost, 0)) * 100`.
pub fn calculate_price_deviation_pct(
    new_price: Decimal,
    avg_unit_cost: Decimal,
) -> Option<Decimal> {
    if avg_unit_cost.is_zero() {
        return None;
    }
    let diff = (new_price - avg_unit_cost).abs();
    Some(round_pct((diff / avg_unit_cost) * Decimal::from(100)))
}

/// `old_margin_pct - new_margin_pct` (positive means margin dropped in percentage points).
pub fn calculate_margin_drop_pp(old_margin_pct: Decimal, new_margin_pct: Decimal) -> Decimal {
    round_pct(old_margin_pct - new_margin_pct)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MenuMarginSummary {
    pub channel: Channel,
    /// Recipe-based cost per portion (distinct from cash-basis `hpp_kas`).
    pub hpp_menu: Decimal,
    pub selling_price: Decimal,
    pub net_revenue: Decimal,
    pub food_cost_pct: Option<Decimal>,
    pub food_cost_status: Option<FoodCostStatus>,
    pub margin_pct: Option<Decimal>,
}

pub fn calculate_menu_margin_summary(
    channel: Channel,
    hpp_menu: Decimal,
    selling_price: Decimal,
    commission_pct: Decimal,
    food_cost_low_pct: Decimal,
    food_cost_high_pct: Decimal,
) -> Result<MenuMarginSummary, CalcError> {
    let effective_commission = match channel {
        Channel::Offline => Decimal::ZERO,
        Channel::Online => commission_pct,
    };
    let net_revenue = calculate_net_rev_online(selling_price, effective_commission)?;
    let margin_pct = match channel {
        Channel::Offline => calculate_margin_offline_pct(hpp_menu, selling_price),
        Channel::Online => calculate_margin_online_pct(hpp_menu, selling_price, commission_pct)?,
    };
    let food_cost_pct = calculate_food_cost_pct(hpp_menu, selling_price);
    let food_cost_status =
        food_cost_pct.map(|pct| classify_food_cost(pct, food_cost_low_pct, food_cost_high_pct));

    Ok(MenuMarginSummary {
        channel,
        hpp_menu: round_rupiah(hpp_menu),
        selling_price: round_money(selling_price),
        net_revenue,
        food_cost_pct,
        food_cost_status,
        margin_pct,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum StrategyType {
    PriceAdjust,
    Bundling,
    SupplierNegotiation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PriceAdjustProposal {
    pub strategy_type: StrategyType,
    pub channel: Channel,
    pub hpp_menu: Decimal,
    pub target_margin_pct: Decimal,
    pub commission_pct: Decimal,
    /// Exact target selling price rounded to 2 decimal places.
    pub exact_price: Decimal,
    /// Suggested selling price rounded UP to the nearest multiple of Rp500.
    pub suggested_price_rounded_500: Decimal,
}

/// Option A: `hpp_menu / ((1 - target_margin_pct/100) * (1 - k/100))` (`k = 0` for offline).
pub fn calculate_price_adjust_proposal(
    channel: Channel,
    hpp_menu: Decimal,
    target_margin_pct: Decimal,
    commission_pct: Decimal,
) -> Result<PriceAdjustProposal, CalcError> {
    if hpp_menu < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }
    if target_margin_pct < Decimal::ZERO || target_margin_pct >= Decimal::from(100) {
        return Err(CalcError::InvalidPercentage {
            field: "target_margin_pct",
            rule: "0 <= value < 100",
        });
    }

    let effective_k = match channel {
        Channel::Offline => Decimal::ZERO,
        Channel::Online => {
            validate_commission_pct(commission_pct)?;
            commission_pct
        }
    };

    let hundred = Decimal::from(100);
    let denom = (Decimal::ONE - target_margin_pct / hundred) * (Decimal::ONE - effective_k / hundred);
    if denom.is_zero() {
        return Err(CalcError::DivisionByZero);
    }

    let raw_price = hpp_menu / denom;
    let exact_price = round_money(raw_price);
    let suggested_price_rounded_500 = ceil_to_multiple_of_500(exact_price);

    Ok(PriceAdjustProposal {
        strategy_type: StrategyType::PriceAdjust,
        channel,
        hpp_menu: round_rupiah(hpp_menu),
        target_margin_pct: round_pct(target_margin_pct),
        commission_pct: round_pct(effective_k),
        exact_price,
        suggested_price_rounded_500,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BundlingProposal {
    pub strategy_type: StrategyType,
    pub channel: Channel,
    pub total_hpp_menu: Decimal,
    pub bundle_price: Decimal,
    pub commission_pct: Decimal,
    pub net_rev_bundle: Decimal,
    pub bundle_margin_pct: Option<Decimal>,
}

/// Option B: `((net_rev_bundle - SUM(hpp_menu_i)) / NULLIF(net_rev_bundle, 0)) * 100`.
pub fn calculate_bundling_proposal(
    channel: Channel,
    item_hpp_menus: &[Decimal],
    bundle_price: Decimal,
    commission_pct: Decimal,
) -> Result<BundlingProposal, CalcError> {
    if item_hpp_menus.is_empty() {
        return Err(CalcError::EmptyRecipe);
    }
    if bundle_price < Decimal::ZERO {
        return Err(CalcError::NegativeAmount);
    }

    let mut total_hpp_menu = Decimal::ZERO;
    for hpp in item_hpp_menus {
        if *hpp < Decimal::ZERO {
            return Err(CalcError::NegativeAmount);
        }
        total_hpp_menu += *hpp;
    }

    let effective_k = match channel {
        Channel::Offline => Decimal::ZERO,
        Channel::Online => {
            validate_commission_pct(commission_pct)?;
            commission_pct
        }
    };

    let raw_net_rev = bundle_price * (Decimal::ONE - effective_k / Decimal::from(100));
    let net_rev_bundle = round_money(raw_net_rev);
    let bundle_margin_pct = if raw_net_rev.is_zero() {
        None
    } else {
        Some(round_pct(
            ((raw_net_rev - total_hpp_menu) / raw_net_rev) * Decimal::from(100),
        ))
    };

    Ok(BundlingProposal {
        strategy_type: StrategyType::Bundling,
        channel,
        total_hpp_menu: round_rupiah(total_hpp_menu),
        bundle_price: round_money(bundle_price),
        commission_pct: round_pct(effective_k),
        net_rev_bundle,
        bundle_margin_pct,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SupplierNegotiationProposal {
    pub strategy_type: StrategyType,
    pub channel: Channel,
    pub target_ingredient_id: Uuid,
    pub discount_pct: Decimal,
    pub old_unit_cost: Decimal,
    pub discounted_unit_cost: Decimal,
    pub old_hpp_menu: Decimal,
    pub new_hpp_menu: Decimal,
    pub old_margin_pct: Option<Decimal>,
    pub new_margin_pct: Option<Decimal>,
    pub margin_recovery_pp: Option<Decimal>,
}

/// Option C: `discounted_price = avg_unit_cost * (1 - d/100)`, then recompute `hpp_menu` and margin.
pub fn calculate_supplier_negotiation_proposal(
    channel: Channel,
    recipe: &[RecipeIngredientInput],
    target_ingredient_id: Uuid,
    discount_pct: Decimal,
    selling_price: Decimal,
    commission_pct: Decimal,
) -> Result<SupplierNegotiationProposal, CalcError> {
    if discount_pct < Decimal::ZERO || discount_pct >= Decimal::from(100) {
        return Err(CalcError::InvalidPercentage {
            field: "discount_pct",
            rule: "0 <= value < 100",
        });
    }

    let old_hpp_menu = calculate_menu_hpp(recipe)?;
    let mut found = false;
    let mut old_unit_cost = Decimal::ZERO;
    let mut discounted_unit_cost = Decimal::ZERO;
    let mut simulated_recipe = Vec::with_capacity(recipe.len());

    let discount_ratio = Decimal::ONE - (discount_pct / Decimal::from(100));
    for item in recipe {
        if item.ingredient_id == target_ingredient_id {
            found = true;
            old_unit_cost = item.avg_unit_cost;
            let new_cost = round_unit_cost(item.avg_unit_cost * discount_ratio);
            discounted_unit_cost = new_cost;
            let mut updated = item.clone();
            updated.avg_unit_cost = new_cost;
            simulated_recipe.push(updated);
        } else {
            simulated_recipe.push(item.clone());
        }
    }

    if !found {
        return Err(CalcError::IngredientNotFound(target_ingredient_id));
    }

    let new_hpp_menu = calculate_menu_hpp(&simulated_recipe)?;
    let (old_margin_pct, new_margin_pct) = match channel {
        Channel::Offline => (
            calculate_margin_offline_pct(old_hpp_menu, selling_price),
            calculate_margin_offline_pct(new_hpp_menu, selling_price),
        ),
        Channel::Online => (
            calculate_margin_online_pct(old_hpp_menu, selling_price, commission_pct)?,
            calculate_margin_online_pct(new_hpp_menu, selling_price, commission_pct)?,
        ),
    };

    let margin_recovery_pp = match (old_margin_pct, new_margin_pct) {
        (Some(old_m), Some(new_m)) => Some(round_pct(new_m - old_m)),
        _ => None,
    };

    Ok(SupplierNegotiationProposal {
        strategy_type: StrategyType::SupplierNegotiation,
        channel,
        target_ingredient_id,
        discount_pct: round_pct(discount_pct),
        old_unit_cost: round_unit_cost(old_unit_cost),
        discounted_unit_cost,
        old_hpp_menu,
        new_hpp_menu,
        old_margin_pct,
        new_margin_pct,
        margin_recovery_pp,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrendStatus {
    /// Positive business movement (e.g. income up OR expense down).
    Up,
    /// Negative business movement (e.g. income down OR expense up).
    Down,
    /// Neutral movement (0% change or undefined denominator).
    Neutral,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PeriodChange {
    pub change_pct: Option<Decimal>,
    pub trend_status: TrendStatus,
}

/// Evaluates period-over-period percentage change.
/// For expenses (`is_expense = true`), a decrease is `Up` (good). Zero change is always `Neutral`.
pub fn calculate_period_change(
    previous: Decimal,
    current: Decimal,
    is_expense: bool,
) -> PeriodChange {
    if previous.is_zero() {
        return if current.is_zero() {
            PeriodChange {
                change_pct: Some(Decimal::ZERO),
                trend_status: TrendStatus::Neutral,
            }
        } else {
            PeriodChange {
                change_pct: None,
                trend_status: TrendStatus::Neutral,
            }
        };
    }

    let pct = round_pct(((current - previous) / previous.abs()) * Decimal::from(100));
    let trend_status = if pct.is_zero() {
        TrendStatus::Neutral
    } else if is_expense {
        if pct < Decimal::ZERO {
            TrendStatus::Up
        } else {
            TrendStatus::Down
        }
    } else if pct > Decimal::ZERO {
        TrendStatus::Up
    } else {
        TrendStatus::Down
    };

    PeriodChange {
        change_pct: Some(pct),
        trend_status,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CashPnlInput {
    pub income: Decimal,
    /// Total positive magnitude of cash outflows in the period.
    pub total_outflow: Decimal,
    /// Total cash spending in categories `Bahan baku` & `Kemasan` (distinct from `hpp_menu`).
    pub hpp_kas: Decimal,
    pub assume_hpp: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CashPnlResult {
    pub income: Decimal,
    pub total_outflow: Decimal,
    /// Raw cash spending for `Bahan baku` & `Kemasan` (always distinct from `hpp_menu`).
    pub hpp_kas: Decimal,
    /// Applied HPP cash amount (0 when `assume_hpp = false`).
    pub effective_hpp_kas: Decimal,
    pub gross_profit: Decimal,
    pub opex: Decimal,
    pub net_profit: Decimal,
    pub assume_hpp: bool,
}

/// Cash-basis profit and loss.
/// When `assume_hpp = false`, `opex` is NOT reduced by `hpp_kas`.
pub fn calculate_cash_pnl(input: &CashPnlInput) -> Result<CashPnlResult, CalcError> {
    if input.income < Decimal::ZERO
        || input.total_outflow < Decimal::ZERO
        || input.hpp_kas < Decimal::ZERO
    {
        return Err(CalcError::NegativeAmount);
    }

    let effective_hpp_kas = if input.assume_hpp {
        input.hpp_kas
    } else {
        Decimal::ZERO
    };

    Ok(CashPnlResult {
        income: round_money(input.income),
        total_outflow: round_money(input.total_outflow),
        hpp_kas: round_money(input.hpp_kas),
        effective_hpp_kas: round_money(effective_hpp_kas),
        gross_profit: round_money(input.income - effective_hpp_kas),
        opex: round_money(input.total_outflow - effective_hpp_kas),
        net_profit: round_money(input.income - input.total_outflow),
        assume_hpp: input.assume_hpp,
    })
}

/// `businesses.opening_balance + SUM(ledger_entries.total_amount)`.
pub fn calculate_ending_cash_balance(
    opening_balance: Decimal,
    ledger_signed_sum: Decimal,
) -> Decimal {
    round_money(opening_balance + ledger_signed_sum)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn normalizes_supported_units_and_rejects_unknown() {
        assert_eq!(normalize_unit("g").unwrap(), Unit::Gram);
        assert_eq!(normalize_unit("gr").unwrap(), Unit::Gram);
        assert_eq!(normalize_unit("  GRAM ").unwrap(), Unit::Gram);
        assert_eq!(normalize_unit("kg").unwrap(), Unit::Kilogram);
        assert_eq!(normalize_unit("KG").unwrap(), Unit::Kilogram);
        assert_eq!(normalize_unit("ml").unwrap(), Unit::Ml);
        assert_eq!(normalize_unit("l").unwrap(), Unit::Liter);
        assert_eq!(normalize_unit("L").unwrap(), Unit::Liter);
        assert_eq!(normalize_unit("pcs").unwrap(), Unit::Pcs);
        assert!(matches!(
            normalize_unit("sdm"),
            Err(CalcError::UnsupportedUnit(_))
        ));
    }

    #[test]
    fn converts_compatible_units_and_rejects_incompatible() {
        assert_eq!(conversion_factor(Unit::Gram, Unit::Gram).unwrap(), dec("1"));
        assert_eq!(
            conversion_factor(Unit::Gram, Unit::Kilogram).unwrap(),
            dec("0.001")
        );
        assert_eq!(
            conversion_factor(Unit::Kilogram, Unit::Gram).unwrap(),
            dec("1000")
        );
        assert_eq!(
            conversion_factor(Unit::Ml, Unit::Liter).unwrap(),
            dec("0.001")
        );
        assert_eq!(
            conversion_factor(Unit::Liter, Unit::Ml).unwrap(),
            dec("1000")
        );
        assert!(matches!(
            conversion_factor(Unit::Gram, Unit::Liter),
            Err(CalcError::IncompatibleUnits { .. })
        ));
        assert!(matches!(
            conversion_factor(Unit::Pcs, Unit::Gram),
            Err(CalcError::IncompatibleUnits { .. })
        ));
    }

    #[test]
    fn calculates_weighted_avg_unit_cost_and_fallback() {
        assert_eq!(
            initial_avg_unit_cost(dec("5"), dec("210000")).unwrap(),
            dec("42000.0000")
        );

        let first = calculate_weighted_avg_unit_cost(
            &[],
            PurchaseHistoryPoint {
                qty: dec("5"),
                unit_cost: dec("40000"),
            },
        )
        .unwrap();
        assert_eq!(first, dec("40000.0000"));

        // (10 * 30000 + 5 * 42000) / (10 + 5) = 510000 / 15 = 34000
        let weighted = calculate_weighted_avg_unit_cost(
            &[PurchaseHistoryPoint {
                qty: dec("10"),
                unit_cost: dec("30000"),
            }],
            PurchaseHistoryPoint {
                qty: dec("5"),
                unit_cost: dec("42000"),
            },
        )
        .unwrap();
        assert_eq!(weighted, dec("34000.0000"));
    }

    #[test]
    fn recipe_cost_uses_midpoint_away_from_zero_and_latest_avg_cost() {
        let half_item = RecipeIngredientInput {
            ingredient_id: Uuid::new_v4(),
            qty_required: dec("1"),
            recipe_unit: Unit::Gram,
            ingredient_base_unit: Unit::Gram,
            avg_unit_cost: dec("12.5000"),
            is_deleted: false,
        };
        // MidpointAwayFromZero rounds 12.5 -> 13 (banker's rounding would yield 12).
        assert_eq!(calculate_recipe_ingredient_cost(&half_item).unwrap(), dec("13"));

        let converted = RecipeIngredientInput {
            ingredient_id: Uuid::new_v4(),
            qty_required: dec("250"),
            recipe_unit: Unit::Gram,
            ingredient_base_unit: Unit::Kilogram,
            avg_unit_cost: dec("42000.0000"),
            is_deleted: false,
        };
        assert_eq!(
            calculate_recipe_ingredient_cost(&converted).unwrap(),
            dec("10500")
        );

        let hpp = calculate_menu_hpp(&[half_item.clone(), converted.clone()]).unwrap();
        assert_eq!(hpp, dec("10513"));

        assert!(matches!(calculate_menu_hpp(&[]), Err(CalcError::EmptyRecipe)));

        let mut deleted = converted;
        deleted.is_deleted = true;
        assert!(matches!(
            calculate_menu_hpp(&[half_item, deleted]),
            Err(CalcError::DeletedIngredient)
        ));
    }

    #[test]
    fn guards_division_by_zero_and_classifies_food_cost() {
        assert_eq!(calculate_food_cost_pct(dec("8000"), dec("0")), None);
        assert_eq!(calculate_margin_offline_pct(dec("8000"), dec("0")), None);
        assert_eq!(
            calculate_margin_online_pct(dec("8000"), dec("0"), dec("20")).unwrap(),
            None
        );
        assert_eq!(calculate_price_deviation_pct(dec("42000"), dec("0")), None);

        assert_eq!(
            classify_food_cost(dec("35"), dec("35"), dec("45")),
            FoodCostStatus::Terkendali
        );
        assert_eq!(
            classify_food_cost(dec("35.01"), dec("35"), dec("45")),
            FoodCostStatus::PerluDiperhatikan
        );
        assert_eq!(
            classify_food_cost(dec("45"), dec("35"), dec("45")),
            FoodCostStatus::PerluDiperhatikan
        );
        assert_eq!(
            classify_food_cost(dec("45.01"), dec("35"), dec("45")),
            FoodCostStatus::Tinggi
        );
    }

    #[test]
    fn calculates_margins_and_margin_drop_pp() {
        let offline = calculate_margin_offline_pct(dec("10000"), dec("20000")).unwrap();
        assert_eq!(offline, dec("50.00"));

        // Online: P=25000, k=20% -> net_rev = 20000, HPP = 10000 -> 50%
        assert_eq!(
            calculate_net_rev_online(dec("25000"), dec("20")).unwrap(),
            dec("20000.00")
        );
        let online = calculate_margin_online_pct(dec("10000"), dec("25000"), dec("20"))
            .unwrap()
            .unwrap();
        assert_eq!(online, dec("50.00"));

        assert_eq!(calculate_margin_drop_pp(dec("50.00"), dec("44.50")), dec("5.50"));
        assert_eq!(
            calculate_price_deviation_pct(dec("42000"), dec("30000")).unwrap(),
            dec("40.00")
        );
    }

    #[test]
    fn generates_three_action_proposals_deterministically() {
        // Option A offline: 10500 / (1 - 0.30) = 15000.00 exact, rounded 500 = 15000
        let opt_a_exact = calculate_price_adjust_proposal(
            Channel::Offline,
            dec("10500"),
            dec("30"),
            dec("20"),
        )
        .unwrap();
        assert_eq!(opt_a_exact.commission_pct, dec("0.00"));
        assert_eq!(opt_a_exact.exact_price, dec("15000.00"));
        assert_eq!(opt_a_exact.suggested_price_rounded_500, dec("15000"));

        // Option A online: 10000 / ((1 - 0.30) * (1 - 0.20)) = 10000 / 0.56 = 17857.14 -> 18000
        let opt_a_online = calculate_price_adjust_proposal(
            Channel::Online,
            dec("10000"),
            dec("30"),
            dec("20"),
        )
        .unwrap();
        assert_eq!(opt_a_online.exact_price, dec("17857.14"));
        assert_eq!(opt_a_online.suggested_price_rounded_500, dec("18000"));

        // Option B bundling
        let opt_b = calculate_bundling_proposal(
            Channel::Online,
            &[dec("8000"), dec("4000")],
            dec("30000"),
            dec("20"),
        )
        .unwrap();
        assert_eq!(opt_b.net_rev_bundle, dec("24000.00"));
        assert_eq!(opt_b.bundle_margin_pct, Some(dec("50.00")));

        // Option C supplier negotiation
        let chicken_id = Uuid::new_v4();
        let rice_id = Uuid::new_v4();
        let recipe = vec![
            RecipeIngredientInput {
                ingredient_id: chicken_id,
                qty_required: dec("200"),
                recipe_unit: Unit::Gram,
                ingredient_base_unit: Unit::Kilogram,
                avg_unit_cost: dec("50000"),
                is_deleted: false,
            },
            RecipeIngredientInput {
                ingredient_id: rice_id,
                qty_required: dec("150"),
                recipe_unit: Unit::Gram,
                ingredient_base_unit: Unit::Kilogram,
                avg_unit_cost: dec("14000"),
                is_deleted: false,
            },
        ];
        // Old HPP: 10000 + 2100 = 12100; 10% discount on chicken -> 45000 -> 9000 + 2100 = 11100
        let opt_c = calculate_supplier_negotiation_proposal(
            Channel::Offline,
            &recipe,
            chicken_id,
            dec("10"),
            dec("20000"),
            dec("0"),
        )
        .unwrap();
        assert_eq!(opt_c.old_hpp_menu, dec("12100"));
        assert_eq!(opt_c.new_hpp_menu, dec("11100"));
        assert_eq!(opt_c.old_margin_pct, Some(dec("39.50")));
        assert_eq!(opt_c.new_margin_pct, Some(dec("44.50")));
        assert_eq!(opt_c.margin_recovery_pp, Some(dec("5.00")));
    }

    #[test]
    fn cash_pnl_respects_assume_hpp_and_trend_rules() {
        let with_hpp = calculate_cash_pnl(&CashPnlInput {
            income: dec("1000000"),
            total_outflow: dec("600000"),
            hpp_kas: dec("400000"),
            assume_hpp: true,
        })
        .unwrap();
        assert_eq!(with_hpp.gross_profit, dec("600000.00"));
        assert_eq!(with_hpp.opex, dec("200000.00"));
        assert_eq!(with_hpp.net_profit, dec("400000.00"));

        let without_hpp = calculate_cash_pnl(&CashPnlInput {
            income: dec("1000000"),
            total_outflow: dec("600000"),
            hpp_kas: dec("400000"),
            assume_hpp: false,
        })
        .unwrap();
        assert_eq!(without_hpp.effective_hpp_kas, dec("0.00"));
        assert_eq!(without_hpp.gross_profit, dec("1000000.00"));
        assert_eq!(without_hpp.opex, dec("600000.00"));
        assert_eq!(without_hpp.net_profit, dec("400000.00"));

        // Expense down => Up (good); 0% => Neutral; previous 0 => no panic
        let exp_down = calculate_period_change(dec("500000"), dec("400000"), true);
        assert_eq!(exp_down.change_pct, Some(dec("-20.00")));
        assert_eq!(exp_down.trend_status, TrendStatus::Up);

        let flat = calculate_period_change(dec("500000"), dec("500000"), true);
        assert_eq!(flat.change_pct, Some(dec("0.00")));
        assert_eq!(flat.trend_status, TrendStatus::Neutral);

        let from_zero = calculate_period_change(dec("0"), dec("100000"), false);
        assert_eq!(from_zero.change_pct, None);
        assert_eq!(from_zero.trend_status, TrendStatus::Neutral);

        assert_eq!(
            calculate_ending_cash_balance(dec("1500000"), dec("-250000")),
            dec("1250000.00")
        );
    }
}
