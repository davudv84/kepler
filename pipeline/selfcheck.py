"""Self-check of the feature code on SYNTHETIC light curves (used only here, never shipped or trained on)."""
import numpy as np
import common as C

rng = np.random.default_rng(0)
t = np.arange(170.0, 540.0, C.CADENCE_D)
P, E, DUR_H, DEPTH = 3.3, 171.1, 3.0, 2e-3


def lc(depth_even=DEPTH, secondary=0.0):
    f = 1 + 100e-6 * rng.standard_normal(len(t)) + 3e-4 * np.sin(t / 9.0)   # white noise + slow stellar drift
    ph, n = C.phase_of(t, P, E), np.round((t - E) / P).astype(int)
    f -= np.where(np.abs(ph) < DUR_H / 48, np.where(n % 2 == 0, depth_even, DEPTH), 0)
    f -= np.where(np.abs(C.phase_of(t, P, E + P / 2)) < DUR_H / 48, secondary, 0)
    return f


planet, _ = C.features(t, lc(), P, E, DUR_H)
assert abs(10 ** planet["log_depth"] - DEPTH * 1e6) < 0.05 * DEPTH * 1e6, planet      # depth survives detrending
assert planet["odd_even_z"] < 3 and planet["sec_sigma"] < 3 and planet["pos_sigma"] < 3, planet
alt, _ = C.features(t, lc(depth_even=1.4 * DEPTH), P, E, DUR_H)
assert alt["odd_even_z"] > 4, alt                                                      # alternating depths are caught
sec, ex = C.features(t, lc(secondary=0.3 * DEPTH), P, E, DUR_H)
assert sec["sec_sigma"] > 5 and abs(abs(ex["sec_phase"]) - P / 2) < 0.1, (sec, ex["sec_phase"])   # secondary found at phase 0.5
print("pipeline self-check ok")
