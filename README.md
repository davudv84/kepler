# Parallax

How do you spot a planet you can't see? Parallax answers that with real Kepler data: press
**Watch the crossing**, see a planet move across its star while the measured brightness dips, then
see what a small classifier makes of the signal. Three examples: a clear dip (HAT-P-7 b), a tiny
dip nearly lost in noise (Kepler-10 c) and a misleading dip that is really two stars (KIC 8801343).

![Parallax showing HAT-P-7 b crossing its star, above the measured brightness](screenshots/desktop-initial.png)

This is an independent project that uses public NASA Kepler data. It is not affiliated with or
endorsed by NASA. It classifies signals that NASA had already catalogued: it does not discover planets,
and a "planet candidate" here is not a confirmed planet.

## Run it

```bash
npm ci
npm run dev          # http://localhost:5173
npm run build        # type-check + production build -> dist/index.html (one self-contained file)
npm run preview      # serve the build at http://127.0.0.1:4173
npm test             # 26 unit + data-integrity tests
npm run shots        # headless-Chromium end-to-end check of the build; screenshots land in shots/ (SCALE=1 is faster)
```

`dist/index.html` has data, font and shaders inlined and makes no network calls; it also opens
straight from disk. On a Mac, after `npm run build`, double-click `start.command` to serve it at `http://localhost:8000` and
open Safari. Node 20+ for everything else.

**The first minute:** *Watch the crossing* → the result (*Could this be a planet?*) → *Try a harder
example*. *Why this result?* explains the decision in plain words; scores, cutoff, folded curves
and model metrics sit under *Technical details* inside it. Nothing needs Technical details to make sense.

Deep links: `#clear-dip`, `#tiny-dip`, `#misleading-dip`. The wordmark is the way home.

Keys: `Space` play/pause, `N`/`P` next/previous example, `1–3` pick one, `R` start over, `E` why,
`Esc` close. On the graph: `←/→` one minute (`Shift` ten), `PgUp/PgDn` half an hour, `Home/End`.
`?gl=0` forces the simplified renderer.

`npm run shots` needs Playwright and Chromium, which are not in `package.json`
(`npm i --no-save playwright && npx playwright install chromium`). It checks: the first interaction (watch → result), changing examples (rail, phone
picker, previous/next, deep links, Back), resetting, graph scrubbing in step with the silhouette,
the details sheet keeping example and position, About, the no-WebGL fallback, a lost GPU context,
reduced motion, no console errors and no network calls, plus a layout contract (no overlap or
clipping, 44 px targets, type sizes, planet inside the star window) at 12 window sizes.

## What is real and what is drawn

| | Source |
|---|---|
| Dots | One individual transit. Kepler PDCSAP flux at its measured timestamps (BKJD = BJD − 2454833), quality flag 0, divided by a straight line through that window's out-of-transit points. Never joined, never interpolated; gaps are marked. |
| Line | Median of every transit of that signal in the downloaded files, treated the same way and binned in time from the predicted mid-transit. A folded median, not a physical model. |
| Timing | Mid-transit = DR25 epoch + n × period. The fitted shift between this event and the line is reported under Technical details (HAT-P-7 b: 0.1 ± 0.1 min; Kepler-10 c: 9.1 ± 2.4 min early). |
| Silhouette | To scale and on the right chord: radius ratio, impact parameter and duration from the DR25 Data Validation fit. It moves at constant speed along the chord. A unit test checks that the illustrated limb crossing lands on the observed half-depth point. |
| Illustration | Granulation, star colour (keyed to catalogued Teff), limb darkening, glow, the planet's lit edge, and the dim out-of-focus copy of the scene that lights the page around the window. "Disc covered" is geometry, not a measurement. For the false positive the body is a dashed outline: it is what a planet model would need, not what is there. |

| Signal | Target | TCE | Shown event | Cadence |
|---|---|---|---|---|
| HAT-P-7 b (Kepler-2 b) | KIC 10666592 | 010666592-01 | 27 May 2009, `kplr010666592-2009166044711_slc.fits` | 58.8 s |
| Kepler-10 c | KIC 11904151 | 011904151-01 | 17 May 2010 | 58.8 s |
| KIC 8801343 (DR25 false positive, stellar-eclipse flag) | KIC 8801343 | 008801343-01 | 4 May 2010 | 29.4 min |

Planet names are literature identifications of the KIC targets; the script asserts the FITS
coordinates of the two named hosts. Nothing about the third target is claimed beyond its DR25 flags.

## Data sources

- **Light curves:** MAST's public Kepler bucket, `https://stpubdata.s3.amazonaws.com/kepler/public/lightcurves/`
  (Data Release 25 FITS files, same files as archive.stsci.edu).
- **Labels, ephemerides, fit geometry:** NASA's DR25 Robovetter repository,
  `github.com/nasa/kepler-robovetter` at commit `0266fad` (`kplr_dr25_obs_robovetter_input.tar.gz`,
  `kplr_dr25_obs_robovetter_output.txt`; Thompson et al. 2018, ApJS 235, 38). This was used instead of
  the NASA Exoplanet Archive API because the build environment could not reach it; it is the same DR25
  TCE table, so labels are *planet candidate / false positive*, not "confirmed".

## The classifier

- **Task:** given a catalogued signal (period, epoch, duration), is it a planet candidate or a false positive?
- **Inputs:** 13 numbers measured from one year of long-cadence PDCSAP flux (quarters 2–5): depth, signal-to-noise,
  odd–even difference, strongest dip and brightening elsewhere in the orbit, shape, asymmetry, duration
  against a Sun-like expectation, single-event share, dip-to-dip scatter, transit count, noise.
  The ephemeris is used only to fold. No disposition, score, flag, catalogue depth or MES is an input
  (asserted in `tests/data.test.ts`).
- **Data:** 5,000 randomly sampled stars with a TCE under 40 days → 4,736 usable stars, 7,300 signals.
- **Split:** by star, 75/25. Train 3,552 stars (1,010 PC / 4,468 FP). Model choice (gradient boosting over
  logistic regression) and the 0.56 cutoff were set by 5-fold grouped cross-validation on training stars only.
- **Imbalance:** balanced class weights.
- **Held-out test, 1,184 stars, 1,822 signals (319 PC / 1,503 FP):**
  precision **78%** (292 of 373 kept), recall **92%** (292 of 319), average precision 0.90.
- The three demo stars are excluded from both sets; their scores (0.76, 0.995, 0.41) come from the
  same code path as training.

### Limitations

- Labels are the Robovetter's verdicts. The model imitates that vetting; it confirms nothing, and its
  score is a ranking, not a probability (class weights distort calibration).
- It sees brightness only: of 69 test false positives flagged solely by a centroid offset it passed 36.
- It vets known signals; it does not search for new ones. Periods over 40 days were not trained on.
- Other signals on the same star are not masked.
- The feature code was revised once after a first run on 2,400 stars (systematic floors on the
  significance features, so that very bright targets are not penalised for ppm-level residuals), then
  everything was re-extracted and retrained. The test split was therefore looked at twice.
- The line through each example is a folded median, so it carries no limb-darkening or orbital fit.
- "Short cadence" examples use 8 files (HAT-P-7) or all 34 available (Kepler-10); the false positive only has long cadence.

## Reproduce the data and model

```bash
pip install -r pipeline/requirements.txt
python pipeline/selfcheck.py        # feature code on synthetic curves (test only)
python pipeline/build_features.py   # ~9 GB of FITS streamed from S3 (about 10 minutes on a fast link), nothing kept but data/features.csv (optional: it is committed)
python pipeline/train.py            # -> data/model.joblib, src/data/model.json
python pipeline/build_examples.py   # ~210 MB cached in .cache/ -> src/data/examples.json
```

`data/features.csv` is committed, so `train.py` runs in under a minute without downloading anything. On
30 December 2026 it was rerun on a second machine (macOS, Python 3.13, the versions in `requirements.txt`)
and reproduced `src/data/model.json` exactly. `data/model.joblib` is not committed: run `train.py` before
`build_examples.py`. Extracting the features and building the examples from the raw FITS files were not
rerun for this release.

## How it is built

Vite + TypeScript, no framework, no runtime dependencies.

- `src/story.ts`: every plain-language sentence and the rules behind them (labels, reasons, running
  commentary, play range). Pure functions, unit-tested in `tests/story.test.ts`.
- `src/main.ts`: one time value `t` drives everything. The story is a three-step state machine per
  example (question → watching → result). `layout()` frames the star inside its window so the planet
  stays visible for the whole played crossing at any window size.
- `src/scene.ts`: WebGL2. Pass 1 renders star and planet into a mip-mapped texture. Pass 2 shows it
  sharp inside the star window, lights the rest of the canvas with a dim, enlarged, out-of-focus copy,
  and draws the glass (navigation rail, the lens that slides over the selected example, the phone
  picker) by sampling that backdrop through a lens profile: refraction and slight dispersion in the
  rim only, a thin highlight on the star-facing rim, a tint that keeps labels legible.
- `src/plot.ts`: the light curve on a separate 2D canvas with linear axes, on the opaque working
  surface. Data and text are never behind glass and never refracted.
- `src/evidence.ts`: "Why this result?" (what the model saw → model decision vs NASA label →
  Technical details).
- `index.html`: markup, the transit mark and favicon (inline SVG), the About text. Details and About
  are native `<dialog>` elements.

Below 1100 px wide the rail collapses into a native picker, the page becomes one scrolling column
and details open as a bottom sheet. Without WebGL2, or after a lost context, the star falls back to
CSS gradients and the rail to a solid translucent panel. `prefers-reduced-motion` freezes the star's
surface and makes camera moves and resets immediate; playback itself still runs when asked for.

## Not verified

- Rendering was checked in headless Chromium with software GL only: frame rate and the automatic
  quality step-down on real GPUs, Safari and Firefox are untested.
- Touch was exercised through emulated taps, not on a device.

## Credits and licences

See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the data acknowledgements, the paper to cite
and the font licence. No licence has been chosen yet for the project's own code.
