use crate::{features::margin_copilot::calculator::CalcError, shared::error::AppError};

pub fn ingredient_not_found() -> AppError {
    AppError::not_found("INGREDIENT_NOT_FOUND", "Bahan baku tidak ditemukan.")
}

pub fn ingredient_code_conflict() -> AppError {
    AppError::conflict(
        "INGREDIENT_CODE_EXISTS",
        "Kode bahan baku sudah digunakan pada bisnis ini.",
    )
}

pub fn menu_not_found() -> AppError {
    AppError::not_found("MENU_NOT_FOUND", "Menu tidak ditemukan.")
}

pub fn menu_delete_conflict() -> AppError {
    AppError::conflict(
        "MENU_REFERENCED",
        "Menu tidak dapat dihapus karena masih direferensikan data lain.",
    )
}

pub fn invalid_master_data(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_MASTER_DATA", message)
}

pub fn from_calc_error(err: CalcError) -> AppError {
    AppError::bad_request("INVALID_MASTER_DATA", err.to_string())
}
