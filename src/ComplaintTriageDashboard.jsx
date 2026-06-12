import React, { useState, useMemo } from "react";
import {
  AlertTriangle, MapPin, Building2, Phone, Mail, Calendar,
  ChevronRight, X, Filter, ArrowUpDown, ImageIcon, ShieldAlert,
  ShoppingBag, Flame, Sparkles, BadgeAlert, Users, LayoutGrid,
  ClipboardList, BarChart3, Search
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell, PieChart, Pie, Legend
} from "recharts";

/* ============================================================
   MOCK DATA
   Replace these with calls to your FastAPI backend:
     GET /complaints
     GET /establishments
     GET /analytics
   Each complaint object already includes the triage engine's
   output (priority, category, recommended_action, reasoning).
   ============================================================ */

const ESTABLISHMENTS = [
  { id: "EST-001", name: "Al Rabih Supermarket", province: "Beirut", sector: "Supermarket", violations: 6, last_inspection: "2026-01-10", zone: "RED", open_complaints: 3 },
  { id: "EST-002", name: "Beit el Khobz Bakery", province: "Mount Lebanon", sector: "Bakery", violations: 1, last_inspection: "2025-11-22", zone: "YELLOW", open_complaints: 1 },
  { id: "EST-003", name: "Cedar Fresh Butchery", province: "North Lebanon", sector: "Butchery", violations: 5, last_inspection: "2025-09-30", zone: "RED", open_complaints: 2 },
  { id: "EST-004", name: "Marina Pharmacy", province: "South Lebanon", sector: "Pharmacy", violations: 0, last_inspection: "2026-02-14", zone: "GREEN", open_complaints: 0 },
  { id: "EST-005", name: "Le Gourmet Bistro", province: "Beirut", sector: "Restaurant", violations: 2, last_inspection: "2025-12-01", zone: "YELLOW", open_complaints: 1 },
  { id: "EST-006", name: "Zahle Valley Grocers", province: "Bekaa", sector: "Supermarket", violations: 0, last_inspection: "2026-03-05", zone: "GREEN", open_complaints: 0 },
  { id: "EST-007", name: "Tripoli Textiles Co.", province: "North Lebanon", sector: "Retail - Clothing", violations: 1, last_inspection: "2025-10-18", zone: "YELLOW", open_complaints: 1 },
  { id: "EST-008", name: "Sea Breeze Seafood Market", province: "South Lebanon", sector: "Fishmonger", violations: 4, last_inspection: "2025-08-12", zone: "RED", open_complaints: 2 },
  { id: "EST-009", name: "Hamra Mobile Hub", province: "Beirut", sector: "Electronics", violations: 0, last_inspection: "2026-01-29", zone: "GREEN", open_complaints: 0 },
  { id: "EST-010", name: "Baalbek Dairy Farm Shop", province: "Bekaa", sector: "Dairy", violations: 3, last_inspection: "2025-11-02", zone: "YELLOW", open_complaints: 1 },
];

const PRIORITY_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 };

const COMPLAINTS_RAW = [
  {
    id: "CMP-2026-0142", subject: "Expired dairy products on shelf",
    message: "I bought a carton of labne from this supermarket yesterday and noticed today that it expired three weeks ago. There were several other expired dairy items still on display when I went back to check.",
    province: "Beirut", purchase_place: "Al Rabih Supermarket", purchase_date: "2026-05-15",
    citizen_priority: "Medium", email: "citizen1@email.com", telephone: "+961 3 111222",
    submitted_at: "2026-05-16T09:14:00", attachment: "labne_expiry.jpg",
    ai_priority: "Critical", category: "Food Safety",
    recommended_action: "Dispatch inspector within 24 hours for immediate shelf audit.",
    reasoning: "Establishment is in a RED risk zone with 6 prior violations. Expired dairy products pose a direct health hazard. Zone-based escalation rule applied: RED zone complaints cannot be rated below HIGH, and the food-safety nature combined with repeat-offender history elevates this to CRITICAL.",
    status: "New",
  },
  {
    id: "CMP-2026-0143", subject: "Rude cashier during checkout",
    message: "The cashier was dismissive and spoke to me rudely when I asked about a price discrepancy. No resolution was offered.",
    province: "Bekaa", purchase_place: "Zahle Valley Grocers", purchase_date: "2026-05-14",
    citizen_priority: "High", email: "citizen2@email.com", telephone: "+961 3 222333",
    submitted_at: "2026-05-15T14:02:00", attachment: null,
    ai_priority: "Low", category: "Service Quality",
    recommended_action: "Log for store management awareness; no inspection required.",
    reasoning: "Establishment is GREEN zone with no recorded violations. The complaint describes a customer-service issue with no health, safety, or pricing-law implication. Citizen rated this High, but the content does not indicate urgency.",
    status: "New",
  },
  {
    id: "CMP-2026-0144", subject: "Price gouging on bottled water",
    message: "This pharmacy is selling 1.5L water bottles for 150,000 LBP, nearly triple the listed retail price posted on the ministry's price sheet. Multiple customers were complaining in line.",
    province: "South Lebanon", purchase_place: "Marina Pharmacy", purchase_date: "2026-05-13",
    citizen_priority: "Low", email: "citizen3@email.com", telephone: "+961 3 333444",
    submitted_at: "2026-05-14T11:30:00", attachment: "receipt_water.jpg",
    ai_priority: "High", category: "Price Fraud",
    recommended_action: "Refer to pricing enforcement unit for price-sheet verification within 48 hours.",
    reasoning: "Although the establishment is GREEN zone (no prior violations), the complaint describes a clear price-gouging violation with photographic evidence (receipt). Citizen under-reported this as Low priority, but pricing law violations of this magnitude warrant prompt investigation regardless of establishment history.",
    status: "Assigned to Inspector",
  },
  {
    id: "CMP-2026-0145", subject: "Counterfeit electronics sold as original",
    message: "I purchased what was advertised as an original brand-name phone charger, but it stopped working within a day and the packaging looks fake. I suspect this shop is selling counterfeit accessories.",
    province: "Beirut", purchase_place: "Hamra Mobile Hub", purchase_date: "2026-05-10",
    citizen_priority: "Medium", email: "citizen4@email.com", telephone: "+961 3 444555",
    submitted_at: "2026-05-11T16:45:00", attachment: "charger_packaging.jpg",
    ai_priority: "Medium", category: "Scam / Fraudulent Practice",
    recommended_action: "Schedule standard inspection within 5 business days to verify product authenticity.",
    reasoning: "GREEN zone establishment with no prior violations. The complaint suggests counterfeit goods, which is a legitimate concern but isolated and not life-threatening. Citizen and AI priority align at Medium.",
    status: "Under Review",
  },
  {
    id: "CMP-2026-0146", subject: "Spoiled fish causing illness",
    message: "My family got severe food poisoning after eating fish purchased from this market two days ago. Two of us were hospitalized overnight. The fish smelled off but was still sold to us.",
    province: "South Lebanon", purchase_place: "Sea Breeze Seafood Market", purchase_date: "2026-05-09",
    citizen_priority: "High", email: "citizen5@email.com", telephone: "+961 3 555666",
    submitted_at: "2026-05-10T08:20:00", attachment: "hospital_note.jpg",
    ai_priority: "Critical", category: "Food Safety",
    recommended_action: "Immediate inspection and potential temporary closure pending health review.",
    reasoning: "RED zone establishment with 4 recorded violations and 2 open complaints. The complaint describes confirmed food poisoning with hospitalization, a severe health and safety incident. Zone-based escalation combined with content severity places this at CRITICAL — the maximum tier.",
    status: "New",
  },
  {
    id: "CMP-2026-0147", subject: "Mislabeled halal certification on meat products",
    message: "This butchery advertises all products as halal-certified, but I noticed packaging on some cuts referencing a supplier that does not hold halal certification. This may be misleading to customers.",
    province: "North Lebanon", purchase_place: "Cedar Fresh Butchery", purchase_date: "2026-05-08",
    citizen_priority: "Low", email: "citizen6@email.com", telephone: "+961 3 666777",
    submitted_at: "2026-05-09T10:00:00", attachment: null,
    ai_priority: "High", category: "Scam / Fraudulent Practice",
    recommended_action: "Verify certification documentation with supplier within 48 hours; escalate if unresolved.",
    reasoning: "RED zone establishment with 5 prior violations and 2 open complaints. While the citizen rated this Low, mislabeling related to certification is a consumer-trust violation that, combined with the establishment's risk zone, escalates to HIGH.",
    status: "New",
  },
  {
    id: "CMP-2026-0148", subject: "Stale bread sold past best-by date",
    message: "Bought a pack of pita bread that was two days past its best-by date. Not harmful but disappointing for a bakery that prides itself on freshness.",
    province: "Mount Lebanon", purchase_place: "Beit el Khobz Bakery", purchase_date: "2026-05-07",
    citizen_priority: "Medium", email: "citizen7@email.com", telephone: "+961 3 777888",
    submitted_at: "2026-05-08T13:10:00", attachment: null,
    ai_priority: "Medium", category: "Food Safety",
    recommended_action: "Send advisory notice to establishment regarding stock rotation practices.",
    reasoning: "YELLOW zone establishment (1 prior violation). Zone-based rule requires at least MEDIUM priority. Content describes a minor freshness issue, not an acute health risk, so priority remains at the zone-mandated floor of MEDIUM.",
    status: "Resolved",
  },
  {
    id: "CMP-2026-0149", subject: "Unsafe wiring on imported space heater",
    message: "Bought a space heater that sparked and emitted smoke within minutes of use. The plug appears poorly insulated and could be a fire hazard.",
    province: "North Lebanon", purchase_place: "Tripoli Textiles Co.", purchase_date: "2026-05-06",
    citizen_priority: "High", email: "citizen8@email.com", telephone: "+961 3 888999",
    submitted_at: "2026-05-07T19:30:00", attachment: "heater_damage.jpg",
    ai_priority: "Critical", category: "Unsafe Goods",
    recommended_action: "Immediate product recall review and on-site inspection within 24 hours.",
    reasoning: "YELLOW zone establishment, but the complaint describes a fire-hazard product malfunction with photographic evidence. Safety-critical content involving fire risk overrides the zone floor and is escalated to CRITICAL regardless of prior violation count.",
    status: "New",
  },
  {
    id: "CMP-2026-0150", subject: "Incorrect change given at checkout",
    message: "I was given less change than expected, about 5,000 LBP short. When I pointed it out, the cashier corrected it without issue.",
    province: "Bekaa", purchase_place: "Baalbek Dairy Farm Shop", purchase_date: "2026-05-05",
    citizen_priority: "Low", email: "citizen9@email.com", telephone: "+961 3 999000",
    submitted_at: "2026-05-06T12:00:00", attachment: null,
    ai_priority: "Medium", category: "Price Fraud",
    recommended_action: "Note for monitoring; escalate if pattern of short-changing complaints emerges.",
    reasoning: "YELLOW zone establishment (3 prior violations, 1 open complaint), so zone rule mandates at least MEDIUM. The incident itself was resolved on the spot, but the establishment's history warrants tracking rather than dismissal.",
    status: "Under Review",
  },
  {
    id: "CMP-2026-0151", subject: "Restaurant kitchen visibly unhygienic",
    message: "Through the open kitchen window I could see food prep surfaces with visible dirt and flies near uncovered ingredients. Staff were not wearing gloves while handling raw chicken.",
    province: "Beirut", purchase_place: "Le Gourmet Bistro", purchase_date: "2026-05-04",
    citizen_priority: "Medium", email: "citizen10@email.com", telephone: "+961 3 000111",
    submitted_at: "2026-05-05T15:45:00", attachment: "kitchen_photo.jpg",
    ai_priority: "High", category: "Hygiene Violation",
    recommended_action: "Schedule hygiene inspection within 48 hours.",
    reasoning: "YELLOW zone establishment (2 prior violations). Citizen rated Medium, but visible hygiene violations involving raw poultry handling represent a meaningful contamination risk, escalating this to HIGH.",
    status: "New",
  },
  {
    id: "CMP-2026-0152", subject: "Advertised discount not honored at register",
    message: "A large sign advertised 30% off all canned goods, but the register charged full price. When I asked, staff said the sign was outdated but it was still displayed.",
    province: "Beirut", purchase_place: "Al Rabih Supermarket", purchase_date: "2026-05-03",
    citizen_priority: "Low", email: "citizen11@email.com", telephone: "+961 3 111000",
    submitted_at: "2026-05-04T10:20:00", attachment: "discount_sign.jpg",
    ai_priority: "High", category: "Price Fraud",
    reasoning: "RED zone establishment with 6 prior violations and 3 open complaints. Misleading advertised pricing is a consumer-protection violation, and the establishment's risk zone (RED) elevates any complaint to at least HIGH per the zone-based escalation rule.",
    recommended_action: "Refer to pricing enforcement for advertising compliance check within 48 hours.",
    status: "New",
  },
  {
    id: "CMP-2026-0153", subject: "Pharmacy selling medication past expiry",
    message: "I was sold a box of antihistamines that expired four months ago. The pharmacist did not notice until I pointed it out.",
    province: "South Lebanon", purchase_place: "Marina Pharmacy", purchase_date: "2026-05-02",
    citizen_priority: "High", email: "citizen12@email.com", telephone: "+961 3 222111",
    submitted_at: "2026-05-03T09:00:00", attachment: "medicine_box.jpg",
    ai_priority: "High", category: "Food Safety",
    recommended_action: "Dispatch inspector within 48 hours to audit pharmaceutical stock dates.",
    reasoning: "GREEN zone establishment with no prior violations, so this is not zone-escalated. However, expired medication poses a genuine health risk and matches the citizen's High rating — no mismatch here.",
    status: "New",
  },
];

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
  "Scam / Fraudulent Practice": { icon: BadgeAlert, color: "#6B3FA0" },
  "Unsafe Goods": { icon: ShieldAlert, color: "#B3261E" },
  "Service Quality": { icon: Users, color: "#5B6470" },
  "Other": { icon: AlertTriangle, color: "#5B6470" },
};

/* ============================================================
   HELPERS
   ============================================================ */

function matchEstablishment(name) {
  return ESTABLISHMENTS.find((e) => e.name === name);
}

function withEstablishment(complaint) {
  const est = matchEstablishment(complaint.purchase_place);
  return { ...complaint, establishment: est || null };
}

const COMPLAINTS = COMPLAINTS_RAW.map(withEstablishment);

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function formatDateTime(iso) {
  const d = new Date(iso);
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
  const meta = CATEGORY_META[category] || CATEGORY_META.Other;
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

function MismatchFlag({ citizen, ai }) {
  if (citizen === ai) return null;
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-md"
      style={{ backgroundColor: "#1B2A4A0F", color: "#1B2A4A" }}
      title={`Citizen rated this ${citizen}; AI assessed it as ${ai}`}
    >
      <AlertTriangle size={12} strokeWidth={2.5} />
      Mismatch: citizen said {citizen}
    </span>
  );
}

function StatusPill({ status }) {
  const map = {
    New: { bg: "#EEF1F6", text: "#1B2A4A" },
    "Assigned to Inspector": { bg: "#E8EEF7", text: "#1B5E8C" },
    "Under Review": { bg: "#FEF3E2", text: "#B45309" },
    Resolved: { bg: "#EAF6EC", text: "#1E6B30" },
  };
  const s = map[status] || map.New;
  return (
    <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: s.bg, color: s.text }}>
      {status}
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

      <select className={selectClass} value={filters.mismatchOnly} onChange={(e) => update("mismatchOnly", e.target.value)}>
        <option value="All">Mismatches: All</option>
        <option value="Yes">Mismatches only</option>
      </select>

      <div className="flex-1 min-w-[160px]" />

      <button
        className="flex items-center gap-1.5 text-sm font-semibold text-[#1B2A4A] border border-[#1B2A4A]/15 rounded-lg px-3 py-2 hover:bg-[#1B2A4A]/5 transition-colors"
        onClick={() => setFilters((f) => ({ ...f, sort: f.sort === "priority" ? "date" : "priority" }))}
      >
        <ArrowUpDown size={14} />
        Sort: {filters.sort === "priority" ? "Priority" : "Date submitted"}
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
        <PriorityBadge level={complaint.ai_priority} />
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
            <MismatchFlag citizen={complaint.citizen_priority} ai={complaint.ai_priority} />
          </div>

          {/* Citizen vs AI comparison */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4 bg-[#F7F6F3]">
              <div className="text-xs uppercase font-semibold text-[#5B6470] tracking-wider mb-1">Citizen-stated priority</div>
              <PriorityBadge level={complaint.citizen_priority} />
            </div>
            <div className="rounded-xl border border-[#1B2A4A]/8 p-4" style={{ backgroundColor: PRIORITY_STYLES[complaint.ai_priority].bg + "60" }}>
              <div className="text-xs uppercase font-semibold text-[#5B6470] tracking-wider mb-1">AI-assigned priority</div>
              <PriorityBadge level={complaint.ai_priority} />
            </div>
          </div>

          {/* Full message */}
          <div>
            <h3 className="text-sm font-semibold text-[#1B2A4A] mb-2 uppercase tracking-wide">Complaint details</h3>
            <p className="text-[#3D4859] leading-relaxed whitespace-pre-line">{complaint.message}</p>
          </div>

          {/* Attachment */}
          {complaint.attachment && (
            <div className="flex items-center gap-2 text-sm text-[#5B6470] bg-[#F7F6F3] rounded-lg px-3 py-2 border border-[#1B2A4A]/5 w-fit">
              <ImageIcon size={15} />
              Attachment: {complaint.attachment}
            </div>
          )}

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
            <div className="flex items-center gap-2 text-[#3D4859]"><Mail size={14} className="text-[#5B6470]" /> {complaint.email}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><Phone size={14} className="text-[#5B6470]" /> {complaint.telephone}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><MapPin size={14} className="text-[#5B6470]" /> {complaint.province}</div>
            <div className="flex items-center gap-2 text-[#3D4859]"><Calendar size={14} className="text-[#5B6470]" /> Purchase date: {complaint.purchase_date ? formatDate(complaint.purchase_date) : "—"}</div>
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
              No matching establishment record found for "{complaint.purchase_place}".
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
    status: "All", mismatchOnly: "All", sort: "priority",
  });

  const provinces = useMemo(() => [...new Set(COMPLAINTS.map((c) => c.province))].sort(), []);
  const categories = useMemo(() => [...new Set(COMPLAINTS.map((c) => c.category))].sort(), []);

  const filtered = useMemo(() => {
    let list = complaints.filter((c) => {
      if (filters.priority !== "All" && c.ai_priority !== filters.priority) return false;
      if (filters.category !== "All" && c.category !== filters.category) return false;
      if (filters.province !== "All" && c.province !== filters.province) return false;
      if (filters.zone !== "All" && (!c.establishment || c.establishment.zone !== filters.zone)) return false;
      if (filters.status !== "All" && c.status !== filters.status) return false;
      if (filters.mismatchOnly === "Yes" && c.citizen_priority === c.ai_priority) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (filters.sort === "priority") {
        return PRIORITY_ORDER[a.ai_priority] - PRIORITY_ORDER[b.ai_priority];
      }
      return new Date(b.submitted_at) - new Date(a.submitted_at);
    });
    return list;
  }, [complaints, filters]);

  const counts = useMemo(() => {
    const c = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    complaints.forEach((x) => c[x.ai_priority]++);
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
   PAGE 2 (embedded as modal — see ComplaintDetail above)
   ============================================================ */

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

function EstablishmentsPage({ complaints, onOpenComplaint }) {
  const [filters, setFilters] = useState({ province: "All", sector: "All", zone: "All" });
  const [selected, setSelected] = useState(null);

  const provinces = useMemo(() => [...new Set(ESTABLISHMENTS.map((e) => e.province))].sort(), []);
  const sectors = useMemo(() => [...new Set(ESTABLISHMENTS.map((e) => e.sector))].sort(), []);

  const filtered = ESTABLISHMENTS.filter((e) => {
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

function AnalyticsPage({ complaints }) {
  const total = complaints.length;
  const mismatches = complaints.filter((c) => c.citizen_priority !== c.ai_priority).length;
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

  const priorityComparison = useMemo(() => {
    return Object.keys(PRIORITY_ORDER).map((p) => ({
      name: p,
      citizen: complaints.filter((c) => c.citizen_priority === p).length,
      ai: complaints.filter((c) => c.ai_priority === p).length,
    }));
  }, [complaints]);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-[#1B2A4A]" style={{ fontFamily: "'Source Serif 4', serif" }}>Overview</h1>
        <p className="text-sm text-[#5B6470] mt-1">System-wide triage statistics.</p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Total complaints" value={total} />
        <StatCard label="Critical" value={critical} accent={PRIORITY_STYLES.Critical.text} />
        <StatCard label="Priority mismatches" value={`${mismatches} (${Math.round((mismatches / total) * 100)}%)`} accent="#1B5E8C" />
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
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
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
              <Bar dataKey="value" radius={[0, 6, 6, 0]}>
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
              <Bar dataKey="value" fill="#1B2A4A" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Complaints by establishment zone">
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={byZone} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={85} label>
                {byZone.map((entry, idx) => <Cell key={idx} fill={entry.fill} />)}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Citizen-stated vs AI-assigned priority" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={priorityComparison}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: "#5B6470" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="citizen" name="Citizen-stated" fill="#9CA8C2" radius={[6, 6, 0, 0]} />
              <Bar dataKey="ai" name="AI-assigned" fill="#1B2A4A" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <p className="text-xs text-[#5B6470] mt-2">
            This comparison illustrates the core problem the triage engine solves: citizens often over- or under-estimate
            urgency, while the AI applies consistent criteria informed by establishment risk history.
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
   APP SHELL
   ============================================================ */

const NAV_ITEMS = [
  { key: "queue", label: "Complaints Queue", icon: ClipboardList },
  { key: "establishments", label: "Establishments", icon: LayoutGrid },
  { key: "analytics", label: "Overview", icon: BarChart3 },
];

export default function ComplaintTriageDashboard() {
  const [page, setPage] = useState("queue");
  const [complaints, setComplaints] = useState(COMPLAINTS);
  const [activeComplaint, setActiveComplaint] = useState(null);

  const handleStatusChange = (id, status) => {
    setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
    setActiveComplaint((prev) => (prev && prev.id === id ? { ...prev, status } : prev));
  };

  const handleViewEstablishment = (est) => {
    setActiveComplaint(null);
    setPage("establishments");
    // EstablishmentsPage manages its own "selected" state internally;
    // for a fuller implementation, lift that state up here so it can
    // be pre-selected when navigating from the complaint detail view.
  };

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
        {page === "queue" && (
          <QueuePage complaints={complaints} onOpen={setActiveComplaint} onStatusChange={handleStatusChange} />
        )}
        {page === "establishments" && (
          <EstablishmentsPage complaints={complaints} onOpenComplaint={setActiveComplaint} />
        )}
        {page === "analytics" && <AnalyticsPage complaints={complaints} />}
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
