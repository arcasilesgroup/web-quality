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
- **Contrast measurements are deterministic cold and warm.** The pass waits for fonts, images
  (including lazy images made eager after the walk), finite animations and a stable layout before
  colour collection and before contrast sampling, and waits for a presented frame after every
  scroll and style change instead of sleeping a fixed 60ms. A cold browser no longer reports the
  extra findings that disappeared on a second run.

## Known limitations

These are tracked as follow-ups rather than modeled in 1.0.1:

- Generalized clipping and occlusion beyond the rules above are not modeled. Text clipped by
  `overflow`/`clip-path`/legacy `clip`, positioned descendants that escape an overflow container,
  and text hidden behind an opaque overlay or fixed chrome (such as a fixed cookie banner over
  body text) are still collected and can still be reported as overlaps or measured against the
  visible pixels.
- Off-viewport text inside a page-level inner scroller (`body`/`main` scrolling instead of the
  window) is collected for run/token checks but the contrast band pass only scrolls the window.
- Browser-drawn form-control colours (default input borders such as `#767676`, disabled/GrayText
  states, dark `color-scheme` palettes, and UA-drawn elements such as `hr`/`fieldset`) are
  collected like any other painted colour unless the element is hidden by the rules above. An
  authored colour equal to a UA default is indistinguishable from it.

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
