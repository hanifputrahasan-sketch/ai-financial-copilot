mod features;
mod shared;
mod state;

use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, HeaderName, HeaderValue},
    middleware::{self, Next},
    response::Response,
    routing::get,
    Json, Router,
};
use serde_json::json;
use std::net::SocketAddr;
use tower_http::{cors::CorsLayer, trace::TraceLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use shared::{
    auth::JwtVerifier,
    config::Config,
    db,
    error::{new_request_id, AppError, REQUEST_ID},
    events::EventBus,
    llm_client::LlmClient,
    storage::StorageClient,
};
use state::AppState;

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,ai_financial_copilot_backend=debug".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = match Config::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            tracing::error!(error = %err, "configuration error");
            std::process::exit(1);
        }
    };

    let pool = match db::create_pool(&config.database_url).await {
        Ok(p) => p,
        Err(err) => {
            tracing::error!(error = %err, "failed to connect to PostgreSQL");
            std::process::exit(1);
        }
    };

    let state = AppState {
        db: pool,
        jwt_verifier: JwtVerifier::new(config.supabase.clone()),
        events: EventBus::default(),
        llm: LlmClient::new(config.llm.clone()),
        storage: StorageClient::new(&config.supabase),
        config: config.clone(),
    };

    let cors = build_cors_layer(&config.cors_allowed_origins);
    let max_upload_bytes = config.max_upload_bytes();

    // Spawn background margin_analyst_agent listening strictly for post-COMMIT alert events.
    tokio::spawn(features::margin_copilot::analyst_agent::run_listener(
        state.db.clone(),
        state.llm.clone(),
        state.events.clone(),
    ));

    let api_router = Router::new()
        .merge(features::auth::router())
        .merge(features::master_data::router())
        .merge(features::intake::router())
        .merge(features::review::router())
        .merge(features::ledger::router())
        .merge(features::margin_copilot::router())
        .merge(features::copilot_chat::router())
        .merge(features::audit::router())
        .merge(shared::events::router());

    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/ready", get(ready_handler))
        .nest("/api", api_router)
        .fallback(not_found_handler)
        .layer(DefaultBodyLimit::max(max_upload_bytes))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(middleware::from_fn(request_id_middleware))
        .with_state(state);

    let addr: SocketAddr = match format!("{}:{}", config.app_host, config.app_port).parse() {
        Ok(a) => a,
        Err(err) => {
            tracing::error!(error = %err, "invalid APP_HOST / APP_PORT");
            std::process::exit(1);
        }
    };

    tracing::info!(%addr, "starting backend server");
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(error = %err, %addr, "failed to bind TCP listener");
            std::process::exit(1);
        }
    };

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        tracing::error!(error = %err, "server error");
        std::process::exit(1);
    }
}

async fn health_handler() -> Json<serde_json::Value> {
    Json(json!({ "status": "ok" }))
}

async fn ready_handler(State(state): State<AppState>) -> Result<Json<serde_json::Value>, AppError> {
    db::ping(&state.db).await.map_err(|err| {
        tracing::error!(error = %err, "readiness database ping failed");
        AppError::service_unavailable("DATABASE_UNAVAILABLE", "Basis data belum siap.")
    })?;
    Ok(Json(json!({ "status": "ready" })))
}

async fn not_found_handler() -> AppError {
    AppError::not_found("ROUTE_NOT_FOUND", "Endpoint tidak ditemukan.")
}

async fn request_id_middleware(req: Request, next: Next) -> Response {
    let header_name = HeaderName::from_static("x-request-id");
    let request_id = req
        .headers()
        .get(&header_name)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 128 && s.is_ascii())
        .map(str::to_string)
        .unwrap_or_else(new_request_id);

    let mut response = REQUEST_ID
        .scope(request_id.clone(), next.run(req))
        .await;

    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert(header_name, value);
    }
    response
}

fn build_cors_layer(origins: &[String]) -> CorsLayer {
    if origins.is_empty() {
        return CorsLayer::new();
    }

    let allowed = origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect::<Vec<_>>();

    if allowed.is_empty() {
        return CorsLayer::new();
    }

    CorsLayer::new()
        .allow_origin(allowed)
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PATCH,
            axum::http::Method::PUT,
            axum::http::Method::DELETE,
            axum::http::Method::OPTIONS,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::ACCEPT])
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("failed to install Ctrl+C handler");
    };

    ctrl_c.await;
    tracing::info!("shutdown signal received");
}
