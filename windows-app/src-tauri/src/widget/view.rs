//! What the widget shows. Pure data and rules, no Tauri types, so it is unit-tested without a window.
//! The shapes mirror the answer of the database function `win_widget_summary` (migration 1701).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Closing {
    /// The closed business day, `YYYY-MM-DD` (Karachi).
    pub date: String,
    pub total: f64,
    /// Total minus the computer's figure, rounded by the database.
    pub diff: Option<f64>,
    pub customers: Option<i64>,
}

/// The Owner's latest submitted closing (migration 1702): the four figures of the Home card "Latest closing summary".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClosingOps {
    pub date: String,
    pub day_no: Option<i64>,
    /// `night`, `morning`, `evening` or `handover`.
    pub kind: Option<String>,
    pub seq: Option<i64>,
    /// `final` or `shift`.
    pub mode: Option<String>,
    pub carried_cc: f64,
    pub deposits: f64,
    pub book_bills: f64,
    pub manual_returns: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Lifetime {
    pub total: f64,
    pub months: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Month {
    /// First day of the month, `YYYY-MM-DD`.
    pub month: String,
    pub total: f64,
    pub days: i64,
    /// `None` when no target is set for the month.
    pub target: Option<f64>,
    /// Added by migration 1702; absent from an older server answer.
    #[serde(default)]
    pub days_in_month: Option<i64>,
    /// The last day of the month with sales (the Sales dashboard's "20 of 31 days").
    #[serde(default)]
    pub elapsed: Option<i64>,
    /// Daily average x days in the month; `None` before the first sale of the month.
    #[serde(default)]
    pub forecast: Option<f64>,
    #[serde(default)]
    pub left_days: Option<i64>,
    /// What each remaining day must sell to reach the target; `None` with no target or no days left.
    #[serde(default)]
    pub need_per_day: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Summary {
    pub as_of: String,
    pub closing: Option<Closing>,
    /// `None` when there is no submitted closing, or the person does not hold the Closing right.
    #[serde(default)]
    pub closing_ops: Option<ClosingOps>,
    pub lifetime: Lifetime,
    pub month: Month,
}

/// What the widget page receives after every command.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct View {
    pub paired: bool,
    pub label: Option<String>,
    pub summary: Option<Summary>,
    /// True when `summary` is the last good answer and the latest refresh failed.
    pub stale: bool,
    /// A plain sentence for the person, never a technical message.
    pub error: Option<String>,
}

impl View {
    pub fn unpaired(error: Option<&str>) -> Self {
        View { paired: false, label: None, summary: None, stale: false, error: error.map(str::to_owned) }
    }
    pub fn fresh(label: &str, summary: Summary) -> Self {
        View { paired: true, label: Some(label.to_owned()), summary: Some(summary), stale: false, error: None }
    }
    pub fn offline(label: &str, last_good: Option<Summary>) -> Self {
        View {
            paired: true,
            label: Some(label.to_owned()),
            summary: last_good,
            stale: true,
            error: Some("Cannot reach the server. Showing the last figures.".to_owned()),
        }
    }
}

/// A pairing code as the owner reads it out: "ab12 cd34 ef56" and "AB12-CD34-EF56" are the same. The server cleans it again; this only
/// stops obviously wrong input (wrong length, other characters) from being sent at all.
pub fn clean_code(raw: &str) -> Option<String> {
    let code: String = raw.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_uppercase();
    (code.len() == 12 && code.chars().all(|c| c.is_ascii_hexdigit())).then_some(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ANSWER: &str = r#"{
      "as_of": "2026-12-20T18:00:00+00:00",
      "closing": {"date": "2026-12-19", "total": 1000.00, "diff": 100, "customers": 10},
      "lifetime": {"total": 6500.00, "months": 3},
      "month": {"month": "2026-12-01", "total": 1500.50, "days": 2, "target": 20000.00}
    }"#;

    #[test]
    fn reads_the_database_answer() {
        let s: Summary = serde_json::from_str(ANSWER).unwrap();
        assert_eq!(s.closing.as_ref().unwrap().total, 1000.0);
        assert_eq!(s.closing.as_ref().unwrap().diff, Some(100.0));
        assert_eq!(s.lifetime.months, 3);
        assert_eq!(s.month.target, Some(20000.0));
        assert_eq!(s.month.total, 1500.5);
    }

    #[test]
    fn reads_the_closing_figures_and_the_forecast_and_still_reads_an_older_answer() {
        let new: Summary = serde_json::from_str(
            r#"{"as_of":"x","closing":null,
            "closing_ops":{"date":"2026-12-21","day_no":2,"kind":"morning","seq":20,"mode":"final","carried_cc":9659,"deposits":30000,"book_bills":32366,"manual_returns":12123},
            "lifetime":{"total":1,"months":1},
            "month":{"month":"2026-12-01","total":11813678,"days":20,"target":16700000,"days_in_month":31,"elapsed":20,"forecast":18311201.5,"left_days":11,"need_per_day":444211.1}}"#,
        )
        .unwrap();
        let c = new.closing_ops.unwrap();
        assert_eq!((c.carried_cc, c.deposits, c.book_bills, c.manual_returns), (9659.0, 30000.0, 32366.0, 12123.0));
        assert_eq!((new.month.elapsed, new.month.left_days), (Some(20), Some(11)));
        assert_eq!(new.month.need_per_day, Some(444211.1));
        let old: Summary = serde_json::from_str(ANSWER).unwrap();
        assert!(old.closing_ops.is_none() && old.month.forecast.is_none() && old.month.need_per_day.is_none());
    }

    #[test]
    fn copes_with_no_closed_day_no_target_and_no_customers() {
        let s: Summary = serde_json::from_str(
            r#"{"as_of":"x","closing":null,"lifetime":{"total":0,"months":0},"month":{"month":"2026-12-01","total":0,"days":0,"target":null}}"#,
        )
        .unwrap();
        assert!(s.closing.is_none());
        assert!(s.month.target.is_none());
        let c: Closing = serde_json::from_str(r#"{"date":"2026-12-19","total":5,"diff":null}"#).unwrap();
        assert_eq!((c.diff, c.customers), (None, None));
    }

    #[test]
    fn views_say_plainly_what_happened() {
        let s: Summary = serde_json::from_str(ANSWER).unwrap();
        let fresh = View::fresh("Counter PC", s.clone());
        assert!(fresh.paired && !fresh.stale && fresh.error.is_none());
        let off = View::offline("Counter PC", Some(s));
        assert!(off.paired && off.stale && off.summary.is_some());
        assert!(off.error.unwrap().starts_with("Cannot reach the server"));
        let gone = View::unpaired(Some("Pair this PC again."));
        assert!(!gone.paired && gone.summary.is_none() && gone.error.is_some());
    }

    #[test]
    fn codes_are_cleaned_and_checked() {
        assert_eq!(clean_code(" ab12-cd34-ef56 ").as_deref(), Some("AB12CD34EF56"));
        assert_eq!(clean_code("ab12 cd34 ef56").as_deref(), Some("AB12CD34EF56"));
        assert_eq!(clean_code("AB12CD34EF5"), None);
        assert_eq!(clean_code("AB12CD34EF56A"), None);
        assert_eq!(clean_code("ZZZZ-ZZZZ-ZZZZ"), None);
        assert_eq!(clean_code(""), None);
    }
}
