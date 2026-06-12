"""Central configuration for the triage system.

Everything tunable lives here so the rule engine (Layer 2) stays declarative.
Nothing in here is ML — these are the deterministic policy knobs.
"""

from pathlib import Path

# --- Paths -----------------------------------------------------------------
# The two source files ship as .xlsx (Excel) despite the .csv name in the brief;
# we keep clean copies under data/ with the correct extension.
ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT / "data"
COMPLAINTS_FILE = DATA_DIR / "consumer_complaints.xlsx"
ESTABLISHMENTS_FILE = DATA_DIR / "establishments.xlsx"
MODEL_FILE = ROOT / "backend" / "model.joblib"

# --- Layer 1 (classifier) --------------------------------------------------
TEST_SIZE = 0.20
RANDOM_STATE = 42
# Below this top-class probability we don't trust the model -> flag for human review.
LOW_CONFIDENCE_THRESHOLD = 0.50

# --- Layer 2 (rule engine) -------------------------------------------------
# Category -> base content-severity signal. Tunable on purpose.
# Severe = direct health/safety hazard; Moderate = financial harm; Mild = the rest.
SEVERE = "SEVERE"
MODERATE = "MODERATE"
MILD = "MILD"

CATEGORY_BASE_SEVERITY = {
    "food_safety": SEVERE,
    "hygiene": SEVERE,
    "price_fraud": MODERATE,
    "service_quality": MILD,
    "licensing": MILD,
}
# Fallback for any category not in the map (keeps the engine crash-proof).
DEFAULT_SEVERITY = MILD

# Priority bands (ordered low -> high so we can compare/escalate by index).
PRIORITY_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]

# Within-zone starting level from content severity alone (before zone floors).
SEVERITY_TO_BASE_PRIORITY = {
    SEVERE: "MEDIUM",
    MODERATE: "MEDIUM",
    MILD: "LOW",
}

# Zone escalation FLOORS (absolute, enforced as hard logic in Layer 2).
#   GREEN  (0 violations)   -> no floor (stays LOW/MEDIUM from content)
#   YELLOW (1-3 violations) -> at least MEDIUM
#   RED    (4+ violations)  -> at least HIGH (CRITICAL if content is SEVERE)
ZONE_FLOOR = {
    "GREEN": "LOW",      # effectively no upward floor
    "YELLOW": "MEDIUM",
    "RED": "HIGH",
    "UNKNOWN": "LOW",    # unmatched establishment -> triage on content only
}

# Violation-count -> zone (used to derive zone for unmatched/edge cases; the
# establishments file already carries a `zone` column consistent with this).
def zone_from_violations(violations: "int | None") -> str:
    if violations is None:
        return "UNKNOWN"
    if violations <= 0:
        return "GREEN"
    if violations <= 3:
        return "YELLOW"
    return "RED"

# Recommended action per final priority band.
PRIORITY_ACTION = {
    "CRITICAL": "Dispatch inspector immediately",
    "HIGH": "Schedule inspection within 48 hours",
    "MEDIUM": "Add to review queue",
    "LOW": "Log and monitor",
}

# Triage score band ranges (0-100). A nudge from inspection recency varies the
# score within the band so the dashboard can rank meaningfully inside a band.
SCORE_BANDS = {
    "CRITICAL": (85, 100),
    "HIGH": (65, 84),
    "MEDIUM": (40, 64),
    "LOW": (0, 39),
}
