import type { MonitoringConfig } from "./config";

// Providers load as their own chunks only when configured. A provider that fails to load
// or start never breaks the page.
export async function startMonitoring(config: MonitoringConfig): Promise<void> {
  const starts: Promise<void>[] = [];
  if (config.sentry !== undefined) {
    const sentry = config.sentry;
    starts.push(
      import("./sentry")
        .then(({ startSentry }) => startSentry(sentry))
        .catch(() => undefined),
    );
  }
  if (config.posthog !== undefined) {
    const posthog = config.posthog;
    starts.push(
      import("./posthog")
        .then(({ startPostHog }) => startPostHog(posthog))
        .catch(() => undefined),
    );
  }
  await Promise.all(starts);
}
