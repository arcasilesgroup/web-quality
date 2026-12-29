// The browser's record of a cookie choice: the purposes accepted, every purpose that
// existed when the visitor answered, and when they answered. A stored choice that does
// not know a purpose now declared is treated as no choice, so a new purpose asks again.
export interface CookieChoice {
  readonly accepted: readonly string[];
  readonly known: readonly string[];
  readonly at: number;
}

export const COOKIE_CHOICE_MONTHS = 12;

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** The stored choice, or null when it is missing, malformed or older than its lifetime. */
export function readCookieChoice(name = "cookie_choice", now: number = Date.now()): CookieChoice | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const raw = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (raw === undefined) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw.slice(prefix.length))) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (!isStringList(record["accepted"]) || !isStringList(record["known"])) return null;
    const at = record["at"];
    if (typeof at !== "number" || !Number.isFinite(at)) return null;
    const lifetime = COOKIE_CHOICE_MONTHS * 30 * 24 * 60 * 60 * 1000;
    if (now - at > lifetime) return null;
    return { accepted: record["accepted"], known: record["known"], at };
  } catch {
    return null;
  }
}

/** Whether a purpose may be used on this page: stored choice, current purpose, not expired. */
export function hasConsent(purposeId: string, name = "cookie_choice", currentPurposes: readonly string[] = [purposeId]): boolean {
  const choice = readCookieChoice(name);
  if (choice === null) return false;
  if (!currentPurposes.every((id) => choice.known.includes(id))) return false;
  return choice.accepted.includes(purposeId);
}

export function writeCookieChoice(name: string, accepted: readonly string[], known: readonly string[], months = COOKIE_CHOICE_MONTHS): void {
  const value: CookieChoice = { accepted: [...accepted], known: [...known], at: Date.now() };
  const seconds = Math.round((months * 365 * 24 * 60 * 60) / 12);
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(JSON.stringify(value))}; Max-Age=${seconds}; Path=/; SameSite=Lax${secure}`;
}
