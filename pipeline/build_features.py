"""Sample stars from the DR25 TCE table, download their Q2-Q5 long-cadence light curves from MAST's
public S3 bucket and write one feature row per TCE to data/features.csv. Nothing but features is kept."""
import csv, os, sys, random
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import common as C

N_STARS = int(os.environ.get("N_STARS", 5000))
MAX_PERIOD = 40.0   # days; one year of data must hold several transits
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "features.csv")


def star(job):
    kic, tces = job
    try:
        with ThreadPoolExecutor(4) as ex:
            parts = list(ex.map(lambda q: C.fetch(C.lc_url(kic, C.LLC[q])), C.MODEL_QUARTERS))
        ts, fs = [], []
        for data in parts:
            if data is None: continue
            t, f, _ = C.read_lc(data)
            if len(t) >= 100: ts.append(t); fs.append(f)
        if len(ts) < 2: return []
        import numpy as np
        t, f = np.concatenate(ts), np.concatenate(fs)
        rows = []
        for r in tces:
            feat, _ = C.features(t, f, r["period"], r["epoch"], r["duration_h"])
            if feat is None: continue
            rows.append(dict(tce=r["tce"], kic=kic, label=int(r["disp"] == "PC"), ntl=r["ntl"], ss=r["ss"], co=r["co"], em=r["em"],
                             nquarters=len(ts), **{k: round(v, 5) for k, v in feat.items()}))
        return rows
    except Exception as e:
        print("fail", kic, repr(e), file=sys.stderr)
        return []


if __name__ == "__main__":
    held = {int(x) for x in open(os.path.join(os.path.dirname(OUT), "heldout.txt")).read().split()}   # the demo stars
    by = {}
    for r in C.load_tces():
        if r["period"] < MAX_PERIOD and r["kic"] not in held:
            by.setdefault(r["kic"], []).append(r)
    kics = sorted(by); random.Random(25).shuffle(kics)
    jobs = [(k, by[k]) for k in kics[:N_STARS]]
    print(f"{len(jobs)} stars, {sum(len(j[1]) for j in jobs)} TCEs", flush=True)
    cols = ["tce", "kic", "label", "ntl", "ss", "co", "em", "nquarters"] + C.FEATURES
    with open(OUT, "w", newline="") as fh, ProcessPoolExecutor(4) as ex:
        w = csv.DictWriter(fh, cols); w.writeheader(); n = 0
        for i, rows in enumerate(ex.map(star, jobs, chunksize=4)):
            for row in rows: w.writerow(row); n += 1
            if i % 100 == 0: print(i, n, flush=True)
    print("done", n)
