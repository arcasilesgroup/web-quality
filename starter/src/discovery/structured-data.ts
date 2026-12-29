// The JSON-LD graph every page carries (schema.org, JSON-LD 1.1). Every fact is read
// from the site's own data; a node names only what the page shows.
import { LANGUAGE, SAME_AS, SITE, SITE_URL, absolute } from "../data/site";

const ORGANIZATION_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;

export interface PageFacts {
  readonly path: string;
  readonly title: string;
  readonly description: string;
}

export function structuredDataFor(page: PageFacts): Record<string, unknown> {
  const url = absolute(page.path);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": ORGANIZATION_ID,
        name: SITE,
        url: `${SITE_URL}/`,
        sameAs: [...SAME_AS],
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: SITE,
        url: `${SITE_URL}/`,
        inLanguage: LANGUAGE,
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: page.title,
        description: page.description,
        inLanguage: LANGUAGE,
        isPartOf: { "@id": WEBSITE_ID },
      },
    ],
  };
}

/** `<` is written as `\u003c`, which JSON reads as the same character, so no string can close the script element early. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
