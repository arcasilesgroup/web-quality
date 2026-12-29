// Public build-time settings for site monitoring. A site is built with no PUBLIC_ provider
// value when monitoring stays off; the launch task turns it on by setting these in the
// host's build environment. One visit in ten is sampled for performance (the monitoring
// standard's tracesSampleRate).
export const SENTRY_TRACES_SAMPLE_RATE = 0.1;
export const POSTHOG_DEFAULT_HOST = "https://eu.i.posthog.com";

export interface MonitoringEnv {
  PUBLIC_SENTRY_DSN?: string;
  PUBLIC_SENTRY_ENVIRONMENT?: string;
  PUBLIC_SENTRY_RELEASE?: string;
  PUBLIC_POSTHOG_KEY?: string;
  PUBLIC_POSTHOG_HOST?: string;
}

export interface SentryConfig {
  dsn: string;
  environment: string;
  release: string;
  tracesSampleRate: number;
}

export interface PostHogConfig {
  key: string;
  host: string;
}

export interface MonitoringConfig {
  sentry?: SentryConfig;
  posthog?: PostHogConfig;
}

export interface MonitoringDefaults {
  environment: string;
  release: string;
}

const trimmed = (value: string | undefined): string => value?.trim() ?? "";

export function resolveMonitoringConfig(env: MonitoringEnv, defaults: MonitoringDefaults): MonitoringConfig {
  const config: MonitoringConfig = {};
  const dsn = trimmed(env.PUBLIC_SENTRY_DSN);
  if (dsn !== "") {
    config.sentry = {
      dsn,
      environment: trimmed(env.PUBLIC_SENTRY_ENVIRONMENT) || defaults.environment,
      release: trimmed(env.PUBLIC_SENTRY_RELEASE) || defaults.release,
      tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
    };
  }
  const key = trimmed(env.PUBLIC_POSTHOG_KEY);
  if (key !== "") {
    config.posthog = {
      key,
      host: (trimmed(env.PUBLIC_POSTHOG_HOST) || POSTHOG_DEFAULT_HOST).replace(/\/+$/, ""),
    };
  }
  return config;
}

export function hasMonitoringConfig(env: MonitoringEnv): boolean {
  return trimmed(env.PUBLIC_SENTRY_DSN) !== "" || trimmed(env.PUBLIC_POSTHOG_KEY) !== "";
}
