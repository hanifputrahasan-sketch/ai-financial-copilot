use chrono::{DateTime, NaiveDate, Utc};
use std::{
    collections::{HashMap, VecDeque},
    sync::Mutex,
};
use uuid::Uuid;

use crate::shared::error::AppError;

const RATE_WINDOW_SECS: i64 = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LlmQuotaLimits {
    pub rate_limit_per_minute: u32,
    pub daily_quota_per_business: u32,
    /// `0` disables the global daily cap.
    pub global_daily_quota: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QuotaLimitKind {
    BusinessPerMinute,
    BusinessDaily,
    GlobalDaily,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuotaExceeded {
    pub kind: QuotaLimitKind,
    pub limit: u32,
    pub used: u32,
    pub retry_after_secs: u64,
}

impl QuotaExceeded {
    pub fn into_app_error(self) -> AppError {
        let (code, message) = match self.kind {
            QuotaLimitKind::GlobalDaily => (
                "LLM_GLOBAL_QUOTA_EXCEEDED",
                "Kuota harian global layanan AI telah habis. Silakan coba lagi besok (UTC)."
                    .to_string(),
            ),
            QuotaLimitKind::BusinessDaily => (
                "LLM_DAILY_QUOTA_EXCEEDED",
                format!(
                    "Kuota harian penggunaan AI bisnis Anda ({} permintaan/hari) telah habis. Silakan coba lagi besok (UTC).",
                    self.limit
                ),
            ),
            QuotaLimitKind::BusinessPerMinute => (
                "LLM_RATE_LIMIT_EXCEEDED",
                format!(
                    "Terlalu banyak permintaan AI (maksimal {} permintaan/menit). Silakan coba lagi dalam {} detik.",
                    self.limit, self.retry_after_secs
                ),
            ),
        };
        AppError::too_many_requests(code, message, self.retry_after_secs)
    }
}

/// Represents one reserved LLM quota slot. Can be passed to `release` if a
/// pre-LLM step fails so the caller's quota is not wasted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuotaTicket {
    business_id: Uuid,
    acquired_date: NaiveDate,
    acquired_epoch_secs: i64,
}

#[derive(Debug)]
struct BusinessUsage {
    recent_minute_epoch_secs: VecDeque<i64>,
    daily_date: NaiveDate,
    daily_count: u32,
}

impl BusinessUsage {
    fn new(today: NaiveDate) -> Self {
        Self {
            recent_minute_epoch_secs: VecDeque::new(),
            daily_date: today,
            daily_count: 0,
        }
    }

    fn rollover_and_prune(&mut self, today: NaiveDate, now_secs: i64) {
        if self.daily_date != today {
            self.daily_date = today;
            self.daily_count = 0;
        }
        while let Some(&oldest) = self.recent_minute_epoch_secs.front() {
            if now_secs.saturating_sub(oldest) >= RATE_WINDOW_SECS {
                self.recent_minute_epoch_secs.pop_front();
            } else {
                break;
            }
        }
    }
}

#[derive(Debug)]
struct LimiterState {
    global_date: NaiveDate,
    global_daily_count: u32,
    businesses: HashMap<Uuid, BusinessUsage>,
}

/// Thread-safe in-memory LLM rate limiter and daily quota guard.
/// State resets when the server restarts (intended for single-instance demo/deployment).
pub struct LlmQuotaLimiter {
    limits: LlmQuotaLimits,
    state: Mutex<LimiterState>,
}

impl LlmQuotaLimiter {
    pub fn new(limits: LlmQuotaLimits) -> Self {
        Self::with_initial_date(limits, Utc::now().date_naive())
    }

    fn with_initial_date(limits: LlmQuotaLimits, initial_date: NaiveDate) -> Self {
        Self {
            limits,
            state: Mutex::new(LimiterState {
                global_date: initial_date,
                global_daily_count: 0,
                businesses: HashMap::new(),
            }),
        }
    }

    pub fn try_acquire(&self, business_id: Uuid) -> Result<QuotaTicket, QuotaExceeded> {
        self.try_acquire_at(business_id, Utc::now())
    }

    pub fn try_acquire_at(
        &self,
        business_id: Uuid,
        now: DateTime<Utc>,
    ) -> Result<QuotaTicket, QuotaExceeded> {
        let now_secs = now.timestamp();
        let today = now.date_naive();

        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());

        if state.global_date != today {
            state.global_date = today;
            state.global_daily_count = 0;
            // Drop stale tenant buckets on UTC day rollover to keep memory bounded.
            state.businesses.retain(|_, usage| {
                usage.recent_minute_epoch_secs
                    .back()
                    .is_some_and(|&ts| now_secs.saturating_sub(ts) < RATE_WINDOW_SECS)
            });
        }

        let global_daily_count = state.global_daily_count;
        let biz = state
            .businesses
            .entry(business_id)
            .or_insert_with(|| BusinessUsage::new(today));
        biz.rollover_and_prune(today, now_secs);

        // Check global daily -> business daily -> business per-minute before mutating any counter,
        // so Retry-After reflects the longest binding window.
        if self.limits.global_daily_quota > 0
            && global_daily_count >= self.limits.global_daily_quota
        {
            return Err(QuotaExceeded {
                kind: QuotaLimitKind::GlobalDaily,
                limit: self.limits.global_daily_quota,
                used: global_daily_count,
                retry_after_secs: seconds_until_next_utc_midnight(now),
            });
        }

        if biz.daily_count >= self.limits.daily_quota_per_business {
            return Err(QuotaExceeded {
                kind: QuotaLimitKind::BusinessDaily,
                limit: self.limits.daily_quota_per_business,
                used: biz.daily_count,
                retry_after_secs: seconds_until_next_utc_midnight(now),
            });
        }

        let per_minute_limit = self.limits.rate_limit_per_minute as usize;
        if biz.recent_minute_epoch_secs.len() >= per_minute_limit {
            let oldest = biz.recent_minute_epoch_secs.front().copied().unwrap_or(now_secs);
            let elapsed = now_secs.saturating_sub(oldest);
            let retry_after_secs = RATE_WINDOW_SECS.saturating_sub(elapsed).max(1) as u64;
            return Err(QuotaExceeded {
                kind: QuotaLimitKind::BusinessPerMinute,
                limit: self.limits.rate_limit_per_minute,
                used: biz.recent_minute_epoch_secs.len() as u32,
                retry_after_secs,
            });
        }

        biz.recent_minute_epoch_secs.push_back(now_secs);
        biz.daily_count = biz.daily_count.saturating_add(1);
        state.global_daily_count = state.global_daily_count.saturating_add(1);

        Ok(QuotaTicket {
            business_id,
            acquired_date: today,
            acquired_epoch_secs: now_secs,
        })
    }

    pub fn release(&self, ticket: QuotaTicket) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if state.global_date == ticket.acquired_date {
            state.global_daily_count = state.global_daily_count.saturating_sub(1);
        }
        if let Some(biz) = state.businesses.get_mut(&ticket.business_id) {
            if biz.daily_date == ticket.acquired_date {
                biz.daily_count = biz.daily_count.saturating_sub(1);
            }
            if let Some(pos) = biz
                .recent_minute_epoch_secs
                .iter()
                .rposition(|&ts| ts == ticket.acquired_epoch_secs)
            {
                biz.recent_minute_epoch_secs.remove(pos);
            }
        }
    }
}

fn seconds_until_next_utc_midnight(now: DateTime<Utc>) -> u64 {
    let Some(next_date) = now.date_naive().succ_opt() else {
        return 3600;
    };
    let Some(next_midnight) = next_date.and_hms_opt(0, 0, 0) else {
        return 3600;
    };
    let next_utc = DateTime::<Utc>::from_naive_utc_and_offset(next_midnight, Utc);
    next_utc.timestamp().saturating_sub(now.timestamp()).max(1) as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use chrono::TimeZone;

    fn utc(year: i32, month: u32, day: u32, hour: u32, min: u32, sec: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(year, month, day, hour, min, sec)
            .single()
            .unwrap()
    }

    #[test]
    fn enforces_per_minute_limit_and_resets_after_sliding_window() {
        let biz = Uuid::new_v4();
        let start = utc(2026, 12, 30, 10, 0, 0);
        let limiter = LlmQuotaLimiter::with_initial_date(
            LlmQuotaLimits {
                rate_limit_per_minute: 2,
                daily_quota_per_business: 10,
                global_daily_quota: 20,
            },
            start.date_naive(),
        );

        assert!(limiter.try_acquire_at(biz, start).is_ok());
        assert!(limiter
            .try_acquire_at(biz, start + chrono::Duration::seconds(20))
            .is_ok());

        let err = limiter
            .try_acquire_at(biz, start + chrono::Duration::seconds(30))
            .unwrap_err();
        assert_eq!(err.kind, QuotaLimitKind::BusinessPerMinute);
        assert_eq!(err.retry_after_secs, 30);

        let app_err = err.into_app_error();
        assert_eq!(app_err.status, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(app_err.error_code, "LLM_RATE_LIMIT_EXCEEDED");
        assert_eq!(app_err.retry_after_secs, Some(30));

        // After 60s from the first request, one slot frees up.
        assert!(limiter
            .try_acquire_at(biz, start + chrono::Duration::seconds(60))
            .is_ok());
    }

    #[test]
    fn isolates_business_a_from_business_b_and_resets_at_utc_midnight() {
        let biz_a = Uuid::new_v4();
        let biz_b = Uuid::new_v4();
        let late_day1 = utc(2026, 12, 30, 23, 59, 0);
        let limiter = LlmQuotaLimiter::with_initial_date(
            LlmQuotaLimits {
                rate_limit_per_minute: 10,
                daily_quota_per_business: 2,
                global_daily_quota: 10,
            },
            late_day1.date_naive(),
        );

        assert!(limiter.try_acquire_at(biz_a, late_day1).is_ok());
        assert!(limiter
            .try_acquire_at(biz_a, late_day1 + chrono::Duration::seconds(5))
            .is_ok());

        let err_a = limiter
            .try_acquire_at(biz_a, late_day1 + chrono::Duration::seconds(10))
            .unwrap_err();
        assert_eq!(err_a.kind, QuotaLimitKind::BusinessDaily);
        assert_eq!(err_a.retry_after_secs, 50);

        // Business B is completely unaffected by Business A hitting its daily quota.
        assert!(limiter
            .try_acquire_at(biz_b, late_day1 + chrono::Duration::seconds(10))
            .is_ok());

        // Next UTC day resets daily counters for Business A.
        let day2 = utc(2026, 12, 31, 0, 0, 0);
        assert!(limiter.try_acquire_at(biz_a, day2).is_ok());
    }

    #[test]
    fn enforces_global_daily_quota_and_allows_disabling_with_zero() {
        let biz_a = Uuid::new_v4();
        let biz_b = Uuid::new_v4();
        let now = utc(2026, 12, 30, 12, 0, 0);

        let capped = LlmQuotaLimiter::with_initial_date(
            LlmQuotaLimits {
                rate_limit_per_minute: 10,
                daily_quota_per_business: 10,
                global_daily_quota: 2,
            },
            now.date_naive(),
        );
        assert!(capped.try_acquire_at(biz_a, now).is_ok());
        assert!(capped.try_acquire_at(biz_b, now).is_ok());
        let global_err = capped.try_acquire_at(biz_a, now).unwrap_err();
        assert_eq!(global_err.kind, QuotaLimitKind::GlobalDaily);
        let app_err = global_err.into_app_error();
        assert_eq!(app_err.status, StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(app_err.error_code, "LLM_GLOBAL_QUOTA_EXCEEDED");

        // global_daily_quota = 0 disables only the global cap; per-business limits remain active.
        let uncapped_global = LlmQuotaLimiter::with_initial_date(
            LlmQuotaLimits {
                rate_limit_per_minute: 10,
                daily_quota_per_business: 2,
                global_daily_quota: 0,
            },
            now.date_naive(),
        );
        assert!(uncapped_global.try_acquire_at(biz_a, now).is_ok());
        assert!(uncapped_global.try_acquire_at(biz_a, now).is_ok());
        assert_eq!(
            uncapped_global.try_acquire_at(biz_a, now).unwrap_err().kind,
            QuotaLimitKind::BusinessDaily
        );
        assert!(uncapped_global.try_acquire_at(biz_b, now).is_ok());
        assert!(uncapped_global.try_acquire_at(biz_b, now).is_ok());
    }

    #[test]
    fn releases_reserved_ticket_when_pre_llm_step_fails() {
        let biz = Uuid::new_v4();
        let now = utc(2026, 12, 30, 9, 0, 0);
        let limiter = LlmQuotaLimiter::with_initial_date(
            LlmQuotaLimits {
                rate_limit_per_minute: 1,
                daily_quota_per_business: 1,
                global_daily_quota: 1,
            },
            now.date_naive(),
        );

        let ticket = limiter.try_acquire_at(biz, now).unwrap();
        assert!(limiter.try_acquire_at(biz, now).is_err());

        limiter.release(ticket);
        assert!(limiter.try_acquire_at(biz, now).is_ok());
    }
}
