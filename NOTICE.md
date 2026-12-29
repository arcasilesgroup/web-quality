# NOTICE

Copyright 2026 Arcasiles Group.

This package is licensed under the Apache License, Version 2.0. The full text is in
[LICENSE](LICENSE).

## Third-party components

Two libraries are installed beside this package as ordinary npm dependencies, and their own licence
texts travel with them in `node_modules`:

| Component | Author | Licence | What it is used for |
|---|---|---|---|
| [playwright-core](https://github.com/microsoft/playwright) | Microsoft Corporation | Apache-2.0 | driving the browser, and installing the Chromium build it pins |
| [axe-core](https://github.com/dequelabs/axe-core) | Deque Systems, Inc. | MPL-2.0 | the accessibility rules that markup can decide |

One file of [arcasilesgroup/ai-engineering](https://github.com/arcasilesgroup/ai-engineering) is
vendored unchanged and ships inside the bundle's directory: `src/geo-seo/probe.mjs`, built to
`dist/geo-seo/probe.mjs`, the search and AI-answer rules of the ai-geo-seo probe (Apache-2.0,
Copyright Arcasiles Group), pinned to commit `5827eb5373be445918399a80b543b13e1314741b` with
sha256 `46ee23d65d78515d24eb8c532ca6cacae2d5fb2a0ca6fd037645d40308d3a264`. `web-quality ready` names that
commit and hash in its report, and a test fails if the vendored bytes change.

No browser is distributed with this package or covered by its licence. The engine launches only the
Chromium build Playwright pins, which Playwright's installer downloads into its own cache on first
use, under its own terms.

## Lineage

The engine in this repository was written for
[arcasilesgroup/ai-engineering](https://github.com/arcasilesgroup/ai-engineering), where it was
`packages/web-floor`, private and unpublished. It moved here with its commit history, and the
copyright and licence did not change in the move.
