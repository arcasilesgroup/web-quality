// Scrubbing that runs before any monitored value leaves the browser. One sensitive-name
// rule and one address masker serve both providers: the monitoring standard keeps
// addresses and query strings, masks sensitive query values, masks every value in a
// fragment that carries pairs, keeps a plain anchor, and never sends passwords,
// sign-in tokens, cookies or form contents.
export const MASKED_VALUE = "[Filtered]";

// Query parameter names are tokenised before matching, so `access_token`,
// `sessionId` and `X-Api-Key` are all caught without masking `utm_source`.
// Ad click ids name one person's click, so a referrer cannot carry them out.
export const MASKED_QUERY_PARAMETERS = [
  "access_token",
  "auth",
  "authorization",
  "bearer",
  "code",
  "cookie",
  "credential",
  "credentials",
  "csrf",
  "dclid",
  "email",
  "fbclid",
  "gclid",
  "id_token",
  "jwt",
  "key",
  "mail",
  "msclkid",
  "password",
  "passwd",
  "phone",
  "pwd",
  "refresh_token",
  "secret",
  "session",
  "sessionid",
  "sid",
  "sig",
  "signature",
  "state",
  "token",
  "xsrf",
];

// Field names that hold form or request contents are dropped wherever a free-form
// record carries them, not only when they appear in a query string.
const SENSITIVE_DATA_FIELDS = ["answer", "body", "content", "data", "form", "message", "payload"];

const SENSITIVE_WORDS = new Set<string>([
  ...MASKED_QUERY_PARAMETERS.flatMap((name) => splitWords(name)),
  ...SENSITIVE_DATA_FIELDS,
]);

function splitWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      return lower.length > 1 && lower.endsWith("s") ? lower.slice(0, -1) : lower;
    });
}

export function isSensitiveName(name: string): boolean {
  return splitWords(name).some((word) => SENSITIVE_WORDS.has(word));
}

function maskQueryPair(pair: string): string {
  const equals = pair.indexOf("=");
  if (equals < 0) return pair;
  const rawName = pair.slice(0, equals);
  let name = rawName;
  try {
    name = decodeURIComponent(rawName.replace(/\+/g, " "));
  } catch {
    // A malformed percent escape cannot hide a name we should recognise.
  }
  return isSensitiveName(name) ? `${rawName}=${MASKED_VALUE}` : pair;
}

// A fragment pair is a token or a prefilled answer, whatever its name. A plain anchor
// such as `#pricing` has no `=` and stays, so in-page links remain diagnosable.
function maskFragment(fragment: string): string {
  if (!fragment.includes("=")) return fragment;
  return fragment
    .split("&")
    .map((pair) => {
      const equals = pair.indexOf("=");
      return equals < 0 ? pair : `${pair.slice(0, equals)}=${MASKED_VALUE}`;
    })
    .join("&");
}

export function maskQueryString(value: string): string {
  const hashAt = value.indexOf("#");
  const fragment = hashAt >= 0 ? value.slice(hashAt + 1) : undefined;
  const beforeHash = hashAt >= 0 ? value.slice(0, hashAt) : value;
  const queryAt = beforeHash.indexOf("?");
  const head = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt);
  const query = queryAt < 0 ? undefined : beforeHash.slice(queryAt + 1);
  const maskedQuery = query === undefined ? "" : `?${query.split("&").map(maskQueryPair).join("&")}`;
  const maskedFragment = fragment === undefined ? "" : `#${maskFragment(fragment)}`;
  return `${head}${maskedQuery}${maskedFragment}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MAX_DEPTH = 8;

export function scrubValue(value: unknown, depth: number = MAX_DEPTH): unknown {
  if (depth <= 0) return undefined;
  if (typeof value === "string") return maskQueryString(value);
  // A Date has no own keys, so walking it as an object would send `{}`.
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => scrubValue(item, depth - 1))
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (isSensitiveName(key)) continue;
      const item = scrubValue(nested, depth - 1);
      if (item !== undefined) cleaned[key] = item;
    }
    return cleaned;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return undefined;
}

function scrubRecord(value: unknown): Record<string, unknown> | undefined {
  const cleaned = scrubValue(value);
  return isPlainObject(cleaned) ? cleaned : undefined;
}

function scrubRequest(request: Record<string, unknown>): Record<string, unknown> {
  const cleaned = { ...request };
  delete cleaned.data;
  delete cleaned.cookies;
  delete cleaned.env;
  if (cleaned.headers !== undefined) {
    const headers = scrubRecord(cleaned.headers);
    if (headers) cleaned.headers = headers;
    else delete cleaned.headers;
  }
  if (typeof cleaned.url === "string") cleaned.url = maskQueryString(cleaned.url);
  if (typeof cleaned.query_string === "string") {
    cleaned.query_string = maskQueryString(`?${cleaned.query_string}`).slice(1);
  }
  return cleaned;
}

function scrubException(exception: Record<string, unknown>): Record<string, unknown> {
  const cleaned = { ...exception };
  if (!Array.isArray(cleaned.values)) return cleaned;
  cleaned.values = cleaned.values.map((entry) => {
    if (!isPlainObject(entry)) return entry;
    const value = { ...entry };
    // The free-form message can repeat a form answer or a token; the error
    // class and its frames still locate the failure.
    delete value.value;
    if (isPlainObject(value.mechanism)) {
      const mechanism = scrubRecord(value.mechanism);
      if (mechanism) value.mechanism = mechanism;
      else delete value.mechanism;
    }
    if (isPlainObject(value.stacktrace) && Array.isArray(value.stacktrace.frames)) {
      value.stacktrace = {
        ...value.stacktrace,
        frames: value.stacktrace.frames.map((frame) => {
          if (!isPlainObject(frame)) return frame;
          const cleanedFrame = scrubRecord(frame) ?? {};
          delete cleanedFrame.vars;
          return cleanedFrame;
        }),
      };
    }
    return value;
  });
  return cleaned;
}

function scrubUser(user: Record<string, unknown>): Record<string, unknown> {
  const cleaned = { ...user };
  // Visitors' IP addresses stay; names and sign-in identities never travel.
  delete cleaned.email;
  delete cleaned.username;
  delete cleaned.name;
  delete cleaned.id;
  return cleaned;
}

export function scrubSentryBreadcrumb<T>(breadcrumb: T): T | null {
  if (!isPlainObject(breadcrumb)) return breadcrumb;
  // The console breadcrumb is the text written in the browser. Leave that text out.
  if (breadcrumb.category === "console") return null;
  const cleaned = { ...breadcrumb };
  delete cleaned.message;
  if (cleaned.data !== undefined) {
    const data = scrubRecord(cleaned.data);
    if (data) cleaned.data = data;
    else delete cleaned.data;
  }
  return cleaned as T;
}

export function scrubSentrySpan<T extends Record<string, unknown>>(span: T): T {
  const cleaned = { ...span };
  if (isPlainObject(cleaned.attributes)) {
    const attributes = scrubRecord(cleaned.attributes) ?? {};
    delete attributes["sentry.status.message"];
    cleaned.attributes = attributes;
  }
  if (typeof cleaned.description === "string") {
    cleaned.description = maskQueryString(cleaned.description);
  }
  return cleaned as T;
}

export function scrubSentryEvent<T>(event: T): T {
  if (!isPlainObject(event)) return event;
  const cleaned = { ...event };
  delete cleaned.message;
  if (isPlainObject(cleaned.logentry)) {
    const logentry = { ...cleaned.logentry };
    delete logentry.message;
    delete logentry.formatted;
    cleaned.logentry = logentry;
  }
  if (isPlainObject(cleaned.request)) cleaned.request = scrubRequest(cleaned.request);
  if (isPlainObject(cleaned.exception)) cleaned.exception = scrubException(cleaned.exception);
  if (Array.isArray(cleaned.breadcrumbs)) {
    cleaned.breadcrumbs = cleaned.breadcrumbs.flatMap((breadcrumb) => {
      const cleanedBreadcrumb = scrubSentryBreadcrumb(breadcrumb);
      return cleanedBreadcrumb === null ? [] : [cleanedBreadcrumb];
    });
  }
  if (cleaned.extra !== undefined) {
    const extra = scrubRecord(cleaned.extra);
    if (extra) cleaned.extra = extra;
    else delete cleaned.extra;
  }
  if (cleaned.contexts !== undefined) {
    const contexts = scrubRecord(cleaned.contexts);
    if (contexts) cleaned.contexts = contexts;
    else delete cleaned.contexts;
  }
  if (cleaned.tags !== undefined) {
    const tags = scrubRecord(cleaned.tags);
    if (tags) cleaned.tags = tags;
    else delete cleaned.tags;
  }
  if (isPlainObject(cleaned.user)) cleaned.user = scrubUser(cleaned.user);
  if (typeof cleaned.transaction === "string") {
    cleaned.transaction = maskQueryString(cleaned.transaction);
  }
  if (Array.isArray(cleaned.spans)) {
    cleaned.spans = cleaned.spans.map((span) =>
      isPlainObject(span) ? scrubSentrySpan(span) : span,
    );
  }
  return cleaned as T;
}

// PostHog's payload carries its own structural keys (`api_key`, `batch`, and
// `$`-prefixed properties), and PostHog drops an event whose required
// properties (`token`, `distinct_id`) a before_send removed. Keep those names,
// mask addresses everywhere, and drop other sensitive names from event
// properties and person sets.
const POSTHOG_REQUIRED_PROPERTIES = new Set(["token", "distinct_id"]);

export function scrubPostHogPayload<T>(value: T): T {
  return scrubPostHogNode(value) as T;
}

function scrubPostHogProperties(value: unknown, depth: number, keepRequired: boolean): unknown {
  if (depth <= 0) return undefined;
  if (typeof value === "string") return maskQueryString(value);
  // A Date has no own keys, so walking it as an object would send `{}`.
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => scrubPostHogProperties(item, depth - 1, keepRequired))
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      const required = keepRequired && POSTHOG_REQUIRED_PROPERTIES.has(key);
      if (!key.startsWith("$") && !required && isSensitiveName(key)) continue;
      const item = scrubPostHogProperties(nested, depth - 1, keepRequired);
      if (item !== undefined) cleaned[key] = item;
    }
    return cleaned;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return undefined;
}

function scrubPostHogNode(value: unknown, depth: number = MAX_DEPTH): unknown {
  if (depth <= 0) return undefined;
  if (typeof value === "string") return maskQueryString(value);
  // A Date has no own keys, so walking it as an object would send `{}`.
  if (value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => scrubPostHogNode(item, depth - 1))
      .filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (key === "properties" || key === "$set" || key === "$set_once") {
        const item = scrubPostHogProperties(nested, depth - 1, key === "properties");
        if (item !== undefined) cleaned[key] = item;
        continue;
      }
      const item = scrubPostHogNode(nested, depth - 1);
      if (item !== undefined) cleaned[key] = item;
    }
    return cleaned;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return undefined;
}
