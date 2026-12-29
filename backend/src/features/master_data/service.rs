use rust_decimal::Decimal;
use sqlx::PgPool;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::{
    features::{
        audit::{record_audit_in_tx, ActorType, NewAuditLog},
        margin_copilot::calculator::{
            calculate_food_cost_pct, calculate_margin_offline_pct, calculate_margin_online_pct,
            calculate_menu_hpp, classify_food_cost, conversion_factor, initial_avg_unit_cost,
            normalize_unit, round_money, round_pct, RecipeIngredientInput, Unit,
        },
        master_data::{
            dto::{
                CreateIngredientRequest, CreateMenuItemRequest, IngredientDto, MenuDetailDto,
                MenuHppSummaryDto, MenuItemDto, RecipeIngredientRowDto, ReplaceRecipeRequest,
                UpdateIngredientRequest, UpdateMenuItemRequest,
            },
            error, repository,
        },
        review::rules::BusinessRuleSettings,
    },
    shared::{
        error::{is_foreign_key_violation, is_unique_violation, AppError},
    },
};

fn trim_optional(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn validate_menu_pricing(
    price_offline: Decimal,
    price_online: Decimal,
    online_commission_pct: Decimal,
    target_margin_pct: Decimal,
) -> Result<(), AppError> {
    if price_offline < Decimal::ZERO || price_online < Decimal::ZERO {
        return Err(error::invalid_master_data(
            "Harga jual tidak boleh negatif.",
        ));
    }
    let hundred = Decimal::from(100);
    if online_commission_pct < Decimal::ZERO || online_commission_pct >= hundred {
        return Err(error::invalid_master_data(
            "online_commission_pct harus berada di rentang [0, 100).",
        ));
    }
    if target_margin_pct < Decimal::ZERO || target_margin_pct >= hundred {
        return Err(error::invalid_master_data(
            "target_margin_pct harus berada di rentang [0, 100).",
        ));
    }
    Ok(())
}

pub fn build_menu_hpp_summary(
    menu: &MenuItemDto,
    recipe_rows: &[RecipeIngredientRowDto],
    settings: &BusinessRuleSettings,
) -> MenuHppSummaryDto {
    let calc_inputs: Option<Vec<RecipeIngredientInput>> = recipe_rows
        .iter()
        .map(|row| {
            let recipe_unit = normalize_unit(&row.recipe_unit).ok()?;
            let base_unit = normalize_unit(&row.ingredient_base_unit).ok()?;
            Some(RecipeIngredientInput {
                ingredient_id: row.ingredient_id,
                qty_required: row.qty_required,
                recipe_unit,
                ingredient_base_unit: base_unit,
                avg_unit_cost: row.avg_unit_cost,
                is_deleted: row.is_deleted,
            })
        })
        .collect();

    let hpp_menu = calc_inputs
        .as_deref()
        .and_then(|inputs| calculate_menu_hpp(inputs).ok());

    let (food_cost_offline_pct, food_cost_offline_status, margin_offline_pct, margin_online_pct) =
        match hpp_menu {
            Some(hpp) => {
                let fc = calculate_food_cost_pct(hpp, menu.price_offline);
                let status = fc.map(|pct| {
                    classify_food_cost(pct, settings.food_cost_low_pct, settings.food_cost_high_pct)
                });
                let m_off = calculate_margin_offline_pct(hpp, menu.price_offline);
                let m_on = calculate_margin_online_pct(
                    hpp,
                    menu.price_online,
                    menu.online_commission_pct,
                )
                .ok()
                .flatten();
                (fc, status, m_off, m_on)
            }
            None => (None, None, None, None),
        };

    MenuHppSummaryDto {
        menu_item_id: menu.id,
        name: menu.name.clone(),
        hpp_menu,
        price_offline: menu.price_offline,
        price_online: menu.price_online,
        food_cost_offline_pct,
        food_cost_offline_status,
        margin_offline_pct,
        margin_online_pct,
    }
}

pub async fn compute_menu_hpp_summaries(
    pool: &PgPool,
    business_id: Uuid,
    settings: &BusinessRuleSettings,
) -> Result<Vec<MenuHppSummaryDto>, AppError> {
    let menus = repository::list_menus(pool, business_id).await?;
    let all_recipes = repository::fetch_all_recipe_rows_for_business(pool, business_id).await?;

    let mut by_menu: HashMap<Uuid, Vec<RecipeIngredientRowDto>> = HashMap::new();
    for row in all_recipes {
        by_menu.entry(row.menu_item_id).or_default().push(row);
    }

    let summaries = menus
        .iter()
        .map(|menu| {
            let rows = by_menu.get(&menu.id).map(Vec::as_slice).unwrap_or(&[]);
            build_menu_hpp_summary(menu, rows, settings)
        })
        .collect();
    Ok(summaries)
}

pub async fn list_ingredients(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<IngredientDto>, AppError> {
    Ok(repository::list_active_ingredients(pool, business_id).await?)
}

pub async fn get_ingredient(
    pool: &PgPool,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<IngredientDto, AppError> {
    repository::find_active_ingredient(pool, business_id, ingredient_id)
        .await?
        .ok_or_else(error::ingredient_not_found)
}

pub async fn create_ingredient(
    pool: &PgPool,
    business_id: Uuid,
    req: CreateIngredientRequest,
) -> Result<IngredientDto, AppError> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(error::invalid_master_data("Nama bahan baku wajib diisi."));
    }
    let unit = normalize_unit(&req.base_unit).map_err(error::from_calc_error)?;
    let avg_unit_cost =
        initial_avg_unit_cost(req.pack_qty, req.pack_price).map_err(error::from_calc_error)?;
    let code = trim_optional(req.code);
    let supplier_name = trim_optional(req.supplier_name);
    let supplier_wa = trim_optional(req.supplier_wa);

    let mut tx = pool.begin().await?;
    let ingredient = match repository::insert_ingredient_tx(
        &mut tx,
        business_id,
        code.as_deref(),
        name,
        unit.as_str(),
        req.pack_qty,
        round_money(req.pack_price),
        avg_unit_cost,
        supplier_name.as_deref(),
        supplier_wa.as_deref(),
    )
    .await
    {
        Ok(ing) => ing,
        Err(err) if is_unique_violation(&err) => return Err(error::ingredient_code_conflict()),
        Err(err) => return Err(AppError::from(err)),
    };

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "ingredient".to_string(),
            entity_id: ingredient.id,
            action: "INGREDIENT_CREATED".to_string(),
            before_state: None,
            after_state: Some(serde_json::to_value(&ingredient).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(ingredient)
}

pub async fn update_ingredient(
    pool: &PgPool,
    business_id: Uuid,
    ingredient_id: Uuid,
    req: UpdateIngredientRequest,
) -> Result<IngredientDto, AppError> {
    let mut tx = pool.begin().await?;
    let before = repository::lock_active_ingredient_tx(&mut tx, business_id, ingredient_id)
        .await?
        .ok_or_else(error::ingredient_not_found)?;

    let next_name = match req.name.as_deref() {
        Some(n) => {
            let t = n.trim();
            if t.is_empty() {
                return Err(error::invalid_master_data(
                    "Nama bahan baku tidak boleh kosong.",
                ));
            }
            t.to_string()
        }
        None => before.name.clone(),
    };

    let next_unit: Unit = match req.base_unit.as_deref() {
        Some(u) => normalize_unit(u).map_err(error::from_calc_error)?,
        None => normalize_unit(&before.base_unit).map_err(error::from_calc_error)?,
    };

    let next_pack_qty = req.pack_qty.unwrap_or(before.pack_qty);
    let next_pack_price = req.pack_price.map(round_money).unwrap_or(before.pack_price);
    let recomputed_initial =
        initial_avg_unit_cost(next_pack_qty, next_pack_price).map_err(error::from_calc_error)?;

    // Preserve weighted-average cost once posted purchase history exists.
    let pack_changed = req.pack_qty.is_some() || req.pack_price.is_some();
    let next_avg_unit_cost = if pack_changed
        && !repository::has_purchase_history_tx(&mut tx, business_id, ingredient_id).await?
    {
        recomputed_initial
    } else {
        before.avg_unit_cost
    };

    let next_code = match req.code {
        Some(c) => trim_optional(Some(c)),
        None => before.code.clone(),
    };
    let next_supplier_name = match req.supplier_name {
        Some(s) => trim_optional(Some(s)),
        None => before.supplier_name.clone(),
    };
    let next_supplier_wa = match req.supplier_wa {
        Some(s) => trim_optional(Some(s)),
        None => before.supplier_wa.clone(),
    };

    let after = match repository::update_ingredient_tx(
        &mut tx,
        business_id,
        ingredient_id,
        next_code.as_deref(),
        &next_name,
        next_unit.as_str(),
        next_pack_qty,
        next_pack_price,
        next_avg_unit_cost,
        next_supplier_name.as_deref(),
        next_supplier_wa.as_deref(),
    )
    .await
    {
        Ok(ing) => ing,
        Err(err) if is_unique_violation(&err) => return Err(error::ingredient_code_conflict()),
        Err(err) => return Err(AppError::from(err)),
    };

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "ingredient".to_string(),
            entity_id: after.id,
            action: "INGREDIENT_UPDATED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&after).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(after)
}

pub async fn soft_delete_ingredient(
    pool: &PgPool,
    business_id: Uuid,
    ingredient_id: Uuid,
) -> Result<IngredientDto, AppError> {
    let mut tx = pool.begin().await?;
    let before = repository::lock_active_ingredient_tx(&mut tx, business_id, ingredient_id)
        .await?
        .ok_or_else(error::ingredient_not_found)?;

    let deleted = repository::soft_delete_ingredient_tx(&mut tx, business_id, ingredient_id)
        .await?
        .ok_or_else(error::ingredient_not_found)?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "ingredient".to_string(),
            entity_id: deleted.id,
            action: "INGREDIENT_SOFT_DELETED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&deleted).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(deleted)
}

pub async fn list_menus(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Vec<MenuHppSummaryDto>, AppError> {
    let raw_settings = repository::fetch_business_settings(pool, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();
    compute_menu_hpp_summaries(pool, business_id, &settings).await
}

pub async fn get_menu_detail(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<MenuDetailDto, AppError> {
    let menu = repository::find_menu(pool, business_id, menu_id)
        .await?
        .ok_or_else(error::menu_not_found)?;
    let recipe = repository::fetch_recipe_rows(pool, business_id, menu_id).await?;
    let raw_settings = repository::fetch_business_settings(pool, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();
    let summary = build_menu_hpp_summary(&menu, &recipe, &settings);

    Ok(MenuDetailDto {
        menu,
        recipe,
        summary,
    })
}

pub async fn create_menu(
    pool: &PgPool,
    business_id: Uuid,
    req: CreateMenuItemRequest,
) -> Result<MenuItemDto, AppError> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(error::invalid_master_data("Nama menu wajib diisi."));
    }
    let commission = round_pct(req.online_commission_pct.unwrap_or(Decimal::ZERO));
    let target_margin = round_pct(req.target_margin_pct.unwrap_or(Decimal::ZERO));
    let price_offline = round_money(req.price_offline);
    let price_online = round_money(req.price_online);
    validate_menu_pricing(price_offline, price_online, commission, target_margin)?;

    let mut tx = pool.begin().await?;
    let menu = repository::insert_menu_tx(
        &mut tx,
        business_id,
        name,
        price_offline,
        price_online,
        commission,
        target_margin,
    )
    .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "menu_item".to_string(),
            entity_id: menu.id,
            action: "MENU_CREATED".to_string(),
            before_state: None,
            after_state: Some(serde_json::to_value(&menu).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(menu)
}

pub async fn update_menu(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
    req: UpdateMenuItemRequest,
) -> Result<MenuItemDto, AppError> {
    let mut tx = pool.begin().await?;
    let before = repository::lock_menu_tx(&mut tx, business_id, menu_id)
        .await?
        .ok_or_else(error::menu_not_found)?;

    let next_name = match req.name.as_deref() {
        Some(n) => {
            let t = n.trim();
            if t.is_empty() {
                return Err(error::invalid_master_data("Nama menu tidak boleh kosong."));
            }
            t.to_string()
        }
        None => before.name.clone(),
    };
    let next_offline = req
        .price_offline
        .map(round_money)
        .unwrap_or(before.price_offline);
    let next_online = req
        .price_online
        .map(round_money)
        .unwrap_or(before.price_online);
    let next_commission = req
        .online_commission_pct
        .map(round_pct)
        .unwrap_or(before.online_commission_pct);
    let next_target_margin = req
        .target_margin_pct
        .map(round_pct)
        .unwrap_or(before.target_margin_pct);

    validate_menu_pricing(next_offline, next_online, next_commission, next_target_margin)?;

    let after = repository::update_menu_tx(
        &mut tx,
        business_id,
        menu_id,
        &next_name,
        next_offline,
        next_online,
        next_commission,
        next_target_margin,
    )
    .await?;

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "menu_item".to_string(),
            entity_id: after.id,
            action: "MENU_UPDATED".to_string(),
            before_state: Some(serde_json::to_value(&before).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&after).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(after)
}

pub async fn delete_menu(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
) -> Result<MenuItemDto, AppError> {
    let mut tx = pool.begin().await?;
    let deleted = match repository::delete_menu_tx(&mut tx, business_id, menu_id).await {
        Ok(Some(menu)) => menu,
        Ok(None) => return Err(error::menu_not_found()),
        Err(err) if is_foreign_key_violation(&err) => return Err(error::menu_delete_conflict()),
        Err(err) => return Err(AppError::from(err)),
    };

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "menu_item".to_string(),
            entity_id: deleted.id,
            action: "MENU_DELETED".to_string(),
            before_state: Some(serde_json::to_value(&deleted).unwrap_or_default()),
            after_state: None,
        },
    )
    .await?;

    tx.commit().await?;
    Ok(deleted)
}

pub async fn replace_recipe(
    pool: &PgPool,
    business_id: Uuid,
    menu_id: Uuid,
    req: ReplaceRecipeRequest,
) -> Result<MenuDetailDto, AppError> {
    let mut seen_ids = HashSet::new();
    let mut normalized_lines = Vec::with_capacity(req.ingredients.len());

    for item in &req.ingredients {
        if item.qty_required <= Decimal::ZERO {
            return Err(error::invalid_master_data(
                "qty_required pada resep harus lebih besar dari 0.",
            ));
        }
        if !seen_ids.insert(item.ingredient_id) {
            return Err(error::invalid_master_data(
                "Bahan baku yang sama tidak boleh dicantumkan lebih dari sekali dalam satu resep.",
            ));
        }
        let recipe_unit = normalize_unit(&item.recipe_unit).map_err(error::from_calc_error)?;
        normalized_lines.push((item.ingredient_id, item.qty_required, recipe_unit));
    }

    let mut tx = pool.begin().await?;
    let menu = repository::lock_menu_tx(&mut tx, business_id, menu_id)
        .await?
        .ok_or_else(error::menu_not_found)?;

    let before_recipe = repository::fetch_recipe_rows_tx(&mut tx, business_id, menu_id).await?;

    if !normalized_lines.is_empty() {
        let ids: Vec<Uuid> = normalized_lines.iter().map(|(id, _, _)| *id).collect();
        let active_ingredients =
            repository::fetch_active_ingredients_by_ids_tx(&mut tx, business_id, &ids).await?;
        let ing_map: HashMap<Uuid, &IngredientDto> =
            active_ingredients.iter().map(|i| (i.id, i)).collect();

        for (ing_id, _, recipe_unit) in &normalized_lines {
            let ing = ing_map.get(ing_id).ok_or_else(|| {
                error::invalid_master_data(format!(
                    "Bahan baku '{ing_id}' tidak ditemukan atau sudah dihapus."
                ))
            })?;
            let base_unit = normalize_unit(&ing.base_unit).map_err(error::from_calc_error)?;
            conversion_factor(*recipe_unit, base_unit).map_err(error::from_calc_error)?;
        }
    }

    repository::delete_recipe_for_menu_tx(&mut tx, business_id, menu_id).await?;
    for (ing_id, qty, unit) in &normalized_lines {
        repository::insert_recipe_line_tx(&mut tx, menu_id, *ing_id, *qty, unit.as_str()).await?;
    }

    let after_recipe = repository::fetch_recipe_rows_tx(&mut tx, business_id, menu_id).await?;
    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id,
            actor_type: ActorType::Human,
            entity_type: "recipe".to_string(),
            entity_id: menu_id,
            action: "RECIPE_REPLACED".to_string(),
            before_state: Some(serde_json::to_value(&before_recipe).unwrap_or_default()),
            after_state: Some(serde_json::to_value(&after_recipe).unwrap_or_default()),
        },
    )
    .await?;

    tx.commit().await?;

    let raw_settings = repository::fetch_business_settings(pool, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();
    let summary = build_menu_hpp_summary(&menu, &after_recipe, &settings);

    Ok(MenuDetailDto {
        menu,
        recipe: after_recipe,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn builds_menu_hpp_summary_and_handles_deleted_ingredient() {
        let menu = MenuItemDto {
            id: Uuid::new_v4(),
            business_id: Uuid::new_v4(),
            name: "Ayam Geprek".to_string(),
            price_offline: dec("20000"),
            price_online: dec("25000"),
            online_commission_pct: dec("20"),
            target_margin_pct: dec("40"),
        };
        let rows = vec![RecipeIngredientRowDto {
            menu_item_id: menu.id,
            ingredient_id: Uuid::new_v4(),
            ingredient_name: "Ayam".to_string(),
            ingredient_base_unit: "kilogram".to_string(),
            avg_unit_cost: dec("40000"),
            is_deleted: false,
            qty_required: dec("200"),
            recipe_unit: "gram".to_string(),
        }];

        let summary = build_menu_hpp_summary(&menu, &rows, &BusinessRuleSettings::default());
        assert_eq!(summary.hpp_menu, Some(dec("8000")));
        assert_eq!(summary.food_cost_offline_pct, Some(dec("40.00")));
        assert_eq!(summary.margin_offline_pct, Some(dec("60.00")));
        assert_eq!(summary.margin_online_pct, Some(dec("60.00")));

        let mut deleted_rows = rows;
        deleted_rows[0].is_deleted = true;
        let summary_deleted =
            build_menu_hpp_summary(&menu, &deleted_rows, &BusinessRuleSettings::default());
        assert_eq!(summary_deleted.hpp_menu, None);
        assert_eq!(summary_deleted.margin_offline_pct, None);
    }

    #[test]
    fn rejects_invalid_menu_pricing_percentages() {
        assert!(validate_menu_pricing(dec("10000"), dec("12000"), dec("20"), dec("35")).is_ok());
        assert!(validate_menu_pricing(dec("-1"), dec("12000"), dec("20"), dec("35")).is_err());
        assert!(validate_menu_pricing(dec("10000"), dec("12000"), dec("100"), dec("35")).is_err());
        assert!(validate_menu_pricing(dec("10000"), dec("12000"), dec("20"), dec("100")).is_err());
    }
}
