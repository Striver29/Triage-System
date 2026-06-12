// API client + adapter between the FastAPI triage backend and this dashboard.
//
// The backend (backend/app/main.py) and this React UI were built separately and
// use different field names, so we map the backend's response into the shape the
// components already expect. Requests go to /api/* — in dev that is proxied to the
// FastAPI server by Vite (see vite.config.js); in prod FastAPI serves this build.

const API = "/api";

// Backend priority (UPPER) -> UI priority (Title case).
const PRIORITY_LABEL = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

// Backend category (snake_case) -> UI display label (must exist in CATEGORY_META).
const CATEGORY_LABEL = {
  food_safety: "Food Safety",
  hygiene: "Hygiene Violation",
  price_fraud: "Price Fraud",
  service_quality: "Service Quality",
  licensing: "Licensing",
};

function prettyCategory(cat) {
  return CATEGORY_LABEL[cat] || (cat ? cat.replace(/_/g, " ") : "Other");
}

// Build a short human-readable subject from the message (the real data has no
// subject field, so we derive one from the first sentence/clause).
function deriveSubject(message) {
  if (!message) return "Consumer complaint";
  const firstSentence = message.split(/(?<=[.!?])\s/)[0] || message;
  const trimmed = firstSentence.trim();
  return trimmed.length > 80 ? trimmed.slice(0, 77).trimEnd() + "…" : trimmed;
}

// Map one backend complaint record -> the object the UI components consume.
function adaptComplaint(r) {
  const establishment = r.matched
    ? {
        name: r.establishment_name,
        province: r.province,
        sector: r.sector,
        violations: r.violations,
        last_inspection: r.last_inspection,
        zone: r.zone,
        open_complaints: r.open_complaints,
      }
    : null;

  return {
    id: r.complaint_id,
    subject: deriveSubject(r.message),
    message: r.message,
    province: r.province,
    purchase_place: r.establishment_name,
    purchase_date: r.submission_date,
    submitted_at: r.submission_date,
    citizen_name: r.citizen_name,
    telephone: r.phone_number,

    // Triage engine output.
    ai_priority: PRIORITY_LABEL[r.priority_category] || r.priority_category,
    category: prettyCategory(r.predicted_category),
    // Secondary issues in a conflated complaint (one main category, usually
    // 0-2 subcategories above the classifier's probability threshold).
    subcategories: (r.subcategories || []).map((s) => ({
      category: prettyCategory(s.category),
      confidence: s.confidence,
    })),
    recommended_action: r.recommended_action,
    reasoning: r.reasoning,

    // Real engine signals (replace the impossible citizen-priority mismatch).
    triage_score: r.triage_score,
    needs_review: r.needs_review,
    sla_days: r.sla_days,       // recommended handling window, by priority
    due_date: r.due_date,       // submission_date + sla_days
    confidence: r.confidence,
    labeled_category: prettyCategory(r.labeled_category),

    status: r.action_status,
    status_history: r.status_history || [],       // [{status, changed_at}] timeline
    citizen_priority: r.citizen_priority || null,  // only set for citizen-submitted complaints
    violation_report: r.violation_report || null,  // LLM MoH report, generated on demand
    attachments: r.attachments || [],              // filed documents [{filename, size_kb, url}]
    establishment,
  };
}

async function getJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

export async function fetchComplaints() {
  const data = await getJSON(`${API}/complaints`);
  return data.complaints.map(adaptComplaint);
}

export async function fetchEstablishments() {
  const data = await getJSON(`${API}/establishments`);
  return data.establishments; // shape already matches the UI
}

export async function fetchSummary() {
  return getJSON(`${API}/summary`);
}

export async function fetchStatuses() {
  const data = await getJSON(`${API}/statuses`);
  return data.statuses;
}

export async function submitComplaint(payload) {
  const r = await getJSON(`${API}/complaints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return adaptComplaint(r);
}

export async function generateReport(id) {
  const data = await getJSON(`${API}/complaints/${id}/report`, { method: "POST" });
  return data.report;
}

export async function postAction(id, status) {
  return getJSON(`${API}/complaints/${id}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}
