# ANRVS hosted pilot · Batches 2 to 5

The laptop and cloud have separate users, records, images and backups. Use sample data
on the cloud first. Only the separate [CLOUD.md](CLOUD.md) transfer tool can import content. It excludes login and provider credentials.
No local schema change or new package is required for these batches.

## 1. Check the patch on Windows

Stop the previous preview with Ctrl+C. After applying the patch, run the following
in the repository. Use Node.js 24.2 or newer. Run npm ci first only on a fresh checkout.

~~~powershell
git diff --cached --check
npm.cmd run check
npm.cmd test
npm.cmd run build
.\START.cmd --preview
~~~

Stop on the first failure. Open Overview, Stations and New reply. Local preview keeps
its offline demo and does not call Gemini. Close preview with Ctrl+C. Review the staged
changes, including Batch 1 if still staged. Commit the intended files locally.
Before pushing, scan the outgoing history with your verified Gitleaks executable.
Never commit a real connection string, provider key, backup or .env file.
If the repository is already connected to Vercel, a push can deploy automatically.

~~~powershell
& {
    $ErrorActionPreference = 'Stop'
    Set-Location 'D:\ANRVS-Social-Hub'
    $scanner = Join-Path $env:LOCALAPPDATA 'ANRVS-Tools\Gitleaks\gitleaks.exe'
    if (!(Test-Path -LiteralPath $scanner)) { throw 'Install Gitleaks before publishing.' }
    git fetch origin
    if ($LASTEXITCODE -ne 0) { throw 'Fetch failed.' }
    git merge-base --is-ancestor origin/main HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Review changes on origin/main.' }
    git diff --check origin/main..HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Review outgoing changes.' }
    & $scanner git --redact=100 --log-opts="origin/main..HEAD" .
    if ($LASTEXITCODE -ne 0) { throw 'Review the security scan.' }
    git log --oneline origin/main..HEAD
    git status
}
~~~

After reviewing and confirming the scan, push the intended commits from main using
git push origin main. No script here pushes or deploys.

## 2. Create the isolated workspace once

1. In Neon create a separate empty project/database on the free plan. Select a region
   appropriate for the team. In Connect choose the database and owner role, switch
   pooling off and copy the direct PostgreSQL URL with sslmode=require. Keep the
   channel_binding=require parameter if present. No extra query parameters are needed.
2. Open a private PowerShell terminal with transcription and screen sharing off.
   Run the command below from the patched project. Paste the URL only at the hidden
   prompt. If paste fails, run the same script with -FromClipboard. Wait for the prompt,
   copy the direct connection string from Neon again, then return to PowerShell and
   press Enter without pasting. The script reads the clipboard once and only parses
   the text as a connection string. Clear your clipboard afterwards.
3. Save the new admin password in a password manager immediately. Clear the clipboard.
   On a repeat run the schema is checked and the password stays unchanged. The helper
   refuses a database with unrelated public tables. No bootstrap happens at build time.

~~~powershell
Set-Location 'D:\ANRVS-Social-Hub'
.\scripts\setup-cloud.ps1
~~~

## 3. Use the included Vercel address

Choose Hobby only for eligible personal or non-commercial use. Import the reviewed
GitHub main branch into Vercel. Choose Next.js, repository root, Node.js 24.x,
npm run build, default output. Keep system environment variables exposed to the
deployment. Use the generated production domain under vercel.app. No DNS setup
or custom domain is needed. The exact name is assigned by Vercel.

Set these variables in **Production only** before deploying. Mark credentials sensitive.
Never use NEXT_PUBLIC_ for a secret.

| Variable | Value |
| --- | --- |
| ANRVS_HOSTED | 1 |
| DATABASE_URL | Neon Connect URL for the same database with pooling ON. The first hostname label ends in -pooler. Keep sslmode=require and channel_binding=require. |

Do not copy the desktop .env or its key. Do not set ANRVS_PREVIEW or local scheduler
variables. Login requires VERCEL=1, VERCEL_ENV=production, the exact
VERCEL_PROJECT_PRODUCTION_URL, HTTPS and same-origin writes. Branch preview URLs and
other aliases cannot use the API. After changing variables redeploy Production.
A 403 on first load usually means a wrong hostname or deployment mode. For a 503
check the pooled connection and initial schema. Never paste the values into chat.

## 4. Verify before inviting the team

- Open the production URL from Vercel Domains. Sign in as admin, change the password
  and generate a recovery code. Save the code privately. Sign in again.
- Invite a test reviewer. Check a draft and an independent review. Use a test image
  under 4 MiB. Sign out and check that its URL requires login. Test suspension and
  session revocation before inviting real users.
- Hosted edits persist in Neon. Monitor storage and function usage. The main workspace
  still includes record history. Check response sizes with representative data.
  Keep a separate cloud backup and test a restore in isolation. The laptop backup
  only covers the laptop. Do not run the integration test suite against the cloud.
- Keep the laptop as the sole source for real work during rehearsal. For rollback,
  disable cloud access, preserve any pilot edits, revoke cloud credentials if needed
  and resume local preview. Reverting a deployment does not restore the database.

## 5. Optional Gemini reply suggestions

Hindi templates work without an API key. To enable Ask Gemini use a separate Google
project on the free tier with **billing disabled**. Verify model availability, region,
quotas and data terms first. The app cannot verify the billing tier. If unsure,
leave the variables unset. No paid fallback, automatic retry or model download runs.

| Production variable | Value |
| --- | --- |
| ANRVS_REPLY_PROVIDER | gemini |
| GEMINI_API_KEY | Server-only key for the dedicated project, restricted to Gemini API |
| ANRVS_GEMINI_FREE_ONLY | 1 after verifying billing is disabled |
| ANRVS_GEMINI_DAILY_LIMIT | 10 for example, allowed range 1 to 100 |

Redeploy and open New reply. Select Tanda and enter a non-sensitive example such as
“टांडा से ट्रेन कब चलेगी?” Click Ask Gemini. The service receives only the topic,
style, question type and evidence category plus a fixed instruction and allowed codes.
Google may use free-tier inputs for product improvement. The app constructs Hindi
from verified choices and shows the local reference separately. Check the draft
and use normal independent review. No model output can approve or publish.

The shared cap resets at midnight IST. A reserved attempt counts even on timeout.
Provider limits can be lower or reset at different times. On error use the Hindi
templates. Remove ANRVS_REPLY_PROVIDER and redeploy to switch off. Ollama remains
a separate laptop-only option.

## 6. Social accounts and monitoring

For optional Facebook reads and Gemini captions follow [CLOUD.md](CLOUD.md). Automatic posting and scheduled delivery stay disabled on this host.
Use manual sharing. Instagram and X are off by default. Their existing admin-only
read flows can use the production host with the separate server credentials described
in README.md. Keep ANRVS_INSTAGRAM_READS and ANRVS_X_READS unset for the free pilot.
X reads may incur charges. Never reuse a token previously pasted into chat.

No cron job is created. Optionally set a random CRON_SECRET of at least 32 characters.
A trusted monitor can GET /api/hub?scheduledCheck=1 on the production domain using
an Authorization header with Bearer followed by the secret. It receives only due
and unconfirmed counts plus publishing=false. No jobs are changed or sent.
Never put this secret in a URL.

[System variables](https://vercel.com/docs/environment-variables/system-environment-variables)
· [Function limits](https://vercel.com/docs/functions/limitations)
· [Hobby terms](https://vercel.com/legal/terms)
· [Neon connections](https://neon.com/docs/connect/connect-from-any-app)
· [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)
· [Gemini terms](https://ai.google.dev/gemini-api/terms)
