"""End-to-end acceptance test over the FULL corpus.

Run: .venv/bin/python -m backend.app.test_e2e

Verifies every acceptance check from the brief:
  1. Every complaint produces all 4 output fields (valid values).
  2. Zone rules provably hold across all 1000 rows.
  3. Unmatched establishments are handled without crashing.
  4. Low-confidence complaints are flagged.
"""

from . import config
from .pipeline import TriageStore
from .rules import _rank, triage


def main():
    store = TriageStore()
    store.build()
    rows = store.complaints
    assert len(rows) == 1000, f"expected 1000 complaints, got {len(rows)}"

    valid_priorities = set(config.PRIORITY_ORDER)
    actions = set(config.PRIORITY_ACTION.values())

    # --- 1. All 4 fields present and valid on every row --------------------
    for r in rows:
        assert r["priority_category"] in valid_priorities, r["complaint_id"]
        assert isinstance(r["triage_score"], int) and 0 <= r["triage_score"] <= 100
        assert r["recommended_action"] in actions
        assert isinstance(r["reasoning"], str) and len(r["reasoning"]) > 20
        # score must sit inside the band for its priority
        lo, hi = config.SCORE_BANDS[r["priority_category"]]
        assert lo <= r["triage_score"] <= hi, f"{r['complaint_id']} score out of band"

    # --- 2. Zone floors hold across the whole corpus -----------------------
    for r in rows:
        z, p = r["zone"], r["priority_category"]
        if z == "GREEN":
            assert p in ("LOW", "MEDIUM"), f"GREEN {r['complaint_id']} -> {p}"
        elif z == "YELLOW":
            assert _rank(p) >= _rank("MEDIUM"), f"YELLOW {r['complaint_id']} -> {p}"
        elif z == "RED":
            assert _rank(p) >= _rank("HIGH"), f"RED {r['complaint_id']} -> {p}"
            # RED + severe content must be CRITICAL
            if config.CATEGORY_BASE_SEVERITY.get(r["predicted_category"]) == config.SEVERE:
                assert p == "CRITICAL", f"RED+severe {r['complaint_id']} -> {p}"

    # --- 3. Unmatched establishment handled without crashing ---------------
    r = triage("food_safety", 0.9, ["sour"], establishment=None)
    assert r.zone == "UNKNOWN" and r.matched is False and r.violations is None
    assert r.priority_category in valid_priorities
    assert 0 <= r.triage_score <= 100

    # --- 4. Low-confidence flagging ----------------------------------------
    flagged = [r for r in rows if r["needs_review"]]
    assert all(r["confidence"] < config.LOW_CONFIDENCE_THRESHOLD for r in flagged)
    assert all(not r["needs_review"] for r in rows if r["confidence"] >= config.LOW_CONFIDENCE_THRESHOLD)

    # --- 5. Sort order: CRITICAL -> LOW ------------------------------------
    ranks = [_rank(r["priority_category"]) for r in rows]
    assert ranks == sorted(ranks, reverse=True), "list not sorted CRITICAL->LOW"

    print("END-TO-END ACCEPTANCE: ALL CHECKS PASSED ✓")
    print(f"  complaints triaged:        {len(rows)}")
    print(f"  all 4 fields present:      yes")
    print(f"  zone floors hold:          yes (GREEN/YELLOW/RED across all rows)")
    print(f"  unmatched handled:         yes (UNKNOWN zone, no crash)")
    print(f"  needs review (outcome-aware): {len(flagged)} complaints "
          f"(low confidence <{config.LOW_CONFIDENCE_THRESHOLD} AND runner-up changes priority)")
    print(f"  sorted CRITICAL->LOW:      yes")
    s = store.summary()
    print(f"\n  priority distribution:     {s['priority_counts']}")
    print(f"  zone distribution:         {s['zone_distribution']}")
    print(f"  classifier CV accuracy:    {s['classifier_test_accuracy']}")


if __name__ == "__main__":
    main()
