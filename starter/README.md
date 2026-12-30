# Website starter

A small Astro site that starts from the website standard. Every point the ready check of
`@arcasiles/web-quality` looks for is already wired here, and each point a new site does not
need is marked in `website-ready.json` with its reason.

The starter carries no brand and no private name. A new site, ours or a client's, starts by
copying this folder. Our own sites then add the Arcasiles brand kit; a client's site carries
the client's name, texts and accounts.

## What is already in place

| Standard point | Where it lives |
|---|---|
| Errors, speed (one visit in ten) and cookieless visits, built and switched off | `src/monitoring/`, wired in `src/layouts/Base.astro`; switched on by `PUBLIC_SENTRY_DSN` and `PUBLIC_POSTHOG_KEY` |
| Security headers | `public/_headers` |
| Google and Bing (title, description, canonical, language, share picture, structured data, sitemap, robots.txt) | `src/layouts/Base.astro`, `src/discovery/`, `src/pages/robots.txt.ts`, `src/pages/sitemap.xml.ts` |
| AI answers (`llms.txt`, crawlers allowed, main text without scripts) | `src/pages/llms.txt.ts`, `src/discovery/llms.ts` |
| A real 404 page | `src/pages/404.astro`; `scripts/serve.mjs` answers a missing address with it and a 404 status |
| Newest version live | `src/pages/version.json.ts` (`/version.json` names the built commit) |
| security.txt | `public/.well-known/security.txt` |
| Privacy notice fed from the profile | `src/pages/privacy.astro`, reading `website-ready.json` |
| Cookie banner, cookie page and outside placeholder | `src/cookies/`, `src/pages/cookies.astro`, `src/components/EmbedPlaceholder.astro`; the banner appears only when `website-ready.json` declares an optional purpose, and Cookie settings stays in the footer |
| Ready profile | `website-ready.json` |
| Tests | `tests/site.test.mjs` |
| Checks before a change is published | `.github/workflows/check.yml` |
| Written steps to publish, go back and repair | `RUNBOOK.md` |

## Start a site in a few steps

1. Copy this `starter/` folder into the new repository, without `node_modules/`, `dist/` or
   `.astro/`.
2. Replace the placeholder identity:
   - `website-ready.json`: `site`, `owner`, `providers`, `cookies`, `notNeeded`, `privacy`,
     `version`, `steps`. The privacy notice, cookie page and ready check all read this file,
     so they cannot disagree. Leave `proofs` empty until each proof really happens. Keep
     `cookies.purposes` and `cookies.embeds` empty until the site really uses them; the
     banner appears only when a purpose is declared.
   - `src/data/site.ts`: `SAME_AS` (the owner's official profile links), `PRIVACY_CONTACT`,
     `LANGUAGE`, and the `HOME` title, description and intro.
   - `public/.well-known/security.txt`: a real contact and an `Expires` date within a year.
   - `public/og-card.png`: a 1200×630 share picture (the placeholder is a plain card).
   - `package.json`: `name` and `version`. Move the default `SITE_URL` in `astro.config.mjs`
     to the real origin, or set `SITE_URL` in the host's build settings.
3. Install and preview: `bun install`, then `bun run dev`. Put the site's pages in
   `src/pages/`; keep a link to the privacy page in the footer so every page has one.
4. Check the build: `bun run build && bun run test`. The tests read the built `dist/` served
   alike Cloudflare Pages: headers from `_headers`, a 404 status with `404.html` for missing
   addresses, and the privacy notice naming the profile's site, owner and providers.
5. Publish following `RUNBOOK.md`. Set `SITE_URL` on the host, switch monitoring on only when
   the provider's contract is in force and the privacy notice names the site, record each
   proof date in `website-ready.json` when the proof happens, then run:

   ```bash
   npx @arcasiles/web-quality ready https://www.example.com/ --profile website-ready.json --repo .
   ```

   The check reports the site `off` while a provider is declared in the profile but not on
   the page (monitoring switched off), and `missing` for a point whose dated proof is absent;
   fix every point it names and run it again.

## What to change for a client

- **Ownership.** The client owns the domain, the hosting account, the Sentry and PostHog
  projects, the data and the privacy notice, which carries the client's name. A data
  processing contract between Arcasiles and the client comes before the first record reaches
  a provider.
- **Identity and contacts.** Put the client's site name, owner and providers in
  `website-ready.json`; set `PRIVACY_CONTACT`, the `Contact` in `security.txt` and the people
  named under `Who is told` in `RUNBOOK.md` to the client's own.
- **Language and sector.** Set `LANGUAGE` and `<html lang>` and write the page and privacy
  text in the client's language. A client in a regulated or sensitive sector (law, health, a
  shop with payments) may need more than this notice says: check what the client's sector
  asks before publishing.
- **What applies.** Narrow `notNeeded`, `providers` and `cookies` to what the client's site
  really does. A site with a form keeps data and therefore needs a backup and restore proof
  (`backup`). A site that embeds a map or a video declares it in `cookies.embeds` and uses
  the placeholder, which loads it only when the visitor presses the button; add the embed's
  host to `frame-src` in `public/_headers` (the starter allows OpenStreetMap, Google Maps,
  YouTube no-cookie and Vimeo as a starting point). A site that uses optional analytics,
  recordings, personalisation or ads declares each purpose and every cookie or storage item
  in `cookies`; the cookie page is built from that declaration, and the choice cookie must
  be declared under `cookies.necessary` too.
- **No client name in a public repository.** The client's profile lives in the client's own
  repository. The placeholder `Example Site`, `Example Owner` and `example.com` never reach
  production.
- **No Arcasiles brand.** Do not add the brand kit, Arcasiles logos or Arcasiles privacy
  notice links to a client's site.

## Adding the Arcasiles brand kit (our own sites only)

For our own sites, the look and voice come from the Arcasiles brand kit
(`@arcasilesgroup/brand-kit`), published from the brand repository to GitHub Packages. Follow
that repository's own guides for the visual and copy rules.

1. Point the scope at GitHub Packages in `.npmrc`, with the token only as a variable:

   ```
   @arcasilesgroup:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${NPM_TOKEN}
   ```

   Keep the real `NPM_TOKEN` (it needs `read:packages`) in the environment or a CI secret,
   never in the file.
2. Install the kit: `bun add @arcasilesgroup/brand-kit`.
3. In `src/layouts/Base.astro`, import the tokens and the pieces the site uses:
   `@arcasilesgroup/brand-kit/src/tokens.css` (required; the `--arc-*` variables come from
   there), `@arcasilesgroup/brand-kit/fonts.css` (Lexend, optional) and each piece's
   stylesheet, such as `@arcasilesgroup/brand-kit/styles/privacy-notice.css`, or
   `@arcasilesgroup/brand-kit/styles` for all of them.
4. Use the Astro wrappers in pages and layouts, for example
   `@arcasilesgroup/brand-kit/astro/button`. Interactive React pieces mount as islands with
   `client:load` or `client:visible`.
5. Put the kit's privacy notice component, `PrivacyNotice`
   (`@arcasilesgroup/brand-kit/astro/privacy-notice`), under every form with the kit's one
   sentence notice and the link to the privacy notice. It is required on every form,
   newsletter and community included; do not hide it or rewrite its wording per page.

The privacy notice page itself stays fed from `website-ready.json`; the kit changes its
look, not its facts.

## Cookies and outside content

The cookie kit follows the cookie standard: nothing optional is stored or contacted before
a choice, Accept all and Only necessary look the same, Configure opens with every purpose
unticked and has a Save button, Cookie settings stays in the footer, a choice lasts 12
months and a new purpose asks again.

- **The banner appears only when `website-ready.json` declares `cookies.purposes`.** With
  no purpose and no embed the site has no banner and marks `cookies` not needed with its
  reason; the cookie page says nothing optional is stored. Add a purpose to
  `cookies.purposes` (and the choice cookie to `cookies.necessary`), remove the
  `notNeeded.cookies` reason, and the starter renders the banner, the Configure panel and
  the footer Cookie settings button in English or Spanish, following `LANGUAGE`.
- **Declare every cookie and storage entry** in `cookies.necessary` or the purpose's
  `storage`: name, type (`cookie`, `localStorage`, `sessionStorage` or `indexedDB`),
  provider, purpose and duration. The cookie page is generated from this profile, and the
  browser check fails when the browser stores or contacts anything the declaration does
  not list. `cookies.necessaryHosts` names the providers a site contacts without a choice,
  such as Sentry and cookieless PostHog; each purpose names its own `hosts`.
- **A map or video of another company** is declared in `cookies.embeds`; `src/pages/index.astro`
  renders `EmbedPlaceholder`, and `src/cookies/embed.ts` creates the iframe only when the
  visitor presses its button. Nothing from that company loads before the press.
- **What Only necessary keeps** is the choice cookie and the site's necessary storage. If a
  purpose is added later, the stored choice does not know its id, so the banner asks again.
- **The check** is part of `web-quality ready` (the cookies point) and runs alone:

  ```bash
  npx @arcasiles/web-quality cookies https://www.example.com/ --profile website-ready.json --repo .
  ```

  It opens the page in the pinned Chromium with no choice, with Only necessary and with
  Accept all, and fails when an undeclared cookie or storage entry is written, an
  undeclared host is contacted, the two main buttons differ in size, colour or shape, a
  purpose arrives ticked, the footer control is missing, the choice does not last 12
  months, a purpose is pre-ticked, the placeholder loads early, the cookie page omits a
  declared entry, or the banner cannot be used with keyboard and screen reader. From its
  first press on, every connection to another site is refused, so checking a live site
  starts no visit counting; `--no-press` opens the page with no choice only.

## Monitoring: built and switched off

The monitoring setup follows the group's monitoring standard: Sentry (EU) for errors and one
visit in ten for speed, PostHog (EU) for cookieless page views, and a shared scrubber that
removes passwords, sign-in tokens, cookies, form contents and request bodies before anything
leaves the browser.

- With neither `PUBLIC_SENTRY_DSN` nor `PUBLIC_POSTHOG_KEY` set, the built page loads no
  monitoring script and declares no provider; the ready check reports `errors` and `visits`
  as `off`.
- With them set, the built page loads the monitoring script, declares Sentry and PostHog in
  its head, and the CSP in `_headers` already allows their EU hosts. PostHog counts with
  `cookieless_mode: "always"` and `person_profiles: "never"`, so nothing is stored in the
  browser and no cookie banner is needed.
- Switch them on only when the provider's data processing agreement is in force and the live
  privacy notice names the site.

## The ready profile

`website-ready.json` is the small profile the ready check reads:

- `site`, `owner`: the names the privacy notice must mention.
- `providers`: `errors`, `watched` and `visits`, each with a `name` and `region: "eu"` where
  the provider receives visitor data.
- `cookies`: `page`, `choice` (`name`, `months: 12`), `necessary`, `necessaryHosts`,
  `purposes` and `embeds`; the banner, the cookie page and the real-browser cookie check
  all read it.
- `notNeeded`: a point id mapped to the reason this site does not need it. The starter marks
  `logs` (no server), `agents` (only pages), `cookies` (nothing optional is stored) and
  `backup` (the site keeps no data of its own).
- `proofs`: a real `YYYY-MM-DD` date for what a request cannot see: `errors` (a made-up error
  arrived at publish), `watched` (the uptime check is recent), `visits` (a visit reached the
  provider), `accessibility` (web-quality found no WCAG 2.2 AA failure), `checks` (tests
  passed on main), and `restore` if the site keeps data. A point claimed without its date is
  never reported as `works`.
- `privacy`: the privacy page path, such as `/privacy`.
- `version`: `{ "url": "/version.json", "field": "commit" }`, compared with the commit on
  `main`.
- `steps`: the runbook file, whose headings are `Publish`, `Go back`, `Repair` and
  `Who is told`.

## Commands

```bash
bun install        # install dependencies
bun run dev        # local development server
bun run build      # build to dist/ (reads SITE_URL, PUBLIC_SENTRY_DSN, PUBLIC_POSTHOG_KEY)
bun run preview    # serve dist/ like Cloudflare Pages: _headers and 404.html
bun run test       # check the profile, the built files and the served site
```

Run `bun run build` before `bun run test` and `bun run preview`.

## Files

```
astro.config.mjs            Astro config: site origin, static output, Sentry release name
website-ready.json          the ready profile; also feeds the privacy notice and llms.txt
RUNBOOK.md                  publish, go back, repair, who is told
public/_headers             security headers for Cloudflare Pages (and other static hosts)
public/.well-known/security.txt
public/og-card.png          placeholder share picture (1200×630)
src/layouts/Base.astro      head meta, structured data, footer links, cookie banner, monitoring
src/cookies/                banner, consent record, embed loader and English/Spanish words
src/components/             EmbedPlaceholder for a map or video that loads on a press
src/pages/                  home, privacy, cookies, 404, robots.txt, sitemap.xml, llms.txt, version.json
src/data/site.ts            placeholder identity and page copy to replace
src/discovery/              robots.txt, llms.txt and JSON-LD builders
src/monitoring/             Sentry, PostHog and the scrubber, switched off without settings
src/styles/global.css       plain accessible styles
scripts/serve.mjs           local server that answers like Cloudflare Pages
tests/site.test.mjs         tests for the profile, the build and the served pages
.github/workflows/check.yml build and test on every pull request and push to main
```
