# LLM Implementation Guide — MoH Violation Report & Ministry Redirection

How the LLM features in this system are implemented, why they're built this
way, and how to extend them.

## What the LLM does

For any complaint, on demand, Claude produces a **structured violation
report**:

| Field | Meaning |
|---|---|
| `summary` | 2–3 sentence overview of the case |
| `violations[]` | Each: protocol name, legal reference (e.g. *Food Safety Law 35/2015, Art. 7*), severity (Critical/Major/Minor), evidence quote, required inspector action |
| `recommended_priority` | The LLM's own Critical/High/Medium/Low read — cross-checked in the UI against the ML triage engine and the citizen's rating |
| `jurisdiction` | `within_moet_mandate` (bool), `redirect_ministry`, `reason` — drives the "Redirected" workflow |
| `inspector_notes` | Caveats and what to verify on site |

## Architecture

```
Dashboard "Generate report" button
  └─ POST /api/complaints/{id}/report        (backend/app/main.py)
       ├─ cached in SQLite? → return it (no API cost)
       └─ generate_report(record)            (backend/app/report.py)
            └─ provider picked by configured key:
                 ANTHROPIC_API_KEY → Claude claude-opus-4-8 (paid, best quality)
                 GEMINI_API_KEY    → Gemini gemini-2.5-flash (FREE tier, no card)
                 ├─ system prompt: Lebanese regulatory framework + rules
                 ├─ user message: complaint text + triage context
                 └─ structured output (same Pydantic schema) → validated JSON
       └─ store.set_report() → SQLite violation_reports table
```

Key decisions:

1. **On-demand, not bulk.** Reports are generated only when a reviewer clicks
   the button, then cached forever in `data/triage.db`. Each complaint costs
   one API call, once. (If you ever want to pre-generate all 1,000, use the
   Batches API — it's 50% cheaper and asynchronous.)

2. **Structured outputs, not prompt-and-parse.** We use
   `client.messages.parse(..., output_format=ViolationReport)` with a
   Pydantic schema (`backend/app/report.py`). The API *guarantees* the
   response matches the schema — no regex parsing, no malformed-JSON retries.
   The same Pydantic classes serve as the API contract and the documentation.

3. **Model choice: `claude-opus-4-8`** with adaptive thinking
   (`thinking={"type": "adaptive"}`), so the model reasons harder on messy
   complaints and answers fast on obvious ones. To cut cost ~40% at slightly
   lower quality, switch the `REPORT_MODEL` constant to `claude-sonnet-4-6`.

4. **Grounded prompting.** The system prompt names the specific legal
   instruments (Law 35/2015, Law 659/2005, MoPH circulars, Codex Alimentarius)
   and forbids speculation beyond the complaint text — every violation must
   carry an evidence quote. This is the main defense against hallucinated
   findings; the UI additionally labels every report as AI-generated decision
   support, not a legal determination.

5. **Jurisdiction ruling in the same call.** Ministry redirection is one more
   field in the same schema, not a second API call. The prompt lists MOET's
   mandate and the redirect map (MoPH, Energy & Water, Telecom, Labour,
   Agriculture, Education) with a "when in doubt, keep it with MOET" rule.
   The UI turns a `within_moet_mandate: false` ruling into a banner with a
   one-click "Mark as Redirected" action — a human always confirms; the LLM
   never redirects on its own.

## Configuration

- **API keys** live in the project-root `.env` file (loaded by `python-dotenv`
  at startup; gitignored). Either works — Claude wins if both are set:
  - `GEMINI_API_KEY` — **free**, no card: https://aistudio.google.com/apikey
  - `ANTHROPIC_API_KEY` — paid, highest quality: https://platform.claude.com
- **Failure modes:** missing/placeholder key → HTTP 503 with instructions;
  upstream API errors → HTTP 502. The rest of the app works without a key.
- **Cost:** one report is roughly 1–2K input + 1–3K output tokens — about
  $0.04–0.09 per complaint at Opus 4.8 pricing ($5/$25 per MTok), paid once
  per complaint thanks to caching.

## How to extend

- **New report fields** (e.g. estimated fine range, repeat-offender flag):
  add the field to the Pydantic model in `report.py`, mention it in the
  system prompt, and render it in `ViolationReportSection`
  (`dashboard/src/ComplaintTriageDashboard.jsx`). Old cached reports won't
  have the field — guard with optional chaining, or regenerate via
  `POST /api/complaints/{id}/report?force=true`.
- **Bulk generation:** loop over `store.complaints` calling
  `generate_report`, or port to the Batches API for half price.
- **Arabic complaints:** no change needed — Claude handles Arabic natively;
  if you want the report itself in Arabic, add one line to the system prompt.

## Testing without spending money

`POST /api/complaints/{id}/report` with no key returns the 503 path.
With a key, generate one report for a single complaint and inspect the JSON
in `data/triage.db` (`SELECT report_json FROM violation_reports;`) before
rolling it out to reviewers.
