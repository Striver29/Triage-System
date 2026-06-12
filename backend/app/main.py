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

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .pipeline import VALID_STATUSES, TriageStore
from .report import generate_report

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")   # ANTHROPIC_API_KEY etc.; real env vars take precedence
store = TriageStore()

# Supplementary documents (inspector reports, lab results, …) filed per
# complaint: backend/attachments/<COMPLAINT_ID>/<filename>.
ATTACHMENTS_DIR = ROOT / "backend" / "attachments"


def attachments_for(complaint_id: str) -> list[dict]:
    folder = ATTACHMENTS_DIR / complaint_id
    if not folder.is_dir():
        return []
    return [
        {
            "filename": f.name,
            "size_kb": round(f.stat().st_size / 1024),
            "url": f"/api/complaints/{complaint_id}/attachments/{f.name}",
        }
        for f in sorted(folder.iterdir())
        if f.is_file() and not f.name.startswith(".")
    ]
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
    for r in results:
        r["attachments"] = attachments_for(r["complaint_id"])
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
    rec["attachments"] = attachments_for(complaint_id)
    return rec


@app.get("/api/complaints/{complaint_id}/attachments/{filename}")
def get_attachment(complaint_id: str, filename: str):
    """Serve a supplementary document filed under a complaint."""
    path = (ATTACHMENTS_DIR / complaint_id / filename).resolve()
    # Refuse anything that escapes the attachments folder (e.g. ../../).
    if not path.is_file() or ATTACHMENTS_DIR.resolve() not in path.parents:
        raise HTTPException(status_code=404, detail="attachment not found")
    return FileResponse(path, filename=filename)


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


@app.post("/api/complaints/{complaint_id}/report")
def create_report(complaint_id: str, force: bool = False):
    """Generate (or return the cached) LLM violation report for a complaint:
    which Ministry of Health food-safety protocols the complaint likely
    violates, with citations, evidence, and a recommended priority."""
    rec = store.by_id.get(complaint_id)
    if rec is None:
        raise HTTPException(status_code=404, detail=f"complaint {complaint_id} not found")
    if rec.get("violation_report") and not force:
        return {"complaint_id": complaint_id, "report": rec["violation_report"], "cached": True}
    try:
        report = generate_report(rec)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:  # anthropic.APIError etc. — surface as upstream failure
        raise HTTPException(status_code=502, detail=f"report generation failed: {e}")
    store.set_report(complaint_id, report)
    return {"complaint_id": complaint_id, "report": report, "cached": False}


@app.get("/api/statuses")
def get_statuses():
    """Allowed action statuses (so the frontend stays in sync with the backend)."""
    return {"statuses": sorted(VALID_STATUSES)}


# --- Serve the dashboard (static frontend) ---------------------------------
# Declared after the /api routes so they take precedence. html=True serves
# index.html at "/" and handles the single-page app.
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
