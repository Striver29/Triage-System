"""FastAPI app — serves the triage results and the dashboard.

Endpoints:
  GET  /api/complaints                 all triaged complaints, CRITICAL -> LOW
                                       (optional filters: priority, province, zone, needs_review)
  GET  /api/complaints/{id}            one complaint with full triage output
  GET  /api/establishments             all establishments with zone info
  GET  /api/summary                    aggregate stats
  POST /api/complaints/{id}/action     update action status

The trained model + triaged corpus are built once at startup and cached.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .pipeline import VALID_STATUSES, TriageStore

store = TriageStore()
ROOT = Path(__file__).resolve().parents[2]
# Prefer the built React dashboard; fall back to the legacy vanilla frontend.
DASHBOARD_DIST = ROOT / "dashboard" / "dist"
FRONTEND_DIR = DASHBOARD_DIST if DASHBOARD_DIST.exists() else ROOT / "frontend"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Load model + triage all complaints once at startup.
    store.build()
    print(f"[startup] triaged {len(store.complaints)} complaints; "
          f"{store.summary()['needs_review_count']} flagged for review.")
    yield


app = FastAPI(title="MOET Complaint Triage System", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"],
)


class ActionUpdate(BaseModel):
    status: str


class NewComplaint(BaseModel):
    citizen_name: str
    phone_number: str = ""
    province: str = ""
    establishment_name: str
    message: str
    citizen_priority: str = ""   # citizen's own urgency rating (Critical/High/Medium/Low)


@app.get("/api/complaints")
def get_complaints(
    priority: str | None = Query(None, description="CRITICAL/HIGH/MEDIUM/LOW"),
    province: str | None = None,
    zone: str | None = Query(None, description="GREEN/YELLOW/RED/UNKNOWN"),
    needs_review: bool | None = None,
):
    """All triaged complaints sorted CRITICAL -> LOW. Optional server-side filters."""
    results = store.complaints
    if priority:
        results = [r for r in results if r["priority_category"] == priority.upper()]
    if province:
        results = [r for r in results if r["province"] == province]
    if zone:
        results = [r for r in results if r["zone"] == zone.upper()]
    if needs_review is not None:
        results = [r for r in results if r["needs_review"] == needs_review]
    return {"count": len(results), "complaints": results}


@app.post("/api/complaints", status_code=201)
def create_complaint(body: NewComplaint):
    """Citizen-submitted complaint: triage it live (classifier -> establishment
    match -> rules) and return the full triaged record."""
    if not body.message.strip() or not body.establishment_name.strip():
        raise HTTPException(status_code=400, detail="message and establishment_name are required")
    return store.add_complaint(
        citizen_name=body.citizen_name.strip() or "Anonymous",
        phone_number=body.phone_number.strip(),
        province=body.province.strip(),
        establishment_name=body.establishment_name.strip(),
        message=body.message.strip(),
        citizen_priority=body.citizen_priority.strip() or None,
    )


@app.get("/api/complaints/{complaint_id}")
def get_complaint(complaint_id: str):
    rec = store.by_id.get(complaint_id)
    if rec is None:
        raise HTTPException(status_code=404, detail=f"complaint {complaint_id} not found")
    return rec


@app.get("/api/establishments")
def get_establishments():
    return {"count": len(store.establishments), "establishments": store.establishments}


@app.get("/api/summary")
def get_summary():
    return store.summary()


@app.post("/api/complaints/{complaint_id}/action")
def update_action(complaint_id: str, body: ActionUpdate):
    try:
        rec = store.set_action(complaint_id, body.status)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if rec is None:
        raise HTTPException(status_code=404, detail=f"complaint {complaint_id} not found")
    return {"complaint_id": complaint_id, "action_status": rec["action_status"]}


@app.get("/api/statuses")
def get_statuses():
    """Allowed action statuses (so the frontend stays in sync with the backend)."""
    return {"statuses": sorted(VALID_STATUSES)}


# --- Serve the dashboard (static frontend) ---------------------------------
# Declared after the /api routes so they take precedence. html=True serves
# index.html at "/" and handles the single-page app.
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
