import React, { useState, useMemo, useEffect } from "react";
import {
  AlertTriangle, MapPin, Building2, Phone, User, Calendar,
  ChevronRight, X, Filter, ArrowUpDown, ShieldAlert,
  ShoppingBag, Flame, Sparkles, BadgeAlert, Users, LayoutGrid,
  ClipboardList, BarChart3, FileText, Gauge, FilePlus2, Send, CheckCircle2
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell, PieChart, Pie, Legend
} from "recharts";
import {
  fetchComplaints, fetchEstablishments, fetchSummary, postAction, submitComplaint,
} from "./api";

/* ============================================================
   Data comes live from the FastAPI triage backend via ./api.js.
   Each complaint already carries the engine's output:
   ai_priority, category, triage_score, recommended_action,
   reasoning, and the needs_review (low-confidence) flag.
   ============================================================ */

const PRIORITY_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };

const STATUS_OPTIONS = ["New", "Assigned to Inspector", "Under Review", "Resolved"];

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
  "Service Quality": { icon: Users, color: "#5B6470" },
  "Unsafe Goods": { icon: ShieldAlert, color: "#B3261E" },
  "Other": { icon: AlertTriangle, color: "#5B6470" },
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

/* ============================================================
   SHARED COMPONENTS
   ============================================================ */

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
      style={{ backgroundColor: "#1B2A4A0F", color: "#1B2A4A" }}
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

function StatusDropdown({ status, onChange }) {
  return (
    <select
      value={status}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      className="text-xs font-semibold rounded-full px-2.5 py-1.5 border border-[#1B2A4A]/15 bg-white text-[#1B2A4A] focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]/30 cursor-pointer"
    >
      {STATUS_OPTIONS.map((opt) => (
        <option key={opt} value={opt}>{opt}</option>
      ))}
    </select>
  );
}

function StatCard({ label, value, accent }) {
  return (
    <div className="bg-white rounded-xl border border-[#1B2A4A]/8 p-4 flex flex-col gap-1 shadow-sm">
      <span className="text-xs uppercase tracking-wider font-semibold text-[#5B6470]">{label}</span>
      <span className="text-3xl font-bold" style={{ color: accent || "#1B2A4A", fontFamily: "'Source Serif 4', serif" }}>
        {value}
      </span>
    </div>
  );
}

/* ============================================================
   FILTER BAR
   ============================================================ */

function FilterBar({ filters, setFilters, provinces, categories }) {
  const update = (key, val) => setFilters((f) => ({ ...f, [key]: val }));

  const selectClass =
    "text-sm rounded-lg border border-[#1B2A4A]/15 bg-white px-3 py-2 text-[#1B2A4A] focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]/25 cursor-pointer";

  return (
    <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-[#1B2A4A]/8 p-3 shadow-sm">
      <div className="flex items-center gap-2 text-[#5B6470] text-sm font-semibold pr-1">
        <Filter size={15} />
        Filters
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
        className="flex items-center gap-1.5 text-sm font-semibold text-[#1B2A4A] border border-[#1B2A4A]/15 rounded-lg px-3 py-2 hover:bg-[#1B2A4A]/5 transition-colors"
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
      className="bg-white rounded-xl border border-[#1B2A4A]/8 p-4 shadow-sm hover:shadow-md hover:border-[#1B2A4A]/20 transition-all cursor-pointer flex flex-col gap-3"
      style={complaint.needs_review ? { borderLeft: "4px solid #E8A700" } : undefined}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#5B6470] font-medium mb-1">
            <span>{complaint.id}</span>
            <span>·</span>
            <Calendar size={12} />
            <span>{formatDate(complaint.submitted_at)}</span>
          </div>
          <h3 className="font-semibold text-[#1B2A4A] text-base leading-snug truncate" style={{ fontFamily: "'Source Serif 4', serif" }}>
            {complaint.subject}
          </h3>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ScorePill score={complaint.triage_score} level={complaint.ai_priority} />
          <PriorityBadge level={complaint.ai_priority} />
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap text-sm text-[#3D4859]">
        <span className="inline-flex items-center gap-1">
          <MapPin size={13} className="text-[#5B6470]" />
          {complaint.province}
        </span>
        <span className="text-[#C8CDD6]">|</span>
        <span className="inline-flex items-center gap-1.5">
          <Building2 size={13} className="text-[#5B6470]" />
          {complaint.purchase_place}
          {complaint.establishment && <ZoneBadge zone={complaint.establishment.zone} />}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <CategoryBadge category={complaint.category} />
        {complaint.needs_review && <NeedsReviewFlag confidence={complaint.confidence} />}
        <MismatchFlag citizen={complaint.citizen_priority} ai={complaint.ai_priority} />
      </div>

      {complaint.recommended_action && (
        <p className="text-sm text-[#3D4859] bg-[#F7F6F3] rounded-lg px-3 py-2 border border-[#1B2A4A]/5">
          <span className="font-semibold text-[#1B2A4A]">Recommended: </span>
          {complaint.recommended_action}
        </p>
      )}

      <div className="flex items-center justify-between mt-1">
        <StatusDropdown status={complaint.status} onChange={(val) => onStatusChange(complaint.id, val)} />
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#1B2A4A] group-hover:underline">
          Details <ChevronRight size={14} />
        </span>
      </div>
    </div>
  );
}

/* ============================================================
   COMPLAINT DETAIL (Modal)
   ============================================================ */

function ComplaintDetail({ complaint, onClose, onStatusChange, onViewEstablishment }) {
  if (!complaint) return null;
  const est = complaint.establishment;
  const confPct = Math.round((complaint.confidence ?? 0) * 100);

  return (
    <div className="fixed inset-0 bg-[#1B2A4A]/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-[#1B2A4A]/8 px-6 py-4 flex items-start justify-between gap-4 rounded-t-2xl">
          <div>
            <div className="text-xs font-semibold text-[#5B6470] mb-1">{complaint.id} · Submitted {formatDateTime(complaint.submitted_at)}</div>
            <h2 className="text-xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>
              {complaint.subject}
            </h2>
          </div>
          <button onClick={onClose} className="text-[#5B6470] hover:text-[#1B2A4A] hover:bg-[#1B2A4A]/5 rounded-lg p-1.5 transition-colors shrink-0">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-6">
          {/* Priority + category row */}
          <div className="flex items-center gap-3 flex-wrap">
            <PriorityBadge level={complaint.ai_priority} size="lg" />
            <CategoryBadge category={complaint.category} size="lg" />
            {complaint.needs_review && <NeedsReviewFlag confidence={complaint.confidence} />}
            <MismatchFlag citizen={complaint.citizen_priority} ai={complaint.ai_priority} />
          </div>

          {/* Triage engine output: priority, score, classifier confidence */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4" style={{ backgroundColor: PRIORITY_STYLES[complaint.ai_priority].bg + "60" }}>
              <div className="text-xs uppercase font-semibold text-[#5B6470] tracking-wider mb-1">AI priority</div>
              <PriorityBadge level={complaint.ai_priority} />
            </div>
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4 bg-[#F7F6F3]">
              <div className="text-xs uppercase font-semibold text-[#5B6470] tracking-wider mb-1">Triage score</div>
              <div className="text-2xl font-bold text-[#1B2A4A] tabular-nums">{complaint.triage_score}<span className="text-sm text-[#5B6470]"> / 100</span></div>
            </div>
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4 bg-[#F7F6F3]">
              <div className="text-xs uppercase font-semibold text-[#5B6470] tracking-wider mb-1">Classifier confidence</div>
              <div className="text-2xl font-bold tabular-nums" style={{ color: complaint.needs_review ? "#B45309" : "#1E6B30" }}>
                {confPct}%
              </div>
            </div>
          </div>

          {/* Full message */}
          <div>
            <h3 className="text-sm font-semibold text-[#1B2A4A] mb-2 uppercase tracking-wide">Complaint details</h3>
            <p className="text-[#3D4859] leading-relaxed whitespace-pre-line">{complaint.message}</p>
          </div>

          {/* AI reasoning */}
          <div className="rounded-xl border border-[#1B2A4A]/8 p-4 bg-[#F1F4FA]">
            <h3 className="text-sm font-semibold text-[#1B2A4A] mb-2 uppercase tracking-wide flex items-center gap-2">
              <Sparkles size={15} /> AI reasoning
            </h3>
            <p className="text-sm text-[#3D4859] leading-relaxed">{complaint.reasoning}</p>
          </div>

          {/* Recommended action */}
          <div className="rounded-xl border border-[#1B2A4A]/15 p-4 bg-white">
            <h3 className="text-sm font-semibold text-[#1B2A4A] mb-1 uppercase tracking-wide">Recommended action</h3>
            <p className="text-sm text-[#3D4859]">{complaint.recommended_action}</p>
          </div>

          {/* Citizen contact + complaint meta */}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2 text-[#3D4859]"><User size={14} className="text-[#5B6470]" /> {complaint.citizen_name || "—"}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><Phone size={14} className="text-[#5B6470]" /> {complaint.telephone}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><MapPin size={14} className="text-[#5B6470]" /> {complaint.province}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><FileText size={14} className="text-[#5B6470]" /> Predicted: {complaint.category} · labelled: {complaint.labeled_category}</div>
          </div>

          {/* Establishment context */}
          {est ? (
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#1B2A4A] uppercase tracking-wide">Establishment</h3>
                <ZoneBadge zone={est.zone} size="lg" />
              </div>
              <div className="flex items-center gap-2">
                <Building2 size={18} className="text-[#1B2A4A]" />
                <span className="font-semibold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>{est.name}</span>
              </div>
              <div className="grid grid-cols-4 gap-3 text-center">
                <div className="bg-[#F7F6F3] rounded-lg py-2">
                  <div className="text-lg font-bold text-[#1B2A4A]">{est.violations}</div>
                  <div className="text-xs text-[#5B6470]">Violations</div>
                </div>
                <div className="bg-[#F7F6F3] rounded-lg py-2">
                  <div className="text-lg font-bold text-[#1B2A4A]">{est.open_complaints}</div>
                  <div className="text-xs text-[#5B6470]">Open complaints</div>
                </div>
                <div className="bg-[#F7F6F3] rounded-lg py-2 col-span-2">
                  <div className="text-sm font-bold text-[#1B2A4A]">{formatDate(est.last_inspection)}</div>
                  <div className="text-xs text-[#5B6470]">Last inspection</div>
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
            <div className="rounded-xl border border-dashed border-[#1B2A4A]/15 p-4 text-sm text-[#5B6470]">
              No matching establishment record found for "{complaint.purchase_place}" — triaged on complaint content alone (zone unknown).
            </div>
          )}

          {/* Action bar */}
          <div className="flex items-center justify-between border-t border-[#1B2A4A]/8 pt-4">
            <span className="text-sm font-semibold text-[#1B2A4A]">Update status</span>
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

function QueuePage({ complaints, onOpen, onStatusChange }) {
  const [filters, setFilters] = useState({
    priority: "All", category: "All", province: "All", zone: "All",
    status: "All", reviewOnly: "All", sort: "priority",
  });

  const provinces = useMemo(() => [...new Set(complaints.map((c) => c.province))].sort(), [complaints]);
  const categories = useMemo(() => [...new Set(complaints.map((c) => c.category))].sort(), [complaints]);

  const filtered = useMemo(() => {
    let list = complaints.filter((c) => {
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
        <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>
          Complaints Queue
        </h1>
        <p className="text-sm text-[#5B6470] mt-1">Triaged and sorted by urgency — Critical first.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Critical" value={counts.Critical} accent={PRIORITY_STYLES.Critical.text} />
        <StatCard label="High" value={counts.High} accent={PRIORITY_STYLES.High.text} />
        <StatCard label="Medium" value={counts.Medium} accent={PRIORITY_STYLES.Medium.text} />
        <StatCard label="Low" value={counts.Low} accent={PRIORITY_STYLES.Low.text} />
      </div>

      <FilterBar filters={filters} setFilters={setFilters} provinces={provinces} categories={categories} />

      <div className="text-sm text-[#5B6470]">{filtered.length} complaint{filtered.length !== 1 ? "s" : ""}</div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {filtered.map((c) => (
          <ComplaintCard key={c.id} complaint={c} onOpen={onOpen} onStatusChange={onStatusChange} />
        ))}
        {filtered.length === 0 && (
          <div className="col-span-2 text-center py-16 text-[#5B6470] bg-white rounded-xl border border-dashed border-[#1B2A4A]/15">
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
      className="bg-white rounded-xl border border-[#1B2A4A]/8 p-4 shadow-sm hover:shadow-md hover:border-[#1B2A4A]/20 transition-all cursor-pointer flex flex-col gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-[#1B2A4A] text-base" style={{ fontFamily: "'Source Serif 4', serif" }}>{est.name}</h3>
          <p className="text-sm text-[#5B6470]">{est.sector} · {est.province}</p>
        </div>
        <ZoneBadge zone={est.zone} size="lg" />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-[#F7F6F3] rounded-lg py-2">
          <div className="text-lg font-bold text-[#1B2A4A]">{est.violations}</div>
          <div className="text-xs text-[#5B6470]">Violations</div>
        </div>
        <div className="bg-[#F7F6F3] rounded-lg py-2">
          <div className="text-lg font-bold text-[#1B2A4A]">{est.open_complaints}</div>
          <div className="text-xs text-[#5B6470]">Open</div>
        </div>
        <div className="bg-[#F7F6F3] rounded-lg py-2">
          <div className="text-lg font-bold text-[#1B2A4A]">{complaintCount}</div>
          <div className="text-xs text-[#5B6470]">In dataset</div>
        </div>
      </div>
      <div className="text-xs text-[#5B6470]">Last inspection: {formatDate(est.last_inspection)}</div>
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

        <div className="bg-white rounded-2xl border border-[#1B2A4A]/8 p-6 shadow-sm flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>{selected.name}</h1>
              <p className="text-sm text-[#5B6470] mt-1">{selected.sector} · {selected.province}</p>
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
              <span className="text-sm font-semibold text-[#1B2A4A]">Complaint categories:</span>
              {Object.entries(categoryBreakdown).map(([cat, count]) => (
                <CategoryBadge key={cat} category={`${cat} (${count})`} />
              ))}
            </div>
          )}
        </div>

        <h2 className="text-lg font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>
          Complaints linked to this establishment ({linked.length})
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {linked.map((c) => (
            <ComplaintCard key={c.id} complaint={c} onOpen={onOpenComplaint} onStatusChange={() => {}} />
          ))}
          {linked.length === 0 && (
            <div className="col-span-2 text-center py-12 text-[#5B6470] bg-white rounded-xl border border-dashed border-[#1B2A4A]/15">
              No complaints on record for this establishment.
            </div>
          )}
        </div>
      </div>
    );
  }

  const selectClass = "text-sm rounded-lg border border-[#1B2A4A]/15 bg-white px-3 py-2 text-[#1B2A4A] focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]/25 cursor-pointer";

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>Establishments Directory</h1>
        <p className="text-sm text-[#5B6470] mt-1">Risk profiles across all registered establishments.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-[#1B2A4A]/8 p-3 shadow-sm">
        <div className="flex items-center gap-2 text-[#5B6470] text-sm font-semibold pr-1">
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
   PAGE 4: ANALYTICS
   ============================================================ */

function AnalyticsPage({ complaints, summary }) {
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
    return Object.entries(map).filter(([, v]) => v > 0).map(([name, value]) => ({ name, value, fill: ZONE_STYLES[name]?.text || "#5B6470" }));
  }, [complaints]);

  const byCategory = useMemo(() => {
    const map = {};
    complaints.forEach((c) => { map[c.category] = (map[c.category] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name, value, fill: CATEGORY_META[name]?.color || "#5B6470" }));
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
        <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>Overview</h1>
        <p className="text-sm text-[#5B6470] mt-1">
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
        <ChartCard title="Complaints by AI priority">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={byPriority}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} allowDecimals={false} />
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
              <XAxis type="number" tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#5B6470" }} axisLine={false} tickLine={false} width={110} />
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
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#5B6470" }} axisLine={false} tickLine={false} angle={-15} textAnchor="end" height={50} />
              <YAxis tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" fill="#1B2A4A" radius={[6, 6, 0, 0]} isAnimationActive={false} />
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
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="value" name="Complaints" fill="#1B2A4A" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-[#5B6470] mt-2">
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
    <div className={`bg-white rounded-xl border border-[#1B2A4A]/8 p-4 shadow-sm ${className}`}>
      <h3 className="text-sm font-semibold text-[#1B2A4A] mb-2">{title}</h3>
      {children}
    </div>
  );
}

/* ============================================================
   PAGE 5: SUBMIT A COMPLAINT
   ============================================================ */

function SubmitPage({ provinces, establishments, onSubmitted }) {
  const blank = { citizen_name: "", phone_number: "", province: "", establishment_name: "", message: "" };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState(null);

  const update = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const inputClass = "w-full text-sm rounded-lg border border-[#1B2A4A]/15 bg-white px-3 py-2 text-[#1B2A4A] focus:outline-none focus:ring-2 focus:ring-[#1B2A4A]/25";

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
        <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>
          Submit a Complaint
        </h1>
        <p className="text-sm text-[#5B6470] mt-1">
          The complaint is triaged instantly by the AI engine and added to the supervisor queue.
        </p>
      </div>

      {/* Result of the most recent submission */}
      {result && (
        <div className="bg-white rounded-xl border border-[#1B2A4A]/8 shadow-sm p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-[#1E6B30] font-semibold">
            <CheckCircle2 size={18} /> Complaint {result.id} submitted and triaged
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <PriorityBadge level={result.ai_priority} size="lg" />
            <ScorePill score={result.triage_score} level={result.ai_priority} />
            <CategoryBadge category={result.category} size="lg" />
            {result.establishment && <ZoneBadge zone={result.establishment.zone} size="lg" />}
            {result.needs_review && <NeedsReviewFlag confidence={result.confidence} />}
          </div>
          <p className="text-sm text-[#3D4859] bg-[#F7F6F3] rounded-lg px-3 py-2 border border-[#1B2A4A]/5">
            <span className="font-semibold text-[#1B2A4A]">Recommended: </span>{result.recommended_action}
          </p>
          <div className="rounded-lg border border-[#1B2A4A]/8 p-3 bg-[#F1F4FA]">
            <div className="text-xs font-semibold text-[#1B2A4A] uppercase tracking-wide mb-1">AI reasoning</div>
            <p className="text-sm text-[#3D4859] leading-relaxed">{result.reasoning}</p>
          </div>
        </div>
      )}

      {/* Submission form */}
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#1B2A4A]/8 shadow-sm p-5 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5B6470]">
            Your name
            <input className={inputClass} value={form.citizen_name} onChange={(e) => update("citizen_name", e.target.value)} placeholder="Optional" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5B6470]">
            Phone number
            <input className={inputClass} value={form.phone_number} onChange={(e) => update("phone_number", e.target.value)} placeholder="Optional" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5B6470]">
            Province
            <select className={inputClass} value={form.province} onChange={(e) => update("province", e.target.value)}>
              <option value="">Select…</option>
              {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-[#5B6470]">
            Establishment <span className="text-[#B3261E]">*</span>
            <input className={inputClass} list="est-list" value={form.establishment_name}
                   onChange={(e) => update("establishment_name", e.target.value)}
                   placeholder="Name of the shop / restaurant" />
            <datalist id="est-list">
              {establishments.map((e) => <option key={e.id} value={e.name} />)}
            </datalist>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-[#5B6470]">
          Complaint description <span className="text-[#B3261E]">*</span>
          <textarea className={inputClass} rows={6} value={form.message}
                    onChange={(e) => update("message", e.target.value)}
                    placeholder="Describe what happened in your own words…" />
        </label>

        {err && <div className="text-sm text-[#B3261E]">{err}</div>}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy}
                  className="inline-flex items-center gap-2 bg-[#1B2A4A] text-white text-sm font-semibold rounded-lg px-4 py-2.5 hover:bg-[#16223c] disabled:opacity-60 transition-colors">
            <Send size={15} /> {busy ? "Triaging…" : "Submit complaint"}
          </button>
          <span className="text-xs text-[#5B6470]">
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
    // Optimistic update, then persist to the backend; revert on failure.
    const prev = complaints;
    setComplaints((list) => list.map((c) => (c.id === id ? { ...c, status } : c)));
    setActiveComplaint((a) => (a && a.id === id ? { ...a, status } : a));
    try {
      await postAction(id, status);
    } catch {
      setComplaints(prev);
      alert("Failed to update status — reverted.");
    }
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
    <div className="min-h-screen flex" style={{ backgroundColor: "#F7F6F3", fontFamily: "'Inter', sans-serif" }}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400;8..60,600;8..60,700&family=Inter:wght@400;500;600;700&display=swap');
      `}</style>

      {/* Sidebar */}
      <aside className="w-64 shrink-0 hidden md:flex flex-col gap-1 border-r border-[#1B2A4A]/8 bg-white p-4">
        <div className="flex items-center gap-2 px-2 py-3 mb-2">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "#1B2A4A" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path d="M12 2 L18 12 L14 12 L18 20 L6 20 L10 12 L6 12 Z" fill="#F7F6F3" />
            </svg>
          </div>
          <div>
            <div className="font-bold text-[#1B2A4A] text-sm leading-tight" style={{ fontFamily: "'Source Serif 4', serif" }}>Consumer Protection</div>
            <div className="text-xs text-[#5B6470]">Triage Dashboard</div>
          </div>
        </div>

        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.key;
          return (
            <button
              key={item.key}
              onClick={() => setPage(item.key)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active ? "bg-[#1B2A4A] text-white" : "text-[#3D4859] hover:bg-[#1B2A4A]/5"
              }`}
            >
              <Icon size={17} />
              {item.label}
            </button>
          );
        })}

        <div className="mt-auto px-3 py-2 text-xs text-[#5B6470] border-t border-[#1B2A4A]/8 pt-3">
          Ministry of Economy and Trade<br />Consumer Protection Directorate
        </div>
      </aside>

      {/* Mobile top nav */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-[#1B2A4A]/10 flex justify-around py-2 z-40">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.key;
          return (
            <button key={item.key} onClick={() => setPage(item.key)} className={`flex flex-col items-center gap-0.5 px-3 py-1 text-xs ${active ? "text-[#1B2A4A] font-semibold" : "text-[#5B6470]"}`}>
              <Icon size={18} />
              {item.label.split(" ")[0]}
            </button>
          );
        })}
      </div>

      {/* Main content */}
      <main className="flex-1 p-4 md:p-8 pb-20 md:pb-8 max-w-6xl w-full mx-auto">
        {loading && (
          <div className="text-center py-24 text-[#5B6470]">Loading triaged complaints…</div>
        )}
        {error && !loading && (
          <div className="text-center py-24 text-[#B3261E]">
            Could not reach the triage API ({error}).<br />
            <span className="text-sm text-[#5B6470]">Is the FastAPI backend running on port 8077?</span>
          </div>
        )}
        {!loading && !error && (
          <>
            {page === "queue" && (
              <QueuePage complaints={complaints} onOpen={setActiveComplaint} onStatusChange={handleStatusChange} />
            )}
            {page === "submit" && (
              <SubmitPage provinces={provinces} establishments={establishments} onSubmitted={handleSubmitted} />
            )}
            {page === "establishments" && (
              <EstablishmentsPage complaints={complaints} establishments={establishments} onOpenComplaint={setActiveComplaint} />
            )}
            {page === "analytics" && <AnalyticsPage complaints={complaints} summary={summary} />}
          </>
        )}
      </main>

      <ComplaintDetail
        complaint={activeComplaint}
        onClose={() => setActiveComplaint(null)}
        onStatusChange={handleStatusChange}
        onViewEstablishment={handleViewEstablishment}
      />
    </div>
  );
}
