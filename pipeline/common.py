"""Shared download + preprocessing for PARALLAX. One code path for training and inference."""
import io, os, ssl, urllib.request
import numpy as np
from astropy.io import ascii, fits
from scipy.ndimage import median_filter

S3 = "https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves"
RV_REPO = "https://raw.githubusercontent.com/nasa/kepler-robovetter/0266fad7a1ce50be01ff8e08d805c098b53fcd82"
CACHE = os.environ.get("PARALLAX_CACHE", os.path.join(os.path.dirname(__file__), "..", ".cache"))
# Long-cadence quarter file stamps (fixed across targets). Q2-Q5 is one contiguous year.
LLC = {2: "2009259160929", 3: "2009350155506", 4: "2010078095331", 5: "2010174085026"}
MODEL_QUARTERS = (2, 3, 4, 5)
CADENCE_D = 0.0204337  # long cadence, days
FEATURES = ["log_depth", "log_snr", "odd_even_z", "sec_sigma", "sec_ratio", "pos_sigma", "shape",
            "asym_z", "log_dur_ratio", "single_frac", "log_depth_chi", "log_ntransits", "log_noise"]
_ctx = ssl.create_default_context()


def fetch(url, cache_name=None, timeout=60):
    """GET bytes (None on 404). Optional on-disk cache under CACHE."""
    path = os.path.join(CACHE, cache_name) if cache_name else None
    if path and os.path.exists(path):
        return open(path, "rb").read()
    for attempt in range(4):
        try:
            data = urllib.request.urlopen(url, timeout=timeout, context=_ctx).read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            if attempt == 3: raise
        except Exception:
            if attempt == 3: raise
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, "wb").write(data)
    return data


def lc_url(kic, stamp, kind="llc"):
    k = f"{int(kic):09d}"
    return f"{S3}/{k[:4]}/{k}/kplr{k}-{stamp}_{kind}.fits"


def read_lc(data):
    """FITS bytes -> (time BKJD, PDCSAP flux normalised to quarter median, header). Bad-quality cadences dropped."""
    with fits.open(io.BytesIO(data)) as h:
        d, hdr0, hdr1 = h[1].data, h[0].header, h[1].header
        t, f, q = np.array(d["TIME"], float), np.array(d["PDCSAP_FLUX"], float), np.array(d["SAP_QUALITY"])
        ok = np.isfinite(t) & np.isfinite(f) & (q == 0)
        meta = {k: hdr0.get(k) for k in ("OBJECT", "KEPLERID", "RA_OBJ", "DEC_OBJ", "KEPMAG", "QUARTER", "OBSMODE", "DATA_REL", "TEFF", "RADIUS")}
        meta["BJDREFI"] = hdr1.get("BJDREFI")
        t, f = t[ok], f[ok]
        return t, f / np.median(f), meta


def load_tces():
    """DR25 TCE table (DV ephemerides) joined with Robovetter dispositions. Source: github.com/nasa/kepler-robovetter."""
    import tarfile
    tar = fetch(f"{RV_REPO}/kplr_dr25_obs_robovetter_input.tar.gz", "rv/obs_input.tar.gz")
    out = fetch(f"{RV_REPO}/kplr_dr25_obs_robovetter_output.txt", "rv/obs_output.txt").decode()
    with tarfile.open(fileobj=io.BytesIO(tar)) as tf:
        t = ascii.read(tf.extractfile(tf.getmembers()[0]).read().decode(), format="ipac")
    disp = {}
    for line in out.splitlines():
        if line.startswith("#"): continue
        p = line.split()
        disp[p[0]] = dict(score=float(p[1]), disp=p[2], ntl=int(p[3]), ss=int(p[4]), co=int(p[5]), em=int(p[6]), minor=p[7] if len(p) > 7 else "")
    rows = []
    for r in t:
        d = disp.get(str(r["TCE_ID"]))
        if d is None: continue
        rows.append(dict(tce=str(r["TCE_ID"]), kic=int(r["KIC"]), pn=int(r["pn"]), period=float(r["period"]), epoch=float(r["epoch"]),
                         duration_h=float(r["duration"]), impact=float(r["impact"]), depth_ppm=float(r["depth"]),
                         ror=float(r["shape_metric"]) - float(r["impact"]), rstar=float(r["rstar"]), mes=float(r["mes"]), **d))
    return rows


def segments(t, gap=0.5):
    cut = np.flatnonzero(np.diff(t) > gap) + 1
    return np.split(np.arange(len(t)), cut)


def phase_of(t, period, epoch):
    return (t - epoch + 0.5 * period) % period - 0.5 * period


def detrend(t, f, period, epoch, dur_d):
    """Divide by a running median (window = max(3 x duration, 1 d)); in-transit cadences are bridged by
    linear interpolation first so the filter cannot eat the transit. Gaps > 0.5 d split the filter."""
    intr = np.abs(phase_of(t, period, epoch)) < 0.75 * dur_d
    win = int(max(3 * dur_d, 1.0) / CADENCE_D) | 1
    out = np.full_like(f, np.nan)
    for s in segments(t):
        if len(s) < 10: continue
        ff, m = f[s].copy(), intr[s]
        if m.all(): continue
        ff[m] = np.interp(t[s][m], t[s][~m], ff[~m])
        out[s] = f[s] / median_filter(ff, size=min(win, len(s) | 1), mode="nearest")
    ok = np.isfinite(out)
    return t[ok], out[ok]


def model_lightcurve(kic, quarters=MODEL_QUARTERS, cache=False):
    """Concatenated, quarter-normalised PDCSAP long-cadence flux used by the classifier."""
    ts, fs, files = [], [], []
    for q in quarters:
        url = lc_url(kic, LLC[q])
        data = fetch(url, f"llc/{os.path.basename(url)}" if cache else None)
        if data is None: continue
        t, f, _ = read_lc(data)
        if len(t) < 100: continue
        ts.append(t); fs.append(f); files.append(os.path.basename(url))
    if not ts: return None, None, files
    return np.concatenate(ts), np.concatenate(fs), files


def box_scan(ph, r, sigma, period, dur_d, primary):
    """Mean depth in a box of one transit duration slid across phase, excluding the primary. Returns
    (most significant dip sigma, its depth, its phase, most significant brightening sigma), each
    significance reduced by the expected maximum of N independent trials. Each box carries a systematic
    floor of 1 % of the primary depth: a hot planet's own occultation and phase curve are that small,
    while a stellar companion's eclipse is not."""
    o = np.argsort(ph); p, c = ph[o], np.concatenate([[0], np.cumsum(r[o])])
    centers = np.arange(-0.5 * period + 0.5 * dur_d, 0.5 * period - 0.5 * dur_d, dur_d / 4)
    centers = centers[np.abs(centers) > 2 * dur_d]
    if len(centers) < 4: return 0.0, 0.0, 0.0, 0.0
    lo, hi = np.searchsorted(p, centers - 0.5 * dur_d), np.searchsorted(p, centers + 0.5 * dur_d)
    n = hi - lo; ok = n >= 3
    if not ok.any(): return 0.0, 0.0, 0.0, 0.0
    depth = -(c[hi] - c[lo])[ok] / n[ok]
    sig = depth / np.sqrt(sigma**2 / n[ok] + (0.01 * primary) ** 2)
    trials = np.sqrt(2 * np.log(max(period / dur_d, 2)))
    i = int(np.argmax(sig))
    return float(sig[i] - trials), float(depth[i]), float(centers[ok][i]), float(-sig.min() - trials)


def features(t, f, period, epoch, dur_h):
    """Features measured from flux only. period/epoch/duration are the detection ephemeris used to fold;
    no disposition, score, catalog depth or flag enters. Returns (dict, extras for display) or (None, None)."""
    dur_d = dur_h / 24.0
    t, f = detrend(t, f, period, epoch, dur_d)
    if len(t) < 200: return None, None
    ph, r = phase_of(t, period, epoch), f - 1.0
    intr, oot = np.abs(ph) < 0.5 * dur_d, np.abs(ph) > dur_d
    if intr.sum() < 3 or oot.sum() < 100: return None, None
    sigma = 1.4826 * np.median(np.abs(r[oot] - np.median(r[oot])))
    if not sigma > 0: return None, None
    depth = -r[intr].mean(); err = sigma / np.sqrt(intr.sum())
    n = np.round((t - epoch) / period).astype(int)
    per = []
    for k in np.unique(n[intr]):
        m = intr & (n == k)
        per.append((k, -r[m].mean(), sigma / np.sqrt(m.sum())))
    per = np.array(per)

    def wmean(rows):
        if len(rows) == 0: return np.nan, np.nan
        w = 1 / rows[:, 2] ** 2
        return (rows[:, 1] * w).sum() / w.sum(), 1 / np.sqrt(w.sum())
    do, eo = wmean(per[per[:, 0] % 2 == 1]); de, ee = wmean(per[per[:, 0] % 2 == 0])
    # Systematic floors (5-10 % of depth): at very high SNR, 30-min sampling of ingress alone produces
    # "significant" differences that say nothing about the signal's nature.
    odd_even = abs(do - de) / np.sqrt(eo**2 + ee**2 + (0.05 * depth) ** 2) if np.isfinite(do) and np.isfinite(de) else 0.0
    sec_sigma, sec_depth, sec_phase, pos_sigma = box_scan(ph[~intr], r[~intr], sigma, period, dur_d, max(depth, 0.0))
    inner, outer = np.abs(ph) < 0.2 * dur_d, (np.abs(ph) > 0.3 * dur_d) & intr
    din = -r[inner].mean() if inner.sum() else depth
    shape = (-r[outer].mean() / din) if outer.sum() and abs(din) > 3 * err else 1.0
    left, right = intr & (ph < 0), intr & (ph >= 0)
    asym = abs(r[left].mean() - r[right].mean()) / np.sqrt(sigma**2 * (1 / left.sum() + 1 / right.sum()) + (0.1 * depth) ** 2) if left.sum() and right.sum() else 0.0
    snr = depth / err
    single = (per[:, 1] / per[:, 2]).max() / snr if snr > 0 else 1.0
    chi = np.mean((per[:, 1] - depth) ** 2 / (per[:, 2] ** 2 + (0.1 * depth) ** 2))
    feat = dict(
        log_depth=np.log10(max(depth * 1e6, 1.0)), log_snr=np.log10(max(snr, 0.1)), odd_even_z=min(odd_even, 50.0),
        sec_sigma=float(np.clip(sec_sigma, -5, 50)), sec_ratio=float(np.clip(sec_depth / depth if depth > 0 else 1.0, -1, 2)),
        pos_sigma=float(np.clip(pos_sigma, -5, 50)), shape=float(np.clip(shape, -1, 2)), asym_z=min(asym, 50.0),
        log_dur_ratio=np.log10(dur_h / (13.0 * (period / 365.25) ** (1 / 3))), single_frac=float(np.clip(single, 0, 3)),
        log_depth_chi=np.log10(max(chi, 0.01)), log_ntransits=np.log10(len(per)), log_noise=np.log10(sigma * 1e6))
    extras = dict(t=t, f=f, ph=ph, n=n, sigma=sigma, depth=depth, err=err, depth_odd=do, depth_even=de, err_odd=eo, err_even=ee,
                  sec_depth=sec_depth, sec_phase=sec_phase, ntransits=len(per))
    return {k: float(v) for k, v in feat.items()}, extras
