// Who the command says it is, under every name the package installs: `--version` with the
// full product name, `--help --json` with the whole command tree. Programs read both, so
// the gate is the built command started through its own shebang by each installed name.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { OPTIONS, USAGE } from "../src/args.ts";
import { BINARIES } from "../src/version.ts";

interface TreeFlag {
  name: string;
  value?: string;
  description: string;
}

interface CommandTree {
  product: string;
  binaries: string[];
  version: string;
  flags: TreeFlag[];
  commands: { name: string; usage: string; description: string; audience: string; subcommands: string[]; flags: TreeFlag[]; note?: string }[];
}

const root = resolve(import.meta.dir, "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string; bin: Record<string, string> };
const installed = Object.entries(manifest.bin);
const ALL_FLAGS = [
  "--dir", "--base", "--routes", "--widths", "--checks", "--design", "--aaa", "--json", "--baseline", "--tokens", "--quiet", "--version", "--help",
];

let home: string;
let bin: string;

/** The names npm links into `node_modules/.bin`, each a symlink to the target the manifest names. */
beforeAll(() => {
  const built = spawnSync(process.execPath, ["run", "build"], { cwd: root, encoding: "utf8" });
  if (built.status !== 0) throw new Error(`bun run build failed:\n${built.stderr}`);
  home = mkdtempSync(join(tmpdir(), "web-quality-identity-"));
  bin = join(home, "bin");
  mkdirSync(bin);
  for (const [name, target] of installed) symlinkSync(resolve(root, target), join(bin, name));
}, 120_000);

afterAll(() => rmSync(home, { recursive: true, force: true }));

function run(name: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(join(bin, name), args, { cwd: home, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function tree(name: string, ...args: string[]): CommandTree {
  const result = run(name, ...args);
  expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
  return JSON.parse(result.stdout) as CommandTree;
}

test("the package installs web-quality, and web-floor as its alias", () => {
  expect(installed).toEqual([
    ["web-quality", "./dist/cli.js"],
    ["web-floor", "./dist/cli.js"],
  ]);
  expect([...BINARIES]).toEqual(Object.keys(manifest.bin));
});

describe.each(installed.map(([name]) => name))("%s", (name) => {
  test("--version prints the full product name and the manifest's version", () => {
    expect(run(name, "--version")).toEqual({ status: 0, stdout: `Arcasiles Web Quality ${manifest.version}\n`, stderr: "" });
  });

  test("--help --json prints the whole command tree, in either order", () => {
    const printed = tree(name, "--help", "--json");
    expect(printed.product).toBe("Arcasiles Web Quality");
    expect(printed.binaries).toEqual(["web-quality", "web-floor"]);
    expect(printed.version).toBe(manifest.version);
    expect(printed.flags.map((flag) => flag.name)).toEqual(ALL_FLAGS);
    expect(printed.commands.map((command) => command.name)).toEqual(["measure", "ready", "cookies"]);
    expect(printed.commands[0]).toMatchObject({ usage: "web-quality measure <url> [options]", audience: "human", subcommands: [] });
    expect(printed.commands[1]).toMatchObject({ usage: "web-quality ready <address> [options]", audience: "human", subcommands: [] });
    expect(printed.commands[2]).toMatchObject({ usage: "web-quality cookies <address> [options]", audience: "human", subcommands: [] });
    expect(tree(name, "--json", "--help")).toEqual(printed);
  });

  test("--help is still the page a person reads, under the name web-quality", () => {
    const result = run(name, "--help");
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
    expect(result.stdout).toBe(`${USAGE}\n`);
    expect(result.stdout).toStartWith("web-quality — ");
  });

  test("a refused line exits 2 and is signed web-quality", () => {
    const result = run(name, "--nope");
    expect({ status: result.status, stdout: result.stdout }).toEqual({ status: 2, stdout: "" });
    expect(result.stderr).toStartWith("web-quality: unknown flag --nope\n");
  });

  test("--json <path> beside --help is still the usage page, and writes no file", () => {
    expect(run(name, "--help", "--json", "report.json").stdout).toBe(`${USAGE}\n`);
    expect(readdirSync(home)).toEqual(["bin"]);
  });
});

describe("the tree and the usage page", () => {
  test("describe the same flags, because both are read from one table", () => {
    const printed = tree("web-quality", "--help", "--json");
    expect(OPTIONS.map((option) => option.flag)).toEqual(ALL_FLAGS);
    for (const flag of printed.flags) {
      expect(USAGE).toContain(`  ${flag.value === undefined ? flag.name : `${flag.name} ${flag.value}`} `);
      expect(flag.description).not.toContain("\n");
    }
  });

  test("measure lists the flags that qualify a URL, not the ones that name another target", () => {
    const flags = tree("web-quality", "--help", "--json").commands[0]?.flags.map((flag) => flag.name);
    expect(flags).toEqual(["--routes", "--widths", "--checks", "--design", "--aaa", "--json", "--baseline", "--tokens", "--quiet"]);
  });
});
