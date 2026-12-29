// dist/ is the package. Two bundles and the declarations that describe them, nothing
// else: `src/` never ships, and `tests/package.test.ts` reads the packed tarball to
// prove it.
//
// The two browser libraries stay external. They are ordinary npm dependencies and
// bundling them would ship a second copy of Playwright's protocol for every install.
// The ai-geo-seo probe stays its own file too: its command-line guard compares the
// running script with its own module URL, so it must run as the unchanged file it is.

import { copyFileSync, mkdirSync, rmSync, writeFileSync, chmodSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const EXTERNAL = ["playwright-core", "axe-core", "./src/geo-seo/probe.mjs"];
const BINARIES = ["cli.js"];
const PROBE_FILES = ["probe.mjs", "probe.d.mts"];

/** A bundle per entry point: the command a reader runs, and the API a caller imports. */
async function bundle(): Promise<void> {
  const built = await Bun.build({
    entrypoints: ["src/cli.ts", "src/floor.ts"],
    outdir: "dist",
    target: "node",
    format: "esm",
    external: EXTERNAL,
  });
  if (!built.success) {
    for (const log of built.logs) console.error(log);
    throw new Error("the bundle did not build; see the messages above");
  }
}

/**
 * The source is TypeScript run by Bun, so its shebang says `bun`. dist/ runs on the Node
 * a consumer already has, and the shebang has to say what actually runs it.
 */
function retargetShebang(): void {
  for (const name of BINARIES) {
    const path = join("dist", name);
    const source = readFileSync(path, "utf8").replace(/^#!.*\n/, "#!/usr/bin/env node\n");
    writeFileSync(path, source);
    chmodSync(path, 0o755);
  }
}

/** The declarations `tsc` emits, or the compiler's own complaint if it refuses. */
function declare(): void {
  const compiled = Bun.spawnSync([join("node_modules", ".bin", "tsc"), "-p", "tsconfig.build.json"], {
    stdout: "inherit",
    stderr: "inherit",
  });
  if (compiled.exitCode !== 0) throw new Error("the declarations did not emit; see the messages above");
}

/**
 * TypeScript writes a relative `./x.ts` specifier into a declaration exactly as the
 * source wrote it, and dist/ carries `x.js`. A consumer's type checker resolves the
 * emitted JavaScript, so the declaration has to name the same file the runtime loads.
 */
function pointDeclarationsAtJavaScript(): void {
  for (const name of readdirSync("dist")) {
    if (!name.endsWith(".d.ts")) continue;
    const path = join("dist", name);
    const rewritten = readFileSync(path, "utf8").replace(/(from\s+"\.\.?\/[^"]+)\.ts"/g, '$1.js"');
    writeFileSync(path, rewritten);
  }
}

/** The probe ships beside the bundle, unchanged, under the path the bundle imports. */
function copyProbe(): void {
  mkdirSync(join("dist", "geo-seo"), { recursive: true });
  for (const name of PROBE_FILES) {
    copyFileSync(join("src", "geo-seo", name), join("dist", "geo-seo", name));
  }
}

rmSync("dist", { recursive: true, force: true });
await bundle();
copyProbe();
retargetShebang();
declare();
pointDeclarationsAtJavaScript();
console.log(`dist/ built: ${readdirSync("dist").length} files`);
