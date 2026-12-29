import type { SentryConfig } from "./config";
import { MASKED_QUERY_PARAMETERS, scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan } from "./scrub";

// Sentry's browser SDK in the site's own EU project. The SDK is imported only when a DSN
// is configured, so an unconfigured build ships and loads nothing.
export async function startSentry(config: SentryConfig): Promise<void> {
  const Sentry = await import("@sentry/browser");
  Sentry.init({
    dsn: config.dsn,
    environment: config.environment,
    release: config.release,
    tracesSampleRate: config.tracesSampleRate,
    integrations: [Sentry.browserTracingIntegration()],
    // The SDK promises these categories are collected and cleaned before they leave the
    // browser. `userInfo` stays on so Sentry keeps visitors' IP addresses, which the
    // monitoring standard asks for.
    dataCollection: {
      userInfo: true,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: { deny: MASKED_QUERY_PARAMETERS },
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
    },
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
    beforeSendSpan: (span) => scrubSentrySpan(span as unknown as Record<string, unknown>) as typeof span,
  });
}
