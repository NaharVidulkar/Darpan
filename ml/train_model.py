import json
import math
import re
from collections import Counter
from pathlib import Path
import numpy as np

ML_DIR = Path(__file__).resolve().parent
DATA_DIR = ML_DIR.parent / "data"

REASONING_RE = re.compile(r"\b(because|trade-?off|first|then|instead|otherwise|so that|complexity|latency|memory|if)\b", re.I)

def tokenize(text: str):
    return re.findall(r"[a-z0-9_+#.-]{2,}", text.lower())

def build_idf(docs):
    n = len(docs)
    df = Counter()
    for d in docs:
        for t in set(tokenize(d)):
            df[t] += 1
    return {t: math.log((n + 1) / (c + 1)) + 1.0 for t, c in df.items()}

def tfidf_vec(text: str, idf: dict):
    toks = tokenize(text)
    if not toks:
        return {}
    tf = Counter(toks)
    total = len(toks)
    return {t: (c / total) * idf.get(t, 1.0) for t, c in tf.items()}

def cosine_sparse(v1: dict, v2: dict) -> float:
    if not v1 or not v2:
        return 0.0
    common = set(v1) & set(v2)
    dot = sum(v1[k] * v2[k] for k in common)
    n1 = math.sqrt(sum(val * val for val in v1.values()))
    n2 = math.sqrt(sum(val * val for val in v2.values()))
    return dot / (n1 * n2) if n1 and n2 else 0.0

def extract_features(row: dict, idf: dict):
    cand = row["candidateAnswer"]
    ideal = row["idealAnswer"]
    kws = row["keywords"]

    sim = cosine_sparse(tfidf_vec(cand, idf), tfidf_vec(ideal, idf))
    cand_low = cand.lower()
    kw_hit = sum(1 for k in kws if any(alt in cand_low for alt in k.split("|"))) / max(1, len(kws))

    cand_words = tokenize(cand)
    ideal_words = tokenize(ideal)
    len_ratio = min(1.3, len(cand_words) / max(15, len(ideal_words)))

    reasoning_density = min(1.0, len(REASONING_RE.findall(cand)) / 4.0)

    c_bi = set(zip(cand_words, cand_words[1:]))
    i_bi = set(zip(ideal_words, ideal_words[1:]))
    bi_overlap = len(c_bi & i_bi) / max(1, len(i_bi))

    return [1.0, sim, kw_hit, len_ratio, reasoning_density, bi_overlap]

def fit_ridge(X: np.ndarray, y: np.ndarray, alpha: float = 1.0) -> np.ndarray:
    reg = alpha * np.eye(X.shape[1])
    reg[0, 0] = 0.0  # do not regularize bias
    return np.linalg.solve(X.T @ X + reg, X.T @ y)

def main():
    with open(ML_DIR / "graded_answers.json", "r", encoding="utf-8") as f:
        graded = json.load(f)
    with open(DATA_DIR / "questions.json", "r", encoding="utf-8") as f:
        questions = json.load(f)
    with open(DATA_DIR / "roles.json", "r", encoding="utf-8") as f:
        roles = json.load(f)
    with open(ML_DIR / "labeled_resumes.json", "r", encoding="utf-8") as f:
        resumes = json.load(f)

    # 1. Build IDF over all ideal + candidate answers
    idf = build_idf([q["idealAnswer"] for q in questions] + [r["candidateAnswer"] for r in graded])

    # 2. 80/20 Train/Test Split (deterministic shuffle)
    rng = np.random.default_rng(42)
    idx = rng.permutation(len(graded))
    split = int(0.8 * len(graded))
    train_idx, test_idx = idx[:split], idx[split:]

    X = np.array([extract_features(r, idf) for r in graded], dtype=float)
    y = np.array([r["humanScore"] for r in graded], dtype=float)

    X_train, y_train = X[train_idx], y[train_idx]
    X_test, y_test = X[test_idx], y[test_idx]

    weights = fit_ridge(X_train, y_train, alpha=1.0)
    preds = np.clip(X_test @ weights, 0, 100)

    mae = float(np.mean(np.abs(preds - y_test)))
    rmse = float(np.sqrt(np.mean((preds - y_test) ** 2)))
    ss_res = float(np.sum((y_test - preds) ** 2))
    ss_tot = float(np.sum((y_test - np.mean(y_test)) ** 2))
    r2 = 1.0 - (ss_res / ss_tot) if ss_tot else 0.0

    # 3. Calibrate Resume Skill-Matching Threshold (TF-IDF Cosine Similarity)
    best_f1, best_th, best_p, best_r = -1.0, 0.25, 0.0, 0.0
    for th in np.arange(0.10, 0.70, 0.05):
        tp = fp = fn = 0
        for item in resumes:
            role_skills = roles[item["role"]]["skills"]
            r_vec = tfidf_vec(item["resumeText"], idf)
            expected = set(item["expectedSkills"])
            for s in role_skills:
                s_text = f"{s['skill']} {' '.join(s['aliases'])} {s['requirement']}"
                score = cosine_sparse(r_vec, tfidf_vec(s_text, idf))
                pred_pos = score >= th
                true_pos = s["skill"] in expected
                if pred_pos and true_pos:
                    tp += 1
                elif pred_pos and not true_pos:
                    fp += 1
                elif not pred_pos and true_pos:
                    fn += 1
        prec = tp / (tp + fp) if (tp + fp) else 0.0
        rec = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
        if f1 > best_f1:
            best_f1, best_th, best_p, best_r = f1, float(th), prec, rec

    model_out = {
        "modelType": "RidgeRegression (TF-IDF + Rubric Features)",
        "features": ["bias", "tfidf_cosine_similarity", "keyword_hit_rate", "length_ratio", "reasoning_density", "bigram_overlap"],
        "weights": [round(float(w), 4) for w in weights],
        "metrics": {
            "trainSamples": int(len(X_train)),
            "testSamples": int(len(X_test)),
            "mae": round(mae, 2),
            "rmse": round(rmse, 2),
            "r2": round(r2, 4),
        },
        "resumeCalibration": {
            "optimalTfidfThreshold": round(best_th, 2),
            "precision": round(best_p, 4),
            "recall": round(best_r, 4),
            "f1": round(best_f1, 4),
        }
    }
    with open(ML_DIR / "prescorer_weights.json", "w", encoding="utf-8") as f:
        json.dump(model_out, f, indent=2)

    metrics_md = f"""# InterviewIQ ML Training & Calibration Metrics

## 1. Dataset Summary
- **Question Bank (`data/questions.json`):** {len(questions)} curated questions (merged from starter bank + `landedjobs/ai-interview-questions`).
- **Graded Answers (`ml/graded_answers.json`):** {len(graded)} labeled examples across 4 quality tiers (`strong`, `medium`, `weak`, `off_topic`).
- **Labeled Resumes (`ml/labeled_resumes.json`):** {len(resumes)} role-aligned resumes for threshold calibration.

## 2. Answer Pre-Scorer Model (`RidgeRegression`)
- **Split:** 80% Train ({len(X_train)} rows) / 20% Test ({len(X_test)} rows)
- **Features:** TF-IDF Cosine Similarity, Keyword Hit Rate, Length Ratio, Reasoning Marker Density, Bigram Overlap
- **Test MAE:** `{mae:.2f}` points (out of 100)
- **Test RMSE:** `{rmse:.2f}` points
- **Test R²:** `{r2:.4f}`

### Learned Feature Weights
| Feature | Weight |
|---|---|
| Bias (Intercept) | `{weights[0]:.4f}` |
| TF-IDF Cosine Similarity | `{weights[1]:.4f}` |
| Keyword Hit Rate | `{weights[2]:.4f}` |
| Length Ratio | `{weights[3]:.4f}` |
| Reasoning Density | `{weights[4]:.4f}` |
| Bigram Overlap | `{weights[5]:.4f}` |

## 3. Resume-Skill Threshold Calibration
- **Optimal TF-IDF Threshold:** `{best_th:.2f}`
- **Precision:** `{best_p:.4f}`
- **Recall:** `{best_r:.4f}`
- **F1-Score:** `{best_f1:.4f}`
"""
    with open(ML_DIR / "METRICS.md", "w", encoding="utf-8") as f:
        f.write(metrics_md)

    print(json.dumps(model_out, indent=2))

if __name__ == "__main__":
    main()
