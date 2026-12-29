use crate::shared::error::AppError;

pub fn document_not_found() -> AppError {
    AppError::not_found("DOCUMENT_NOT_FOUND", "Dokumen tidak ditemukan.")
}

pub fn retry_not_allowed(message: impl Into<String>) -> AppError {
    AppError::conflict("RETRY_NOT_ALLOWED", message)
}

pub fn invalid_upload(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_UPLOAD", message)
}

pub fn invalid_csv_format(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_CSV_FORMAT", message)
}

pub fn file_too_large(max_mb: usize) -> AppError {
    AppError::payload_too_large(
        "FILE_TOO_LARGE",
        format!("Ukuran file melebihi batas maksimum {max_mb} MB."),
    )
}
