"""Train the transit vetting classifier on data/features.csv. Stars are split, never TCEs.
Writes data/model.joblib and src/data/model.json (metrics computed once on the held-out stars)."""
import csv, json, os, sys
import numpy as np, joblib, sklearn
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import GroupShuffleSplit, GroupKFold, cross_val_predict
from sklearn.metrics import average_precision_score, precision_recall_curve
import common as C

ROOT = os.path.join(os.path.dirname(__file__), "..")
rows = list(csv.DictReader(open(os.path.join(ROOT, "data", "features.csv"))))
X = np.array([[float(r[k]) for k in C.FEATURES] for r in rows]); y = np.array([int(r["label"]) for r in rows])
g = np.array([int(r["kic"]) for r in rows])
tr, te = next(GroupShuffleSplit(1, test_size=0.25, random_state=25).split(X, y, g))
assert not set(g[tr]) & set(g[te])

cands = {  # class imbalance handled by balanced class weights in both
    "gradient_boosting": HistGradientBoostingClassifier(max_iter=200, learning_rate=0.06, max_leaf_nodes=15, l2_regularization=1.0,
                                                        class_weight="balanced", random_state=25),
    "logistic_regression": make_pipeline(StandardScaler(), LogisticRegression(class_weight="balanced", max_iter=2000)),
}
cv = {}
for name, clf in cands.items():  # model choice and threshold use out-of-fold predictions on training stars only
    p = cross_val_predict(clf, X[tr], y[tr], groups=g[tr], cv=GroupKFold(5), method="predict_proba")[:, 1]
    cv[name] = (average_precision_score(y[tr], p), p)
    print(name, "cv AP", round(cv[name][0], 4), file=sys.stderr)
best = max(cv, key=lambda k: cv[k][0])
prec, rec, thr = precision_recall_curve(y[tr], cv[best][1])
f1 = 2 * prec * rec / np.maximum(prec + rec, 1e-9)
threshold = float(thr[int(np.argmax(f1[:-1]))])
clf = cands[best].fit(X[tr], y[tr])
p = clf.predict_proba(X[te])[:, 1]; pred = p >= threshold
tp, fp, fn, tn = [int(v) for v in (np.sum(pred & (y[te] == 1)), np.sum(pred & (y[te] == 0)), np.sum(~pred & (y[te] == 1)), np.sum(~pred & (y[te] == 0)))]
flag = lambda k: np.array([int(r[k]) for r in rows])[te]
by_flag = {}
for k, label in (("ntl", "not transit-like"), ("ss", "stellar eclipse"), ("co", "centroid offset"), ("em", "ephemeris match")):
    m = (y[te] == 0) & (flag(k) == 1)
    by_flag[k] = dict(label=label, n=int(m.sum()), rejected=int((~pred & m).sum()))
only_co = (y[te] == 0) & (flag("co") == 1) & (flag("ntl") == 0) & (flag("ss") == 0)
q = lambda a: [round(float(v), 4) for v in np.percentile(a, [5, 25, 50, 75, 95])]
out = dict(
    model=best, sklearn=sklearn.__version__, features=C.FEATURES, threshold=round(threshold, 4),
    cv_average_precision={k: round(v[0], 4) for k, v in cv.items()},
    train=dict(stars=len(set(g[tr])), tces=len(tr), pc=int(y[tr].sum()), fp=int((1 - y[tr]).sum())),
    test=dict(stars=len(set(g[te])), tces=len(te), pc=int(y[te].sum()), fp=int((1 - y[te]).sum()), tp=tp, fp_pred=fp, fn=fn, tn=tn,
              precision=round(tp / max(tp + fp, 1), 4), recall=round(tp / max(tp + fn, 1), 4),
              average_precision=round(float(average_precision_score(y[te], p)), 4), base_rate=round(float(y[te].mean()), 4),
              fp_by_flag=by_flag, centroid_only=dict(n=int(only_co.sum()), rejected=int((~pred & only_co).sum()))),
    quantiles={k: dict(pc=q(X[tr][y[tr] == 1, i]), fp=q(X[tr][y[tr] == 0, i])) for i, k in enumerate(C.FEATURES)},
)
joblib.dump(dict(clf=clf, threshold=threshold, features=C.FEATURES, pc_median=[float(np.median(X[tr][y[tr] == 1, i])) for i in range(X.shape[1])]), os.path.join(ROOT, "data", "model.joblib"))
os.makedirs(os.path.join(ROOT, "src", "data"), exist_ok=True)
json.dump(out, open(os.path.join(ROOT, "src", "data", "model.json"), "w"), indent=1)
print(json.dumps({k: out[k] for k in ("model", "threshold", "train", "test")}, indent=1))
