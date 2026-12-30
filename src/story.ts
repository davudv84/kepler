/** The words a first-time visitor reads, and the small rules that decide which ones. No DOM in here. */
import type { Geometry, Stage } from "./transit";
import type { Example, Role } from "./types";

export const SLUG: Record<Role, string> = { clean: "clear-dip", faint: "tiny-dip", impostor: "misleading-dip" };
export const TITLE: Record<Role, string> = { clean: "A clear dip", faint: "A tiny dip", impostor: "A misleading dip" };

export const INTRO: Record<Role, { q: string; p: string; go: string }> = {
  clean: { q: "How do you spot a planet you can’t see?", p: "When a planet crosses in front of a star, it blocks a little light. Watch the graph dip.", go: "Watch the crossing" },
  faint: { q: "What if the planet is tiny?", p: "A small planet blocks so little light that one crossing nearly vanishes in the scatter of the measurements. Watch the dots, then the line.", go: "Watch the crossing" },
  impostor: { q: "What if it isn’t a planet at all?", p: "This star dims on a schedule too, but a planet is not the only thing that can do that. The dashed outline shows how big a planet would have to be. Watch the dip.", go: "Watch the dip" },
};
export const NEXT: Record<Role, string> = { clean: "Try a harder example", faint: "Try a misleading one", impostor: "Back to the first example" };

/** A percentage a person can say out loud: 0.67%, 0.049%, 1.9%. */
export const sayPct = (v: number) => `${v >= 1 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v.toFixed(3)}%`;
/** How much the star dims at the bottom of the typical dip (the line on the graph). */
export const dipPct = (ex: Example) => sayPct((1 - Math.min(...ex.template.flux)) * 100);

/** One short line on what is changing right now. It changes only when the stage does. */
export function liveLine(role: Role, st: Stage, dip: string): string {
  const it = role === "impostor" ? "the object" : "the planet", It = it[0].toUpperCase() + it.slice(1);
  switch (st) {
    case "before": return role === "impostor" ? "Nothing is in front of the star yet. Its brightness is steady." : "The planet hasn’t reached the star yet. Its brightness is steady.";
    case "ingress": return `${It} is sliding onto the star. The light starts to drop.`;
    case "full": return role === "faint"
      ? `The planet is in front of the star, which is only ${dip} dimmer. One night’s dots only hint at it. The line shows it.`
      : `${It} is fully in front of the star, which is now about ${dip} dimmer than normal.`;
    case "egress": return `${It} is moving off the star. The light climbs back.`;
    case "after": return `${It} has moved on. The star is back to its normal brightness.`;
  }
}

/** "1 h 46 min before the middle" */
export function plainTime(t: number): string {
  const min = Math.round(Math.abs(t) * 60), h = Math.floor(min / 60), m = min % 60;
  if (min === 0) return "The middle of the crossing";
  return `${h ? `${h} h ` : ""}${m || !h ? `${m} min ` : ""}${t < 0 ? "before" : "after"} the middle`;
}

/** "Watch the crossing" plays this stretch: a little steady light, the whole dip, a little steady light. */
export function playRange(g: Geometry, halfWindow: number): [number, number] {
  const lead = 0.25 * g.t14;
  return [Math.max(-halfWindow, -g.t14 / 2 - lead), Math.min(halfWindow, g.t14 / 2 + lead)];
}

/** What the result screen says. The label follows the model's score; the reason quotes this example's own numbers. */
export function result(ex: Example, cut: number) {
  const m = ex.model, candidate = m.score >= cut, dip = dipPct(ex);
  const oe = (Math.abs(m.depth_odd_ppm - m.depth_even_ppm) / m.depth_ppm) * 100, second = Math.round((m.sec_depth_ppm / m.depth_ppm) * 100);
  const label = candidate ? "Planet candidate" : "Probably not a planet";
  if (ex.role === "impostor") return { candidate, label,
    p: "Two stars circling each other can fool this test. When one passes in front of the other, it blocks light on a regular schedule, just as a planet would.",
    reason: `Here the dip is deep (${dip} of the light), and a second, smaller dip follows half an orbit later, about ${second}% as deep. A planet is dark, so a second dip suggests the hidden object shines too, as a star does.` };
  if (ex.role === "faint") return { candidate, label,
    p: "One crossing is too faint to trust on its own. Stacked together, the dips line up into the pattern a small planet would make. This test alone can’t confirm it.",
    reason: `Here the dip is only ${dip} of the star’s light, about ${Math.round(((1 - Math.min(...ex.template.flux)) * 1e6) / ex.event.rms_ppm)} times the scatter of a single measurement. The ${m.n_transits} dips in one year of data still match each other in depth.` };
  return { candidate, label,
    p: "The dips repeat in a pattern that looks like a planet crossing the star. This test alone can’t confirm it.",
    reason: `Here the dip came back ${m.n_transits} times in one year of data, and odd and even dips match to within ${oe < 1 ? oe.toFixed(1) : Math.round(oe)}%. Two stars eclipsing each other often alternate deep and shallow dips.` };
}
