use crate::shared::error::AppError;

pub fn invalid_chat_input(message: impl Into<String>) -> AppError {
    AppError::bad_request("INVALID_CHAT_INPUT", message)
}
