// The command line as a grammar: what a line of flags means before any page is opened.
// Every refusal is asserted here, so `src/cli.ts` only has to print what it is told.

import { describe, expect, test } from "bun:test";
import { USAGE, UsageError, parseArgs, routesOf, validateArgs } from "../src/args.ts";
import { CHECKS, DEFAULT_CHECKS, DEFAULT_WIDTHS } from "../src/types.ts";

/** The error message of a refused line, or a failure naming what was accepted instead. */
function refusal(argv: readonly string[]): string {
  try {
    validateArgs(parseArgs(argv));
  } catch (error) {
    if (error instanceof UsageError) return error.message;
    throw error;
  }
  throw new Error(`this line was accepted and should have been refused: ${argv.join(" ")}`);
}

describe("the defaults", () => {
  test("every pass except the opt-in design pass runs, at four widths, at AA, printing progress", () => {
    const cli = parseArgs(["--dir", "dist"]);
    expect(cli.checks).toEqual([...DEFAULT_CHECKS]);
    expect(cli.checks).not.toContain("design");
    expect(cli.widths).toEqual([...DEFAULT_WIDTHS]);
    expect(cli.level).toBe("aa");
    expect(cli.quiet).toBe(false);
    expect(cli.dir).toBe("dist");
  });

  test("--design turns the opt-in pass on beside the default passes", () => {
    const cli = parseArgs(["--dir", "dist", "--design"]);
    expect(cli.design).toBe(true);
    expect(cli.checks).toEqual([...DEFAULT_CHECKS, "design"]);
    expect(parseArgs(["--dir", "dist"]).design).toBe(false);
  });

  test("--checks design runs the design pass alone, and counts as given", () => {
    const cli = parseArgs(["--dir", "dist", "--checks", "design"]);
    expect(cli.checks).toEqual(["design"]);
    expect(cli.checksGiven).toBe(true);
    expect(parseArgs(["--dir", "dist"]).checksGiven).toBe(false);
  });

  test("--widths counts as given, so a config file cannot override it", () => {
    expect(parseArgs(["--dir", "dist", "--widths", "320", "1440"]).widthsGiven).toBe(true);
    expect(parseArgs(["--dir", "dist"]).widthsGiven).toBe(false);
  });

  test("--aaa is a stricter reading of the same measurement, not a second pass", () => {
    expect(parseArgs(["--dir", "dist", "--aaa"]).level).toBe("aaa");
  });
});

describe("measure <url>", () => {
  test("measures the page at that URL, not the root of its origin", () => {
    const cli = parseArgs(["measure", "https://www.w3.org/WAI/"]);
    expect(() => validateArgs(cli)).not.toThrow();
    expect(routesOf(cli).map((target) => target.url)).toEqual(["https://www.w3.org/WAI/"]);
  });

  test("a path that does not exist is the page asked for, so the run can refuse it", () => {
    const cli = parseArgs(["measure", "https://example.com/typo"]);
    expect(routesOf(cli).map((target) => target.url)).toEqual(["https://example.com/typo"]);
  });

  test("still reads the flags that follow it, and --routes replaces the page", () => {
    const cli = parseArgs(["measure", "https://example.com/", "--routes", "/", "/about", "--quiet"]);
    expect(routesOf(cli).map((target) => target.url)).toEqual(["https://example.com/", "https://example.com/about"]);
    expect(cli.quiet).toBe(true);
  });

  test("without a URL is refused, naming the form it wants", () => {
    expect(refusal(["measure"])).toContain("measure <url>");
    expect(refusal(["measure", "--quiet"])).toContain("measure <url>");
  });
});

describe("what a run needs before it opens a page", () => {
  test("a target: --dir or --base, and never both", () => {
    expect(refusal([])).toContain("--dir <folder> or --base <url>");
    expect(refusal(["--dir", "dist", "--base", "http://127.0.0.1:1/"])).toContain("pick one");
  });

  test("--base is an absolute http(s) URL", () => {
    expect(refusal(["--base", "127.0.0.1:4399"])).toContain("absolute http(s) URL");
    expect(refusal(["--base", "ftp://example.com/"])).toContain("absolute http(s) URL");
    expect(() => validateArgs(parseArgs(["--base", "http://127.0.0.1:4399/"]))).not.toThrow();
    expect(() => validateArgs(parseArgs(["--base", "https://example.com/"]))).not.toThrow();
  });

  test("--widths takes positive numbers, and says so about the one it got", () => {
    expect(refusal(["--dir", "dist", "--widths", "0"])).toContain("positive numbers");
    expect(refusal(["--dir", "dist", "--widths", "wide"])).toContain("positive numbers");
  });

  test("a pass that does not exist is refused with the list of the ones that do", () => {
    const message = refusal(["--dir", "dist", "--checks", "contrast", "performance"]);
    expect(message).toContain("unknown check(s): performance");
    expect(message).toContain("contrast");
  });
});

describe("reading a line of flags", () => {
  test("a scalar flag is complete after one value", () => {
    const cli = parseArgs(["--dir", "dist", "--json", "out.json", "--quiet"]);
    expect(cli.dir).toBe("dist");
    expect(cli.json).toBe("out.json");
    expect(cli.quiet).toBe(true);
  });

  test("--base without --routes measures the root of the origin", () => {
    expect(routesOf(parseArgs(["--base", "https://example.com/app/"])).map((target) => target.url)).toEqual([
      "https://example.com/",
    ]);
  });

  test("a list flag gathers until the next flag", () => {
    expect(parseArgs(["--dir", "dist", "--routes", "/", "/about", "--quiet"]).routes).toEqual(["/", "/about"]);
  });

  test("a flag whose value is missing is refused by name", () => {
    expect(refusal(["--dir"])).toContain("--dir needs a value");
    expect(refusal(["--dir", "dist", "--json"])).toContain("--json needs a value");
  });

  test("a flag that does not exist is refused by name", () => {
    expect(refusal(["--dir", "dist", "--fast"])).toContain("unknown flag --fast");
  });

  test("a word that belongs to no flag is refused rather than ignored", () => {
    expect(refusal(["--dir", "dist", "dist/index.html"])).toContain('stray argument "dist/index.html"');
  });

  test("--help explains the checks and the exit codes", () => {
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(USAGE).toContain("measure <url>");
    for (const check of CHECKS) expect(USAGE).toContain(check);
    expect(USAGE).toContain("--design");
    expect(USAGE).toContain("0  nothing to fix");
    expect(USAGE).toContain("2  a usage or configuration error");
  });

  test("--json without a path is the command tree beside --help, and refused anywhere else", () => {
    expect(parseArgs(["--help", "--json"])).toMatchObject({ help: true, helpJson: true, json: null });
    expect(parseArgs(["--json", "--help"])).toMatchObject({ help: true, helpJson: true, json: null });
    expect(parseArgs(["--help", "--json", "out.json"])).toMatchObject({ help: true, helpJson: false, json: "out.json" });
    expect(refusal(["--version", "--json"])).toContain("--json needs a value");
    expect(refusal(["--help", "--dir"])).toContain("--dir needs a value");
  });

  test("--version asks for the version and nothing else does", () => {
    expect(parseArgs(["--version"]).version).toBe(true);
    expect(parseArgs(["--dir", "dist"]).version).toBe(false);
  });
});
