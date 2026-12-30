import { contacts, interp, nearest, type Geometry } from "./transit";

export interface Series { t_h: number[]; flux: number[] }
const COOL = "245, 245, 242", WARM = "246, 220, 174";

function fit(canvas: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const c = canvas.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  return { c, w, h };
}

const quantile = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };

/** The scrubbable light curve. Observed points are dots at their measured time and flux, never joined;
 *  the folded median is the only line. Linear axes, so pixels map to hours and flux without distortion. */
export class Plot {
  private obs: Series = { t_h: [], flux: [] }; private tpl: Series = { t_h: [], flux: [] };
  private geo: Geometry = { k: 0.1, b: 0, t14: 1 };
  private half = 1; private y0 = 0.99; private y1 = 1.01; private cadence = 1 / 60; private long = false;
  readonly pad = { l: 52, r: 14, t: 12, b: 24 };

  constructor(readonly canvas: HTMLCanvasElement) {}

  set(obs: Series, tpl: Series, geo: Geometry, halfWindow: number, cadenceMin: number) {
    this.obs = obs; this.tpl = tpl; this.geo = geo; this.half = halfWindow; this.cadence = cadenceMin / 60; this.long = cadenceMin > 5;
    const lo = Math.min(quantile(obs.flux, 0.004), ...tpl.flux), hi = Math.max(quantile(obs.flux, 0.996), 1);
    const m = (hi - lo) * 0.12; this.y0 = lo - m; this.y1 = hi + m;
  }

  private get iw() { return this.canvas.clientWidth - this.pad.l - this.pad.r; }
  x(t: number) { return this.pad.l + ((t + this.half) / (2 * this.half)) * this.iw; }
  private y(f: number, h: number) { return this.pad.t + (1 - (f - this.y0) / (this.y1 - this.y0)) * (h - this.pad.t - this.pad.b); }
  /** Pointer position -> hours from mid-transit, clamped to the observed window. */
  timeAt(clientX: number) {
    const r = this.canvas.getBoundingClientRect();
    return Math.max(-this.half, Math.min(this.half, ((clientX - r.left - this.pad.l) / this.iw) * 2 * this.half - this.half));
  }
  /** Nearest measured sample (within one cadence), or null inside a gap. */
  sample(t: number) { const i = nearest(this.obs.t_h, t, this.cadence * 0.75); return i < 0 ? null : { t: this.obs.t_h[i], flux: this.obs.flux[i] }; }
  model(t: number) { return interp(this.tpl.t_h, this.tpl.flux, t); }

  draw(t: number) {
    const { c, w, h } = fit(this.canvas), { obs, tpl } = this, bottom = h - this.pad.b;
    const ct = contacts(this.geo);
    // contact times from the published geometry
    c.lineWidth = 1;
    for (const [tc, a] of [[ct.t1, 0.2], [ct.t2, 0.09], [ct.t3, 0.09], [ct.t4, 0.2]] as const) {
      if (ct.grazing && Math.abs(tc) < 1e-9) continue;
      c.strokeStyle = `rgba(${COOL}, ${a})`; c.beginPath(); const x = Math.round(this.x(tc)) + 0.5; c.moveTo(x, this.pad.t); c.lineTo(x, bottom); c.stroke();
    }
    // baseline and flux ticks
    c.font = '500 12px "Geist Variable", system-ui, sans-serif'; c.textBaseline = "middle";
    const span = this.y1 - this.y0, step = [0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02].find((s) => span / s <= 4.5) ?? 0.05;
    for (let f = Math.ceil(this.y0 / step) * step; f < this.y1; f += step) {
      const y = Math.round(this.y(f, h)) + 0.5, one = Math.abs(f - 1) < step / 10;
      if (one) { c.strokeStyle = `rgba(${COOL}, 0.2)`; c.beginPath(); c.moveTo(this.pad.l, y); c.lineTo(w - this.pad.r, y); c.stroke(); }   // only the 100% baseline gets a rule
      c.fillStyle = `rgba(${COOL}, 0.55)`; c.textAlign = "left";
      if (y > this.pad.t - 2 && y < bottom - 4) c.fillText(`${(f * 100).toFixed(step < 0.001 ? 2 : 1)}%`, 0, y);
    }
    // gaps stay gaps: mark any stretch with no measurements
    for (let i = 1; i < obs.t_h.length; i++) {
      if (obs.t_h[i] - obs.t_h[i - 1] > this.cadence * 2.5) {
        const a = this.x(obs.t_h[i - 1]), b = this.x(obs.t_h[i]);
        c.fillStyle = `rgba(${COOL}, 0.05)`; c.fillRect(a, this.pad.t, b - a, bottom - this.pad.t);
        if (b - a > 44) { c.fillStyle = `rgba(${COOL}, 0.5)`; c.textAlign = "center"; c.fillText("no data", (a + b) / 2, this.pad.t + 10); }
      }
    }
    // observed points: brighter once the cursor has passed them
    const rad = this.long ? 2.6 : w < 520 ? 0.85 : 1.1;
    for (const past of [false, true]) {
      c.fillStyle = `rgba(${COOL}, ${past ? (this.long ? 0.95 : 0.78) : this.long ? 0.42 : 0.26})`; c.beginPath();
      for (let i = 0; i < obs.t_h.length; i++) {
        if (obs.t_h[i] <= t !== past) continue;
        const x = this.x(obs.t_h[i]), y = Math.max(this.pad.t, Math.min(bottom, this.y(obs.flux[i], h)));
        c.moveTo(x + rad, y); c.arc(x, y, rad, 0, 6.2832);
      }
      c.fill();
    }
    // folded median: the one luminous line
    const path = () => { c.beginPath(); tpl.t_h.forEach((tt, i) => (i ? c.lineTo(this.x(tt), this.y(tpl.flux[i], h)) : c.moveTo(this.x(tt), this.y(tpl.flux[i], h)))); };
    c.lineJoin = "round"; c.lineCap = "round";
    path(); c.strokeStyle = `rgb(${WARM})`; c.lineWidth = 1.6; c.stroke();
    // time axis
    c.textAlign = "center"; c.fillStyle = `rgba(${COOL}, 0.55)`;
    const pph = this.iw / (2 * this.half), hstep = [1, 2, 4, 6, 12].find((v) => v * pph >= 64) ?? 12;
    for (let hh = Math.ceil(-this.half / hstep) * hstep; hh <= this.half; hh += hstep) {
      const x = this.x(hh); if (x < this.pad.l + 14 || x > w - this.pad.r - 14) continue;
      c.fillText(hh === 0 ? "middle" : `${hh > 0 ? "+" : "−"}${Math.abs(hh)} h`, x, h - 9);
    }
    // cursor
    const cx = this.x(t);
    c.strokeStyle = `rgba(${COOL}, 0.8)`; c.lineWidth = 1; c.beginPath(); c.moveTo(cx, this.pad.t + 2); c.lineTo(cx, bottom - 2); c.stroke();   // starts under the glass handle
    const s = this.sample(t);
    if (s) { c.strokeStyle = `rgba(${COOL}, 0.95)`; c.lineWidth = 1.25; c.beginPath(); c.arc(this.x(s.t), Math.max(this.pad.t, Math.min(bottom, this.y(s.flux, h))), rad + 3.2, 0, 6.2832); c.stroke(); }
    const m = this.model(t);
    if (Number.isFinite(m)) {
      const my = this.y(m, h);
      c.fillStyle = "#070809"; c.beginPath(); c.arc(cx, my, 5, 0, 6.2832); c.fill();
      c.fillStyle = `rgb(${WARM})`; c.beginPath(); c.arc(cx, my, 3.2, 0, 6.2832); c.fill();
    }
  }
}

/** Small evidence chart: binned points (dots) for one or two series over hours from the folded centre. */
export function mini(canvas: HTMLCanvasElement, series: { s: Series; colour: string; r?: number }[], markZero = true) {
  const { c, w, h } = fit(canvas), all = series.flatMap((x) => x.s.flux), xs = series.flatMap((x) => x.s.t_h);
  if (!all.length) return;
  const lo = Math.min(...all), hi = Math.max(...all, 1), m = (hi - lo) * 0.15 || 1e-5, y0 = lo - m, y1 = hi + m;
  const xm = Math.max(...xs.map(Math.abs)), X = (t: number) => 6 + ((t + xm) / (2 * xm)) * (w - 12), Y = (f: number) => 6 + (1 - (f - y0) / (y1 - y0)) * (h - 12);
  c.strokeStyle = `rgba(${COOL}, 0.18)`; c.lineWidth = 1; c.beginPath(); c.moveTo(6, Math.round(Y(1)) + 0.5); c.lineTo(w - 6, Math.round(Y(1)) + 0.5); c.stroke();
  if (markZero) { c.strokeStyle = `rgba(${COOL}, 0.1)`; c.beginPath(); c.moveTo(Math.round(X(0)) + 0.5, 6); c.lineTo(Math.round(X(0)) + 0.5, h - 6); c.stroke(); }
  for (const { s, colour, r = 1.8 } of series) {
    c.fillStyle = colour; c.beginPath();
    s.t_h.forEach((t, i) => { c.moveTo(X(t) + r, Y(s.flux[i])); c.arc(X(t), Y(s.flux[i]), r, 0, 6.2832); });
    c.fill();
  }
  return { depthSpan: (hi - lo) * 1e6 };
}
