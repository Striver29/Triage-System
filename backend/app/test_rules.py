"""Unit tests for the Layer 2 zone-escalation floors (the non-negotiable rules).

Run: .venv/bin/python -m backend.app.test_rules
Proves:
  - GREEN (0 violations)  -> only ever LOW or MEDIUM
  - YELLOW (1-3)          -> never below MEDIUM
  - RED (4+)              -> never below HIGH; CRITICAL when content is SEVERE
  - Unmatched establishment is handled (UNKNOWN zone, no crash)
"""

from datetime import date

from . import config
from .rules import triage, _rank

TODAY = date(2026, 6, 12)

ALL_CATEGORIES = list(config.CATEGORY_BASE_SEVERITY.keys())
SEVERE_CATEGORIES = [c for c, s in config.CATEGORY_BASE_SEVERITY.items() if s == config.SEVERE]


def est(violations: int, zone: str, last="2026-01-01"):
    return {"violations": violations, "zone": zone, "last_inspection": last}


def run():
    checks = 0

    # GREEN: 0 violations -> result must be LOW or MEDIUM for EVERY category.
    for cat in ALL_CATEGORIES:
        r = triage(cat, 0.9, [], est(0, "GREEN"), today=TODAY)
        assert r.priority_category in ("LOW", "MEDIUM"), \
            f"GREEN/{cat} gave {r.priority_category}"
        assert _rank(r.priority_category) <= _rank("MEDIUM")
        checks += 1

    # YELLOW: 1-3 violations -> never below MEDIUM, for every category & count.
    for v in (1, 2, 3):
        for cat in ALL_CATEGORIES:
            r = triage(cat, 0.9, [], est(v, "YELLOW"), today=TODAY)
            assert _rank(r.priority_category) >= _rank("MEDIUM"), \
                f"YELLOW v={v}/{cat} gave {r.priority_category}"
            checks += 1

    # RED: 4+ violations -> never below HIGH, for every category & count.
    for v in (4, 6, 9):
        for cat in ALL_CATEGORIES:
            r = triage(cat, 0.9, [], est(v, "RED"), today=TODAY)
            assert _rank(r.priority_category) >= _rank("HIGH"), \
                f"RED v={v}/{cat} gave {r.priority_category}"
            checks += 1

    # RED + SEVERE content -> must be CRITICAL.
    for cat in SEVERE_CATEGORIES:
        r = triage(cat, 0.9, [], est(7, "RED"), today=TODAY)
        assert r.priority_category == "CRITICAL", \
            f"RED/{cat} (severe) gave {r.priority_category}, expected CRITICAL"
        checks += 1

    # RED can NEVER be LOW or MEDIUM (exhaustive over categories).
    for cat in ALL_CATEGORIES:
        r = triage(cat, 0.9, [], est(5, "RED"), today=TODAY)
        assert r.priority_category not in ("LOW", "MEDIUM"), \
            f"RED/{cat} gave {r.priority_category}"
        checks += 1

    # Unmatched establishment: UNKNOWN zone, no crash, all 4 fields present.
    r = triage("food_safety", 0.9, ["sour"], None, today=TODAY)
    assert r.zone == "UNKNOWN" and r.matched is False
    assert r.violations is None
    for field in ("triage_score", "priority_category", "recommended_action", "reasoning"):
        assert getattr(r, field) not in (None, ""), f"missing {field}"
    assert 0 <= r.triage_score <= 100
    checks += 1

    # Low-confidence flag.
    r = triage("hygiene", 0.30, [], est(0, "GREEN"), today=TODAY)
    assert r.needs_review is True
    checks += 1

    # Score within band sanity for each priority.
    for cat, exp_band in [("service_quality", "LOW")]:  # GREEN + mild -> LOW
        r = triage(cat, 0.9, [], est(0, "GREEN"), today=TODAY)
        lo, hi = config.SCORE_BANDS[r.priority_category]
        assert lo <= r.triage_score <= hi
        checks += 1

    print(f"ALL ZONE-FLOOR ASSERTIONS PASSED ✓  ({checks} checks)")

    # Show a few representative outputs for visual confirmation.
    print("\nRepresentative outputs:")
    examples = [
        ("food_safety", est(0, "GREEN"), "GREEN + severe"),
        ("service_quality", est(0, "GREEN"), "GREEN + mild"),
        ("service_quality", est(2, "YELLOW"), "YELLOW + mild"),
        ("food_safety", est(8, "RED"), "RED + severe"),
        ("licensing", est(5, "RED"), "RED + mild"),
    ]
    for cat, e, label in examples:
        r = triage(cat, 0.88, [], e, today=TODAY)
        print(f"  {label:<18} -> {r.priority_category:<8} score={r.triage_score:<3} "
              f"action='{r.recommended_action}'")


if __name__ == "__main__":
    run()
