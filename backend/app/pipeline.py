"""Full triage pipeline: complaint -> category (Layer 1) -> match establishment
-> rules (Layer 2) -> 4-field output.

Runs every complaint once at startup and caches the triaged records in memory.
Action status updates are stored in an in-memory dict (no DB needed for a
prototype; the frontend keeps no local storage).
"""

from __future__ import annotations

from datetime import date

from .classifier import ComplaintClassifier, load_model, out_of_fold_predictions
from .data_loader import (
    build_establishment_index,
    load_complaints,
    load_establishments,
    match_establishment,
)
from .rules import triage

# Allowed action statuses (mirrored by the dashboard's status dropdown).
DEFAULT_STATUS = "New"
VALID_STATUSES = {"New", "Assigned to Inspector", "Under Review", "Resolved"}


class TriageStore:
    """Loads data + model, triages all complaints, and serves cached results."""

    def __init__(self):
        self.classifier: ComplaintClassifier | None = None
        self.test_accuracy: float = 0.0
        self.complaints: list[dict] = []          # triaged records, sorted
        self.by_id: dict[str, dict] = {}
        self.establishments: list[dict] = []
        self.action_status: dict[str, str] = {}   # complaint_id -> status
        self.est_index: dict = {}                  # normalized name -> establishment
        self._submission_seq = 0                   # counter for citizen-submitted ids

    def build(self):
        self.classifier, self.test_accuracy = load_model()
        complaints_df = load_complaints()
        establishments_df = load_establishments()
        self.establishments = establishments_df.to_dict(orient="records")
        index = build_establishment_index(establishments_df)
        self.est_index = index
        today = date.today()

        # Out-of-fold predictions for the bundled corpus: each complaint's
        # category + confidence comes from a model that didn't train on it (no
        # leakage), so the low-confidence review flag is meaningful. The deployed
        # full-data model is still used for interpretable top-words and any new
        # complaint submitted live.
        oof = out_of_fold_predictions(complaints_df)

        records = []
        for row in complaints_df.to_dict(orient="records"):
            cid = str(row["complaint_id"])
            oof_category, oof_conf, oof_runner_up = oof[cid]
            top_words = self.classifier.predict(row["message"]).top_words
            records.append(self._make_record(
                complaint_id=cid,
                citizen_name=row["citizen_name"],
                phone_number=row["phone_number"],
                province=row["province"],
                establishment_name=row["establishment_name"],
                message=row["message"],
                submission_date=str(row["submission_date"])[:10],
                labeled_category=row["category"],
                category=oof_category,
                confidence=oof_conf,
                top_words=top_words,
                runner_up_category=oof_runner_up,
                today=today,
            ))

        self.complaints = records
        self._sort()
        self.by_id = {r["complaint_id"]: r for r in records}

    def _make_record(self, *, complaint_id, citizen_name, phone_number, province,
                     establishment_name, message, submission_date, labeled_category,
                     category, confidence, top_words, runner_up_category, today,
                     citizen_priority=None) -> dict:
        """Build a single triaged record dict (shared by bulk load + live submit)."""
        est = match_establishment(establishment_name, self.est_index)
        result = triage(
            predicted_category=category,
            confidence=confidence,
            top_words=top_words,
            establishment=est,
            today=today,
            runner_up_category=runner_up_category,
        )
        return {
            "complaint_id": complaint_id,
            "citizen_name": citizen_name,
            "phone_number": phone_number,
            "province": province,
            "establishment_name": establishment_name,
            "message": message,
            "submission_date": submission_date,
            "labeled_category": labeled_category,   # None for live submissions
            "citizen_priority": citizen_priority,   # None for the bundled corpus
            **result.to_dict(),
            "sector": est["sector"] if est else None,
            "last_inspection": est["last_inspection"] if est else None,
            "open_complaints": int(est["open_complaints"]) if est else None,
            "action_status": self.action_status.get(complaint_id, DEFAULT_STATUS),
        }

    def _sort(self):
        """Sort CRITICAL -> LOW, then by triage_score desc within band."""
        from . import config
        order = {p: i for i, p in enumerate(config.PRIORITY_ORDER)}
        self.complaints.sort(
            key=lambda r: (order[r["priority_category"]], r["triage_score"]),
            reverse=True,
        )

    def add_complaint(self, *, citizen_name, phone_number, province,
                      establishment_name, message, citizen_priority=None) -> dict:
        """Triage a newly submitted complaint through the LIVE model (not
        out-of-fold — this is unseen text), insert it, and return the record."""
        self._submission_seq += 1
        cid = f"USR-{self._submission_seq:04d}"
        pred = self.classifier.predict(message)
        rec = self._make_record(
            complaint_id=cid,
            citizen_name=citizen_name,
            phone_number=phone_number,
            province=province,
            establishment_name=establishment_name,
            message=message,
            submission_date=date.today().isoformat(),
            labeled_category=None,
            category=pred.category,
            confidence=pred.confidence,
            top_words=pred.top_words,
            runner_up_category=pred.runner_up_category,
            today=date.today(),
            citizen_priority=citizen_priority,
        )
        self.complaints.append(rec)
        self._sort()
        self.by_id[cid] = rec
        return rec

    def set_action(self, complaint_id: str, status: str) -> dict | None:
        if status not in VALID_STATUSES:
            raise ValueError(f"invalid status '{status}'; allowed: {sorted(VALID_STATUSES)}")
        rec = self.by_id.get(complaint_id)
        if rec is None:
            return None
        self.action_status[complaint_id] = status
        rec["action_status"] = status
        return rec

    def summary(self) -> dict:
        from . import config
        priority_counts = {p: 0 for p in config.PRIORITY_ORDER}
        zone_counts = {"GREEN": 0, "YELLOW": 0, "RED": 0, "UNKNOWN": 0}
        needs_review = 0
        unmatched = 0
        for r in self.complaints:
            priority_counts[r["priority_category"]] += 1
            zone_counts[r["zone"]] = zone_counts.get(r["zone"], 0) + 1
            if r["needs_review"]:
                needs_review += 1
            if not r["matched"]:
                unmatched += 1
        return {
            "total_complaints": len(self.complaints),
            "priority_counts": priority_counts,
            "zone_distribution": zone_counts,
            "needs_review_count": needs_review,
            "unmatched_count": unmatched,
            "classifier_test_accuracy": round(self.test_accuracy, 3),
        }


if __name__ == "__main__":
    store = TriageStore()
    store.build()
    print(f"Triaged {len(store.complaints)} complaints.")
    print("Summary:", store.summary())
    print("\nTop 3 by priority:")
    for r in store.complaints[:3]:
        print(f"  {r['priority_category']:<8} score={r['triage_score']:<3} "
              f"{r['establishment_name']} [{r['zone']}] -> {r['recommended_action']}")
