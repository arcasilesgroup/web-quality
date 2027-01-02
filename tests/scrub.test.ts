// A fragment token must not leave the browser in a monitored address. PostHog stores
// the page address in $current_url, and the scrubber is the only mask before that send.

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "bun:test";

// Loaded by path, as tests/starter.test.ts does: the starter is its own package and is
// not part of this package's typecheck.
const scrubHref = pathToFileURL(join(import.meta.dir, "..", "starter", "src", "monitoring", "scrub.ts")).href;

describe("the monitoring scrubber", () => {
  test("a fragment token is masked before PostHog sees $current_url", async () => {
    const { maskQueryString, scrubPostHogPayload } = (await import(scrubHref)) as {
      maskQueryString(value: string): string;
      scrubPostHogPayload<T>(value: T): T;
    };
    expect(maskQueryString("https://example.com/#token=made-up-fragment-token")).toBe(
      "https://example.com/#token=[Filtered]",
    );
    expect(maskQueryString("https://example.com/?page=2#access_token=made-up-fragment-token&page=2")).toBe(
      "https://example.com/?page=2#access_token=[Filtered]&page=[Filtered]",
    );
    expect(maskQueryString("https://example.com/#/callback?token=made-up-fragment-token")).toBe(
      "https://example.com/#/callback?token=[Filtered]",
    );
    expect(maskQueryString("https://example.com/docs#pricing")).toBe("https://example.com/docs#pricing");

    const posthog = scrubPostHogPayload({
      api_key: "phc_made_up",
      batch: [
        {
          event: "$pageview",
          properties: {
            token: "phc_made_up",
            distinct_id: "$posthog_cookieless",
            $current_url: "https://example.com/welcome#token=made-up-fragment-token",
          },
        },
      ],
    });
    const sent = JSON.stringify(posthog);
    expect(sent).not.toContain("made-up-fragment-token");
    expect(sent).toContain('"$current_url":"https://example.com/welcome#token=[Filtered]"');
    expect(sent).toContain('"token":"phc_made_up"');
    expect(sent).toContain('"$posthog_cookieless"');
  });
});
