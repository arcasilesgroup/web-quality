// The site's robots.txt (RFC 9309): every page is public and meant to be found, quoted in
// AI answers and learned from. A site that should stay out of AI training changes
// ai-train=no here and nowhere else.
import { absolute } from "../data/site";

export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=yes";

export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    `Content-Signal: ${CONTENT_SIGNAL}`,
    "",
    `Sitemap: ${absolute("/sitemap.xml")}`,
    "",
  ].join("\n");
}
