"""Generate diagnostic figures into reports/.

Run: .venv/bin/python -m backend.app.visualize

Produces:
  1_performance.png      confusion matrix + per-class F1 + 5-fold accuracy
  2_overfitting.png      learning curve (train vs cross-val) — the overfitting view
  3_confidence.png       confidence histogram + accuracy-by-confidence (justifies the 0.5 flag)
  4_merge_correlation.png   category vs zone/violations vs priority — answers "should we merge?"
  5_triage_outputs.png   priority distribution + score-by-band + violations->priority
"""

from __future__ import annotations

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import confusion_matrix, f1_score
from sklearn.model_selection import cross_val_predict, learning_curve, train_test_split

from . import config
from .classifier import _cv, build_pipeline
from .data_loader import (
    build_establishment_index,
    load_complaints,
    load_establishments,
    match_establishment,
)

REPORTS = config.ROOT / "reports"
REPORTS.mkdir(exist_ok=True)

ZONE_COLORS = {"GREEN": "#2e8b57", "YELLOW": "#d4ac0d", "RED": "#c0392b"}
PRIORITY_COLORS = {"LOW": "#5a8f69", "MEDIUM": "#d4ac0d", "HIGH": "#e67e22", "CRITICAL": "#c0392b"}


def cramers_v(confusion: np.ndarray) -> float:
    """Association strength between two categoricals, 0 (independent)..1 (perfect)."""
    chi2 = ((confusion - confusion.sum(0)[None, :] * confusion.sum(1)[:, None] / confusion.sum()) ** 2
            / (confusion.sum(0)[None, :] * confusion.sum(1)[:, None] / confusion.sum())).sum()
    n = confusion.sum()
    r, k = confusion.shape
    return float(np.sqrt(chi2 / n / (min(r, k) - 1)))


def _merged() -> pd.DataFrame:
    """Complaints joined to their establishment (the Layer-2 join), for analysis."""
    c = load_complaints()
    e = load_establishments()
    idx = build_establishment_index(e)
    rows = []
    for r in c.to_dict("records"):
        est = match_establishment(r["establishment_name"], idx)
        rows.append({
            "category": r["category"],
            "zone": est["zone"] if est else "UNKNOWN",
            "violations": est["violations"] if est else np.nan,
        })
    return pd.DataFrame(rows)


# --- Figure 1: performance --------------------------------------------------
def fig_performance():
    df = load_complaints()
    X, y = df["message"], df["category"]
    Xtr, Xte, ytr, yte = train_test_split(
        X, y, test_size=config.TEST_SIZE, random_state=config.RANDOM_STATE, stratify=y)
    pipe = build_pipeline().fit(Xtr, ytr)
    ypred = pipe.predict(Xte)
    labels = sorted(y.unique())

    cm = confusion_matrix(yte, ypred, labels=labels)
    f1s = f1_score(yte, ypred, labels=labels, average=None)
    from sklearn.model_selection import cross_val_score
    folds = cross_val_score(build_pipeline(), X, y, cv=_cv(), n_jobs=-1)

    fig, ax = plt.subplots(1, 3, figsize=(16, 4.8))

    ax[0].imshow(cm, cmap="Blues")
    ax[0].set_xticks(range(len(labels))); ax[0].set_xticklabels(labels, rotation=45, ha="right")
    ax[0].set_yticks(range(len(labels))); ax[0].set_yticklabels(labels)
    ax[0].set_xlabel("Predicted"); ax[0].set_ylabel("Actual")
    ax[0].set_title("Confusion matrix (held-out 20%)")
    for i in range(len(labels)):
        for j in range(len(labels)):
            ax[0].text(j, i, cm[i, j], ha="center", va="center",
                       color="white" if cm[i, j] > cm.max() / 2 else "black")

    ax[1].barh(labels, f1s, color="#1f6feb")
    ax[1].set_xlim(0, 1.0); ax[1].set_xlabel("F1 score")
    ax[1].set_title("Per-class F1 (held-out)")
    for i, v in enumerate(f1s):
        ax[1].text(v - 0.02, i, f"{v:.2f}", ha="right", va="center", color="white")

    ax[2].bar(range(1, 6), folds, color="#5a8f69")
    ax[2].axhline(folds.mean(), ls="--", color="#c0392b",
                  label=f"mean {folds.mean():.3f} ± {folds.std():.3f}")
    ax[2].set_ylim(0.9, 1.0); ax[2].set_xlabel("Fold"); ax[2].set_ylabel("Accuracy")
    ax[2].set_title("5-fold cross-validation accuracy"); ax[2].legend()

    fig.suptitle("Layer 1 classifier — performance", fontweight="bold")
    fig.tight_layout()
    fig.savefig(REPORTS / "1_performance.png", dpi=120)
    plt.close(fig)
    print("  wrote 1_performance.png")


# --- Figure 2: overfitting (learning curve) --------------------------------
def fig_overfitting():
    df = load_complaints()
    sizes, train_scores, val_scores = learning_curve(
        build_pipeline(), df["message"], df["category"],
        train_sizes=np.linspace(0.1, 1.0, 8), cv=_cv(), n_jobs=-1,
        scoring="accuracy", shuffle=True, random_state=config.RANDOM_STATE)
    tr_m, tr_s = train_scores.mean(1), train_scores.std(1)
    va_m, va_s = val_scores.mean(1), val_scores.std(1)

    fig, ax = plt.subplots(figsize=(8, 5.2))
    ax.plot(sizes, tr_m, "o-", color="#1f6feb", label="Training accuracy")
    ax.fill_between(sizes, tr_m - tr_s, tr_m + tr_s, alpha=0.12, color="#1f6feb")
    ax.plot(sizes, va_m, "o-", color="#c0392b", label="Cross-val accuracy")
    ax.fill_between(sizes, va_m - va_s, va_m + va_s, alpha=0.12, color="#c0392b")
    gap = tr_m[-1] - va_m[-1]
    ax.annotate(f"final gap = {gap:.3f}\n(small gap → little overfitting)",
                xy=(sizes[-1], (tr_m[-1] + va_m[-1]) / 2),
                xytext=(sizes[len(sizes)//2], 0.93),
                arrowprops=dict(arrowstyle="->", color="gray"), fontsize=10)
    ax.set_xlabel("Training examples"); ax.set_ylabel("Accuracy")
    ax.set_ylim(0.9, 1.005)
    ax.set_title("Learning curve — train vs cross-validation (overfitting check)",
                 fontweight="bold")
    ax.legend(loc="lower right"); ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(REPORTS / "2_overfitting.png", dpi=120)
    plt.close(fig)
    print(f"  wrote 2_overfitting.png (train-CV gap = {gap:.3f})")


# --- Figure 3: confidence / low-confidence flag ----------------------------
def fig_confidence():
    df = load_complaints()
    proba = cross_val_predict(build_pipeline(), df["message"], df["category"],
                              cv=_cv(), method="predict_proba", n_jobs=-1)
    classes = build_pipeline().fit(df["message"], df["category"]).named_steps["clf"].classes_
    pred = classes[proba.argmax(1)]
    conf = proba.max(1)
    correct = pred == df["category"].values
    thr = config.LOW_CONFIDENCE_THRESHOLD

    fig, ax = plt.subplots(1, 2, figsize=(14, 5))

    ax[0].hist(conf[correct], bins=25, alpha=0.7, color="#2e8b57", label="correct")
    ax[0].hist(conf[~correct], bins=25, alpha=0.7, color="#c0392b", label="incorrect")
    ax[0].axvline(thr, ls="--", color="black", label=f"review threshold {thr}")
    ax[0].set_xlabel("Top-class confidence (out-of-fold)"); ax[0].set_ylabel("Complaints")
    ax[0].set_title("Confidence distribution"); ax[0].legend()

    bins = np.linspace(0.2, 1.0, 9)
    centers, accs, counts = [], [], []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (conf >= lo) & (conf < hi)
        if m.sum():
            centers.append((lo + hi) / 2); accs.append(correct[m].mean()); counts.append(m.sum())
    bars = ax[1].bar(centers, accs, width=0.08,
                     color=["#c0392b" if c < thr else "#2e8b57" for c in centers])
    ax[1].axvline(thr, ls="--", color="black", label=f"threshold {thr}")
    ax[1].set_xlabel("Confidence bin"); ax[1].set_ylabel("Accuracy within bin")
    ax[1].set_ylim(0, 1.05); ax[1].set_title("Accuracy rises with confidence → low-conf = unreliable")
    for b, n in zip(bars, counts):
        ax[1].text(b.get_x() + b.get_width()/2, b.get_height() + 0.02, f"n={n}",
                   ha="center", fontsize=8)
    ax[1].legend()

    fig.suptitle(f"Low-confidence flagging (flag if conf < {thr})", fontweight="bold")
    fig.tight_layout()
    fig.savefig(REPORTS / "3_confidence.png", dpi=120)
    plt.close(fig)
    print("  wrote 3_confidence.png")


# --- Figure 4: the merge question ------------------------------------------
def fig_merge_correlation():
    m = _merged()
    # Build the triaged priority per complaint for the priority-vs-zone panel.
    from .pipeline import TriageStore
    store = TriageStore(); store.build()
    pr = pd.DataFrame([{"zone": r["zone"], "priority": r["priority_category"]}
                       for r in store.complaints])

    fig, ax = plt.subplots(1, 3, figsize=(17, 5))

    # (a) category x zone — should be WEAK (merging adds nothing for Layer 1).
    ct = pd.crosstab(m["category"], m["zone"])
    ctn = ct.div(ct.sum(axis=1), axis=0)
    v1 = cramers_v(ct.values)
    ax[0].imshow(ctn.values, cmap="Purples", vmin=0, vmax=ctn.values.max())
    ax[0].set_xticks(range(ct.shape[1])); ax[0].set_xticklabels(ct.columns)
    ax[0].set_yticks(range(ct.shape[0])); ax[0].set_yticklabels(ct.index)
    ax[0].set_title(f"category vs zone  (Cramér's V = {v1:.2f})\nweak → zone does NOT predict category")
    for i in range(ct.shape[0]):
        for j in range(ct.shape[1]):
            ax[0].text(j, i, f"{ctn.values[i,j]:.2f}", ha="center", va="center", fontsize=8)

    # (b) violations distribution per category — overlapping → no signal.
    cats = sorted(m["category"].unique())
    data = [m.loc[m["category"] == c, "violations"].dropna().values for c in cats]
    ax[1].boxplot(data, tick_labels=cats)
    ax[1].set_xticklabels(cats, rotation=45, ha="right")
    ax[1].set_ylabel("establishment violations")
    ax[1].set_title("violations by complaint category\noverlapping → not category-predictive")

    # (c) priority x zone — SHOULD be strong (Layer 2 does this on purpose).
    ct2 = pd.crosstab(pr["zone"], pr["priority"])[["LOW", "MEDIUM", "HIGH", "CRITICAL"]]
    ct2n = ct2.div(ct2.sum(axis=1), axis=0)
    v2 = cramers_v(ct2.values)
    ax[2].imshow(ct2n.values, cmap="Reds", vmin=0, vmax=1)
    ax[2].set_xticks(range(4)); ax[2].set_xticklabels(["LOW","MED","HIGH","CRIT"])
    ax[2].set_yticks(range(ct2.shape[0])); ax[2].set_yticklabels(ct2.index)
    ax[2].set_title(f"zone vs final priority  (Cramér's V = {v2:.2f})\nstrong → Layer 2 join is where it matters")
    for i in range(ct2.shape[0]):
        for j in range(4):
            ax[2].text(j, i, f"{ct2n.values[i,j]:.2f}", ha="center", va="center", fontsize=8)

    fig.suptitle("Should the datasets be merged for the model? — No: zone↔category is weak; "
                 "the join belongs in Layer 2", fontweight="bold")
    fig.tight_layout()
    fig.savefig(REPORTS / "4_merge_correlation.png", dpi=120)
    plt.close(fig)
    print(f"  wrote 4_merge_correlation.png (category~zone V={v1:.2f}, zone~priority V={v2:.2f})")
    return v1, v2


# --- Figure 5: triage outputs ----------------------------------------------
def fig_triage_outputs():
    from .pipeline import TriageStore
    store = TriageStore(); store.build()
    df = pd.DataFrame(store.complaints)
    order = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]

    fig, ax = plt.subplots(1, 2, figsize=(14, 5))

    counts = df["priority_category"].value_counts().reindex(order)
    ax[0].bar(order, counts.values, color=[PRIORITY_COLORS[p] for p in order])
    ax[0].set_ylabel("complaints"); ax[0].set_title("Final priority distribution")
    for i, v in enumerate(counts.values):
        ax[0].text(i, v + 5, str(v), ha="center")

    data = [df.loc[df["priority_category"] == p, "triage_score"].values for p in order]
    bp = ax[1].boxplot(data, tick_labels=order, patch_artist=True)
    for patch, p in zip(bp["boxes"], order):
        patch.set_facecolor(PRIORITY_COLORS[p]); patch.set_alpha(0.7)
    ax[1].set_ylabel("triage score (0–100)")
    ax[1].set_title("Triage score by band\n(bands separate cleanly; recency varies within)")

    fig.suptitle("Triage engine outputs", fontweight="bold")
    fig.tight_layout()
    fig.savefig(REPORTS / "5_triage_outputs.png", dpi=120)
    plt.close(fig)
    print("  wrote 5_triage_outputs.png")


# --- Figure 6/7: category <-> keyword correlation --------------------------
def fig_keywords():
    """Which words drive each category. Two views:
       (a) top discriminative terms per category (LogReg coefficients), and
       (b) a term x category weight heatmap showing each term is specific to one class.
    """
    df = load_complaints()
    pipe = build_pipeline().fit(df["message"], df["category"])
    vec = pipe.named_steps["tfidf"]
    clf = pipe.named_steps["clf"]
    feats = np.array(vec.get_feature_names_out())
    classes = clf.classes_
    coef = clf.coef_  # (n_classes, n_features) — weight of each term toward each class

    # (a) Top-12 terms per category.
    k = 12
    ncat = len(classes)
    fig, axes = plt.subplots(1, ncat, figsize=(4 * ncat, 6), sharex=False)
    top_terms = {}
    for ax, ci in zip(axes, range(ncat)):
        idx = np.argsort(coef[ci])[::-1][:k]
        terms, weights = feats[idx][::-1], coef[ci][idx][::-1]
        top_terms[classes[ci]] = list(feats[idx][:6])
        ax.barh(range(k), weights, color="#1f6feb")
        ax.set_yticks(range(k)); ax.set_yticklabels(terms, fontsize=9)
        ax.set_title(classes[ci], fontweight="bold")
        ax.set_xlabel("weight toward class")
    fig.suptitle("Category ↔ keyword correlation — top discriminative terms (Layer 1 coefficients)",
                 fontweight="bold")
    fig.tight_layout()
    fig.savefig(REPORTS / "7_keywords_per_category.png", dpi=120)
    plt.close(fig)
    print("  wrote 7_keywords_per_category.png")

    # (b) Heatmap: top-5 terms per class x their weight across ALL classes.
    chosen, labels = [], []
    for ci in range(ncat):
        idx = np.argsort(coef[ci])[::-1][:5]
        for t in idx:
            if t not in chosen:
                chosen.append(t); labels.append(feats[t])
    M = coef[:, chosen].T  # (terms, classes)
    fig, ax = plt.subplots(figsize=(7, 0.32 * len(chosen) + 1.5))
    vmax = np.abs(M).max()
    im = ax.imshow(M, cmap="RdBu_r", aspect="auto", vmin=-vmax, vmax=vmax)
    ax.set_xticks(range(ncat)); ax.set_xticklabels(classes, rotation=30, ha="right")
    ax.set_yticks(range(len(labels))); ax.set_yticklabels(labels, fontsize=8)
    ax.set_title("Each top term is specific to ONE category\n(red = pushes toward, blue = away)",
                 fontweight="bold")
    fig.colorbar(im, ax=ax, label="LogReg weight", fraction=0.046)
    fig.tight_layout()
    fig.savefig(REPORTS / "8_keyword_heatmap.png", dpi=120)
    plt.close(fig)
    print("  wrote 8_keyword_heatmap.png")
    print("  top terms per category:")
    for c, ts in top_terms.items():
        print(f"    {c:<16}: {', '.join(ts)}")


if __name__ == "__main__":
    print(f"Generating figures into {REPORTS}/ ...")
    fig_performance()
    fig_overfitting()
    fig_confidence()
    fig_merge_correlation()
    fig_triage_outputs()
    fig_keywords()
    print("Done.")
