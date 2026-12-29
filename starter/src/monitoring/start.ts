import { resolveMonitoringConfig } from "./config";
import { startMonitoring } from "./client";

declare const __APP_RELEASE__: string | undefined;

const env = import.meta.env;
const config = resolveMonitoringConfig(env, {
  environment: env.PROD ? "production" : "development",
  // A site that does not define `__APP_RELEASE__` can set PUBLIC_SENTRY_RELEASE instead.
  release: typeof __APP_RELEASE__ === "string" ? __APP_RELEASE__ : "",
});

// Monitoring starts after the page's own load work so it does not compete with fonts,
// images or the page's interaction script.
function afterLoadAndIdle(): Promise<void> {
  return new Promise((resolve) => {
    const whenIdle = (): void => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(() => resolve(), { timeout: 4000 });
      } else {
        setTimeout(resolve, 1500);
      }
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
  });
}

void afterLoadAndIdle().then(() => startMonitoring(config));
