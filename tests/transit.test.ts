import { describe, expect, it } from "vitest";
import { clock, contacts, coveredFraction, halfChord, interp, nearest, planetX, stage } from "../src/transit";

const g = { k: 0.0788, b: 0.6221, t14: 4.0438 }; // HAT-P-7 b, DR25 DV fit

describe("transit geometry", () => {
  it("touches the limb exactly at first and last contact", () => {
    const c = contacts(g);
    for (const t of [c.t1, c.t4]) expect(Math.hypot(planetX(g, t), g.b)).toBeCloseTo(1 + g.k, 10);
    for (const t of [c.t2, c.t3]) expect(Math.hypot(planetX(g, t), g.b)).toBeCloseTo(1 - g.k, 10);
    expect(c.t1).toBeCloseTo(-g.t14 / 2); expect(c.t2).toBeLessThan(0); expect(c.t2).toBeGreaterThan(c.t1);
  });
  it("is centred at mid-transit and symmetric", () => {
    expect(planetX(g, 0)).toBe(0);
    expect(planetX(g, 1)).toBeCloseTo(-planetX(g, -1));
    expect(halfChord(g)).toBeCloseTo(Math.sqrt(1.0788 ** 2 - 0.6221 ** 2));
  });
  it("names each stage", () => {
    const c = contacts(g);
    expect(stage(g, c.t1 - 0.01)).toBe("before");
    expect(stage(g, (c.t1 + c.t2) / 2)).toBe("ingress");
    expect(stage(g, 0)).toBe("full");
    expect(stage(g, (c.t3 + c.t4) / 2)).toBe("egress");
    expect(stage(g, c.t4 + 0.01)).toBe("after");
  });
  it("handles a grazing transit with no full phase", () => {
    const gr = { k: 0.126, b: 0.95, t14: 1.8 };
    expect(contacts(gr).grazing).toBe(true);
    expect(stage(gr, 0.01)).toBe("egress");
    expect(coveredFraction(gr, 0)).toBeGreaterThan(0);
    expect(coveredFraction(gr, 0)).toBeLessThan(gr.k ** 2);
  });
  it("covers k² of the disc when fully inside, nothing outside, and grows monotonically through ingress", () => {
    const c = contacts(g);
    expect(coveredFraction(g, 0)).toBeCloseTo(g.k ** 2, 12);
    expect(coveredFraction(g, c.t1 - 0.001)).toBe(0);
    let prev = 0;
    for (let i = 0; i <= 20; i++) {
      const f = coveredFraction(g, c.t1 + ((c.t2 - c.t1) * i) / 20);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12); prev = f;
    }
    expect(prev).toBeCloseTo(g.k ** 2, 6);
  });
});

describe("sampling helpers", () => {
  it("interpolates inside the grid and refuses to extrapolate", () => {
    expect(interp([0, 1, 2], [0, 10, 20], 1.5)).toBe(15);
    expect(interp([0, 1, 2], [0, 10, 20], 2.1)).toBeNaN();
    expect(interp([], [], 0)).toBeNaN();
  });
  it("finds the nearest sample but keeps gaps empty", () => {
    expect(nearest([0, 1, 5], 1.2, 0.5)).toBe(1);
    expect(nearest([0, 1, 5], 3, 0.5)).toBe(-1);
    expect(nearest([], 3, 0.5)).toBe(-1);
  });
  it("formats the clock", () => {
    expect(clock(-1.2)).toBe("T−1:12:00");
    expect(clock(0.5)).toBe("T+0:30:00");
  });
});
