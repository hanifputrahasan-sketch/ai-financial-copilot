use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::{get, put},
    Json, Router,
};
use uuid::Uuid;

use crate::{
    features::master_data::{
        dto::{
            CreateIngredientRequest, CreateMenuItemRequest, IngredientDto, MenuDetailDto,
            MenuHppSummaryDto, MenuItemDto, ReplaceRecipeRequest, UpdateIngredientRequest,
            UpdateMenuItemRequest,
        },
        service,
    },
    shared::{auth::AuthContext, error::AppError},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/ingredients",
            get(list_ingredients_handler).post(create_ingredient_handler),
        )
        .route(
            "/ingredients/{id}",
            get(get_ingredient_handler)
                .patch(update_ingredient_handler)
                .delete(delete_ingredient_handler),
        )
        .route(
            "/menus",
            get(list_menus_handler).post(create_menu_handler),
        )
        .route(
            "/menus/{id}",
            get(get_menu_handler)
                .patch(update_menu_handler)
                .delete(delete_menu_handler),
        )
        .route("/menus/{id}/recipes", put(replace_recipe_handler))
}

async fn list_ingredients_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<IngredientDto>>, AppError> {
    Ok(Json(
        service::list_ingredients(&state.db, auth.business_id).await?,
    ))
}

async fn get_ingredient_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<IngredientDto>, AppError> {
    Ok(Json(
        service::get_ingredient(&state.db, auth.business_id, id).await?,
    ))
}

async fn create_ingredient_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<CreateIngredientRequest>,
) -> Result<(StatusCode, Json<IngredientDto>), AppError> {
    let created = service::create_ingredient(&state.db, auth.business_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn update_ingredient_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateIngredientRequest>,
) -> Result<Json<IngredientDto>, AppError> {
    Ok(Json(
        service::update_ingredient(&state.db, auth.business_id, id, req).await?,
    ))
}

async fn delete_ingredient_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<IngredientDto>, AppError> {
    Ok(Json(
        service::soft_delete_ingredient(&state.db, auth.business_id, id).await?,
    ))
}

async fn list_menus_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Result<Json<Vec<MenuHppSummaryDto>>, AppError> {
    Ok(Json(service::list_menus(&state.db, auth.business_id).await?))
}

async fn get_menu_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<MenuDetailDto>, AppError> {
    Ok(Json(
        service::get_menu_detail(&state.db, auth.business_id, id).await?,
    ))
}

async fn create_menu_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Json(req): Json<CreateMenuItemRequest>,
) -> Result<(StatusCode, Json<MenuItemDto>), AppError> {
    let created = service::create_menu(&state.db, auth.business_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn update_menu_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateMenuItemRequest>,
) -> Result<Json<MenuItemDto>, AppError> {
    Ok(Json(
        service::update_menu(&state.db, auth.business_id, id, req).await?,
    ))
}

async fn delete_menu_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
) -> Result<Json<MenuItemDto>, AppError> {
    Ok(Json(
        service::delete_menu(&state.db, auth.business_id, id).await?,
    ))
}

async fn replace_recipe_handler(
    State(state): State<AppState>,
    auth: AuthContext,
    Path(id): Path<Uuid>,
    Json(req): Json<ReplaceRecipeRequest>,
) -> Result<Json<MenuDetailDto>, AppError> {
    Ok(Json(
        service::replace_recipe(&state.db, auth.business_id, id, req).await?,
    ))
}
