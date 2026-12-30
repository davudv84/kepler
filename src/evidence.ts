import { mini } from "./plot";
import { fmtScore, model, type Example } from "./types";

const ppm = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1e4).toFixed(Math.abs(v) >= 1e4 ? 2 : 3)}%` : `${Math.round(v)} ppm`);
const sig = (v: number) => (v <= 0 ? "none above chance" : `${v.toFixed(1)} sigma`);
/** What each measurement is, in plain words, and how to print it. */
const FEATURES: Record<string, { label: string; fmt: (v: number) => string }> = {
  log_depth: { label: "Depth of the dip", fmt: (v) => ppm(10 ** v) },
  log_snr: { label: "Dip strength over the noise", fmt: (v) => `${Math.round(10 ** v).toLocaleString("en")}×` },
  odd_even_z: { label: "Odd–even depth difference", fmt: sig },
  sec_sigma: { label: "Second dip elsewhere in the orbit", fmt: sig },
  sec_ratio: { label: "Second dip relative to the first", fmt: (v) => `${(v * 100).toFixed(1)}%` },
  pos_sigma: { label: "Brightening elsewhere in the orbit", fmt: sig },
  shape: { label: "Edge depth relative to centre", fmt: (v) => v.toFixed(2) },
  asym_z: { label: "Left–right difference within the dip", fmt: sig },
  log_dur_ratio: { label: "Duration against a Sun-like star's", fmt: (v) => `${(10 ** v).toFixed(2)}×` },
  single_frac: { label: "Share carried by the strongest single dip", fmt: (v) => `${Math.round(v * 100)}%` },
  log_depth_chi: { label: "Dip-to-dip scatter", fmt: (v) => `${(10 ** v).toFixed(1)}× expected` },
  log_ntransits: { label: "Dips in one year of data", fmt: (v) => `${Math.round(10 ** v)}` },
  log_noise: { label: "Noise per 30-minute point", fmt: (v) => `${Math.round(10 ** v)} ppm` },
};
/** The same measurements as a beginner would describe them. */
const PLAIN: Record<string, string> = {
  log_depth: "how deep the dip is", log_snr: "how clearly the dip stands out from the noise", odd_even_z: "how well odd and even dips match",
  sec_sigma: "whether a second dip shows up between the main ones", sec_ratio: "how big that second dip is", pos_sigma: "whether the star brightens between dips",
  shape: "whether the dip is flat-bottomed or V-shaped", asym_z: "whether the dip is lopsided", log_dur_ratio: "how long the dip lasts for an orbit this size",
  single_frac: "how evenly the signal is spread across the dips", log_depth_chi: "how much the dips vary from one to the next", log_ntransits: "how many dips there were", log_noise: "how noisy this star’s measurements are",
};
const DISP = { PC: "planet candidate", FP: "false positive" } as const;
const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0]);
const FLAGS: Record<string, string> = { ntl: "not transit-like", ss: "stellar eclipse", co: "centroid offset", em: "ephemeris match" };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const longDate = day;

function featureRow(key: string, ex: Example) {
  const f = FEATURES[key], v = ex.model.features[key], q = (model.quantiles as Record<string, { pc: number[]; fp: number[] }>)[key], d = ex.model.effect[key];
  const lo = Math.min(q.pc[0], q.fp[0], v), hi = Math.max(q.pc[4], q.fp[4], v), x = (a: number) => `${(((a - lo) / (hi - lo || 1)) * 100).toFixed(1)}%`;
  const band = (c: string, a: number[]) => `<i class="${c}" style="left:${x(a[1])};width:calc(${x(a[3])} - ${x(a[1])})"></i>`;
  const why = Math.abs(d) < 0.005 ? "No effect on the score" : `<span class="${d > 0 ? "up" : "down"}">${d > 0 ? "Raises" : "Lowers"} the score by ${Math.abs(d).toFixed(2)}</span>`;
  return `<div class="feat"><span class="lab">${f.label}</span><span class="val num">${f.fmt(v)}</span>
    <div class="strip" role="img" aria-label="Typical range for planet candidates and for false positives, with this signal marked">${band("pc", q.pc)}${band("fp", q.fp)}<i class="at" style="left:${x(v)}"></i></div>
    <span class="why">${why}</span></div>`;
}

/** "Why this result?": what the model saw in plain words, then the two separate opinions, then every number under Technical details. */
export function renderWhy(root: HTMLElement, ex: Example, webgl: boolean) {
  const m = ex.model, t = model.test, cut = model.threshold, kept = m.score >= cut, nasa = ex.catalog.disposition;
  const agrees = kept === (nasa === "PC");
  const flags = Object.entries(ex.catalog.flags).filter(([, v]) => v).map(([k]) => FLAGS[k]);
  const occult = nasa === "PC" && ex.catalog.minor.some((x) => x.startsWith("PLANET_OCCULT"));
  const ranked = Object.keys(FEATURES).sort((a, b) => Math.abs(m.effect[b]) - Math.abs(m.effect[a]));
  const oe = Math.abs(m.depth_odd_ppm - m.depth_even_ppm), oeErr = Math.hypot(m.err_odd_ppm, m.err_even_ppm);
  const cad = ex.event.cadence === "short" ? `short cadence, one point every ${(ex.event.cadence_min * 60).toFixed(0)} s` : "long cadence, one point every 29.4 min";
  // plain-language findings, each decided by this example's own numbers
  const oeMatch = oe <= 3 * oeErr || oe / m.depth_ppm < 0.02, second = m.features.sec_sigma >= 3, secPct = (m.sec_depth_ppm / m.depth_ppm) * 100;
  const up = ranked.filter((k) => m.effect[k] >= 0.02).slice(0, 2).map((k) => PLAIN[k]), down = ranked.filter((k) => m.effect[k] <= -0.02).slice(0, 2).map((k) => PLAIN[k]);
  const named = ex.role !== "impostor";
  root.innerHTML = `
  <section>
    <h3>What the model saw</h3>
    <p>The model never sees the picture of the star. It gets one year of this star’s brightness measurements, with every dip stacked on top of the others, and checks them like this:</p>
    <ul class="saw">
      <li>The dip repeats: <b>${m.n_transits} times</b> in one year of data.<small>Something that crosses on a fixed schedule is in orbit.</small></li>
      <li class="${oeMatch ? "" : "odd"}">Odd and even dips ${oeMatch ? "<b>match</b>" : "<b>do not match</b>"} (${((oe / m.depth_ppm) * 100).toFixed(1)}% apart).<small>Two stars eclipsing each other often alternate deep and shallow dips. One planet makes the same dip every time.</small></li>
      <li class="${second ? "odd" : ""}">${second ? `There is <b>a second, smaller dip</b> between the main ones, about ${secPct.toFixed(0)}% as deep.` : "There is <b>no clear second dip</b> between the main ones."}<small>A planet is dark. A second dip suggests the hidden object gives off light of its own, as a star does.</small></li>
    </ul>
    <p class="push">${up.length || down.length
      ? `${up.length ? `What pushed the score up most: ${list(up)}. ` : ""}${down.length ? `What pulled it down most: ${list(down)}.` : ""}`
      : "No single measurement decided this one: each already sits where planet candidates usually do."}</p>
  </section>
  <section>
    <h3>Two separate opinions</h3>
    <div class="opinions">
      <div><span>This app’s model</span><b>${kept ? "Planet candidate" : "Probably not a planet"}</b></div>
      <div><span>NASA’s Kepler catalog</span><b>${nasa === "PC" ? "Planet candidate" : "False positive"}</b></div>
    </div>
    <p>They ${agrees ? "agree" : "disagree"} here, but they are not the same thing. The model is a small program made for this project. NASA’s label comes from its own automated vetting, which runs more checks than this model can${nasa === "FP" && flags.length ? `, and here it flags a <b>${flags.join(" and ")}</b>` : ""}. The model never saw NASA’s label for this star.</p>
    <p>Neither one is a confirmation. Confirming a planet takes follow-up observations by astronomers.${named ? ` The name ${ex.name} comes from published research, where this planet is listed as confirmed. Nothing in this app re-checks that.` : ""}</p>
  </section>
  <details class="tech">
    <summary>Technical details</summary>
    <section>
      <h3>Score and cutoff</h3>
      <div class="score-row"><span class="score-big">${fmtScore(m.score)}</span>
        <p>${kept ? "Above" : "Below"} the ${cut.toFixed(2)} cutoff. The model ${kept ? "keeps this as a planet candidate" : "rejects this as a false positive"}.</p></div>
      <div class="meter" role="img" aria-label="Score ${fmtScore(m.score)} on a scale from 0 to 1, cutoff at ${cut.toFixed(2)}"><em style="left:${cut * 100}%" data-v="${cut.toFixed(2)}"></em><i style="left:${m.score * 100}%"></i></div>
      <p style="margin-top:26px">A ${fmtScore(m.score)} score is not a ${(m.score * 100).toFixed(m.score >= 0.995 ? 1 : 0)}% probability. The score only ranks signals from less to more planet-like; the cutoff is the value that gave the best balance of precision and recall (F1) on the training stars.</p>
      <p>NASA's DR25 Robovetter ${agrees ? "agrees" : "disagrees"}: <b>${DISP[nasa]}</b>, score ${ex.catalog.score.toFixed(3)}${occult ? ", with a second dip it attributes to the planet itself passing behind the star" : flags.length ? `, flagged ${flags.join(" and ")}` : ""}.
      The model score ranks signals; it is not a probability, and neither verdict is a confirmation.</p>
    </section>
    <section>
      <h3>Folded curves</h3>
      <div class="minis">
        <figure><canvas id="m-fold"></canvas><figcaption><b>${m.n_transits} dips, folded</b>${ppm(m.depth_ppm)} mean depth</figcaption></figure>
        <figure><canvas id="m-oe"></canvas><figcaption><b>Odd against even</b>${Math.round(oe)} ± ${Math.round(oeErr)} ppm apart, ${((oe / m.depth_ppm) * 100).toFixed(1)}% of the dip</figcaption></figure>
        <figure><canvas id="m-sec"></canvas><figcaption><b>Elsewhere in orbit</b>${ppm(m.sec_depth_ppm)} at phase ${m.sec_phase.toFixed(2)}</figcaption></figure>
      </div>
      <div class="key"><span><i style="background:#f5f5f2"></i>binned Kepler flux</span><span><i style="background:#f6dcae"></i>odd dips</span><span><i style="background:#8b9097"></i>even dips</span></div>
      <p style="margin-top:12px">One year of long-cadence data (${m.n_points.toLocaleString("en")} points, quarters 2–5), folded on the catalogued period. A planet repeats identically; two eclipsing stars often alternate depths or dim a second time half an orbit later.</p>
    </section>
    <section>
      <h3>What moved the score</h3>
      ${Math.max(...ranked.map((k) => Math.abs(m.effect[k]))) < 0.02 ? "<p style=\"margin-bottom:8px\">No single measurement decides this one: each already sits where planet candidates do.</p>" : ""}
      ${ranked.slice(0, 4).map((k) => featureRow(k, ex)).join("")}
      <details class="more"><summary>All 13 measurements</summary>${ranked.slice(4).map((k) => featureRow(k, ex)).join("")}</details>
      <div class="key"><span><i style="background:#f6dcae"></i>typical planet candidates</span><span><i style="background:#7d8187"></i>typical false positives</span></div>
      <p style="margin-top:10px">Bands span the middle half of each class in training. The effect is the score change when that one measurement is swapped for a typical planet candidate's.</p>
    </section>
    <section>
      <h3>How far to trust it</h3>
      <p>Tested on <b>${t.stars.toLocaleString("en")} stars</b> it never trained on (${t.tces.toLocaleString("en")} signals: ${t.pc} planet candidates, ${t.fp.toLocaleString("en")} false positives).</p>
      <p><b>Precision ${(t.precision * 100).toFixed(0)}%</b>: of ${t.tp + t.fp_pred} signals it kept, ${t.tp} were candidates. <b>Recall ${(t.recall * 100).toFixed(0)}%</b>: it kept ${t.tp} of ${t.pc} and missed ${t.fn}.</p>
      <p>It sees brightness only. Of ${t.centroid_only.n} false positives NASA caught purely from the dip's position on the sky, it let ${t.centroid_only.n - t.centroid_only.rejected} through.
      Labels are the Robovetter's own verdicts, so it learns to imitate that vetting, not to confirm planets. Signals with periods over 40 days in the catalogue were left out of training.</p>
    </section>
    <section>
      <h3>Where this comes from</h3>
      <dl class="facts">
        <dt>Target</dt><dd>${ex.role === "impostor" ? "" : `${ex.name}${ex.alias ? `, also ${ex.alias}` : ""}: `}KIC ${ex.kic}${ex.star.kepmag ? `, Kepler magnitude ${ex.star.kepmag.toFixed(1)}` : ""}</dd>
        <dt>Signal</dt><dd>TCE ${ex.tce}, Kepler DR25</dd>
        <dt>This transit</dt><dd>Transit ${ex.event.n} counted from the catalogue epoch, ${day(ex.event.date_utc)}; predicted middle BKJD ${ex.event.tmid_bkjd.toFixed(4)} (BJD − 2454833)</dd>
        <dt>Timing</dt><dd>Period ${ex.catalog.period_d.toFixed(6)} d, epoch BKJD ${ex.catalog.epoch_bkjd.toFixed(5)}. Sliding the line under the dots puts this dip ${Math.abs(ex.event.offset_min).toFixed(1)} ± ${ex.event.offset_err_min.toFixed(1)} min ${ex.event.offset_min < 0 ? "earlier" : "later"} than predicted (formal error). The illustration follows the prediction.</dd>
        <dt>Dots</dt><dd>${ex.event.t_h.length} PDCSAP flux values, ${cad}, quality flag 0, divided by a straight line through the out-of-transit points. File ${ex.event.file}, data release ${ex.event.data_release}.</dd>
        <dt>Line</dt><dd>Median of ${ex.template.n_transits} transits from ${ex.template.n_files} files, same treatment, in ${ex.template.bin_min.toFixed(1)}-minute bins. Not a physical model.</dd>
        <dt>Sources</dt><dd>Light curves: MAST public bucket (stpubdata/kepler). Timing, geometry and verdicts: github.com/nasa/kepler-robovetter${ex.role === "impostor" ? "" : ". Name: literature identification of this KIC target, checked against the file's coordinates"}.</dd>
      </dl>
    </section>
    <section>
      <h3>What is drawn, not measured</h3>
      <p>${ex.role === "impostor" ? "The dashed outline is the body a planet model would need" : "Planet and star are to scale"}: radius ratio ${ex.catalog.ror.toFixed(4)}, impact parameter ${ex.catalog.impact.toFixed(2)} and a ${ex.catalog.duration_h.toFixed(2)}-hour crossing, all from the DR25 fit. The silhouette moves at constant speed along that chord.</p>
      <p>The star's granulation, colour${ex.star.teff ? ` (keyed to its catalogued ${ex.star.teff} K)` : ""}, limb darkening, glow and the planet's lit edge are illustration. “Disc covered” is geometry, not a measurement.${webgl ? "" : " This device is showing the simplified renderer: WebGL2 was unavailable."}</p>
    </section>
  </details>`;
  const cool = "rgba(245,245,242,0.85)";
  const charts = () => {   // canvases have no size until Technical details is open
    mini(root.querySelector("#m-fold")!, [{ s: m.fold, colour: cool }]);
    mini(root.querySelector("#m-oe")!, [{ s: m.odd, colour: "rgba(246,220,174,0.95)", r: 2.8 }, { s: m.even, colour: "rgba(120,125,132,1)", r: 1.4 }]);
    mini(root.querySelector("#m-sec")!, [{ s: m.secondary, colour: cool }]);
  };
  root.querySelector<HTMLDetailsElement>("details.tech")!.addEventListener("toggle", (e) => { if ((e.target as HTMLDetailsElement).open) charts(); });
}
