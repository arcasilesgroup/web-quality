// llms.txt (llmstxt.org): the short map an AI agent reads first. Every fact comes from
// website-ready.json, so the map and the privacy page cannot disagree.
import { COOKIES, HOME, LANGUAGE, OWNER, PRIVACY_PATH, PROVIDERS, SITE, absolute } from "../data/site";

export function llmsTxt(): string {
  const lines = [
    `# ${SITE}`,
    "",
    `> ${HOME.description}`,
    "",
    "## Pages",
    "",
    `- [Home](${absolute("/")}): ${HOME.description}`,
    `- [Privacy](${absolute(`${PRIVACY_PATH}/`)}): what this website collects, who receives it and how long it is kept.`,
    `- [Cookies](${absolute(`${COOKIES.page}/`)}): cookies, browser storage and outside content this website uses.`,
    "",
    "## Key facts",
    "",
    `- Owner: ${OWNER}.`,
    `- Language: ${LANGUAGE}.`,
  ];
  if (PROVIDERS.errors !== undefined) {
    lines.push(`- Error and performance reports: ${PROVIDERS.errors.name} in the European Union, kept for 30 days.`);
  }
  if (PROVIDERS.visits !== undefined) {
    lines.push(`- Cookieless page counts: ${PROVIDERS.visits.name} in the European Union, kept for 12 months.`);
  }
  lines.push("");
  return lines.join("\n");
}
