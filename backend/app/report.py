"""LLM-generated violation report: maps a complaint to the food-safety and
consumer-protection protocols it likely violates (Ministry of Health / MOET),
plus a ministry-jurisdiction ruling.

Two providers, picked automatically from whichever key is configured:
  ANTHROPIC_API_KEY  -> Claude (claude-opus-4-8) — paid, highest quality
  GEMINI_API_KEY     -> Google Gemini (gemini-2.5-flash) — FREE tier, no card
                        (get a key at https://aistudio.google.com/apikey)

Both use structured output validated against the same Pydantic schema, so the
dashboard renders identical reports either way. 503 if neither key is set.
"""

from __future__ import annotations

import os

from pydantic import BaseModel

CLAUDE_MODEL = "claude-opus-4-8"
GEMINI_MODEL = "gemini-2.5-flash"

SYSTEM_PROMPT = """\
You are a regulatory compliance analyst for Lebanon's Ministry of Economy and
Trade (Consumer Protection Directorate), working alongside the Ministry of
Public Health. You review consumer complaints against food establishments and
identify which food safety and public health protocols were likely violated.

Ground your analysis in the Lebanese regulatory framework, citing the most
specific applicable instrument:
- Food Safety Law No. 35/2015 (hygiene, traceability, recall, establishment duties)
- Consumer Protection Law No. 659/2005 (pricing, fraud, misleading practices)
- Ministry of Public Health circulars on food handling, cold chain, and sanitation
- Codex Alimentarius standards where no specific national text applies

Rules:
- Only list violations supported by the complaint text or establishment record;
  do not speculate beyond the evidence.
- Quote or closely paraphrase the supporting evidence for each violation.
- Severity: "Critical" = imminent health risk, "Major" = clear regulatory breach,
  "Minor" = procedural/documentation issue.
- This report assists a human inspector; it is not a legal determination.

Jurisdiction ruling — decide whether this complaint is within MOET's
consumer-protection mandate (commercial establishments: retail, restaurants,
food shops, pricing, fraud, misleading practices; food-retail hygiene is
handled jointly with MoPH so it stays within mandate). Redirect when the core
issue belongs elsewhere:
- Hospitals, clinics, pharmacies, medical acts, medication quality -> Ministry of Public Health
- Municipal water supply, electricity (EDL), generators billing -> Ministry of Energy and Water
- Telecom operators, internet providers -> Ministry of Telecommunications
- Workplace safety, employment disputes -> Ministry of Labour
- Farm-level agriculture, livestock, pesticides -> Ministry of Agriculture
- Schools, private tuition fees -> Ministry of Education
Set within_moet_mandate=false and name the ministry only when the complaint is
clearly out of scope; when mixed or doubtful, keep it with MOET and note the
doubt in the reason.
"""


class Violation(BaseModel):
    protocol: str          # name of the violated protocol / standard
    reference: str         # legal/regulatory citation, e.g. "Law 35/2015, Art. 7"
    severity: str          # Critical | Major | Minor
    evidence: str          # supporting quote/paraphrase from the complaint
    required_action: str   # what the inspector should verify or enforce


class Jurisdiction(BaseModel):
    within_moet_mandate: bool    # False -> complaint belongs to another ministry
    redirect_ministry: str | None  # e.g. "Ministry of Public Health"; None if in mandate
    reason: str                  # why it stays with MOET or should be redirected


class ViolationReport(BaseModel):
    summary: str                 # 2-3 sentence overview of the case
    violations: list[Violation]
    recommended_priority: str    # Critical | High | Medium | Low
    jurisdiction: Jurisdiction   # ministry routing ruling
    inspector_notes: str         # caveats, what to verify on site


def _complaint_context(rec: dict) -> str:
    """Render the triaged record as context for the analyst prompt."""
    lines = [
        f"Complaint ID: {rec['complaint_id']}",
        f"Establishment: {rec['establishment_name']}",
        f"Province: {rec['province'] or 'unknown'}",
        f"Predicted category: {rec['predicted_category']}",
        f"Engine priority: {rec['priority_category']} (score {rec['triage_score']}/100)",
    ]
    if rec.get("citizen_priority"):
        lines.append(f"Citizen-stated priority: {rec['citizen_priority']}")
    if rec.get("matched"):
        lines += [
            f"Establishment zone: {rec['zone']}",
            f"Prior violations on record: {rec['violations']}",
            f"Open complaints: {rec['open_complaints']}",
            f"Last inspection: {rec['last_inspection']}",
        ]
    else:
        lines.append("Establishment: no registry match (zone unknown).")
    lines += ["", "Complaint text:", rec["message"]]
    return "\n".join(lines)


USER_PROMPT = "Analyze this consumer complaint and produce the violation report.\n\n"


def _looks_real(key: str, prefix: str = "") -> bool:
    return bool(key) and "paste" not in key and key.startswith(prefix)


def _via_claude(rec: dict) -> dict:
    import anthropic  # imported lazily so the rest of the app runs without it

    client = anthropic.Anthropic()
    response = client.messages.parse(
        model=CLAUDE_MODEL,
        max_tokens=16000,
        thinking={"type": "adaptive"},
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": USER_PROMPT + _complaint_context(rec)}],
        output_format=ViolationReport,
    )
    report = response.parsed_output
    if report is None:
        raise RuntimeError("model did not return a parseable report")
    return report.model_dump()


def _via_gemini(rec: dict) -> dict:
    from google import genai  # imported lazily, same reason

    client = genai.Client()  # reads GEMINI_API_KEY from the environment
    response = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=USER_PROMPT + _complaint_context(rec),
        config={
            "system_instruction": SYSTEM_PROMPT,
            "response_mime_type": "application/json",
            "response_schema": ViolationReport,
        },
    )
    report = response.parsed
    if report is None:
        report = ViolationReport.model_validate_json(response.text)
    return report.model_dump()


def generate_report(rec: dict) -> dict:
    """Generate the report via whichever provider has a key configured.

    Raises RuntimeError if no key is set; provider API errors propagate for
    the endpoint to translate into an HTTP status.
    """
    if _looks_real(os.environ.get("ANTHROPIC_API_KEY", ""), "sk-ant-"):
        return _via_claude(rec)
    if _looks_real(os.environ.get("GEMINI_API_KEY", "")):
        return _via_gemini(rec)
    raise RuntimeError(
        "No LLM API key configured. Put GEMINI_API_KEY (free — "
        "https://aistudio.google.com/apikey) or ANTHROPIC_API_KEY in the .env "
        "file at the project root."
    )
