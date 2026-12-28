# Security policy

This package measures web pages. Its promise is that a page reported clean really is clean, so a
measurement that quietly lies is a vulnerability of the product, not a bug report about
somebody's site.

## Reporting a vulnerability

**Email `security@arcasiles.group`.** Do not open a public issue for an exploitable finding.

- We acknowledge within 72 hours and give a triage verdict within 7 days.
- The reporter validates the fix: whoever validates is never whoever found it.
- Please include the version, the command you ran, the page shape that triggers it, and the
  output — findings and exit code — you got instead of the one you expected.

## What is in scope

- **A false pass.** A page that breaks one of the floors below is reported clean, or the run
  exits 0, without an operator having waived it. The floors are the ones the README lists:
  contrast, links, overlap, touch targets, alignment, reflow, tokens, layout shift, and the
  axe-core rules.
- **A request the engine started that the operator did not ask for.** The engine itself makes
  three kinds of request: one navigation per page and width it measures, plus one more for the
  reflow pass — a default run navigates each page five times — and a navigation follows the
  redirects that page answers, as any browser does; a HEAD for each same-origin page link at each
  width, followed by a GET only when the server answers 405, never following a redirect; and, only
  on a machine whose Playwright cache does not hold the Chromium build it pins, Playwright's
  installer for that build. Everything else a run fetches is the measured page loading its own
  assets — third-party scripts, fonts, images, analytics — a request the page makes, not the engine.
  Anything that makes the engine reach another origin on its own initiative, act with the project's
  session, or let a link probe follow a redirect is a finding.
- **A local listener that reaches beyond the folder.** With `--dir` the engine opens an HTTP
  listener on `127.0.0.1` for the run. A listener bound to anything other than loopback, a request
  path that resolves outside the named folder, or a listener still open after the run ends is a
  finding.
- **Code execution out of a measured page.** axe-core's source is injected into the page under
  measurement, and the page is opened with the content security policy bypassed for that
  injection. A page that can use this to run code outside the browser context, or to reach the
  filesystem through the run, is a finding.
- **Secret exposure.** A finding, the `--json` output, or a log line that carries a session
  cookie, a storage-state file's contents, or any credential.
- **The release path.** Anything that could get a tarball published that this repository did not
  build: the workflow, its permissions, its pins, or the trust configuration on npm.

## What is not

- The accessibility or quality defects a page was measured and reported for. Those are findings,
  not vulnerabilities.
- Defects in Chromium, Playwright or axe-core. Report those upstream; we will take the pin
  bump when it lands.
- Social engineering of a maintainer or of npm's account recovery.

## Supported versions

| Version | Supported |
|---|---|
| 1.x | yes |

Only the current major line receives security fixes; an older line is archived and unsupported.

## How this package behaves, by design

- **No telemetry, no model, no account.** The process writes nothing outside the paths you name
  on the command line and Playwright's browser cache. The requests it starts are one navigation per
  page and width it measures plus one for the reflow pass, a HEAD per same-origin page link at each
  width (a GET when the server answers 405), and Playwright's download host on the first run on a
  machine without the pinned build; the measured page then loads whatever it references, as it
  does in any browser.
- **`--dir` serves from loopback only, for the run only.** A `--dir` run opens an HTTP listener on
  `127.0.0.1` at an ephemeral port, so two runs never collide, and closes it when the run ends. It
  answers `GET` and `HEAD` for files under the named folder, refuses any path that resolves outside
  it (404), null bytes and malformed percent-encoding (400), and other methods (405).
- **The browser is pinned, and fetched once at most.** The engine launches the Chromium build the
  `playwright-core` version pins, and no other browser; the machine's own Google Chrome is never
  launched. When Playwright's cache does not hold that build, Playwright's own installer downloads
  it once. An air-gapped machine cannot measure until that build is copied into Playwright's cache
  from a machine that has it.
- **The floors are never waived.** There is no ignore file, no suppression comment and no baseline that
  turns a defect into a pass; `--baseline` reports how text moved since a previous run, and fails
  the run only when the anchors it compares — this run's or the baseline's — were cut short by the
  text-run ceiling. Only the opt-in design pass allows a warning to be silenced, by naming the
  check, the place and a reason in the project's `web-floor.config.*`; the floors take no exception.
