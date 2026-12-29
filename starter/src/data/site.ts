// The site's identity comes from website-ready.json, the same profile the ready check
// reads, so the privacy page and the check never disagree. The placeholder values in this
// file are the ones a new site replaces; the starter ships no brand and no private name.
import profile from "../../website-ready.json";

export interface CookieStorageEntry {
  readonly name: string;
  readonly type: string;
  readonly provider: string;
  readonly purpose: string;
  readonly duration: string;
}

export interface CookiePurposeDeclaration {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly provider?: string;
  readonly hosts: readonly string[];
  readonly storage: readonly CookieStorageEntry[];
}

export interface CookieEmbedDeclaration {
  readonly id: string;
  readonly provider: string;
  readonly kind: "map" | "video";
  readonly title: string;
  readonly src: string;
  readonly hosts: readonly string[];
}

export interface CookieDeclaration {
  readonly page: string;
  readonly choice: { readonly name: string; readonly months: number };
  readonly necessary: readonly CookieStorageEntry[];
  readonly necessaryHosts: readonly string[];
  readonly purposes: readonly CookiePurposeDeclaration[];
  readonly embeds: readonly CookieEmbedDeclaration[];
}

export const SITE = profile.site;
export const OWNER = profile.owner;
export const PRIVACY_PATH = profile.privacy;
export const PROVIDERS: {
  readonly errors?: { readonly name: string };
  readonly visits?: { readonly name: string };
} = profile.providers;
export const COOKIES: CookieDeclaration = (profile as { cookies?: CookieDeclaration }).cookies ?? {
  page: "/cookies",
  choice: { name: "cookie_choice", months: 12 },
  necessary: [],
  necessaryHosts: [],
  purposes: [],
  embeds: [],
};

export const SITE_URL = (import.meta.env.SITE as string).replace(/\/+$/, "");

/** Official profiles search engines join to this site; replace with the owner's own. */
export const SAME_AS = ["https://example.com/"];
/** Where a visitor writes about privacy. */
export const PRIVACY_CONTACT = "privacy@example.com";
/** The language of the pages; change it with the page text for a client. */
export const LANGUAGE = "en";

export const HOME = {
  title: `${SITE}: a small website that starts ready`,
  description: `${SITE} is a small placeholder website that starts with search, privacy and security already in place.`,
  heading: SITE,
  intro: `${SITE} is a small website that starts with a privacy notice, a sitemap, an llms.txt map, a real 404 page and security headers already in place.`,
};

export function absolute(path: string): string {
  return new URL(path, `${SITE_URL}/`).href;
}
