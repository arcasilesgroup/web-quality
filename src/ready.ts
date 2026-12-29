// `web-quality ready <address>`: the 15-point website standard, answered point by point
// from read-only GET requests and the site's own profile. The search and AI-answer rules
// are not written again here: they are the ai-geo-seo probe's, vendored unchanged beside
// this file (src/geo-seo/probe.mjs) and pinned by commit and sha256 in the report.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { type Finding as ProbeFinding, type Report as ProbeReport, CRAWLERS, parseRobots, probeSite } from "./geo-seo/probe.mjs";
import { checkCookies, cookieSummary } from "./cookies.ts";
import {
  POINTS,
  type PointId,
  type PointStatus,
  type Provider,
  type ReadyProfile,
  ReadyFailure,
  type StepsGuide,
} from "./ready-profile.ts";

/** Where the search and AI-answer rules come from, and the exact bytes this package carries. */
export const PROBE_SOURCE = {
  repository: "arcasilesgroup/ai-engineering",
  path: "skills/ai-geo-seo/scripts/probe.mjs",
  commit: "5827eb5373be445918399a80b543b13e1314741b",
  sha256: "46ee23d65d78515d24eb8c532ca6cacae2d5fb2a0ca6fd037645d40308d3a264",
} as const;

/** A point marked watched must show a check inside this window. */
export const WATCH_RECENT_DAYS = 30;

/** A home page whose body text after removing scripts is shorter than this cannot be read without scripts. */
export const MIN_MAIN_TEXT_WORDS = 10;

const MAX_WAIT_MS = 15_000;
const READY_USER_AGENT = "web-quality-ready/1 (+https://github.com/arcasilesgroup/web-quality)";
const MISSING_PATH = "/web-quality-ready-missing";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface PointResult {
  readonly id: PointId;
  readonly title: string;
  readonly status: PointStatus;
  readonly why: string;
}

export interface ReadySummary {
  readonly points: number;
  readonly works: number;
  readonly notNeeded: number;
  readonly off: number;
  readonly missing: number;
  readonly notProven: number;
}

export interface ReadyReport {
  readonly schema: 1;
  readonly target: string;
  readonly ready: boolean;
  readonly summary: ReadySummary;
  readonly points: readonly PointResult[];
  readonly rules: {
    readonly source: string;
    readonly commit: string;
    readonly sha256: string;
    readonly unchanged: true;
  };
}

export interface ReadyOptions {
  readonly address: string;
  readonly profile: ReadyProfile;
  readonly repoDir: string;
  readonly fetchImpl?: FetchLike;
  readonly now?: Date;
}

interface Fetched {
  readonly status: number;
  readonly headers: Headers;
  readonly body: string;
}

interface PrivacyEvidence {
  readonly url: string;
  readonly status: number;
  readonly text: string;
}

interface VersionEvidence {
  readonly url: string;
  readonly status: number;
  readonly value: string | null;
  readonly problem: string | null;
}

interface Evidence {
  readonly origin: string;
  readonly home: Fetched;
  readonly probe: ProbeReport;
  readonly sitemapPaths: ReadonlySet<string> | null;
  readonly publicPages: readonly string[];
  readonly pages: ReadonlyMap<string, Fetched>;
  readonly missingStatus: number;
  readonly privacy: PrivacyEvidence | null;
  readonly privacyLinkMissing: readonly string[];
  readonly gitMain: { readonly sha: string | null; readonly reason: string };
  readonly version: VersionEvidence | null;
}

/** The local calendar day as YYYY-MM-DD, so proof dates compare the way they are written. */
export function todayIso(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function get(url: string, fetchImpl: FetchLike): Promise<Fetched> {
  try {
    const response = await fetchImpl(url, {
      headers: { "User-Agent": READY_USER_AGENT, Accept: "*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(MAX_WAIT_MS),
    });
    return { status: response.status, headers: response.headers, body: await response.text() };
  } catch {
    return { status: 0, headers: new Headers(), body: "" };
  }
}

function resolveSiteUrl(value: string, origin: string): URL | null {
  try {
    const url = new URL(value, origin);
    return /^https?:$/.test(url.protocol) && url.host !== "" ? url : null;
  } catch {
    return null;
  }
}

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");
}

function visibleText(html: string): string {
  return decodeEntities(stripTags(html)).replace(/\s+/g, " ").trim();
}

function looksLikeHtml(response: Fetched): boolean {
  return response.headers.get("content-type")?.includes("text/html") === true || /^\s*<(?:!doctype|html)/i.test(response.body);
}

interface Anchor {
  readonly href: string;
  readonly text: string;
}

function anchorsOf(html: string): Anchor[] {
  const anchors: Anchor[] = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attributes = match[1] ?? "";
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes);
    const href = decodeEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
    if (href === "") continue;
    const text = visibleText(match[2] ?? "");
    anchors.push({ href, text });
  }
  return anchors;
}

/** Same-origin page links on a page, skipping files and machine-only paths. */
function internalPagePaths(html: string, origin: string): string[] {
  const paths = new Set<string>();
  for (const anchor of anchorsOf(html)) {
    if (/^(?:mailto:|tel:|javascript:|data:)/i.test(anchor.href)) continue;
    let url: URL;
    try {
      url = new URL(anchor.href, origin);
    } catch {
      continue;
    }
    if (url.origin !== origin) continue;
    if (url.pathname.startsWith("/.well-known/") || url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) continue;
    const last = url.pathname.split("/").filter((part) => part !== "").pop() ?? "";
    if (last.includes(".")) continue;
    paths.add(normalizePath(url.pathname));
  }
  return [...paths];
}

function isPrivacyLink(anchor: Anchor, profilePrivacy: string | undefined, origin: string): boolean {
  if (profilePrivacy !== undefined) {
    const target = resolveSiteUrl(profilePrivacy, origin);
    const link = resolveSiteUrl(anchor.href, origin);
    if (target !== null && link !== null && target.origin === link.origin && normalizePath(link.pathname) === normalizePath(target.pathname)) return true;
  }
  const haystack = `${anchor.href} ${anchor.text}`;
  return /privacy|privacidad|protecci[oó]n de datos|data protection|aviso legal|legal notice/i.test(haystack);
}

/** Reads the sitemap named by robots.txt (or /sitemap.xml), following one sitemap index level. */
async function sitemapPathsAt(origin: string, sitemapRef: string, fetchImpl: FetchLike): Promise<Set<string> | null> {
  const first = resolveSiteUrl(sitemapRef, origin);
  if (first === null) return null;
  const queue = [first.href];
  const seen = new Set<string>();
  const paths = new Set<string>();
  let readAny = false;
  while (queue.length > 0 && seen.size < 20) {
    const url = queue.shift() as string;
    if (seen.has(url)) continue;
    seen.add(url);
    const response = await get(url, fetchImpl);
    if (response.status !== 200) continue;
    const locs = [...response.body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((match) => decodeEntities(match[1] ?? "").trim());
    if (/<sitemapindex[\s>]/i.test(response.body)) {
      for (const loc of locs) {
        const child = resolveSiteUrl(loc, origin);
        if (child !== null) queue.push(child.href);
      }
      continue;
    }
    readAny = true;
    for (const loc of locs) {
      const resolved = resolveSiteUrl(loc, origin);
      if (resolved !== null && resolved.origin === origin) paths.add(normalizePath(resolved.pathname));
    }
  }
  return readAny ? paths : null;
}

function readGitMain(repoDir: string): { sha: string | null; reason: string } {
  const result = spawnSync("git", ["rev-parse", "main"], { cwd: repoDir, encoding: "utf8" });
  const stdout = typeof result.stdout === "string" ? result.stdout.trim() : "";
  if (result.status === 0 && /^[0-9a-f]{40}$/i.test(stdout)) return { sha: stdout.toLowerCase(), reason: "" };
  const stderr = typeof result.stderr === "string" ? result.stderr.trim() : "";
  return { sha: null, reason: stderr !== "" ? stderr : "git rev-parse main failed" };
}

function readVersion(body: string, field: string | undefined): { value: string | null; problem: string | null } {
  if (field === undefined) {
    const value = body.trim();
    return value === "" ? { value: null, problem: null } : { value, problem: null };
  }
  try {
    const document = JSON.parse(body) as unknown;
    if (typeof document !== "object" || document === null || Array.isArray(document)) {
      return { value: null, problem: `the version file is not a JSON object with field "${field}"` };
    }
    const raw = (document as Record<string, unknown>)[field];
    if (raw === undefined || raw === null) return { value: null, problem: `the version file has no "${field}" field` };
    const value = String(raw).trim();
    return value === "" ? { value: null, problem: `the version file field "${field}" is empty` } : { value, problem: null };
  } catch {
    return { value: null, problem: `the version file is not JSON with field "${field}"` };
  }
}

async function collectEvidence(origin: string, profile: ReadyProfile, repoDir: string, fetchImpl: FetchLike): Promise<Evidence> {
  const home = await get(`${origin}/`, fetchImpl);
  if (home.status === 0) {
    throw new ReadyFailure("NO_RESPONSE", `${origin} did not answer`, `Check the address and the network, then run \`web-quality ready ${origin}/\` again`);
  }
  const probe = await probeSite({ url: origin, pages: ["/"], fetchImpl });
  const robotsResponse = await get(`${origin}/robots.txt`, fetchImpl);
  const robots =
    robotsResponse.status === 200 && !looksLikeHtml(robotsResponse)
      ? parseRobots(robotsResponse.body)
      : { groups: [], sitemaps: [], signals: [] };
  const sitemapPaths = await sitemapPathsAt(origin, robots.sitemaps[0] ?? "/sitemap.xml", fetchImpl);

  const publicPages = ["/", ...internalPagePaths(home.body, origin).filter((path) => path !== "/")];
  const pages = new Map<string, Fetched>();
  pages.set("/", home);
  for (const path of publicPages) {
    if (path === "/") continue;
    pages.set(path, await get(`${origin}${path}`, fetchImpl));
  }
  const missingStatus = (await get(`${origin}${MISSING_PATH}`, fetchImpl)).status;

  const privacyLinkMissing: string[] = [];
  let privacyHref: string | null = null;
  for (const path of publicPages) {
    const page = pages.get(path);
    const html = page?.status === 200 ? page.body : "";
    const anchor = anchorsOf(html).find((candidate) => isPrivacyLink(candidate, profile.privacy, origin));
    if (anchor === undefined) privacyLinkMissing.push(path);
    else if (privacyHref === null) privacyHref = anchor.href;
  }
  let privacy: PrivacyEvidence | null = null;
  if (privacyHref !== null) {
    const privacyUrl = resolveSiteUrl(privacyHref, origin);
    if (privacyUrl !== null) {
      const cached = privacyUrl.origin === origin ? pages.get(normalizePath(privacyUrl.pathname)) : undefined;
      const fetched = cached ?? (await get(privacyUrl.href, fetchImpl));
      privacy = { url: normalizePath(privacyUrl.pathname), status: fetched.status, text: visibleText(fetched.body) };
    }
  }

  const gitMain = readGitMain(repoDir);

  let version: VersionEvidence | null = null;
  if (profile.version !== undefined) {
    const versionUrl = resolveSiteUrl(profile.version.url, origin);
    if (versionUrl === null) {
      version = { url: profile.version.url, status: 0, value: null, problem: `the version file URL is not valid (${profile.version.url})` };
    } else {
      const response = await get(versionUrl.href, fetchImpl);
      const parsed = response.status === 200 ? readVersion(response.body, profile.version.field) : { value: null, problem: null };
      version = { url: versionUrl.pathname, status: response.status, value: parsed.value, problem: parsed.problem };
    }
  }

  return {
    origin,
    home,
    probe,
    sitemapPaths,
    publicPages,
    pages,
    missingStatus,
    privacy,
    privacyLinkMissing,
    gitMain,
    version,
  };
}

const SEARCH_ROBOTS_IDS = new Set(["robots.html", "robots.unreachable", "robots.missing"]);
const GOOGLE_AND_BING = new Set(["Googlebot", "Bingbot"]);
const AI_ANSWER_CRAWLERS = new Set(CRAWLERS.filter((crawler) => crawler.role !== "training" && !GOOGLE_AND_BING.has(crawler.agent)).map((crawler) => crawler.agent));

function isSearchFinding(finding: ProbeFinding): boolean {
  if (finding.severity === "info") return false;
  if (finding.category === "index" || finding.category === "entity") return true;
  if (finding.category !== "crawl") return false;
  if (SEARCH_ROBOTS_IDS.has(finding.id)) return true;
  const crawler = finding.id.slice("crawler.".length);
  return finding.id.startsWith("crawler.") && GOOGLE_AND_BING.has(crawler);
}

function isAiAnswersFinding(finding: ProbeFinding): boolean {
  if (finding.category === "answer") return finding.id.startsWith("llms.");
  if (finding.category === "safety") return finding.severity === "fail";
  if (finding.category !== "crawl") return false;
  if (finding.id === "robots.content-signal") return finding.severity !== "info";
  if (!finding.id.startsWith("crawler.") || finding.severity === "info") return false;
  return AI_ANSWER_CRAWLERS.has(finding.id.slice("crawler.".length));
}

function findingLine(finding: ProbeFinding): string {
  return `${finding.id} at ${finding.where}: ${finding.message}`;
}

const REQUIRED_HEADERS: readonly { readonly name: string; readonly satisfies?: (value: string) => boolean }[] = [
  { name: "strict-transport-security" },
  { name: "content-security-policy" },
  { name: "x-content-type-options", satisfies: (value) => /\bnosniff\b/i.test(value) },
  { name: "referrer-policy" },
  { name: "permissions-policy" },
];

const RETENTION_PATTERN = /\b\d+\s*(?:d[ií]as?|days?|meses?|months?|a[ñn]os?|years?|horas?|hours?|semanas?|weeks?)\b/i;

function pageDeclaresProvider(home: Fetched, provider: Provider): boolean {
  if (home.status !== 200) return false;
  const marker = (provider.marker ?? provider.name).toLowerCase();
  return home.body.toLowerCase().includes(marker);
}

type ProofCheck = { readonly ok: true; readonly date: string } | { readonly ok: false; readonly why: string };

function proofOf(profile: ReadyProfile, name: keyof ReadyProfile["proofs"], today: string): ProofCheck {
  const date = profile.proofs[name];
  if (date === undefined) return { ok: false, why: `the profile records no dated proof (proofs.${name})` };
  if (date > today) return { ok: false, why: `proofs.${name} is in the future (${date})` };
  return { ok: true, date };
}

function daysBefore(date: string, today: string): number {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

function versionMatches(live: string, mainSha: string): boolean {
  const value = live.trim().toLowerCase();
  if (value === mainSha) return true;
  return /^[0-9a-f]{7,40}$/.test(value) && mainSha.startsWith(value);
}

function shortVersion(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 12 ? trimmed.slice(0, 7) : trimmed;
}

function headingsOf(markdown: string): string[] {
  const headings: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1] !== undefined) headings.push(match[1].trim());
  }
  return headings;
}

function checkSteps(profile: ReadyProfile, repoDir: string): { status: PointStatus; why: string } {
  const steps: StepsGuide | undefined = profile.steps;
  if (steps === undefined) return { status: "missing", why: "the profile declares no written steps file (steps.file)" };
  const full = resolve(repoDir, steps.file);
  const inside = relative(repoDir, full);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    return { status: "missing", why: `the steps file ${steps.file} is outside the repository` };
  }
  let markdown: string;
  try {
    markdown = readFileSync(full, "utf8");
  } catch {
    return { status: "missing", why: `the steps file ${steps.file} is not in the repository` };
  }
  const present = headingsOf(markdown);
  const absent = steps.headings.filter((heading) => !present.some((found) => found.toLowerCase().includes(heading.toLowerCase())));
  if (absent.length > 0) return { status: "missing", why: `the written steps lack heading(s): ${absent.join(", ")}` };
  return { status: "works", why: `${steps.file} names ${steps.headings.join(", ")}` };
}

type Outcome = { readonly status: PointStatus; readonly why: string };

interface GradingContext {
  readonly evidence: Evidence;
  readonly profile: ReadyProfile;
  readonly repoDir: string;
  readonly today: string;
  readonly cookieOutcome: Outcome | undefined;
}

function gradeProvider(context: GradingContext, role: "errors" | "visits", proofName: "errors" | "visits", done: string): Outcome {
  const provider = context.profile.providers[role];
  if (provider === undefined) return { status: "missing", why: `the profile declares no ${role} provider` };
  if (provider.region !== undefined && provider.region.toLowerCase() !== "eu") {
    return { status: "missing", why: `${provider.name} is declared outside the EU (${provider.region})` };
  }
  if (!pageDeclaresProvider(context.evidence.home, provider)) {
    return { status: "off", why: `${provider.name} is declared in the profile but the page does not declare it` };
  }
  const proof = proofOf(context.profile, proofName, context.today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  return { status: "works", why: `${provider.name} on the page; ${done} on ${proof.date}` };
}

function gradeLogs({ profile, today }: GradingContext): Outcome {
  const provider = profile.providers.logs;
  if (provider === undefined) return { status: "missing", why: "the profile declares no logs provider" };
  const proof = proofOf(profile, "logs", today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  return { status: "works", why: `${provider.name}; warnings and errors arrive with secrets masked on ${proof.date}` };
}

function gradeWatched({ profile, today }: GradingContext): Outcome {
  const provider = profile.providers.watched;
  if (provider === undefined) return { status: "missing", why: "the profile declares no watch provider" };
  const proof = proofOf(profile, "watched", today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  if (daysBefore(proof.date, today) > WATCH_RECENT_DAYS) {
    return { status: "missing", why: `the last check recorded in the profile (${proof.date}) is older than ${WATCH_RECENT_DAYS} days` };
  }
  return { status: "works", why: `${provider.name}; last check ${proof.date}` };
}

function gradeSearch({ evidence }: GradingContext): Outcome {
  const problems = evidence.probe.findings.filter(isSearchFinding).map(findingLine);
  if (evidence.missingStatus !== 404) problems.push(`a missing address answers ${evidence.missingStatus}, not 404`);
  if (evidence.sitemapPaths === null) {
    if (!problems.some((problem) => problem.startsWith("sitemap."))) problems.push("the sitemap could not be read");
  } else {
    for (const path of evidence.publicPages) {
      if (!evidence.sitemapPaths.has(path)) problems.push(`the sitemap does not list ${path}`);
    }
  }
  if (problems.length > 0) return { status: "missing", why: problems.join("; ") };
  return {
    status: "works",
    why: `title, description, canonical, language, share picture and structured data answer; the sitemap lists ${evidence.publicPages.length} page(s); a missing address answers 404`,
  };
}

function gradeAiAnswers({ evidence }: GradingContext): Outcome {
  const problems = evidence.probe.findings.filter(isAiAnswersFinding).map(findingLine);
  const mainText = evidence.home.status === 200 ? visibleText(extractBody(evidence.home.body)) : "";
  const words = mainText === "" ? 0 : mainText.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  if (words < MIN_MAIN_TEXT_WORDS) problems.push(`the main text is not readable without scripts (${words} words)`);
  if (problems.length > 0) return { status: "missing", why: problems.join("; ") };
  return {
    status: "works",
    why: `llms.txt answers, crawlers are allowed, and the main text reads without scripts (${words} words)`,
  };
}

function gradeAgents({ evidence, profile, today }: GradingContext): Outcome {
  const problems = evidence.probe.findings
    .filter((finding) => finding.category === "agent" && finding.id === "agent.json")
    .map(findingLine);
  if (evidence.probe.surfaces.length === 0) {
    problems.push(
      "no agent surface answers (/.well-known/api-catalog, /.well-known/mcp/server-card.json, /.well-known/agent-card.json, /openapi.json)",
    );
  }
  const proof = proofOf(profile, "agents", today);
  if (!proof.ok) problems.push(proof.why);
  if (problems.length > 0 || !proof.ok) return { status: "missing", why: problems.join("; ") };
  return {
    status: "works",
    why: `${evidence.probe.surfaces.join(", ")} answers; its own contract test passed on ${proof.date}`,
  };
}

function gradeHeaders({ evidence }: GradingContext): Outcome {
  const missing = REQUIRED_HEADERS.filter((header) => {
    const value = evidence.home.headers.get(header.name);
    return value === null || value.trim() === "" || (header.satisfies !== undefined && !header.satisfies(value));
  }).map((header) => header.name);
  if (missing.length > 0) return { status: "missing", why: `missing security headers: ${missing.join(", ")}` };
  return { status: "works", why: "HSTS, content policy, nosniff, referrer policy and permissions policy answer" };
}

function gradeAccessibility({ profile, today }: GradingContext): Outcome {
  const proof = proofOf(profile, "accessibility", today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  return { status: "works", why: `web-quality found no WCAG 2.2 AA failure on ${proof.date}` };
}

function gradePrivacy({ evidence, profile }: GradingContext): Outcome {
  const problems: string[] = [];
  for (const path of evidence.privacyLinkMissing) problems.push(`no privacy link on ${path}`);
  if (evidence.privacyLinkMissing.length === 0 && evidence.privacy === null) problems.push("no privacy link found");
  const privacy = evidence.privacy;
  // Only providers that receive visitor data (errors and visits) belong in the privacy text.
  const providers = [profile.providers.errors, profile.providers.visits].filter(
    (provider): provider is Provider => provider !== undefined,
  );
  if (privacy !== null) {
    if (privacy.status !== 200) problems.push(`the privacy page ${privacy.url} answers ${privacy.status}`);
    else {
      const text = privacy.text.toLowerCase();
      for (const provider of providers) {
        if (!text.includes(provider.name.toLowerCase())) problems.push(`the privacy text does not name ${provider.name}`);
      }
      const host = new URL(evidence.origin).hostname.toLowerCase();
      const names = [profile.site?.toLowerCase(), host, host.replace(/^www\./, "")].filter(
        (name): name is string => name !== undefined && name !== "",
      );
      if (!names.some((name) => text.includes(name))) {
        problems.push(`the privacy text does not name the site (${profile.site ?? host})`);
      }
      if (profile.owner !== undefined && !text.includes(profile.owner.toLowerCase())) {
        problems.push(`the privacy text does not name its owner (${profile.owner})`);
      }
      if (!RETENTION_PATTERN.test(privacy.text)) problems.push("the privacy text does not say how long data is kept");
    }
  }
  if (problems.length > 0) return { status: "missing", why: problems.join("; ") };
  const owner = profile.owner === undefined ? "" : ", its owner";
  const everyProvider = providers.length === 0 ? "" : ", every provider";
  return {
    status: "works",
    why: `linked on ${evidence.publicPages.length} page(s); names the site${owner}${everyProvider}; says how long data is kept`,
  };
}

function gradeCookies({ cookieOutcome }: GradingContext): Outcome {
  return cookieOutcome ?? { status: "not-proven", why: "the cookie check did not run" };
}

function gradeBackup({ profile, today }: GradingContext): Outcome {
  const proof = proofOf(profile, "restore", today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  return { status: "works", why: `a restore was proven on ${proof.date}` };
}

function gradeVersion({ evidence, profile, repoDir }: GradingContext): Outcome {
  const locator = profile.version;
  if (locator === undefined) return { status: "missing", why: "the profile declares no version file (version.url)" };
  const version = evidence.version;
  if (version === null || version.problem !== null) {
    return { status: "missing", why: version?.problem ?? `the version file ${locator.url} could not be read` };
  }
  if (version.status !== 200) return { status: "missing", why: `the version file ${version.url} answers ${version.status}` };
  if (version.value === null) return { status: "missing", why: `the version file ${version.url} is empty` };
  if (evidence.gitMain.sha === null) {
    return { status: "missing", why: `main cannot be read in ${repoDir} (${evidence.gitMain.reason})` };
  }
  if (versionMatches(version.value, evidence.gitMain.sha)) {
    return { status: "works", why: `the live version ${shortVersion(version.value)} equals main` };
  }
  return {
    status: "off",
    why: `the live version ${shortVersion(version.value)} is not main (${evidence.gitMain.sha.slice(0, 7)})`,
  };
}

function gradeChecks({ profile, today }: GradingContext): Outcome {
  const proof = proofOf(profile, "checks", today);
  if (!proof.ok) return { status: "missing", why: proof.why };
  return { status: "works", why: `tests passed on main on ${proof.date}` };
}

function evaluatePoints(
  evidence: Evidence,
  profile: ReadyProfile,
  repoDir: string,
  today: string,
  cookieOutcome: Outcome | undefined,
): PointResult[] {
  const context: GradingContext = { evidence, profile, repoDir, today, cookieOutcome };
  const graders: Readonly<Record<PointId, () => Outcome>> = {
    errors: () => gradeProvider(context, "errors", "errors", "a made-up error arrived"),
    logs: () => gradeLogs(context),
    watched: () => gradeWatched(context),
    visits: () => gradeProvider(context, "visits", "visits", "a visit reached it"),
    search: () => gradeSearch(context),
    aiAnswers: () => gradeAiAnswers(context),
    agents: () => gradeAgents(context),
    headers: () => gradeHeaders(context),
    accessibility: () => gradeAccessibility(context),
    privacy: () => gradePrivacy(context),
    cookies: () => gradeCookies(context),
    backup: () => gradeBackup(context),
    version: () => gradeVersion(context),
    checks: () => gradeChecks(context),
    steps: () => checkSteps(profile, repoDir),
  };
  return POINTS.map((point) => {
    const reason = profile.notNeeded[point.id];
    if (reason !== undefined) return { id: point.id, title: point.title, status: "not-needed", why: reason };
    return { id: point.id, title: point.title, ...graders[point.id]() };
  });
}

function extractBody(html: string): string {
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return body?.[1] ?? html;
}

/** Runs every point against the live site and the profile, and returns the report. */
export async function checkReady(options: ReadyOptions): Promise<ReadyReport> {
  const siteUrl = new URL(options.address);
  const origin = siteUrl.origin;
  const target = `${origin}/`;
  const today = todayIso(options.now);
  const evidence = await collectEvidence(origin, options.profile, options.repoDir, options.fetchImpl ?? fetch);
  let cookieOutcome: Outcome | undefined;
  if (options.profile.notNeeded.cookies === undefined) {
    if (options.profile.cookies === undefined) {
      cookieOutcome = { status: "missing", why: "the profile declares no cookies section (cookies.page, purposes, storage)" };
    } else {
      const report = await checkCookies({ address: target, profile: options.profile });
      cookieOutcome = { status: report.ok ? "works" : "missing", why: cookieSummary(report) };
    }
  }
  const points = evaluatePoints(evidence, options.profile, options.repoDir, today, cookieOutcome);
  const count = (status: PointStatus): number => points.filter((point) => point.status === status).length;
  const summary: ReadySummary = {
    points: points.length,
    works: count("works"),
    notNeeded: count("not-needed"),
    off: count("off"),
    missing: count("missing"),
    notProven: count("not-proven"),
  };
  return {
    schema: 1,
    target,
    ready: summary.off === 0 && summary.missing === 0,
    summary,
    points,
    rules: {
      source: `${PROBE_SOURCE.repository} ${PROBE_SOURCE.path}`,
      commit: PROBE_SOURCE.commit,
      sha256: PROBE_SOURCE.sha256,
      unchanged: true,
    },
  };
}

function escapeControlChars(text: string): string {
  let escaped = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    escaped += code <= 0x1f || (code >= 0x7f && code <= 0x9f) ? `\\u${code.toString(16).padStart(4, "0")}` : char;
  }
  return escaped;
}

function cell(value: string): string {
  return escapeControlChars(/[,"\n]/.test(value) ? JSON.stringify(value) : value);
}

function table(name: string, fields: readonly string[], rows: readonly Record<string, string>[]): string[] {
  if (rows.length === 0) return [`${name}: 0`];
  return [
    `${name}[${rows.length}]{${fields.join(",")}}:`,
    ...rows.map((row) => `  ${fields.map((field) => cell(row[field] ?? "")).join(",")}`),
  ];
}

/** The compact report a reader and an agent both read: rows by point, totals, next calls. */
export function renderReadyText(report: ReadyReport, options: { readonly quiet?: boolean } = {}): string {
  const points = options.quiet === true ? report.points.filter((point) => point.status !== "works" && point.status !== "not-needed") : report.points;
  const summary = report.summary;
  return [
    `target: ${report.target}`,
    `ready: ${report.ready}`,
    `readiness: ${summary.works}/${summary.points} points work, ${summary.notNeeded} not needed, ${summary.off} off, ${summary.missing} missing, ${summary.notProven} not proven`,
    ...table(
      "points",
      ["id", "status", "why"],
      points.map((point) => ({ id: point.id, status: point.status, why: point.why })),
    ),
    `rules: same as the ai-geo-seo probe: unchanged copy of ${PROBE_SOURCE.path} at commit ${PROBE_SOURCE.commit.slice(0, 8)}, sha256 ${PROBE_SOURCE.sha256}`,
    "help[3]:",
    `  Run \`web-quality ready ${report.target} --json\` for the report as JSON`,
    "  Fix every point that is missing or off, then run the check again",
    "  Run `web-quality ready --help` for flags, the profile shape and exit codes",
  ].join("\n");
}
