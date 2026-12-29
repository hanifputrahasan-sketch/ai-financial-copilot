use crate::shared::error::AppError;

pub fn map_audit_error(err: sqlx::Error) -> AppError {
    AppError::from(err)
}
