import { describe, expect, it } from "vitest";
import { INTRO, NEXT, SLUG, TITLE, dipPct, liveLine, plainTime, playRange, result, sayPct } from "../src/story";
import { contacts } from "../src/transit";
import { examples, model } from "../src/types";

describe("story copy", () => {
  it("opens on the brief's exact words", () => {
    expect(examples[0].name).toBe("HAT-P-7 b");
    expect(INTRO.clean).toEqual({ q: "How do you spot a planet you can’t see?", p: "When a planet crosses in front of a star, it blocks a little light. Watch the graph dip.", go: "Watch the crossing" });
    expect(Object.values(TITLE)).toEqual(["A clear dip", "A tiny dip", "A misleading dip"]);
    expect(NEXT.clean).toBe("Try a harder example");
    expect(new Set(Object.values(SLUG)).size).toBe(3);
  });
  it("labels follow the model's own score, and the copy never contradicts them", () => {
    const [clean, faint, impostor] = examples.map((e) => result(e, model.threshold));
    expect(clean.label).toBe("Planet candidate"); expect(faint.label).toBe("Planet candidate"); expect(impostor.label).toBe("Probably not a planet");
    expect(clean.p).toBe("The dips repeat in a pattern that looks like a planet crossing the star. This test alone can’t confirm it.");
    for (const e of examples) expect(result(e, model.threshold).candidate).toBe(e.model.score >= model.threshold);
    // a different cutoff flips the label, so it is never hard-coded per example
    expect(result(examples[0], 0.99).label).toBe("Probably not a planet");
  });
  it("reasons quote this example's numbers", () => {
    expect(result(examples[0], model.threshold).reason).toContain(`${examples[0].model.n_transits} times`);
    expect(result(examples[1], model.threshold).reason).toContain(dipPct(examples[1]));
    expect(result(examples[2], model.threshold).reason).toMatch(/second, smaller dip .* about \d+% as deep/);
    for (const e of examples) expect(result(e, model.threshold).reason).not.toMatch(/NaN|undefined|Infinity/);
  });
  it("says what is changing at every stage, for every kind of signal", () => {
    for (const role of ["clean", "faint", "impostor"] as const) {
      const lines = (["before", "ingress", "full", "egress", "after"] as const).map((s) => liveLine(role, s, "0.67%"));
      expect(new Set(lines).size).toBe(5);
      for (const l of lines) expect(l.length).toBeLessThan(120);
    }
    expect(liveLine("impostor", "full", "1.9%")).not.toContain("planet");
  });
  it("speaks time and percentages plainly", () => {
    expect(plainTime(-(1 + 46 / 60))).toBe("1 h 46 min before the middle");
    expect(plainTime(0.5)).toBe("30 min after the middle");
    expect(plainTime(2)).toBe("2 h after the middle");
    expect(plainTime(0.001)).toBe("The middle of the crossing");
    expect([sayPct(1.94), sayPct(0.672), sayPct(0.0489)]).toEqual(["1.9%", "0.67%", "0.049%"]);
  });
  it.each(examples)("$name: playback covers the whole dip and stays inside the data", (e) => {
    const g = { k: e.catalog.ror, b: e.catalog.impact, t14: e.catalog.duration_h }, [a, b] = playRange(g, e.event.half_window_h), c = contacts(g);
    expect(a).toBeLessThan(c.t1); expect(b).toBeGreaterThan(c.t4);
    expect(a).toBeGreaterThanOrEqual(-e.event.half_window_h); expect(b).toBeLessThanOrEqual(e.event.half_window_h);
  });
});
