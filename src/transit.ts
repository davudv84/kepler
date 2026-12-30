/** Transit geometry from published fit values. Lengths in stellar radii, times in hours from mid-transit. */
export interface Geometry {
  /** planet/star radius ratio */ k: number;
  /** impact parameter */ b: number;
  /** first-to-last-contact duration, hours */ t14: number;
}

/** Half-length of the path between first and last contact. */
export const halfChord = (g: Geometry) => Math.sqrt((1 + g.k) ** 2 - g.b ** 2);

/** Planet centre along the transit chord. Linear in time: exact for the DV duration, and the orbit's
 *  curvature across a transit is far below a pixel. */
export const planetX = (g: Geometry, t: number) => (t / (g.t14 / 2)) * halfChord(g);

/** The four contact times. A grazing transit (planet never fully inside the disc) has t2 = t3 = 0. */
export function contacts(g: Geometry) {
  const inner = 1 - g.k > g.b ? Math.sqrt((1 - g.k) ** 2 - g.b ** 2) : 0;
  const t2 = (-g.t14 / 2) * (inner / halfChord(g));
  return { t1: -g.t14 / 2, t2, t3: -t2, t4: g.t14 / 2, grazing: inner === 0 };
}

export type Stage = "before" | "ingress" | "full" | "egress" | "after";
export function stage(g: Geometry, t: number): Stage {
  const c = contacts(g);
  if (t < c.t1) return "before";
  if (t > c.t4) return "after";
  if (t < c.t2) return "ingress";
  if (t > c.t3) return "egress";
  return c.grazing ? (t < 0 ? "ingress" : "egress") : "full";
}

/** Fraction of the stellar disc's area hidden by the planet (pure geometry, no limb darkening). */
export function coveredFraction(g: Geometry, t: number): number {
  const d = Math.hypot(planetX(g, t), g.b), k = g.k;
  if (d >= 1 + k) return 0;
  if (d <= 1 - k) return k * k;
  const a = Math.acos((d * d + k * k - 1) / (2 * d * k)), b = Math.acos((d * d + 1 - k * k) / (2 * d));
  const lens = k * k * a + b - 0.5 * Math.sqrt((-d + k + 1) * (d + k - 1) * (d - k + 1) * (d + k + 1));
  return lens / Math.PI;
}

/** Linear interpolation on a sorted grid; NaN outside it (we never extrapolate a curve past its data). */
export function interp(xs: number[], ys: number[], x: number): number {
  if (!xs.length || x < xs[0] || x > xs[xs.length - 1]) return NaN;
  let lo = 0, hi = xs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const f = xs[hi] === xs[lo] ? 0 : (x - xs[lo]) / (xs[hi] - xs[lo]);
  return ys[lo] + f * (ys[hi] - ys[lo]);
}

/** Index of the sample nearest in time, or -1 if none lies within maxGap (so a gap stays a gap). */
export function nearest(xs: number[], x: number, maxGap: number): number {
  let lo = 0, hi = xs.length - 1;
  if (hi < 0) return -1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const i = Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
  return Math.abs(xs[i] - x) <= maxGap ? i : -1;
}

/** "T−1 h 12 m" style clock relative to mid-transit. */
export function clock(t: number): string {
  const s = Math.round(Math.abs(t) * 3600), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `T${t < 0 ? "−" : "+"}${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export const pct = (flux: number, digits = 3) => `${(flux * 100).toFixed(digits)}%`;
