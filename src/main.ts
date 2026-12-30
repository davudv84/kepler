import "./style.css";
import { longDate, renderWhy } from "./evidence";
import { Plot } from "./plot";
import { Scene, starColours, type Panel } from "./scene";
import { INTRO, NEXT, SLUG, TITLE, dipPct, liveLine, plainTime, playRange, result } from "./story";
import { clock, contacts, coveredFraction, pct, planetX, stage, type Geometry } from "./transit";
import { examples, model, type Example } from "./types";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const PLAY_S = 11;                                   // seconds "Watch the crossing" takes
/** intro: the question. watch: the crossing, playing or dragged. result: what the model made of it. */
type Step = "intro" | "watch" | "result";

// ---- state -------------------------------------------------------------------------------------
let idx = 0, ex: Example = examples[0];
let geo: Geometry = { k: 0.1, b: 0, t14: 1 };
let step: Step = "intro", t = 0, playing = false, target: number | null = null;
let dirty = true, settle = 0, cam = NaN, placed = "", whyFor = "";
const plot = new Plot($<HTMLCanvasElement>("curve"));
const glassEls = [...document.querySelectorAll<HTMLElement>("[data-glass]")];   // the rail, the lens over the selected example, the phone picker
const why = $<HTMLDialogElement>("why"), about = $<HTMLDialogElement>("about");
let scene: Scene | null = null;
try {
  if (new URLSearchParams(location.search).get("gl") === "0") throw new Error("WebGL disabled by ?gl=0");
  scene = new Scene($<HTMLCanvasElement>("gl"));
} catch (e) {
  console.info("Parallax: simplified renderer —", (e as Error).message);
  document.documentElement.classList.add("no-gl");
}
// A lost GPU context drops to the simplified renderer instead of leaving a black screen.
$("gl").addEventListener("webglcontextlost", () => { scene = null; document.documentElement.classList.add("no-gl"); whyFor = ""; if (why.open) showWhy(); mark(); });

/** Opening view: the planet half-way across the star's edge, where the dip is just beginning. */
const bestView = () => { const c = contacts(geo); return c.t1 + 0.55 * ((c.grazing ? c.t1 / 2 : c.t2) - c.t1); };
const fromHash = () => Math.max(0, examples.findIndex((e) => SLUG[e.role] === location.hash.slice(1)));

function moveThumb() {
  const lab = document.querySelector<HTMLElement>("#seg input:checked")?.parentElement;
  if (lab) { $("thumb").style.setProperty("--y", `${lab.offsetTop}px`); $("thumb").style.setProperty("--h", `${lab.offsetHeight}px`); }
}

/** Show an example from its beginning. Everything that depends on the example alone is set here. */
function select(i: number, focus = false) {
  idx = (i + examples.length) % examples.length; ex = examples[idx];
  geo = { k: ex.catalog.ror, b: ex.catalog.impact, t14: ex.catalog.duration_h };
  plot.set(ex.event, ex.template, geo, ex.event.half_window_h, ex.event.cadence_min);
  t = bestView(); playing = false; target = null; cam = NaN;
  const ghost = ex.role === "impostor";
  $("count").textContent = `Example ${idx + 1} of ${examples.length}`; $("obj").textContent = ex.name;
  // .w shows on wide screens, .n on narrow ones
  $("when").innerHTML = `<span class="w">One crossing, </span>${longDate(ex.event.date_utc)}`;
  $("lg-obs").innerHTML = `<span class="w">Kepler’s measurements of this crossing, ${ex.event.cadence === "short" ? "1 min" : "30 min"} apart</span><span class="n">This crossing, measured</span>`;
  $("lg-fit").innerHTML = `<span class="w">Typical pattern across ${ex.template.n_transits} crossings</span><span class="n">Typical of ${ex.template.n_transits} crossings</span>`;
  $("stage-tag").textContent = ghost ? "Illustration" : "Illustration, drawn to scale";
  $("stage-note").hidden = !ghost; $("stage-note").textContent = "Dashed outline: the size a planet would need to be";
  $("r-cover-label").textContent = ghost ? "covered, if this were a planet" : "of the star’s face covered";
  $("stage").setAttribute("aria-label", ghost ? "Illustration: the star, with a dashed outline the size a planet would need to be" : "Illustration: the star, with the planet crossing in front of it");
  const p = $("plot"); p.setAttribute("aria-valuemin", (-ex.event.half_window_h).toFixed(2)); p.setAttribute("aria-valuemax", ex.event.half_window_h.toFixed(2));
  const radio = document.querySelector<HTMLInputElement>(`#seg input[value="${idx}"]`)!; radio.checked = true; if (focus) radio.focus();
  $<HTMLSelectElement>("picker").value = String(idx);
  $("live").dataset.stage = ""; $("readouts").hidden = false;
  setStep("intro"); mark();
}
/** Every change of example also changes the address, so links, Back and Forward all work. */
function go(i: number, focus = false) {
  select(i, focus);
  if (location.hash.slice(1) !== SLUG[ex.role]) location.hash = SLUG[ex.role];
}

function setStep(s: Step) {
  step = s; document.documentElement.dataset.step = s;
  const r = result(ex, model.threshold), done = s === "result";
  $("q").textContent = done ? "Could this be a planet?" : INTRO[ex.role].q;
  $("lead").textContent = done ? r.p : INTRO[ex.role].p;
  $("verdict").textContent = r.label; $("verdict").dataset.kind = r.candidate ? "yes" : "no"; $("reason").textContent = r.reason;
  $("verdict").hidden = $("reason").hidden = $("next-ex").hidden = $("why-btn").hidden = $("replay").hidden = !done;
  $("go").hidden = done; $("live").hidden = s === "intro";
  $("next-label").textContent = NEXT[ex.role];
  syncGo();
}
function syncGo() {
  $("go").classList.toggle("on", playing);
  $("go-label").textContent = playing ? "Pause" : step === "intro" ? INTRO[ex.role].go : "Continue";
}
function play(fromStart = false) {
  const [a, b] = playRange(geo, ex.event.half_window_h);
  if (fromStart || step !== "watch" || t < a || t >= b - 1e-6) t = a;
  playing = true; target = null; dirty = true;
  if (step !== "watch") setStep("watch"); else syncGo();
}
function pause() { if (playing) { playing = false; syncGo(); } }
/** Dragging and the keyboard move time directly. */
function scrub(v: number) {
  pause(); t = Math.max(-ex.event.half_window_h, Math.min(ex.event.half_window_h, v)); target = null; dirty = true;
  if (step === "intro") setStep("watch");
}
/** Once the visitor has taken the planet all the way off the star themselves, they have earned the result. */
const scrubbed = () => { if (step === "watch" && t >= contacts(geo).t4) setStep("result"); };
function reset() { pause(); setStep("intro"); if (reduced.matches) { t = bestView(); target = null; dirty = true; } else target = bestView(); settle = performance.now() + 1500; }

function showWhy() {
  if (!why.open) why.showModal();
  if (whyFor !== ex.id) { renderWhy($("why-body"), ex, !!scene); $("why-body").scrollTop = 0; whyFor = ex.id; }   // re-opening keeps your place
}
const openSheet = (name: string) => (name === "why" ? showWhy() : about.showModal());

// ---- framing: the crossing sits across the middle of the window, at any size ------------------------
function layout() {
  const s = $("stage").getBoundingClientRect(), x0 = s.left + s.width / 2, chordY = s.top + s.height / 2;
  // the star's top edge (or a grazing body's, if that pokes higher) stays inside the window; the star is never so big it reads as a wall
  const r = Math.max(40, Math.min((s.height / 2 - 22) / Math.max(1 - geo.b, geo.k), 0.72 * s.width));
  // pan just enough that the planet stays in the window for the whole of "Watch the crossing"; the leftover motion is the parallax
  const far = planetX(geo, playRange(geo, ex.event.half_window_h)[1]);
  const pan = Math.max(0, Math.min(0.85, 1 - (s.width / 2 - 26 - geo.k * r) / (far * r)));
  return { s, r, x0, pan, far, chordY, y: chordY + geo.b * r };
}
/** Hand the window and the star to CSS for the no-WebGL renderer. Returns true when anything moved. */
function place(L: ReturnType<typeof layout>, planet: { x: number; y: number; r: number }) {
  const vars: Record<string, number> = { ct: L.s.top, cl: L.s.left, cr: innerWidth - L.s.right, cb: innerHeight - L.s.bottom, wx: L.x0, wy: L.chordY, sx: cam, sy: L.y, sr: L.r, px: planet.x, py: planet.y, pr: planet.r };
  const key = Object.values(vars).map((v) => v.toFixed(1)).join();
  if (key === placed) return false;
  placed = key;
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(`--${k}`, `${v.toFixed(1)}px`);
  return true;
}

function readouts() {
  const s = plot.sample(t), st = stage(geo, t), cover = coveredFraction(geo, t), live = $("live");
  if (live.dataset.stage !== st) { live.dataset.stage = st; live.textContent = liveLine(ex.role, st, dipPct(ex)); }
  $("r-time").textContent = plainTime(t); $("r-time").dataset.clock = clock(t);
  $("r-flux").textContent = s ? `${pct(s.flux)} of normal` : "no data here"; $("r-flux").dataset.flux = s ? pct(s.flux) : "no data";
  $("r-cover").textContent = pct(cover, cover < 0.001 ? 4 : 3);
  const p = $("plot"); p.setAttribute("aria-valuenow", t.toFixed(3));
  p.setAttribute("aria-valuetext", `${plainTime(t)}. ${live.textContent} ${s ? `This measurement: ${pct(s.flux)} of normal brightness.` : "No measurement here."}`);
}

let last = performance.now();
function frame(now: number) {
  const real = (now - last) / 1000, dt = Math.min(0.05, real); last = now;
  if (playing) {
    const [a, b] = playRange(geo, ex.event.half_window_h);
    t += (Math.min(0.25, real) * (b - a)) / PLAY_S; dirty = true;   // wall-clock time, so a slow GPU drops frames instead of stretching the crossing
    if (t >= b) { t = b; playing = false; setStep("result"); }
  } else if (target !== null) { t += (target - t) * (1 - Math.exp(-dt * 8)); if (Math.abs(target - t) < 2e-3) { t = target; target = null; } dirty = true; }
  const L = layout(), px = planetX(geo, t);
  const camTo = L.x0 - L.pan * Math.max(-L.far, Math.min(L.far, px)) * L.r;   // the camera follows the crossing only; hours later the planet leaves the window and the star stays
  const moving = Number.isFinite(cam) && Math.abs(camTo - cam) > 0.05;
  cam = !Number.isFinite(cam) || reduced.matches ? camTo : cam + (camTo - cam) * (1 - Math.exp(-dt * 9));   // only the camera eases; the planet never lags the cursor
  const planet = { x: cam + px * L.r, y: L.chordY, r: geo.k * L.r, ghost: ex.role === "impostor" };
  const moved = place(L, planet), redraw = dirty;
  if (dirty) {   // cursor, handle and words move in the same frame as the planet
    plot.draw(t); readouts(); $("handle").style.transform = `translateX(${plot.x(t).toFixed(2)}px)`;
    dirty = false;
  }
  const at = [planet.x, planet.y, planet.r].map((v) => v.toFixed(1)).join();   // where the planet is drawn, for the e2e checks
  if ($("gl").dataset.planet !== at) $("gl").dataset.planet = at;
  if (scene) {
    if (!reduced.matches || redraw || moving || moved || now < settle) {
      const panels: Panel[] = glassEls.map((el) => {
        const b = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { x: b.left, y: b.top, w: b.width, h: b.height, r: parseFloat(cs.borderTopLeftRadius) || 0, tint: +el.dataset.glass!, alpha: +cs.opacity };
      });
      const sr = parseFloat(getComputedStyle($("stage")).borderTopLeftRadius) || 0;
      scene.render({ star: { x: cam, y: L.y, r: L.r }, planet, stage: { x: L.s.left, y: L.s.top, w: L.s.width, h: L.s.height, r: sr }, ...starColours(ex.star.teff), time: reduced.matches ? 40 : now / 1000, panels });
      if (!document.hidden && dt < 0.05) scene.pace(dt * 1000);
    }
  } else $("fallback").classList.toggle("ghost", planet.ghost);
  requestAnimationFrame(frame);
}

// ---- input -------------------------------------------------------------------------------------
const seg = $("seg"), picker = $<HTMLSelectElement>("picker");
examples.forEach((e, i) => {
  seg.insertAdjacentHTML("beforeend", `<label><input type="radio" name="example" value="${i}" aria-keyshortcuts="${i + 1}"><span><b>${TITLE[e.role]}</b><small>${e.name}</small></span></label>`);
  picker.add(new Option(`${TITLE[e.role]} · ${e.name}`, String(i)));
});
seg.addEventListener("change", (e) => go(+(e.target as HTMLInputElement).value));
picker.addEventListener("change", () => go(+picker.value));
addEventListener("hashchange", () => { if (fromHash() !== idx) select(fromHash()); });
$("home").addEventListener("click", (e) => { e.preventDefault(); go(0); scrollTo({ top: 0 }); });
$("prev").addEventListener("click", () => go(idx - 1));
$("next").addEventListener("click", () => go(idx + 1));
$("next-ex").addEventListener("click", () => { go(idx + 1); $("go").focus({ preventScroll: true }); scrollTo({ top: 0, behavior: reduced.matches ? "auto" : "smooth" }); });
$("go").addEventListener("click", () => (playing ? pause() : play()));
$("replay").addEventListener("click", () => { play(true); $("go").focus({ preventScroll: true }); });
$("reset").addEventListener("click", reset);
for (const b of document.querySelectorAll<HTMLElement>("[data-open]")) b.addEventListener("click", () => openSheet(b.dataset.open!));
for (const d of [why, about]) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });   // a click on the dimmed backdrop dismisses

const plotEl = $("plot");
// A finger that lands on the graph may be about to scroll the page: wait for a sideways move or a tap before taking it as a scrub.
let touchX: number | null = null;
plotEl.addEventListener("pointerdown", (e) => { plotEl.setPointerCapture(e.pointerId); if (e.pointerType === "touch") touchX = e.clientX; else scrub(plot.timeAt(e.clientX)); });
plotEl.addEventListener("pointermove", (e) => {
  if (!plotEl.hasPointerCapture(e.pointerId) || (touchX !== null && Math.abs(e.clientX - touchX) < 6)) return;
  touchX = null; scrub(plot.timeAt(e.clientX));
});
plotEl.addEventListener("pointerup", (e) => { if (touchX !== null) { touchX = null; scrub(plot.timeAt(e.clientX)); } scrubbed(); });
plotEl.addEventListener("pointercancel", () => { touchX = null; });   // the browser took the gesture as a scroll
plotEl.addEventListener("keydown", (e) => {
  const min = 1 / 60, by = e.shiftKey ? 10 * min : min, H = ex.event.half_window_h;
  const to = ({ ArrowLeft: t - by, ArrowDown: t - by, ArrowRight: t + by, ArrowUp: t + by, PageDown: t - 0.5, PageUp: t + 0.5, Home: -H, End: H } as Record<string, number>)[e.key];
  if (to === undefined) return;
  e.preventDefault(); scrub(to); scrubbed();
});
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target as HTMLElement, k = e.key.toLowerCase();
  if (why.open || about.open) { if (k === "e" && why.open) why.close(); return; }   // the sheet has the keyboard; Esc closes it natively
  if (el.tagName === "SELECT") return;
  if (e.key === " " && el.tagName !== "BUTTON" && el.tagName !== "SUMMARY" && el.tagName !== "A") { e.preventDefault(); if (playing) pause(); else if (step !== "result") play(); else play(true); }
  else if (k === "r") reset();
  else if (k === "e") showWhy();
  else if (k === "n") go(idx + 1);
  else if (k === "p") go(idx - 1);
  else if (/^[1-9]$/.test(k) && +k <= examples.length) go(+k - 1, true);
});
function mark() { dirty = true; settle = performance.now() + 600; cam = NaN; moveThumb(); }
addEventListener("resize", mark);
new ResizeObserver(mark).observe($("stage"));
new ResizeObserver(mark).observe($("plot"));
reduced.addEventListener("change", mark);
addEventListener("error", (e) => {
  if (document.querySelector(".fatal")) return;
  document.body.insertAdjacentHTML("beforeend", `<p class="fatal" role="alert">Something broke while drawing (${e.message}). Reload to try again.</p>`);
});

const t0 = model.train, t1 = model.test;
$("about-model").textContent = `A small gradient-boosted tree classifier, built with scikit-learn ${model.sklearn} and trained offline for this project. It learned from ${t0.tces.toLocaleString("en")} labelled Kepler signals around ${t0.stars.toLocaleString("en")} stars and was tested on ${t1.stars.toLocaleString("en")} other stars. It judges each signal from ${model.features.length} measurements of the brightness curve. The three stars shown here were kept out of its training.`;
select(fromHash());
document.fonts?.ready.then(mark);
requestAnimationFrame(frame);
