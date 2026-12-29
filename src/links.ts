// Where a link actually lands. The floor asks the target and never walks the site: only a
// link on the same origin is requested, its fragment is not sent, and a redirect is read
// as the answer it is rather than followed off the origin. The probe runs in its own
// anonymous context, so a link such as /logout can never act with the project's session.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import type { LinkRow } from "./collect.ts";
import { isPageLink, withoutFragment } from "./rules.ts";

/** How many link probes one page keeps in flight: enough to overlap round trips, few enough to be polite. */
const PROBE_CONCURRENCY = 6;

/** The answer for every same-origin page link, keyed by URL without fragment. Answers already
 *  remembered from another page or width in this run are reused instead of probed again. */
export async function resolveLinks(
  page: Page,
  links: readonly LinkRow[],
  pageUrl: string,
  remembered?: Map<string, number | null>,
): Promise<Map<string, number | null>> {
  const here = new URL(pageUrl);
  const answers = new Map<string, number | null>();
  const browser = page.context().browser();
  const probe = browser === null ? null : await browser.newContext();
  try {
    const pending: string[] = [];
    const seen = new Set<string>();
    for (const link of links) {
      let target: URL;
      try {
        target = new URL(link.url);
      } catch {
        continue;
      }
      if (!isPageLink(target) || target.origin !== here.origin) continue;
      const key = withoutFragment(link.url);
      if (seen.has(key)) continue;
      seen.add(key);
      if (remembered?.has(key) === true) {
        answers.set(key, remembered.get(key) ?? null);
        continue;
      }
      if (target.protocol === "file:") {
        const status = existsSync(fileURLToPath(target)) ? 200 : 404;
        answers.set(key, status);
        remembered?.set(key, status);
        continue;
      }
      if (probe === null) {
        answers.set(key, null);
        continue;
      }
      pending.push(key);
    }
    if (probe !== null && pending.length > 0) {
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < pending.length) {
          const key = pending[next];
          next += 1;
          if (key === undefined) break;
          let status: number | null;
          try {
            const head = await probe.request.fetch(key, { method: "HEAD", maxRedirects: 0, failOnStatusCode: false });
            status =
              head.status() === 405
                ? (await probe.request.fetch(key, { method: "GET", maxRedirects: 0, failOnStatusCode: false })).status()
                : head.status();
          } catch {
            status = null;
          }
          answers.set(key, status);
          // A failed probe is not remembered, so a later page retries a URL whose first
          // attempt hit a network error.
          if (status !== null) remembered?.set(key, status);
        }
      };
      await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, pending.length) }, () => worker()));
    }
  } finally {
    await probe?.close();
  }
  return answers;
}
