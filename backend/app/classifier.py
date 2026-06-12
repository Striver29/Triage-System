"""Layer 1 — the ONLY machine-learning component.

A TF-IDF + Logistic Regression text classifier whose sole job is to predict the
complaint *category* from the message text. It never sees zones, violations, or
any establishment data. All priority logic lives in Layer 2 (rules.py).

Public surface:
  train_and_evaluate()  -> fits on 80%, reports honest test accuracy, saves model
  load_model()          -> loads the persisted pipeline
  ComplaintClassifier   -> .predict(text) returning category + confidence + top words
"""

from __future__ import annotations

from dataclasses import dataclass

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import (
    StratifiedKFold,
    cross_val_predict,
    cross_val_score,
    train_test_split,
)
from sklearn.pipeline import Pipeline

from . import config
from .data_loader import load_complaints


# A complaint can conflate several issues (e.g. spoiled food sold at a fake
# discount). The single most-likely class stays the ONE main category; any
# other class above this probability share becomes a subcategory — usually
# 1-2, but more are accepted when the message genuinely mixes topics.
SUBCATEGORY_THRESHOLD = 0.15


@dataclass

class Prediction:
    category: str
    confidence: float                  # top-class probability (predict_proba)
    needs_review: bool                 # raw low-confidence signal (Layer 2 refines this)
    top_words: list[str]               # interpretable: words pushing toward the predicted class
    runner_up_category: "str | None"   # 2nd-most-likely category (for the outcome-aware flag)
    runner_up_confidence: float        # its probability
    subcategories: list = None         # [{category, confidence}] above SUBCATEGORY_THRESHOLD


def build_pipeline() -> Pipeline:
    """TF-IDF (uni+bigrams, English stopwords) -> multinomial Logistic Regression.

    LogReg is chosen over the alternatives (benchmarked in benchmark.py: NB, Linear
    SVM, Random Forest all land in 96-98% on these features) because it is the only
    top model that is BOTH probability-calibrated (needed for the low-confidence
    'needs review' flag) AND per-term interpretable (its coefficients produce the
    dashboard 'reasoning' / key terms). Linear SVM ties on accuracy but has no native
    predict_proba; Random Forest is less interpretable per term and scores lower.
    """
    return Pipeline([
        ("tfidf", TfidfVectorizer(
            lowercase=True,
            stop_words="english",
            ngram_range=(1, 2),
            min_df=2,
            sublinear_tf=True,
        )),
        ("clf", LogisticRegression(
            max_iter=1000,
            C=4.0,
            class_weight="balanced",
            random_state=config.RANDOM_STATE,
        )),
    ])


def _cv() -> StratifiedKFold:
    # Shuffle: the source data is ordered by category, so unshuffled folds would
    # be artificially hard. Stratify to keep class balance in every fold.
    return StratifiedKFold(n_splits=5, shuffle=True, random_state=config.RANDOM_STATE)


def train_and_evaluate(verbose: bool = True):
    """Evaluate honestly with a held-out 80/20 split AND 5-fold cross-validation,
    then refit on all data and persist. The cross-validated mean is the headline
    accuracy (robust across folds). Returns (pipeline, cv_accuracy)."""
    df = load_complaints()
    X = df["message"]
    y = df["category"]

    # (a) Single held-out 20% split -> per-class report.
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=config.TEST_SIZE, random_state=config.RANDOM_STATE, stratify=y,
    )
    pipe = build_pipeline()
    pipe.fit(X_train, y_train)
    y_pred = pipe.predict(X_test)
    split_acc = accuracy_score(y_test, y_pred)

    # (b) 5-fold cross-validation -> robust headline accuracy.
    cv_scores = cross_val_score(build_pipeline(), X, y, cv=_cv(), n_jobs=-1)
    cv_acc = float(cv_scores.mean())


    if verbose:
        print("=" * 60)
        print("LAYER 1 CLASSIFIER — TF-IDF + Logistic Regression")
        print("=" * 60)
        print(f"Train rows: {len(X_train)}   Held-out test rows: {len(X_test)}")
        print(f"\n5-FOLD CV ACCURACY (headline): {cv_acc:.3f} +/- {cv_scores.std():.3f}")
        print(f"  per-fold: {np.round(cv_scores, 3).tolist()}")
        print(f"Single 80/20 held-out split accuracy: {split_acc:.3f}\n")
        print("Per-class report (held-out split):")
        print(classification_report(y_test, y_pred))

        print("Sample predictions on held-out test rows:")
        proba = pipe.predict_proba(X_test.iloc[:5])
        classes = pipe.named_steps["clf"].classes_
        for i in range(5):
            top = int(np.argmax(proba[i]))
            msg = X_test.iloc[i][:70].replace("\n", " ")
            print(f"  pred={classes[top]:<16} conf={proba[i][top]:.2f} "
                  f"true={y_test.iloc[i]:<16} | {msg}...")

    # Refit on the FULL dataset for production use (the accuracies above are the
    # honest held-out estimates; the deployed model uses all available labels).
    final = build_pipeline()
    final.fit(X, y)
    joblib.dump(
        {"pipeline": final, "test_accuracy": cv_acc, "split_accuracy": float(split_acc)},
        config.MODEL_FILE,
    )
    if verbose:
        print(f"\nModel saved -> {config.MODEL_FILE}")
    return final, cv_acc


class ComplaintClassifier:
    """Thin wrapper that adds confidence, the review flag, and interpretable
    top contributing words for each prediction."""

    def __init__(self, pipeline: Pipeline):
        self.pipeline = pipeline
        self.clf = pipeline.named_steps["clf"]
        self.vectorizer = pipeline.named_steps["tfidf"]
        self.classes = list(self.clf.classes_)
        self._feature_names = np.array(self.vectorizer.get_feature_names_out())

    def predict(self, text: str) -> Prediction:
        proba = self.pipeline.predict_proba([text])[0]
        order = np.argsort(proba)[::-1]   # most -> least likely
        top_idx, second_idx = int(order[0]), int(order[1])
        confidence = float(proba[top_idx])
        return Prediction(
            category=self.classes[top_idx],
            confidence=confidence,
            needs_review=confidence < config.LOW_CONFIDENCE_THRESHOLD,
            top_words=self._top_words(text, top_idx),
            runner_up_category=self.classes[second_idx],
            runner_up_confidence=float(proba[second_idx]),
            subcategories=extract_subcategories(proba, self.classes, top_idx),
        )

    def _top_words(self, text: str, class_idx: int, k: int = 5) -> list[str]:
        """Words in THIS message that most pushed the model toward the predicted
        class = tfidf weight * model coefficient. Pure interpretability sugar."""
        vec = self.vectorizer.transform([text])
        if vec.nnz == 0:
            return []
        coefs = self.clf.coef_[class_idx]
        cols = vec.indices
        contributions = vec.data * coefs[cols]
        order = np.argsort(contributions)[::-1]
        words = []
        for j in order:
            if contributions[j] <= 0:
                break
            words.append(self._feature_names[cols[j]])
            if len(words) >= k:
                break
        return words


def extract_subcategories(proba, classes, top_idx) -> list[dict]:
    """All classes (except the main one) whose probability clears the threshold,
    most likely first. The main category is always single; these are the
    secondary issues a conflated complaint also touches."""
    subs = [
        {"category": classes[i], "confidence": round(float(p), 3)}
        for i, p in enumerate(proba)
        if i != top_idx and p >= SUBCATEGORY_THRESHOLD
    ]
    subs.sort(key=lambda s: s["confidence"], reverse=True)
    return subs


def out_of_fold_predictions(df=None) -> dict:
    """Predict each bundled complaint's category with a model that did NOT train
    on it (5-fold out-of-fold predict_proba). This removes train/test leakage so
    the per-complaint confidence is realistic and the low-confidence review flag
    is meaningful for the demo corpus.
    Returns {complaint_id: (category, conf, runner_up_category, subcategories)}.
    """
    if df is None:
        df = load_complaints()
    pipe = build_pipeline()
    proba = cross_val_predict(
        pipe, df["message"], df["category"],
        cv=_cv(), method="predict_proba", n_jobs=-1,
    )
    classes = pipe.fit(df["message"], df["category"]).named_steps["clf"].classes_
    out = {}
    for i, cid in enumerate(df["complaint_id"].astype(str)):
        order = np.argsort(proba[i])[::-1]
        top_idx = int(order[0])
        out[cid] = (classes[top_idx], float(proba[i][top_idx]), classes[order[1]],
                    extract_subcategories(proba[i], classes, top_idx))
    return out


def load_model() -> tuple[ComplaintClassifier, float]:
    """Load the persisted model. Returns (classifier, reported_test_accuracy)."""
    blob = joblib.load(config.MODEL_FILE)
    return ComplaintClassifier(blob["pipeline"]), blob["test_accuracy"]


if __name__ == "__main__":
    train_and_evaluate(verbose=True)
