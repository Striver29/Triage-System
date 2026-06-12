import React, { useState, useMemo, useEffect } from "react";
import {
  AlertTriangle, MapPin, Building2, Phone, User, Calendar,
  ChevronRight, X, Filter, ArrowUpDown, ShieldAlert,
  ShoppingBag, Flame, Sparkles, BadgeAlert, Users, LayoutGrid,
  ClipboardList, BarChart3, FileText, Gauge, FilePlus2, Send, CheckCircle2,
  Loader2, Scale, Search
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell, PieChart, Pie, Legend
} from "recharts";
import { MapContainer, TileLayer, Circle, Tooltip as MapTooltip } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import {
  fetchComplaints, fetchEstablishments, fetchSummary, postAction, submitComplaint,
  generateReport,
} from "./api";

/* ============================================================
   Data comes live from the FastAPI triage backend via ./api.js.
   Each complaint already carries the engine's output:
   ai_priority, category, triage_score, recommended_action,
   reasoning, and the needs_review (low-confidence) flag.
   ============================================================ */

const PRIORITY_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };

const STATUS_OPTIONS = ["New", "Assigned to Inspector", "Under Review", "Resolved", "Redirected"];

// The reviewer workflow in order; "Redirected" is a terminal branch off it.
const STATUS_FLOW = ["New", "Assigned to Inspector", "Under Review", "Resolved"];

const PRIORITY_STYLES = {
  Critical: { bg: "#FBEAE9", text: "#B3261E", dot: "#B3261E" },
  High: { bg: "#FEF3E2", text: "#B45309", dot: "#D97706" },
  Medium: { bg: "#FEF9E7", text: "#92710A", dot: "#CA8A04" },
  Low: { bg: "#EAF6EC", text: "#1E6B30", dot: "#15803D" },
};

const ZONE_STYLES = {
  RED: { bg: "#FBEAE9", text: "#B3261E", label: "RED" },
  YELLOW: { bg: "#FEF9E7", text: "#92710A", label: "YELLOW" },
  GREEN: { bg: "#EAF6EC", text: "#1E6B30", label: "GREEN" },
};

const CATEGORY_META = {
  "Food Safety": { icon: Flame, color: "#B3261E" },
  "Hygiene Violation": { icon: Sparkles, color: "#92710A" },
  "Price Fraud": { icon: ShoppingBag, color: "#1B5E8C" },
  "Licensing": { icon: BadgeAlert, color: "#6B3FA0" },
  "Service Quality": { icon: Users, color: "#5E6A60" },
  "Unsafe Goods": { icon: ShieldAlert, color: "#B3261E" },
  "Other": { icon: AlertTriangle, color: "#5E6A60" },
};

/* ============================================================
   HELPERS
   ============================================================ */

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Days from today until the ISO date (negative = past), comparing calendar days.
function daysUntil(iso) {
  if (!iso) return null;
  const due = new Date(iso); due.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((due - today) / 86400000);
}

/* ============================================================
   SHARED COMPONENTS
   ============================================================ */

// Recommended-timeline chip: when this complaint should be addressed by,
// derived from its priority band (Critical 1d / High 3d / Medium 7d / Low 14d).
function DueChip({ complaint, size = "md" }) {
  if (!complaint.due_date) return null;
  const closed = complaint.status === "Resolved" || complaint.status === "Redirected";
  const d = daysUntil(complaint.due_date);
  let bg = "#EAF6EC", text = "#1E6B30", label;
  if (closed) {
    label = complaint.status;
    bg = "#ECEFE5"; text = "#5E6A60";
  } else if (d < 0) {
    label = `Overdue ${-d}d`; bg = "#FBEAE9"; text = "#B3261E";
  } else if (d === 0) {
    label = "Due today"; bg = "#FEF3E2"; text = "#B45309";
  } else {
    label = `Due in ${d}d`;
    if (d <= 2) { bg = "#FEF9E7"; text = "#92710A"; }
  }
  const sizeClasses = size === "lg" ? "text-sm px-3 py-1.5" : "text-xs px-2 py-1";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-semibold ${sizeClasses}`}
      style={{ backgroundColor: bg, color: text }}
      title={`Recommended handling window: ${complaint.sla_days} day${complaint.sla_days !== 1 ? "s" : ""} from submission — due ${formatDate(complaint.due_date)}`}
    >
      <Calendar size={size === "lg" ? 13 : 11} strokeWidth={2.5} />
      {label}
    </span>
  );
}

function PriorityBadge({ level, size = "md" }) {
  const s = PRIORITY_STYLES[level] || PRIORITY_STYLES.Low;
  const sizeClasses = size === "lg" ? "text-sm px-3 py-1.5" : "text-xs px-2.5 py-1";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold tracking-wide ${sizeClasses}`}
      style={{ backgroundColor: s.bg, color: s.text }}
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.dot }} />
      {level}
    </span>
  );
}

function ZoneBadge({ zone, size = "md" }) {
  if (!zone) return null;
  const s = ZONE_STYLES[zone] || ZONE_STYLES.GREEN;
  const sizeClasses = size === "lg" ? "text-sm px-3 py-1.5" : "text-xs px-2 py-0.5";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-bold tracking-wider border ${sizeClasses}`}
      style={{ backgroundColor: s.bg, color: s.text, borderColor: s.text + "30" }}
      title={`${zone} zone`}
    >
      {/* Cedar-seal signature mark */}
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2 L18 12 L14 12 L18 20 L6 20 L10 12 L6 12 Z" fill={s.text} />
      </svg>
      {s.label}
    </span>
  );
}

function CategoryBadge({ category, size = "md" }) {
  const baseName = category.replace(/\s*\(\d+\)\s*$/, ""); // strip "(n)" suffix used in breakdowns
  const meta = CATEGORY_META[baseName] || CATEGORY_META.Other;
  const Icon = meta.icon;
  const sizeClasses = size === "lg" ? "text-sm px-3 py-1.5" : "text-xs px-2.5 py-1";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium border ${sizeClasses}`}
      style={{ color: meta.color, borderColor: meta.color + "35", backgroundColor: meta.color + "0F" }}
    >
      <Icon size={size === "lg" ? 14 : 12} strokeWidth={2.25} />
      {category}
    </span>
  );
}

// Secondary issues in a conflated complaint — the main category stays single;
// these are the other classes the classifier scored above its threshold.
function SubcategoryBadges({ subs, showConfidence = false }) {
  if (!subs || subs.length === 0) return null;
  return subs.map((s) => (
    <span
      key={s.category}
      className="inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full border border-dashed"
      style={{ color: "#5E6A60", borderColor: "#5E6A6060", backgroundColor: "#5E6A6008" }}
      title={`Secondary issue — ${Math.round(s.confidence * 100)}% classifier probability`}
    >
      + {s.category}{showConfidence ? ` · ${Math.round(s.confidence * 100)}%` : ""}
    </span>
  ));
}

// Low classifier-confidence flag — the engine's "needs human review" signal.
function NeedsReviewFlag({ confidence }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md"
      style={{ backgroundColor: "#FFF1C9", color: "#8A6500" }}
      title={`Low classifier confidence (${Math.round((confidence ?? 0) * 100)}%) — verify the category before acting`}
    >
      <AlertTriangle size={12} strokeWidth={2.5} />
      Needs human review
    </span>
  );
}

// Citizen-stated vs AI priority. Only meaningful for citizen-submitted complaints
// (the bundled dataset has no citizen priority, so `citizen` is null there).
function MismatchFlag({ citizen, ai }) {
  if (!citizen || citizen === ai) return null;
  const order = { Critical: 0, High: 1, Medium: 2, Low: 3 };
  const aiHigher = order[ai] < order[citizen];
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md"
      style={{ backgroundColor: "#14432B0F", color: "#14432B" }}
      title={`Citizen rated this ${citizen}; AI assessed it as ${ai}`}
    >
      <AlertTriangle size={12} strokeWidth={2.5} />
      Mismatch: citizen said {citizen} {aiHigher ? "(AI higher)" : "(AI lower)"}
    </span>
  );
}

// Compact 0–100 triage score chip, coloured by priority band.
function ScorePill({ score, level }) {
  const s = PRIORITY_STYLES[level] || PRIORITY_STYLES.Low;
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-md tabular-nums"
      style={{ backgroundColor: s.bg, color: s.text }}
      title="Triage score (0–100)"
    >
      <Gauge size={12} strokeWidth={2.5} />
      {score}
    </span>
  );
}

// LLM-generated Ministry of Health violation report, created on demand per complaint.
const SEVERITY_STYLES = {
  Critical: { bg: "#FBEAE9", text: "#B3261E" },
  Major: { bg: "#FEF3E2", text: "#B45309" },
  Minor: { bg: "#FEF9E7", text: "#92710A" },
};

function ViolationReportSection({ complaint, onGenerate, onStatusChange }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const report = complaint.violation_report;

  const generate = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onGenerate(complaint.id);
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#14432B]/8 p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#14432B] uppercase tracking-wide flex items-center gap-2">
          <Scale size={15} /> MoH violation report
        </h3>
        {report && (
          <span className="text-xs text-[#5E6A60]">Recommended priority:</span>
        )}
        {report && <PriorityBadge level={report.recommended_priority} />}
      </div>

      {!report && (
        <>
          <p className="text-sm text-[#5E6A60]">
            Generates an AI report mapping this complaint to the Ministry of Health
            food-safety protocols it likely violates, with citations and evidence.
          </p>
          <button
            onClick={generate}
            disabled={busy}
            className="inline-flex items-center gap-2 self-start bg-[#14432B] text-white text-sm font-semibold rounded-lg px-4 py-2 hover:bg-[#0E3220] disabled:opacity-60 transition-colors"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            {busy ? "Analyzing complaint…" : "Generate report"}
          </button>
          {err && <div className="text-sm text-[#B3261E]">{err}</div>}
        </>
      )}

      {report && (
        <>
          {/* Ministry redirection ruling (older cached reports may lack it) */}
          {report.jurisdiction && !report.jurisdiction.within_moet_mandate && (
            <div className="rounded-lg border p-3 flex flex-col gap-2" style={{ backgroundColor: "#FEF3E2", borderColor: "#B4530940" }}>
              <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: "#B45309" }}>
                <Send size={14} />
                Out of MOET mandate — belongs to {report.jurisdiction.redirect_ministry || "another ministry"}
              </div>
              <p className="text-sm text-[#36443B]">{report.jurisdiction.reason}</p>
              {complaint.status !== "Redirected" && (
                <button
                  onClick={() => onStatusChange(complaint.id, "Redirected")}
                  className="self-start text-sm font-semibold rounded-lg px-3 py-1.5 text-white transition-colors"
                  style={{ backgroundColor: "#B45309" }}
                >
                  Mark as Redirected
                </button>
              )}
            </div>
          )}

          <p className="text-sm text-[#36443B] leading-relaxed">{report.summary}</p>

          {report.recommended_priority !== complaint.ai_priority && (
            <MismatchNote label="report" other={report.recommended_priority} ai={complaint.ai_priority} />
          )}

          <div className="flex flex-col gap-2">
            {report.violations.map((v, i) => {
              const s = SEVERITY_STYLES[v.severity] || SEVERITY_STYLES.Minor;
              return (
                <div key={i} className="rounded-lg border border-[#14432B]/8 bg-[#F4F1E7] p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-[#14432B]">{v.protocol}</span>
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-md"
                      style={{ backgroundColor: s.bg, color: s.text }}
                    >
                      {v.severity}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#1B5E8C]">{v.reference}</div>
                  <p className="text-sm text-[#36443B] italic">“{v.evidence}”</p>
                  <p className="text-sm text-[#36443B]">
                    <span className="font-semibold text-[#14432B]">Required action: </span>
                    {v.required_action}
                  </p>
                </div>
              );
            })}
            {report.violations.length === 0 && (
              <p className="text-sm text-[#5E6A60]">
                No specific protocol violations could be substantiated from the complaint text.
              </p>
            )}
          </div>

          {report.inspector_notes && (
            <p className="text-sm text-[#5E6A60]">
              <span className="font-semibold text-[#14432B]">Inspector notes: </span>
              {report.inspector_notes}
            </p>
          )}
          <p className="text-xs text-[#5E6A60] border-t border-[#14432B]/8 pt-2">
            AI-generated to assist the inspector — not a legal determination. Verify on site.
          </p>
        </>
      )}
    </div>
  );
}

// Small inline note when two priority assessments disagree.
function MismatchNote({ label, other, ai }) {
  return (
    <div
      className="text-xs font-semibold px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 self-start"
      style={{ backgroundColor: "#14432B0F", color: "#14432B" }}
    >
      <AlertTriangle size={12} strokeWidth={2.5} />
      The {label} rates this {other}, but the triage engine assigned {ai}.
    </div>
  );
}

/* ============================================================
   STATUS TRACKER — reviewer workflow stepper + timestamped history
   ============================================================ */

function StatusTracker({ complaint }) {
  const redirected = complaint.status === "Redirected";
  const currentIdx = STATUS_FLOW.indexOf(complaint.status);
  const history = complaint.status_history || [];

  return (
    <div className="rounded-xl border border-[#14432B]/8 p-4 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-semibold text-[#14432B] uppercase tracking-wide">Review progress</h3>
        <DueChip complaint={complaint} />
      </div>

      {/* Recommended handling timeline */}
      {complaint.due_date && (
        <p className="text-sm text-[#36443B]">
          Submitted <span className="font-semibold">{formatDate(complaint.submitted_at)}</span> as a{" "}
          <span className="font-semibold">{complaint.ai_priority}</span> priority — recommended to be
          addressed within <span className="font-semibold">{complaint.sla_days} day{complaint.sla_days !== 1 ? "s" : ""}</span>,
          i.e. by <span className="font-semibold">{formatDate(complaint.due_date)}</span>.
        </p>
      )}

      {redirected ? (
        <div
          className="text-sm font-semibold px-3 py-2 rounded-lg inline-flex items-center gap-2 self-start"
          style={{ backgroundColor: "#FEF3E2", color: "#B45309" }}
        >
          <Send size={14} /> Redirected to another ministry — out of MOET's mandate.
        </div>
      ) : (
        <div className="flex items-center">
          {STATUS_FLOW.map((step, i) => {
            const done = i < currentIdx;
            const active = i === currentIdx;
            return (
              <React.Fragment key={step}>
                {i > 0 && (
                  <div className="flex-1 h-0.5 mx-1" style={{ backgroundColor: done || active ? "#14432B" : "#DCE3D7" }} />
                )}
                <div className="flex flex-col items-center gap-1 shrink-0" style={{ width: 86 }}>
                  <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2"
                    style={{
                      backgroundColor: done || active ? "#14432B" : "#FFFFFF",
                      borderColor: done || active ? "#14432B" : "#C9D2C5",
                      color: done || active ? "#FFFFFF" : "#5E6A60",
                    }}
                  >
                    {done ? <CheckCircle2 size={14} /> : i + 1}
                  </div>
                  <span
                    className="text-[10px] font-semibold text-center leading-tight"
                    style={{ color: active ? "#14432B" : "#5E6A60" }}
                  >
                    {step}
                  </span>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {history.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t border-[#14432B]/8 pt-3">
          <span className="text-xs font-semibold text-[#5E6A60] uppercase tracking-wider">History</span>
          {history.map((h, i) => (
            <div key={i} className="flex items-center gap-2 text-sm text-[#36443B]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#14432B] shrink-0" />
              <span className="font-medium">{h.status}</span>
              <span className="text-xs text-[#5E6A60]">{formatDateTime(h.changed_at)}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-[#5E6A60]">No status changes recorded yet.</p>
      )}
    </div>
  );
}

function StatusDropdown({ status, onChange }) {
  return (
    <select
      value={status}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      className="text-xs font-semibold rounded-full px-2.5 py-1.5 border border-[#14432B]/15 bg-white text-[#14432B] focus:outline-none focus:ring-2 focus:ring-[#14432B]/30 cursor-pointer"
    >
      {STATUS_OPTIONS.map((opt) => (
        <option key={opt} value={opt}>{opt}</option>
      ))}
    </select>
  );
}

function StatCard({ label, value, accent }) {
  const color = accent || "#14432B";
  return (
    <div className="bg-white rounded-lg border border-[#14432B]/10 shadow-sm overflow-hidden">
      <div className="h-1" style={{ backgroundColor: color }} />
      <div className="p-4 flex flex-col gap-1.5">
        <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-[#5E6A60]">{label}</span>
        <span className="text-3xl font-bold leading-none tabular-nums" style={{ color, fontFamily: "'Fraunces', Georgia, serif" }}>
          {value}
        </span>
      </div>
    </div>
  );
}

// Small red directorate-style kicker line shown above page titles.
function PageKicker({ children }) {
  return (
    <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#9E1B32] mb-1">{children}</div>
  );
}

/* ============================================================
   FILTER BAR
   ============================================================ */

function FilterBar({ filters, setFilters, provinces, categories }) {
  const update = (key, val) => setFilters((f) => ({ ...f, [key]: val }));

  const selectClass =
    "text-sm rounded-lg border border-[#14432B]/15 bg-white px-3 py-2 text-[#14432B] focus:outline-none focus:ring-2 focus:ring-[#14432B]/25 cursor-pointer";

  return (
    <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-[#14432B]/8 p-3 shadow-sm">
      <div className="flex items-center gap-2 text-[#5E6A60] text-sm font-semibold pr-1">
        <Filter size={15} />
        Filters
      </div>

      <div className="relative flex-1 min-w-[200px]">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5E6A60]" />
        <input
          type="search"
          className="w-full text-sm rounded-lg border border-[#14432B]/15 bg-white pl-8 pr-3 py-2 text-[#14432B] focus:outline-none focus:ring-2 focus:ring-[#14432B]/25"
          placeholder="Search ID, text, establishment, citizen…"
          value={filters.search}
          onChange={(e) => update("search", e.target.value)}
        />
      </div>

      <select className={selectClass} value={filters.priority} onChange={(e) => update("priority", e.target.value)}>
        <option value="All">Priority: All</option>
        {Object.keys(PRIORITY_ORDER).map((p) => <option key={p} value={p}>{p}</option>)}
      </select>

      <select className={selectClass} value={filters.category} onChange={(e) => update("category", e.target.value)}>
        <option value="All">Category: All</option>
        {categories.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>

      <select className={selectClass} value={filters.province} onChange={(e) => update("province", e.target.value)}>
        <option value="All">Province: All</option>
        {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>

      <select className={selectClass} value={filters.zone} onChange={(e) => update("zone", e.target.value)}>
        <option value="All">Zone: All</option>
        <option value="RED">RED</option>
        <option value="YELLOW">YELLOW</option>
        <option value="GREEN">GREEN</option>
      </select>

      <select className={selectClass} value={filters.status} onChange={(e) => update("status", e.target.value)}>
        <option value="All">Status: All</option>
        {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>

      <select className={selectClass} value={filters.reviewOnly} onChange={(e) => update("reviewOnly", e.target.value)}>
        <option value="All">Review: All</option>
        <option value="Yes">Needs review only</option>
      </select>

      <div className="flex-1 min-w-[160px]" />

      <button
        className="flex items-center gap-1.5 text-sm font-semibold text-[#14432B] border border-[#14432B]/15 rounded-lg px-3 py-2 hover:bg-[#14432B]/5 transition-colors"
        onClick={() => setFilters((f) => ({ ...f, sort: f.sort === "priority" ? "score" : "priority" }))}
      >
        <ArrowUpDown size={14} />
        Sort: {filters.sort === "priority" ? "Priority" : "Triage score"}
      </button>
    </div>
  );
}

/* ============================================================
   COMPLAINT CARD
   ============================================================ */

function ComplaintCard({ complaint, onOpen, onStatusChange }) {
  return (
    <div
      onClick={() => onOpen(complaint)}
      className="bg-white rounded-lg border border-[#14432B]/10 p-4 shadow-sm hover:shadow-md hover:border-[#14432B]/25 transition-all cursor-pointer flex flex-col gap-3"
      style={{
        borderLeft: `4px solid ${
          complaint.needs_review
            ? "#E8A700"
            : (PRIORITY_STYLES[complaint.ai_priority] || PRIORITY_STYLES.Low).dot
        }`,
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#5E6A60] font-medium mb-1">
            <span>{complaint.id}</span>
            <span>·</span>
            <Calendar size={12} />
            <span>{formatDate(complaint.submitted_at)}</span>
          </div>
          <h3 className="font-semibold text-[#14432B] text-base leading-snug truncate" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
            {complaint.subject}
          </h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ScorePill score={complaint.triage_score} level={complaint.ai_priority} />
          <PriorityBadge level={complaint.ai_priority} />
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap text-sm text-[#36443B]">
        <span className="inline-flex items-center gap-1">
          <MapPin size={13} className="text-[#5E6A60]" />
          {complaint.province}
        </span>
        <span className="text-[#C9D2C5]">|</span>
        <span className="inline-flex items-center gap-1.5">
          <Building2 size={13} className="text-[#5E6A60]" />
          {complaint.purchase_place}
          {complaint.establishment && <ZoneBadge zone={complaint.establishment.zone} />}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <CategoryBadge category={complaint.category} />
        <SubcategoryBadges subs={complaint.subcategories} />
        <DueChip complaint={complaint} />
        {complaint.attachments?.length > 0 && (
          <span
            className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md"
            style={{ backgroundColor: "#14432B0F", color: "#14432B" }}
            title={complaint.attachments.map((a) => a.filename).join(", ")}
          >
            <FileText size={11} strokeWidth={2.5} />
            {complaint.attachments.length} document{complaint.attachments.length !== 1 ? "s" : ""}
          </span>
        )}
        {complaint.needs_review && <NeedsReviewFlag confidence={complaint.confidence} />}
        <MismatchFlag citizen={complaint.citizen_priority} ai={complaint.ai_priority} />
      </div>

      {complaint.recommended_action && (
        <p className="text-sm text-[#36443B] bg-[#F4F1E7] rounded-lg px-3 py-2 border border-[#14432B]/5">
          <span className="font-semibold text-[#14432B]">Recommended: </span>
          {complaint.recommended_action}
        </p>
      )}

      <div className="flex items-center justify-between mt-1">
        <StatusDropdown status={complaint.status} onChange={(val) => onStatusChange(complaint.id, val)} />
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#14432B] group-hover:underline">
          Details <ChevronRight size={14} />
        </span>
      </div>
    </div>
  );
}

/* ============================================================
   COMPLAINT DETAIL (Modal)
   ============================================================ */

function ComplaintDetail({ complaint, onClose, onStatusChange, onViewEstablishment, onGenerateReport }) {
  if (!complaint) return null;
  const est = complaint.establishment;
  const confPct = Math.round((complaint.confidence ?? 0) * 100);

  return (
    <div className="fixed inset-0 bg-[#14432B]/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-[#14432B]/8 px-6 py-4 flex items-start justify-between gap-4 rounded-t-2xl">
          <div>
            <div className="text-xs font-semibold text-[#5E6A60] mb-1">{complaint.id} · Submitted {formatDateTime(complaint.submitted_at)}</div>
            <h2 className="text-xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
              {complaint.subject}
            </h2>
          </div>
          <button onClick={onClose} className="text-[#5E6A60] hover:text-[#14432B] hover:bg-[#14432B]/5 rounded-lg p-1.5 transition-colors shrink-0">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-6">
          {/* Priority + category row */}
          <div className="flex items-center gap-3 flex-wrap">
            <PriorityBadge level={complaint.ai_priority} size="lg" />
            <CategoryBadge category={complaint.category} size="lg" />
            <SubcategoryBadges subs={complaint.subcategories} showConfidence />
            <DueChip complaint={complaint} size="lg" />
            {complaint.needs_review && <NeedsReviewFlag confidence={complaint.confidence} />}
            <MismatchFlag citizen={complaint.citizen_priority} ai={complaint.ai_priority} />
          </div>

          {/* Triage engine output: priority, score, classifier confidence —
              plus the citizen's own rating when they provided one. */}
          <div className={`grid gap-3 ${complaint.citizen_priority ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
            <div className="rounded-xl border border-[#14432B]/8 p-4" style={{ backgroundColor: PRIORITY_STYLES[complaint.ai_priority].bg + "60" }}>
              <div className="text-xs uppercase font-semibold text-[#5E6A60] tracking-wider mb-1">AI priority</div>
              <PriorityBadge level={complaint.ai_priority} />
            </div>
            {complaint.citizen_priority && (
              <div className="rounded-xl border border-[#14432B]/8 p-4 bg-[#F4F1E7]">
                <div className="text-xs uppercase font-semibold text-[#5E6A60] tracking-wider mb-1">Citizen priority</div>
                <PriorityBadge level={complaint.citizen_priority} />
              </div>
            )}
            <div className="rounded-xl border border-[#14432B]/8 p-4 bg-[#F4F1E7]">
              <div className="text-xs uppercase font-semibold text-[#5E6A60] tracking-wider mb-1">Triage score</div>
              <div className="text-2xl font-bold text-[#14432B] tabular-nums">{complaint.triage_score}<span className="text-sm text-[#5E6A60]"> / 100</span></div>
            </div>
            <div className="rounded-xl border border-[#14432B]/8 p-4 bg-[#F4F1E7]">
              <div className="text-xs uppercase font-semibold text-[#5E6A60] tracking-wider mb-1">Classifier confidence</div>
              <div className="text-2xl font-bold tabular-nums" style={{ color: complaint.needs_review ? "#B45309" : "#1E6B30" }}>
                {confPct}%
              </div>
            </div>
          </div>

          {complaint.citizen_priority && complaint.citizen_priority !== complaint.ai_priority && (
            <MismatchNote label="citizen" other={complaint.citizen_priority} ai={complaint.ai_priority} />
          )}

          {/* Full message */}
          <div>
            <h3 className="text-sm font-semibold text-[#14432B] mb-2 uppercase tracking-wide">Complaint details</h3>
            <p className="text-[#36443B] leading-relaxed whitespace-pre-line">{complaint.message}</p>
          </div>

          {/* AI reasoning */}
          <div className="rounded-xl border border-[#14432B]/8 p-4 bg-[#EEF4EC]">
            <h3 className="text-sm font-semibold text-[#14432B] mb-2 uppercase tracking-wide flex items-center gap-2">
              <Sparkles size={15} /> AI reasoning
            </h3>
            <p className="text-sm text-[#36443B] leading-relaxed">{complaint.reasoning}</p>
          </div>

          {/* Recommended action */}
          <div className="rounded-xl border border-[#14432B]/15 p-4 bg-white">
            <h3 className="text-sm font-semibold text-[#14432B] mb-1 uppercase tracking-wide">Recommended action</h3>
            <p className="text-sm text-[#36443B]">{complaint.recommended_action}</p>
          </div>

          {/* Reviewer workflow: stepper + timestamped history */}
          <StatusTracker complaint={complaint} />

          {/* LLM Ministry of Health violation report */}
          <ViolationReportSection complaint={complaint} onGenerate={onGenerateReport} onStatusChange={onStatusChange} />

          {/* Supplementary documents filed under this complaint */}
          {complaint.attachments && complaint.attachments.length > 0 && (
            <div className="rounded-xl border border-[#14432B]/8 p-4 flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-[#14432B] uppercase tracking-wide flex items-center gap-2">
                <FileText size={15} /> Attached documents
              </h3>
              {complaint.attachments.map((a) => (
                <a
                  key={a.filename}
                  href={a.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#14432B]/10 bg-[#F4F1E7] px-3 py-2.5 hover:border-[#14432B]/30 hover:bg-[#ECEFE5] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "#9E1B32" }}>
                      <FileText size={15} className="text-white" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#14432B] truncate">{a.filename}</span>
                      <span className="block text-xs text-[#5E6A60]">PDF · {a.size_kb} KB · official document</span>
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-[#1B5E8C] shrink-0">Open →</span>
                </a>
              ))}
            </div>
          )}

          {/* Citizen contact + complaint meta */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2 text-[#36443B]"><User size={14} className="text-[#5E6A60]" /> {complaint.citizen_name || "—"}</div>
            <div className="flex items-center gap-2 text-[#36443B]"><Phone size={14} className="text-[#5E6A60]" /> {complaint.telephone}</div>
            <div className="flex items-center gap-2 text-[#36443B]"><MapPin size={14} className="text-[#5E6A60]" /> {complaint.province}</div>
            <div className="flex items-center gap-2 text-[#36443B]"><FileText size={14} className="text-[#5E6A60]" /> Predicted: {complaint.category} · labelled: {complaint.labeled_category}</div>
          </div>

          {/* Establishment context */}
          {est ? (
            <div className="rounded-xl border border-[#14432B]/8 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#14432B] uppercase tracking-wide">Establishment</h3>
                <ZoneBadge zone={est.zone} size="lg" />
              </div>
              <div className="flex items-center gap-2">
                <Building2 size={18} className="text-[#14432B]" />
                <span className="font-semibold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>{est.name}</span>
              </div>
              <div className="grid grid-cols-4 gap-3 text-center">
                <div className="bg-[#F4F1E7] rounded-lg py-2">
                  <div className="text-lg font-bold text-[#14432B]">{est.violations}</div>
                  <div className="text-xs text-[#5E6A60]">Violations</div>
                </div>
                <div className="bg-[#F4F1E7] rounded-lg py-2">
                  <div className="text-lg font-bold text-[#14432B]">{est.open_complaints}</div>
                  <div className="text-xs text-[#5E6A60]">Open complaints</div>
                </div>
                <div className="bg-[#F4F1E7] rounded-lg py-2 col-span-2">
                  <div className="text-sm font-bold text-[#14432B]">{formatDate(est.last_inspection)}</div>
                  <div className="text-xs text-[#5E6A60]">Last inspection</div>
                </div>
              </div>
              <button
                onClick={() => onViewEstablishment(est)}
                className="text-sm font-semibold text-[#1B5E8C] hover:underline self-start"
              >
                View establishment profile →
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#14432B]/15 p-4 text-sm text-[#5E6A60]">
              No matching establishment record found for "{complaint.purchase_place}" — triaged on complaint content alone (zone unknown).
            </div>
          )}

          {/* Action bar */}
          <div className="flex items-center justify-between border-t border-[#14432B]/8 pt-4">
            <span className="text-sm font-semibold text-[#14432B]">Update status</span>
            <StatusDropdown status={complaint.status} onChange={(val) => onStatusChange(complaint.id, val)} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   PAGE 1: COMPLAINTS QUEUE
   ============================================================ */

function QueuePage({ complaints, onOpen, onStatusChange, initialProvince }) {
  const [filters, setFilters] = useState({
    priority: "All", category: "All", province: initialProvince || "All", zone: "All",
    status: "All", reviewOnly: "All", sort: "priority", search: "",
  });

  const provinces = useMemo(() => [...new Set(complaints.map((c) => c.province))].sort(), [complaints]);
  const categories = useMemo(() => [...new Set(complaints.map((c) => c.category))].sort(), [complaints]);

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    let list = complaints.filter((c) => {
      if (q) {
        const haystack = [
          c.id, c.subject, c.message, c.purchase_place, c.citizen_name,
          c.province, c.category, c.telephone,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (filters.priority !== "All" && c.ai_priority !== filters.priority) return false;
      if (filters.category !== "All" && c.category !== filters.category) return false;
      if (filters.province !== "All" && c.province !== filters.province) return false;
      if (filters.zone !== "All" && (!c.establishment || c.establishment.zone !== filters.zone)) return false;
      if (filters.status !== "All" && c.status !== filters.status) return false;
      if (filters.reviewOnly === "Yes" && !c.needs_review) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (filters.sort === "priority") {
        const d = PRIORITY_ORDER[a.ai_priority] - PRIORITY_ORDER[b.ai_priority];
        return d !== 0 ? d : b.triage_score - a.triage_score;
      }
      return b.triage_score - a.triage_score;
    });
    return list;
  }, [complaints, filters]);

  const counts = useMemo(() => {
    const c = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    complaints.forEach((x) => { c[x.ai_priority] = (c[x.ai_priority] || 0) + 1; });
    return c;
  }, [complaints]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageKicker>Supervisor Workspace</PageKicker>
        <h1 className="text-2xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
          Complaints Queue
        </h1>
        <p className="text-sm text-[#5E6A60] mt-1">Triaged and sorted by urgency — Critical first.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Critical" value={counts.Critical} accent={PRIORITY_STYLES.Critical.text} />
        <StatCard label="High" value={counts.High} accent={PRIORITY_STYLES.High.text} />
        <StatCard label="Medium" value={counts.Medium} accent={PRIORITY_STYLES.Medium.text} />
        <StatCard label="Low" value={counts.Low} accent={PRIORITY_STYLES.Low.text} />
      </div>

      <FilterBar filters={filters} setFilters={setFilters} provinces={provinces} categories={categories} />

      <div className="text-sm text-[#5E6A60]">{filtered.length} complaint{filtered.length !== 1 ? "s" : ""}</div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {filtered.map((c) => (
          <ComplaintCard key={c.id} complaint={c} onOpen={onOpen} onStatusChange={onStatusChange} />
        ))}
        {filtered.length === 0 && (
          <div className="col-span-2 text-center py-16 text-[#5E6A60] bg-white rounded-xl border border-dashed border-[#14432B]/15">
            No complaints match the current filters.
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   PAGE 3: ESTABLISHMENTS DIRECTORY
   ============================================================ */

function EstablishmentCard({ est, complaintCount, onOpen }) {
  return (
    <div
      onClick={() => onOpen(est)}
      className="bg-white rounded-xl border border-[#14432B]/8 p-4 shadow-sm hover:shadow-md hover:border-[#14432B]/20 transition-all cursor-pointer flex flex-col gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-[#14432B] text-base" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>{est.name}</h3>
          <p className="text-sm text-[#5E6A60]">{est.sector} · {est.province}</p>
        </div>
        <ZoneBadge zone={est.zone} size="lg" />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-[#F4F1E7] rounded-lg py-2">
          <div className="text-lg font-bold text-[#14432B]">{est.violations}</div>
          <div className="text-xs text-[#5E6A60]">Violations</div>
        </div>
        <div className="bg-[#F4F1E7] rounded-lg py-2">
          <div className="text-lg font-bold text-[#14432B]">{est.open_complaints}</div>
          <div className="text-xs text-[#5E6A60]">Open</div>
        </div>
        <div className="bg-[#F4F1E7] rounded-lg py-2">
          <div className="text-lg font-bold text-[#14432B]">{complaintCount}</div>
          <div className="text-xs text-[#5E6A60]">In dataset</div>
        </div>
      </div>
      <div className="text-xs text-[#5E6A60]">Last inspection: {formatDate(est.last_inspection)}</div>
    </div>
  );
}

function EstablishmentsPage({ complaints, establishments, onOpenComplaint }) {
  const [filters, setFilters] = useState({ province: "All", sector: "All", zone: "All" });
  const [selected, setSelected] = useState(null);

  const provinces = useMemo(() => [...new Set(establishments.map((e) => e.province))].sort(), [establishments]);
  const sectors = useMemo(() => [...new Set(establishments.map((e) => e.sector))].sort(), [establishments]);

  const filtered = establishments.filter((e) => {
    if (filters.province !== "All" && e.province !== filters.province) return false;
    if (filters.sector !== "All" && e.sector !== filters.sector) return false;
    if (filters.zone !== "All" && e.zone !== filters.zone) return false;
    return true;
  });

  const complaintCountFor = (estName) => complaints.filter((c) => c.purchase_place === estName).length;

  if (selected) {
    const linked = complaints.filter((c) => c.purchase_place === selected.name);
    const categoryBreakdown = {};
    linked.forEach((c) => { categoryBreakdown[c.category] = (categoryBreakdown[c.category] || 0) + 1; });

    return (
      <div className="flex flex-col gap-4">
        <button onClick={() => setSelected(null)} className="text-sm font-semibold text-[#1B5E8C] hover:underline self-start">
          ← Back to establishments
        </button>

        <div className="bg-white rounded-2xl border border-[#14432B]/8 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>{selected.name}</h1>
              <p className="text-sm text-[#5E6A60] mt-1">{selected.sector} · {selected.province}</p>
            </div>
            <ZoneBadge zone={selected.zone} size="lg" />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Violations" value={selected.violations} />
            <StatCard label="Open complaints" value={selected.open_complaints} />
            <StatCard label="Last inspection" value={formatDate(selected.last_inspection)} />
          </div>

          {Object.keys(categoryBreakdown).length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[#14432B]">Complaint categories:</span>
              {Object.entries(categoryBreakdown).map(([cat, count]) => (
                <CategoryBadge key={cat} category={`${cat} (${count})`} />
              ))}
            </div>
          )}
        </div>

        <h2 className="text-lg font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
          Complaints linked to this establishment ({linked.length})
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {linked.map((c) => (
            <ComplaintCard key={c.id} complaint={c} onOpen={onOpenComplaint} onStatusChange={() => {}} />
          ))}
          {linked.length === 0 && (
            <div className="col-span-2 text-center py-12 text-[#5E6A60] bg-white rounded-xl border border-dashed border-[#14432B]/15">
              No complaints on record for this establishment.
            </div>
          )}
        </div>
      </div>
    );
  }

  const selectClass = "text-sm rounded-lg border border-[#14432B]/15 bg-white px-3 py-2 text-[#14432B] focus:outline-none focus:ring-2 focus:ring-[#14432B]/25 cursor-pointer";

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageKicker>National Registry</PageKicker>
        <h1 className="text-2xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>Establishments Directory</h1>
        <p className="text-sm text-[#5E6A60] mt-1">Risk profiles across all registered establishments.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-[#14432B]/8 p-3 shadow-sm">
        <div className="flex items-center gap-2 text-[#5E6A60] text-sm font-semibold pr-1">
          <Filter size={15} /> Filters
        </div>
        <select className={selectClass} value={filters.province} onChange={(e) => setFilters((f) => ({ ...f, province: e.target.value }))}>
          <option value="All">Province: All</option>
          {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select className={selectClass} value={filters.sector} onChange={(e) => setFilters((f) => ({ ...f, sector: e.target.value }))}>
          <option value="All">Sector: All</option>
          {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={selectClass} value={filters.zone} onChange={(e) => setFilters((f) => ({ ...f, zone: e.target.value }))}>
          <option value="All">Zone: All</option>
          <option value="RED">RED</option>
          <option value="YELLOW">YELLOW</option>
          <option value="GREEN">GREEN</option>
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map((e) => (
          <EstablishmentCard key={e.id} est={e} complaintCount={complaintCountFor(e.name)} onOpen={setSelected} />
        ))}
      </div>
    </div>
  );
}

/* ============================================================
   LEBANON HEATMAP — real map (Leaflet + OpenStreetMap, free, no key)
   with per-category heat colors at each province
   ============================================================ */

// Approximate centroids of the dataset's 5 provinces.
const PROVINCE_CENTROIDS = {
  "North Lebanon": [34.35, 35.95],
  "Bekaa": [33.95, 36.02],
  "Mount Lebanon": [33.86, 35.64],
  "Beirut": [33.8938, 35.5018],
  "South Lebanon": [33.35, 35.35],
};

// Each category gets its own heat blob, fanned out around the province
// centroid so the colors stay distinguishable.
function categoryOffset(idx, total) {
  if (total <= 1) return [0, 0];
  const angle = (idx / total) * 2 * Math.PI;
  return [Math.cos(angle) * 0.045, Math.sin(angle) * 0.055];
}

function LebanonHeatmap({ complaints, onSelectProvince }) {
  const categories = useMemo(
    () => [...new Set(complaints.map((c) => c.category))].sort(),
    [complaints],
  );
  const [hidden, setHidden] = useState(new Set()); // categories toggled off

  const toggle = (cat) =>
    setHidden((prev) => {
      const next = new Set(prev);
      next.has(cat) ? next.delete(cat) : next.add(cat);
      return next;
    });

  // province -> category -> count, plus per-province totals of visible categories
  const counts = useMemo(() => {
    const m = {};
    Object.keys(PROVINCE_CENTROIDS).forEach((p) => { m[p] = {}; });
    complaints.forEach((c) => {
      if (!m[c.province]) return;
      m[c.province][c.category] = (m[c.province][c.category] || 0) + 1;
    });
    return m;
  }, [complaints]);

  const visibleTotal = (province) =>
    categories.reduce((sum, cat) => sum + (hidden.has(cat) ? 0 : counts[province][cat] || 0), 0);
  const ranked = Object.keys(PROVINCE_CENTROIDS).sort((a, b) => visibleTotal(b) - visibleTotal(a));

  return (
    <div className="bg-white rounded-xl border border-[#14432B]/8 p-4 shadow-sm lg:col-span-2">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <h3 className="text-sm font-semibold text-[#14432B]">Complaint heatmap — Lebanon</h3>
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {categories.map((cat) => {
            const meta = CATEGORY_META[cat] || CATEGORY_META.Other;
            const off = hidden.has(cat);
            return (
              <button
                key={cat}
                onClick={() => toggle(cat)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold border transition-all"
                style={{
                  color: off ? "#96A296" : meta.color,
                  borderColor: (off ? "#96A296" : meta.color) + "50",
                  backgroundColor: off ? "transparent" : meta.color + "12",
                  textDecoration: off ? "line-through" : "none",
                }}
                title={off ? "Click to show this category" : "Click to hide this category"}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: off ? "#96A296" : meta.color }} />
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-4">
        <div className="flex-1 rounded-lg overflow-hidden border border-[#14432B]/10" style={{ minHeight: 420 }}>
          <MapContainer
            center={[33.87, 35.85]}
            zoom={8}
            scrollWheelZoom={false}
            style={{ height: 420, width: "100%" }}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {Object.entries(PROVINCE_CENTROIDS).map(([province, center]) =>
              categories.map((cat, ci) => {
                const n = counts[province][cat] || 0;
                if (n === 0 || hidden.has(cat)) return null;
                const meta = CATEGORY_META[cat] || CATEGORY_META.Other;
                const [dLat, dLng] = categoryOffset(ci, categories.length);
                return (
                  <Circle
                    key={`${province}-${cat}`}
                    center={[center[0] + dLat, center[1] + dLng]}
                    radius={1500 * Math.sqrt(n) + 1200}
                    pathOptions={{ color: meta.color, weight: 1, fillColor: meta.color, fillOpacity: 0.4 }}
                    eventHandlers={{ click: () => onSelectProvince(province) }}
                  >
                    <MapTooltip sticky>
                      <span style={{ fontWeight: 600 }}>{province}</span> — {cat}: {n} complaint{n !== 1 ? "s" : ""}
                      <br /><span style={{ fontSize: 11, color: "#5E6A60" }}>Click to open in the queue</span>
                    </MapTooltip>
                  </Circle>
                );
              }),
            )}
          </MapContainer>
        </div>

        {/* Ranked per-province breakdown of the visible categories */}
        <div className="lg:w-72 w-full flex flex-col gap-1.5">
          {ranked.map((province) => (
            <button
              key={province}
              onClick={() => onSelectProvince(province)}
              className="text-left rounded-lg px-3 py-2 border border-[#14432B]/8 hover:bg-[#F4F1E7] transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#14432B]">{province}</span>
                <span className="text-sm font-bold text-[#14432B] tabular-nums">{visibleTotal(province)}</span>
              </div>
              <div className="flex items-center gap-1 mt-1 h-1.5 rounded-full overflow-hidden bg-[#ECEFE5]">
                {categories.map((cat) => {
                  const n = hidden.has(cat) ? 0 : counts[province][cat] || 0;
                  const total = visibleTotal(province) || 1;
                  const meta = CATEGORY_META[cat] || CATEGORY_META.Other;
                  return n > 0 ? (
                    <span key={cat} style={{ width: `${(n / total) * 100}%`, backgroundColor: meta.color }} className="h-full" />
                  ) : null;
                })}
              </div>
            </button>
          ))}
          <p className="text-xs text-[#5E6A60] mt-1">
            Bubble size = complaint volume; each color is a category (toggle them above).
            Click a bubble or a province to open its complaints in the queue.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   PAGE 4: ANALYTICS
   ============================================================ */

function AnalyticsPage({ complaints, summary, onSelectProvince }) {
  const total = complaints.length;
  const needsReview = complaints.filter((c) => c.needs_review).length;
  const resolved = complaints.filter((c) => c.status === "Resolved").length;
  const critical = complaints.filter((c) => c.ai_priority === "Critical").length;

  const byPriority = Object.keys(PRIORITY_ORDER).map((p) => ({
    name: p, value: complaints.filter((c) => c.ai_priority === p).length, fill: PRIORITY_STYLES[p].dot,
  }));

  const byProvince = useMemo(() => {
    const map = {};
    complaints.forEach((c) => { map[c.province] = (map[c.province] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [complaints]);

  const byZone = useMemo(() => {
    const map = { RED: 0, YELLOW: 0, GREEN: 0, Unmatched: 0 };
    complaints.forEach((c) => {
      const z = c.establishment ? c.establishment.zone : "Unmatched";
      map[z] = (map[z] || 0) + 1;
    });
    return Object.entries(map).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value, fill: ZONE_STYLES[name]?.text || "#5E6A60" }));
  }, [complaints]);

  const byCategory = useMemo(() => {
    const map = {};
    complaints.forEach((c) => { map[c.category] = (map[c.category] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value, fill: CATEGORY_META[name]?.color || "#5E6A60" }));
  }, [complaints]);

  // Triage score distribution (10-point buckets) — an engine output, in place of
  // the (impossible) citizen-vs-AI comparison.
  const scoreBuckets = useMemo(() => {
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      name: `${i * 10}–${i * 10 + 9}`, value: 0,
    }));
    complaints.forEach((c) => {
      const idx = Math.min(9, Math.floor((c.triage_score ?? 0) / 10));
      buckets[idx].value++;
    });
    return buckets;
  }, [complaints]);

  const accuracyPct = summary ? Math.round(summary.classifier_test_accuracy * 100) : null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageKicker>National Overview</PageKicker>
        <h1 className="text-2xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>Overview</h1>
        <p className="text-sm text-[#5E6A60] mt-1">
          System-wide triage statistics{accuracyPct !== null ? ` · classifier accuracy ${accuracyPct}% (5-fold CV)` : ""}.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Total complaints" value={total} />
        <StatCard label="Critical" value={critical} accent={PRIORITY_STYLES.Critical.text} />
        <StatCard label="Needs human review" value={`${needsReview}${total ? ` (${Math.round((needsReview / total) * 100)}%)` : ""}`} accent="#B45309" />
        <StatCard label="Resolved" value={resolved} accent={PRIORITY_STYLES.Low.text} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <LebanonHeatmap complaints={complaints} onSelectProvince={onSelectProvince} />

        <ChartCard title="Complaints by AI priority">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={byPriority}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" radius={[6, 6, 0, 0]} isAnimationActive={false}>
                {byPriority.map((entry, idx) => <Cell key={idx} fill={entry.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Complaints by category">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={byCategory} layout="vertical" margin={{ left: 110 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#5E6A60" }} axisLine={false} tickLine={false} width={110} />
              <Tooltip />
              <Bar dataKey="value" radius={[0, 6, 6, 0]} isAnimationActive={false}>
                {byCategory.map((entry, idx) => <Cell key={idx} fill={entry.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Complaints by province">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={byProvince}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#5E6A60" }} axisLine={false} tickLine={false} angle={-15} textAnchor="end" height={50} />
              <YAxis tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" fill="#14432B" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Complaints by establishment zone">
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={byZone} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={85} label isAnimationActive={false}>
                {byZone.map((entry, idx) => <Cell key={idx} fill={entry.fill} />)}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Triage score distribution" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={scoreBuckets}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#5E6A60" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" name="Complaints" fill="#14432B" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-[#5E6A60] mt-2">
            How the engine's 0–100 triage scores are distributed. Scores cluster into bands (Low / Medium / High /
            Critical) and vary within a band based on the establishment's inspection recency.
          </p>
        </ChartCard>
      </div>
    </div>
  );
}

function ChartCard({ title, children, className = "" }) {
  return (
    <div className={`bg-white rounded-xl border border-[#14432B]/8 p-4 shadow-sm ${className}`}>
      <h3 className="text-xs font-bold text-[#14432B] uppercase tracking-[0.12em] mb-3 pb-2 border-b border-[#14432B]/10">{title}</h3>
      {children}
    </div>
  );
}

/* ============================================================
   PAGE 5: SUBMIT A COMPLAINT
   ============================================================ */

function SubmitPage({ provinces, establishments, onSubmitted }) {
  const blank = { citizen_name: "", phone_number: "", province: "", establishment_name: "", message: "", citizen_priority: "" };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const inputClass = "w-full text-sm rounded-lg border border-[#14432B]/15 bg-white px-3 py-2 text-[#14432B] focus:outline-none focus:ring-2 focus:ring-[#14432B]/25";

  const submit = async (e) => {
    e.preventDefault();
    setErr(null);
    if (!form.establishment_name.trim() || !form.message.trim()) {
      setErr("Establishment name and complaint description are required.");
      return;
    }
    setBusy(true);
    try {
      const triaged = await submitComplaint(form);
      setResult(triaged);
      onSubmitted(triaged);     // add to the live queue
      setForm(blank);
    } catch (e2) {
      setErr(e2.message || String(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <div>
        <PageKicker>Citizen Portal</PageKicker>
        <h1 className="text-2xl font-bold text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
          Submit a Complaint
        </h1>
        <p className="text-sm text-[#5E6A60] mt-1">
          The complaint is triaged instantly by the AI engine and added to the supervisor queue.
        </p>
      </div>

      {/* Result of the most recent submission */}
      {result && (
        <div className="bg-white rounded-xl border border-[#14432B]/8 shadow-sm p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#1E6B30] font-semibold">
            <CheckCircle2 size={18} /> Complaint {result.id} submitted and triaged
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <PriorityBadge level={result.ai_priority} size="lg" />
            <ScorePill score={result.triage_score} level={result.ai_priority} />
            <CategoryBadge category={result.category} size="lg" />
            {result.establishment && <ZoneBadge zone={result.establishment.zone} size="lg" />}
            {result.needs_review && <NeedsReviewFlag confidence={result.confidence} />}
            <MismatchFlag citizen={result.citizen_priority} ai={result.ai_priority} />
          </div>
          {result.citizen_priority && result.citizen_priority === result.ai_priority && (
            <p className="text-sm text-[#1E6B30]">Your urgency rating matches the AI's assessment ({result.ai_priority}).</p>
          )}
          <p className="text-sm text-[#36443B] bg-[#F4F1E7] rounded-lg px-3 py-2 border border-[#14432B]/5">
            <span className="font-semibold text-[#14432B]">Recommended: </span>{result.recommended_action}
          </p>
          <div className="rounded-lg border border-[#14432B]/8 p-3 bg-[#EEF4EC]">
            <div className="text-xs font-semibold text-[#14432B] uppercase tracking-wide mb-1">AI reasoning</div>
            <p className="text-sm text-[#36443B] leading-relaxed">{result.reasoning}</p>
          </div>
        </div>
      )}

      {/* Submission form */}
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#14432B]/8 shadow-sm p-5 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
            Your name
            <input className={inputClass} value={form.citizen_name} onChange={(e) => update("citizen_name", e.target.value)} placeholder="Optional" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
            Phone number
            <input className={inputClass} value={form.phone_number} onChange={(e) => update("phone_number", e.target.value)} placeholder="Optional" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
            Province
            <select className={inputClass} value={form.province} onChange={(e) => update("province", e.target.value)}>
              <option value="">Select…</option>
              {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
            Establishment <span className="text-[#B3261E]">*</span>
            <input className={inputClass} list="est-list" value={form.establishment_name}
                   onChange={(e) => update("establishment_name", e.target.value)}
                   placeholder="Name of the shop / restaurant" />
            <datalist id="est-list">
              {establishments.map((e) => <option key={e.id} value={e.name} />)}
            </datalist>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
          How urgent do you consider this complaint?
          <select className={inputClass} value={form.citizen_priority} onChange={(e) => update("citizen_priority", e.target.value)}>
            <option value="">No rating (optional)</option>
            {Object.keys(PRIORITY_ORDER).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="text-xs font-normal text-[#5E6A60]">
            Your rating is compared against the AI's assessment — disagreements are flagged for supervisors.
          </span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-[#5E6A60]">
          Complaint description <span className="text-[#B3261E]">*</span>
          <textarea className={inputClass} rows={6} value={form.message}
                    onChange={(e) => update("message", e.target.value)}
                    placeholder="Describe what happened in your own words…" />
        </label>

        {err && <div className="text-sm text-[#B3261E]">{err}</div>}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy}
                  className="inline-flex items-center gap-2 bg-[#14432B] text-white text-sm font-semibold rounded-lg px-4 py-2.5 hover:bg-[#0E3220] disabled:opacity-60 transition-colors">
            <Send size={15} /> {busy ? "Triaging…" : "Submit complaint"}
          </button>
          <span className="text-xs text-[#5E6A60]">
            Unknown establishments are still triaged on the complaint text alone.
          </span>
        </div>
      </form>
    </div>
  );
}

/* ============================================================
   APP SHELL
   ============================================================ */

const NAV_ITEMS = [
  { key: "queue", label: "Complaints Queue", icon: ClipboardList },
  { key: "submit", label: "Submit Complaint", icon: FilePlus2 },
  { key: "establishments", label: "Establishments", icon: LayoutGrid },
  { key: "analytics", label: "Overview", icon: BarChart3 },
];

// National cedar roundel used in the masthead and footer.
function CedarEmblem() {
  return (
    <div
      className="w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center shrink-0"
      style={{ backgroundColor: "#14432B", boxShadow: "0 0 0 2px #E0B23E, 0 0 0 5px #14432b22" }}
    >
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 2.5 L16.5 8 H13.6 L18.3 13 H14.9 L19.5 17.6 H13 V21.5 H11 V17.6 H4.5 L9.1 13 H5.7 L10.4 8 H7.5 Z"
          fill="#F2EDDC"
        />
      </svg>
    </div>
  );
}

export default function ComplaintTriageDashboard() {
  const [page, setPage] = useState("queue");
  const [complaints, setComplaints] = useState([]);
  const [establishments, setEstablishments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [activeComplaint, setActiveComplaint] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [c, e, s] = await Promise.all([
          fetchComplaints(), fetchEstablishments(), fetchSummary(),
        ]);
        if (cancelled) return;
        setComplaints(c);
        setEstablishments(e);
        setSummary(s);
      } catch (err) {
        if (!cancelled) setError(err.message || String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleStatusChange = async (id, status) => {
    // Optimistic update (status + history timeline), then persist; revert on failure.
    const prev = complaints;
    const stamp = { status, changed_at: new Date().toISOString() };
    const apply = (c) => ({ ...c, status, status_history: [...(c.status_history || []), stamp] });
    setComplaints((list) => list.map((c) => (c.id === id ? apply(c) : c)));
    setActiveComplaint((a) => (a && a.id === id ? apply(a) : a));
    try {
      await postAction(id, status);
    } catch {
      setComplaints(prev);
      alert("Failed to update status — reverted.");
    }
  };

  const [queueProvince, setQueueProvince] = useState(null);

  const handleSelectProvince = (province) => {
    // Heatmap click-through: open the queue pre-filtered to that province.
    setQueueProvince(province);
    setPage("queue");
  };

  const handleGenerateReport = async (id) => {
    // Generate (or fetch cached) LLM report, then sync it into both the queue
    // list and the open modal so it survives closing/reopening the detail view.
    const report = await generateReport(id);
    setComplaints((list) => list.map((c) => (c.id === id ? { ...c, violation_report: report } : c)));
    setActiveComplaint((a) => (a && a.id === id ? { ...a, violation_report: report } : a));
    return report;
  };

  const handleViewEstablishment = () => {
    setActiveComplaint(null);
    setPage("establishments");
  };

  const handleSubmitted = (triaged) => {
    // Add the freshly triaged complaint to the live queue.
    setComplaints((list) => [triaged, ...list]);
  };

  const provinces = useMemo(
    () => [...new Set(complaints.map((c) => c.province).filter(Boolean))].sort(),
    [complaints],
  );

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: "#F4F1E7", fontFamily: "'Public Sans', system-ui, sans-serif" }}>

      {/* Republic utility bar */}
      <div style={{ backgroundColor: "#08230F" }}>
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-1.5 flex items-center justify-between gap-3 text-[11px] tracking-wide text-[#CBD6BE]">
          <span className="flex items-center gap-2">
            <span className="text-[14px] leading-none" style={{ fontFamily: "'Amiri', serif" }}>الجمهورية اللبنانية</span>
            <span className="opacity-40">|</span>
            <span className="uppercase tracking-widest">Republic of Lebanon</span>
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <Phone size={11} /> Consumer Protection Hotline&nbsp;<span className="font-bold text-white">1739</span>
          </span>
        </div>
      </div>

      {/* Ministry masthead */}
      <header className="bg-white border-b border-[#14432B]/10">
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <CedarEmblem />
            <div>
              <div className="text-[10px] md:text-[11px] font-bold uppercase tracking-[0.2em] text-[#9E1B32]">
                Consumer Protection Directorate
              </div>
              <div className="text-xl md:text-[26px] font-bold leading-tight text-[#14432B]" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Ministry of Economy &amp; Trade
              </div>
              <div className="text-sm text-[#5E6A60]" style={{ fontFamily: "'Amiri', serif" }}>
                وزارة الاقتصاد والتجارة — مديرية حماية المستهلك
              </div>
            </div>
          </div>
          <div className="hidden lg:flex flex-col items-end gap-1.5 text-right">
            <span className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#5E6A60]">Complaint Triage System</span>
            <span
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border"
              style={{ color: "#14432B", borderColor: "#14432B30", backgroundColor: "#14432B0A" }}
            >
              <Sparkles size={12} /> AI-assisted prioritization
            </span>
          </div>
        </div>
      </header>

      {/* National flag stripe */}
      <div
        className="h-[5px] w-full shrink-0"
        style={{
          background:
            "linear-gradient(90deg, #CE1126 0%, #CE1126 30%, #F4F1E7 30%, #F4F1E7 41%, #00813F 41%, #00813F 59%, #F4F1E7 59%, #F4F1E7 70%, #CE1126 70%, #CE1126 100%)",
        }}
      />

      {/* Navigation band */}
      <nav className="sticky top-0 z-40 shadow-md" style={{ backgroundColor: "#14432B" }}>
        <div className="max-w-7xl mx-auto px-2 md:px-6 flex items-stretch overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setPage(item.key)}
                className={`flex items-center gap-2 px-4 md:px-5 py-3 text-sm font-semibold whitespace-nowrap border-b-[3px] transition-colors ${
                  active ? "text-white bg-white/10" : "text-[#A9C2AB] border-transparent hover:text-white hover:bg-white/5"
                }`}
                style={active ? { borderColor: "#E0B23E" } : undefined}
              >
                <Icon size={16} />
                {item.label}
              </button>
            );
          })}
          <div className="ml-auto hidden md:flex items-center text-xs font-medium text-[#8FAE93] pl-4">
            {complaints.length} complaint{complaints.length !== 1 ? "s" : ""} on file
          </div>
        </div>
      </nav>

      {/* Main content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 py-6 md:py-8">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-3 py-28 text-[#5E6A60]">
            <Loader2 size={28} className="animate-spin" style={{ color: "#14432B" }} />
            <span className="text-sm font-medium">Loading triaged complaints…</span>
          </div>
        )}
        {error && !loading && (
          <div className="max-w-lg mx-auto mt-16 bg-white rounded-xl border border-[#B3261E]/25 shadow-sm p-6 text-center flex flex-col items-center gap-2">
            <AlertTriangle size={26} className="text-[#B3261E]" />
            <div className="font-semibold text-[#14432B]">Could not reach the triage API</div>
            <div className="text-sm text-[#5E6A60]">{error}</div>
            <div className="text-xs text-[#5E6A60]">Is the FastAPI backend running on port 8077?</div>
          </div>
        )}
        {!loading && !error && (
          <>
            {page === "queue" && (
              <QueuePage
                key={queueProvince || "all"}
                complaints={complaints}
                onOpen={setActiveComplaint}
                onStatusChange={handleStatusChange}
                initialProvince={queueProvince}
              />
            )}
            {page === "submit" && (
              <SubmitPage provinces={provinces} establishments={establishments} onSubmitted={handleSubmitted} />
            )}
            {page === "establishments" && (
              <EstablishmentsPage complaints={complaints} establishments={establishments} onOpenComplaint={setActiveComplaint} />
            )}
            {page === "analytics" && (
              <AnalyticsPage complaints={complaints} summary={summary} onSelectProvince={handleSelectProvince} />
            )}
          </>
        )}
      </main>

      {/* Official footer */}
      <footer style={{ backgroundColor: "#08230F" }}>
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-6 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs text-[#A9BBA0]">
          <div>
            <div className="text-sm font-bold text-white" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
              Ministry of Economy &amp; Trade — Republic of Lebanon
            </div>
            <div className="mt-0.5">Consumer Protection Directorate · Complaint Triage System</div>
          </div>
          <div className="md:text-right leading-relaxed">
            AI-assisted prioritization — final decisions rest with ministry inspectors.<br />
            Hotline <span className="font-bold text-white">1739</span> · economy.gov.lb
          </div>
        </div>
      </footer>

      <ComplaintDetail
        complaint={activeComplaint}
        onClose={() => setActiveComplaint(null)}
        onStatusChange={handleStatusChange}
        onViewEstablishment={handleViewEstablishment}
        onGenerateReport={handleGenerateReport}
      />
    </div>
  );
}
