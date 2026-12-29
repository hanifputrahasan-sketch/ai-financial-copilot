use crate::shared::error::AppError;

pub fn invalid_date_range(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_DATE_RANGE", message)
}
