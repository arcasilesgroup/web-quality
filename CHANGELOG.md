# 1.6.0

Released 2026-12-30. The cookie check reads all browser storage and recognises a site's own banner, and the contrast check no longer measures half-faded text.

## Fixed

- **`web-quality cookies` reports local storage, session storage and IndexedDB.** 1.5.0 failed to
  read them and reported none, so a clean result covered cookies and outside contacts only. A read
  the browser refuses is now a finding.
- **A site's own banner is recognised.** The banner, its buttons and the footer's Cookie settings
  are found by their role and words, or by the profile's `names`, not only by the starter's
  attributes. A disabled "necessary" checkbox is no longer a ticked purpose.
- **The contrast check takes its picture with every CSS transition finished.** It made the text
  transparent and took its picture a few frames later, while a page's own `transition` was still
  painting it, so readable text was reported as failing and the count changed from run to run.
  Pinned chrome with a transition was still painted over the text below it too. A result that used
  to vary on such a page can change.
- **The choice is read where the profile declares it**, localStorage included.
- **Contacts that start late are seen** and are never put on a button that was not pressed.
- **A state never opened is not reported as clean**, and the report names the pages opened.

## Added

- A site that keeps nothing may declare no cookie page, and `cookies.page` may be an address on
  another site of the same owner.
- `cookies.unequalButtons` records the owner's reason for unequal main buttons; the report shows
  the difference without failing.
- `--no-press` opens the page with no choice only.

## Changed

- Every connection to another origin is refused from the first press on, so checking a live site
  starts no visitor counting. The browser therefore connects directly, not through a system proxy.
- In `--json`, a state is `null` when it was not opened, and the report gains `pages`, `notes` and
  `accepted`.

# 1.5.0

Released 2026-12-29. The cookie banner kit and its real-browser check, and the starter every new website starts from.

## Added

- **The website starter (`starter/`).** A new website, ours or a client's, starts from
  `starter/`: a small Astro site that answers the 15 points of the website standard, with no
  brand and no private name. Monitoring is built and switched off, the ready profile feeds the
  privacy page, `llms.txt` and the ready check so the text and the verdict cannot disagree, and
  its README says how to start a site, what to change for a client and how our own sites add the
  Arcasiles brand kit.
- **`web-quality cookies <address>` and the starter's cookie kit.** The starter ships a banner
  without brand, shown only when `website-ready.json` declares an optional purpose: Accept all and
  Only necessary in the same shape, Configure with nothing ticked, Cookie settings in the footer,
  a 12-month choice that asks again for a new purpose, a cookie page generated from the profile
  and a placeholder that loads a map or video of another company only on a press, in English and
  Spanish. The check opens the page in a real browser with no choice, Only necessary and Accept
  all, and fails on undeclared storage or contacts, unequal main buttons, a pre-ticked purpose,
  early embeds, missing cookie-page entries, a missing footer control, a short choice and keyboard
  or screen-reader failures. The ready check's cookies point now runs that check.

## Fixed

- **Every version gets its GitHub release.** The release workflow published to npm and stopped,
  so a version had a tag and a package but no GitHub release unless somebody made one by hand.
  A separate job now creates it once npm has the version, with that version's section of
  `CHANGELOG.md` as its notes; running it again never asks npm to publish twice.

# 1.4.0

Released 2026-12-29. A ready check says, point by point, whether a website is prepared.

## Added

- **`web-quality ready <address>`.** Checks the 15 points of the website standard and answers
  `works`, `off`, `missing`, `not-needed` or `not-proven` for each, with the reason. It reads the
  live site with `GET` requests only, opens no form, changes nothing and needs no browser. Compact
  rows by default, `--json` for machines; exit `0` ready, `1` a needed point is missing or off, `2`
  a usage, profile or network error. Refusals use the AXI `error:`, `code:` and `help[]` shape.
- **The ready profile (`website-ready.json`).** Declares providers, the points a site does not need
  with their reasons, and dated proofs for what a request cannot see: a made-up error arrived, a
  visit, logs, the last watch check, accessibility from web-quality, an agent contract test, a
  green run on main, a restore. A claim without a dated proof is never reported as `works`; the
  privacy link and text, the sitemap holding every public page, a real 404, the security headers
  and the live version against `main` are read from the site.
- **The ai-geo-seo probe's rules are reused, not rewritten.** `probe.mjs` from
  `arcasilesgroup/ai-engineering` is vendored byte for byte at `src/geo-seo/probe.mjs` (built beside
  the command as `dist/geo-seo/probe.mjs`), pinned to commit `5827eb53` and sha256 `46ee23d6`; every
  report names the source, commit and hash, and a test fails if the vendored bytes change.
- **The cookies point reports not proven** until the cookie-kit part builds its real-browser check.

# 1.3.1

Released 2026-12-29. The audit asks each link once, overlaps its probes and scrolls long pages in fewer steps.

## Fixed

- **Same-origin links are probed once per run and in parallel.** The link pass asked every link on every width a page was measured at, one request after another. Answers are now shared across widths and routes in the same run, and up to six probes are in flight at once. Findings are unchanged.
- **The walk scrolls long pages in fewer, still overlapping steps.** The scroll walk moved 400 px per step; it now moves 80% of the scrollport, so a reveal observer still sees every part of the page while a long page takes fewer frames. Findings are unchanged.

# 1.3.0

An opt-in design pass with nine checks that warn and stop no merge.

## Added

- **The `design` pass, off unless a project turns it on.** `--design`, `--checks design` or
  `"design": true` in `web-floor.config.*` runs nine checks over the rendered page: capitals and
  `01` numbers, separator characters between words, nested borders, a coloured stripe along one
  side, gradients, glows and endless motion, a heading with less than 1.5 times as much space
  above as below, unequal heights of neighbouring controls, weight change on selection and more
  than one filled button per screen. Every design finding is a warning: it is printed as `warning · design`, counted in the
  summary, and the run still exits 0. Acronyms, multi-word names typed by people outside controls,
  one-colour gradients, see-through photo veils, select arrows, key caps, code, chart bars, a
  control or its face inside a bordered box and headline colour plates are never reported. Endless motion that shows a live
  state is reported apart from decoration, and animations are read under normal motion
  preferences.
- **`exceptions` in `web-floor.config.*`.** A project allows a design finding only by naming the
  check, the place (a CSS selector) and a reason. An entry with no reason is refused, and so is a
  floor check name: the floors take no exception.
- The code and the default settings name no brand and allow no capitals for labels or badges, no
  gradient and no glow.

# 1.2.2

Released 2026-12-27. A busy computer no longer hides a layout shift.

## Fixed

- **The layout shift is read after the browser has painted it.** The `vitals` check and the
  `layoutShift` in the `--json` report were read a fixed 250 ms after the fonts were ready. When the
  page's own scripts or a busy computer delayed the next frame past that, a page that shifted was
  reported with a shift of 0. The reading now waits for the frame the page still owes.

# 1.2.1

Released 2026-12-27. Overlap and contrast skip text nobody can see and tight lines whose glyphs do not touch.

## Fixed

- **Closed `<details>` answers are not measured as painted text.** The text-run collector asks the
  browser whether an element is visible, so answers hidden inside a closed `<details>` (the browser's
  `::details-content` box) no longer raise overlap or contrast findings. The other checks keep
  reading closed answers as before.
- **Overlap compares the ink of characters that share horizontal space.** When two line boxes
  overlap, the scan measures the glyph ink of the characters in the shared width, from the font's
  measured ascent and descent. Display headings with a line height under 1 no longer report
  adjacent lines whose glyphs never touch, while glyphs and controls that really overlap are still
  reported; vertical and rotated text keep their whole line box.

# 1.2.0

Released 2026-12-18. The command says who it is: `web-quality`, its version and its command tree.

## Added

- `--version` prints the full product name and version: `Arcasiles Web Quality <version>`.
- `--help --json` prints the whole command tree as JSON, in the shape the other Arcasiles binaries
  use: `product`, `binaries`, `version`, `flags` and `commands`. `--json` followed by a path keeps
  its meaning, and `--json` without one is still refused on any line that does not ask for `--help`.

## Changed

- **The command calls itself `web-quality`.** The help page, the summary line and every refusal were
  signed `web-floor`. A script that searches a log for `web-floor:` has to search for `web-quality:`.
  Exit codes, findings and the `--json` report are unchanged. `web-floor` stays installed as an alias
  of the same command, and the configuration file is still `web-floor.config.*`.

# 1.1.2

Released 2026-12-18. Contrast edge cases for page-level inner scrollers.

## Fixed

- **Nested and non-chosen vertical scroll containers are not contrast-measured against unpainted
  ground.** Runs whose nearest vertical scroll container is a nested scroll container or a
  non-chosen scroller (for example a partial scroller that does not anchor to viewport edges) are
  excluded from contrast banding, because the pass scrolls only the window and the chosen
  page-level scroller. Previously those runs fell into the window bands and could be sampled at
  their un-scrolled layout coordinate against pixels that were not their ground.
- **The chosen page-level scroller's own `clip-path`/legacy `clip` no longer drops its scrollable
  content.** Its direct text now follows the descendant rule: the scroller's own clip moves with
  its viewport rather than with the content scrolled into view, so it is not applied at collection
  time. Its cross-axis `overflow: hidden`/`clip` and non-chosen or non-scroller elements' own
  `clip-path`/legacy `clip` still apply.

# 1.1.1

Released 2026-12-18. Generalized clipping, browser-default colour baselines and inner-scroller
contrast.

## Fixed

- **Painted text and boxes respect the browser's clipping model.** Text lines and painted boxes
  are intersected with the clipping boxes that actually reach them: `overflow: hidden` and
  `overflow: clip` (and `contain: paint`), `clip-path` basic shapes (`inset`, `circle`, `ellipse`,
  `polygon`) and legacy `clip` on positioned boxes. A `circle()`/`ellipse()` without a radius now
  defaults to `closest-side`, `closest-side`/`farthest-side` are resolved per axis on ellipses
  instead of collapsing a radius to zero, legacy `clip` is ignored on static boxes, a `clip-path`
  or legacy `clip` reaches the whole ancestor subtree, an ancestor's `clip-path` or overflow clip
  stops at the chosen page-level scroller so content scrolled into view inside it is not dropped
  while the chosen scroller's own cross-axis `overflow: hidden`/`clip` and nested or non-chosen
  scroll containers still apply their clips, and an overflow clip stops at a positioned
  descendant's containing block so a fixed or absolutely
  positioned descendant, and the content inside it, that escapes an overflow ancestor is still
  collected. A box that scrolls (`overflow: auto`/`scroll`) is not treated as clipping its
  content.
- **User-agent-drawn colours are not page palette drift.** The token pass measures the browser's
  own baseline for unstyled form controls and the UA-painted elements (`option`, `optgroup`,
  `fieldset`, `hr`, `dialog`, `mark`) in an empty iframe, mirroring the element's `disabled`
  (including a disabled fieldset), `readonly`, `multiple`, `size` and `open` state and the page's
  used `color-scheme`. A colour, background or border equal to that baseline is not reported; an
  authored colour that differs from it is still named.
- **Contrast bands scroll a page-level inner scroller.** When the document scrolls inside `body`
  or inside a top-level `main`/app-shell element that lies within the viewport, anchors to at least
  two viewport edges and is not nested in another scroll container, the contrast pass discovers
  the largest such scroller, bands its content and scrolls it per band, mapping each band to the
  capture coordinates. The page walk scrolls that scroller too, pre-existing inner scroll offsets
  are reset, scrolling is forced instant, runs inside nested vertically scrolling containers are not
  banded with it, and off-viewport contrast failures in those layouts are now measured.

# 1.1.0

Released 2026-12-17. `--dir` measures a built folder as a served site.

## Changed

- **`--dir` serves the folder over loopback HTTP instead of opening `file://` URLs.** A `--dir`
  run starts a temporary HTTP server on `127.0.0.1` at an ephemeral port and stops it when the run
  ends, so absolute asset paths, ES modules and `fetch` resolve as they do on a deployed site and
  a built SPA measures as its rendered page instead of an empty shell. The server serves only
  files under the named folder and refuses paths that escape it. A broken link under `--dir` now
  reads "answered HTTP 404" rather than "not a file on disk".
- **`index.html` pages are named by their route.** An `index.html` is labelled `/` at the root or
  `/<folder>/` below it, and any other page keeps its path, so a client router sees its canonical
  route; the page keys in `--json` and `--baseline` change accordingly.

# 1.0.2

Released 2026-12-17. One accuracy fix for the alignment pass.

## Fixed

- **A single-glyph figure counts as ink for alignment.** The alignment pass located the first
  line a card paints from text nodes of two characters or more, so a stat card whose figure is
  one glyph ("7" years beside "120" projects) was measured from the label under its figure and
  reported as starting lower than its neighbours. Any text node with a visible character now
  counts when locating the first line a container paints for alignment, and as part of the
  lines of an element that is already measured; empty and whitespace-only nodes still do not.
  An element whose own text is a single glyph is still not measured as its own run by the
  contrast and overlap passes. A card that really is inset is still reported.

# 1.0.1

Accuracy for the three false-positive classes that turned a clean site red, kept deliberately
narrow. The checks that remain are not weakened: real token drift, real overlaps and real contrast
failures still fire.

## Fixed

- **Translucent colours are read truthfully.** The token pass used to round-trip every computed
  colour through a 1×1 canvas and keep only its RGB hex. Canvas stores premultiplied pixels, so
  `rgba(39, 39, 39, 0.16)` came back as `#252525` and `rgba(245, 245, 245, 0.18)` as `#f4f4f4`:
  neighbouring hexes that were never declared. Computed sRGB colours are now parsed with their
  alpha preserved (`color(srgb ...)` included), other CSS Color 4 spaces are converted opaque,
  and a translucent derivation of a declared token is accepted while any other painted colour is
  still reported. Border colours are collected only when the border is painted.
- **Unambiguously non-painted text is not collected.** Descendants of `aria-hidden="true"`,
  `display: none`, `visibility: hidden`, effective `opacity: 0`, and the standard visually-hidden
  sr-only pattern (a 1px box that clips its own content) no longer contribute text runs to
  overlap, contrast or alignment; `display: none`, `visibility: hidden`, effective `opacity: 0`
  and the visually-hidden pattern also stop contributing painted colours. Colours painted by
  descendants of `aria-hidden="true"` are still collected, while the element carrying the
  attribute is skipped, so palette drift on decorative layers is reported. This removes the
  duplicate-label overlap and contrast findings caused by an `aria-hidden` layer over accessible
  controls.
- **Contrast measurements are deterministic cold and warm.** Before colour collection the pass
  waits for fonts, images (including lazy images made eager after the walk), background art,
  finite animations and a stable layout; before contrast sampling it re-checks fonts, finite
  animations and layout stability. Both wait for a presented frame after every scroll and style
  change instead of sleeping a fixed 60ms. A cold browser no longer reports the extra findings
  that disappeared on a second run.

## Known limitations

The limitations 1.0.1 leaves in place, with the conditions each one applies to, are listed under
[Known limitations](README.md#known-limitations); they are tracked as follow-ups rather than
modeled in 1.0.1.

# 1.0.0

The measurement engine ships as its own package, from its own repository. It is the same
engine that measured pages inside AI Engineering; what changed is where it lives and what a
consumer has to do to run it.

## Added

- `@arcasiles/web-quality`, published to npm, Apache-2.0, usable without any other Arcasiles
  product: `npx @arcasiles/web-quality measure <url>` runs on a clean machine with no
  configuration.
- A browser pinned through the toolchain: the Chromium build the `playwright-core` version pins,
  and no other. A machine whose Playwright cache does not hold it downloads it once, on the first
  run, with a one-line message. The machine's own Google Chrome is never launched.
- `measure <url>` on the command line — the shape a README can show. It is
  `--base <url> --routes <url>`: it measures the page at that URL, and a URL that answers an HTTP
  error exits 2 rather than passing.
- `web-quality` as a second command name beside `web-floor`. One binary, two names.
- `dist/` as what the package ships: two bundles (the command and the library entry point) and
  the type declarations that describe them. `src/` no longer ships.
- `playwright-core` and `axe-core` as ordinary dependencies. They were peer dependencies while
  the package was private; a package a reader runs with `npx` has to install what it needs.
- A release path that publishes on a version tag with npm trusted publishing: OIDC, no stored
  publish token, `--provenance`, `--access public`.
- CI on every pull request: types, lint, the suite that needs no browser, the measurement suite
  in a real browser with the built command run on Node 22.18.0, the built command run from an
  empty browser cache so it installs and launches the pinned Chromium, gitleaks, and two contract
  tests — what the packed tarball carries, and what the release workflow is allowed to do.

## Changed

- Node 22.18.0 is the floor, where a `web-floor.config.ts` loads without a flag. The release
  workflow's own floor is the 22.14.0 npm trusted publishing requires.
- The command line is parsed by `src/args.ts`, so every refusal is a test rather than a run
  somebody has to remember to try. The messages a reader sees for a command-line mistake are
  unchanged.
- A `web-floor.config.*` is read strictly: a key other than `base`, `routes`, `widths` and
  `storageState` is refused with exit 2, naming the file, the key and the key that was probably
  meant, and so is a `base` that is not an absolute http(s) URL — even when the command line names
  its own target. A config that loaded under `@arcasiles/web-floor` with an extra key or a relative
  base now stops the run instead of measuring a page nobody listed.
- A page carrying more than 4000 runs of text gets a failing `coverage` finding from the two
  passes that read them, `contrast` and `overlap`, carrying the cap and the number of runs left
  unmeasured. `--baseline` fails the run for exactly the reports it compares when either side's
  anchors — this run's or the baseline's — were cut short, and the anchors written by `--json`
  carry that count and the ceiling under `measurements.truncation`, so the JSON alone reports the
  truncation without failing the run. Each page report written by `--json` names the pass that
  produced it, `measure` or `reflow`, so `--baseline` pairs a report with the entry of the same
  page, width and pass, and prints the reports it has no entry for instead of leaving them out of
  the comparison silently. A run that selected only passes reading something else, and a page under
  the ceiling, are unchanged.
- A baseline is read and validated before anything is measured, so a run that cannot compare
  spends no measurement: a file that cannot be read, JSON that does not parse, `pages` that is not
  an array, and an entry that does not record a page, a width, a pass, its anchors and any
  truncation numbers — which is every entry a `@arcasiles/web-floor` baseline wrote — each stop the
  run with exit 2, naming the file and the entry. A refused baseline is never half-compared, and
  because the run stops before any page is opened, it writes no `--json` either. Re-record a
  web-floor baseline once with this version's `--json`.
- The README, CONTRIBUTING, SECURITY and NOTICE documents describe a published package instead
  of a private folder inside another repository.

## Provenance, stated plainly

`1.0.0` is the bootstrap release: npm cannot attach a trusted publisher to a package that does
not exist yet, so the first version is published by the maintainer from an interactive
`npm login` with two-factor authentication, and it carries no attestation of its own. Every
release after it is published by `.github/workflows/release.yml` with provenance, which
`npm audit signatures` and `npm view @arcasiles/web-quality dist.attestations` can verify.

## History

This package began as `@arcasiles/web-floor` inside
[arcasilesgroup/ai-engineering](https://github.com/arcasilesgroup/ai-engineering), private and
unpublished. It moved here with its commit history and its browser suite intact.
