# Runbook

How this website is published, rolled back and repaired, and who hears about it. Replace
the example addresses below when the site gets its own domain.

## Publish

1. Set the host's build settings: build command `bun run build`, output folder `dist`, and
   `SITE_URL` set to the site's own origin, for example `https://www.example.com`.
2. Leave `PUBLIC_SENTRY_DSN` and `PUBLIC_POSTHOG_KEY` unset until the provider's contract is
   in force and this site is named in the live privacy notice. Setting them switches on error
   reports, one visit in ten for speed and cookieless page counts.
3. Push to `main`. The `check` workflow runs `bun run build` and `bun run test`; the host
   builds `dist/` and deploys it.
4. Confirm `https://www.example.com/version.json` names the commit on `main`.
5. After the first publish, run the ready check from the repository and record each proof
   date in `website-ready.json` the day the proof really happens:

   ```bash
   npx @arcasiles/web-quality ready https://www.example.com/ --profile website-ready.json --repo .
   ```

## Go back

1. Open the host's deployments list (Cloudflare Pages: Deployments) and choose the last
   deployment known to be good. Roll back to it.
2. Confirm `/version.json` answers that deployment's commit again.
3. If the bad change reached `main`, revert it on `main` with a new commit so the next
   deploy does not bring it back, and let the revert publish.

## Repair

1. Read the alert: errors and slow visits in Sentry, the uptime check, or the failing
   workflow run.
2. Reproduce the problem locally with `bun run dev`.
3. Fix it on a branch with a test that fails before the fix, open a pull request and let the
   `check` workflow pass before merging.
4. Merge to `main` and publish. Confirm `/version.json` equals the new commit and the alert
   stops.

## Who is told

- The site owner named in `website-ready.json` hears about an outage, a privacy or cookie
  change and a confirmed security report.
- For a client's site, tell the client's named contact first: the client owns the domain,
  the hosting, the provider accounts, the data and the privacy notice.
- A security report is answered through the contact in `/.well-known/security.txt`.
