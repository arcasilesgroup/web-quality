// Finds the cookie banner and its controls as a visitor does. The starter's data-cookie
// attributes come first, then the names the profile gives, then the roles and words a
// banner usually carries. Recognising a button does not approve its words: the labels
// rule compares what it reads with `expectedLabels`.

import type { Locator, Page } from "playwright-core";
import type { CookieControl, CookieNames } from "./ready-profile.ts";

export type CookieButton = Exclude<CookieControl, "banner" | "settings">;

type Language = "en" | "es";

/** The words the cookie standard names, one per language; Spanish footers commonly read either of two. */
const STANDARD: Record<Language, Record<CookieButton | "settings", readonly string[]>> = {
  en: { accept: ["Accept all"], necessary: ["Only necessary"], configure: ["Configure"], save: ["Save"], settings: ["Cookie settings"] },
  es: {
    accept: ["Aceptar todo"],
    necessary: ["Solo las necesarias"],
    configure: ["Configurar"],
    save: ["Guardar"],
    settings: ["Configuración de cookies", "Configurar cookies"],
  },
};

/** Other words a visitor reads as the same control, in either language: a page may mislabel its own. */
const ALSO_SEEN: Record<CookieButton | "settings", readonly string[]> = {
  accept: ["Aceptar todas", "Allow all"],
  necessary: ["Reject all", "Reject", "Necessary only", "Rechazar todo", "Rechazar todas", "Rechazar", "Solo necesarias"],
  configure: ["Customise", "Customize", "Manage preferences", "Personalizar"],
  save: ["Save preferences", "Save selection", "Save choices", "Guardar selección", "Guardar preferencias"],
  settings: ["Cookie preferences", "Preferencias de cookies"],
};

function languageOf(language: string): Language {
  return language.toLowerCase().startsWith("es") ? "es" : "en";
}

/** What a control must read: the profile's name for it, or the standard word of the page's language. */
export function expectedLabels(names: CookieNames, control: CookieButton | "settings", language: string): readonly string[] {
  return names[control] ?? STANDARD[languageOf(language)][control];
}

function wordsPattern(names: CookieNames, control: CookieButton | "settings"): RegExp {
  const words = names[control] ?? [...STANDARD.en[control], ...STANDARD.es[control], ...ALSO_SEEN[control]];
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^\\s*(?:${escaped.join("|")})\\s*$`, "i");
}

/** The banner's button for a control, hidden or not found when it matches nothing. */
export function cookieButton(banner: Locator, names: CookieNames, control: CookieButton): Locator {
  return banner
    .locator(`[data-cookie-action="${control}"]`)
    .or(banner.getByRole("button", { name: wordsPattern(names, control) }))
    .first();
}

/** The footer's control that reopens the choice. */
export function cookieSettings(page: Page, names: CookieNames): Locator {
  const footer = page.locator("footer, [role=contentinfo]");
  const name = wordsPattern(names, "settings");
  return footer
    .locator("[data-cookie-settings]")
    .or(footer.getByRole("button", { name }))
    .or(footer.getByRole("link", { name }))
    .first();
}

/** The banner on a page that shows one. The locator stays usable after it closes and reopens. */
export async function findCookieBanner(page: Page, names: CookieNames): Promise<Locator> {
  const marked = page.locator("[data-cookie-banner]");
  if ((await marked.count()) > 0) return marked.first();
  const name = names.banner === undefined ? /cookie/i : new RegExp(names.banner.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
  const named = page.getByRole("dialog", { name }).or(page.getByRole("alertdialog", { name })).or(page.getByRole("region", { name }));
  if ((await named.count()) > 0) return named.first();
  // A plain box with no role: the closest element that holds both main buttons.
  const boxed = page
    .locator("body *")
    .filter({ has: page.getByRole("button", { name: wordsPattern(names, "accept") }) })
    .filter({ has: page.getByRole("button", { name: wordsPattern(names, "necessary") }) });
  if ((await boxed.count()) > 0) return boxed.last();
  return named.first();
}
