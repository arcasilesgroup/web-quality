// The web floor, proven from outside: a sound page and one page per defect, measured
// through the package's own interface in a real browser.
//
// Every page below is the sound page with exactly one edit, so a passing run proves the
// defect fires and that nothing else fired with it. A gate nobody has seen fail is a
// gate nobody knows works.
//
// The defect pages are measured without the accessibility pass because axe-core overlaps
// this package on purpose: its `color-contrast` and `target-size` rules see two of these
// defects as well, and a test that demanded one finding per page would be asserting
// against the standards rather than against this code. That pass has a defect page of its own.
//
// Not part of `bun test`: this drives a real browser, and that suite has to pass on a
// machine that has none. `bun run test:browser` runs it, and CI runs that.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { runFloor } from "../src/floor.ts";
import { openBrowser } from "../src/browser.ts";
import { collectLayout, type LayoutData } from "../src/collect.ts";
import { DESIGN_DEFECTS, DESIGN_NOTICE_BLOCK, designSoundPage } from "./design-fixtures.ts";
import { CHECKS, REFLOW_WIDTH, type CheckName, type Finding, type FloorResult } from "../src/types.ts";

// Bun gives a test or a hook 5 seconds. On a busy computer one page measurement, or closing
// one browser, takes longer than that, and the run then fails with every assertion green.
setDefaultTimeout(60_000);

const PACKAGE_ROOT = join(import.meta.dir, "..");
const CLI = join(PACKAGE_ROOT, "src", "cli.ts");
/** The command `npx` runs: the bundle, started by its own shebang, on the Node on PATH. */
const BUILT_CLI = join(PACKAGE_ROOT, "dist", "cli.js");
const WIDTHS = [390, 820];
const LAYOUT_CHECKS = CHECKS.filter((check) => check !== "axe" && check !== "design");

/**
 * A page that breaks no floor: readable ink on white, two like cards that start their
 * text on the same line, a target a finger can hit, no overlap, no shift, valid markup.
 * Cards wrap below 320px, so the reflow pass finds nothing at the WCAG width either.
 */
function soundPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web floor fixture</title>
<style>
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, sans-serif; color: #1a1a1a; background: #ffffff; }
  main { max-width: 880px; }
  .cards { display: flex; flex-wrap: wrap; gap: 16px; margin: 24px 0; }
  .card { flex: 1 1 120px; min-width: 0; padding: 12px; border: 1px solid #cccccc; background: #ffffff; }
  .actions { margin-top: 24px; }
  .cta { display: inline-block; padding: 12px 20px; border: 1px solid #1a1a1a; }
</style>
</head>
<body>
<main id="top">
  <h1>Reading the floor</h1>
  <p class="lead">A stylesheet is a claim. The painted pixel is the evidence.</p>
  <p>Read <a href="#top">the method</a> before the numbers.</p>
  <div class="cards">
    <article class="card"><h2>First</h2><p>One measurement.</p></article>
    <article class="card"><h2>Second</h2><p>Another measurement.</p></article>
  </div>
  <div class="actions"><a class="cta" href="#top">Read the method</a></div>
</main>
</body>
</html>
`;
}

/** The sound page with one defect seeded into it, and the pass that must catch it. */
const DEFECTS: Readonly<Record<string, { edit: (page: string) => string; check: CheckName }>> = {
  "misaligned.html": {
    // Same class list, different inset: the row starts reading on two different lines.
    edit: (page) => page.replace('<article class="card"><h2>Second', '<article class="card" style="padding-top: 24px"><h2>Second'),
    check: "alignment",
  },
  "target.html": {
    edit: (page) =>
      page.replace(
        '<div class="actions">',
        '<div class="actions"><a href="#top" style="display: inline-block; padding: 0; font-size: 10px">x</a>',
      ),
    check: "touch-target",
  },
  "stretched.html": {
    // An inline anchor whose ::after stretches over a 20px chip: the chip is the target.
    edit: (page) =>
      page
        .replace("</style>", '  .stretch::after { content: ""; position: absolute; top: 0; left: 0; }\n</style>')
        .replace(
          '<div class="actions">',
          '<div class="actions"><div style="position: relative; display: inline-block; width: 20px; height: 20px"><a class="stretch" href="#top">x</a></div>',
        ),
    check: "touch-target",
  },
  "crowded.html": {
    // Two undersized targets side by side: neither has a 24px circle to itself.
    edit: (page) =>
      page.replace(
        "</main>",
        '<div style="margin-top: 160px"><a href="#top" aria-label="One" style="display: inline-block; padding: 0; width: 20px; height: 20px"></a><a href="#top" aria-label="Two" style="display: inline-block; padding: 0; width: 20px; height: 20px"></a></div>\n</main>',
      ),
    check: "touch-target",
  },
  "svg-contrast.html": {
    // SVG glyphs paint with `fill`, and the ground is only the ground once they are hidden.
    edit: (page) =>
      page.replace(
        "</main>",
        '<svg width="240" height="48"><text x="0" y="32" font-size="16" fill="#8a8a8a">Faint axis</text></svg>\n</main>',
      ),
    check: "contrast",
  },
  "contrast.html": {
    edit: (page) => page.replace('<p class="lead">', '<p class="lead" style="color: #8a8a8a">'),
    check: "contrast",
  },
  "overlap.html": {
    edit: (page) =>
      page.replace(
        '<div class="actions">',
        '<div style="position: relative; height: 48px"><span style="position: absolute; top: 0; left: 0">Painted over</span><span style="position: absolute; top: 6px; left: 10px">printed under</span></div><div class="actions">',
      ),
    check: "overlap",
  },
  "anchor.html": {
    edit: (page) => page.replace('href="#top"', 'href="#nowhere"'),
    check: "links",
  },
  "link.html": {
    edit: (page) => page.replace('href="#top"', 'href="missing.html"'),
    check: "links",
  },
  "vitals.html": {
    edit: () => vitalsPage(),
    check: "vitals",
  },
};

/**
 * The sound page with a block inserted after load, so the load really shifts. The same task then
 * holds the main thread for `heldMs`, as a hydrating page does, so the shift is painted that much later.
 */
function vitalsPage(heldMs = 0): string {
  return soundPage().replace(
    "</main>",
    `<script>addEventListener("load", () => setTimeout(() => {
  document.body.insertAdjacentHTML("afterbegin", '<div style="height: 160px"></div>');
  const until = performance.now() + ${heldMs};
  while (performance.now() < until);
}, 40));</script>
</main>`,
  );
}

/**
 * The sound page with one run of text placed across the 900px band boundary the contrast
 * pass screenshots in. The crop has to be clamped to the capture, or the rows below it
 * read as black ground and readable text is reported as failing.
 */
function tallPage(): string {
  return soundPage().replace(
    "</main>",
    '<p style="position: absolute; top: 890px; left: 24px; margin: 0; background: #ffffff">Straddling the band</p>\n</main>',
  );
}

/**
 * The sound page with its two cards stacked in a column, one inset differently: a column is
 * not a row, so the alignment pass must say nothing about it.
 */
function stackedPage(): string {
  return soundPage().replace(
    /<div class="cards">[\s\S]*?<\/div>/,
    '<div style="display: block"><article class="card"><h2>First</h2><p>One measurement.</p></article><article class="card" style="padding-top: 24px"><h2>Second</h2><p>Another measurement.</p></article></div>',
  );
}

/**
 * The sound page with an unstyled checkbox — a size the user agent set — beside a label
 * sized as a proper target. Both boxes are pinned, so neither verdict depends on the
 * platform's text metrics: the checkbox is the one finding under test, and the label is
 * the neighbour whose box defeats the checkbox's 24px spacing exemption. A label left to
 * its own font width is reported instead of the checkbox as soon as the font renders it
 * narrow enough to lose its own spacing exemption.
 */
function checkboxPage(): string {
  return soundPage()
    .replace("</style>", "  input, select, textarea { font-size: 100%; padding: 0; margin: 0; }\n</style>")
    .replace(
      "</main>",
      '<div><input type="checkbox" id="agree"><label for="agree" style="display: inline-block; width: 120px; height: 24px; line-height: 24px; margin-left: 4px">I agree</label></div>\n</main>',
    );
}

/** The sound page with a sentence's link next to an undersized button: the link is exempt,
 *  and still the nearest target the button's 24px circle must clear. */
function linkNeighbourPage(): string {
  return soundPage().replace(
    "</main>",
    '<p style="margin: 0"><a href="#top">x</a> is the method</p><button type="button" style="display: block; margin-top: -8px; padding: 0; width: 20px; height: 20px; border: 0">x</button>\n</main>',
  );
}

/**
 * The sound page with six like cards wrapping into three rows at 390px, only the second
 * row's second card inset differently: only that row may be named.
 */
function wrappedGridPage(): string {
  return soundPage().replace(
    /<div class="cards">[\s\S]*?<\/div>/,
    `<div class="cards">
    <article class="card"><h2>One</h2><p>One measurement.</p></article>
    <article class="card"><h2>Two</h2><p>Two measurements.</p></article>
    <article class="card"><h2>Three</h2><p>Three measurements.</p></article>
    <article class="card" style="padding-top: 24px"><h2>Four</h2><p>Four measurements.</p></article>
    <article class="card"><h2>Five</h2><p>Five measurements.</p></article>
    <article class="card"><h2>Six</h2><p>Six measurements.</p></article>
  </div>`,
  );
}

/**
 * The sound page with a row of stat cards whose figures sit on one line, the first figure a
 * single glyph, as on a "7 years, 120 projects" strip. A one-character run is ink a reader
 * sees: skipping it makes its card start at the label below and reads as a ragged row.
 * `inset` pads one card's top, to prove a real misalignment still fires.
 */
function statsPage(figures: readonly string[], inset?: number): string {
  const cards = figures
    .map((figure, index) => {
      const style = index === inset ? ' style="padding-top: 28px"' : "";
      return `<div class="stat"${style}><span class="figure">${figure}</span><span class="label">Measured runs</span></div>`;
    })
    .join("");
  return soundPage()
    .replace(
      "</style>",
      `  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin: 24px 0; }
  .stat { padding: 12px; border: 1px solid #cccccc; }
  .figure { display: block; font-size: 40px; line-height: 1.2; }
  .label { display: block; }
</style>`,
    )
    .replace("</main>", `<div class="stats">${cards}</div>\n</main>`);
}

/**
 * A page that scrolls smoothly unless the floor turns it off first. Its own script appends a
 * low-contrast line the moment a scroll arrives while the root still scrolls smoothly, so a
 * page measured under an animation is reported instead of passing silently.
 */
function smoothPage(): string {
  return soundPage()
    .replace("</style>", "  html { scroll-behavior: smooth; }\n</style>")
    .replace(
      "</body>",
      `<script>
  const native = window.scrollTo.bind(window);
  window.scrollTo = (...args) => {
    if (getComputedStyle(document.documentElement).scrollBehavior !== "auto" && !document.getElementById("still-smooth")) {
      const marker = document.createElement("p");
      marker.id = "still-smooth";
      marker.style.cssText = "margin: 0; color: #dddddd";
      marker.textContent = "The page scrolls smoothly while its coordinates are read.";
      document.body.append(marker);
    }
    native(...args);
  };
</script>
</body>`,
    );
}

/**
 * The sound page whose text changes paint through a CSS transition: a link with a nested label,
 * one faint link, and a pinned dark bar above the second band. The transition is far longer than
 * any run, so a picture taken without finishing it holds half-painted text on every computer.
 */
function transitionPage(): string {
  return soundPage()
    .replace("</style>", "  a, a span, .bar { transition: all 30s; }\n</style>")
    .replace(
      "</main>",
      `<p><a href="#top"><span>Opening hours</span> and address</a></p>
  <p><a href="#top" style="color: #8a8a8a">Faint link</a></p>
  <div class="bar" style="position: fixed; top: 0; left: 0; right: 0; height: 60px; background: #111111"></div>
  <p style="position: absolute; top: 910px; left: 24px; margin: 0">Below the first screen</p>
</main>`,
    );
}

/** A page whose palette is known: white ground, dark ink, one brand colour. */
const TOKENS_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body { margin: 0; background: #ffffff; color: #1a1a1a; } .brand { color: #123456; }</style></head>
<body><p class="brand">Brand</p></body>
</html>`;

/** A real server over one route table, so a 4xx is decided by HTTP and not by a fixture. */
function serveSite(files: Readonly<Record<string, string>>): { url: string; stop: () => void } {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const body = files[new URL(request.url).pathname];
      if (body === undefined) return new Response("not found", { status: 404 });
      return new Response(body, { headers: { "content-type": "text/html" } });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}

const AXE_DEFECT = {
  name: "axe.html",
  edit: (page: string): string =>
    page.replace("</main>", '<img width="8" height="8" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">\n</main>'),
};

/** The pages measured against something other than every layout check. */
const OWN_CHECKS: Readonly<Record<string, readonly CheckName[]>> = { "sound.html": CHECKS, [AXE_DEFECT.name]: ["axe"] };

let root = "";
const measurements = new Map<string, Promise<FloorResult>>();

function target(name: string): { label: string; url: string } {
  return { label: name, url: pathToFileURL(join(root, name)).href };
}

/** A folder with one shared page in it: the command measures every page it finds, and `root` holds every test's. */
function folderWith(name: string): string {
  const folder = mkdtempSync(join(root, "one-page-"));
  copyFileSync(join(root, name), join(folder, name));
  return folder;
}

/** The command as a reader runs it, in its own process, so its exit code and its pipes are real. */
function cliIn(directory: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: directory, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/**
 * A page several tests read, measured once, by the first test that asks for it. Measured together
 * in one hook, the pages share one time limit, and a run filtered to other tests still waits for all of them.
 */
function measured(name: string): Promise<FloorResult> {
  const started = measurements.get(name);
  if (started !== undefined) return started;
  const measurement = runFloor({ targets: [target(name)], widths: WIDTHS, checks: OWN_CHECKS[name] ?? LAYOUT_CHECKS });
  measurements.set(name, measurement);
  return measurement;
}

async function findingsOn(name: string): Promise<readonly Finding[]> {
  return (await measured(name)).findings;
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "web-floor-fixture-"));
  writeFileSync(join(root, "sound.html"), soundPage());
  for (const [name, defect] of Object.entries(DEFECTS)) writeFileSync(join(root, name), defect.edit(soundPage()));
  writeFileSync(join(root, AXE_DEFECT.name), AXE_DEFECT.edit(soundPage()));
  writeFileSync(join(root, "design-sound.html"), designSoundPage());
  for (const [name, defect] of Object.entries(DESIGN_DEFECTS)) {
    writeFileSync(join(root, name), designSoundPage().replace("</main>", `${defect.block}\n</main>`));
  }
  writeFileSync(join(root, "design-notice.html"), designNoticePage());
});

afterAll(() => {
  if (root !== "") rmSync(root, { recursive: true, force: true });
});

describe("a page that breaks nothing", () => {
  test("is measured at every width, at the reflow width, and reports no finding", async () => {
    const sound = await measured("sound.html");
    // The three measurements are the proof that the run happened: two widths plus the
    // reflow pass, which has its own width whatever `--widths` asked for.
    expect(sound.pages.map((page) => page.width)).toEqual([...WIDTHS, 320]);
    expect(sound.findings).toEqual([]);
  });

  test("records where its text was painted, so a later run can prove nothing moved", async () => {
    const anchors = (await measured("sound.html")).pages[0]?.measurements.anchors ?? [];
    expect(anchors.length).toBeGreaterThan(4);
    expect(anchors.every((anchor) => anchor.key.includes("|") && Number.isFinite(anchor.x))).toBe(true);
  });
});

describe("each defect fires, and nothing else fires with it", () => {
  for (const [name, { check }] of Object.entries(DEFECTS)) {
    test(`${name} reports ${check} and nothing else`, async () => {
      const findings = await findingsOn(name);
      expect(findings.length).toBeGreaterThan(0);
      expect([...new Set(findings.map((finding) => finding.check))]).toEqual([check]);
    });
  }
});

describe("a page measured across a band boundary", () => {
  test("the crop is clamped to the capture, so readable text is not read against black", async () => {
    writeFileSync(join(root, "tall.html"), tallPage());
    const result = await runFloor({ targets: [target("tall.html")], widths: [390], checks: ["contrast", "links"] });
    expect(result.findings).toEqual([]);
  }, 180_000);
});

describe("the row guard", () => {
  test("a stacked pair with different insets is a column, and is not reported", async () => {
    writeFileSync(join(root, "stacked.html"), stackedPage());
    const result = await runFloor({ targets: [target("stacked.html")], widths: [390], checks: ["alignment"] });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("a wrapped grid reports only the ragged row, and names it", async () => {
    writeFileSync(join(root, "wrapped.html"), wrappedGridPage());
    const result = await runFloor({ targets: [target("wrapped.html")], widths: [390], checks: ["alignment"] });
    const findings = result.findings.filter((finding) => finding.check === "alignment");
    expect(findings.length).toBe(1);
    expect(findings[0]?.message).toContain("nth-of-type(4)");
    expect(findings[0]?.message).toMatch(/starts its first line 12px lower than/);
  }, 60_000);

  test("a stat row whose first figure is a single glyph is aligned, and is not reported", async () => {
    writeFileSync(join(root, "stats-7.html"), statsPage(["7", "120", "42"]));
    writeFileSync(join(root, "stats-5.html"), statsPage(["5", "12", "3"]));
    const result = await runFloor({
      targets: [target("stats-7.html"), target("stats-5.html")],
      widths: [820],
      checks: ["alignment"],
    });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("a stat row with one card inset is still reported, single-glyph figure or not", async () => {
    writeFileSync(join(root, "stats-inset.html"), statsPage(["7", "120", "42"], 0));
    writeFileSync(join(root, "stats-inset-wide.html"), statsPage(["7", "120", "42"], 1));
    const result = await runFloor({
      targets: [target("stats-inset.html"), target("stats-inset-wide.html")],
      widths: [820],
      checks: ["alignment"],
    });
    const findings = result.findings.filter((finding) => finding.check === "alignment");
    expect(findings.map((finding) => finding.page).sort()).toEqual(["stats-inset-wide.html", "stats-inset.html"]);
    expect(findings.find((finding) => finding.page === "stats-inset.html")?.message).toContain("div.stat:nth-of-type(1) starts");
    expect(findings.find((finding) => finding.page === "stats-inset-wide.html")?.message).toContain("div.stat:nth-of-type(2) starts");
    expect(findings.every((finding) => /starts its first line 16px lower than/.test(finding.message))).toBe(true);
  }, 60_000);

  test("the reflow report carries the layout shift the page really produced", async () => {
    writeFileSync(join(root, "shift.html"), vitalsPage());
    const result = await runFloor({ targets: [target("shift.html")], widths: [390], checks: ["reflow"] });
    const reflow = result.pages.find((page) => page.width === REFLOW_WIDTH);
    expect(reflow?.measurements.layoutShift).toBeGreaterThan(0);
  }, 60_000);

  // src/vitals.ts promises the same shift on a loaded machine as on an idle one, and a reading
  // taken before the browser paints the shift says 0.
  test("a shift the page has made but not yet painted is still reported", async () => {
    writeFileSync(join(root, "shift-held.html"), vitalsPage(400));
    const result = await runFloor({ targets: [target("shift-held.html")], widths: [390], checks: ["vitals"] });
    expect(result.findings.map((finding) => finding.check)).toEqual(["vitals"]);
  });
});

describe("a page that scrolls smoothly", () => {
  test("is scrolled instantly, so a band is captured where its coordinates were read", async () => {
    writeFileSync(join(root, "smooth.html"), smoothPage());
    const result = await runFloor({ targets: [target("smooth.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 180_000);
});

// The bug: the picture was taken while a transition still painted the text the pass had hidden,
// so readable links failed, and how many differed from run to run.
describe("a page whose text and pinned bar have a CSS transition", () => {
  test("is measured once they are fully hidden, and only the faint link is reported", async () => {
    writeFileSync(join(root, "transition.html"), transitionPage());
    const result = await runFloor({ targets: [target("transition.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message)).toEqual([expect.stringContaining('"Faint link"')]);
  });
});

describe("same-origin links", () => {
  test("a link that answers 4xx is reported with the status the server gave", async () => {
    const site = serveSite({ "/": soundPage().replace("</main>", '<p><a href="/missing">Gone</a></p>\n</main>') });
    try {
      const result = await runFloor({ targets: [{ label: "/", url: `${site.url}/` }], widths: [390], checks: ["links"] });
      expect(result.findings.map((finding) => finding.message).join("\n")).toContain("answered HTTP 404");
    } finally {
      site.stop();
    }
  }, 60_000);

  test("a link that answers 200 is not reported, and another origin is never fetched", async () => {
    const site = serveSite({
      "/": soundPage().replace("</main>", '<p><a href="/about">About</a> <a href="https://example.com/">Away</a></p>\n</main>'),
      "/about": soundPage(),
    });
    try {
      const result = await runFloor({ targets: [{ label: "/", url: `${site.url}/` }], widths: [390], checks: ["links"] });
      expect(result.findings).toEqual([]);
    } finally {
      site.stop();
    }
  }, 60_000);

  test("a link shared by several widths of a page is probed once in a run", async () => {
    const probes: string[] = [];
    const page = soundPage().replace("</main>", '<p><a href="/about">About</a> <a href="/pricing">Pricing</a></p>\n</main>');
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        probes.push(`${request.method} ${path}`);
        if (path === "/" || path === "/about" || path === "/pricing") {
          return new Response(page, { headers: { "content-type": "text/html" } });
        }
        return new Response("not found", { status: 404 });
      },
    });
    try {
      const result = await runFloor({
        targets: [{ label: "/", url: `http://127.0.0.1:${server.port}/` }],
        widths: [390, 820],
        checks: ["links"],
      });
      expect(result.findings).toEqual([]);
      const heads = probes.filter((probe) => probe.startsWith("HEAD "));
      expect(heads.filter((probe) => probe === "HEAD /about")).toHaveLength(1);
      expect(heads.filter((probe) => probe === "HEAD /pricing")).toHaveLength(1);
    } finally {
      await server.stop(true);
    }
  }, 60_000);

  test("same-origin links are probed in parallel rather than one at a time", async () => {
    let inFlight = 0;
    let mostInFlight = 0;
    const page = soundPage().replace(
      "</main>",
      '<p><a href="/one">One</a> <a href="/two">Two</a> <a href="/three">Three</a> <a href="/four">Four</a></p>\n</main>',
    );
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        if (request.method === "HEAD" && path !== "/") {
          inFlight += 1;
          mostInFlight = Math.max(mostInFlight, inFlight);
          return new Promise<Response>((resolve) => {
            setTimeout(() => {
              inFlight -= 1;
              resolve(new Response(null, { status: 200 }));
            }, 100);
          });
        }
        return new Response(page, { headers: { "content-type": "text/html" } });
      },
    });
    try {
      const result = await runFloor({
        targets: [{ label: "/", url: `http://127.0.0.1:${server.port}/` }],
        widths: [390],
        checks: ["links"],
      });
      expect(result.findings).toEqual([]);
      expect(mostInFlight).toBeGreaterThan(1);
    } finally {
      await server.stop(true);
    }
  }, 60_000);
});

describe("links a hidden wrapper still renders", () => {
  const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; white-space: nowrap; }
</style>
</head>
<body>
  <main id="top"><p>Read <a href="#top">the method</a>.</p></main>
  <span class="sr-only"><a href="#sr-missing">Skip</a></span>
  <div style="opacity: 0"><a href="#faded-missing">Faded</a></div>
</body>
</html>`;

  test("a broken fragment inside an sr-only or opacity:0 wrapper is still reported", async () => {
    writeFileSync(join(root, "hidden-links.html"), PAGE);
    const result = await runFloor({ targets: [target("hidden-links.html")], widths: [390], checks: ["links"] });
    const messages = result.findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain('links to "#sr-missing"');
    expect(messages).toContain('links to "#faded-missing"');
    expect(messages).not.toContain('"#top"');
  }, 60_000);
});

describe("the optional DTCG token check", () => {
  test("runs only when a tokens file is configured, and names the colour it does not define", async () => {
    writeFileSync(join(root, "tokens.html"), TOKENS_PAGE);
    const off = await runFloor({ targets: [target("tokens.html")], widths: [390], checks: ["tokens"] });
    expect(off.findings).toEqual([]);
    const on = await runFloor({ targets: [target("tokens.html")], widths: [390], checks: ["tokens"], tokens: ["#ffffff", "#1a1a1a"] });
    const messages = on.findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain("#123456");
    expect(messages).not.toContain("#ffffff");
  }, 60_000);

  test("a token list that covers the page reports nothing", async () => {
    writeFileSync(join(root, "tokens.html"), TOKENS_PAGE);
    const covered = await runFloor({
      targets: [target("tokens.html")],
      widths: [390],
      checks: ["tokens"],
      tokens: ["#ffffff", "#1a1a1a", "#123456"],
    });
    expect(covered.findings).toEqual([]);
  }, 60_000);
});

describe("colours the page paints truthfully", () => {
  const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #272727; font: 16px/1.5 system-ui, sans-serif; }
  .hair { border: 1px solid rgba(39, 39, 39, 0.16); color: rgba(39, 39, 39, 0.16); }
  .wash { background: rgba(245, 245, 245, 0.18); }
  .mix { color: color-mix(in srgb, #f5f5f5 5%, transparent); background: color-mix(in srgb, #f5f5f5 8%, transparent); }
</style>
</head>
<body>
  <p class="hair">Hairline border and ink</p>
  <p class="wash">Wash ground</p>
  <p class="mix">Mixed ink</p>
  <div aria-hidden="true"><span style="color: #272727">Decorative duplicate</span></div>
  <!--DRIFT-->
</body>
</html>`;

  test("translucent derivations of tokens are not reported", async () => {
    writeFileSync(join(root, "translucent-tokens.html"), PAGE);
    const result = await runFloor({
      targets: [target("translucent-tokens.html")],
      widths: [390],
      checks: ["tokens"],
      tokens: ["#ffffff", "#272727", "#f5f5f5"],
    });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("an opaque colour outside the tokens is still named, and no neighbour hex is invented", async () => {
    writeFileSync(join(root, "translucent-drift.html"), PAGE.replace("<!--DRIFT-->", '<p style="color: #123456">Drift</p>'));
    const result = await runFloor({
      targets: [target("translucent-drift.html")],
      widths: [390],
      checks: ["tokens"],
      tokens: ["#ffffff", "#272727", "#f5f5f5"],
    });
    expect(result.findings.map((finding) => finding.message)).toEqual([
      "#123456 is painted on the page and is not in the tokens file",
    ]);
  }, 60_000);

  test("a colour painted inside an aria-hidden layer is still named", async () => {
    writeFileSync(
      join(root, "aria-hidden-decor.html"),
      PAGE.replace("<!--DRIFT-->", '<div aria-hidden="true"><span style="background: #123456">Decor</span></div>'),
    );
    const result = await runFloor({
      targets: [target("aria-hidden-decor.html")],
      widths: [390],
      checks: ["tokens"],
      tokens: ["#ffffff", "#272727", "#f5f5f5"],
    });
    expect(result.findings.map((finding) => finding.message)).toEqual([
      "#123456 is painted on the page and is not in the tokens file",
    ]);
  }, 60_000);
});

describe("text that is not painted", () => {
  const MASKED_TABS = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #272727; font: 14px/1.5 system-ui, sans-serif; }
  .shell { position: relative; width: 300px; border: 1px solid #cccccc; background: #e9e9e9; padding: 4px; }
  .tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .tabs button { width: 100%; min-height: 44px; border: 0; background: transparent; color: #272727; }
  .overlay { position: absolute; inset: 4px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); background: #e9e9e9; z-index: 2; pointer-events: none; }
  .overlay span { display: grid; place-items: center; color: #f5f5f5; font-weight: 700; }
</style>
</head>
<body>
  <div class="shell">
    <div class="tabs" role="tablist" aria-label="Divisions">
      <button type="button" role="tab" aria-selected="true">Events</button>
      <button type="button" role="tab">Tech</button>
      <button type="button" role="tab">Community</button>
    </div>
    <div class="overlay" aria-hidden="true"><span>Events</span><span>Tech</span><span>Community</span></div>
  </div>
</body>
</html>`;

  const HIDDEN_DUPLICATES = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .stage { position: relative; height: 48px; }
  .stage > span, .stage > div { position: absolute; top: 0; left: 0; }
  .sr-only { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .clipped { width: 1px; height: 1px; overflow: hidden; white-space: nowrap; }
  .faded { opacity: 0; }
</style>
</head>
<body>
  <div class="stage">
    <span>Visible label</span>
    <span class="sr-only"><span>Screen reader duplicate</span></span>
    <div class="clipped"><span>Clipped duplicate</span></div>
    <div class="faded"><span>Faded duplicate</span></div>
  </div>
</body>
</html>`;

  test("a masked aria-hidden duplicate layer produces no overlap or contrast finding", async () => {
    writeFileSync(join(root, "masked-tabs.html"), MASKED_TABS);
    const result = await runFloor({
      targets: [target("masked-tabs.html")],
      widths: [390],
      checks: ["overlap", "contrast"],
    });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("sr-only, fully clipped and opacity:0 descendants are not painted text", async () => {
    writeFileSync(join(root, "hidden-duplicates.html"), HIDDEN_DUPLICATES);
    const result = await runFloor({
      targets: [target("hidden-duplicates.html")],
      widths: [390],
      checks: ["overlap", "contrast"],
    });
    expect(result.findings).toEqual([]);
  }, 120_000);
});

describe("text a reader cannot see, and tight lines whose glyphs do not touch", () => {
  // A closed details answer sits in a zero-height `::details-content` box, so its laid-out
  // lines overlap the summaries below it although the reader never sees them. The open
  // answer keeps its low-contrast ink so the test proves closed answers are skipped while
  // visible answers are still measured.
  const FAQ = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .faq details { border-bottom: 1px solid #cccccc; }
  .faq summary { cursor: pointer; padding: 24px 0; font-size: 20px; font-weight: 600; list-style: none; }
  .faq details::details-content { block-size: 0; overflow: clip; }
  .faq details[open]::details-content { block-size: auto; }
  .faq p { margin: 0; padding: 0 0 26px; color: #f4f4f4; }
</style>
</head>
<body>
<div class="faq">
  <details><summary>Does the team work remotely?</summary><p>Yes, across every time zone all year long.</p></details>
  <details><summary>How long does a project take?</summary><p>Most projects ship within a fortnight after the kickoff.</p></details>
  <details open><summary>Where is the studio?</summary><p>Open answer that must still be measured.</p></details>
</div>
</body>
</html>`;

  // A display heading with a line height under 1: consecutive lines advance less than the
  // font box, so their line rectangles overlap while the glyphs they paint stay apart.
  const headline = (lineHeight: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .headline { width: 240px; margin: 0; font: 700 64px/${lineHeight} system-ui, sans-serif; }
  .split { display: inline; }
  .word { display: inline-block; white-space: nowrap; vertical-align: top; }
</style>
</head>
<body>
<h1 class="headline"><span class="split"><span class="word">Build</span> <span class="word">fast</span> <span class="word">Work</span> <span class="word">well</span></span></h1>
</body>
</html>`;

  // A descender near the end of one tight line and an accented capital starting the next
  // meet as whole-line font bands, but the g and the Ú do not share horizontal space.
  const descenderHeadline = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .headline { width: 360px; margin: 0; font: 700 64px/0.98 system-ui, sans-serif; }
  .split { display: inline; }
  .word { display: inline-block; white-space: nowrap; vertical-align: top; }
</style>
</head>
<body>
<h1 class="headline"><span class="split"><span class="word">Tecnología</span> <span class="word">Últimos</span></span></h1>
</body>
</html>`;

  // A label set sideways or rotated has its font metrics running along the long side of
  // the range rectangle; trimming those metrics would drop ink at its ends.
  const overprintedLabel = (sideways: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .stage { position: relative; width: 320px; height: 240px; }
  .heading { position: absolute; left: 16px; top: 132px; margin: 0; font: 700 28px/1.2 system-ui, sans-serif; white-space: nowrap; }
  .label { position: absolute; left: 160px; top: 40px; ${sideways} font: 700 20px/1 system-ui, sans-serif; letter-spacing: 2px; white-space: nowrap; }
</style>
</head>
<body>
<div class="stage"><h1 class="heading">Ship faster today</h1><span class="label">VERIFIED</span></div>
</body>
</html>`;

  // One wrapped text node spans several lines; its second line is the one the label covers.
  const WRAPPED_OVERLAP = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .stage { position: relative; width: 220px; height: 180px; }
  .copy { width: 180px; margin: 0; font: 700 32px/1.2 system-ui, sans-serif; }
  .tag { position: absolute; left: 0; top: 80px; font: 700 16px/1 system-ui, sans-serif; white-space: nowrap; }
</style>
</head>
<body>
<div class="stage"><p class="copy">Alpha beta gamma delta</p><span class="tag">Floating label</span></div>
</body>
</html>`;

  // Two undersized links side by side inside a closed answer: touch targets still read the
  // layout a closed details keeps, even though text runs skip its hidden answer.
  const CLOSED_TARGETS = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .menu details::details-content { block-size: 0; overflow: clip; }
  .menu details[open]::details-content { block-size: auto; }
  .menu a { display: inline-block; width: 20px; height: 20px; }
</style>
</head>
<body>
<div class="menu">
  <details><summary>More</summary><div style="padding: 12px"><a href="#top" aria-label="One"></a><a href="#top" aria-label="Two"></a></div></details>
</div>
</body>
</html>`;

  test("a closed details answer is not painted, so its text is not measured for overlap or contrast", async () => {
    writeFileSync(join(root, "closed-details.html"), FAQ);
    const result = await runFloor({
      targets: [target("closed-details.html")],
      widths: [390],
      checks: ["overlap", "contrast"],
    });
    expect(result.findings.map((finding) => finding.check)).toEqual(["contrast"]);
    expect(result.findings[0]?.message).toContain("Open answer that must");
  }, 120_000);

  test("tight headline lines whose glyphs do not touch produce no overlap", async () => {
    writeFileSync(join(root, "tight-headline.html"), headline("0.9"));
    const result = await runFloor({
      targets: [target("tight-headline.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a tight headline whose glyphs really touch is still reported", async () => {
    writeFileSync(join(root, "touching-headline.html"), headline("0.5"));
    const result = await runFloor({
      targets: [target("touching-headline.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "overlap")).toBe(true);
  }, 120_000);

  test("two controls whose labels really overlap are still reported", async () => {
    const page = soundPage().replace(
      "</main>",
      '<div style="position: relative; height: 72px"><button type="button" style="position: absolute; top: 0; left: 0; padding: 12px 20px; border: 1px solid #1a1a1a; background: #ffffff; color: #1a1a1a; font: inherit">Save changes</button><button type="button" style="position: absolute; top: 4px; left: 10px; padding: 12px 20px; border: 1px solid #1a1a1a; background: #ffffff; color: #1a1a1a; font: inherit">Open settings</button></div>\n</main>',
    );
    writeFileSync(join(root, "overlapping-controls.html"), page);
    const result = await runFloor({
      targets: [target("overlapping-controls.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "overlap")).toBe(true);
    // A single 16px letter is under 20px wide; the shared line width spans most of both buttons.
    const shared = /\((\d+)×(\d+)px shared\)/.exec(result.findings[0]?.message ?? "");
    expect(shared).not.toBeNull();
    expect(Number(shared?.[1])).toBeGreaterThan(20);
  }, 120_000);

  test("a descender above an accented capital on tight lines produces no overlap when the glyphs do not touch", async () => {
    writeFileSync(join(root, "descender-headline.html"), descenderHeadline);
    const result = await runFloor({
      targets: [target("descender-headline.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a vertical label overprinted at its end is still reported as overlap", async () => {
    writeFileSync(join(root, "vertical-overprint.html"), overprintedLabel("writing-mode: vertical-rl;"));
    const result = await runFloor({
      targets: [target("vertical-overprint.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "overlap")).toBe(true);
  }, 120_000);

  test("a rotated label overprinted at its end is still reported as overlap", async () => {
    writeFileSync(join(root, "rotated-overprint.html"), overprintedLabel("transform: rotate(90deg); transform-origin: top left;"));
    const result = await runFloor({
      targets: [target("rotated-overprint.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "overlap")).toBe(true);
  }, 120_000);

  test("a wrapped paragraph's overlapping line is still reported", async () => {
    writeFileSync(join(root, "wrapped-overlap.html"), WRAPPED_OVERLAP);
    const result = await runFloor({
      targets: [target("wrapped-overlap.html")],
      widths: [390],
      checks: ["overlap"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "overlap")).toBe(true);
  }, 120_000);

  test("a small target inside a closed details answer is still measured", async () => {
    writeFileSync(join(root, "closed-targets.html"), CLOSED_TARGETS);
    const result = await runFloor({
      targets: [target("closed-targets.html")],
      widths: [390],
      checks: ["touch-target"],
    });
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((finding) => finding.check === "touch-target")).toBe(true);
  }, 120_000);
});

describe("cold and warm browsers measure the same page the same way", () => {
  test("a slow lazy image that shifts the layout is waited for before sampling", async () => {
    const bands = Array.from(
      { length: 12 },
      (_, index) => `<p style="margin: 0; height: 900px; padding-top: 20px">Band ${index} readable text on white paper.</p>`,
    ).join("");
    const pageFor = (delay: number): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  img { display: block; width: 300px; }
  .block { height: 700px; background: #111111; }
</style>
</head>
<body>
  ${bands}
  <img loading="lazy" src="/slow.png?delay=${delay}" alt="photo">
  <p style="margin: 40px 0 0">A readable sentence on white paper.</p>
  <div class="block"></div>
  <p>Footer sentence on white paper.</p>
</body>
</html>`;
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/page") {
          return new Response(pageFor(Number(url.searchParams.get("delay") ?? 0)), {
            headers: { "content-type": "text/html" },
          });
        }
        if (url.pathname === "/slow.png") {
          const delay = Number(url.searchParams.get("delay") ?? 0);
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
          return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="500"><rect width="600" height="500" fill="#111111"/></svg>',
            { headers: { "content-type": "image/svg+xml" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      const cold = await runFloor({
        targets: [{ label: "/cold", url: `${base}/page?delay=600` }],
        widths: [390],
        checks: ["contrast", "overlap"],
      });
      const warm = await runFloor({
        targets: [{ label: "/warm", url: `${base}/page?delay=0` }],
        widths: [390],
        checks: ["contrast", "overlap"],
      });
      expect(cold.findings).toEqual([]);
      expect(warm.findings).toEqual(cold.findings);
    } finally {
      server.stop(true);
    }
  }, 180_000);

  test("a late lazy image shifts after the load's layout shift was already read", async () => {
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/page") {
          return new Response(
            `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  img { display: block; max-width: 100%; height: auto; }
</style>
</head>
<body>
  <img loading="lazy" src="/slow.svg" alt="hero">
  <p>Readable text that moves when the image arrives.</p>
</body>
</html>`,
            { headers: { "content-type": "text/html" } },
          );
        }
        if (url.pathname === "/slow.svg") {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="500"><rect width="600" height="500" fill="#111111"/></svg>',
            { headers: { "content-type": "image/svg+xml" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      const result = await runFloor({
        targets: [{ label: "/late-image", url: `${base}/page` }],
        widths: [390],
        checks: ["vitals"],
      });
      expect(result.findings).toEqual([]);
    } finally {
      server.stop(true);
    }
  }, 120_000);

  test("background art is waited for once before sampling, not on every settle", async () => {
    let backgroundRequests = 0;
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/page") {
          return new Response(
            `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .art { display: none; background-image: url(/bg.svg); }
</style>
</head>
<body><p>Readable text on white paper.</p><div class="art"></div></body>
</html>`,
            { headers: { "content-type": "text/html" } },
          );
        }
        if (url.pathname === "/bg.svg") {
          backgroundRequests += 1;
          return new Response("missing", { status: 404 });
        }
        return new Response("not found", { status: 404 });
      },
    });
    const base = `http://127.0.0.1:${server.port}`;
    try {
      await runFloor({
        targets: [{ label: "/background", url: `${base}/page` }],
        widths: [390],
        checks: ["contrast"],
      });
      expect(backgroundRequests).toBe(1);
    } finally {
      server.stop(true);
    }
  }, 120_000);
});

describe("the targets WCAG 2.5.8 exempts", () => {
  test("an inline-block link in a sentence is exempt", async () => {
    writeFileSync(
      join(root, "sentence.html"),
      soundPage().replace(
        "</main>",
        '<p>Read <a href="#top" style="display: inline-block; line-height: 1; padding: 2px 4px">the method</a> before the numbers.</p>\n</main>',
      ),
    );
    const result = await runFloor({ targets: [target("sentence.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("a native control under 24px is a warning to confirm, not an error", async () => {
    writeFileSync(join(root, "checkbox.html"), checkboxPage());
    const result = await runFloor({ targets: [target("checkbox.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings.length).toBe(1);
    expect(result.findings[0]?.severity).toBe("warning");
    expect(result.findings[0]?.message).toContain(
      "native control under 24px: confirm the browser default is unstyled or enlarge it",
    );
  }, 60_000);

  test("an exempt target still blocks its neighbour's spacing exemption", async () => {
    writeFileSync(join(root, "neighbour.html"), linkNeighbourPage());
    const result = await runFloor({ targets: [target("neighbour.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("measures 20×20px");
  }, 60_000);

  test("an undersized target with room for its 24px circle is exempt", async () => {
    writeFileSync(
      join(root, "spacing.html"),
      soundPage().replace(
        "</main>",
        '<div style="margin-top: 160px"><button type="button" aria-label="Open" style="padding: 0; width: 20px; height: 20px; border: 0"></button></div>\n</main>',
      ),
    );
    const result = await runFloor({ targets: [target("spacing.html")], widths: [390], checks: ["touch-target"] });
    expect(result.findings).toEqual([]);
  }, 60_000);
});

describe("SVG text", () => {
  test("is measured from its fill, and its glyphs are hidden from the ground", async () => {
    writeFileSync(
      join(root, "svg-sound.html"),
      soundPage().replace("</main>", '<svg width="240" height="48"><text x="0" y="32" font-size="16" fill="#111111">Acme</text></svg>\n</main>'),
    );
    const result = await runFloor({ targets: [target("svg-sound.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 60_000);
});

describe("what each finding says", () => {
  test("misalignment names both containers and the gap between them", async () => {
    const [finding] = await findingsOn("misaligned.html");
    expect(finding?.message).toMatch(/starts its first line 12px lower than/);
    expect(finding?.message).toContain("siblings in");
    expect(finding?.width).toBe(WIDTHS[0]);
  });

  test("a touch target names the box it got and the floor it missed", async () => {
    const [finding] = await findingsOn("target.html");
    expect(finding?.message).toMatch(/measures \d+(\.\d)?×\d+(\.\d)?px; the floor is 24×24px/);
  });

  test("a stretched link is measured as the chip it covers, not as the words in the sentence", async () => {
    const [finding] = await findingsOn("stretched.html");
    expect(finding?.message).toMatch(/measures 20×20px/);
  });

  test("SVG text names its fill as the ink and the page as the ground", async () => {
    const [finding] = await findingsOn("svg-contrast.html");
    expect(finding?.message).toContain("#8a8a8a");
    expect(finding?.message).toContain("on #ffffff");
  });

  test("two undersized targets with no room between them are both reported", async () => {
    const findings = (await findingsOn("crowded.html")).filter((finding) => finding.check === "touch-target");
    expect(findings.length).toBe(2 * WIDTHS.length);
  });

  test("contrast reports the measured ratio, both colours and the floor", async () => {
    const [finding] = await findingsOn("contrast.html");
    expect(finding?.message).toMatch(/measures \d+\.\d\d:1/);
    expect(finding?.message).toContain("on #ffffff");
    expect(finding?.message).toContain("the floor is 4.5:1");
    const measured = Number(/(\d+\.\d\d):1/.exec(finding?.message ?? "")?.[1] ?? "99");
    expect(measured).toBeLessThan(4.5);
  });

  test("overlap quotes both runs and the pixels they share", async () => {
    const [finding] = await findingsOn("overlap.html");
    expect(finding?.message).toContain("Painted over");
    expect(finding?.message).toContain("printed under");
    expect(finding?.message).toMatch(/\(\d+×\d+px shared\)/);
  });

  test("layout shift reports the number during load", async () => {
    const [finding] = await findingsOn("vitals.html");
    expect(finding?.message).toMatch(/cumulative layout shift is \d+\.\d+ during load; the floor is 0/);
  });

  test("a broken anchor names the link and says no element carries it", async () => {
    const [finding] = await findingsOn("anchor.html");
    expect(finding?.message).toContain('links to "#nowhere"');
    expect(finding?.message).toContain("no element on this page carries that anchor");
  });

  test("a link to a file that is not there names the link and the target", async () => {
    const [finding] = await findingsOn("link.html");
    expect(finding?.message).toContain('links to "missing.html"');
    expect(finding?.message).toContain("which is not a file on disk");
  });

  test("every accessibility finding names the rule and the node", async () => {
    const findings = await findingsOn(AXE_DEFECT.name);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((finding) => finding.message.startsWith("image-alt on img"))).toBe(true);
  });
});

/** A page with one unbreakable word per inline span and nothing else, so a run is one line. */
function runPage(count: number): string {
  const runs = Array.from({ length: count }, (_, index) => `<span>L${index}</span>`).join(" ");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Runs</title></head>
<body><main><p>${runs}</p></main></body>
</html>`;
}

/** A page whose runs are hidden at and above `hiddenAbove`, so only the narrowest pass reaches
 *  the ceiling. */
function narrowRunPage(count: number, hiddenAbove: number): string {
  const runs = Array.from({ length: count }, (_, index) => `<span class="narrow">L${index}</span>`).join(" ");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Narrow runs</title><style>@media (min-width: ${hiddenAbove}px) { .narrow { display: none } }</style></head>
<body><main><p>${runs}</p></main></body>
</html>`;
}

describe("the collector's ceiling on stored text runs", () => {
  test("says how many runs it did not store, and none when the page fits", async () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "runs.html"), runPage(20));
      const browser = await openBrowser();
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 900 } });
        const page = await context.newPage();
        await page.goto(pathToFileURL(join(one, "runs.html")).href);
        const capped = await page.evaluate(collectLayout, { colours: false, maxTextRuns: 5 });
        const roomy = await page.evaluate(collectLayout, { colours: false, maxTextRuns: 20 });
        await context.close();
        expect({ stored: capped.runs.length, unmeasured: capped.unmeasuredRuns }).toEqual({ stored: 5, unmeasured: 15 });
        expect({ stored: roomy.runs.length, unmeasured: roomy.unmeasuredRuns }).toEqual({ stored: 20, unmeasured: 0 });
      } finally {
        await browser.close();
      }
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("fails the passes that read the capped runs, and only when one of them was selected", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "many-runs.html"), runPage(4100));
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const links = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390");
      expect({ status: links.status, report: links.stdout.includes("coverage") }).toEqual({ status: 0, report: false });
      const contrast = cliIn(one, "--dir", ".", "--checks", "contrast", "--widths", "390");
      expect(contrast.status).toBe(1);
      expect(contrast.stdout).toContain(
        "many-runs.html @390px · the collector measured 4000 runs of text and left 100 unmeasured, so contrast measured part of this page",
      );
      expect(contrast.stdout).not.toContain("few-runs.html @390px · the collector");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);
});

describe("the command line", () => {
  function cli(...args: string[]): { status: number | null; stdout: string; stderr: string } {
    return cliIn(process.cwd(), ...args);
  }

  /** The same command without blocking this process: a fixture server here has to answer. */
  async function cliAsync(directory: string, ...args: string[]): Promise<{ status: number; stdout: string; stderr: string }> {
    const child = Bun.spawn([process.execPath, CLI, ...args], { cwd: directory, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, status] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { status, stdout, stderr };
  }

  test("a page that breaks a floor exits 1 and prints the finding", () => {
    const run = cli("--dir", folderWith("contrast.html"), "--checks", "contrast", "--widths", "390");
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("FAIL contrast.html @390px");
    expect(run.stderr).toContain("Fix the page; there is no waiver.");
  }, 180_000);

  test("a page that breaks nothing exits 0", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-sound-"));
    try {
      writeFileSync(join(one, "sound.html"), soundPage());
      const run = cli("--dir", one, "--widths", "390");
      expect(run.stdout).toContain("web-quality: 2 page measurement(s), 0 problems.");
      expect(run.status).toBe(0);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("--dir serves a built SPA: absolute assets, ES modules and fetch reach the page", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-spa-"));
    try {
      mkdirSync(join(one, "assets"), { recursive: true });
      writeFileSync(join(one, "data.json"), JSON.stringify({ headline: "Fetched headline" }));
      writeFileSync(
        join(one, "assets", "app.css"),
        "body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }\n.lead { color: #a8a8a8; }\n",
      );
      writeFileSync(
        join(one, "assets", "app.js"),
        `if (window.location.pathname === "/") {
  const response = await fetch("/data.json");
  const data = await response.json();
  const main = document.querySelector("main");
  const title = document.createElement("h1");
  title.textContent = data.headline;
  main.append(title);
  main.insertAdjacentHTML("beforeend", '<p class="lead">Module content</p><a href="/missing.html">Gone</a>');
}
`,
      );
      writeFileSync(
        join(one, "index.html"),
        `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Built SPA</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body><main id="top"><p>Loading</p></main><script type="module" src="/assets/app.js"></script></body>
</html>`,
      );
      const report = join(one, "report.json");
      const run = cliIn(one, "--dir", ".", "--checks", "links", "contrast", "--widths", "390", "--json", report);
      expect(run.status, run.stderr).toBe(1);
      expect(run.stdout).toContain('"Module content"');
      expect(run.stdout).toContain('links to "/missing.html", which answered HTTP 404');
      const written = JSON.parse(readFileSync(report, "utf8")) as {
        pages: { page: string; measurements: { anchors: { key: string }[] } }[];
      };
      expect(written.pages.map((page) => page.page)).toEqual(["/"]);
      const anchors = written.pages.flatMap((page) => page.measurements.anchors.map((anchor) => anchor.key));
      expect(anchors.some((key) => key.includes("Fetched headline"))).toBe(true);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("--dir labels an index.html by its directory route and other pages by their path", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-routes-"));
    try {
      mkdirSync(join(one, "docs"), { recursive: true });
      writeFileSync(join(one, "index.html"), soundPage());
      writeFileSync(join(one, "docs", "index.html"), soundPage());
      writeFileSync(join(one, "about.html"), soundPage());
      const report = join(one, "report.json");
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", report);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   about.html @390px");
      expect(run.stdout).toContain("ok   /docs/ @390px");
      expect(run.stdout).toContain("ok   / @390px");
      const written = JSON.parse(readFileSync(report, "utf8")) as { pages: { page: string }[] };
      expect(written.pages.map((page) => page.page)).toEqual(["about.html", "/docs/", "/"]);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("--tokens reads a DTCG file and reports a colour it does not define", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1], hex: "#ffffff" } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("#123456");
      expect(run.stdout).not.toContain("#ffffff");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--tokens refuses a colour space it cannot read, by name", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1] } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
            brand: { $type: "color", $value: { colorSpace: "display-p3", components: [0.07, 0.2, 0.34] } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("display-p3");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--tokens takes the hex a token gives, whatever colour space it names", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-tokens-"));
    try {
      writeFileSync(join(one, "page.html"), TOKENS_PAGE);
      writeFileSync(
        join(one, "tokens.json"),
        JSON.stringify({
          color: {
            white: { $type: "color", $value: { colorSpace: "srgb", components: [1, 1, 1] } },
            ink: { $type: "color", $value: { colorSpace: "srgb", components: [0.1019607843, 0.1019607843, 0.1019607843] } },
            brand: { $type: "color", $value: { colorSpace: "display-p3", components: [0.07, 0.2, 0.34], hex: "#123456" } },
          },
        }),
      );
      const run = cli("--dir", one, "--checks", "tokens", "--widths", "390", "--tokens", join(one, "tokens.json"));
      expect(run.status, run.stderr).toBe(0);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("an explicit target still reads the config, so a broken one is refused", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "page.html"), soundPage());
      writeFileSync(join(one, "web-floor.config.ts"), 'throw new Error("the config is broken");\n');
      const run = cliIn(one, "--dir", ".", "--widths", "390", "--checks", "links");
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("the config is broken");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("a --base run still picks up the config's routes and storage state", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const cookie = request.headers.get("cookie") ?? "";
        if (new URL(request.url).pathname === "/app" && !cookie.includes("session=ok")) {
          return new Response("unauthorized", { status: 401 });
        }
        return new Response(soundPage(), { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: "http://127.0.0.1:1/", routes: ["/app"], storageState: "state.json" }),
      );
      const run = await cliAsync(one, "--base", `http://127.0.0.1:${server.port}/`, "--widths", "390", "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   /app @390px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("the summary counts every measurement it printed, including the reflow one at 320", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-count-"));
    try {
      writeFileSync(join(one, "sound.html"), soundPage());
      const run = cli("--dir", one, "--widths", "320", "390", "--checks", "links", "reflow");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("web-quality: 3 page measurement(s), 0 problems.");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("web-floor.config.json supplies the base URL and the routes when no target is given", async () => {
    const site = serveSite({ "/": soundPage() });
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: `${site.url}/`, routes: ["/"], widths: [820] }));
      const run = await cliAsync(one, "--widths", "390", "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   / @390px");
      expect(run.stdout).not.toContain("@820px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      site.stop();
    }
  }, 60_000);

  test("web-floor.config.json supplies the viewport list when --widths does not", async () => {
    const site = serveSite({ "/": soundPage() });
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: `${site.url}/`, routes: ["/"], widths: [390] }));
      const run = await cliAsync(one, "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("ok   / @390px");
      expect(run.stdout).not.toContain("@820px");
    } finally {
      rmSync(one, { recursive: true, force: true });
      site.stop();
    }
  }, 60_000);

  test("a config whose widths are not positive integers is refused, naming the value and the file", () => {
    for (const widths of [[390, -1], "wide"]) {
      const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
      try {
        writeFileSync(join(one, "page.html"), soundPage());
        writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"], widths }));
        const run = cliIn(one, "--checks", "links");
        expect(run.status).toBe(2);
        expect(run.stderr).toContain("web-floor.config.json");
        expect(run.stderr).toContain(JSON.stringify(Array.isArray(widths) ? widths[1] : widths));
      } finally {
        rmSync(one, { recursive: true, force: true });
      }
    }
  }, 60_000);

  test("a route behind a cookie is measured with the config's storage state, and not without it", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const cookie = request.headers.get("cookie") ?? "";
        if (new URL(request.url).pathname === "/app" && !cookie.includes("session=ok")) {
          return new Response("unauthorized", { status: 401 });
        }
        return new Response(soundPage(), { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      const base = `http://127.0.0.1:${server.port}`;
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `${base}/`, routes: ["/app"], widths: [390], storageState: "state.json" }),
      );
      const authed = await cliAsync(one, "--checks", "links");
      expect(authed.status, authed.stderr).toBe(0);
      expect(authed.stdout).toContain("ok   /app @390px");

      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `${base}/`, routes: ["/app"], widths: [390] }),
      );
      const anonymous = await cliAsync(one, "--checks", "links");
      expect(anonymous.status).toBe(2);
      expect(anonymous.stderr).toContain("401");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("link probes are anonymous, and a protected 401 counts as existing", async () => {
    const probes: { path: string; cookie: string }[] = [];
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><main id="top"><h1>App</h1><a href="/logout">Sign out</a><a href="/private">Private</a></main></body></html>`;
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        const cookie = request.headers.get("cookie") ?? "";
        probes.push({ path: url.pathname, cookie });
        if (url.pathname === "/app" && !cookie.includes("session=ok")) return new Response("unauthorized", { status: 401 });
        if (url.pathname === "/private") return new Response("unauthorized", { status: 401 });
        return new Response(page, { headers: { "content-type": "text/html" } });
      },
    });
    const one = mkdtempSync(join(tmpdir(), "web-floor-auth-"));
    try {
      writeFileSync(
        join(one, "state.json"),
        JSON.stringify({ cookies: [{ name: "session", value: "ok", domain: "127.0.0.1", path: "/" }], origins: [] }),
      );
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: `http://127.0.0.1:${server.port}/`, routes: ["/app"], widths: [390], storageState: "state.json" }),
      );
      const run = await cliAsync(one, "--checks", "links");
      expect(run.status, run.stderr).toBe(0);
      const logout = probes.filter((probe) => probe.path === "/logout");
      expect(logout.length).toBeGreaterThan(0);
      expect(logout.every((probe) => !probe.cookie.includes("session=ok"))).toBe(true);
      expect(probes.find((probe) => probe.path === "/app")?.cookie).toContain("session=ok");
    } finally {
      rmSync(one, { recursive: true, force: true });
      await server.stop(true);
    }
  }, 60_000);

  test("a page whose only finding is a warning exits 0 and names it", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-warn-"));
    try {
      writeFileSync(join(one, "checkbox.html"), checkboxPage());
      const run = cli("--dir", one, "--checks", "touch-target", "--widths", "390");
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("warning · touch-target");
      expect(run.stdout).toContain("1 warning(s) to confirm");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("a config whose storageState is not a path is refused, naming the file", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-config-"));
    try {
      writeFileSync(join(one, "page.html"), soundPage());
      writeFileSync(
        join(one, "web-floor.config.json"),
        JSON.stringify({ base: "http://127.0.0.1:4399/", routes: ["/"], storageState: 42 }),
      );
      const run = cliIn(one, "--checks", "links");
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("web-floor.config.json");
      expect(run.stderr).toContain("storageState");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 60_000);

  test("--help lists every pass and explains the exit codes", () => {
    const run = cli("--help");
    expect(run.status).toBe(0);
    for (const check of CHECKS) expect(run.stdout).toContain(check);
    expect(run.stdout).toContain("0  nothing to fix");
    expect(run.stdout).toContain("1  one or more problems");
    expect(run.stdout).toContain("2  a usage or configuration error");
  });

  test("--json carries the truncation on the anchors it writes, and nothing on a page that fits", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "many-runs.html"), runPage(4100));
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const written = join(one, "report.json");
      const run = cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--widths", "390", "--json", written);
      expect(run.status).toBe(0);
      interface Written {
        readonly page: string;
        readonly width: number;
        readonly measurements: { readonly anchors: unknown[]; readonly truncation?: unknown };
      }
      const pages = (JSON.parse(readFileSync(written, "utf8")) as { pages: Written[] }).pages;
      const of = (page: string, width: number): Written | undefined => pages.find((entry) => entry.page === page && entry.width === width);
      expect(of("many-runs.html", 390)?.measurements.truncation).toEqual({ unmeasuredRuns: 100, textRunCeiling: 4000 });
      expect(of("many-runs.html", 390)?.measurements.anchors).toHaveLength(4000);
      expect(of("many-runs.html", REFLOW_WIDTH)?.measurements.truncation).toEqual({ unmeasuredRuns: 100, textRunCeiling: 4000 });
      expect(of("few-runs.html", 390)?.measurements.truncation).toBeUndefined();
      expect(of("few-runs.html", REFLOW_WIDTH)?.measurements.truncation).toBeUndefined();
      expect(of("few-runs.html", 390)?.measurements.anchors).toHaveLength(20);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline on a capped page names the comparison and fails the run", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "many-runs.html"), runPage(4100));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", before);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("coverage · many-runs.html @390px · the baseline comparison of the measure report measured part of this page");
      expect(run.stdout).toContain("this run measured 4000 runs of text and left 100 unmeasured");
      expect(run.stdout).toContain("baseline · many-runs.html @390px measure · 0 of 4000 text runs moved");
      expect(run.stderr).toContain("1 problem(s) across 1 page measurement(s)");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline on a page under the ceiling compares it and exits clean", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", before);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("baseline · few-runs.html @390px measure · 0 of 20 text runs moved");
      expect(run.stdout).not.toContain("coverage");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 120_000);

  test("--baseline says which reports it has no entry for", () => {
    const written = mkdtempSync(join(tmpdir(), "web-floor-runs-before-"));
    const measured = mkdtempSync(join(tmpdir(), "web-floor-runs-after-"));
    try {
      writeFileSync(join(written, "few-runs.html"), runPage(20));
      expect(cliIn(written, "--dir", ".", "--checks", "links", "--widths", "390", "--json", "before.json").status).toBe(0);
      writeFileSync(join(measured, "many-runs.html"), runPage(4100));
      const run = cliIn(measured, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", join(written, "before.json"));
      expect(run.status).toBe(0);
      expect(run.stdout).not.toContain("coverage");
      expect(run.stdout).toContain("baseline · many-runs.html @390px measure · no entry in");
    } finally {
      rmSync(written, { recursive: true, force: true });
      rmSync(measured, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline names a capped reflow report that --widths left out", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "narrow.html"), narrowRunPage(4100, 700));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--widths", "1440", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--widths", "1440", "--baseline", before);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("coverage · narrow.html @320px · the baseline comparison of the reflow report measured part of this page");
      expect(run.stdout).toContain("this run measured 4000 runs of text and left 100 unmeasured");
      expect(run.stdout).not.toContain("coverage · narrow.html @1440px");
      expect(run.stderr).toContain("1 problem(s) across 2 page measurement(s)");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline and --json together write the finding that failed the run", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "many-runs.html"), runPage(4100));
      const before = join(one, "before.json");
      const after = join(one, "after.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", after, "--baseline", before);
      expect(run.status).toBe(1);
      interface Written {
        readonly page: string;
        readonly width: number;
        readonly findings: { readonly check: string; readonly message: string }[];
      }
      const report = JSON.parse(readFileSync(after, "utf8")) as { pages: Written[]; findings: { readonly check: string }[] };
      expect(report.findings.map((finding) => finding.check)).toContain("coverage");
      expect(report.pages.find((page) => page.page === "many-runs.html" && page.width === 390)?.findings.map((finding) => finding.check)).toContain(
        "coverage",
      );
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline says which side the ceiling cut short", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "page.html"), runPage(4100));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", before).status).toBe(0);
      writeFileSync(join(one, "page.html"), runPage(3900));
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", before);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain(`the baseline ${before} left 100 of its 4000 unmeasured`);
      expect(run.stdout).not.toContain("this run measured");
      expect(run.stderr).toContain("1 problem(s) across 1 page measurement(s)");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline pairs the two 320px reports with their own pass, one finding each", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "page.html"), narrowRunPage(4100, 350));
      const before = join(one, "before.json");
      const after = join(one, "after.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--json", after, "--baseline", before);
      expect(run.status).toBe(1);
      interface Written {
        readonly page: string;
        readonly width: number;
        readonly findings: { readonly check: string }[];
      }
      const report = JSON.parse(readFileSync(after, "utf8")) as { pages: Written[]; findings: { readonly check: string }[] };
      const at320 = report.pages.filter((page) => page.page === "page.html" && page.width === 320);
      expect(at320).toHaveLength(2);
      expect(at320.map((page) => page.findings.filter((finding) => finding.check === "coverage").length)).toEqual([1, 1]);
      expect(report.findings).toHaveLength(2);
      expect(report.findings.length).toBe(report.pages.reduce((sum, page) => sum + page.findings.length, 0));
      expect(report.pages.filter((page) => page.width !== 320).flatMap((page) => page.findings)).toEqual([]);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline pairs by pass when the two runs measured different widths", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "page.html"), narrowRunPage(4100, 350));
      const before = join(one, "before.json");
      const after = join(one, "after.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--widths", "1440", "--json", before).status).toBe(0);
      const run = cliIn(
        one,
        "--dir",
        ".",
        "--checks",
        "links",
        "reflow",
        "--widths",
        "320",
        "390",
        "820",
        "1440",
        "--json",
        after,
        "--baseline",
        before,
      );
      expect(run.status).toBe(1);
      expect(run.stdout).toContain("baseline · page.html @320px reflow · 0 of 4000 text runs moved");
      expect(run.stdout).toContain("baseline · page.html @320px measure · no entry in");
      expect(run.stdout).not.toContain("baseline · page.html @320px measure · 0 of");
      interface Written {
        readonly page: string;
        readonly width: number;
        readonly pass: string;
        readonly findings: { readonly check: string }[];
      }
      const written = (JSON.parse(readFileSync(after, "utf8")) as { pages: Written[] }).pages;
      const coverage = (pass: string): number =>
        written
          .filter((page) => page.page === "page.html" && page.width === 320 && page.pass === pass)
          .flatMap((page) => page.findings.filter((finding) => finding.check === "coverage")).length;
      expect({ measure: coverage("measure"), reflow: coverage("reflow") }).toEqual({ measure: 0, reflow: 1 });
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("--baseline says when a reflow report has no entry", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "page.html"), narrowRunPage(4100, 350));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "320", "390", "820", "1440", "--json", before).status).toBe(0);
      const run = cliIn(one, "--dir", ".", "--checks", "links", "reflow", "--widths", "1440", "--baseline", before);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("baseline · page.html @320px reflow · no entry in");
      expect(run.stdout).toContain("baseline · page.html @1440px measure · 0 of 0 text runs moved");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 300_000);

  test("a baseline recorded without a pass is refused, not half-compared", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const before = join(one, "before.json");
      expect(cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--json", before).status).toBe(0);
      const recorded = JSON.parse(readFileSync(before, "utf8")) as { pages: Record<string, unknown>[] };
      for (const page of recorded.pages) delete page["pass"];
      writeFileSync(before, JSON.stringify(recorded));
      const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", before);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain(`${before}: the entry for few-runs.html @390px records no pass`);
      expect(run.stderr).toContain("re-record the baseline with this version's --json");
      expect(run.stdout).toBe("");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 120_000);

  test("--baseline refuses a file it cannot read or parse, before measuring", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const absent = join(one, "absent.json");
      const missing = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", absent);
      expect(missing.status).toBe(2);
      expect(missing.stderr).toContain(`${absent}: the baseline cannot be read`);
      expect(missing.stdout).toBe("");
      const broken = join(one, "broken.json");
      writeFileSync(broken, "{ not json");
      const malformed = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", broken);
      expect(malformed.status).toBe(2);
      expect(malformed.stderr).toContain(`${broken}: the baseline is not JSON`);
      expect(malformed.stdout).toBe("");
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 120_000);

  test("--baseline refuses an entry that is not a complete page report", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-runs-"));
    try {
      writeFileSync(join(one, "few-runs.html"), runPage(20));
      const page = (overrides: Record<string, unknown> = {}): string =>
        JSON.stringify({ pages: [{ page: "few-runs.html", width: 390, pass: "measure", measurements: { anchors: [] }, ...overrides }] });
      const cases: [string, string, string][] = [
        ["a null root", "null", "the baseline is not a JSON object"],
        ["a root that is a string", '"a baseline"', "the baseline is not a JSON object"],
        ["anchors as an object", page({ measurements: { anchors: {} } }), "records no anchor list"],
        ["anchors as a string", page({ measurements: { anchors: "x" } }), "records no anchor list"],
        ["an anchor that is null", page({ measurements: { anchors: [null] } }), "records an anchor that is not a key"],
        ["a truncation with no numbers", page({ measurements: { anchors: [], truncation: {} } }), "records a truncation without a count and a ceiling"],
        ["a width that is not a number", page({ width: "390" }), "records no width"],
        ["no measurements", page({ measurements: 42 }), "records no measurements"],
      ];
      for (const [name, content, said] of cases) {
        writeFileSync(join(one, "bad.json"), content);
        const run = cliIn(one, "--dir", ".", "--checks", "links", "--widths", "390", "--baseline", join(one, "bad.json"));
        expect({
          name,
          status: run.status,
          namesFile: run.stderr.includes("bad.json"),
          explains: run.stderr.includes(said),
          measured: run.stdout === "",
        }).toEqual({ name, status: 2, namesFile: true, explains: true, measured: true });
      }
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 120_000);

  test("an unknown flag, a waived standard, or no page at all exits 2 without measuring", () => {
    expect(cli("--nope").status).toBe(2);
    expect(cli("--target", "8").status).toBe(2);
    expect(cli().status).toBe(2);
  });
});


/** The floor-sound page with a side stripe: the design pass is the only pass that finds it. */
function designNoticePage(): string {
  return soundPage().replace("</main>", `${DESIGN_NOTICE_BLOCK}\n</main>`);
}

describe("the opt-in design pass", () => {
  // Each design page is measured once, by the first test that reads it, like every other page here.
  const designRuns = new Map<string, Promise<Awaited<ReturnType<typeof runFloor>>>>();
  function designRun(name: string): Promise<Awaited<ReturnType<typeof runFloor>>> {
    const started = designRuns.get(name);
    if (started !== undefined) return started;
    const widths = name === "design-sound.html" ? WIDTHS : [390];
    const run = runFloor({ targets: [target(name)], widths, checks: ["design"] });
    designRuns.set(name, run);
    return run;
  }
  async function designFindingsOn(name: string): Promise<readonly Finding[]> {
    return (await designRun(name)).findings;
  }

  test("the sound page, carrying every allowed pattern, reports nothing", async () => {
    const sound = await designRun("design-sound.html");
    expect(sound.pages.map((page) => page.width)).toEqual([...WIDTHS]);
    expect(sound.findings).toEqual([]);
  });

  for (const [name, defect] of Object.entries(DESIGN_DEFECTS)) {
    test(`${name} reports ${defect.rule} and nothing else`, async () => {
      const findings = await designFindingsOn(name);
      expect({
        name,
        count: findings.length,
        checks: [...new Set(findings.map((finding) => finding.check))],
        warnings: findings.every((finding) => finding.severity === "warning"),
        prefixes: findings.every((finding) => finding.message.startsWith(defect.rule)),
      }).toEqual({ name, count: defect.count, checks: ["design"], warnings: true, prefixes: true });
    });
  }

  test("endless motion that shows a live state is reported apart from decoration", async () => {
    const messages = (await designFindingsOn("design-motion.html")).map((finding) => finding.message);
    expect(messages).toHaveLength(4);
    expect(messages.filter((message) => message.includes("to show a live state"))).toHaveLength(1);
    expect(messages.filter((message) => message.includes("to show a live state"))[0]).toContain("design-pulse");
    expect(messages.filter((message) => message.includes("design-sway"))).toHaveLength(2);
    expect(messages.filter((message) => message.includes("design-marquee"))).toHaveLength(1);
  });

  test("the pass is skipped when only another pass is selected", async () => {
    const result = await runFloor({ targets: [target("design-separators.html")], widths: [390], checks: ["vitals"] });
    expect(result.findings).toEqual([]);
  }, 60_000);

  test("an exception silences only its own check at its own place", async () => {
    const stripeCount = DESIGN_DEFECTS["design-side-stripe.html"]?.count ?? 0;
    const silenced = await runFloor({
      targets: [target("design-side-stripe.html")],
      widths: [390],
      checks: ["design"],
      exceptions: [{ check: "side-stripe", place: "main", reason: "the notice marks the deadline" }],
    });
    expect(silenced.findings).toEqual([]);
    const otherCheck = await runFloor({
      targets: [target("design-side-stripe.html")],
      widths: [390],
      checks: ["design"],
      exceptions: [{ check: "capitals", place: "main", reason: "the notice marks the deadline" }],
    });
    expect(otherCheck.findings).toHaveLength(stripeCount);
    const otherPlace = await runFloor({
      targets: [target("design-side-stripe.html")],
      widths: [390],
      checks: ["design"],
      exceptions: [{ check: "side-stripe", place: ".elsewhere", reason: "the notice marks the deadline" }],
    });
    expect(otherPlace.findings).toHaveLength(stripeCount);
  }, 120_000);

  test("a place the browser cannot parse as a selector is a refused configuration", async () => {
    await expect(
      runFloor({
        targets: [target("design-side-stripe.html")],
        widths: [390],
        checks: ["design"],
        exceptions: [{ check: "side-stripe", place: "div[", reason: "the notice marks the deadline" }],
      }),
    ).rejects.toThrow('design exception place the browser cannot parse as a selector: "div["');
  }, 60_000);
});

describe("the built command, on Node", () => {
  beforeAll(() => {
    const built = spawnSync(process.execPath, ["run", "build"], { cwd: PACKAGE_ROOT, encoding: "utf8" });
    if (built.status !== 0) throw new Error(`bun run build failed:\n${built.stderr}`);
  }, 120_000);

  function built(...args: string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(BUILT_CLI, args, { cwd: PACKAGE_ROOT, encoding: "utf8" });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  }

  function builtIn(directory: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(BUILT_CLI, args, { cwd: directory, encoding: "utf8" });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  }

  test("--help prints the usage page and exits 0", () => {
    const run = built("--help");
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("measure <url>");
    expect(run.stdout).toContain("--design");
    expect(run.stdout).toContain("design        opt-in, off by default");
  });

  test("the design pass stays off unless --design or --checks design turns it on", () => {
    const one = folderWith("design-notice.html");
    const plain = built("--dir", one, "--widths", "390");
    expect(plain.status).toBe(0);
    expect(plain.stdout).not.toContain("warning · design");
    expect(plain.stdout).toContain("0 problems.");
    const asked = built("--dir", one, "--design", "--widths", "390");
    expect(asked.status).toBe(0);
    expect(asked.stdout).toContain("warning · design · design-notice.html @390px · side-stripe:");
    expect(asked.stdout).toContain("0 problems, 1 warning(s) to confirm.");
    const only = built("--dir", one, "--checks", "design", "--widths", "390");
    expect(only.status).toBe(0);
    expect(only.stdout).toContain("warning · design · design-notice.html @390px · side-stripe:");
    expect(only.stdout).toContain("web-quality: 1 page measurement(s), 0 problems, 1 warning(s) to confirm.");
  }, 480_000);

  test("design: true in web-floor.config turns the pass on, and --checks overrides the switch", () => {
    const one = folderWith("design-notice.html");
    writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ design: true }));
    const on = builtIn(one, "--dir", ".", "--widths", "390");
    expect(on.status).toBe(0);
    expect(on.stdout).toContain("warning · design · design-notice.html @390px · side-stripe:");
    expect(on.stdout).toContain("1 warning(s) to confirm");
    const override = builtIn(one, "--dir", ".", "--checks", "contrast", "--widths", "390");
    expect(override.status).toBe(0);
    expect(override.stdout).not.toContain("warning · design");
    expect(override.stdout).toContain("0 problems.");
  }, 480_000);

  test("a design exception needs a reason and can silence only a design check at its place", () => {
    const one = folderWith("design-notice.html");
    const write = (exceptions: unknown): void => {
      writeFileSync(join(one, "web-floor.config.json"), JSON.stringify({ design: true, exceptions }));
    };
    write([{ check: "side-stripe", place: ".notice", reason: "the notice marks the deadline" }]);
    const silenced = builtIn(one, "--dir", ".", "--widths", "390");
    expect(silenced.status).toBe(0);
    expect(silenced.stdout).not.toContain("warning · design");
    expect(silenced.stdout).toContain("0 problems.");
    write([{ check: "side-stripe", place: ".notice" }]);
    const refused = builtIn(one, "--dir", ".", "--widths", "390");
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain("exceptions[0] declares no reason");
    write([{ check: "contrast", place: ".notice", reason: "it reads fine to me" }]);
    const floor = builtIn(one, "--dir", ".", "--widths", "390");
    expect(floor.status).toBe(2);
    expect(floor.stderr).toContain("the floors take no exception");
    write([{ check: "side-stripe", place: "div[", reason: "the notice marks the deadline" }]);
    const badSelector = builtIn(one, "--dir", ".", "--widths", "390");
    expect(badSelector.status).toBe(2);
    expect(badSelector.stderr).toContain("design exception place the browser cannot parse as a selector");
  }, 120_000);

  test("a page that breaks nothing exits 0 after every pass", () => {
    const one = mkdtempSync(join(tmpdir(), "web-floor-node-"));
    try {
      writeFileSync(join(one, "sound.html"), soundPage());
      const run = built("--dir", one, "--widths", "390");
      expect(run.stdout).toContain("web-quality: 2 page measurement(s), 0 problems.");
      expect(run.status).toBe(0);
    } finally {
      rmSync(one, { recursive: true, force: true });
    }
  }, 180_000);

  test("a page that breaks a floor exits 1 and prints the finding", () => {
    const run = built("--dir", folderWith("contrast.html"), "--checks", "contrast", "--widths", "390");
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("FAIL contrast.html @390px");
  }, 180_000);

  test("the whole report reaches a pipe, last finding included", () => {
    // A CI log is a pipe, and a report it only half receives tells a reader the page was
    // cleaner than it is: the tail is where the last findings and the summary live.
    const many = mkdtempSync(join(tmpdir(), "web-floor-pipe-"));
    try {
      const lists = Array.from({ length: 80 }, (_, list) => {
        const items = Array.from({ length: 100 }, (_, item) => {
          const index = list * 100 + item;
          return `<li><a href="missing-${index}.html">Item ${index}</a></li>`;
        }).join("");
        return `<ul>${items}</ul>`;
      }).join("");
      writeFileSync(
        join(many, "big.html"),
        `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Many links</title></head>\n<body><main>${lists}</main></body>\n</html>`,
      );
      const result = spawnSync(BUILT_CLI, ["--dir", many, "--checks", "links", "--widths", "390"], {
        cwd: many,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      });
      const printed = result.stdout ?? "";
      expect(printed.length).toBeGreaterThan(512 * 1024);
      expect(printed.trimEnd().endsWith('missing-7999.html", which answered HTTP 404')).toBe(true);
      expect((printed.match(/which answered HTTP 404/g) ?? [])).toHaveLength(8000);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("8000 problem(s) across 1 page measurement(s)");
    } finally {
      rmSync(many, { recursive: true, force: true });
    }
  }, 300_000);
});

describe("the painted clipping model", () => {
  const BASE = `<style>
  body { margin: 0; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .shape { width: 200px; height: 100px; margin: 40px; display: grid; place-items: center; background: #123456; color: #ffffff; }
  .clip-box { height: 40px; overflow: hidden; }
  .positioned { position: relative; }
  .transformed { transform: translateX(0); }
  .scroll-box { height: 40px; overflow-y: auto; }
</style>`;
  let browser: Awaited<ReturnType<typeof openBrowser>>;
  beforeAll(async () => {
    browser = await openBrowser();
  });
  afterAll(async () => {
    await browser.close();
  });
  const collect = async (page: string): Promise<LayoutData> => {
    const tab = await browser.newPage({ viewport: { width: 390, height: 900 } });
    try {
      await tab.setContent(page);
      return await tab.evaluate(collectLayout, { colours: true, maxTextRuns: 4000 });
    } finally {
      await tab.close();
    }
  };

  test("a circle() clip-path without a radius defaults to closest-side, not zero", async () => {
    const data = await collect(`${BASE}<div class="shape" style="clip-path: circle()">Circle text</div>`);
    expect(data.runs.map((run) => run.text)).toContain("Circle text");
    expect(data.colours.map((colour) => colour.hex)).toContain("#123456");
  });

  test("ellipse() resolves closest-side and farthest-side on each axis", async () => {
    const page = `${BASE}
      <div class="shape" style="clip-path: ellipse(20px closest-side); position: relative">
        <span>Ellipse centre</span><span style="position: absolute; left: -300px; top: 40px">Outside ellipse</span>
      </div>
      <div class="shape" style="clip-path: ellipse(closest-side 20px)">Ellipse second axis</div>
      <div class="shape" style="clip-path: ellipse(closest-side farthest-side)">Ellipse full extent</div>`;
    const texts = (await collect(page)).runs.map((run) => run.text);
    expect(texts).toContain("Ellipse centre");
    expect(texts).toContain("Ellipse second axis");
    expect(texts).toContain("Ellipse full extent");
    expect(texts).not.toContain("Outside ellipse");
  });

  test("legacy clip applies only to positioned boxes", async () => {
    const page = `${BASE}
      <div style="clip: rect(0 0 0 0); background: #123456; width: 300px">Static clipped text</div>
      <div style="position: absolute; top: 200px; left: 0; clip: rect(0 0 0 0); background: #654321; width: 300px">Positioned clipped text</div>`;
    const data = await collect(page);
    const texts = data.runs.map((run) => run.text);
    const colours = data.colours.map((colour) => colour.hex);
    expect(texts).toContain("Static clipped text");
    expect(texts).not.toContain("Positioned clipped text");
    expect(colours).toContain("#123456");
    expect(colours).not.toContain("#654321");
  });

  test("an overflow clip stops at the containing block of a positioned descendant", async () => {
    const page = `${BASE}
      <div class="clip-box"><div style="position: fixed; top: 300px; left: 10px">Fixed escapes</div></div>
      <div class="clip-box"><div style="position: absolute; top: 300px; left: 10px">Absolute escapes</div></div>
      <div class="clip-box"><p style="margin: 100px 0 0">In-flow clipped</p></div>
      <div class="clip-box positioned"><div style="position: absolute; top: 300px; left: 10px">Absolute clipped</div></div>
      <div class="clip-box transformed"><div style="position: fixed; top: 300px; left: 10px">Fixed clipped by transform</div></div>
      <div class="scroll-box"><p style="margin: 100px 0 0">Scrollable content</p></div>`;
    const texts = (await collect(page)).runs.map((run) => run.text);
    expect(texts).toContain("Fixed escapes");
    expect(texts).toContain("Absolute escapes");
    expect(texts).not.toContain("In-flow clipped");
    expect(texts).not.toContain("Absolute clipped");
    expect(texts).not.toContain("Fixed clipped by transform");
    expect(texts).toContain("Scrollable content");
  });

  test("the clip stop reaches the children inside an escaping positioned box", async () => {
    const page = `${BASE}
      <div class="clip-box"><div style="position: absolute; top: 300px; left: 10px"><span style="color: #0a5c3e">Absolute child escapes</span></div></div>
      <div class="clip-box"><div style="position: fixed; top: 300px; left: 10px"><span>Fixed child escapes</span></div></div>
      <div class="clip-box positioned"><div style="position: absolute; top: 300px; left: 10px"><span>Absolute child clipped</span></div></div>`;
    const data = await collect(page);
    const texts = data.runs.map((run) => run.text);
    expect(texts).toContain("Absolute child escapes");
    expect(texts).toContain("Fixed child escapes");
    expect(texts).not.toContain("Absolute child clipped");
    expect(data.colours.map((colour) => colour.hex)).toContain("#0a5c3e");
  });

  test("a clip-path or legacy clip reaches the subtree of a box that escapes an overflow ancestor", async () => {
    const page = `${BASE}
      <div style="width: 200px; height: 100px; clip-path: inset(50%); background: #123456">
        <div style="position: absolute; top: 400px; left: 0"><span style="color: #0a5c3e">Clipped escapee</span></div>
      </div>
      <div style="position: absolute; top: 0; left: 0; width: 200px; height: 100px; clip: rect(0 0 0 0); background: #654321">
        <div style="position: fixed; top: 300px; left: 0"><span style="color: #0b6d4f">Fixed legacy escapee</span></div>
      </div>`;
    const data = await collect(page);
    const texts = data.runs.map((run) => run.text);
    expect(texts).not.toContain("Clipped escapee");
    expect(texts).not.toContain("Fixed legacy escapee");
    const colours = data.colours.map((colour) => colour.hex);
    expect(colours).not.toContain("#0a5c3e");
    expect(colours).not.toContain("#0b6d4f");
  });

  test("an ancestor clip above a scroll container does not drop its scrolled content", async () => {
    const layout = `<style>
      html, body { height: 100%; margin: 0; overflow: hidden; }
      body { background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
      main { height: 100%; overflow-y: auto; }
      .spacer { height: 2000px; }
    </style>`;
    const overflow = await collect(
      `${layout}<main><div class="spacer"></div>Direct below the fold text.<p style="color: #0a5c3e">Below the fold overflow text.</p></main>`,
    );
    expect(overflow.runs.some((run) => run.text.startsWith("Direct below the fold"))).toBe(true);
    expect(overflow.runs.map((run) => run.text)).toContain("Below the fold overflow text.");
    expect(overflow.colours.map((colour) => colour.hex)).toContain("#0a5c3e");
    const shape = await collect(
      `${layout}<style>body { clip-path: inset(0); }</style><main><div class="spacer"></div><p style="color: #0b6d4f">Below the fold clipped text.</p></main>`,
    );
    expect(shape.runs.map((run) => run.text)).toContain("Below the fold clipped text.");
    expect(shape.colours.map((colour) => colour.hex)).toContain("#0b6d4f");
  });

  test("a non-chosen scrollable element's own clip-path clips its text and colours together", async () => {
    const page = `${BASE}<style>.own-clip::after { content: ""; display: block; height: 2000px; }</style>
      <div class="own-clip" style="position: absolute; top: 50px; left: 50px; width: 200px; height: 200px; overflow-y: auto; clip-path: inset(50%); background: #123456; color: #0a5c3e">Own clipped text</div>`;
    const data = await collect(page);
    expect(data.runs.map((run) => run.text)).not.toContain("Own clipped text");
    expect(data.colours.map((colour) => colour.hex)).not.toContain("#0a5c3e");
  });

  test("the chosen scroller's own clip-path and legacy clip do not drop its scrollable content", async () => {
    const shapeLayout = `<style>
      html, body { height: 100%; margin: 0; overflow: hidden; }
      body { background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
      main { height: 100%; overflow-y: auto; clip-path: inset(0); }
      .spacer { height: 2000px; }
    </style>`;
    const shape = await collect(
      `${shapeLayout}<main><div class="spacer"></div>Direct below the fold text.<p style="color: #0a5c3e">Child below the fold text.</p></main>`,
    );
    expect(shape.runs.some((run) => run.text.startsWith("Direct below the fold text."))).toBe(true);
    expect(shape.runs.map((run) => run.text)).toContain("Child below the fold text.");
    const legacyLayout = `<style>
      html, body { height: 100%; margin: 0; overflow: hidden; }
      body { background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
      main { position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow-y: auto; clip: rect(0 0 0 0); }
      .spacer { height: 2000px; }
    </style>`;
    const legacy = await collect(
      `${legacyLayout}<main><div class="spacer"></div>Legacy direct below the fold text.<p>Legacy child below the fold text.</p></main>`,
    );
    expect(legacy.runs.some((run) => run.text.startsWith("Legacy direct below"))).toBe(true);
    expect(legacy.runs.some((run) => run.text.startsWith("Legacy child below"))).toBe(true);
  });

  test("a nested or horizontal scroll container does not escape an ancestor overflow clip", async () => {
    const page = `${BASE}
      <div style="height: 40px; overflow: hidden">
        <div style="height: 120px; overflow-y: auto"><p style="margin: 100px 0 0">Hidden nested text</p></div>
      </div>
      <div style="width: 100px; height: 40px; overflow: hidden">
        <div style="width: 200px; overflow-x: auto"><p style="margin: 0 0 0 150px">Hidden horizontal text</p></div>
      </div>
      <div style="height: 2000px"></div>`;
    const texts = (await collect(page)).runs.map((run) => run.text);
    expect(texts).not.toContain("Hidden nested text");
    expect(texts).not.toContain("Hidden horizontal text");
  });

  test("the chosen scroller still clips its descendants across its non-scrolling axis", async () => {
    const page = `${BASE}
      <main style="height: 100vh; width: 200px; overflow-y: auto; overflow-x: hidden">
        <p style="margin: 0; white-space: nowrap">A very long line of text that exceeds the available box width by a wide margin</p>
        <p style="position: relative; left: 400px; margin: 0; white-space: nowrap; color: #0a5c3e">Outside colour text</p>
        <div style="height: 2000px"></div>
      </main>`;
    const data = await collect(page);
    const long = data.runs.find((run) => run.text.startsWith("A very long line"));
    expect(long).toBeDefined();
    expect((long?.box.x ?? 0) + (long?.box.w ?? 0)).toBeLessThanOrEqual(201);
    expect(data.runs.map((run) => run.text)).not.toContain("Outside colour text");
    expect(data.colours.map((colour) => colour.hex)).not.toContain("#0a5c3e");
  });
});

describe("links inside an aria-hidden wrapper", () => {
  const PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>body { margin: 0; padding: 24px; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }</style></head>
<body>
  <main id="top"><p>Read <a href="#top">the method</a>.</p></main>
  <div aria-hidden="true"><a href="#wrapper-missing">Label</a></div>
  <a aria-hidden="true" href="#own-hidden">Hidden</a>
</body>
</html>`;

  test("a broken link inside an aria-hidden wrapper is still reported, while an aria-hidden link itself is skipped", async () => {
    writeFileSync(join(root, "aria-hidden-links.html"), PAGE);
    const result = await runFloor({ targets: [target("aria-hidden-links.html")], widths: [390], checks: ["links"] });
    const messages = result.findings.map((finding) => finding.message).join("\n");
    expect(messages).toContain('links to "#wrapper-missing"');
    expect(messages).not.toContain('"#own-hidden"');
  }, 60_000);
});

describe("colours the browser draws for unstyled elements", () => {
  const STYLES = `body { margin: 0; padding: 24px; background: #ffffff; color: #272727; font: 16px/1.5 system-ui, sans-serif; }`;
  const tokens = ["#ffffff", "#272727"];

  test("user-agent defaults on controls and UA-painted elements are not palette drift", async () => {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${STYLES}</style></head><body>
      <fieldset disabled><input><button type="button">Go</button></fieldset>
      <input disabled><input readonly>
      <select multiple><option>One</option></select>
      <select size="2"><option>Two</option></select>
      <hr><fieldset><legend>Group</legend></fieldset>
      <dialog open>Dialog</dialog><mark>Mark</mark><textarea>Text</textarea>
    </body></html>`;
    writeFileSync(join(root, "ua-defaults.html"), page);
    const result = await runFloor({ targets: [target("ua-defaults.html")], widths: [390], checks: ["tokens"], tokens });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("the probe follows the page's used colour scheme", async () => {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>:root { color-scheme: dark; } ${STYLES}</style></head><body>
      <input><button type="button">Go</button>
    </body></html>`;
    writeFileSync(join(root, "ua-dark.html"), page);
    const result = await runFloor({ targets: [target("ua-dark.html")], widths: [390], checks: ["tokens"], tokens });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("an authored colour that differs from the UA default is still reported", async () => {
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${STYLES}</style></head><body>
      <hr style="border-color: #123456"><button type="button" style="background: #123456">Brand</button>
    </body></html>`;
    writeFileSync(join(root, "ua-drift.html"), page);
    const result = await runFloor({ targets: [target("ua-drift.html")], widths: [390], checks: ["tokens"], tokens });
    expect(result.findings.map((finding) => finding.message)).toEqual([
      "#123456 is painted on the page and is not in the tokens file",
    ]);
  }, 120_000);
});

describe("contrast inside a page-level inner scroller", () => {
  const innerScrollerPage = (layout: string, faint: boolean): string => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  ${layout}
  body { background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .spacer { height: 2000px; }
  .faint { color: ${faint ? "#dddddd" : "#1a1a1a"}; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="faint" style="padding: 24px">Below the fold ${faint ? "faint" : "readable"} text.</p>
</main></body>
</html>`;

  test("a body inner scroller is scrolled per band, so off-viewport contrast is measured", async () => {
    writeFileSync(
      join(root, "inner-body.html"),
      innerScrollerPage("html { overflow-x: hidden; } body { overflow-y: auto; }", true),
    );
    const result = await runFloor({ targets: [target("inner-body.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("an app-shell main inner scroller is scrolled per band, so off-viewport contrast is measured", async () => {
    writeFileSync(
      join(root, "inner-main.html"),
      innerScrollerPage("body { overflow: hidden; } main { height: 100vh; overflow-y: auto; }", true),
    );
    const result = await runFloor({ targets: [target("inner-main.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a main below a header is found as the page-level scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; display: flex; flex-direction: column; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  header { flex: 0 0 64px; }
  main { flex: 1; min-height: 0; overflow-y: auto; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><header>Site header</header><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="faint">Below the fold faint text.</p>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-header.html"), page);
    const result = await runFloor({ targets: [target("inner-header.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a main beside a sidebar is found as the page-level scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; display: flex; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  nav { flex: 0 0 120px; }
  main { flex: 1; min-width: 0; overflow-y: auto; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><nav>Navigation</nav><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="faint">Below the fold faint text.</p>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-sidebar.html"), page);
    const result = await runFloor({ targets: [target("inner-sidebar.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("readable text inside an inner scroller reports nothing", async () => {
    writeFileSync(
      join(root, "inner-clean.html"),
      innerScrollerPage("body { overflow: hidden; } main { height: 100vh; overflow-y: auto; }", false),
    );
    const result = await runFloor({ targets: [target("inner-clean.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a taller nested scroll container does not replace the page-level scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; padding: 24px; }
  .nested { height: 100px; overflow-y: auto; }
  .tall { height: 8000px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="faint">Below the fold faint text.</p>
  <div class="nested"><div class="tall"></div></div>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-nested.html"), page);
    const result = await runFloor({ targets: [target("inner-nested.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a run outside the scroller is not banded against the scroller's scroll", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  aside { position: absolute; top: 0; left: 0; width: 300px; height: 300px; overflow-y: auto; }
  aside .spacer { height: 1500px; }
  .faint { color: #dddddd; }
</style></head>
<body>
<main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p style="padding: 24px">Below the fold readable text.</p>
</main>
<aside>
  <div class="spacer"></div>
  <p class="faint">Outside the scroller</p>
</aside>
</body>
</html>`;
    writeFileSync(join(root, "inner-outside.html"), page);
    const result = await runFloor({ targets: [target("inner-outside.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a smooth-scrolling inner scroller is measured at the band it reports", async () => {
    writeFileSync(
      join(root, "inner-smooth.html"),
      innerScrollerPage("body { overflow: hidden; } main { height: 100vh; overflow-y: auto; scroll-behavior: smooth; }", true),
    );
    const result = await runFloor({ targets: [target("inner-smooth.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("walking reveals content below the fold of an inner scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  .reveal { opacity: 0; }
  .reveal.shown { opacity: 1; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="reveal faint">Below the fold faint text.</p>
</main>
<script>
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.classList.add("shown");
    }
  });
  observer.observe(document.querySelector(".reveal"));
</script>
</body>
</html>`;
    writeFileSync(join(root, "inner-reveal.html"), page);
    const result = await runFloor({ targets: [target("inner-reveal.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("walk and the collector share the largest viewport-anchored scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; display: flex; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { flex: 1; min-width: 0; overflow-y: auto; }
  aside { flex: 0 0 110px; height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  .reveal { opacity: 0; }
  .reveal.shown { opacity: 1; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="reveal faint">Below the fold faint text.</p>
</main>
<aside>
  <div class="spacer"></div>
  <p>Sidebar readable text.</p>
</aside>
<script>
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.classList.add("shown");
    }
  });
  observer.observe(document.querySelector(".reveal"));
</script>
</body>
</html>`;
    writeFileSync(join(root, "inner-shared.html"), page);
    const result = await runFloor({ targets: [target("inner-shared.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a scroller that appears after the walk is selected for contrast", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <p class="faint">Below the fold faint text.</p>
</main>
<script>
  const nativeScrollTo = window.scrollTo.bind(window);
  window.scrollTo = (...args) => {
    const main = document.querySelector("main");
    const faint = main?.querySelector(".faint");
    if (main && faint && !main.querySelector(".tall")) {
      const tall = document.createElement("div");
      tall.className = "tall";
      tall.style.height = "2000px";
      faint.before(tall);
    }
    nativeScrollTo(...args);
  };
</script>
</body>
</html>`;
    writeFileSync(join(root, "inner-late.html"), page);
    const result = await runFloor({ targets: [target("inner-late.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a scroller replaced after the walk is selected again for contrast", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p class="faint">Below the fold faint text.</p>
</main>
<script>
  const original = document.querySelector("main");
  original.addEventListener("scroll", () => {
    if (!original.isConnected) return;
    const fresh = original.cloneNode(true);
    original.replaceWith(fresh);
  });
</script>
</body>
</html>`;
    writeFileSync(join(root, "inner-replaced.html"), page);
    const result = await runFloor({ targets: [target("inner-replaced.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("an aside chosen before the walk yields to a larger main that loads later", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; display: flex; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { flex: 1; min-width: 0; height: 100vh; overflow-y: auto; }
  aside { flex: 0 0 110px; height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; padding: 24px; }
</style></head>
<body>
<main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <p class="faint">Below the fold faint text.</p>
</main>
<aside>
  <div class="spacer"></div>
  <p>Menu item</p>
</aside>
<script>
  const main = document.querySelector("main");
  const faint = main.querySelector(".faint");
  const aside = document.querySelector("aside");
  let grown = false;
  aside.addEventListener("scroll", () => {
    if (grown) return;
    grown = true;
    const hero = document.createElement("div");
    hero.style.height = "2000px";
    faint.before(hero);
  });
</script>
</body>
</html>`;
    writeFileSync(join(root, "inner-aside.html"), page);
    const result = await runFloor({ targets: [target("inner-aside.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("Below the fold faint tex");
  }, 120_000);

  test("a horizontally scrolling descendant still bands with the chosen scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .spacer { height: 2000px; }
  pre { margin: 0; overflow-x: auto; white-space: pre; }
  .faint { color: #dddddd; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <pre><code class="faint">Code faint below the fold and then a very long line that overflows horizontally</code></pre>
  <div style="height: 200px"></div>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-horizontal.html"), page);
    const result = await runFloor({ targets: [target("inner-horizontal.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings.map((finding) => finding.message).join("\n")).toContain("in main > pre > code.faint measures");
  }, 120_000);

  test("runs inside a nested scroll container are not banded with the outer scroller", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .nested { height: 100px; overflow-y: auto; }
  .tall { height: 1000px; }
  .spacer { height: 1500px; }
  .faint { color: #dddddd; }
</style></head>
<body><main>
  <div class="nested"><div class="tall"></div><p class="faint">Hidden nested faint text</p></div>
  <div class="spacer"></div>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-nested-contrast.html"), page);
    const result = await runFloor({ targets: [target("inner-nested-contrast.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a hidden run inside a nested scroll container is not measured against unpainted ground", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; }
  .nested { height: 100px; overflow-y: auto; }
  .tall { height: 150px; }
  .spacer { height: 2000px; }
  .faint { color: #dddddd; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="nested"><div class="tall"></div><p class="faint" style="margin: 0">Hidden nested faint text</p></div>
  <div class="spacer"></div>
</main></body>
</html>`;
    writeFileSync(join(root, "inner-nested-visible-band.html"), page);
    const result = await runFloor({ targets: [target("inner-nested-visible-band.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 120_000);

  test("a hidden run inside a non-chosen partial scroller is not measured against unpainted ground", async () => {
    const page = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { margin: 0; }
  body { background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  .partial { width: 200px; height: 100px; margin: 40px; overflow-y: auto; }
  .tall { height: 150px; }
  .faint { color: #dddddd; }
  .page-tall { height: 2000px; }
</style></head>
<body>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="partial"><div class="tall"></div><p class="faint" style="margin: 0">Hidden partial faint text</p></div>
  <div class="page-tall"></div>
</body>
</html>`;
    writeFileSync(join(root, "inner-partial-scroller.html"), page);
    const result = await runFloor({ targets: [target("inner-partial-scroller.html")], widths: [390], checks: ["contrast"] });
    expect(result.findings).toEqual([]);
  }, 120_000);
});

describe("collecting an inner scroller that starts scrolled", () => {
  const PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  html, body { height: 100%; margin: 0; }
  body { overflow: hidden; background: #ffffff; color: #1a1a1a; font: 16px/1.5 system-ui, sans-serif; }
  main { height: 100vh; overflow-y: auto; scroll-behavior: smooth; }
  .spacer { height: 2000px; }
</style></head>
<body><main>
  <p style="padding: 24px">Above the fold readable text.</p>
  <div class="spacer"></div>
  <p style="padding: 24px">Below the fold readable text.</p>
</main></body>
</html>`;
  let browser: Awaited<ReturnType<typeof openBrowser>>;
  beforeAll(async () => {
    browser = await openBrowser();
  });
  afterAll(async () => {
    await browser.close();
  });
  const collectAt = async (scrollTop: number): Promise<LayoutData> => {
    const tab = await browser.newPage({ viewport: { width: 390, height: 900 } });
    try {
      await tab.setContent(PAGE);
      if (scrollTop > 0) {
        await tab.evaluate((top) => {
          const main = document.querySelector("main");
          if (!(main instanceof HTMLElement)) return;
          main.style.setProperty("scroll-behavior", "auto", "important");
          main.scrollTop = top;
          main.style.removeProperty("scroll-behavior");
        }, scrollTop);
      }
      return await tab.evaluate(collectLayout, { colours: false, maxTextRuns: 4000 });
    } finally {
      await tab.close();
    }
  };

  test("records the same content coordinates as when the scroller sits at the top", async () => {
    const atTop = await collectAt(0);
    const scrolled = await collectAt(500);
    expect(scrolled.scroller).toEqual(atTop.scroller);
    expect(scrolled.runs.map((run) => ({ text: run.text, box: run.box, contrastBand: run.contrastBand }))).toEqual(
      atTop.runs.map((run) => ({ text: run.text, box: run.box, contrastBand: run.contrastBand })),
    );
  }, 60_000);
});
