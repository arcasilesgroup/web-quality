import type { PostHogConfig } from "./config";
import { scrubPostHogPayload } from "./scrub";

// PostHog page views on the site's shared EU project, counted without cookies:
// `cookieless_mode: "always"` stores nothing in the browser and `person_profiles: "never"`
// turns identify calls into no-ops. Flags and remote settings are off so the project cannot
// turn on replay, heatmaps or surveys.
export async function startPostHog(config: PostHogConfig): Promise<void> {
  const { default: posthog } = await import("posthog-js");
  posthog.init(config.key, {
    api_host: config.host,
    cookieless_mode: "always",
    person_profiles: "never",
    persistence: "memory",
    autocapture: false,
    capture_pageview: true,
    capture_pageleave: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    advanced_disable_flags: true,
    mask_personal_data_properties: true,
    before_send: (capture) => scrubPostHogPayload(capture),
  });
}
