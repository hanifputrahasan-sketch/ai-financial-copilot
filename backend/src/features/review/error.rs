use crate::shared::error::AppError;

pub fn staging_not_found() -> AppError {
    AppError::not_found(
        "STAGING_NOT_FOUND",
        "Transaksi staging tidak ditemukan.",
    )
}

pub fn already_approved() -> AppError {
    AppError::conflict(
        "REVIEW_ALREADY_APPROVED",
        "Transaksi ini sudah disahkan sebelumnya dan tidak dapat diproses ulang.",
    )
}

pub fn already_decided() -> AppError {
    AppError::conflict(
        "REVIEW_ALREADY_DECIDED",
        "Transaksi ini sudah diputuskan sebelumnya.",
    )
}

pub fn invalid_review_input(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_REVIEW_INPUT", message)
}

pub fn ingredient_not_found() -> AppError {
    AppError::not_found(
        "INGREDIENT_NOT_FOUND",
        "Bahan baku untuk transaksi pembelian tidak ditemukan atau sudah dihapus.",
    )
}
