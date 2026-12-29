# Contributing

This document covers the rules that are not deducible from the code. Everything else — what a
pass measures, why the floor is the floor, how a finding is worded — the source and its tests
teach, and the README states for a reader.

## Ground rules

- **Never bypass a git hook or a check**: no `--no-verify`, no `-n`, no `HUSKY=0`.
- **Never silence a linter or the type checker**: no `oxlint-disable`, no `@ts-ignore`, no
  narrowing that only satisfies the compiler.
- **No secrets, no personal data, no machine-specific absolute paths** in any file.
- **The floors take no exception.** A floor finding is fixed in the page or it fails the run. Only
  the opt-in design pass allows a warning to be silenced, by naming the check, the place and a
  reason in the project's `web-floor.config.*`; a feature request for anything wider is a change to
  what this tool is, and needs the maintainer. Design fixture pages live in
  `tests/design-fixtures.ts`.
- **Green gate before "done"**: show the output of the command that proves it.

## Setup

```bash
bun install
bun run typecheck     # tsc --noEmit
bun run lint          # oxlint, warnings fail
bun test              # no browser: the command line, the wording, the decoder, the package
bun run test:browser  # the measurements in a real browser, and the built command on Node
bun run build         # dist/: the two bundles and their declarations
```

Bun runs the source directly, so there is no watch mode to configure: `bun src/cli.ts --dir dist`
is the development loop. The published package runs on Node 22.18.0 or newer: the browser suite
builds dist/ and runs `dist/cli.js` through its own shebang on the `node` on PATH — `--help`, a sound
page and a defect page — and CI runs it on 22.18.0, so a change Node cannot run fails there.

## Where a change goes

| You are changing | Start at |
|---|---|
| what the command line accepts | `src/args.ts`, and `tests/args.test.ts` |
| the ready check and its profile | `src/ready.ts`, `src/ready-profile.ts`, `src/ready-cli.ts`, `tests/ready.test.ts` |
| the cookie banner check | `src/cookies.ts`, `src/cookies-cli.ts`, `tests/cookies.browser.ts` |
| the starting point for a new website | `starter/`, whose tests are `starter/tests/site.test.mjs` and the package's `tests/starter.test.ts` |
| what a page is measured for | `src/collect.ts` (the collection), `src/rules.ts` (the wording and the standard) |
| contrast, specifically | `src/contrast.ts` with `src/colour.ts`, `src/png.ts` behind them |
| the accessibility pass | `src/axe.ts` — the rules and tags are named there, not here |
| the project's declaration | `src/config.ts` |
| what ships | `package.json`, `scripts/build.ts`, `scripts/tarball.ts` |

Adding a pass means: a `CheckName` and its one-line summary in `src/types.ts` (the help page and
`--checks` read from it), a pure function in `src/rules.ts` that takes numbers and returns
findings, a fixture page in `tests/floor.browser.ts` that is the sound page with exactly one edit,
and a row in the README's table. The suite proves the defect fires and that nothing else fired
with it.

## Tests

Every change ships with the test that would have caught it. Two suites, and the split is
deliberate:

- **`bun test`** runs on a machine with no browser. It decides the command line, the wording and
  the standard behind every finding, the PNG decoder, the configuration reader, and three contract
  tests: what the packed tarball carries, what each installed name answers to `--version` and
  `--help --json` when it runs on Node, and what the release workflow is allowed to do.
- **`bun run test:browser`** drives a real browser against fixture pages, and the built command on
  Node. It is slower, and it is the half that proves the measurements are measurements. It is one
  page per defect: each defect page is the sound page with exactly one edit, so a passing run proves
  the defect fires and that nothing else fired with it.

## Releasing

Releases are tags. The version in `package.json` is the only source of truth, and the tag has to
name it exactly.

1. On a pull request: change `version` in `package.json` and add the entry to `CHANGELOG.md`.
2. Merge it to `main` with the checks green.
3. Tag the merge commit — annotated, `v1.2.3` — and push the tag.

`release.yml` then runs every gate again on that commit, refuses if the tag and the manifest
disagree, checks that the Node and npm on the runner meet trusted publishing's floors (22.14.0
and 11.5.1), builds and packs the tarball once, asserts what is in it, and publishes it with `--provenance`
through npm trusted publishing. Nothing else may publish, and **no publish token exists**: it is
OIDC or nothing.

Once npm has the version, a separate job creates the GitHub release for the tag, with that
version's section of `CHANGELOG.md` as its notes. If only that job fails, use **Re-run failed
jobs**: npm is not asked to publish again, and a version that already has its release is left as
it is.

`1.0.0` is the one exception in this repository's history. A trusted publisher can only be
attached to a package that already exists, so the first version was published by the maintainer
by hand. Every version after it goes through the workflow.
