"""Layer 2 — deterministic rule engine. NO machine learning.

Takes the Layer-1 prediction (category + confidence + top words) and the matched
establishment record, and produces the final 4-field triage output via explicit
rules. This is the ONLY place priority is decided, so the absolute zone floors
can never be overridden by a fuzzy model.

Zone escalation floors (ABSOLUTE):
  GREEN  (0 violations)   -> LOW or MEDIUM (content only; never escalated)
  YELLOW (1-3 violations) -> at least MEDIUM
  RED    (4+ violations)  -> at least HIGH; CRITICAL if content is SEVERE
"""

from __future__ import annotations

from dataclasses import dataclass, asdict
from datetime import date, datetime

from . import config


@dataclass
class TriageResult:
    # The 4 required output fields:
    triage_score: int                 # 0-100
    priority_category: str            # CRITICAL / HIGH / MEDIUM / LOW
    recommended_action: str
    reasoning: str
    # Supporting context (surfaced on the dashboard):
    predicted_category: str
    confidence: float
    needs_review: bool
    zone: str                         # GREEN / YELLOW / RED / UNKNOWN
    violations: "int | None"
    matched: bool                     # False when no establishment was found
    runner_up_category: "str | None"  # 2nd-most-likely category (for the review flag)

    def to_dict(self) -> dict:
        return asdict(self)


def _rank(priority: str) -> int:
    return config.PRIORITY_ORDER.index(priority)


def _escalate(current: str, floor: str) -> str:
    """Return the higher of two priorities (escalate upward only, never down)."""
    return current if _rank(current) >= _rank(floor) else floor


def _days_since(last_inspection: "str | None", today: date) -> "int | None":
    if not last_inspection:
        return None
    try:
        d = datetime.strptime(str(last_inspection)[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return None
    return max(0, (today - d).days)


def _score_within_band(priority: str, days_since: "int | None") -> int:
    """Place the score inside the band for its priority. Longer since the last
    inspection -> higher within the band, so scores vary meaningfully and the
    dashboard can rank inside a band. Unknown recency -> mid-band."""
    low, high = config.SCORE_BANDS[priority]
    if days_since is None:
        frac = 0.5
    else:
        # Normalize recency over ~18 months; clamp to [0, 1].
        frac = min(days_since / 540.0, 1.0)
    return int(round(low + frac * (high - low)))


def _priority_for(category: str, zone: str) -> "tuple[str, str, str, str | None]":
    """Compute the final priority for a category in a zone, applying the absolute
    zone floor. Returns (final_priority, severity, base_priority, escalated_by).
    Used for the predicted category AND, when the model is unsure, the runner-up."""
    severity = config.CATEGORY_BASE_SEVERITY.get(category, config.DEFAULT_SEVERITY)
    base_priority = config.SEVERITY_TO_BASE_PRIORITY[severity]
    floor = config.ZONE_FLOOR.get(zone, "LOW")
    final_priority = _escalate(base_priority, floor)
    escalated_by = None
    if zone == "RED" and severity == config.SEVERE:
        final_priority = "CRITICAL"
        escalated_by = "RED zone + severe content -> CRITICAL"
    elif _rank(floor) > _rank(base_priority):
        escalated_by = f"{zone} zone floor raised it to {floor}"
    return final_priority, severity, base_priority, escalated_by


def triage(
    predicted_category: str,
    confidence: float,
    top_words: "list[str] | None",
    establishment: "dict | None",
    today: "date | None" = None,
    runner_up_category: "str | None" = None,
) -> TriageResult:
    """Apply the deterministic rules and return the full triage output."""
    today = today or date.today()
    top_words = top_words or []

    # 1) Establishment context (zone is the source of truth; derived from
    #    violations if the stored zone is missing). Unmatched -> UNKNOWN.
    if establishment is None:
        zone = "UNKNOWN"
        violations = None
        matched = False
        last_inspection = None
    else:
        matched = True
        violations = int(establishment.get("violations", 0))
        zone = establishment.get("zone") or config.zone_from_violations(violations)
        last_inspection = establishment.get("last_inspection")

    # 2) Content severity + zone floor -> final priority (the hard rules live in
    #    _priority_for; the zone floors are absolute and escalate upward only).
    final_priority, severity, base_priority, escalated_by = _priority_for(
        predicted_category, zone)

    # 3) Outcome-aware "needs human review" flag.
    #    The model is uncertain when its top-class probability is below the
    #    threshold. But uncertainty only MATTERS if the runner-up category would
    #    land the complaint in a *different* priority band — otherwise a human
    #    can't change the decision, so we don't bother them. (E.g. food_safety
    #    vs hygiene are both SEVERE -> same priority -> no review needed.)
    uncertain = confidence < config.LOW_CONFIDENCE_THRESHOLD
    runner_up_priority = None
    if uncertain and runner_up_category:
        runner_up_priority = _priority_for(runner_up_category, zone)[0]
        needs_review = runner_up_priority != final_priority
    else:
        needs_review = uncertain  # no runner-up info -> fall back to confidence only

    # 4) Score within the priority band, nudged by inspection recency.
    days_since = _days_since(last_inspection, today)
    score = _score_within_band(final_priority, days_since)

    # 5) Recommended action from the final band.
    action = config.PRIORITY_ACTION[final_priority]

    # 6) Human-readable reasoning that states WHY.
    reasoning = _build_reasoning(
        predicted_category, confidence, severity, zone, violations,
        base_priority, final_priority, escalated_by, days_since, top_words, matched,
        needs_review, uncertain, runner_up_category, runner_up_priority,
    )

    return TriageResult(
        triage_score=score,
        priority_category=final_priority,
        recommended_action=action,
        reasoning=reasoning,
        predicted_category=predicted_category,
        confidence=round(float(confidence), 3),
        needs_review=needs_review,
        zone=zone,
        violations=violations,
        matched=matched,
        runner_up_category=runner_up_category,
    )


def _build_reasoning(category, confidence, severity, zone, violations,
                     base_priority, final_priority, escalated_by, days_since,
                     top_words, matched, needs_review, uncertain,
                     runner_up_category, runner_up_priority) -> str:
    parts = []
    conf_pct = f"{confidence * 100:.0f}%"
    words = f" (key terms: {', '.join(top_words)})" if top_words else ""
    parts.append(
        f"Classified as '{category}' ({conf_pct} confidence){words}, "
        f"a {severity.lower()}-severity content type -> base {base_priority}."
    )
    if matched:
        parts.append(
            f"Establishment is in the {zone} zone with {violations} recorded "
            f"violation(s)."
        )
    else:
        parts.append(
            "No matching establishment on file -> zone UNKNOWN; "
            "triaged on complaint content alone."
        )
    if escalated_by:
        parts.append(f"Escalation: {escalated_by}.")
    else:
        parts.append("No zone escalation applied; priority set by content.")
    parts.append(f"Final priority: {final_priority}.")
    if days_since is not None:
        parts.append(f"Last inspected {days_since} day(s) ago.")
    if needs_review:
        parts.append(
            f"⚠ Low confidence and the runner-up category "
            f"'{runner_up_category}' would change the priority "
            f"({final_priority} vs {runner_up_priority}) — flagged for human review."
        )
    elif uncertain:
        alt = f" ('{runner_up_category}')" if runner_up_category else ""
        parts.append(
            f"Note: classifier confidence is low, but the alternative category{alt} "
            f"yields the same priority ({final_priority}), so no human review is needed."
        )
    return " ".join(parts)
