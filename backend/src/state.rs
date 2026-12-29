use sqlx::PgPool;

use crate::shared::{
    auth::{AuthState, JwtVerifier},
    config::Config,
    events::EventBus,
    llm_client::LlmClient,
    storage::StorageClient,
};

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub jwt_verifier: JwtVerifier,
    pub events: EventBus,
    #[allow(dead_code)]
    pub llm: LlmClient,
    pub storage: StorageClient,
    pub config: Config,
}

impl AuthState for AppState {
    fn jwt_verifier(&self) -> &JwtVerifier {
        &self.jwt_verifier
    }

    fn db(&self) -> &PgPool {
        &self.db
    }
}
