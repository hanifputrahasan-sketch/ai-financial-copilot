use chrono::NaiveDate;
use csv::{ReaderBuilder, StringRecord, Trim};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, str::FromStr};
use thiserror::Error;

const REQUIRED_COLUMNS: &[&str] = &["tx_date", "category", "total_amount"];

#[derive(Debug, Error, PartialEq, Eq)]
pub enum CsvParseError {
    #[error("CSV input is empty or missing header row")]
    EmptyInput,
    #[error("duplicate CSV header column: '{0}'")]
    DuplicateHeader(String),
    #[error("missing required CSV columns: {0:?}")]
    MissingRequiredColumns(Vec<String>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedCsvRow {
    /// 1-indexed row number inside the CSV file (header = row 1, first data row = row 2).
    pub row_number: usize,
    pub tx_date: NaiveDate,
    pub category: String,
    /// Signed cashflow amount (`+` income, `-` expense). Non-zero.
    pub total_amount: Decimal,
    pub qty: Option<Decimal>,
    pub unit_price: Option<Decimal>,
    pub ingredient_code: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CsvRowError {
    pub row_number: usize,
    pub reason: String,
    pub raw_values: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CsvParseResult {
    pub rows: Vec<ParsedCsvRow>,
    pub errors: Vec<CsvRowError>,
}

impl CsvParseResult {
    pub fn is_clean(&self) -> bool {
        self.errors.is_empty()
    }
}

/// Deterministic CSV parser for `csv_mutation` intake (no LLM involvement).
///
/// Expected columns (case-insensitive, trimmed):
/// - Required: `tx_date` (`YYYY-MM-DD`), `category`, `total_amount` (signed non-zero Decimal)
/// - Optional: `qty` (`Decimal > 0`), `unit_price` (`Decimal >= 0`), `ingredient_code`, `description`
pub fn parse_mutation_csv(bytes: &[u8]) -> Result<CsvParseResult, CsvParseError> {
    let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if stripped.iter().all(|b| b.is_ascii_whitespace()) {
        return Err(CsvParseError::EmptyInput);
    }

    let mut reader = ReaderBuilder::new()
        .has_headers(true)
        .flexible(false)
        .trim(Trim::All)
        .from_reader(stripped);

    let headers = reader.headers().map_err(|_| CsvParseError::EmptyInput)?;
    if headers.is_empty() {
        return Err(CsvParseError::EmptyInput);
    }

    let mut col_map = HashMap::new();
    for (idx, name) in headers.iter().enumerate() {
        let normalized = name
            .trim_start_matches('\u{feff}')
            .trim()
            .to_ascii_lowercase();
        if col_map.insert(normalized.clone(), idx).is_some() {
            return Err(CsvParseError::DuplicateHeader(normalized));
        }
    }

    let missing: Vec<String> = REQUIRED_COLUMNS
        .iter()
        .filter(|col| !col_map.contains_key(**col))
        .map(|col| (*col).to_string())
        .collect();
    if !missing.is_empty() {
        return Err(CsvParseError::MissingRequiredColumns(missing));
    }

    let mut rows = Vec::new();
    let mut errors = Vec::new();

    for (data_idx, record_result) in reader.records().enumerate() {
        let row_number = data_idx + 2; // Header is row 1.
        match record_result {
            Err(err) => {
                errors.push(CsvRowError {
                    row_number,
                    reason: format!("malformed CSV record: {err}"),
                    raw_values: Vec::new(),
                });
            }
            Ok(record) => {
                if record.iter().all(|f| f.trim().is_empty()) {
                    continue;
                }
                match parse_row(row_number, &record, &col_map) {
                    Ok(row) => rows.push(row),
                    Err(reason) => errors.push(CsvRowError {
                        row_number,
                        reason,
                        raw_values: record.iter().map(str::to_string).collect(),
                    }),
                }
            }
        }
    }

    Ok(CsvParseResult { rows, errors })
}

fn parse_row(
    row_number: usize,
    record: &StringRecord,
    col_map: &HashMap<String, usize>,
) -> Result<ParsedCsvRow, String> {
    let get_opt = |col: &str| -> Option<&str> {
        col_map
            .get(col)
            .and_then(|idx| record.get(*idx))
            .map(str::trim)
            .filter(|v| !v.is_empty())
    };

    let raw_date = get_opt("tx_date").ok_or_else(|| "missing required 'tx_date'".to_string())?;
    let tx_date = NaiveDate::parse_from_str(raw_date, "%Y-%m-%d")
        .map_err(|_| format!("invalid 'tx_date' '{raw_date}', expected YYYY-MM-DD"))?;

    let category = get_opt("category")
        .ok_or_else(|| "missing required 'category'".to_string())?
        .to_string();

    let raw_total =
        get_opt("total_amount").ok_or_else(|| "missing required 'total_amount'".to_string())?;
    let total_amount = parse_strict_decimal("total_amount", raw_total)?;
    if total_amount.is_zero() {
        return Err("'total_amount' must be non-zero (+ income, - expense)".to_string());
    }

    let qty = match get_opt("qty") {
        Some(raw) => {
            let parsed = parse_strict_decimal("qty", raw)?;
            if parsed <= Decimal::ZERO {
                return Err(format!("'qty' must be greater than zero, got '{raw}'"));
            }
            Some(parsed)
        }
        None => None,
    };

    let unit_price = match get_opt("unit_price") {
        Some(raw) => {
            let parsed = parse_strict_decimal("unit_price", raw)?;
            if parsed < Decimal::ZERO {
                return Err(format!("'unit_price' must not be negative, got '{raw}'"));
            }
            Some(parsed)
        }
        None => None,
    };

    Ok(ParsedCsvRow {
        row_number,
        tx_date,
        category,
        total_amount,
        qty,
        unit_price,
        ingredient_code: get_opt("ingredient_code").map(str::to_string),
        description: get_opt("description").map(str::to_string),
    })
}

fn parse_strict_decimal(field: &str, raw: &str) -> Result<Decimal, String> {
    if raw.contains('_') {
        return Err(format!("invalid decimal for '{field}': '{raw}'"));
    }
    Decimal::from_str(raw).map_err(|_| format!("invalid decimal for '{field}': '{raw}'"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap()
    }

    #[test]
    fn parses_valid_csv_including_utf8_bom_and_optional_columns() {
        let data = "\u{feff}TX_DATE, Category , total_amount , qty , unit_price , ingredient_code , description\n\
                    2026-12-29,QRIS,+150000.00,,,,Settlement pagi\n\
                    2026-12-29,Bahan baku,-210000.00,5.000,42000.0000,AYM-01,Beli ayam\n";

        let result = parse_mutation_csv(data.as_bytes()).unwrap();
        assert!(result.is_clean());
        assert_eq!(result.rows.len(), 2);

        assert_eq!(result.rows[0].row_number, 2);
        assert_eq!(result.rows[0].category, "QRIS");
        assert_eq!(result.rows[0].total_amount, dec("150000.00"));
        assert_eq!(result.rows[0].qty, None);

        assert_eq!(result.rows[1].row_number, 3);
        assert_eq!(result.rows[1].total_amount, dec("-210000.00"));
        assert_eq!(result.rows[1].qty, Some(dec("5.000")));
        assert_eq!(result.rows[1].unit_price, Some(dec("42000.0000")));
        assert_eq!(result.rows[1].ingredient_code.as_deref(), Some("AYM-01"));
    }

    #[test]
    fn rejects_empty_missing_required_and_duplicate_headers() {
        assert_eq!(parse_mutation_csv(b"").unwrap_err(), CsvParseError::EmptyInput);
        assert_eq!(
            parse_mutation_csv(b"   \n\t ").unwrap_err(),
            CsvParseError::EmptyInput
        );

        let missing = parse_mutation_csv(b"tx_date,total_amount\n2026-12-29,1000\n").unwrap_err();
        assert_eq!(
            missing,
            CsvParseError::MissingRequiredColumns(vec!["category".to_string()])
        );

        let dup =
            parse_mutation_csv(b"tx_date,category,Category,total_amount\n").unwrap_err();
        assert_eq!(dup, CsvParseError::DuplicateHeader("category".to_string()));
    }

    #[test]
    fn reports_invalid_rows_explicitly_without_panicking() {
        let data = "tx_date,category,total_amount,qty,unit_price\n\
                    2026-12-29,QRIS,100000.00,,\n\
                    29-12-2026,QRIS,100000.00,,\n\
                    2026-12-29,Bahan baku,not_a_number,,\n\
                    2026-12-29,Bahan baku,0,,\n\
                    2026-12-29,Bahan baku,-50000,-2,25000\n\
                    2026-12-29,Bahan baku,-50000,2,-100\n\
                    2026-12-29,Bahan baku,-50000,1\n";

        let result = parse_mutation_csv(data.as_bytes()).unwrap();
        assert!(!result.is_clean());
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.errors.len(), 6);

        let error_rows: Vec<usize> = result.errors.iter().map(|e| e.row_number).collect();
        assert_eq!(error_rows, vec![3, 4, 5, 6, 7, 8]);
    }
}
