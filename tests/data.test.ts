import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contacts, interp } from "../src/transit";
import { examples, model } from "../src/types";

const held = readFileSync("data/heldout.txt", "utf8").split(/\s+/).filter(Boolean).map(Number);
const features = readFileSync("data/features.csv", "utf8").trim().split("\n");

describe("cached examples", () => {
  it("has the three signals with computed scores", () => {
    expect(examples.map((e) => e.role)).toEqual(["clean", "faint", "impostor"]);
    for (const e of examples) { expect(e.model.score).toBeGreaterThanOrEqual(0); expect(e.model.score).toBeLessThanOrEqual(1); }
  });
  it.each(examples)("$name: timestamps are ordered, inside the window, and flux is physical", (e) => {
    const { t_h, flux, half_window_h } = e.event;
    expect(t_h.length).toBe(flux.length); expect(t_h.length).toBeGreaterThan(20);
    for (let i = 1; i < t_h.length; i++) expect(t_h[i]).toBeGreaterThan(t_h[i - 1]);
    expect(Math.abs(t_h[0])).toBeLessThanOrEqual(half_window_h); expect(Math.abs(t_h.at(-1)!)).toBeLessThanOrEqual(half_window_h);
    for (const f of flux) { expect(f).toBeGreaterThan(0.9); expect(f).toBeLessThan(1.05); }
    // predicted mid-transit follows from the published epoch and period
    expect(e.event.tmid_bkjd).toBeCloseTo(e.catalog.epoch_bkjd + e.event.n * e.catalog.period_d, 5);
  });
  it.each(examples)("$name: the illustrated limb crossing lines up with the observed half-depth", (e) => {
    // Geometry (radius ratio, impact, duration) comes from the catalogue; the folded curve comes from the photometry.
    // If the two disagree, the silhouette would touch the star at the wrong moment.
    const { t_h, flux } = e.template, floor = Math.min(...flux), half = 1 - (1 - floor) / 2;
    const c = contacts({ k: e.catalog.ror, b: e.catalog.impact, t14: e.catalog.duration_h });
    const cross = (from: number, to: number) => { for (let t = from; from < to ? t < to : t > to; t += from < to ? 1 / 600 : -1 / 600) if (interp(t_h, flux, t) < half) return t; return NaN; };
    const tol = Math.max(8, 1.5 * e.template.bin_min, 0.75 * e.event.cadence_min) / 60;   // hours; limited by the curve's own time resolution
    expect(Math.abs(cross(-e.event.half_window_h + 0.01, 0) - (c.t1 + c.t2) / 2)).toBeLessThan(tol);
    expect(Math.abs(cross(e.event.half_window_h - 0.01, 0) - (c.t3 + c.t4) / 2)).toBeLessThan(tol);
  });
});

describe("classifier bookkeeping", () => {
  it("keeps the demo stars out of training and test", () => {
    const kics = new Set(features.slice(1).map((r) => Number(r.split(",")[1])));
    for (const e of examples) { expect(held).toContain(e.kic); expect(kics.has(e.kic)).toBe(false); }
  });
  it("uses no label or catalogue verdict as an input feature", () => {
    for (const f of model.features) expect(f).not.toMatch(/label|disp|score|flag|ntl|^ss$|^co$|^em$|mes/);
    expect(Object.keys(examples[0].model.features).sort()).toEqual([...model.features].sort());
  });
  it("reports metrics that add up", () => {
    const t = model.test;
    expect(t.tp + t.fn).toBe(t.pc); expect(t.fp_pred + t.tn).toBe(t.fp); expect(t.pc + t.fp).toBe(t.tces);
    expect(t.precision).toBeCloseTo(t.tp / (t.tp + t.fp_pred), 3); expect(t.recall).toBeCloseTo(t.tp / t.pc, 3);
  });
});
