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
