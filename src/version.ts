// Who this command says it is: the name a reader types, the product it belongs to, and the
// version the installed manifest carries.

import { readFileSync } from "node:fs";

export const PRODUCT_NAME = "Arcasiles Web Quality";

/** The name every message is signed with, whichever installed name started the run. */
export const BINARY = "web-quality";

/** Every name the package installs, as `bin` in package.json lists them: the name, then its alias. */
export const BINARIES: readonly string[] = [BINARY, "web-floor"];

/** The manifest's version. It sits one directory above this code, in `src/` and in `dist/` alike. */
export function packageVersion(): string {
  return (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
}
