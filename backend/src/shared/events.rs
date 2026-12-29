use axum::{
    extract::State,
    response::sse::{Event, KeepAlive, Sse},
    routing::get,
    Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{
    convert::Infallible,
    pin::Pin,
    task::{Context, Poll},
    time::Duration,
};
use tokio::sync::broadcast;
use tokio_stream::{wrappers::BroadcastStream, Stream};
use uuid::Uuid;

use crate::{shared::auth::AuthContext, state::AppState};

const DEFAULT_CAPACITY: usize = 256;
const KEEP_ALIVE_SECS: u64 = 15;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PipelineEvent {
    pub business_id: Uuid,
    pub event_type: String,
    pub document_id: Option<Uuid>,
    pub pipeline_status: Option<String>,
    pub payload: serde_json::Value,
    pub occurred_at: DateTime<Utc>,
}

impl PipelineEvent {
    pub fn document_status(
        business_id: Uuid,
        document_id: Uuid,
        pipeline_status: impl Into<String>,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            business_id,
            event_type: "document_status".to_string(),
            document_id: Some(document_id),
            pipeline_status: Some(pipeline_status.into()),
            payload,
            occurred_at: Utc::now(),
        }
    }

    pub fn domain_event(
        business_id: Uuid,
        event_type: impl Into<String>,
        document_id: Option<Uuid>,
        pipeline_status: Option<String>,
        payload: serde_json::Value,
    ) -> Self {
        Self {
            business_id,
            event_type: event_type.into(),
            document_id,
            pipeline_status,
            payload,
            occurred_at: Utc::now(),
        }
    }
}

#[derive(Clone)]
pub struct EventBus {
    sender: broadcast::Sender<PipelineEvent>,
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new(DEFAULT_CAPACITY)
    }
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (sender, _) = broadcast::channel(capacity);
        Self { sender }
    }

    pub fn publish(&self, event: PipelineEvent) {
        // Ignore SendError when there are no active SSE subscribers.
        let _ = self.sender.send(event);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<PipelineEvent> {
        self.sender.subscribe()
    }
}

/// Strictly ensures no cross-tenant event leaks over SSE.
pub fn event_matches_tenant(event: &PipelineEvent, authenticated_business_id: Uuid) -> bool {
    event.business_id == authenticated_business_id
}

pub struct TenantEventStream {
    inner: BroadcastStream<PipelineEvent>,
    business_id: Uuid,
}

impl TenantEventStream {
    pub fn new(rx: broadcast::Receiver<PipelineEvent>, business_id: Uuid) -> Self {
        Self {
            inner: BroadcastStream::new(rx),
            business_id,
        }
    }
}

impl Stream for TenantEventStream {
    type Item = Result<Event, Infallible>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        loop {
            match Pin::new(&mut self.inner).poll_next(cx) {
                Poll::Ready(Some(Ok(event))) => {
                    if !event_matches_tenant(&event, self.business_id) {
                        continue;
                    }
                    let data = serde_json::to_string(&event).unwrap_or_else(|_| "{}".to_string());
                    let sse_event = Event::default().event(event.event_type).data(data);
                    return Poll::Ready(Some(Ok(sse_event)));
                }
                Poll::Ready(Some(Err(_lagged))) => {
                    tracing::warn!(business_id = %self.business_id, "SSE subscriber lagged behind EventBus");
                    continue;
                }
                Poll::Ready(None) => return Poll::Ready(None),
                Poll::Pending => return Poll::Pending,
            }
        }
    }
}

pub fn router() -> Router<AppState> {
    Router::new().route("/events/stream", get(events_stream_handler))
}

/// Authenticated SSE endpoint. Frontend should connect using `fetch` streaming
/// with `Authorization: Bearer <jwt>` (never put JWT tokens in query strings).
async fn events_stream_handler(
    State(state): State<AppState>,
    auth: AuthContext,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let stream = TenantEventStream::new(state.events.subscribe(), auth.business_id);
    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(KEEP_ALIVE_SECS))
            .text("keep-alive"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_stream::StreamExt;

    #[tokio::test]
    async fn delivers_published_event_only_to_matching_tenant() {
        let bus = EventBus::default();
        let biz_a = Uuid::new_v4();
        let biz_b = Uuid::new_v4();
        let doc_a = Uuid::new_v4();
        let doc_b = Uuid::new_v4();

        let mut stream_a = TenantEventStream::new(bus.subscribe(), biz_a);

        // Publish event for tenant B first, then tenant A.
        let ev_b = PipelineEvent::document_status(biz_b, doc_b, "UPLOADED", serde_json::json!({}));
        let ev_a = PipelineEvent::document_status(biz_a, doc_a, "PENDING_REVIEW", serde_json::json!({}));
        assert!(!event_matches_tenant(&ev_b, biz_a));
        assert!(event_matches_tenant(&ev_a, biz_a));

        bus.publish(ev_b);
        bus.publish(ev_a);

        let received = stream_a.next().await.unwrap().unwrap();
        let formatted = format!("{received:?}");
        assert!(formatted.contains(&doc_a.to_string()));
        assert!(!formatted.contains(&doc_b.to_string()));
    }
}
