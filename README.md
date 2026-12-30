# @arcasiles/web-quality

Measure a rendered web page and get numbers back: the contrast a reader actually gets, the box a
finger actually gets, the links that do not answer. No model and no telemetry. Some floors hold to
WCAG numbers; the opt-in design pass states plainly what it saw for a person to confirm or except.
A run starts one navigation per page at each width it measures plus one for the reflow pass, a HEAD
per same-origin page link at each width (a GET when the server answers 405), and the one-time
download of its pinned browser on a machine that does not hold it yet. The page itself loads
whatever it references, third-party scripts and fonts included, as it does in any browser.

It also answers whether a live website is prepared, point by point: `web-quality ready <address>`
below, and proves a site's cookie banner and consent in a real browser: `web-quality cookies` below.

```bash
npx @arcasiles/web-quality measure https://www.w3.org/WAI/
```

Nothing to configure. The first run on a machine downloads the Chromium build its Playwright version
pins, once, into Playwright's cache; every later run, and any machine that already holds that build,
downloads nothing.

```console
$ npx @arcasiles/web-quality measure https://www.w3.org/WAI/
FAIL https://www.w3.org/WAI/ @320px
     overlap · https://www.w3.org/WAI/ @320px · ul > li:nth-of-type(1) > a "Skip to Content" prints
     over ul > li.opt:nth-of-type(3) > a "All Translations" (77×4px shared)
…
web-quality: 254 problem(s) across 5 page measurement(s). Fix the page; there is no waiver.
```

Five measurements: the four default widths, and the reflow pass at 320px. The counts are the page's
on the day this was run; the page changes, and so do they.

Exit code `0` means nothing to fix, `1` means at least one defect, `2` means the command line or
the page could not be read. Every finding names the page, the width, the measurement and the floor
it missed. The floors are never waived and nothing is suppressed; only a project's
`web-floor.config.*` can allow a design warning, naming the check, the place and a reason.

## Install

```bash
npm install --save-dev @arcasiles/web-quality
```

The command is `web-quality`. The package also installs `web-floor`, an alias that runs the same
command: the tool shipped inside AI Engineering under that name first, and the alias keeps a script
that already calls it working. The help page and every message say `web-quality`, whichever name
started the run. The project's configuration file keeps its name, `web-floor.config.*`.

## Three ways to say what to measure

```bash
# one served page — the form a README shows
npx web-quality measure http://127.0.0.1:4399/

# a running build, one route per page (serve the BUILD, not a dev server)
npx web-quality --base http://127.0.0.1:4399 --routes / /about /pricing

# a folder of built HTML, served over local HTTP
npx web-quality --dir dist
```

`measure <url>` is exactly `--base <url> --routes <url>`: the page at that URL and no other. A page
that is not there is an error (exit 2), never a silent pass. `--base` on its own measures `/`, the
root of the origin, unless `--routes` names the pages. `--dir` serves the folder from a loopback
server on a free port for the run, so absolute asset paths, ES modules and `fetch` resolve as they
do on the deployed site; the server stops when the run ends. Each page is named by its route: an
`index.html` is `/` at the root or `/<folder>/` below it, any other file its own path.

## What it measures

| Pass | What it measures | The floor |
|---|---|---|
| `contrast` | text against the ground actually painted behind it, sampled from a screenshot taken with the glyphs made transparent and every CSS transition finished | WCAG 2.2 AA: 4.5:1, or 3:1 when large (`--aaa` asks 7:1) |
| `links` | every same-origin page link, asked for the answer it gives from an anonymous probe, plus a fragment on the page being measured; the probe never fetches another origin | no HTTP 4xx or 5xx (a protected 401 or 403 counts as existing), no missing file, and the fragment on an id that page carries |
| `overlap` | glyph rectangles of one run printed over another's | none: any shared paper is a finding |
| `touch-target` | the box a finger actually gets, stretched links included | WCAG 2.5.8: 24×24 CSS px; targets inline in a sentence and undersized targets with a clear 24px circle are exempt, and a native control under 24px is a warning to confirm |
| `alignment` | like containers in one row, by where their first ink starts relative to their own top edge | 1px of tolerance across a row |
| `reflow` | sideways scroll at 320px, with and without WCAG 1.4.12 text spacing; horizontal clipping under `overflow: hidden` | none |
| `tokens` | the colours the page paints, when `--tokens` names a DTCG file; the pass is off without one | every colour the page paints is in the tokens file; a translucent derivation of a declared token is accepted |
| `vitals` | cumulative layout shift for the load; largest contentful paint reported, never gated | CLS 0 |
| `axe` | axe-core's WCAG 2.0, 2.1 and 2.2 A and AA rules, at every width and again in forced colours | axe's own thresholds |
| `design` | opt-in, off by default: capitals and `01` numbers, separator characters between words, nested borders, a coloured stripe on one side, gradients, glows and endless motion, heading spacing, unequal heights of neighbouring controls, weight change on selection, and more than one filled button per screen | none: every design finding is a warning to confirm, so it never fails a run |

`--checks <name…>` selects passes; `--widths` defaults to `320 390 820 1440`, and the reflow pass
always runs at 320 whatever the widths are.

Every pass reads one collector, which stores at most 4000 runs of text so a pathological page
cannot hang the pairwise overlap scan. `contrast` and `overlap` are the two passes that read those
runs, so a page that reaches the ceiling gets a failing `coverage` finding from whichever of them
this run selected, carrying the cap and the number of runs left unmeasured. The passes that read
something else — `links`, `touch-target`, `alignment`, `reflow`, `tokens`, `vitals`, `axe`, `design` —
measured the whole page and report nothing about the ceiling.

The anchors `--json` writes carry the same numbers under `measurements.truncation` — the runs left
unmeasured and the ceiling that produced it — so a reader of the JSON can see that the anchors are
a prefix and not the page. Each page report there also names the pass that produced it, `measure`
or `reflow`, because a default run writes two reports at 320px, and `--baseline` requires that
field: a file whose entries do not name a pass — any baseline written by `@arcasiles/web-floor` —
is refused before anything is measured rather than half-compared, and has to be re-recorded with
`--json` from this version. A file that cannot be read or parsed, or an entry missing a field the
comparison reads, stops the same way.
`--json` on its own reports the truncation and changes no exit code. `--baseline` pairs a report
with the entry of the same page, width and pass, compares the anchors, and fails the run for
exactly the reports it compares when either side's anchors were cut short — the 320px reflow report
included. A report with no entry in the baseline is printed as such rather than left out of the
comparison in silence.

## Options

| Flag | What it does |
|---|---|
| `--dir <folder>` | measure every `.html` file below this folder, served over a temporary local HTTP server |
| `--base <url>` | measure routes of a running server |
| `--routes <path…>` | routes to measure with `--base` (default: `/`) |
| `--widths <px…>` | viewport widths (default: `320 390 820 1440`) |
| `--checks <name…>` | passes to run (default: every pass except the opt-in `design` pass) |
| `--design` | turn on the opt-in design pass beside the default passes |
| `--aaa` | hold text to AAA (7:1, or 4.5:1 when large) instead of AA |
| `--json <path>` | write every finding, and each page report with the pass that produced it, its width and every run of text |
| `--baseline <path>` | how many text runs moved since that JSON was written; fails the run only when either side's anchors were cut short by the text-run ceiling |
| `--tokens <path>` | a DTCG tokens file; every colour the page paints that it does not define is a finding |
| `--quiet` | print only the findings and the summary |
| `--version` | print the product name and version: `Arcasiles Web Quality <version>` |
| `--help` | the full usage page; with `--json` and no path, the command tree as JSON |

`web-quality --help --json` prints one JSON document for a program: `product`, `binaries`, `version`,
the measure command's `flags`, and one entry per command in `commands`, with its `name`, `usage`,
`description`, `audience`, `subcommands`, `flags` and `note`. A flag is its `name`, its `description`
and, when it takes one, the `value` it expects. The tree and the usage page are read from the same
table.

## A project can declare what it measures

`web-floor.config.json` (or `.js`, `.mjs`, `.ts`) in the working directory is read on every run:

```json
{
  "base": "http://127.0.0.1:4399/",
  "routes": ["/", "/about", "/pricing"],
  "widths": [390, 1440],
  "storageState": ".auth/state.json",
  "design": true,
  "exceptions": [
    { "check": "side-stripe", "place": ".settings-row", "reason": "the settings list marks the current row" }
  ]
}
```

Its base URL and route list apply when the command line names no target, its widths unless
`--widths` is given, and its optional `storageState` file always. A flag overrides only the field it
names: `--base` still picks up the config's routes and session. A key it does not declare is refused
by file and by key, with the key that was probably meant, and so is a `base` that is not an absolute
http(s) URL — the file is named, not a flag the file's author never typed. The storage state is the
project's own Playwright session — the cookies a signed-in browser carries, never credentials this
engine writes — so keep it out of git and never commit it.

Links are probed in their own anonymous context, so a link such as `/logout` can never act with
your session.

## The opt-in design pass

The `design` pass is off unless something turns it on: `--design`, `--checks design`, or
`"design": true` in `web-floor.config.*`. `--checks` overrides the config's switch. Nothing in the
code or the default settings names a brand or allows capitals for labels or badges, a gradient or a
glow; a page with them is reported until the project's own `web-floor.config.*` excuses them.

Every design finding is a `warning` (`warning · design · <page> @<width>px · ...`): it is printed
and counted, the summary ends `, N warning(s) to confirm`, and the run exits 0. The nine checks are:

1. `capitals` — text in capitals by `text-transform: uppercase` when the source holds a lowercase
letter, text typed in capitals (a single word anywhere, or a multi-word label in a control), a
zero-padded number such as `01`, and a small label over a heading. Acronyms (up to five letters,
such as `ACID`), multi-word names typed by people outside controls, and words in `code`, `pre`,
`kbd`, `samp` or SVG are not reported. A label belongs only to a heading in its own section,
article, main, li or dialog.
2. `separators` — `·`, `|` or `•` joining words; a heading whose every part holds two or more
words is left alone.
3. `nested-borders` — a four-sided bordered box inside another; a control, the face inside a button
or label, a key cap, code, a chart and a table cell are left alone.
4. `side-stripe` — a vivid left or right border of 2px or more that is wider than the opposite
side, a painted absolutely positioned `::before` or `::after`, a thin inset shadow, or a thin child
box pinned to the side of its row at least half the row's height. Only a vivid colour counts.
5. `decoration` — a gradient of two or more colours, a coloured glow, and endless animations.
One-colour gradients, a see-through gradient veiling a photo (an image, video, picture, canvas or
a CSS background photo), a `select` arrow, masked elements, key caps and chart bars are left
alone. An endless
animation that shows a live state (`role="status"`, `aria-live`, a progress bar, or a `live`,
`recording`, `spinner`, `loading`, `progress`, `pending`, `busy` or `status` class) is reported
apart from decoration; animations are read under normal motion preferences, so a loop gated behind
`prefers-reduced-motion: no-preference` is still reported.
6. `heading-spacing` — an `h2` or `h3` with less than 1.5 times as much space above it as below it
(with more than 8px below).
7. `control-heights` — two or more surfaced controls side by side whose heights differ by over
1px.
8. `selection-weight` — a selected item (`aria-selected`, `aria-current`, `aria-pressed`,
`aria-checked`, `data-state`, `:checked`) whose font weight differs from an unselected item of the
same tag in the same parent or in a neighbouring item of the parent's tag.
9. `filled-buttons` — two or more primary buttons of one fill colour sharing a screen; a fill is
primary when it is vivid or stands at least 3:1 against its ground.

### Exceptions

A project allows a design finding only in its `web-floor.config.*`, naming the check, the place (a
CSS selector) and a reason. An entry with no reason, an unknown check, or a floor check name is
refused (exit 2): the floors take no exception. An exception silences only its own check, and only
for elements inside its selector.

## Check whether a site is ready

```bash
npx @arcasiles/web-quality ready https://example.com/ --profile website-ready.json --repo .
```

`ready <address>` checks the 15 points of the website standard and says for each whether it works,
is off, is missing, is not needed or is not proven, and why. It reads the live site with `GET`
requests only, opens no form, changes nothing and needs no browser except for the cookies point,
which opens the page in the pinned Chromium when the profile declares its `cookies` section. Points 5 and 6 (Google and
Bing, AI answers) reuse the rules of ai-geo-seo's probe instead of rewriting them: `probe.mjs` is
vendored unchanged at `src/geo-seo/probe.mjs` (built beside the command as
`dist/geo-seo/probe.mjs`), pinned to ai-engineering commit `5827eb53` with sha256 `46ee23d65d78`,
and every report names the source, commit and hash. A test fails if the vendored bytes change, so
both tools keep the same rules.

The profile is a small JSON file in the site's repository, read by `--profile <file>` or from
`website-ready.json` inside `--repo <folder>` (default `.`, checked out on `main`):

| Key | What it declares |
|---|---|
| `site`, `owner` | the names the privacy text must mention |
| `providers` | `errors`, `logs`, `watched`, `visits`: a name or `{ name, region, marker }`; the home page must declare the provider's name (or `marker`) for errors and visits |
| `notNeeded` | a point id mapped to the reason the site does not need it; only points the standard allows can be marked not needed |
| `proofs` | a real `YYYY-MM-DD` date for what a request cannot see: `errors`, `logs`, `watched`, `visits`, `accessibility`, `agents`, `checks`, `restore` |
| `privacy` | the privacy page path, such as `/privacy` |
| `version` | `{ url, field? }` of the live version file, compared with the commit on `main` |
| `steps` | `{ file, headings? }` of the written runbook; headings default to Publish, Go back, Repair, Who is told |
| `cookies` | `{ page, choice, necessary, necessaryHosts, purposes, embeds }`: the cookie page, the choice cookie (12 months), what is kept without a choice, the hosts contacted without a choice, and every optional purpose, its hosts and its storage |

A point the profile only claims, with no dated proof, is never reported as `works`. A point the
standard lets a site skip is `not-needed` only with its reason written in `notNeeded`. The cookies
point opens the page in a real browser when the profile declares its `cookies` section and runs the
same check as `web-quality cookies`; a site that needs no banner and declares no embed marks
`cookies` not-needed with its reason. A point is `off` when the profile declares it but the live
site does not show it, or when the live version is behind `main`. Unknown profile keys, an unknown
or never-skippable point, a bad date and a contradiction are refused (exit 2) by field name.

```console
$ web-quality ready https://example.com/
target: https://example.com/
ready: true
readiness: 10/15 points work, 5 not needed, 0 off, 0 missing, 0 not proven
points[15]{id,status,why}:
  errors,works,Sentry on the page; a made-up error arrived on 2026-12-29
  …
rules: same as the ai-geo-seo probe: unchanged copy of skills/ai-geo-seo/scripts/probe.mjs at commit 5827eb53, sha256 46ee23d65d78515d24eb8c532ca6cacae2d5fb2a0ca6fd037645d40308d3a264
help[3]:
  Run `web-quality ready https://example.com/ --json` for the report as JSON
  Fix every point that is missing or off, then run the check again
  Run `web-quality ready --help` for flags, the profile shape and exit codes
```

`--json` prints the report as JSON (`schema`, `target`, `ready`, `summary`, `points` and `rules`);
`--quiet` prints only the summary and the points that are not `works` or `not-needed`. Exit `0`
means ready, `1` a needed point is missing or off, and `2` a usage, profile or network error.
Refusals print `error:`, `code:` and `help[]` on stdout, or an `error` object with `--json`.

## Check a site's cookie banner

```bash
npx @arcasiles/web-quality cookies https://example.com/ --profile website-ready.json
```

`cookies <address>` opens the page in the pinned Chromium three times: with no choice, after
Only necessary and after Accept all. It records every cookie, local/session/IndexedDB entry and
outside request and compares them with the profile's `cookies` declaration, and it fails when:

- anything undeclared is stored or contacted in a state that does not allow it, or the browser
  refuses to read the page's storage;
- Accept all and Only necessary differ in size, colour or shape, unless the profile records the
  owner's decision, or a label is not the page language's word or the profile's name for it;
- a purpose arrives ticked in Configure, or Configure has no Save button;
- the choice is not kept for 12 months, or the banner asks again on reload;
- Cookie settings is not in the footer, or it cannot reopen the banner with the keyboard;
- a map or video from another company loads before its placeholder is pressed;
- the cookie page leaves out a declared storage entry, purpose or provider;
- the banner fails axe's WCAG A/AA rules or cannot be reached and used with the keyboard;
- the page shows a banner with no optional purpose, or no banner when one is declared.

**Checking a live site counts no visit after a choice.** Before the first press on the site, every
connection to another origin is cut and new ones are refused, so analytics that waits for consent never reaches
its provider. What is contacted before any press reaches it, as any visit does. The price: storage
that another company's script would set after consent is not seen, and the report says so. An
analytics endpoint proxied through the site's own origin is not blocked. The browser connects
through a local gate that does this, so a system proxy is not used. `--no-press` opens the
page with no choice only and presses nothing.

**What it does not see.** It opens the home page and reads the cookie page's text; it names both in
`pages`. It watches the home page for at least 3 seconds after each load or press, and until no new
request starts for 1 second, at most 10 seconds, so later storage and contacts are missed. A state
that was not opened reads `not opened` (`null` in `--json`), never as clean. A choice kept in
`localStorage` has no expiry, so its 12 months cannot be proven and `notes` says so.

The banner and its controls are recognised by the starter's `data-cookie-*` attributes, or as a
visitor finds them: a dialog or region that names cookies, buttons such as Accept all, Reject all
or Personalizar, and the footer's Cookie settings. `names` in the profile gives other words.

The profile's `cookies` section names `page`, `choice` (`name`, `months: 12`), `necessary`,
`necessaryHosts`, `purposes` (`id`, `name`, `hosts`, `storage`) and `embeds` (`id`, `provider`,
`kind`, `title`, `src`, `hosts`). Every storage entry is `{ name, type, provider, purpose,
duration }`, with `type` one of `cookie`, `localStorage`, `sessionStorage` or `indexedDB`; the
choice is read from the type declared for its name. A purpose's checkbox is the one whose value is
its `id` or whose label holds its `name`.

- `page` is a path, or an `https` address when the page lives on another site of the same owner. A
  site that declares no storage, purpose or embed may leave it out.
- `names` is optional: `{ banner, accept, necessary, configure, save, settings }`, each a text or
  a list of texts.
- `unequalButtons` is optional: `{ reason, date }`, the owner's decision to keep Accept all and
  Only necessary unequal. The report lists the difference under `accepted` and does not fail.

The starter ships the matching banner, cookie page and outside-content placeholder; see its
[README](starter/README.md). `--json` prints the report as JSON. Exit `0` all rules hold, `1` a
rule is broken, `2` a usage, profile or browser error.

## Start a new site

`starter/` is the one starting point for a new website, ours or a client's: a small Astro site
that already answers the 15 points, with a `website-ready.json` profile, a privacy page and a
cookie page fed from it, a cookie banner that appears only when the profile declares a purpose,
a placeholder for maps and videos of other companies, tests, a GitHub workflow and `RUNBOOK.md`
for publishing, going back and repairing. Copy it
into the new repository and follow its [README](starter/README.md): a few steps start a site,
and one section lists what changes for a client. For our own sites the README says how to add
the Arcasiles brand kit, its privacy notice component included.

## In CI

```yaml
- run: npx @arcasiles/web-quality --dir dist
```

The command needs a page it can open: build first, then measure. The first run on a runner downloads
the pinned Chromium into Playwright's cache, which a CI cache can keep between runs. A Google Chrome
the image ships is never used.

## What it needs

- **The pinned browser, and no other.** It launches the Chromium build pinned by the
  `playwright-core` version this package depends on, so one version of this package measures with
  one engine on every machine. If Playwright's cache does not hold that build, the first run
  downloads it once, with a one-line message. The machine's own Google Chrome is never launched. A
  machine with no network and an empty cache cannot measure: copy the pinned build into
  Playwright's cache from a machine that has it.
- **Node 22.18.0 or newer**, or Bun. 22.18.0 is the first Node 22 that loads a
  `web-floor.config.ts` without a flag. `playwright-core` and `axe-core` arrive as ordinary
  dependencies; nothing else has to be installed.

## Why the measurements are these measurements

- **The ground is sampled, not inferred.** A token system cannot predict the colour of a photograph
  under a caption. The screenshot is taken with `-webkit-text-fill-color: transparent`, which is
  paint-only: no box moves, and the crop holds ground and nothing else. Each crop's fifth percentile
  against the ink is used, so grain does not read as a defect and a dark patch under a heading still
  does.
- **Glyph ink, not font boxes.** Boxes overlap constantly and mean nothing. When two line boxes
  overlap, the characters that share horizontal space are compared by the ink their font paints,
  so a display heading whose line height is under 1 does not report lines whose glyphs never
  touch; vertical and rotated text keep their whole line box.
- **Two device pixels per CSS pixel.** At 1×, antialiasing fuses ink and ground into the same
  colours exactly when they are close — the case a contrast floor exists to catch.
- **Bands, never one tall capture.** A tall page times a 2× scale runs past the compositor's texture
  limit and comes back stitched, and every coordinate then points at a pixel it does not describe.
- **Pinned chrome never moves the document.** `position: fixed` chrome is hidden, not returned to
  static: it is out of flow, so static would push the whole document down after the coordinates
  were collected, which reports a misaligned page nobody has. `position: sticky` chrome is already
  in flow, so it is returned to static and simply stops painting over the band.
- **CLS is measured for the load only**, before the page is walked, and LCP is never a gate: a shared
  runner's CPU jitter makes a millisecond budget red on Tuesday and green on Thursday.

## Known limitations

- **Non-painted text is modeled for unambiguous clipping.** `aria-hidden` subtrees,
  `display: none`, `visibility: hidden`, `opacity: 0`, the standard 1px visually-hidden/sr-only
  pattern and content inside a closed `<details>` are not collected as text runs. Text and painted boxes are also clipped to the boxes that hide them:
  `overflow: hidden`/`clip` (and `contain: paint`), `clip-path` basic shapes (`inset`, `circle`,
  `ellipse`, `polygon`, with `circle()`/`ellipse()` radii defaulting to `closest-side` and the
  `closest-side`/`farthest-side` keywords resolved per axis), and legacy `clip` on positioned
  boxes. A `clip-path` or legacy `clip` reaches the whole ancestor subtree; an ancestor's
  `clip-path` or overflow clip stops at the chosen page-level scroller so content scrolled into
  view inside it is not dropped, and the chosen scroller's own `clip-path` or legacy `clip` is not
  applied to its scrollable content — neither its direct text nor its descendants — for the same
  reason. The chosen scroller's own cross-axis `overflow: hidden`/`clip` still applies, and clips
  from nested or non-chosen scroll containers still apply. An overflow clip also stops at a
  positioned descendant's containing block, so a fixed or absolutely positioned descendant, and
  the content inside it, that escapes an overflow ancestor is still collected. A box that scrolls
  (`overflow: auto`/`scroll`) keeps its content addressable instead of clipping it. Text
  behind an opaque overlay or fixed chrome (such as a fixed cookie banner over body text) is not
  modeled, so it can still be collected as painted text and reported as overlaps or measured
  against the pixels that cover it.
- **Contrast bands scroll the window and a page-level inner scroller.** When the document scrolls
  inside `body`, or inside a top-level element that lies within the viewport, touches at least two
  viewport edges (allowing persistent chrome such as a header or sidebar) and is not nested in
  another scroll container, the contrast pass picks the largest such scroller and scrolls it band
  by band like the window, so off-viewport runs inside it are measured. The page walk scrolls it
  too, so reveal-on-scroll content inside it is collected, and a pre-existing inner scroll offset
  is reset before coordinates are read. Runs whose nearest vertical scroll container is a nested
  container or a non-chosen scroller (for example a partial scroller that does not anchor to
  viewport edges) are not contrast-measured at all: the pass scrolls only the window and the
  chosen page-level scroller, so it never bands content inside a container it cannot scroll
  against unpainted ground.
- **Browser-drawn colours are excluded for known UA-painted elements.** An unstyled control or
  UA-painted element (`input`, `textarea`, `select`, `option`, `optgroup`, `button`, `fieldset`,
  `hr`, `dialog`, `mark`) whose computed ink, background or border equals the browser's own
  default for the same state (`disabled`, including a disabled fieldset, `readonly`, `multiple`,
  `size`, `open`) and used `color-scheme` is not reported as page palette drift. An authored
  colour equal to a UA default is indistinguishable from it and is skipped with it.
- **An element whose own text is a single glyph is not measured as its own run.** A text node
  holding one visible character still counts as ink for `alignment` (the first line a container
  paints, and the lines of an element that is already a run), but an element whose own text is
  only that glyph is not collected as a run, so `contrast` and `overlap` do not measure it.

## Development

Setup, the two test suites and the release process are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Apache-2.0. Third-party components are attributed in [NOTICE.md](NOTICE.md).
