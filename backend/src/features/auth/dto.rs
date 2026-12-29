use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::features::review::rules::BusinessRuleSettings;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct BusinessDto {
    pub id: Uuid,
    pub name: String,
    pub logo_url: Option<String>,
    pub opening_balance: Decimal,
    pub settings: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct UserProfileDto {
    pub id: Uuid,
    pub business_id: Uuid,
    pub full_name: String,
    pub role: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileResponse {
    pub user: UserProfileDto,
    pub business: BusinessDto,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OnboardingRequest {
    pub business_name: String,
    pub full_name: Option<String>,
    pub logo_url: Option<String>,
    pub opening_balance: Option<Decimal>,
    pub settings: Option<BusinessRuleSettings>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateProfileRequest {
    pub name: Option<String>,
    pub logo_url: Option<String>,
    pub opening_balance: Option<Decimal>,
    pub settings: Option<BusinessRuleSettings>,
    pub full_name: Option<String>,
}
