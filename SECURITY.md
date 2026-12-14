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
- **A request the operator did not ask for.** The engine opens the pages it was given, probes
  same-origin page links with an anonymous HEAD/GET, and, only on a machine with no usable browser,
  runs Playwright's installer once for the Chromium build it pins. Anything that makes it reach another
  origin, act with the project's session, or follow a redirect off the origin is a finding.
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
- Defects in Google Chrome, Playwright or axe-core. Report those upstream; we will take the pin
  bump when it lands.
- Social engineering of a maintainer or of npm's account recovery.

## Supported versions

| Version | Supported |
|---|---|
| 1.x | yes |

Only the current major line receives security fixes; an older line is archived and unsupported.

## How this package behaves, by design

- **No telemetry, no model, no account.** The process writes nothing outside the paths you name
  on the command line and Playwright's browser cache, and it contacts nothing except the pages and
  same-origin links it was asked to measure, and Playwright's download host for the first run on a
  machine without a browser.
- **The browser is pinned, and fetched once at most.** The Chromium build the `playwright-core`
  version pins is used when Playwright's cache holds it, the system Chrome when it does not, and
  only with neither is the pinned build downloaded, by Playwright's own installer. An air-gapped
  machine needs Chrome, or that build copied into the cache.
- **Nothing is waived.** There is no ignore file, no suppression comment and no baseline that
  turns a defect into a pass; `--baseline` reports how text moved since a previous run and gates
  nothing.
