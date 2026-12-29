use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::features::margin_copilot::calculator::FoodCostStatus;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct IngredientDto {
    pub id: Uuid,
    pub business_id: Uuid,
    pub code: Option<String>,
    pub name: String,
    pub base_unit: String,
    pub pack_qty: Decimal,
    pub pack_price: Decimal,
    pub avg_unit_cost: Decimal,
    pub supplier_name: Option<String>,
    pub supplier_wa: Option<String>,
    pub is_deleted: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateIngredientRequest {
    pub code: Option<String>,
    pub name: String,
    pub base_unit: String,
    pub pack_qty: Decimal,
    pub pack_price: Decimal,
    pub supplier_name: Option<String>,
    pub supplier_wa: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateIngredientRequest {
    pub code: Option<String>,
    pub name: Option<String>,
    pub base_unit: Option<String>,
    pub pack_qty: Option<Decimal>,
    pub pack_price: Option<Decimal>,
    pub supplier_name: Option<String>,
    pub supplier_wa: Option<String>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct MenuItemDto {
    pub id: Uuid,
    pub business_id: Uuid,
    pub name: String,
    pub price_offline: Decimal,
    pub price_online: Decimal,
    pub online_commission_pct: Decimal,
    pub target_margin_pct: Decimal,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateMenuItemRequest {
    pub name: String,
    pub price_offline: Decimal,
    pub price_online: Decimal,
    pub online_commission_pct: Option<Decimal>,
    pub target_margin_pct: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateMenuItemRequest {
    pub name: Option<String>,
    pub price_offline: Option<Decimal>,
    pub price_online: Option<Decimal>,
    pub online_commission_pct: Option<Decimal>,
    pub target_margin_pct: Option<Decimal>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RecipeIngredientRequestItem {
    pub ingredient_id: Uuid,
    pub qty_required: Decimal,
    pub recipe_unit: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ReplaceRecipeRequest {
    pub ingredients: Vec<RecipeIngredientRequestItem>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RecipeIngredientRowDto {
    pub menu_item_id: Uuid,
    pub ingredient_id: Uuid,
    pub ingredient_name: String,
    pub ingredient_base_unit: String,
    pub avg_unit_cost: Decimal,
    pub is_deleted: bool,
    pub qty_required: Decimal,
    pub recipe_unit: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MenuHppSummaryDto {
    pub menu_item_id: Uuid,
    pub name: String,
    /// Recipe-based cost per portion (strictly distinct from cash-basis `hpp_kas`).
    pub hpp_menu: Option<Decimal>,
    pub price_offline: Decimal,
    pub price_online: Decimal,
    pub food_cost_offline_pct: Option<Decimal>,
    pub food_cost_offline_status: Option<FoodCostStatus>,
    pub margin_offline_pct: Option<Decimal>,
    pub margin_online_pct: Option<Decimal>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MenuDetailDto {
    pub menu: MenuItemDto,
    pub recipe: Vec<RecipeIngredientRowDto>,
    pub summary: MenuHppSummaryDto,
}
