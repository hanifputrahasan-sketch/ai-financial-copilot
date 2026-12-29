use rust_decimal::Decimal;
use sqlx::PgPool;

use crate::{
    features::{
        audit::{record_audit_in_tx, ActorType, NewAuditLog},
        auth::{
            dto::{OnboardingRequest, ProfileResponse, UpdateProfileRequest},
            error, repository,
        },
        margin_copilot::calculator::round_money,
        review::rules::BusinessRuleSettings,
    },
    shared::{
        auth::AuthContext,
        error::{is_unique_violation, AppError},
    },
};

pub fn validate_rule_settings(settings: &BusinessRuleSettings) -> Result<(), AppError> {
    if settings.food_cost_low_pct < Decimal::ZERO
        || settings.food_cost_high_pct < settings.food_cost_low_pct
    {
        return Err(error::invalid_profile_input(
            "Ambang food_cost_low_pct dan food_cost_high_pct tidak valid.",
        ));
    }
    if settings.confidence_threshold <= Decimal::ZERO
        || settings.confidence_threshold > Decimal::ONE
    {
        return Err(error::invalid_profile_input(
            "confidence_threshold harus berada di rentang (0, 1].",
        ));
    }
    if settings.price_spike_threshold_pct < Decimal::ZERO
        || settings.margin_drop_alert_pp <= Decimal::ZERO
    {
        return Err(error::invalid_profile_input(
            "price_spike_threshold_pct harus >= 0 dan margin_drop_alert_pp harus > 0.",
        ));
    }
    Ok(())
}

pub async fn get_profile(pool: &PgPool, auth: &AuthContext) -> Result<ProfileResponse, AppError> {
    let user = repository::find_user_profile(pool, auth.user_id, auth.business_id)
        .await?
        .ok_or_else(error::profile_not_found)?;
    let business = repository::find_business(pool, auth.business_id)
        .await?
        .ok_or_else(error::profile_not_found)?;

    Ok(ProfileResponse { user, business })
}

pub async fn onboard_user(
    pool: &PgPool,
    user_id: uuid::Uuid,
    req: OnboardingRequest,
) -> Result<ProfileResponse, AppError> {
    let business_name = req.business_name.trim();
    if business_name.is_empty() {
        return Err(error::invalid_profile_input("Nama bisnis wajib diisi."));
    }

    let settings = req.settings.unwrap_or_default();
    validate_rule_settings(&settings)?;
    let settings_json = serde_json::to_value(&settings).map_err(|_| {
        AppError::internal("SETTINGS_SERIALIZE_ERROR", "Gagal memproses pengaturan bisnis.")
    })?;

    let opening_balance = round_money(req.opening_balance.unwrap_or(Decimal::ZERO));
    let full_name = req.full_name.as_deref().unwrap_or("").trim();
    let logo_url = req
        .logo_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut tx = pool.begin().await?;
    if repository::user_profile_exists_tx(&mut tx, user_id).await? {
        return Err(error::profile_already_exists());
    }

    let business =
        repository::insert_business_tx(&mut tx, business_name, logo_url, opening_balance, &settings_json)
            .await?;

    let user = match repository::insert_user_profile_tx(
        &mut tx,
        user_id,
        business.id,
        full_name,
        "owner",
    )
    .await
    {
        Ok(u) => u,
        Err(err) if is_unique_violation(&err) => return Err(error::profile_already_exists()),
        Err(err) => return Err(AppError::from(err)),
    };

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id: business.id,
            actor_type: ActorType::Human,
            entity_type: "business".to_string(),
            entity_id: business.id,
            action: "ONBOARDING_COMPLETED".to_string(),
            before_state: None,
            after_state: Some(serde_json::json!({
                "business": &business,
                "user": &user,
            })),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(ProfileResponse { user, business })
}

pub async fn update_profile(
    pool: &PgPool,
    auth: &AuthContext,
    req: UpdateProfileRequest,
) -> Result<ProfileResponse, AppError> {
    let mut tx = pool.begin().await?;

    let before_business = repository::lock_business_tx(&mut tx, auth.business_id)
        .await?
        .ok_or_else(error::profile_not_found)?;
    let before_user = repository::lock_user_profile_tx(&mut tx, auth.user_id, auth.business_id)
        .await?
        .ok_or_else(error::profile_not_found)?;

    let next_name = match req.name.as_deref() {
        Some(n) => {
            let trimmed = n.trim();
            if trimmed.is_empty() {
                return Err(error::invalid_profile_input(
                    "Nama bisnis tidak boleh kosong.",
                ));
            }
            trimmed.to_string()
        }
        None => before_business.name.clone(),
    };

    let next_logo_url = match req.logo_url {
        Some(raw) => {
            let trimmed = raw.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => before_business.logo_url.clone(),
    };

    let next_opening_balance = req
        .opening_balance
        .map(round_money)
        .unwrap_or(before_business.opening_balance);

    let next_settings = match req.settings {
        Some(s) => {
            validate_rule_settings(&s)?;
            serde_json::to_value(&s).map_err(|_| {
                AppError::internal(
                    "SETTINGS_SERIALIZE_ERROR",
                    "Gagal memproses pengaturan bisnis.",
                )
            })?
        }
        None => before_business.settings.clone(),
    };

    let business = repository::update_business_tx(
        &mut tx,
        auth.business_id,
        &next_name,
        next_logo_url.as_deref(),
        next_opening_balance,
        &next_settings,
    )
    .await?;

    let user = match req.full_name {
        Some(raw) => {
            repository::update_user_full_name_tx(&mut tx, auth.user_id, auth.business_id, raw.trim())
                .await?
        }
        None => before_user.clone(),
    };

    record_audit_in_tx(
        &mut tx,
        NewAuditLog {
            business_id: auth.business_id,
            actor_type: ActorType::Human,
            entity_type: "business".to_string(),
            entity_id: auth.business_id,
            action: "PROFILE_UPDATED".to_string(),
            before_state: Some(serde_json::json!({
                "business": &before_business,
                "user": &before_user,
            })),
            after_state: Some(serde_json::json!({
                "business": &business,
                "user": &user,
            })),
        },
    )
    .await?;

    tx.commit().await?;
    Ok(ProfileResponse { user, business })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    #[test]
    fn validates_business_rule_settings_boundaries() {
        assert!(validate_rule_settings(&BusinessRuleSettings::default()).is_ok());

        let mut bad_conf = BusinessRuleSettings::default();
        bad_conf.confidence_threshold = Decimal::from_str("1.2").unwrap();
        assert!(validate_rule_settings(&bad_conf).is_err());

        let mut bad_fc = BusinessRuleSettings::default();
        bad_fc.food_cost_low_pct = Decimal::from(50);
        bad_fc.food_cost_high_pct = Decimal::from(40);
        assert!(validate_rule_settings(&bad_fc).is_err());

        let mut bad_margin = BusinessRuleSettings::default();
        bad_margin.margin_drop_alert_pp = Decimal::ZERO;
        assert!(validate_rule_settings(&bad_margin).is_err());
    }
}
