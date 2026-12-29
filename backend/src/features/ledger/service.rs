use chrono::{Duration, NaiveDate};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{
    features::{
        ledger::{
            dto::{
                DashboardSummaryResponse, LedgerEntryDto, LedgerQuery, PnlComparisonDto, PnlQuery,
                PnlReportResponse,
            },
            error, repository,
        },
        margin_copilot::calculator::{
            calculate_cash_pnl, calculate_ending_cash_balance, calculate_period_change,
            CashPnlInput,
        },
        master_data::compute_menu_hpp_summaries,
        review::rules::BusinessRuleSettings,
    },
    shared::error::AppError,
};

pub fn compute_previous_period(from: NaiveDate, to: NaiveDate) -> Result<(NaiveDate, NaiveDate), AppError> {
    if from > to {
        return Err(error::invalid_date_range(
            "Parameter 'from' tidak boleh lebih besar dari 'to'.",
        ));
    }
    let span_days = (to - from).num_days() + 1;
    let prev_to = from - Duration::days(1);
    let prev_from = prev_to - Duration::days(span_days - 1);
    Ok((prev_from, prev_to))
}

pub async fn list_entries(
    pool: &PgPool,
    business_id: Uuid,
    query: LedgerQuery,
) -> Result<Vec<LedgerEntryDto>, AppError> {
    if let (Some(f), Some(t)) = (query.from, query.to) {
        if f > t {
            return Err(error::invalid_date_range(
                "Parameter 'from' tidak boleh lebih besar dari 'to'.",
            ));
        }
    }
    let category = query
        .category
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let limit = query.limit.unwrap_or(100).clamp(1, 500);
    Ok(
        repository::list_ledger_entries(pool, business_id, query.from, query.to, category, limit)
            .await?,
    )
}

pub async fn get_dashboard_summary(
    pool: &PgPool,
    business_id: Uuid,
) -> Result<DashboardSummaryResponse, AppError> {
    let (opening_balance, raw_settings) =
        repository::fetch_business_balance_and_settings(pool, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();

    let signed_sum = repository::fetch_signed_cash_sum(pool, business_id).await?;
    let ending_cash_balance = calculate_ending_cash_balance(opening_balance, signed_sum);

    let (income, total_outflow, hpp_kas) =
        repository::fetch_cash_pnl_aggregates(pool, business_id, None, None).await?;
    let cash_pnl_all_time = calculate_cash_pnl(&CashPnlInput {
        income,
        total_outflow,
        hpp_kas,
        assume_hpp: settings.assume_hpp,
    })
    .map_err(|err| AppError::internal("PNL_CALC_ERROR", err.to_string()))?;

    let pending_review_count = repository::count_pending_review(pool, business_id).await?;
    let open_margin_alerts_count = repository::count_open_margin_alerts(pool, business_id).await?;
    let menu_hpp_summaries = compute_menu_hpp_summaries(pool, business_id, &settings).await?;

    Ok(DashboardSummaryResponse {
        opening_balance,
        ending_cash_balance,
        cash_pnl_all_time,
        pending_review_count,
        open_margin_alerts_count,
        menu_hpp_summaries,
    })
}

pub async fn get_pnl_report(
    pool: &PgPool,
    business_id: Uuid,
    query: PnlQuery,
) -> Result<PnlReportResponse, AppError> {
    let (prev_from, prev_to) = compute_previous_period(query.from, query.to)?;
    let (_, raw_settings) =
        repository::fetch_business_balance_and_settings(pool, business_id).await?;
    let settings: BusinessRuleSettings = serde_json::from_value(raw_settings).unwrap_or_default();

    let (cur_inc, cur_out, cur_hpp_kas) =
        repository::fetch_cash_pnl_aggregates(pool, business_id, Some(query.from), Some(query.to))
            .await?;
    let current = calculate_cash_pnl(&CashPnlInput {
        income: cur_inc,
        total_outflow: cur_out,
        hpp_kas: cur_hpp_kas,
        assume_hpp: settings.assume_hpp,
    })
    .map_err(|err| AppError::internal("PNL_CALC_ERROR", err.to_string()))?;

    let (prev_inc, prev_out, prev_hpp_kas) =
        repository::fetch_cash_pnl_aggregates(pool, business_id, Some(prev_from), Some(prev_to))
            .await?;
    let previous = calculate_cash_pnl(&CashPnlInput {
        income: prev_inc,
        total_outflow: prev_out,
        hpp_kas: prev_hpp_kas,
        assume_hpp: settings.assume_hpp,
    })
    .map_err(|err| AppError::internal("PNL_CALC_ERROR", err.to_string()))?;

    let comparison = PnlComparisonDto {
        previous_from: prev_from,
        previous_to: prev_to,
        income: calculate_period_change(previous.income, current.income, false),
        total_outflow: calculate_period_change(
            previous.total_outflow,
            current.total_outflow,
            true,
        ),
        hpp_kas: calculate_period_change(
            previous.effective_hpp_kas,
            current.effective_hpp_kas,
            true,
        ),
        opex: calculate_period_change(previous.opex, current.opex, true),
        net_profit: calculate_period_change(previous.net_profit, current.net_profit, false),
    };

    Ok(PnlReportResponse {
        from: query.from,
        to: query.to,
        current,
        previous,
        comparison,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_equal_length_previous_period_and_rejects_inverted_range() {
        let from = NaiveDate::from_ymd_opt(2026, 12, 11).unwrap();
        let to = NaiveDate::from_ymd_opt(2026, 12, 20).unwrap();
        let (prev_from, prev_to) = compute_previous_period(from, to).unwrap();
        assert_eq!(prev_from, NaiveDate::from_ymd_opt(2026, 12, 1).unwrap());
        assert_eq!(prev_to, NaiveDate::from_ymd_opt(2026, 12, 10).unwrap());

        assert!(compute_previous_period(to, from).is_err());
    }
}
