// A workflow's `run:` value is a single scalar that GitHub hands to bash as written, so it has
// to be shell the parser accepts. This proves syntax, not semantics: a step whose command is
// missing from PATH, or that needs a secret or a network, still passes here and has to be
// exercised for real somewhere else.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

interface Step {
  readonly name?: string;
  readonly run?: string;
}

interface Workflow {
  readonly jobs: Readonly<Record<string, { readonly steps?: readonly Step[] }>>;
}

interface Script {
  readonly where: string;
  readonly run: string;
}

const workflowsAt = resolve(import.meta.dir, "..", ".github", "workflows");

const scripts: Script[] = readdirSync(workflowsAt)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .flatMap((name) => {
    const workflow = parse(readFileSync(resolve(workflowsAt, name), "utf8")) as Workflow;
    return Object.entries(workflow.jobs).flatMap(([job, { steps }]) =>
      (steps ?? []).flatMap((step) =>
        step.run === undefined ? [] : [{ where: `${name} ${job}: ${step.name ?? "(unnamed step)"}`, run: step.run }],
      ),
    );
  });

const rejectedBy = (script: Script): string | null => {
  const parsed = spawnSync("bash", ["-n"], { input: script.run, encoding: "utf8" });
  return parsed.status === 0 ? null : (parsed.stderr.trim() || `bash -n exited ${parsed.status}`);
};

describe("every step a workflow asks bash to run", () => {
  test("there is one to check", () => {
    expect(scripts.length).toBeGreaterThan(10);
  });

  test("is shell syntax bash accepts", () => {
    const broken = scripts.flatMap((script) => {
      const why = rejectedBy(script);
      return why === null ? [] : [`${script.where}: ${why}`];
    });
    expect(broken).toEqual([]);
  });

  test("a step with a quoting defect is caught", () => {
    expect(rejectedBy({ where: "a deliberately broken step", run: 'if [ -z "$HOME" ] then echo closed' })).not.toBeNull();
  });
});
