# Darpan ML Training & Calibration Metrics

## 1. Dataset Summary
- **Question Bank (`data/questions.json`):** 339 curated questions (merged from starter bank + `landedjobs/ai-interview-questions`).
- **Graded Answers (`ml/graded_answers.json`):** 400 labeled examples across 4 quality tiers (`strong`, `medium`, `weak`, `off_topic`).
- **Labeled Resumes (`ml/labeled_resumes.json`):** 24 role-aligned resumes for threshold calibration.

## 2. Answer Pre-Scorer Model (`RidgeRegression`)
- **Split:** 80% Train (320 rows) / 20% Test (80 rows)
- **Features:** TF-IDF Cosine Similarity, Keyword Hit Rate, Length Ratio, Reasoning Marker Density, Bigram Overlap
- **Test MAE:** `10.24` points (out of 100)
- **Test RMSE:** `12.13` points
- **Test R²:** `0.8518`

### Learned Feature Weights
| Feature | Weight |
|---|---|
| Bias (Intercept) | `14.3958` |
| TF-IDF Cosine Similarity | `47.6312` |
| Keyword Hit Rate | `5.4996` |
| Length Ratio | `2.7925` |
| Reasoning Density | `2.6915` |
| Bigram Overlap | `15.4471` |

## 3. Resume-Skill Threshold Calibration
- **Optimal TF-IDF Threshold:** `0.10`
- **Precision:** `0.8485`
- **Recall:** `0.6667`
- **F1-Score:** `0.7467`
