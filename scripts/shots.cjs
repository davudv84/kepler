// End-to-end check in headless Chromium against the production build (dist/index.html, opened from disk).
// Walks the first minute as a visitor would, asserts the interaction contract and writes screenshots to shots/.
// Usage: npm run build && npm run shots        (SCALE=1 for a faster run with 1x screenshots)
const { chromium } = require("playwright");
const path = require("path"), fs = require("fs"), assert = require("assert");
const url = "file://" + path.resolve(__dirname, "../dist/index.html");
const out = path.resolve(__dirname, "../shots"); fs.mkdirSync(out, { recursive: true });
const scale = +(process.env.SCALE || 2);
const text = (page, id) => page.locator(`#${id}`).innerText();
const attr = (page, id, name) => page.locator(`#${id}`).getAttribute(name);
const state = (page) => page.evaluate(() => ({ step: document.documentElement.dataset.step, t: +document.getElementById("plot").getAttribute("aria-valuenow"), hash: location.hash,
  stage: document.getElementById("live").dataset.stage, clock: document.getElementById("r-time").dataset.clock, q: document.getElementById("q").innerText }));
const SLOW = { timeout: 180000 };   // software GL can be slow; these are upper bounds, not waits

(async () => {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-angle=swiftshader"] });
  const errors = [];
  const open = async (opts, tail = "") => {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("request", (r) => { if (!r.url().startsWith("file:") && !r.url().startsWith("data:")) errors.push("network call: " + r.url()); });
    await page.goto(url + tail); await page.waitForSelector("#readouts:not([hidden])"); await page.waitForTimeout(900);
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: path.join(out, name + ".png") });

  // Layout contract, checked at every size and example: the planet is inside the star window, nothing overlaps or is clipped,
  // every control is at least 44 px, and the type sits in the sizes the design calls for.
  // `planet` is false for results reached by jumping to the end of the data, where the planet is hours past the star.
  const composed = async (page, label, planet = !label.includes("result")) => {
    const g = await page.evaluate(() => {
      const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const [px, py, pr] = document.getElementById("gl").dataset.planet.split(",").map(Number);
      const vis = (e) => e.offsetParent !== null && !e.closest("dialog:not([open])");
      const story = document.getElementById("story");
      return { W: innerWidth, H: innerHeight, wide: innerWidth >= 1100, px, py, pr, stage: r("#stage"), story: r("#story"), graph: r(".graph"), surface: r("#surface"), plot: r("#plot"), q: r("#q"), go: r(".actions"),
        rail: r(".rail"), hintRight: document.querySelector(".hint").getBoundingClientRect().right, h1: parseFloat(getComputedStyle(document.getElementById("q")).fontSize), lead: parseFloat(getComputedStyle(document.getElementById("lead")).fontSize),
        overflowX: document.documentElement.scrollWidth - innerWidth, storyClip: story.scrollHeight - story.clientHeight,
        small: [...document.querySelectorAll("button, select, summary, #seg label, a.brand")].filter(vis).map((e) => [e.id || e.textContent.trim().slice(0, 20), e.getBoundingClientRect()]).filter(([, b]) => b.width < 43.5 || b.height < 43.5).map(([n]) => n),
        cut: [...document.querySelectorAll("#story h1, #story p, .graph-head span, .legend span, .readout span, .tag")].filter(vis).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 24)) };
    });
    const inside = (a, b) => a.l >= b.l - 0.5 && a.r <= b.r + 0.5 && a.t >= b.t - 0.5 && a.b <= b.b + 0.5, apart = (a, b) => a.r <= b.l + 0.5 || b.r <= a.l + 0.5 || a.b <= b.t + 0.5 || b.b <= a.t + 0.5;
    if (planet) assert.ok(g.px - g.pr >= g.stage.l && g.px + g.pr <= g.stage.r && g.py - g.pr >= g.stage.t && g.py + g.pr <= g.stage.b, label + ": planet inside the star window");
    for (const k of ["stage", "story", "graph"]) assert.ok(inside(g[k], g.surface), `${label}: ${k} inside the working surface`);
    assert.ok(apart(g.stage, g.story) && apart(g.stage, g.graph) && apart(g.story, g.graph), label + ": star, story and graph do not overlap");
    assert.ok(apart(g.q, g.go), label + ": the action sits under its explanation, not on it");
    assert.deepEqual(g.small, [], label + ": 44 px targets");
    assert.deepEqual(g.cut, [], label + ": no clipped text");
    assert.ok(g.hintRight <= g.graph.r + 0.5, label + ": the drag hint stays inside the graph");
    assert.ok(g.overflowX <= 0, label + ": no sideways scroll");
    if (g.wide) {
      assert.ok(apart(g.rail, g.surface) && g.rail.w > 180 && g.rail.w < 280, label + ": rail floats beside the surface");
      assert.ok(g.h1 >= 36 && g.h1 <= 52 && g.lead >= 16 && g.lead <= 18, `${label}: desktop type sizes (${g.h1}/${g.lead})`);
      assert.ok(g.storyClip <= 1, label + ": the story fits without scrolling");
    } else assert.ok(g.h1 >= 26 && g.h1 <= 34 && g.lead >= 16 && g.lead <= 18, `${label}: phone type sizes (${g.h1}/${g.lead})`);
    return g;
  };
  const toResult = async (page) => { await page.locator("#plot").focus(); await page.keyboard.press("End"); await page.waitForFunction(() => document.documentElement.dataset.step === "result"); await page.waitForTimeout(400); };

  // ---- 1. the first screen ---------------------------------------------------------------------
  let page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("no-gl")), false, "WebGL path active");
  assert.equal(await text(page, "q"), "How do you spot a planet you can’t see?");
  assert.equal(await text(page, "lead"), "When a planet crosses in front of a star, it blocks a little light. Watch the graph dip.");
  assert.equal((await text(page, "go")).trim(), "Watch the crossing");
  assert.equal(await text(page, "obj"), "HAT-P-7 b");
  assert.match(await text(page, "stage-tag"), /^Illustration/); assert.equal(await text(page, "graph-tag"), "Kepler telescope data");
  assert.deepEqual(await page.locator(".axis").allInnerTexts(), ["Star brightness", "Time"]);
  assert.match(await page.locator(".hint").innerText(), /Drag to rewind or fast-forward/);
  assert.equal(await page.locator(".credit").innerText(), "Made by Davud"); assert.ok(await page.locator(".credit").isVisible(), "credit on the first screen");
  assert.deepEqual(await page.locator("#seg b").allInnerTexts(), ["A clear dip", "A tiny dip", "A misleading dip"]);
  assert.deepEqual(await page.locator("#seg small").allInnerTexts(), ["HAT-P-7 b", "Kepler-10 c", "KIC 8801343"]);
  let s = await state(page);
  assert.deepEqual([s.step, s.stage, s.clock], ["intro", "ingress", "T−1:46:01"], "opens with the planet on the star's edge");
  assert.equal(await attr(page, "r-flux", "data-flux"), "99.699%"); assert.equal(await text(page, "r-cover"), "0.355%");
  assert.ok(await page.locator("#live").isHidden() && await page.locator("#verdict").isHidden(), "no result or commentary before the visitor acts");
  await composed(page, "desktop initial"); await shot(page, "desktop-initial");

  // ---- 2. the first interaction: watch the crossing --------------------------------------------------
  const at0 = await page.evaluate(() => [document.getElementById("gl").dataset.planet.split(",")[0], new DOMMatrix(getComputedStyle(document.getElementById("handle")).transform).m41].map(Number));
  await page.locator("#go").click();
  await page.waitForFunction(() => document.getElementById("live").dataset.stage === "full" && +document.getElementById("plot").getAttribute("aria-valuenow") > -0.6, null, SLOW);
  s = await state(page);
  assert.equal(s.step, "watch"); assert.equal((await text(page, "go")).trim(), "Pause");
  assert.equal(s.q, "How do you spot a planet you can’t see?", "the question stays while watching");
  assert.match(await text(page, "live"), /fully in front of the star, which is now about 0\.67% dimmer/);
  const at1 = await page.evaluate(() => [document.getElementById("gl").dataset.planet.split(",")[0], new DOMMatrix(getComputedStyle(document.getElementById("handle")).transform).m41].map(Number));
  assert.ok(at1[0] > at0[0] + 20 && at1[1] > at0[1] + 20, "silhouette and graph cursor moved together");
  await page.keyboard.press("Space"); assert.equal((await text(page, "go")).trim(), "Continue", "Space pauses");
  await composed(page, "desktop watching"); await shot(page, "desktop-watching");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.documentElement.dataset.step === "result", null, SLOW);
  assert.equal(await text(page, "q"), "Could this be a planet?");
  assert.equal(await text(page, "verdict"), "Planet candidate");
  assert.equal(await text(page, "lead"), "The dips repeat in a pattern that looks like a planet crossing the star. This test alone can’t confirm it.");
  assert.match(await text(page, "reason"), /came back 150 times in one year of data, and odd and even dips match to within 0\.9%/);
  assert.equal((await text(page, "next-ex")).trim(), "Try a harder example"); assert.ok(await page.locator("#why-btn").isVisible() && await page.locator("#replay").isVisible());
  await composed(page, "desktop result", true); await shot(page, "desktop-result");

  // ---- 3. "Why this result?" keeps your place ---------------------------------------------------------
  const before = await state(page);
  await page.locator("#why-btn").click(); await page.waitForTimeout(600);
  assert.ok(await page.locator("#why").evaluate((d) => d.open && d.matches(":modal")), "details open as a dismissible sheet");
  const body = await text(page, "why-body");
  assert.ok(body.indexOf("What the model saw") < body.indexOf("Two separate opinions") && body.indexOf("Two separate opinions") < body.indexOf("Technical details"), "plain words first, then the two opinions, then the numbers");
  assert.deepEqual(await page.locator(".opinions b").allInnerTexts(), ["Planet candidate", "Planet candidate"]);
  assert.equal(await page.locator("details.tech").evaluate((d) => d.open), false, "usable without Technical details");
  assert.ok(!(await page.locator(".score-big").isVisible()), "the score is not on the plain-language view");
  await shot(page, "desktop-details");
  await page.locator("details.tech > summary").click(); await page.waitForTimeout(400);
  assert.equal(await page.locator(".score-big").innerText(), "0.76");
  const tech = await page.locator("details.tech").innerText();
  for (const needle of ["A 0.76 score is not a 76% probability", "cutoff", "Precision 78%", "Recall 92%", "292 of 319", "Timing", "0.1 ± 0.1 min", "150 dips, folded", "It sees brightness only", "let 36 through"]) assert.ok(tech.includes(needle), "technical details keep: " + needle);
  assert.ok(await page.locator("#m-fold").evaluate((c) => c.width > 50 && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v > 0)), "folded curve drawn");
  await page.locator("details.tech > summary").evaluate((e) => e.scrollIntoView({ block: "start" })); await page.waitForTimeout(200); await shot(page, "desktop-technical");
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  assert.equal(await page.locator("#why").evaluate((d) => d.open), false);
  assert.deepEqual(await state(page), before, "closing details changes nothing");
  await page.keyboard.press("e"); await page.waitForTimeout(300);
  assert.ok(await page.locator("details.tech").evaluate((d) => d.open), "re-opening keeps Technical details as you left it");
  await page.mouse.click(1380, 450); await page.waitForTimeout(300);   // click the dimmed backdrop
  assert.equal(await page.locator("#why").evaluate((d) => d.open), false, "backdrop click dismisses");

  // ---- 4. replay, scrubbing, keyboard, reset ---------------------------------------------------------
  await page.locator("#replay").click(); await page.waitForTimeout(400);
  s = await state(page); assert.equal(s.step, "watch"); assert.ok(s.t < -2, "replay starts before the crossing");
  const box = await page.locator("#plot").boundingBox();
  const at = async (frac) => { await page.mouse.move(box.x + 52 + (box.width - 66) * frac, box.y + box.height / 2); await page.waitForTimeout(120); };
  await at(0.5); await page.mouse.down(); await at(0.5);
  const pxHours = (await attr(page, "plot", "aria-valuemax")) * 2 / (box.width - 66);   // the plot sits on a fractional pixel: "centre" is good to one pixel of time
  s = await state(page); assert.ok(Math.abs(s.t) <= pxHours && s.stage === "full" && s.step === "watch", "dragging to the centre is mid-crossing, and pauses playback");
  const mid = parseFloat(await attr(page, "r-flux", "data-flux")); assert.ok(mid < 99.8, "measured brightness dips at mid-crossing: " + mid);
  await page.waitForFunction(() => { const s = document.getElementById("stage").getBoundingClientRect(); return Math.abs(document.getElementById("gl").dataset.planet.split(",")[0] - (s.left + s.width / 2)) < 1.5; }, null, SLOW);
  const hm = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById("handle")).transform).m41);
  assert.ok(Math.abs(hm - (52 + (box.width - 66) * 0.5)) < 1, "scrub handle sits under the pointer");
  await at(0.04); s = await state(page); assert.equal(s.stage, "before"); assert.equal(await text(page, "r-cover"), "0.0000%");
  assert.ok(parseFloat(await attr(page, "r-flux", "data-flux")) > mid + 0.3, "brightness is back to normal out of the crossing");
  await at(0.97); await page.mouse.up(); await page.waitForTimeout(200);
  assert.equal((await state(page)).step, "result", "dragging past the end of the crossing also reaches the result");
  // Wait for the redraw instead of a fixed time: software GL can take longer than 100 ms per frame.
  const sliderAt = (hours, tol) => page.waitForFunction(([h, d]) => Math.abs(document.getElementById("plot").getAttribute("aria-valuenow") - h) < d, [hours, tol], { timeout: 20000 });
  await page.locator("#plot").focus(); await page.keyboard.press("Home"); await sliderAt(-(await attr(page, "plot", "aria-valuemax")), 0.006);   // valuemax is rounded to 0.01 h
  const h0 = (await state(page)).t; await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowRight");
  await sliderAt(h0 + 11 / 60, 0.1 / 60);   // arrow keys step 1 + 10 minutes
  await page.locator("#reset").click();
  await page.waitForFunction(() => document.getElementById("r-time").dataset.clock === "T−1:46:01", null, SLOW);
  s = await state(page); assert.deepEqual([s.step, s.q], ["intro", "How do you spot a planet you can’t see?"], "Start over returns to the question");
  assert.equal((await text(page, "go")).trim(), "Watch the crossing");

  // ---- 5. changing examples, deep links, previous / next, home --------------------------------------------
  const expectEx = async (n, q, slug, label) => { const s = await state(page); assert.deepEqual([await text(page, "count"), s.q, s.hash, s.step], [`Example ${n} of 3`, q, "#" + slug, "intro"], label); };
  await toResult(page); await page.locator("#next-ex").click(); await page.waitForTimeout(700);
  await expectEx(2, "What if the planet is tiny?", "tiny-dip", "Try a harder example opens the second example from its start");
  assert.equal(await text(page, "obj"), "Kepler-10 c"); await composed(page, "desktop tiny"); await shot(page, "desktop-tiny-initial");
  await toResult(page);
  assert.equal(await text(page, "verdict"), "Planet candidate"); assert.match(await text(page, "reason"), /only 0\.052% of the star’s light/);
  await composed(page, "desktop tiny result"); await shot(page, "desktop-tiny-result");
  await page.locator("#seg label").nth(2).click(); await page.waitForTimeout(700);
  await expectEx(3, "What if it isn’t a planet at all?", "misleading-dip", "the rail switches example");
  assert.match(await text(page, "stage-note"), /Dashed outline: the size a planet would need to be/); assert.match(await text(page, "lead"), /dashed outline shows how big a planet would have to be/);
  await composed(page, "desktop misleading"); await shot(page, "desktop-misleading-initial");
  await toResult(page);
  assert.equal(await text(page, "verdict"), "Probably not a planet");
  assert.match(await text(page, "lead"), /Two stars circling each other can fool this test/); assert.match(await text(page, "reason"), /second, smaller dip follows half an orbit later, about 8% as deep/);
  assert.equal((await text(page, "next-ex")).trim(), "Back to the first example");
  await composed(page, "desktop misleading result"); await shot(page, "desktop-misleading-result");
  await page.keyboard.press("e"); await page.waitForTimeout(500);
  assert.deepEqual(await page.locator(".opinions b").allInnerTexts(), ["Probably not a planet", "False positive"], "model decision and NASA label shown separately");
  assert.match(await text(page, "why-body"), /flags a stellar eclipse/); await shot(page, "desktop-misleading-details");
  await page.keyboard.press("Escape");
  await page.goBack(); await page.waitForTimeout(500); assert.equal(await text(page, "count"), "Example 2 of 3", "Back returns to the previous example");
  await page.keyboard.press("n"); await page.waitForTimeout(300); assert.equal(await text(page, "count"), "Example 3 of 3");
  await page.locator("#next").click(); await page.waitForTimeout(300); assert.equal(await text(page, "count"), "Example 1 of 3", "next wraps round");
  await page.locator("#prev").click(); await page.waitForTimeout(300); assert.equal(await text(page, "count"), "Example 3 of 3");
  await page.keyboard.press("2"); await page.waitForTimeout(300); await toResult(page);
  await page.locator("#home").click(); await page.waitForTimeout(500);
  await expectEx(1, "How do you spot a planet you can’t see?", "clear-dip", "the wordmark is the way home");
  assert.equal(await attr(page, "r-time", "data-clock"), "T−1:46:01");

  // ---- 6. About ----------------------------------------------------------------------------------------
  await page.locator(".credit").click(); await page.waitForTimeout(500);
  assert.ok(await page.locator("#about").evaluate((d) => d.open));
  const ab = await page.locator("#about").innerText();
  for (const needle of ["Made by Davud", "Kepler", "MAST", "scikit-learn", "5,478", "3,552", "1,184", "not a probability", "makes no network requests", "computed ahead of time"]) assert.ok(ab.includes(needle), "About mentions: " + needle);
  await shot(page, "desktop-about");
  await page.locator("#about form button").click(); assert.equal(await page.locator("#about").evaluate((d) => d.open), false);
  await page.close();

  // deep link straight to an example
  page = await open({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale }, "#misleading-dip");
  assert.equal(await text(page, "count"), "Example 3 of 3"); assert.equal(await text(page, "obj"), "KIC 8801343");
  await page.keyboard.press("1"); await page.waitForTimeout(600);
  await composed(page, "laptop initial"); await shot(page, "laptop-initial");
  await toResult(page); await composed(page, "laptop result"); await shot(page, "laptop-result");
  await page.locator("#why-btn").click(); await page.waitForTimeout(600); await shot(page, "laptop-details"); await page.keyboard.press("Escape");
  for (const key of ["2", "3"]) { await page.keyboard.press(key); await page.waitForTimeout(500); await composed(page, "laptop example " + key); await toResult(page); await composed(page, "laptop result " + key); }
  // other window shapes: every example, question and result
  for (const [w, h] of [[1920, 1080], [1200, 630], [1100, 700], [1366, 640], [1024, 768], [820, 1180], [844, 390], [360, 740], [320, 568]]) {
    await page.setViewportSize({ width: w, height: h });
    for (const key of ["1", "2", "3"]) { await page.keyboard.press(key); await page.waitForTimeout(450); await composed(page, `${w}x${h} example ${key}`); await toResult(page); await composed(page, `${w}x${h} result ${key}`); }
  }
  await page.close();

  // ---- 7. phone ------------------------------------------------------------------------------------------
  page = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, hasTouch: true, isMobile: true });
  let g = await composed(page, "phone initial");
  const fold = await page.evaluate(() => Object.fromEntries(["#stage", "#q", "#go", "#plot", ".credit"].map((sel) => [sel, document.querySelector(sel).getBoundingClientRect().bottom])));
  for (const [sel, bottom] of Object.entries(fold)) assert.ok(bottom <= 844, `phone: ${sel} is on the first screen (${Math.round(bottom)})`);
  assert.ok(await page.locator("#seg").isHidden() && await page.locator("#picker").isVisible(), "phone: the rail collapses into a picker");
  assert.deepEqual(await page.locator("#picker option").allInnerTexts(), ["A clear dip · HAT-P-7 b", "A tiny dip · Kepler-10 c", "A misleading dip · KIC 8801343"]);
  await shot(page, "phone-initial");
  const pb = await page.locator("#plot").boundingBox();
  // a vertical swipe that starts on the graph scrolls the page and must not move time
  const cdp = await page.context().newCDPSession(page), sx = Math.round(pb.x + pb.width * 0.7), sy = Math.round(pb.y + pb.height / 2);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy }] });
  for (const dy of [20, 60, 110]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx + 2, y: sy - dy }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(300);
  s = await state(page); assert.deepEqual([s.step, s.clock], ["intro", "T−1:46:01"], "phone: scrolling over the graph does not scrub");
  await page.evaluate(() => scrollTo(0, 0));
  // a sideways drag does
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy }] });
  for (const dx of [10, 30, 50]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx - dx, y: sy }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(300);
  s = await state(page); assert.equal(s.step, "watch", "phone: a sideways drag on the graph scrubs"); assert.notEqual(s.clock, "T−1:46:01");
  await page.locator("#reset").tap(); await page.waitForFunction(() => document.getElementById("r-time").dataset.clock === "T−1:46:01", null, SLOW);
  await page.touchscreen.tap(pb.x + 52 + (pb.width - 66) * 0.5, pb.y + pb.height / 2); await page.waitForTimeout(600);
  s = await state(page); assert.deepEqual([s.step, s.stage], ["watch", "full"], "phone: tap the graph to jump there");
  assert.ok(await page.locator("#live").isVisible()); await composed(page, "phone watching"); await shot(page, "phone-watching");
  assert.equal(await page.locator("#plot").evaluate((e) => getComputedStyle(e).touchAction), "pan-y", "phone: the graph takes sideways drags and leaves vertical scrolling alone");
  await page.locator("#go").tap(); await page.waitForFunction(() => document.documentElement.dataset.step === "result", null, SLOW);
  assert.equal(await text(page, "verdict"), "Planet candidate"); await composed(page, "phone result", true); await shot(page, "phone-result");
  const keep = await state(page);
  await page.locator("#why-btn").tap(); await page.waitForTimeout(600);
  const sheet = await page.locator("#why").boundingBox(); assert.ok(sheet.y > 60 && Math.abs(sheet.y + sheet.height - 844) < 1 && sheet.width === 390, "phone: details are a bottom sheet");
  await shot(page, "phone-details");
  await page.locator("#why form button").tap(); await page.waitForTimeout(300);
  assert.deepEqual(await state(page), keep, "phone: closing the sheet keeps example and position");
  await page.locator("#picker").selectOption("2"); await page.waitForTimeout(700);
  s = await state(page); assert.deepEqual([s.hash, s.step, s.q], ["#misleading-dip", "intro", "What if it isn’t a planet at all?"], "phone: the picker changes example");
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(300); await composed(page, "phone misleading"); await shot(page, "phone-misleading-initial");
  await page.locator("#picker").selectOption("1"); await page.waitForTimeout(700); await composed(page, "phone tiny"); await shot(page, "phone-tiny-initial");
  await page.locator(".credit").tap(); await page.waitForTimeout(500); assert.ok(await page.locator("#about").evaluate((d) => d.open)); await shot(page, "phone-about");
  await page.close();

  // ---- 8. error states: a lost GPU context falls back; an exception is reported, not swallowed ---------------
  page = await open({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1 });
  await page.evaluate(() => document.getElementById("gl").dispatchEvent(new Event("webglcontextlost")));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("no-gl")), true, "context loss -> simplified renderer");
  await page.evaluate(() => setTimeout(() => { throw new Error("boom"); }));
  await page.waitForSelector(".fatal");
  assert.match(await page.locator(".fatal").innerText(), /Reload to try again/);
  await page.close();

  // ---- 9. renderer fallback and reduced motion --------------------------------------------------------------
  page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, "?gl=0");
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("no-gl")), true);
  assert.equal((await state(page)).stage, "ingress"); await composed(page, "fallback"); await shot(page, "fallback");
  await page.locator("#go").click(); await page.waitForFunction(() => document.documentElement.dataset.step === "result", null, SLOW);
  assert.equal(await text(page, "verdict"), "Planet candidate", "the whole story works without WebGL");
  await page.keyboard.press("e"); await page.waitForTimeout(300); await page.locator("details.tech > summary").click();
  assert.match(await text(page, "why-body"), /simplified renderer/);
  await page.close();
  page = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  await page.locator("#plot").focus(); await page.keyboard.press("End"); await page.keyboard.press("r"); await page.waitForTimeout(200);
  s = await state(page); assert.deepEqual([s.step, s.clock], ["intro", "T−1:46:01"], "reduced motion: Start over is immediate");
  await page.close();

  await browser.close();
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes("boom")));
  assert.deepEqual(errors, [], "no console errors or network calls");
  console.log("e2e ok, screenshots in shots/");
})().catch((e) => { console.error(e); process.exit(1); });
