use crate::shared::error::AppError;

pub fn profile_already_exists() -> AppError {
    AppError::conflict(
        "PROFILE_ALREADY_EXISTS",
        "Akun ini sudah terhubung dengan profil bisnis.",
    )
}

pub fn profile_not_found() -> AppError {
    AppError::not_found(
        "PROFILE_NOT_FOUND",
        "Profil pengguna atau bisnis tidak ditemukan.",
    )
}

pub fn invalid_profile_input(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_PROFILE_INPUT", message)
}
