"""Build the three cached interactive examples (src/data/examples.json): one real transit event each,
a folded-median template, and the classifier's inputs and score. Run after train.py."""
import json, os, re, sys, datetime
import numpy as np, joblib
from astropy.time import Time
import common as C

ROOT = os.path.join(os.path.dirname(__file__), "..")
# name/host are literature cross-identifications of the KIC target; coords (deg) are checked against the FITS header.
EXAMPLES = [
    dict(id="hat-p-7b", role="clean", tce="010666592-01", name="HAT-P-7 b", alias="Kepler-2 b", kind="slc", max_files=8,
         coords=(292.2473, 47.9695)),
    dict(id="kepler-10c", role="faint", tce="011904151-01", name="Kepler-10 c", alias=None, kind="slc", max_files=99,
         coords=(285.6794, 50.2413)),
    dict(id="kic-8801343", role="impostor", tce="008801343-01", name="KIC 8801343", alias=None, kind="llc", max_files=99,
         coords=None),
]


def list_files(kic, kind):
    k = f"{kic:09d}"
    xml = C.fetch(f"https://stpubdata.s3.amazonaws.com/?list-type=2&prefix=kepler/public/lightcurves/{k[:4]}/{k}/").decode()
    return sorted(x for x in re.findall(r"<Key>[^<]*/(kplr[^<]+)</Key>", xml) if x.endswith(f"_{kind}.fits"))


def events(t, f, r, half_d, cad_d):
    """Cut every transit window, flatten with a straight line through its out-of-transit points."""
    out, dur_d = [], r["duration_h"] / 24
    for n in range(int(np.ceil((t[0] - r["epoch"]) / r["period"])), int((t[-1] - r["epoch"]) / r["period"]) + 1):
        tm = r["epoch"] + n * r["period"]
        m = np.abs(t - tm) < half_d
        if m.sum() < 0.8 * 2 * half_d / cad_d: continue
        dt, ff = t[m] - tm, f[m]
        oot = np.abs(dt) > 0.6 * dur_d
        if (oot & (dt < 0)).sum() < 5 or (oot & (dt > 0)).sum() < 5: continue
        ff = ff / np.polyval(np.polyfit(dt[oot], ff[oot], 1), dt)
        out.append(dict(n=n, tm=tm, dt=dt, f=ff, rms=float(np.std(ff[oot])), npts=int(m.sum())))
    return out


def binned(x, y, edges, min_n=3):
    i = np.digitize(x, edges) - 1
    xc, yc = [], []
    for b in range(len(edges) - 1):
        m = i == b
        if m.sum() >= min_n: xc.append(0.5 * (edges[b] + edges[b + 1])); yc.append(float(np.median(y[m])))
    return np.array(xc), np.array(yc)


def build(spec, tces, model):
    r = next(x for x in tces if x["tce"] == spec["tce"])
    kic, kind = r["kic"], spec["kind"]
    files = list_files(kic, kind)[: spec["max_files"]]
    ts, fs, meta = [], [], None
    for name in files:
        t, f, meta = C.read_lc(C.fetch(f"{C.S3}/{name[4:8]}/{name[4:13]}/{name}", f"{kind}/{name}"))
        ts.append(t); fs.append(f)
    assert meta["KEPLERID"] == kic and meta["BJDREFI"] == 2454833
    if spec["coords"]:
        assert abs(meta["RA_OBJ"] - spec["coords"][0]) < 0.01 and abs(meta["DEC_OBJ"] - spec["coords"][1]) < 0.01, meta
    cad_d = float(np.median(np.diff(ts[0])))
    half_d = 1.75 * r["duration_h"] / 24
    evs = [e for t, f in zip(ts, fs) for e in events(t, f, r, half_d, cad_d)]
    # Template: median of all flattened events, binned in time from the predicted mid-transit.
    alldt, allf = np.concatenate([e["dt"] for e in evs]), np.concatenate([e["f"] for e in evs])
    nb = 141 if kind == "slc" else 71
    tx, ty = binned(alldt, allf, np.linspace(-half_d, half_d, nb + 1), 5)
    # Shown event: the most complete one, earliest on ties.
    ev = max(evs, key=lambda e: (e["npts"], -e["n"]))
    # Timing check: slide the template under this event.
    shifts = np.arange(-30, 30.001, 0.05) / 1440
    chi = np.array([np.sum((ev["f"] - np.interp(ev["dt"] - s, tx, ty)) ** 2) for s in shifts]) / ev["rms"] ** 2
    i = int(np.argmin(chi)); ok = shifts[chi < chi[i] + 1]
    which = next(n for n, t in zip(files, ts) if t[0] <= ev["tm"] <= t[-1])
    # Classifier inputs: same code path as training (Q2-Q5 long cadence).
    t, f, mfiles = C.model_lightcurve(kic, cache=True)
    feat, ex = C.features(t, f, r["period"], r["epoch"], r["duration_h"])
    x = [feat[k] for k in C.FEATURES]
    score = float(model["clf"].predict_proba([x])[0, 1])
    # What moved the score: re-score with one measurement at a time replaced by the typical planet-candidate value.
    swaps = np.array([x[:i] + [model["pc_median"][i]] + x[i + 1:] for i in range(len(x))])
    effect = {k: round(score - float(p), 4) for k, p in zip(C.FEATURES, model["clf"].predict_proba(swaps)[:, 1])}
    dur_d = r["duration_h"] / 24
    edges = np.linspace(-1.5 * dur_d, 1.5 * dur_d, 46)
    fx, fy = binned(ex["ph"], ex["f"], edges)
    odd = ex["n"] % 2 == 1
    ox, oy = binned(ex["ph"][odd], ex["f"][odd], edges[::2]); ex_, ey = binned(ex["ph"][~odd], ex["f"][~odd], edges[::2])
    sph = C.phase_of(ex["t"], r["period"], r["epoch"] + ex["sec_phase"])
    sx, sy = binned(sph, ex["f"], edges)
    h = lambda a: [round(float(v) * 24, 4) for v in a]
    fl = lambda a: [round(float(v), 6) for v in a]
    return dict(
        id=spec["id"], role=spec["role"], name=spec["name"], alias=spec["alias"], kic=kic, tce=r["tce"],
        catalog=dict(period_d=r["period"], epoch_bkjd=r["epoch"], duration_h=r["duration_h"], impact=round(r["impact"], 4),
                     ror=round(r["ror"], 4), depth_ppm=round(r["depth_ppm"], 1), disposition=r["disp"], score=r["score"],
                     flags=dict(ntl=r["ntl"], ss=r["ss"], co=r["co"], em=r["em"]), minor=[m for m in r["minor"].split("---") if m]),
        star=dict(kepmag=meta["KEPMAG"], teff=meta["TEFF"], radius=meta["RADIUS"], ra=round(meta["RA_OBJ"], 5), dec=round(meta["DEC_OBJ"], 5)),
        event=dict(n=ev["n"], tmid_bkjd=round(ev["tm"], 6), date_utc=Time(ev["tm"] + 2454833, format="jd", scale="tdb").utc.strftime("%Y-%m-%d"),
                   cadence="short" if kind == "slc" else "long", cadence_min=round(cad_d * 1440, 3), file=which, data_release=meta["DATA_REL"],
                   half_window_h=round(half_d * 24, 4), rms_ppm=round(ev["rms"] * 1e6, 1), t_h=h(ev["dt"]), flux=fl(ev["f"]),
                   offset_min=round(float(shifts[i]) * 1440, 2), offset_err_min=round(float(ok.max() - ok.min()) * 720, 2)),
        template=dict(t_h=h(tx), flux=fl(ty), n_transits=len(evs), n_files=len(files), bin_min=round(2 * half_d * 1440 / nb, 2)),
        model=dict(score=round(score, 4), effect=effect, features={k: round(v, 4) for k, v in feat.items()}, files=mfiles, n_points=int(len(ex["t"])),
                   n_transits=ex["ntransits"], noise_ppm=round(ex["sigma"] * 1e6, 1), depth_ppm=round(ex["depth"] * 1e6, 1),
                   depth_err_ppm=round(ex["err"] * 1e6, 2),
                   depth_odd_ppm=round(ex["depth_odd"] * 1e6, 1), depth_even_ppm=round(ex["depth_even"] * 1e6, 1),
                   err_odd_ppm=round(ex["err_odd"] * 1e6, 1), err_even_ppm=round(ex["err_even"] * 1e6, 1),
                   sec_depth_ppm=round(ex["sec_depth"] * 1e6, 1), sec_phase=round(ex["sec_phase"] / r["period"] % 1, 4),
                   fold=dict(t_h=h(fx), flux=fl(fy)), odd=dict(t_h=h(ox), flux=fl(oy)), even=dict(t_h=h(ex_), flux=fl(ey)),
                   secondary=dict(t_h=h(sx), flux=fl(sy))))


if __name__ == "__main__":
    tces, model = C.load_tces(), joblib.load(os.path.join(ROOT, "data", "model.joblib"))
    held = {int(x) for x in open(os.path.join(ROOT, "data", "heldout.txt")).read().split()}
    out = []
    for spec in EXAMPLES:
        assert int(spec["tce"][:9]) in held, "example star must be held out of training"
        e = build(spec, tces, model); out.append(e)
        print(e["name"], "score", e["model"]["score"], "event", e["event"]["n"], e["event"]["date_utc"], len(e["event"]["t_h"]), "pts",
              "rms", e["event"]["rms_ppm"], "offset", e["event"]["offset_min"], "+-", e["event"]["offset_err_min"], "template n", e["template"]["n_transits"], file=sys.stderr)
    os.makedirs(os.path.join(ROOT, "src", "data"), exist_ok=True)
    json.dump(dict(examples=out), open(os.path.join(ROOT, "src", "data", "examples.json"), "w"), separators=(",", ":"))
