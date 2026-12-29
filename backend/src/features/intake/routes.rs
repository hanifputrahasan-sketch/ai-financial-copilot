use axum::{
    extract::{Multipart, Path, Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use uuid::Uuid;

use crate::{
    features::intake::{
        dto::{DocumentDto, DocumentListQuery, UploadDocumentResponse},
        error, service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/documents", get(list_documents_handler))
        .route("/documents/{id}", get(get_document_handler))
        .route("/documents/upload", post(upload_document_handler))
        .route("/documents/{id}/retry", post(retry_document_handler))
}

async fn list_documents_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Query(query): Query<DocumentListQuery>,
) -> Result<Json<Vec<DocumentDto>>, AppError> {
    Ok(Json(
        service::list_documents(&state.db, auth.business_id, query).await?,
    ))
}

async fn get_document_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<DocumentDto>, AppError> {
    Ok(Json(
        service::get_document(&state.db, auth.business_id, id).await?,
    ))
}

async fn upload_document_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    mut multipart: Multipart,
) -> Result<(StatusCode, Json<UploadDocumentResponse>), AppError> {
    let mut explicit_source_type: Option<String> = None;
    let mut file_name: Option<String> = None;
    let mut content_type: Option<String> = None;
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| error::invalid_upload("Payload multipart/form-data tidak valid."))?
    {
        match field.name() {
            Some("source_type") => {
                let text = field
                    .text()
                    .await
                    .map_err(|_| error::invalid_upload("Field source_type tidak dapat dibaca."))?;
                explicit_source_type = Some(text);
            }
            Some("file") => {
                file_name = field.file_name().map(str::to_string);
                content_type = field.content_type().map(str::to_string);
                let data = field
                    .bytes()
                    .await
                    .map_err(|_| error::invalid_upload("Isi file tidak dapat dibaca."))?;
                file_bytes = Some(data.to_vec());
            }
            _ => {}
        }
    }

    let bytes = file_bytes.ok_or_else(|| error::invalid_upload("Field 'file' wajib disertakan."))?;
    let source_type = service::infer_source_type(
        explicit_source_type.as_deref(),
        file_name.as_deref(),
        content_type.as_deref(),
    )?;

    let response = service::upload_document(
        &state.db,
        &state.storage,
        &state.llm,
        &state.events,
        auth.business_id,
        &source_type,
        file_name.as_deref(),
        content_type.as_deref(),
        bytes,
        state.config.max_upload_bytes(),
        state.config.max_upload_mb,
    )
    .await?;

    Ok((StatusCode::ACCEPTED, Json(response)))
}

async fn retry_document_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<(StatusCode, Json<UploadDocumentResponse>), AppError> {
    let response = service::retry_document_extraction(
        &state.db,
        &state.storage,
        &state.llm,
        &state.events,
        auth.business_id,
        id,
    )
    .await?;

    Ok((StatusCode::ACCEPTED, Json(response)))
}
