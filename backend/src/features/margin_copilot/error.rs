use crate::shared::error::AppError;

pub fn alert_not_found() -> AppError {
    AppError::not_found("MARGIN_ALERT_NOT_FOUND", "Peringatan margin tidak ditemukan.")
}

pub fn proposal_not_found() -> AppError {
    AppError::not_found("PROPOSAL_NOT_FOUND", "Usulan strategi tidak ditemukan.")
}

pub fn alert_already_closed() -> AppError {
    AppError::conflict(
        "ALERT_ALREADY_CLOSED",
        "Peringatan margin ini sudah diselesaikan atau diabaikan.",
    )
}

pub fn proposal_already_decided() -> AppError {
    AppError::conflict(
        "PROPOSAL_ALREADY_DECIDED",
        "Usulan strategi ini sudah diputuskan sebelumnya.",
    )
}

pub fn invalid_copilot_input(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_COPILOT_INPUT", message)
}
