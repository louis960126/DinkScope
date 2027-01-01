"""Fit shallow gradient-boosted trees on candidate patches. Use match 9 for calibration only."""

import json, math, collections
from pathlib import Path
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

X = []
Y = []
groups = []
valid = []
counts = collections.Counter()
root = Path(".work/corpus")
for line in (root / "features.jsonl").open():
    row = json.loads(line)
    g = row["group"]
    counts[g] += 1
    if g == 9:
        valid.append(row)
        continue
    assert g in (3, 4, 7, 8, 12, "malabe", "open")
    x, y = row["truth"]
    ranked = sorted(
        (math.hypot((a - x) * row["width"], (b - y) * row["height"]), f)
        for a, b, *f in row["items"]
    )
    for i, (dist, f) in enumerate(ranked):
        if i == 0 and dist <= 5:
            X.append(f)
            Y.append(1)
            groups.append(g)
        elif dist > 12:
            X.append(f)
            Y.append(0)
            groups.append(g)
print(
    counts,
    collections.Counter(Y),
    collections.Counter(g for g, y in zip(groups, Y) if y),
    flush=True,
)
X = np.array(X, dtype=np.float32)
Y = np.array(Y)
model = HistGradientBoostingClassifier(
    max_iter=85,
    learning_rate=0.105,
    max_depth=4,
    min_samples_leaf=22,
    l2_regularization=2,
    random_state=42,
    early_stopping=False,
)
model.fit(X, Y, sample_weight=np.where(Y == 1, 4, 1))
raw = model.decision_function(np.array([f[2:] for row in valid for f in row["items"]]))
ix = 0
scores = []
for row in valid:
    x, y = row["truth"]
    k = len(row["items"])
    if k:
        j = np.argmax(raw[ix : ix + k])
        a, b = row["items"][j][:2]
        scores.append(
            (
                raw[ix + j],
                math.hypot((x - a) * row["width"], (y - b) * row["height"]) <= 8,
            )
        )
    ix += k
best = None
for cutoff in np.arange(0, 6.1, 0.25):
    tp = sum(ok for score, ok in scores if score >= cutoff)
    fp = sum(not ok for score, ok in scores if score >= cutoff)
    precision = tp / max(1, tp + fp)
    if cutoff % 1 == 0:
        print(cutoff, tp, fp, precision, tp / len(valid))
    if precision >= 0.975 and tp >= 0.15 * len(valid) and best is None:
        best = float(cutoff)
        print("accepted", cutoff, tp, fp)
if best is None:
    raise ValueError("failed calibration")
print("calibrated cutoff", best)


def tree(t):
    result = []
    for node in t.nodes:
        if node["is_leaf"]:
            result.append([round(float(node["value"]), 9)])
        else:
            result.append(
                [
                    int(node["feature_idx"]),
                    round(float(node["num_threshold"]), 9),
                    int(node["left"]),
                    int(node["right"]),
                ]
            )
    return result


params = dict(
    version="DS-Ball-1",
    intercept=float(model._baseline_prediction[0, 0]),
    threshold=best,
    trees=[tree(t[0]) for t in model._predictors],
)
Path("src/ballWeights.json").write_text(
    json.dumps(params, separators=(",", ":")) + "\n"
)
