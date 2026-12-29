use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::features::master_data::dto::{IngredientDto, MenuItemDto, RecipeIngredientRowDto};

pub async fn list_active_ingredients(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<IngredientDto>, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "SELECT id, business_id, code, name, base_unit, pack_qty, pack_price, \
                avg_unit_cost, supplier_name, supplier_wa, is_deleted \
         FROM ingredients \
         WHERE business_id = $1 AND is_deleted = false \
         ORDER BY name ASC, id ASC",
    )
    .bind(business_id)
    .fetch_all(pool)
    .await
}

pub async fn find_active_ingredient(
    pool: &PgPool,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Option<IngredientDto>, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "SELECT id, business_id, code, name, base_unit, pack_qty, pack_price, \
                avg_unit_cost, supplier_name, supplier_wa, is_deleted \
         FROM ingredients \
         WHERE id = $1 AND business_id = $2 AND is_deleted = false",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_ingredient_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    code: Option<&str>,
    name: &str,
    base_unit: &str,
    pack_qty: Decimal,
    pack_price: Decimal,
    avg_unit_cost: Decimal,
    supplier_name: Option<&str>,
    supplier_wa: Option<&str>,
) -> Result<IngredientDto, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "INSERT INTO ingredients \
            (business_id, code, name, base_unit, pack_qty, pack_price, avg_unit_cost, supplier_name, supplier_wa) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         RETURNING id, business_id, code, name, base_unit, pack_qty, pack_price, \
                   avg_unit_cost, supplier_name, supplier_wa, is_deleted",
    )
    .bind(business_id)
    .bind(code)
    .bind(name)
    .bind(base_unit)
    .bind(pack_qty)
    .bind(pack_price)
    .bind(avg_unit_cost)
    .bind(supplier_name)
    .bind(supplier_wa)
    .fetch_one(&mut **tx)
    .await
}

pub async fn lock_active_ingredient_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Option<IngredientDto>, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "SELECT id, business_id, code, name, base_unit, pack_qty, pack_price, \
                avg_unit_cost, supplier_name, supplier_wa, is_deleted \
         FROM ingredients \
         WHERE id = $1 AND business_id = $2 AND is_deleted = false \
         FOR UPDATE",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn has_purchase_history_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(\
            SELECT 1 FROM ledger_entries \
            WHERE business_id = $1 AND ingredient_id = $2 AND total_amount < 0\
        )",
    )
    .bind(business_id)
    .bind(ingredient_id)
    .fetch_one(&mut **tx)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn update_ingredient_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
    code: Option<&str>,
    name: &str,
    base_unit: &str,
    pack_qty: Decimal,
    pack_price: Decimal,
    avg_unit_cost: Decimal,
    supplier_name: Option<&str>,
    supplier_wa: Option<&str>,
) -> Result<IngredientDto, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "UPDATE ingredients \
         SET code = $3, name = $4, base_unit = $5, pack_qty = $6, pack_price = $7, \
             avg_unit_cost = $8, supplier_name = $9, supplier_wa = $10 \
         WHERE id = $1 AND business_id = $2 AND is_deleted = false \
         RETURNING id, business_id, code, name, base_unit, pack_qty, pack_price, \
                   avg_unit_cost, supplier_name, supplier_wa, is_deleted",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .bind(code)
    .bind(name)
    .bind(base_unit)
    .bind(pack_qty)
    .bind(pack_price)
    .bind(avg_unit_cost)
    .bind(supplier_name)
    .bind(supplier_wa)
    .fetch_one(&mut **tx)
    .await
}

pub async fn soft_delete_ingredient_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<Option<IngredientDto>, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "UPDATE ingredients \
         SET is_deleted = true \
         WHERE id = $1 AND business_id = $2 AND is_deleted = false \
         RETURNING id, business_id, code, name, base_unit, pack_qty, pack_price, \
                   avg_unit_cost, supplier_name, supplier_wa, is_deleted",
    )
    .bind(ingredient_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn list_menus(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<MenuItemDto>, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "SELECT id, business_id, name, price_offline, price_online, \
                online_commission_pct, target_margin_pct \
         FROM menu_items \
         WHERE business_id = $1 \
         ORDER BY name ASC, id ASC",
    )
    .bind(business_id)
    .fetch_all(pool)
    .await
}

pub async fn find_menu(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Option<MenuItemDto>, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "SELECT id, business_id, name, price_offline, price_online, \
                online_commission_pct, target_margin_pct \
         FROM menu_items \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(menu_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn insert_menu_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    name: &str,
    price_offline: Decimal,
    price_online: Decimal,
    online_commission_pct: Decimal,
    target_margin_pct: Decimal,
) -> Result<MenuItemDto, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "INSERT INTO menu_items \
            (business_id, name, price_offline, price_online, online_commission_pct, target_margin_pct) \
         VALUES ($1, $2, $3, $4, $5, $6) \
         RETURNING id, business_id, name, price_offline, price_online, \
                   online_commission_pct, target_margin_pct",
    )
    .bind(business_id)
    .bind(name)
    .bind(price_offline)
    .bind(price_online)
    .bind(online_commission_pct)
    .bind(target_margin_pct)
    .fetch_one(&mut **tx)
    .await
}

pub async fn lock_menu_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Option<MenuItemDto>, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "SELECT id, business_id, name, price_offline, price_online, \
                online_commission_pct, target_margin_pct \
         FROM menu_items \
         WHERE id = $1 AND business_id = $2 \
         FOR UPDATE",
    )
    .bind(menu_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn update_menu_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
    name: &str,
    price_offline: Decimal,
    price_online: Decimal,
    online_commission_pct: Decimal,
    target_margin_pct: Decimal,
) -> Result<MenuItemDto, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "UPDATE menu_items \
         SET name = $3, price_offline = $4, price_online = $5, \
             online_commission_pct = $6, target_margin_pct = $7 \
         WHERE id = $1 AND business_id = $2 \
         RETURNING id, business_id, name, price_offline, price_online, \
                   online_commission_pct, target_margin_pct",
    )
    .bind(menu_id)
    .bind(business_id)
    .bind(name)
    .bind(price_offline)
    .bind(price_online)
    .bind(online_commission_pct)
    .bind(target_margin_pct)
    .fetch_one(&mut **tx)
    .await
}

pub async fn delete_menu_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Option<MenuItemDto>, sqlx::Error> {
    sqlx::query_as::<_, MenuItemDto>(
        "DELETE FROM menu_items \
         WHERE id = $1 AND business_id = $2 \
         RETURNING id, business_id, name, price_offline, price_online, \
                   online_commission_pct, target_margin_pct",
    )
    .bind(menu_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn fetch_recipe_rows(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Vec<RecipeIngredientRowDto>, sqlx::Error> {
    sqlx::query_as::<_, RecipeIngredientRowDto>(
        "SELECT ri.menu_item_id, ri.ingredient_id, i.name AS ingredient_name, \
                i.base_unit AS ingredient_base_unit, i.avg_unit_cost, i.is_deleted, \
                ri.qty_required, ri.recipe_unit \
         FROM recipe_ingredients ri \
         JOIN menu_items m ON m.id = ri.menu_item_id \
         JOIN ingredients i ON i.id = ri.ingredient_id \
         WHERE m.business_id = $1 AND i.business_id = $1 AND ri.menu_item_id = $2 \
         ORDER BY i.name ASC",
    )
    .bind(business_id)
    .bind(menu_id)
    .fetch_all(pool)
    .await
}

pub async fn fetch_all_recipe_rows_for_business(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<RecipeIngredientRowDto>, sqlx::Error> {
    sqlx::query_as::<_, RecipeIngredientRowDto>(
        "SELECT ri.menu_item_id, ri.ingredient_id, i.name AS ingredient_name, \
                i.base_unit AS ingredient_base_unit, i.avg_unit_cost, i.is_deleted, \
                ri.qty_required, ri.recipe_unit \
         FROM recipe_ingredients ri \
         JOIN menu_items m ON m.id = ri.menu_item_id \
         JOIN ingredients i ON i.id = ri.ingredient_id \
         WHERE m.business_id = $1 AND i.business_id = $1 \
         ORDER BY ri.menu_item_id ASC, i.name ASC",
    )
    .bind(business_id)
    .fetch_all(pool)
    .await
}

pub async fn fetch_recipe_rows_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<Vec<RecipeIngredientRowDto>, sqlx::Error> {
    sqlx::query_as::<_, RecipeIngredientRowDto>(
        "SELECT ri.menu_item_id, ri.ingredient_id, i.name AS ingredient_name, \
                i.base_unit AS ingredient_base_unit, i.avg_unit_cost, i.is_deleted, \
                ri.qty_required, ri.recipe_unit \
         FROM recipe_ingredients ri \
         JOIN menu_items m ON m.id = ri.menu_item_id \
         JOIN ingredients i ON i.id = ri.ingredient_id \
         WHERE m.business_id = $1 AND i.business_id = $1 AND ri.menu_item_id = $2 \
         ORDER BY i.name ASC",
    )
    .bind(business_id)
    .bind(menu_id)
    .fetch_all(&mut **tx)
    .await
}

pub async fn fetch_active_ingredients_by_ids_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    ids: &[Uuid],
) -> Result<Vec<IngredientDto>, sqlx::Error> {
    sqlx::query_as::<_, IngredientDto>(
        "SELECT id, business_id, code, name, base_unit, pack_qty, pack_price, \
                avg_unit_cost, supplier_name, supplier_wa, is_deleted \
         FROM ingredients \
         WHERE business_id = $1 AND is_deleted = false AND id = ANY($2)",
    )
    .bind(business_id)
    .bind(ids)
    .fetch_all(&mut **tx)
    .await
}

pub async fn delete_recipe_for_menu_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "DELETE FROM recipe_ingredients ri \
         USING menu_items m \
         WHERE ri.menu_item_id = m.id AND m.business_id = $1 AND ri.menu_item_id = $2",
    )
    .bind(business_id)
    .bind(menu_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn insert_recipe_line_tx(
    tx: &mut Transaction<'_, Postgres>,
    menu_id: Uuid,
    ingredient_id: Uuid,
    qty_required: Decimal,
    recipe_unit: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO recipe_ingredients (menu_item_id, ingredient_id, qty_required, recipe_unit) \
         VALUES ($1, $2, $3, $4)",
    )
    .bind(menu_id)
    .bind(ingredient_id)
    .bind(qty_required)
    .bind(recipe_unit)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn fetch_business_settings(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<serde_json::Value, sqlx::Error> {
    sqlx::query_scalar::<_, serde_json::Value>("SELECT settings FROM businesses WHERE id = $1")
        .bind(business_id)
        .fetch_one(pool)
        .await
}
