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

  // posthog-js hands before_send the event time as a Date, and PostHog answers 400 to `{}`.
  test("a Date on a capture survives scrubbing", async () => {
    const { scrubPostHogPayload, scrubSentryEvent } = (await import(scrubHref)) as {
      scrubPostHogPayload<T>(value: T): T;
      scrubSentryEvent<T>(event: T): T;
    };
    const timestamp = new Date("2027-01-02T10:00:00.000Z");
    const posthog = scrubPostHogPayload({
      event: "$pageview",
      timestamp,
      properties: { token: "phc_made_up", $time: timestamp, password: "made-up-password" },
      $set_once: { first_seen: timestamp },
    });
    expect(posthog.timestamp).toEqual(timestamp);
    expect(posthog.properties.$time).toEqual(timestamp);
    expect(posthog.$set_once.first_seen).toEqual(timestamp);
    expect(JSON.stringify(posthog)).not.toContain("made-up-password");
    const event = scrubSentryEvent({ extra: { at: timestamp } }) as { extra: { at: Date } };
    expect(event.extra.at).toEqual(timestamp);
  });

  // Sentry's console breadcrumb repeats the text written to the browser console.
  test("an error report leaves out browser console text", async () => {
    const { scrubSentryBreadcrumb, scrubSentryEvent } = (await import(scrubHref)) as {
      scrubSentryBreadcrumb<T>(breadcrumb: T): T | null;
      scrubSentryEvent<T>(event: T): T;
    };
    const text = "made-up-console-text";
    const breadcrumb = {
      category: "console",
      level: "log",
      message: text,
      data: { arguments: [text], logger: "console" },
    };
    expect(JSON.stringify(scrubSentryBreadcrumb(breadcrumb))).not.toContain(text);
    const event = scrubSentryEvent({
      exception: { values: [{ type: "TypeError" }] },
      breadcrumbs: [breadcrumb, { category: "navigation", message: "/docs" }],
    });
    const sent = JSON.stringify(event);
    expect(sent).not.toContain(text);
    expect(sent).toContain("navigation");
    expect(sent).toContain("TypeError");
  });

  // A same-site referrer can still carry an ad click id from the landing address.
  test("a referrer masks ad click ids and keeps campaign tags", async () => {
    const { scrubPostHogPayload } = (await import(scrubHref)) as {
      scrubPostHogPayload<T>(value: T): T;
    };
    const posthog = scrubPostHogPayload({
      event: "$pageview",
      properties: {
        token: "phc_made_up",
        distinct_id: "$posthog_cookieless",
        $current_url: "https://example.com/docs",
        $referrer: "https://example.com/landing?utm_source=newsletter&gclid=made-up-click-id&fbclid=made-up-fb-click",
      },
    });
    const sent = JSON.stringify(posthog);
    expect(sent).not.toContain("made-up-click-id");
    expect(sent).not.toContain("made-up-fb-click");
    expect(sent).toContain("utm_source=newsletter");
    expect(sent).toContain('"token":"phc_made_up"');
  });
});
