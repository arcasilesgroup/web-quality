// The release workflow is a contract with npm, not just a script: npm's trusted publisher
// is bound to this file's name and to the `npm` environment, provenance only exists if the
// publish job may mint an OIDC token, and one stored publish token would undo the point of
// all of it. Every clause is asserted here, on the parsed document, so a permission edit
// fails a pull request instead of a release.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { unmet } from "../scripts/publish-floors.ts";

interface Step {
  readonly name?: string;
  readonly run?: string;
  readonly uses?: string;
}

interface Job {
  readonly environment?: string;
  readonly permissions?: Readonly<Record<string, string>>;
  readonly steps?: readonly Step[];
}

interface Workflow {
  readonly on?: Readonly<Record<string, { readonly tags?: readonly string[] }>>;
  readonly permissions?: Readonly<Record<string, string>>;
  readonly jobs: Readonly<Record<string, Job>>;
}

const workflowsAt = resolve(import.meta.dir, "..", ".github", "workflows");
const workflowAt = (name: string): Workflow => parse(readFileSync(resolve(workflowsAt, name), "utf8")) as Workflow;
const release = workflowAt("release.yml");
const publish = release.jobs["publish"];
const steps = publish?.steps ?? [];

/** The shell lines a step runs, without the comments around them. */
function linesOf(step: Step): string[] {
  return (step.run ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/** Whether a step invokes a command, as the line itself or inside a `$(…)` capture. */
function invokes(step: Step, command: string): boolean {
  return linesOf(step).some((line) => line.startsWith(command) || line.includes(`$(${command}`));
}

/** Where in the publish job the first step that invokes a command sits, or -1. */
const stepInvoking = (command: string): number => steps.findIndex((step) => invokes(step, command));

describe("the file npm's trusted publisher is bound to", () => {
  test("is the only workflow that publishes", () => {
    const publishers = readdirSync(workflowsAt)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .filter((name) =>
        Object.values(workflowAt(name).jobs).some((job) => (job.steps ?? []).some((step) => invokes(step, "npm publish"))),
      );
    expect(publishers).toEqual(["release.yml"]);
  });
});

describe("what starts a release", () => {
  test("a version tag, and nothing else", () => {
    expect(Object.keys(release.on ?? {})).toEqual(["push"]);
    expect(release.on?.["push"]?.tags).toEqual(["v*"]);
  });
});

describe("the token that makes provenance possible", () => {
  test("the workflow itself can write nothing", () => {
    expect(release.permissions).toEqual({ contents: "read" });
  });

  test("only the publish job may mint it, and only it needs to", () => {
    expect(publish?.permissions?.["id-token"]).toBe("write");
    expect(release.jobs["verify"]?.permissions?.["id-token"]).toBeUndefined();
  });

  test("the publish job runs in the environment npm's trusted publisher names", () => {
    expect(publish?.environment).toBe("npm");
  });
});

describe("how it authenticates", () => {
  test("there is no publish token anywhere: not a secret, not an env var, not a file", () => {
    // The parsed document, not the file: this workflow's own comments argue about why a
    // stored token must not exist, and naming it in prose is the opposite of using it.
    const effective = JSON.stringify(release);
    for (const forbidden of ["NPM_TOKEN", "NODE_AUTH_TOKEN", "npm_token"]) {
      expect(effective).not.toContain(forbidden);
    }
  });

  test("the registry call carries its provenance and its public access", () => {
    const publishing = steps.flatMap(linesOf).filter((line) => line.startsWith("npm publish"));
    expect(publishing).toHaveLength(1);
    const tokens = (publishing[0] ?? "").split(/\s+/);
    expect(tokens).toContain("--provenance");
    expect(tokens[tokens.indexOf("--access") + 1]).toBe("public");
  });

  test("the toolchain is measured against trusted publishing's floors before the registry call", () => {
    const guardAt = stepInvoking("bun run scripts/publish-floors.ts");
    expect(guardAt).toBeGreaterThanOrEqual(0);
    expect(stepInvoking("npm publish")).toBeGreaterThan(guardAt);
  });

  test("the floors are npm's published ones: npm 11.5.1 and Node 22.14.0", () => {
    // https://docs.npmjs.com/trusted-publishers — the independent source of both numbers.
    expect(unmet({ node: "v22.14.0", npm: "11.5.1" })).toEqual([]);
    expect(unmet({ node: "v22.13.1", npm: "11.19.1" })).toEqual([
      "node v22.13.1 is below 22.14.0, which an npm publish with provenance requires",
    ]);
    expect(unmet({ node: "v24.0.0", npm: "11.5.0" })).toHaveLength(1);
  });
});

describe("what it proves before it publishes", () => {
  test("a tag that is not `v` plus the manifest's version stops the run", () => {
    const guard = steps.find((step) => step.name === "The tag names the version in the manifest");
    expect(guard?.run).toBeDefined();
    const scratch = mkdtempSync(join(tmpdir(), "web-quality-tag-"));
    try {
      writeFileSync(join(scratch, "package.json"), JSON.stringify({ name: "scratch", version: "3.4.5" }));
      const stepWith = (tag: string): number | null =>
        spawnSync("bash", ["-c", guard?.run ?? "exit 99"], {
          cwd: scratch,
          env: { ...process.env, GITHUB_REF_NAME: tag, GITHUB_SHA: "0".repeat(40) },
        }).status;
      expect(stepWith("v3.4.5")).toBe(0);
      expect(stepWith("v3.4.6")).toBe(1);
      expect(stepWith("3.4.5")).toBe(1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("the commit being released is on main, and one that is not stops the run", () => {
    const ancestry = steps.find((step) => step.name === "The released revision is on main");
    expect(ancestry?.run).toBeDefined();
    const scratch = mkdtempSync(join(tmpdir(), "web-quality-ancestry-"));
    const git = (cwd: string, ...args: string[]): string =>
      spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args], { cwd, encoding: "utf8" }).stdout.trim();
    try {
      const origin = join(scratch, "origin");
      const clone = join(scratch, "clone");
      spawnSync("git", ["init", "-q", "-b", "main", origin]);
      git(origin, "commit", "-q", "--allow-empty", "-m", "on main");
      spawnSync("git", ["clone", "-q", origin, clone]);
      const reviewed = git(clone, "rev-parse", "HEAD");
      git(clone, "commit", "-q", "--allow-empty", "-m", "never merged");
      const unreviewed = git(clone, "rev-parse", "HEAD");
      const stepWith = (sha: string): number | null =>
        spawnSync("bash", ["-c", ancestry?.run ?? "exit 99"], { cwd: clone, env: { ...process.env, GITHUB_SHA: sha } }).status;
      expect(stepWith(reviewed)).toBe(0);
      expect(stepWith(unreviewed)).toBe(1);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("the tarball is asserted after it is packed and before it is published", () => {
    const packAt = stepInvoking("npm pack");
    const assertAt = stepInvoking("bun run scripts/tarball.ts");
    const publishAt = stepInvoking("npm publish");
    expect(packAt).toBeGreaterThanOrEqual(0);
    expect(assertAt).toBeGreaterThan(packAt);
    expect(publishAt).toBeGreaterThan(assertAt);
  });

  test("every gate a pull request passes runs again on the tagged commit", () => {
    const verifyCommands = (release.jobs["verify"]?.steps ?? []).flatMap((step) => (step.run === undefined ? [] : [step.run]));
    for (const gate of ["bun run typecheck", "bun run lint", "bun test", "bun run test:browser"]) {
      expect(verifyCommands).toContain(gate);
    }
  });
});

describe("the actions it depends on", () => {
  test("every one is pinned to a commit, never to a moving tag", () => {
    const used = Object.values(release.jobs).flatMap((job) => (job.steps ?? []).flatMap((step) => (step.uses === undefined ? [] : [step.uses])));
    expect(used.length).toBeGreaterThan(0);
    for (const action of used) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });
});
