# AI-Powered Complaint Triage System

A prototype for the **Consumer Protection Directorate**, Lebanese Ministry of
Economy & Trade (MOET). It reads consumer complaints, judges urgency against the
complained-about establishment's violation history, and presents a prioritized,
actionable dashboard for ministry supervisors.

## Architecture — two deliberate layers

The triage logic is **split in two** so the absolute zone rules can never be
overridden by a fuzzy model:

| Layer | What it does | Tech |
|-------|--------------|------|
| **Layer 1 — ML classifier** (`classifier.py`) | The *only* AI. Predicts the complaint **category** from message text + a confidence. Never sees zones or violations. | TF-IDF + Logistic Regression (scikit-learn) |
| **Layer 2 — rule engine** (`rules.py`) | Deterministic. Takes predicted category + establishment data → final 4-field triage via explicit rules. All priority logic lives here. | Plain Python (no ML) |

### Layer 1 — honest evaluation
- Trained on `consumer_complaints` message → category (the real, pre-existing labels).
- **5-fold cross-validated accuracy: 97.4% ± 1.0%** (headline); single 80/20 held-out split: 99.0%.
- Per-complaint **confidence** via `predict_proba`; predictions below **0.5** are flagged
  **"needs human review"** (the bundled corpus is scored *out-of-fold* so this flag is
  leakage-free and meaningful — flagged predictions are only ~60% accurate vs ~99.7% for confident ones).

### Why ~97% — and why Logistic Regression (not just asserted: benchmarked)
**Is 97% suspiciously high?** No, and it's not leakage (we use stratified out-of-fold CV).
The majority-class baseline is **22%**, so the task is genuinely learned — and the categories
are *lexically near-disjoint* in this (templated) dataset, which `reports/8_keyword_heatmap.png`
shows as a clean block-diagonal. On messier real-world complaints, expect lower accuracy.

**Every reasonable model lands in the same 96–98% band** (`reports/6_model_comparison.png`,
5-fold CV on identical TF-IDF features):

| Model | Accuracy | macro-F1 | proba? | per-term interpretable? |
|-------|----------|----------|--------|--------------------------|
| Linear SVM | 0.978 ± 0.009 | 0.978 | ✗ | ✓ |
| **Logistic Regression** | **0.974 ± 0.010** | **0.975** | **✓** | **✓** |
| Complement NB | 0.967 ± 0.012 | 0.968 | ✓ | ✓ |
| Random Forest | 0.963 ± 0.015 | 0.963 | ✓ | ✗ |
| Multinomial NB | 0.959 ± 0.012 | 0.960 | ✓ | ✓ |
| _Majority baseline_ | _0.220_ | _0.072_ | – | – |

LogReg and Linear SVM are a **statistical tie** (overlapping error bars). We pick **Logistic
Regression** because it is the only top model that is **both**: (1) probability-calibrated —
required for the confidence-based human-review flag; and (2) per-term interpretable — its
coefficients directly produce the dashboard's `reasoning` ("key terms: …"). Linear SVM gives no
native probabilities; Random Forest isn't per-term interpretable and scores lower. For 1000 short
labeled texts, deep/transformer models would overfit, need a GPU, and lose interpretability —
unjustified here.

### Layer 2 — absolute zone escalation floors
Enforced as hard `if` logic, escalating **upward only**:
- 🟢 **GREEN** (0 violations) → LOW or MEDIUM (content only)
- 🟡 **YELLOW** (1–3) → at least MEDIUM
- 🔴 **RED** (4+) → at least HIGH; **CRITICAL** if content is severe (`food_safety`/`hygiene`)

Category → base severity (tunable in `config.py`):
`food_safety`,`hygiene` → SEVERE · `price_fraud` → MODERATE · `service_quality`,`licensing` → MILD

Each complaint gets all 4 fields: **triage_score** (0–100), **priority_category**,
**recommended_action**, **reasoning** (states the predicted category + key terms, the
zone/violations, and which rule escalated it).

## Data note
The two source files ship as **Excel (`.xlsx`)** despite their `.csv` names; they are read
with `openpyxl` and kept under `data/`. Establishment matching is by name (whitespace/case
normalized); a miss → zone `UNKNOWN`, triaged on content alone (never crashes).

## Run it

```bash
# 1. install backend deps (one time)
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt

# 2. train the classifier (writes backend/model.joblib)
.venv/bin/python -m backend.app.classifier

# 3a. build the React dashboard (one time / after UI changes)
cd dashboard && npm install && npm run build && cd ..

# 3b. start the API — it serves the built dashboard too
.venv/bin/uvicorn backend.app.main:app --port 8077
#     open http://127.0.0.1:8077/
```

### Dev mode (hot-reload UI)
```bash
.venv/bin/uvicorn backend.app.main:app --port 8077    # terminal 1: API
cd dashboard && npm run dev                            # terminal 2: Vite @ 5173
#  open http://127.0.0.1:5173/  (Vite proxies /api -> :8077)
```

## Frontend — React dashboard (`dashboard/`)
A React 19 + Vite + Tailwind + Recharts dashboard (Queue / Establishments / Overview).
It is **data-driven by the API** via `dashboard/src/api.js`, which adapts the backend's
fields to the UI and surfaces the engine's **triage_score** and **needs-review** signals.
> Note: the original design included a "citizen vs AI priority mismatch" feature. The real
> data has no citizen-priority field (per the brief), so that feature was replaced with the
> triage_score and low-confidence review signals the engine actually produces.
> A minimal vanilla-JS dashboard also exists in `frontend/` (superseded; kept as a fallback —
> the backend serves `dashboard/dist` when present, else `frontend/`).

## Tests
```bash
.venv/bin/python -m backend.app.test_rules   # zone-floor assertions (45 checks)
.venv/bin/python -m backend.app.test_e2e     # full-corpus acceptance checks
```

## Diagnostic figures
```bash
.venv/bin/python -m backend.app.visualize    # writes reports/1..5 + 7,8
.venv/bin/python -m backend.app.benchmark     # writes reports/6_model_comparison.png
```
- `1_performance.png` — confusion matrix, per-class F1, 5-fold accuracy
- `2_overfitting.png` — learning curve; train↔CV gap = **0.026** (little overfitting)
- `3_confidence.png` — confidence histogram + accuracy-by-confidence (justifies the 0.5 review flag)
- `4_merge_correlation.png` — **should we merge the datasets for the model?** category↔zone is
  near-independent (Cramér's V = **0.07**), while zone↔final-priority is strong (V = **0.78**).
  Conclusion: merging adds no signal to Layer 1; the join belongs in Layer 2.
- `5_triage_outputs.png` — final priority distribution + score-by-band
- `6_model_comparison.png` — 6 classifiers on identical features (all 96–98%; baseline 22%)
- `7_keywords_per_category.png` — top discriminative terms per category (category↔keyword correlation)
- `8_keyword_heatmap.png` — term×category weights; block-diagonal explains the high accuracy

### Why the datasets are NOT merged for the classifier
Layer 1 trains on message text alone. Merging establishment features (zone/violations) would
(a) break the guarantee that the model can't influence priority, (b) risk the model learning
"this establishment is usually X" shortcuts, and (c) add essentially no predictive signal — a
complaint's *category* depends on what the citizen wrote, not the establishment's record
(empirically, category↔zone Cramér's V = 0.07). The join is done deterministically in Layer 2,
exactly where it carries real signal (zone↔priority V = 0.78).

## API
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/complaints` | all triaged, CRITICAL→LOW (filters: `priority`,`province`,`zone`,`needs_review`) |
| GET | `/api/complaints/{id}` | one complaint, full triage output |
| GET | `/api/establishments` | establishments with zone info |
| GET | `/api/summary` | aggregate stats (priority/zone counts, needs-review) |
| POST | `/api/complaints/{id}/action` | update workflow status |

## Layout
```
backend/app/
  config.py        tunable policy: severity map, zone floors, thresholds, score bands
  data_loader.py   load xlsx + establishment matching
  classifier.py    Layer 1 (TF-IDF + LogReg) + out-of-fold scoring
  rules.py         Layer 2 deterministic rule engine
  pipeline.py      complaint → category → match → rules → cached results
  main.py          FastAPI app + serves the dashboard
  test_rules.py    zone-floor unit tests
  test_e2e.py      full-corpus acceptance tests
dashboard/         React 19 + Vite + Tailwind + Recharts UI (primary)
  src/api.js       fetch + adapter: backend fields -> UI shape
  src/ComplaintTriageDashboard.jsx
frontend/          legacy vanilla dashboard (fallback)
data/              consumer_complaints.xlsx · establishments.xlsx
```
