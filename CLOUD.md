# ANRVS Social Hub • Batches 4 and 5

This update uses the existing hosted schema and the production address in [HOSTING.md](HOSTING.md).
No new package, cron, custom domain or automatic publish job is required. Applying the patch
does not move data or enable network integrations. Use a private terminal and trusted databases.
Keep your desktop launcher in preview while testing. A normal start can dispatch local scheduled posts.

## Choose your rollout

1. Test the patch locally. If you want to move the laptop workspace, do the transfer **before**
   linking Meta accounts, creating cloud content or inviting teammates. Otherwise skip the data steps.
2. Scan the intended Git changes, commit, scan the outgoing commits and push when ready.
   Check the Production deployment in Vercel. Keep all credentials in Production only.
3. Check Assistant, New post and Social accounts on the production domain. Connect one
   service at a time. Check access before relying on an older snapshot.
4. If you need to revert the UI, roll back the Vercel deployment. Database contents are separate.
   Avoid running two publishing workflows for the same Page.

## Optional laptop to Neon transfer

Close the app and pause team edits. Keep an independent private backup of each database.
Use the same private laptop database as START.cmd. In PowerShell run the following block.

~~~powershell
& {
    $ErrorActionPreference = 'Stop'
    Set-Location 'D:\ANRVS-Social-Hub'
    node .\scripts\local.mjs --stop
    if ($LASTEXITCODE -ne 0) { return }
    node .\scripts\local.mjs --backup-check
    if ($LASTEXITCODE -ne 0) { return }
    node .\scripts\local.mjs --setup-only
    if ($LASTEXITCODE -ne 0) { return }
    .\scripts\cloud-data.ps1 -Mode Plan
}
~~~

After the prompt appears, copy the **direct** Neon URL with pooling off. Return to
PowerShell and press Enter once without pasting. The wrapper replaces the clipboard
contents. Clear any clipboard history. Keep the pooled Vercel URL unchanged.

Plan reads the source in a consistent snapshot and tests a full content restore in a new
local schema that is rolled back. Neon is read-only during Plan. Check the row counts,
destination host and database name yourself. Never share the URL or a screenshot of credentials.
If the destination is already in use, leave it intact. A separate empty Neon database can be
initialized once with setup-cloud.ps1 -FromClipboard. A branch copied from production may already
contain content. Do not erase existing work to make the check pass.

After reviewing the plan, use its 16-character ID only if you intend to transfer the content.

~~~powershell
.\scripts\cloud-data.ps1 -Mode Migrate -PlanId (Read-Host 'Reviewed plan ID')
~~~

Choose a unique backup passphrase of 16 or more characters. Store it privately.
Migrate checks the source and destination against the plan, writes and verifies a private
pre-import cloud content backup, then locks and rechecks the target. It replaces only untouched
seed stations, preserves the original cloud admin and existing Gemini counts, and checks every
included field before committing. Changed plans, scheduled or uncertain local deliveries,
existing content, active invitations, connected accounts, extra users and repeat imports stop the copy.
Resolve outstanding deliveries on the original system. After a lost connection, check the cloud
workspace before retrying. A previous commit may have succeeded.

### What is copied

- Station directory, all station revisions, proofs, source decisions, Tracker links and batches,
  campaigns, calendar plans, post and reply records, approval history in events, media, crops,
  attachment rights, templates, moderation decisions and existing social IDs on saved work.
  Incoming text, internal notes, references and images can be sensitive. Review them before transfer.
- The source and target must have the original active admin named admin with ID 1.
  Only member IDs and names transfer. Other users become suspended Viewer records with
  unusable random passwords for historical attribution. Invite people again under new names,
  reassign pending reviews and plans, and recreate author-only drafts as needed.
- Login and recovery secrets, roles, sessions, invitation codes, social credentials, cached feeds,
  social analytics snapshots, private author checks and all Facebook jobs stay out. Resync with
  fresh credentials. Check linked comments on the correct Page before preparing any response.
- Desktop and cloud stay independent. No background synchronization or conflict merging runs.
  The tool is for small workspaces up to 96 MiB encoded, including hex-encoded media.
  Check your own storage and transfer allowance first.

## Cloud content backup and recovery

Run on the private laptop with its database running via --setup-only. Keep the laptop
backup separate. The cloud archive includes the content listed above and Gemini daily usage.
For full account, database and provider recovery keep a separate provider-level backup.

~~~powershell
.\scripts\cloud-data.ps1 -Mode Backup
.\scripts\cloud-data.ps1 -Mode Verify -BackupId (Read-Host 'Backup ID')
~~~

Backup encrypts the content using AES-256-GCM with a fresh salt and nonce and a scrypt-derived key.
It reads the file back and rehearses a restore locally. Verify repeats the drill offline with the
same passphrase. The private folder is %LOCALAPPDATA%\ANRVS-Social-Hub\cloud-backups.
Save the printed ID and a private copy of the encrypted file separately from the passphrase.
The code cannot recover a lost passphrase.

To recover into a **different, fresh, initialized** cloud Hub without Gemini usage, use the
same archive and passphrase twice. Inspect the target and counts before running Restore.

~~~powershell
$id = Read-Host 'Backup ID'
.\scripts\cloud-data.ps1 -Mode RestorePlan -BackupId $id
~~~

~~~powershell
.\scripts\cloud-data.ps1 -Mode Restore -BackupId $id -PlanId (Read-Host 'Reviewed restore plan ID')
~~~

Verify logins, draft states, evidence, media and plans before changing any production connection.
Recheck the daily allowance before using Gemini on the recovered workspace. Stop the private
database with node .\scripts\local.mjs --stop when finished.

## Gemini

Keep the existing Production Gemini configuration. On **Assistant** review today's
reservations, remaining calls and seven IST dates. Refresh after another team member uses AI.
The counts reflect this workspace. They do not measure the Google project quota or billing.

Open **New post → Suggest a Hindi caption with Gemini**. Choose the station, platform, topic and style.
Ask Gemini once. Google receives category codes for platform, topic and style with a fixed instruction
and allowed choices. The server adds the station name and renders reviewed Hindi locally.
Use caption explicitly, review any source and save or discard the draft. An existing text
replacement needs confirmation. Captions and replies share one atomic daily cap. Failed provider
attempts also consume a slot. No retries or paid fallback. Confirm billing remains disabled separately.

## Optional Meta reads

Use new credentials. Revoke any token shared in chat. Store separate random keys for each integration
in a password manager and Vercel Production sensitive variables. Never prefix a key with NEXT_PUBLIC_.
For one new 64-character key at a time, on a trusted Windows machine use the command below.
Paste directly into a private password manager, then Vercel. Clear the clipboard including history.

~~~powershell
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
~~~

### Facebook

| Production variable | Value |
| --- | --- |
| ANRVS_FACEBOOK_READS | 1 |
| ANRVS_FB_PAGE_ID | Exact numeric Samiti Page ID |
| ANRVS_SOCIAL_KEY | New 64-digit hex secret for the cloud only. Keep it stable. |
| ANRVS_FB_USER_TOKEN | Fresh temporary user token for setup or reconnection |
| ANRVS_FB_EXPIRES_AT | Optional known **Page** access expiry in UTC, YYYY-MM-DDTHH:mm:ssZ |

Use a managed Page and authorized app. Check pages_show_list, pages_read_engagement,
pages_read_user_content for comments and optional read_insights for analytics with the operator.
Use read permissions only. Review [Meta access](https://developers.facebook.com/docs/graph-api/guides/explorer/)
and [Insights](https://developers.facebook.com/docs/insights/get-started).
Redeploy Production. In **Social accounts → Facebook Page**, use Preview Page and verify the
name and ID before Confirm Page. The encrypted Page credential stays in Neon. Remove the
temporary user token from Vercel and redeploy. Keep the encryption key and Page ID.
Use Check access, Sync now, Comments and Refresh analytics. Resolve missing grants by
reconnecting the same Page. The hosted server blocks posting, reply sending and scheduling.
The expiry date is a manual reminder. Without it, expiry is unknown. A rejected credential can
still require reconnection earlier. Disable ANRVS_FACEBOOK_READS and redeploy to stop reads.
Disconnect clears the saved snapshot and credential. Revoke access in Meta separately.

### Instagram

Use a Business or Creator account linked to the managed Page. Check the
[Facebook Login guide](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started/)
and the permissions in README.md. Set ANRVS_INSTAGRAM_READS to 1, ANRVS_IG_APP_ID to the
numeric app ID, ANRVS_IG_KEY to a different new 64-digit hex secret, ANRVS_IG_APP_TOKEN to
the private app token and ANRVS_IG_USER_TOKEN to a fresh user credential. Redeploy Production.
Find Instagram accounts, confirm the exact username and linked Page, sync media and import
comments if permitted. Remove the temporary ANRVS_IG_USER_TOKEN after connection and redeploy.
Keep the app token and encryption key. Select a station to prepare a manual reply from an
eligible visible comment. Review before saving. No Instagram publishing or DM access is added.

Account health shows saved state and expiry warnings within seven days. It never polls
providers. Leave X reads disabled. Confirm provider eligibility, grants and quotas independently.

### Batches 6 and 7

Existing Batch 5 installations use the same schema, credentials and Gemini team budget. Keep
the existing account connected. After deployment, sign in as admin and verify the following.

1. In **Social accounts → Instagram**, click **Sync media** once to populate available like
   and comment counts. **Load older posts** expands the window from 12 to 24, 36 and 48
   when more results exist. The server starts from the latest posts each time and reads up
   to five media pages. No provider cursor is stored. This window replaces the previous one.
2. Select **Sync comments on this page** to refresh up to four posts in one operation. A
   failed request preserves the previous group. For a timeout, check one post at a time.
   Each check reads up to two pages and saves up to 24 visible top-level comments per post.
3. Open **Overview → Combined inbox**. Filter or search recent saved comments. Facebook
   review opens the existing tools. Instagram comments, analytics and drafts from this
   inbox are admin-only. Other roles keep their existing Facebook workflow.
4. For an eligible Instagram comment choose **Prepare reply** and a station. Open the
   editor directly or request a Gemini suggestion in one of three styles. Each Gemini
   attempt uses the existing shared daily limit. Only categories go to Google. A changed
   saved comment or account revision requires another review. Check the original post
   before saving a team draft. Instagram sharing remains manual.
5. In **Analytics**, choose 7 days, 28 days or all saved media. Filters use the publication
   date in IST. Counts reflect the latest media sync. A dash indicates missing data.
   Saved comments come from independent checks. Totals can differ from Instagram's counts.
   The overview shows warnings for known expirations within seven days. Facebook relies on
   the optional manually configured expiry date. No background sync or reminders run.

### Renew a saved Instagram connection

Use a fresh Facebook **User** token for the same app and linked Page. Check its actual expiry
and granted permissions privately. Keep the app token, app ID and encryption key unchanged.
Temporarily set ANRVS_IG_USER_TOKEN for Production and deploy the updated environment.
As admin, open **Social accounts → Instagram → Renew access**. Confirm the username, Page,
new expiry and comment access, then choose **Confirm renewal** within five minutes.
The server checks the replacement again and saves it encrypted. Renewal keeps the current
media window and comments. A normal media sync may later replace posts outside that window.
Remove ANRVS_IG_USER_TOKEN and redeploy. Reload Social accounts and test **Sync media**.
On a mismatch or expiry, correct the token and retry. Disconnecting erases the saved snapshot.
