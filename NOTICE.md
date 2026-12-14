# NOTICE

Copyright 2026 Arcasiles Group.

This package is licensed under the Apache License, Version 2.0. The full text is in
[LICENSE](LICENSE).

## Third-party components

Nothing third-party is copied into this repository, vendored, or bundled into `dist/`. Two
libraries are installed beside this package as ordinary npm dependencies, and their own licence
texts travel with them in `node_modules`:

| Component | Author | Licence | What it is used for |
|---|---|---|---|
| [playwright-core](https://github.com/microsoft/playwright) | Microsoft Corporation | Apache-2.0 | driving the browser, and installing the Chromium build it pins |
| [axe-core](https://github.com/dequelabs/axe-core) | Deque Systems, Inc. | MPL-2.0 | the accessibility rules that markup can decide |

No browser is distributed with this package or covered by its licence. The engine launches the
Chromium build Playwright pins, which Playwright's installer downloads into its own cache on first
use, or the Google Chrome the machine already has, each under its own terms.

## Lineage

The engine in this repository was written for
[arcasilesgroup/ai-engineering](https://github.com/arcasilesgroup/ai-engineering), where it was
`packages/web-floor`, private and unpublished. It moved here with its commit history, and the
copyright and licence did not change in the move.
