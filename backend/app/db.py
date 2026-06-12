"""SQLite persistence for the triage store.

The bundled corpus is still loaded from the CSVs and triaged at startup; this
database persists the *mutable* state that used to live only in memory:

  submissions        citizen-submitted complaints (re-triaged on restart)
  action_status      supervisor status updates (New / Assigned / ... / Resolved)
  violation_reports  cached LLM Ministry-of-Health reports (JSON)

A single connection guarded by a lock is plenty for this prototype — FastAPI
runs sync endpoints in a threadpool, so writes can arrive from any thread.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

DB_PATH = Path(__file__).resolve().parents[2] / "data" / "triage.db"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS submissions (
    complaint_id        TEXT PRIMARY KEY,
    citizen_name        TEXT,
    phone_number        TEXT,
    province            TEXT,
    establishment_name  TEXT,
    message             TEXT,
    citizen_priority    TEXT,
    submission_date     TEXT
);
CREATE TABLE IF NOT EXISTS action_status (
    complaint_id TEXT PRIMARY KEY,
    status       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS violation_reports (
    complaint_id TEXT PRIMARY KEY,
    report_json  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS status_history (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_id TEXT NOT NULL,
    status       TEXT NOT NULL,
    changed_at   TEXT NOT NULL
);
"""


class Database:
    def __init__(self, path: Path = DB_PATH):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock, self._conn:
            self._conn.executescript(_SCHEMA)

    # --- submissions ---------------------------------------------------
    def save_submission(self, rec: dict):
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO submissions VALUES (?,?,?,?,?,?,?,?)",
                (rec["complaint_id"], rec["citizen_name"], rec["phone_number"],
                 rec["province"], rec["establishment_name"], rec["message"],
                 rec["citizen_priority"], rec["submission_date"]),
            )

    def load_submissions(self) -> list[dict]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM submissions ORDER BY complaint_id").fetchall()
        return [dict(r) for r in rows]

    # --- action status --------------------------------------------------
    def save_status(self, complaint_id: str, status: str):
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO action_status VALUES (?,?)",
                (complaint_id, status),
            )

    def load_statuses(self) -> dict[str, str]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM action_status").fetchall()
        return {r["complaint_id"]: r["status"] for r in rows}

    # --- status history ---------------------------------------------------
    def append_status(self, complaint_id: str, status: str, changed_at: str):
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO status_history (complaint_id, status, changed_at) VALUES (?,?,?)",
                (complaint_id, status, changed_at),
            )

    def load_status_history(self) -> dict[str, list[dict]]:
        """complaint_id -> [{status, changed_at}, ...] in chronological order."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT complaint_id, status, changed_at FROM status_history ORDER BY id"
            ).fetchall()
        history: dict[str, list[dict]] = {}
        for r in rows:
            history.setdefault(r["complaint_id"], []).append(
                {"status": r["status"], "changed_at": r["changed_at"]})
        return history

    # --- violation reports ----------------------------------------------
    def save_report(self, complaint_id: str, report: dict):
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO violation_reports VALUES (?,?)",
                (complaint_id, json.dumps(report, ensure_ascii=False)),
            )

    def load_reports(self) -> dict[str, dict]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM violation_reports").fetchall()
        return {r["complaint_id"]: json.loads(r["report_json"]) for r in rows}
