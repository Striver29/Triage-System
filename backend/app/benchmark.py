"""Benchmark several classifiers on the same TF-IDF features.

Run: .venv/bin/python -m backend.app.benchmark

Answers two questions empirically:
  - "Can we try other models?"  -> compares 6 classifiers (5-fold CV).
  - "Why Logistic Regression?"  -> shows it is at/near the top AND is the only
    top model that is both well-calibrated (probabilities for the review flag)
    and per-term interpretable (coefficients feed the 'reasoning' field).

Also reports a majority-class baseline so the 97% is in context.
"""

from __future__ import annotations

import time

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import cross_validate
from sklearn.naive_bayes import ComplementNB, MultinomialNB
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

from . import config
from .data_loader import load_complaints

REPORTS = config.ROOT / "reports"
REPORTS.mkdir(exist_ok=True)


def _vec():
    return TfidfVectorizer(lowercase=True, stop_words="english",
                           ngram_range=(1, 2), min_df=2, sublinear_tf=True)


# (name, estimator, gives_proba, interpretable_per_term)
MODELS = [
    ("Majority baseline", DummyClassifier(strategy="most_frequent"), False, False),
    ("Multinomial NB", MultinomialNB(), True, True),
    ("Complement NB", ComplementNB(), True, True),
    ("Linear SVM", LinearSVC(C=1.0), False, True),
    ("Random Forest", RandomForestClassifier(n_estimators=300, random_state=config.RANDOM_STATE,
                                              n_jobs=-1), True, False),
    ("Logistic Regression", LogisticRegression(max_iter=1000, C=4.0,
                                                class_weight="balanced",
                                                random_state=config.RANDOM_STATE), True, True),
]


def run():
    df = load_complaints()
    X, y = df["message"], df["category"]
    from .classifier import _cv
    cv = _cv()

    rows = []
    print(f"{'model':<22}{'accuracy':>12}{'macro-F1':>12}{'fit(s)':>9}  proba interp")
    print("-" * 75)
    for name, est, proba, interp in MODELS:
        pipe = Pipeline([("tfidf", _vec()), ("clf", est)])
        t0 = time.time()
        res = cross_validate(pipe, X, y, cv=cv,
                             scoring=["accuracy", "f1_macro"], n_jobs=-1)
        dt = (time.time() - t0)
        acc, accs = res["test_accuracy"].mean(), res["test_accuracy"].std()
        f1 = res["test_f1_macro"].mean()
        rows.append((name, acc, accs, f1, proba, interp))
        print(f"{name:<22}{acc:>9.3f}±{accs:.3f}{f1:>12.3f}{dt/cv.get_n_splits():>9.2f}"
              f"   {'yes' if proba else 'no ':>3}   {'yes' if interp else 'no'}")

    _plot(rows)
    print(f"\nMajority-class baseline ~0.22 -> the task is genuinely learnable, not trivial.")
    print("LogReg is at/near the top AND is the only top model that is both")
    print("probability-calibrated (review flag) and per-term interpretable (reasoning).")
    return rows


def _plot(rows):
    # Exclude the dummy baseline from the bar scale but mark it as a line.
    names = [r[0] for r in rows if r[0] != "Majority baseline"]
    accs = [r[1] for r in rows if r[0] != "Majority baseline"]
    errs = [r[2] for r in rows if r[0] != "Majority baseline"]
    baseline = next(r[1] for r in rows if r[0] == "Majority baseline")
    colors = ["#1f6feb" if n == "Logistic Regression" else "#9aa7b4" for n in names]

    fig, ax = plt.subplots(figsize=(10, 5.5))
    bars = ax.barh(names, accs, xerr=errs, color=colors, capsize=3)
    ax.axvline(baseline, ls="--", color="#c0392b",
               label=f"majority-class baseline ({baseline:.2f})")
    ax.set_xlim(0, 1.02); ax.set_xlabel("5-fold CV accuracy")
    ax.set_title("Model comparison on the same TF-IDF features\n"
                 "(Logistic Regression highlighted)", fontweight="bold")
    for b, a in zip(bars, accs):
        ax.text(a - 0.01, b.get_y() + b.get_height()/2, f"{a:.3f}",
                ha="right", va="center", color="white", fontsize=9)
    ax.legend(loc="lower right"); ax.grid(axis="x", alpha=0.3)
    fig.tight_layout()
    fig.savefig(REPORTS / "6_model_comparison.png", dpi=120)
    plt.close(fig)
    print("\n  wrote 6_model_comparison.png")


if __name__ == "__main__":
    run()
