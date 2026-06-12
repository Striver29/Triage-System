"""Data loading + establishment matching.

Reads the two source files (Excel format) and exposes:
  - load_complaints()        -> DataFrame
  - load_establishments()    -> DataFrame
  - build_establishment_index() -> {normalized_name: establishment_dict}
  - match_establishment(name, index) -> establishment_dict | None

Name matching normalizes whitespace + case. A miss is returned as None so the
pipeline can triage on content alone and flag the complaint (never crash).
"""

from __future__ import annotations

import pandas as pd

from . import config


def _normalize(name: str) -> str:
    """Collapse whitespace and lowercase for tolerant name matching."""
    if name is None or (isinstance(name, float) and pd.isna(name)):
        return ""
    return " ".join(str(name).split()).strip().lower()


def load_complaints() -> pd.DataFrame:
    df = pd.read_excel(config.COMPLAINTS_FILE, engine="openpyxl")
    df["establishment_name"] = df["establishment_name"].astype(str)
    df["message"] = df["message"].astype(str)
    return df


def load_establishments() -> pd.DataFrame:
    df = pd.read_excel(config.ESTABLISHMENTS_FILE, engine="openpyxl")
    # Normalize last_inspection to date strings for clean JSON serialization later.
    df["last_inspection"] = pd.to_datetime(df["last_inspection"]).dt.strftime("%Y-%m-%d")
    df["violations"] = df["violations"].astype(int)
    df["open_complaints"] = df["open_complaints"].astype(int)
    return df


def build_establishment_index(establishments: pd.DataFrame) -> dict:
    """Map normalized establishment name -> establishment record (dict)."""
    index = {}
    for rec in establishments.to_dict(orient="records"):
        index[_normalize(rec["name"])] = rec
    return index


def match_establishment(name: str, index: dict) -> dict | None:
    """Return the establishment record for a complaint's establishment name, or None."""
    return index.get(_normalize(name))


if __name__ == "__main__":
    # Step 1 confirmation: load both files and print row counts + a peek.
    complaints = load_complaints()
    establishments = load_establishments()
    index = build_establishment_index(establishments)

    print("=" * 60)
    print("DATA LOAD CHECK")
    print("=" * 60)
    print(f"Complaints loaded:      {len(complaints)} rows")
    print(f"  columns: {list(complaints.columns)}")
    print(f"  categories: {complaints['category'].value_counts().to_dict()}")
    print()
    print(f"Establishments loaded:  {len(establishments)} rows")
    print(f"  columns: {list(establishments.columns)}")
    print(f"  zones: {establishments['zone'].value_counts().to_dict()}")
    print()

    # Matching coverage sanity check.
    matched = sum(
        match_establishment(n, index) is not None
        for n in complaints["establishment_name"]
    )
    print(f"Complaints matched to an establishment: {matched}/{len(complaints)}")
    print(f"Unmatched (triaged on content only):    {len(complaints) - matched}")
    print()
    print("Sample complaint:")
    s = complaints.iloc[0]
    print(f"  id={s['complaint_id']} establishment={s['establishment_name']!r} "
          f"category={s['category']}")
    m = match_establishment(s["establishment_name"], index)
    print(f"  -> matched establishment: zone={m['zone']} violations={m['violations']} "
          f"last_inspection={m['last_inspection']}")
