// Supervisor dashboard — vanilla JS, no build step, no local/session storage.
// All state lives in memory and on the backend.

const API = "/api";
const ZONE_ICON = { GREEN: "🟢", YELLOW: "🟡", RED: "🔴", UNKNOWN: "⚪" };
const STATUS_CLASS = {
  "Assigned to Inspector": "s-assigned",
  "Under Review": "s-review",
  "Resolved": "s-resolved",
  "Unassigned": "",
};

let allComplaints = []; // current server-filtered set
let statuses = ["Unassigned", "Assigned to Inspector", "Under Review", "Resolved"];

// ---- Data loading ---------------------------------------------------------
async function loadSummary() {
  const s = await fetch(`${API}/summary`).then((r) => r.json());
  document.getElementById("accuracyVal").textContent =
    (s.classifier_test_accuracy * 100).toFixed(1) + "%";

  const pc = s.priority_counts;
  document.getElementById("priorityCards").innerHTML = [
    card("crit", pc.CRITICAL, "Critical"),
    card("high", pc.HIGH, "High"),
    card("med", pc.MEDIUM, "Medium"),
    card("low", pc.LOW, "Low"),
  ].join("");

  const zd = s.zone_distribution;
  document.getElementById("zoneCards").innerHTML = [
    card("green", zd.GREEN, "🟢 Green"),
    card("yellow", zd.YELLOW, "🟡 Yellow"),
    card("red", zd.RED, "🔴 Red"),
  ].join("");

  document.getElementById("attentionCards").innerHTML = [
    card("review", s.needs_review_count, "Needs review"),
    card("", s.unmatched_count, "Unmatched"),
    card("", s.total_complaints, "Total"),
  ].join("");
}

function card(cls, num, lbl) {
  return `<div class="stat-card ${cls}"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`;
}

async function loadProvinces() {
  // Derive province list from the full complaint set (one-time).
  const data = await fetch(`${API}/complaints`).then((r) => r.json());
  const provinces = [...new Set(data.complaints.map((c) => c.province))].sort();
  const sel = document.getElementById("filterProvince");
  provinces.forEach((p) => {
    const o = document.createElement("option");
    o.value = p; o.textContent = p; sel.appendChild(o);
  });
}

function buildQuery() {
  const params = new URLSearchParams();
  const priority = document.getElementById("filterPriority").value;
  const province = document.getElementById("filterProvince").value;
  const zone = document.getElementById("filterZone").value;
  const review = document.getElementById("filterReview").checked;
  if (priority) params.set("priority", priority);
  if (province) params.set("province", province);
  if (zone) params.set("zone", zone);
  if (review) params.set("needs_review", "true");
  return params.toString();
}

async function loadComplaints() {
  const q = buildQuery();
  const data = await fetch(`${API}/complaints?${q}`).then((r) => r.json());
  allComplaints = data.complaints;
  document.getElementById("resultCount").textContent =
    `${data.count} complaint${data.count === 1 ? "" : "s"}`;
  renderList();
}

// ---- Rendering ------------------------------------------------------------
function renderList() {
  const root = document.getElementById("complaintList");
  if (allComplaints.length === 0) {
    root.innerHTML = `<div class="empty">No complaints match the current filters.</div>`;
    return;
  }
  root.innerHTML = allComplaints.map(rowHtml).join("");
}

function rowHtml(c) {
  const zone = `${ZONE_ICON[c.zone] || "⚪"} ${c.zone}`;
  const reviewTag = c.needs_review
    ? `<span class="review-tag" title="Low classifier confidence (${(c.confidence * 100).toFixed(0)}%)">⚠ NEEDS REVIEW</span>`
    : "";
  const options = statuses
    .map((s) => `<option value="${s}" ${s === c.action_status ? "selected" : ""}>${s}</option>`)
    .join("");

  return `
  <div class="complaint ${c.needs_review ? "review" : ""}" id="c-${c.complaint_id}">
    <div class="row-main" onclick="toggle('${c.complaint_id}')">
      <span><span class="badge ${c.priority_category}">${c.priority_category}</span></span>
      <span class="score-pill">${c.triage_score}</span>
      <span><span class="est-name">${esc(c.establishment_name)}</span>
        <span class="zone-badge">${zone}</span>${reviewTag}</span>
      <span class="cat-text">${c.predicted_category}<br><small>${esc(c.province)}</small></span>
      <span class="action-text">${esc(c.recommended_action)}</span>
      <span onclick="event.stopPropagation()">
        <select class="status-select ${STATUS_CLASS[c.action_status] || ""}"
                onchange="setStatus('${c.complaint_id}', this.value, this)">
          ${options}
        </select>
      </span>
    </div>
    <div class="detail">
      <h4>Why this triage (reasoning)</h4>
      <div class="reasoning">${esc(c.reasoning)}</div>
      <div class="meta-grid">
        <div><span>Predicted category:</span> ${c.predicted_category}
             (${(c.confidence * 100).toFixed(0)}% confidence)</div>
        <div><span>Labeled category:</span> ${c.labeled_category}</div>
        <div><span>Zone:</span> ${zone}</div>
        <div><span>Violations:</span> ${c.violations ?? "—"}</div>
        <div><span>Open complaints:</span> ${c.open_complaints ?? "—"}</div>
        <div><span>Last inspection:</span> ${c.last_inspection ?? "—"}</div>
        <div><span>Sector:</span> ${c.sector ?? "—"}</div>
      </div>
      <h4>Complaint (${c.complaint_id} · ${esc(c.citizen_name)} · ${c.submission_date})</h4>
      <div class="message-text">${esc(c.message)}</div>
    </div>
  </div>`;
}

function toggle(id) {
  document.getElementById(`c-${id}`).classList.toggle("open");
}

// ---- Actions --------------------------------------------------------------
async function setStatus(id, value, selectEl) {
  const res = await fetch(`${API}/complaints/${id}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: value }),
  });
  if (!res.ok) {
    alert("Failed to update status");
    return;
  }
  // Update local copy + select styling without a full reload.
  const c = allComplaints.find((x) => x.complaint_id === id);
  if (c) c.action_status = value;
  selectEl.className = "status-select " + (STATUS_CLASS[value] || "");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// ---- Wire up --------------------------------------------------------------
["filterPriority", "filterProvince", "filterZone"].forEach((id) =>
  document.getElementById(id).addEventListener("change", loadComplaints));
document.getElementById("filterReview").addEventListener("change", loadComplaints);
document.getElementById("clearFilters").addEventListener("click", () => {
  document.getElementById("filterPriority").value = "";
  document.getElementById("filterProvince").value = "";
  document.getElementById("filterZone").value = "";
  document.getElementById("filterReview").checked = false;
  loadComplaints();
});

(async function init() {
  const st = await fetch(`${API}/statuses`).then((r) => r.json()).catch(() => null);
  if (st && st.statuses) statuses = st.statuses;
  await loadSummary();
  await loadProvinces();
  await loadComplaints();
})();
