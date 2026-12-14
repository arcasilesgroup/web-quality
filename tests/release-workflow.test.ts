// The release workflow is a contract with npm, not just a script: npm's trusted publisher
// is bound to this file's name and to the `npm` environment, provenance only exists if the
// publish job may mint an OIDC token, and one stored publish token would undo the point of
// all of it. Every clause is asserted here so a rename or a permission edit fails a pull
// request instead of a release.

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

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
const releaseAt = resolve(workflowsAt, "release.yml");
const releaseText = readFileSync(releaseAt, "utf8");
const release = parse(releaseText) as Workflow;
const publish = release.jobs["publish"];
const steps = publish?.steps ?? [];

/** Every command the publish job runs, in order, as one searchable list. */
const publishCommands = steps.flatMap((step) => (step.run === undefined ? [] : [step.run]));

describe("the file npm's trusted publisher is bound to", () => {
  test("is this one, at this path", () => {
    // The publisher is configured with a repository and a workflow file name. Moving or
    // renaming this file silently breaks every later release.
    expect(releaseAt.endsWith(resolve(".github", "workflows", "release.yml"))).toBe(true);
    expect(readFileSync(releaseAt, "utf8")).toBe(releaseText);
  });

  test("is the only workflow that publishes", () => {
    const publishers = readdirSync(workflowsAt)
      .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
      .filter((name) => readFileSync(resolve(workflowsAt, name), "utf8").includes("npm publish"));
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
    const publishing = publishCommands.filter((command) => command.includes("npm publish"));
    expect(publishing).toHaveLength(1);
    expect(publishing[0]).toContain("--provenance");
    expect(publishing[0]).toContain("--access public");
  });

  test("the registry client is at or above the floor trusted publishing requires", () => {
    expect(publishCommands.some((command) => command.includes("scripts/publish-floors.ts"))).toBe(true);
    expect(publishCommands.some((command) => command.includes("npm install -g npm@11.19.1"))).toBe(true);
  });
});

describe("what it proves before it publishes", () => {
  test("the tag and the manifest agree on the version", () => {
    const guards = publishCommands.filter((command) => command.includes("GITHUB_REF_NAME"));
    expect(guards).toHaveLength(1);
    expect(guards[0]).toContain('require("./package.json").version');
  });

  test("the commit being released is on main", () => {
    expect(publishCommands.some((command) => command.includes("merge-base --is-ancestor"))).toBe(true);
  });

  test("the tarball is asserted after it is packed and before it is published", () => {
    const packAt = publishCommands.findIndex((command) => command.includes("npm pack"));
    const assertAt = publishCommands.findIndex((command) => command.includes("scripts/tarball.ts"));
    const publishAt = publishCommands.findIndex((command) => command.includes("npm publish"));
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
