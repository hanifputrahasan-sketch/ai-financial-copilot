use rust_decimal::Decimal;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::features::auth::dto::{BusinessDto, UserProfileDto};

pub async fn find_user_profile(
    pool: &PgPool,
    user_id: Uuid,
    business_id: Uuid,
) -> Result<Option<UserProfileDto>, sqlx::Error> {
    sqlx::query_as::<_, UserProfileDto>(
        "SELECT id, business_id, full_name, role \
         FROM user_profiles \
         WHERE id = $1 AND business_id = $2",
    )
    .bind(user_id)
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn find_business(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<Option<BusinessDto>, sqlx::Error> {
    sqlx::query_as::<_, BusinessDto>(
        "SELECT id, name, logo_url, opening_balance, settings \
         FROM businesses \
         WHERE id = $1",
    )
    .bind(business_id)
    .fetch_optional(pool)
    .await
}

pub async fn user_profile_exists_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM user_profiles WHERE id = $1)")
        .bind(user_id)
        .fetch_one(&mut **tx)
        .await
}

pub async fn insert_business_tx(
    tx: &mut Transaction<'_, Postgres>,
    name: &str,
    logo_url: Option<&str>,
    opening_balance: Decimal,
    settings: &serde_json::Value,
) -> Result<BusinessDto, sqlx::Error> {
    sqlx::query_as::<_, BusinessDto>(
        "INSERT INTO businesses (name, logo_url, opening_balance, settings) \
         VALUES ($1, $2, $3, $4) \
         RETURNING id, name, logo_url, opening_balance, settings",
    )
    .bind(name)
    .bind(logo_url)
    .bind(opening_balance)
    .bind(settings)
    .fetch_one(&mut **tx)
    .await
}

pub async fn insert_user_profile_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    business_id: Uuid,
    full_name: &str,
    role: &str,
) -> Result<UserProfileDto, sqlx::Error> {
    sqlx::query_as::<_, UserProfileDto>(
        "INSERT INTO user_profiles (id, business_id, full_name, role) \
         VALUES ($1, $2, $3, $4) \
         RETURNING id, business_id, full_name, role",
    )
    .bind(user_id)
    .bind(business_id)
    .bind(full_name)
    .bind(role)
    .fetch_one(&mut **tx)
    .await
}

pub async fn lock_business_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
) -> Result<Option<BusinessDto>, sqlx::Error> {
    sqlx::query_as::<_, BusinessDto>(
        "SELECT id, name, logo_url, opening_balance, settings \
         FROM businesses \
         WHERE id = $1 \
         FOR UPDATE",
    )
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn update_business_tx(
    tx: &mut Transaction<'_, Postgres>,
    business_id: Uuid,
    name: &str,
    logo_url: Option<&str>,
    opening_balance: Decimal,
    settings: &serde_json::Value,
) -> Result<BusinessDto, sqlx::Error> {
    sqlx::query_as::<_, BusinessDto>(
        "UPDATE businesses \
         SET name = $2, logo_url = $3, opening_balance = $4, settings = $5 \
         WHERE id = $1 \
         RETURNING id, name, logo_url, opening_balance, settings",
    )
    .bind(business_id)
    .bind(name)
    .bind(logo_url)
    .bind(opening_balance)
    .bind(settings)
    .fetch_one(&mut **tx)
    .await
}

pub async fn lock_user_profile_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    business_id: Uuid,
) -> Result<Option<UserProfileDto>, sqlx::Error> {
    sqlx::query_as::<_, UserProfileDto>(
        "SELECT id, business_id, full_name, role \
         FROM user_profiles \
         WHERE id = $1 AND business_id = $2 \
         FOR UPDATE",
    )
    .bind(user_id)
    .bind(business_id)
    .fetch_optional(&mut **tx)
    .await
}

pub async fn update_user_full_name_tx(
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    business_id: Uuid,
    full_name: &str,
) -> Result<UserProfileDto, sqlx::Error> {
    sqlx::query_as::<_, UserProfileDto>(
        "UPDATE user_profiles \
         SET full_name = $3 \
         WHERE id = $1 AND business_id = $2 \
         RETURNING id, business_id, full_name, role",
    )
    .bind(user_id)
    .bind(business_id)
    .bind(full_name)
    .fetch_one(&mut **tx)
    .await
}
