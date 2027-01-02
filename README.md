# Railway Samiti Social Hub • v0.2

## Batches 4 and 5 · Hosted workspace

See [CLOUD.md](CLOUD.md) for the content transfer plan, verified encrypted content backups, optional Meta reads, account health, Gemini caption suggestions and the usage dashboard.

Follow [HOSTING.md](HOSTING.md) for the separate Neon bootstrap, Vercel production
address, HTTPS access, optional Gemini suggestions and rollback. Hosted publishing and scheduling stay disabled. No machine data is uploaded by
the patch. The Windows setup and loopback instructions below apply to local use.


A local English editorial workspace for Ambedkar Nagar Railway Vikas Samiti. One Samiti, one PostgreSQL database, multiple users. Frontend and backend run inside the same Next.js app. See [BLUEPRINT.md](BLUEPRINT.md) for product decisions, upcoming features and release criteria.

## First launch on Windows

Use this option for a new laptop setup. The manual setup below is an alternative for developers who want to configure a separate server themselves. Choose one method and stay with it.

1. Extract the complete archive in Downloads. Inside ANRVS-Social-Hub double-click **START.cmd** as your regular Windows user.
2. The launcher copies the source into D:\ANRVS-Social-Hub when starting from another folder. It refuses to overwrite an existing project. If you already extracted the source to this exact folder, it runs in place.
3. On first use, npm downloads locked dependencies. The launcher looks for installed PostgreSQL binaries in Program Files, starting with version 18. It creates a separate local cluster in %LOCALAPPDATA%\ANRVS-Social-Hub using port 55437 on loopback. No existing database login is needed. The database service for your other projects is left alone.
4. Save the generated **admin** password privately before pressing Enter. It appears only once. No password should be sent in chat or screenshots.
5. Wait for [Social Hub](http://127.0.0.1:3000) to open. Sign in with username admin and your generated password. Try the two-person review below.
6. Stop Next.js with Ctrl+C. After that, run **STOP-DB.cmd** if you want to shut down the private PostgreSQL process. The data stays on disk. On later starts use **D:\ANRVS-Social-Hub\START.cmd**.

**Requirements** — A writable D: drive, Node 24.12+ or 26 with npm, an installed PostgreSQL distribution containing initdb, postgres and pg_ctl, internet on first run, and ports 3000 and 55437 free. No VS Code extensions are needed. Use a regular account. Never share the private database folder or connection.txt. It contains data and local credentials. Back it up securely with the private database stopped.

**If setup stops** — After a successful copy, continue from D:\ANRVS-Social-Hub, not the Downloads folder. When Node is available only in PowerShell, open that terminal in the project folder and run .\START.cmd. If PostgreSQL lives in a custom folder use these PowerShell commands, adjusting the first path to match your system.

```powershell
$env:ANRVS_PG_BIN = 'C:\Program Files\PostgreSQL\18\bin'
.\START.cmd
```

A pre-existing project folder, mismatched data files or a busy port will stop setup. Check the named location or running instance before proceeding. Preserve any existing work. If a private database is moved, its data folder and connection.txt must stay together. No Windows service or automatic startup is installed.

## Alternative manual setup

Use Node.js 24.12+ or 26, npm and a running PostgreSQL server. Extract the ZIP into a new folder. Keep the earlier Django starter separate. This version starts empty and does not import an earlier database.

1. Open pgAdmin on your own server. In the Query Tool of the existing postgres database, run this once to create a fresh database.

```sql
CREATE DATABASE samiti_hub;
```

2. Open PowerShell in the extracted samiti-hub folder containing package.json.

```powershell
npm ci
Copy-Item .env.example .env.local
notepad .env.local
```

3. Set DATABASE_URL to the local database. Replace the example username, password and port with your own, saving the file before continuing. URL-encode special characters in the username and password. For instance @ becomes %40 and # becomes %23. Keep this file private. Prefer a dedicated PostgreSQL role owning this database.

4. Run the following in the same PowerShell window.

```powershell
npm run setup
npm run dev
```

Setup creates tables and prints a random admin password on the first run. Save it privately. A repeat run leaves the existing password unchanged. Visit [the local workspace](http://127.0.0.1:3000) and sign in as **admin**. On later starts run only npm run dev. Use the same address throughout your session. No Python, Redis, AI subscription or social credentials are required.

## Team access update • ANRVS-004A

After applying the patch, stop the running Next.js app with Ctrl+C and relaunch START.cmd in the project directory. The launcher runs the additive schema update before starting Next.js. With the alternative DATABASE_URL setup, run npm run setup against the same database before restarting. Existing members start active. A last sign-in time appears from the next successful login.

- In Team, open Manage access for a non-admin to change a role, sign out all their sessions, suspend them or reactivate them. Role changes require a fresh login. Suspension keeps posts, replies and activity. The admin account cannot be suspended or demoted here.
- Under Your account, sign out other sessions or change your own password. Changing a password requires the current password and signs out all sessions. Keep the new one privately. A password change cancels a previously saved recovery code.
- Counts represent unexpired sessions, including sessions from recently closed tabs. They do not indicate who is online. A revoked browser may continue displaying its current page until refresh, but the next server request requires sign-in.
- All members can see the shared activity feed. The admin and the individual member can see that member’s session count and last login time.

## Sign-in and invitation controls • ANRVS-004B

Apply this update on top of ANRVS-004A with the app stopped. Launch START.cmd again so the existing private database gets the new fields. For a manually configured database, run npm run setup before restarting the server.

1. **Prepare now**. In Team → Your account → Recovery code, confirm your current password and generate a code. Save it privately offline before closing the page. Every member does this separately. Each code is displayed only once. The database stores a digest.
2. **Recover later**. On the sign-in page choose Forgot password?, enter your username and saved code, then set a different password. All sessions end. Save the replacement code before signing in. Replacing a code, using it, or changing your password invalidates the previous one. After a regular password change, generate a code again.
3. **Sign-in limits**. Five failed password checks for one username within a five-minute window pause further attempts until that window ends. This includes current-password checks under Team. Recovery attempts have their own limit. Successful sign-in clears the password failure count. The limits do not suspend a member or erase data.
4. **Cancel unused invitations**. The admin can see pending invitation numbers, roles and expiry times in Team. Revoke the matching invitation number. Reuse is rejected. Revoking an invite cannot remove someone who already joined. Use Manage access to suspend a member instead.

This recovery option must be prepared before losing your password. There is no email, SMS, two-factor login or automatic recovery if you lose both the password and recovery code. Treat the code like a password. Never send it in a screenshot or chat.

## Try a two-person review

1. As admin open **Team**, choose **Reviewer** and click **Create code**. Copy it before navigating away. The code expires after 24 hours or first use. No email is sent.
2. In a private browser window on the same laptop, open the same local address. Click **Use an invitation code**, paste it and choose a unique username and a password of at least 12 characters.
3. In the admin window click **Use idea** or **Draft reply**. For a reply, remove private details before pasting a comment and choose **Use suggested reply** if useful. Check the text, save and submit it.
4. Refresh the other window, open **Review queue** and click the item. Approve or request changes with feedback. Authors revise returned items and resubmit. An official update requires an HTTPS source and reviewer confirmation. The app does not authenticate a source or determine whether an announcement is true.
5. Refresh the first window. Copy approved text, publish manually only when authorized, and enter the resulting public link to record it. Only the platform domain is checked. Shared means a recorded link or a confirmed Facebook reply or post. See ANRVS-014 and ANRVS-015 for the optional direct workflows.

Admin can invite, draft and review. Reviewer can draft and review. Creator can draft and submit. Viewer can read. An author cannot approve their own work. All members can see the same workspace including pasted comments. Sessions last 12 hours. Refresh to see teammates' changes. The current build runs on the local computer only. A remote team will need a secured deployment.

## Checks

```powershell
npm run check
npm test
npm run build
npm start
```

Stop the dev server before building. The default tests run offline and skip the integration suite. To run all checks, start an isolated copy against a new disposable database, then use a second terminal in that copy. The suite adds sample users and content.

```powershell
$env:HUB_URL = 'http://127.0.0.1:3000'
$env:TEST_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Disposable admin password' -AsSecureString)).Password
try { npm test } finally { Remove-Item Env:TEST_ADMIN_PASSWORD, Env:HUB_URL }
```

If setup reports a connection error, check the PostgreSQL service, local port and database name. If PowerShell blocks npm.ps1, use npm.cmd instead. If you forgot the admin password, use the recovery code you saved earlier. Do not delete an existing database to start over.

## Scope

This is a development pilot. Keep it on loopback. Public deployment needs network-level traffic controls, HTTPS, tested backup restoration, privacy controls, migrations and operational monitoring. The content list currently loads all items, activity shows the last 50 events and image data is stored in PostgreSQL. Templates are fixed examples. Enter a separate draft per platform. Analytics refresh is manual. Only explicitly scheduled Facebook posts publish automatically. Suggestions require human review and do not verify facts.

## ANRVS-005 • Editorial dashboard

The update is frontend only. Restart START.cmd after patching. Existing posts, access roles, invitation rules and database settings stay in place.

- Select a status card to filter all work, including items returned for changes. Search English or Hindi text and combine station, status, platform, author and category. Clear filters resets the results. View all expands the six recent items.
- The bell opens an in-app task list for your account. It shows your returned and approved drafts and, for reviewers, other authors' submissions. Choose an item to open it. Use Refresh to check for changes from teammates. These are internal tasks, without background push notifications or external comment sync.
- New post and Draft reply show a live text preview. Switching platforms only rewrites the original unedited post template. The counter reports Unicode code points, not a publishing limit. The social previews are illustrative. No posts or messages are sent. On narrow screens the preview sits below the form.
- Light or dark mode and desktop sidebar preferences use local browser storage. On a phone use the menu and the plus button.
- The admin can select a PNG, JPEG or WebP file up to 500 KB under Team → Samiti logo. This is local to the browser, including the sign-in screen. Remove restores the train icon. The image is never uploaded. Use only the public Samiti logo, especially on shared computers.

## ANRVS-006 • Stations

Stop the app, apply the patch to the ANRVS-005 checkout, then start it with `.\START.cmd`. The existing setup creates the directory and station log in PostgreSQL. If using an external development database, run `npm run setup` before starting Next.js. As with any migration, back up important data first.

- **Directory** lists the six existing stations. Admins can add stations and edit their English and Hindi names and codes. Search by either name or code. The original name in `items.station` is a permanent key for existing stations. New ones use generated keys. Renaming does not rewrite saved drafts, reassign posts or reset approval status. Check old captions manually before sharing.
- **Station records** tracks issues, demands and projects. Creators can add records and update their own. Reviewers and admins can edit any record. Viewers can read them. Each update preserves earlier versions. If two people submit the same revision, refresh and review the saved version before retrying.
- **Sources** filters current records with an RTI reply or official notice. Choose a date and add a document number or public HTTPS URL. A project beyond Proposed needs a source. The team must verify what the document actually confirms. Keep proposals distinct from approvals. The app stores references, with no file upload or automatic verification. Everyone on the team can read earlier notes and sources, so omit personal details.
- **Use idea** starts a station-specific draft. **Draft post** starts a question from a record title. A public link is carried into the source field. Review the title and caption before submitting. Team notes, document numbers and status are excluded from the generated text. The usual approval and manual sharing workflow still applies.
- **Posts & replies** opens existing work for the selected station. Use Refresh to pick up changes from colleagues. The pilot loads all records and revisions on each refresh.

Initial codes are editable directory data. Reference material includes the [Indian Railways station list](https://indianrailways.gov.in/Railway_station_zone-category_wise_list.pdf) and [Northern Railway distance tables](https://www.yumpu.com/id/document/view/37565713/northern-railway-indian-railways). A directory entry does not establish that passenger services operate there.

## ANRVS-006A • Delete a temporary station

As Admin, open **Stations → select the station → Edit station → Delete station**. Verify the saved name and code before confirming. Cancel leaves the station untouched. Deletion is permanent for the whole team and is logged in Activity. The name and code can be used again.

The six built-in stations and any station with saved posts, replies, station records or images are protected. The API checks permissions and revision, and PostgreSQL prevents deletion if linked work was saved in the meantime. If the station changed, refresh and review it before trying again. No database migration is required.

## ANRVS-007 • Calendar and campaigns

Start with the ANRVS-006A checkout. Back up important data before updating, apply the patch and restart with `.\START.cmd`. For a separately configured development database, run `npm run setup` before Next.js. Setup adds the campaigns and post_plans tables. Existing posts stay unplanned until the team gives them a posting time.

1. Open **Calendar**. Admins and reviewers can create or edit a campaign with a name, goal and inclusive date range. A campaign can cover several stations and platforms.
2. Choose a day in Month or Week and use **Plan post** to select an unplanned post. To write one first, use **New post**, save the draft, then choose **Plan post** in its details. Station and platform filters prefill new drafts. Save separate posts for Facebook, Instagram and X.
3. Choose a date and time in India, an optional campaign and an active assignee. Admins and reviewers can coordinate any unshared post. Creators can plan their own posts for themselves unless another teammate is assigned. Viewers can read the calendar. An assignment gives reminders and leaves authorship, approval and sharing permissions unchanged.
4. Select a date for the day's list. Next 24h, Overdue and All cover all dates matching the filters. Use the pencil to reschedule or remove a plan. Removing it keeps the post. Changing a plan updates the post revision, so refresh before retrying stale edits.
5. The bell shows upcoming and overdue work assigned to you. Time checks run while the app is open. Use Refresh for changes made by teammates. Review inactive assignments marked Reassign. A calendar plan alone does not authorize publishing. Page identity checks are separate from calendar reminders.
6. After an approved post has been published manually, record its public platform link. Campaign progress counts shared posts against all posts attached to the campaign, independent of calendar filters. Shared plans remain in the history. Shortening a campaign cannot exclude a linked post.

The calendar uses Monday-based weeks and IST even when the computer uses a different time zone. Plans store the intended publishing time, not proof of the actual publication time.

## ANRVS-008 • Media library

Apply to ANRVS-007. Back up important data with the private database stopped. The app now depends directly on sharp 0.35.6, already in the Next.js lockfile. Check it with `node -p "require('sharp').versions.sharp"`. If the native package is missing, use `npm ci --include=optional` on the target computer. Restart with `.\START.cmd` or run `npm run setup` for a separately configured development database.

- Open **Media library** to upload one still JPEG, PNG or WebP at a time. Drop a file onto the library or choose **Upload image**. Select a station or General for reuse across stations. Describe the image in Alt text. The optional library caption is separate from the post text.
- The server decodes, orients, resizes and re-encodes the image in the same format without carrying over EXIF metadata. Input and processed files must fit within 10 MiB each. Input is limited to 32 megapixels. The maximum stored edge is 3,200 pixels. JPEG and WebP are lossy. The download is the processed copy. Keep your originals elsewhere. Duplicate checks compare file bytes and processed output, not visual similarity.
- Search names, captions, alt text, station names or uploader names. Filter by station, uploader and usage. Open a thumbnail to view or download it, see the uploader and IST upload time, or start a post with **Use in post**.
- In **New post → Add image**, pick a library image or upload directly without closing your draft. A post supports up to four distinct images from General or its own station. Move or detach images before saving. Replies remain text-only. Changing a station prompts before detaching incompatible images. Uploads persist even when the draft is discarded.
- All signed-in teammates can view and download. Admins, reviewers and creators can upload. Uploaders with write access and admins may edit unused metadata. Only admins may permanently delete an unused image. Saved attachments protect the image and its metadata, even on drafts. Save a draft after detaching to release its reference. Stations with assigned images cannot be deleted.
- Reviewers see the attachments in order. After approval, download and attach them manually, copy the approved wording and supply the alt text on the destination platform. See ANRVS-019 for optional Facebook scheduling.
- The media and item_media tables are part of the private PostgreSQL database. Both image copies and thumbnails are included in database backups. The Windows launcher keeps them on this computer. An external DATABASE_URL stores images on that database server. Watch disk usage and keep backups private. No upload goes into public/ or Git. Activity shows recent team actions including uploads, edits and deletion.

## ANRVS-009 • Platform versions

Apply to ANRVS-008 and restart with `.\START.cmd`. For a separately configured database, run `npm run setup` first. Setup adds a nullable version_group and a unique index. Existing posts stay independent.

1. Save a post and open **Post details → Create versions**. The author can use any of their posts while they have write access. Reviewers and admins can also adapt another writer's Approved or Shared post. Viewers can browse versions. Replies have no versions.
2. Select one or both missing platforms. Each caption starts with the saved wording unless the Assistant recognizes an unchanged template and adapts it for that platform. Edit the captions separately, then create the drafts together. The station, title, category, source link and image order come from the selected post. The source field stays separate from the caption.
3. Use **Platform versions** to move between drafts and check the state of each. Once linked, the station and platform stay fixed on every version. Start a separate post for a different station. Each set allows one post per platform. If another teammate creates the same version, refresh to see it. A conflict cancels the entire batch.
4. The person creating each new version becomes its author. Edits to captions and attachments apply only to the selected version. Review, approval, feedback, schedule, campaign, assignment and shared links are independent. Submit each new draft for review and plan it separately. Instagram and X publishing remain manual. For Facebook see ANRVS-015.

Instagram drafts without images display a reminder. The X estimate uses a standard 280 character budget, NFC text, Unicode weights, common emoji clusters and 23 characters per HTTP(S) link. It is advisory. URL boundaries, bare domains and some emoji can differ from [X's count](https://docs.x.com/fundamentals/counting-characters). Confirm the final text on X before posting.

## ANRVS-010 • Smart Content Assistant

Apply on ANRVS-009 and restart the app. No new packages, database changes or API keys are required. Suggestions use local rules and Hindi templates. They do not read external documents or verify news.

1. Open **Assistant**. All stations shows one suggestion per station. Select a station for the rest. Suggestions favor open records with a source and reduce the priority of stations with recent posts or plans today. The seven-day window includes today in IST and uses the latest edit time across platforms. General questions rotate by day.
2. Review the record and its source. Only the latest revision of each open issue, demand or project is used. The record title is an internal title. Keywords select a question, with a general question for unfamiliar topics. The public caption excludes notes, document references, status and raw record titles. A source URL goes in the separate source field.
3. Choose Facebook, Instagram or X, toggle hashtags and click **Use caption**. Edit the draft before saving. When switching platform or creating linked versions, a recognized unedited template can be adapted. Custom wording is preserved. Viewers can browse suggestions.
4. Similarity hints compare saved post text for the same platform and station, ignoring hashtags, links and punctuation. Matching words can miss paraphrases or flag unrelated posts. Source reminders use keywords. Check approval, service dates and other claims yourself. Normal review and a separate publishing step still apply.
5. Select **Draft reply** or **Replies → New reply**. Remove personal information before pasting a comment. Check the suggested tone, intent and Hindi wording, then select **Use suggested reply**. The warning for possible contact details or PNR does not remove them. The original comment is saved with the draft. Review before sharing, especially for mixed language or sarcasm.

## ANRVS-011 • Social accounts and Facebook Page verification

This local development pilot connects one managed Facebook Page. The admin uses a temporary user token from Meta's Graph API Explorer. This is a manual developer connection. A hosted service would need its own sign-in flow and applicable Meta approvals. ANRVS-012 adds optional manual feed sync. ANRVS-013 adds optional per-post comment sync. ANRVS-014 adds optional admin-confirmed Facebook replies. ANRVS-015 extends this to posts. ANRVS-019 adds opt-in scheduled Facebook posts. Direct messages and automatic feed sync remain disabled. Instagram and X remain manual.

### Local setup

- Apply on ANRVS-010 and restart using START.cmd. Setup creates a single connection row. The launcher creates a random 32-byte server key on first start at `%LOCALAPPDATA%\ANRVS-Social-Hub\facebook.key` on Windows (under .local-db on other systems). Keep the key private and back it up separately from PostgreSQL. If the original key is lost, reconnect with a new token. Avoid sharing the application data folder.
- For manual development without the launcher, run `npm run setup`, then run Next.js on 127.0.0.1 with a stable, private `ANRVS_SOCIAL_KEY` set to 64 random hex characters. Keep it outside Git. A deployment requiring app secret proof can supply `META_APP_SECRET` for the issuing app as a private server environment variable. Restart the app after changing it. Never prefix secrets with NEXT_PUBLIC_.
- Only connect on the Hub computer at http://127.0.0.1:3000. Use a private browser profile and keep developer tools, screen sharing and network recording off while entering tokens. Do not expose this local development server through a tunnel.

### Connect a test Page

1. Sign in to [Meta for Developers](https://developers.facebook.com/apps/) as a developer with access to the Samiti Page. Create or select your own app with the Facebook Pages management use case. If the account needs registration or verification, complete it in Meta. Use the Page owner's authorized account and grant access only to the Samiti Page.
2. In [Graph API Explorer](https://developers.facebook.com/tools/explorer/), select your app and request a **User Access Token** with **pages_show_list** and **pages_read_engagement**. Confirm the app, granted permissions and Page in Meta. Read-only setup does not require publishing permissions. Access depends on your role, app configuration and Meta approvals. Do not paste the Facebook password, app secret or a Page token into the Hub.
3. As the Hub admin, open **Social accounts → Connect Facebook**. Paste the temporary user token in the masked field and choose **Find Pages**. Check the Page name and numeric ID. Select the Page, then choose **Confirm Page**. Clear the clipboard. Never send tokens, Graph responses or private files in chat.
4. The server makes read-only Graph v27.0 requests. It lists authorized Pages using `/me/accounts`, rechecks membership on confirmation, and checks the returned Page token against `/me`. Only the verified Page token is encrypted with AES-256-GCM and saved in PostgreSQL. The user token is held in memory during selection for up to five minutes and is cleared on cancel, submit or leaving the screen. Page tokens are never returned in status or activity responses.
5. All team members can see the saved status and timestamps. **Verified** means the last identity check succeeded. It does not confirm publishing or comment permissions. **Check access** contacts Meta again. The dashboard refresh button only reloads local state. **Check failed** indicates an inconclusive check. Retry when online. **Reconnect** allows a new authorization for the same Page. Short-lived tokens may require frequent reconnection.
6. **Disconnect** requires confirmation and removes the active local credential. It keeps audit events and drafts. Old backups may contain earlier encrypted credentials. Revoke app access separately in Facebook if needed. To switch to a different Page, disconnect the original first.

If the list is empty or Meta refuses access, check the app role, selected Page and read permissions. Grant access to fewer Pages if the list is too large. The Hub follows up to ten pages of results and times out after twelve seconds per action. Invalid or expired authorization may require a fresh token.

See the Meta [Explorer guide](https://developers.facebook.com/docs/graph-api/guides/explorer/), [User Accounts](https://developers.facebook.com/docs/graph-api/reference/user/accounts/), [permissions](https://developers.facebook.com/docs/permissions/), [Page tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/).

## ANRVS-011A • Connect by Page ID

Apply after ANRVS-011. Restart the local Hub. No dependency or database changes are required.

1. If the list omits the Samiti Page, choose **Social accounts → Connect by Page ID** as an admin. Check the prefilled ID `113748470807318` against the Page in Meta Business Suite. Use the Facebook Page ID, not the business portfolio ID.
2. Paste a temporary **User Access Token** from the same app and Facebook profile that can access this Page. Choose **Find Page by ID**. Confirm the returned name and ID, then select **Confirm Page**. Cancel if they are unexpected.
3. Use **Check access** to verify the saved connection. Choose **Reconnect by Page ID** with a fresh user token if access expires. Reconnecting keeps the current Page ID fixed.

This alternative to the list uses Meta's [direct Page lookup](https://www.postman.com/meta/facebook/http-request/23987686-3140b0f8-248a-4107-87ae-f321759ac3c7). During preview and again on confirmation, the server requests a Page token for the numeric ID and matches its /me identity to that ID. Preview returns only the verified name and ID. Only confirmation saves the encrypted Page token. Missing permissions and identity mismatches stop the connection. This verifies identity only. See ANRVS-014 for direct replies.

## ANRVS-012 • Facebook feed

Apply after ANRVS-011A. Stop the app and back up important data before updating. Restart with START.cmd, or run `npm run setup` if you manage PostgreSQL separately. Setup adds the saved feed, last successful sync time and sync notice to the existing connection. It keeps the Page ID, encryption key and stored credential. No new dependencies.

1. From the local admin session at http://127.0.0.1:3000, open **Social accounts → Facebook feed → Sync now**. The Hub checks the saved Page identity and reads up to 25 published Page posts in a single request to Meta's [Published Posts endpoint](https://developers.facebook.com/docs/graph-api/reference/page/published_posts/). It requests fewer fields if Meta refuses optional engagement summaries. This feed request saves no individual comments, profiles or provider paging links. Feed sync never sends a reply.
2. The team can search saved captions, filter posts with images, expand long captions, show more results and open original posts. Dates use IST. A dash marks an unavailable count. Counts are a snapshot from Meta and may change. Previews load directly from Meta's image CDN when viewed. Links can expire, so sync again to refresh them. The Hub stores preview URLs rather than image files.
3. A successful sync replaces the previous snapshot, including when Meta returns an empty list. Duplicate post IDs appear once, sorted by publication time. Only posts returned by Meta are included. The feed covers recent results only. It is separate from editorial drafts, the approval queue and the calendar. Refresh reloads local state. Only **Sync now** fetches posts.
4. A failed sync preserves the previous feed and last successful sync time. If prompted, use **Reconnect by Page ID** with a fresh user token and retry. If identity is verified but post access is denied, check the app's Page selection and `pages_read_engagement` grant. Do not share tokens or raw API responses. Only local admins can sync. Signed-in team members can view the saved feed.
5. Disconnecting clears the saved feed and Page credential. It leaves team activity, drafts and the original Facebook content intact.

For a quick check, sync twice and verify that the same post appears only once. Search for a word in a caption and open the original. Reload and check the last sync time. Viewer accounts should have no sync button.

## ANRVS-012A • Partial Facebook engagement counts

Apply on top of ANRVS-012, restart the Hub and choose **Social accounts → Facebook feed → Sync now**. No schema, dependency or permission changes are required.

The Hub first requests the posts and counts together. If Meta rejects the field combination, the Hub reads the basic posts and then requests reactions, comments and shares separately under the same time limit. It matches counts to the saved posts by ID. This adds up to three summary requests for the entire feed. A returned zero stays zero. A dash means no count was returned. The feed names any metric unavailable across the entire snapshot.

A successful refresh with missing counts no longer shows a stale-feed warning. If the basic feed fails or the token expires, the last successful snapshot remains visible. Feed sync does not request individual comments or write to Facebook.

## ANRVS-013 • Facebook comments inbox

Apply after ANRVS-012A and restart with START.cmd. Setup adds a local comment cache and an optional unique comment reference for team replies. The existing database, connection and feed stay in place.

1. For comments, generate a fresh **User Access Token** for the same app and Page manager. Request **pages_show_list**, **pages_read_engagement** and **pages_read_user_content**. Check the grants with GET `me/permissions`. **Ready for testing** in the developer dashboard alone does not confirm the grants. Use **Social accounts → Reconnect by Page ID** to update access without clearing the feed. Do not share tokens or private comments.
2. Choose **View comments** on a saved post or use **Comments inbox** and select a post. A local admin can choose **Sync comments**. This performs a read-only [Meta request](https://developers.facebook.com/docs/graph-api/reference/object/comments/) for up to 50 top-level comments on that post. Nested replies, author profiles, attachments and pagination are excluded. Counts can differ from the feed. A denied request keeps the last saved comments. A successful empty result clears that post's snapshot.
3. All signed-in members, including viewers, can see the saved comments. Refresh to pick up teammates' changes. Use Search, Pending, Replied, Questions or Flagged. Tone, spam and sensitive-data checks are estimates. The server hides entire messages matching common phone, PNR or email patterns before storage and shortens long comments to 3,000 characters. Other private details may still be present. Review the original on Facebook before drafting. Textless comments can be checked there.
4. **Draft reply** opens the existing editor. Choose a station, check the Hindi wording, save and submit for another reviewer. The original text and Facebook platform stay locked. Use **Open reply** to continue an existing linked draft. The Hub allows one linked reply per comment. If a comment changes, verify the new wording before sharing.
5. After approval, manually post the reply on Facebook and record its public link in the Hub. **Replied** also includes confirmed sends in ANRVS-014. Use the separate ANRVS-013A check for replies made elsewhere.
6. Each successful comment sync replaces only the selected post's snapshot. A feed sync drops snapshots of posts that leave the feed. Disconnect removes all cached threads, feed and credentials. Saved drafts, their comment text, links and history remain in the team workspace. Protect local data and backups.

## ANRVS-013A • Comment context and Page reply checks

Apply after ANRVS-013. Restart the Hub with START.cmd. This update uses the existing local database, team roles and Facebook connection.

- Open **Social accounts → Comments inbox**. Suggestions are recalculated locally for saved comments. Existing reply drafts stay unchanged. The **Questions** filter includes questions mixed with complaints. **Check source** highlights doubts, source requests and possible announcements for review. These language rules can miss context or sarcasm. They do not establish whether a claim is true.
- A local admin can select **Check Page reply** on one saved comment. The Hub verifies the connected Page and checks up to 50 replies returned by Meta for an author ID matching the Page ID. It ignores replies marked private. Only the match result and check time are added to the cached comment. The Hub does not save reply bodies or author details from this lookup.
- **Page replied** indicates a match at the time shown. The **Page replies** filter includes all matches, including those also recorded by the team. The **Page only** count covers matches without a recorded team link. **Pending** excludes both kinds of recorded replies. **Replied** requires a recorded link or a confirmed send.
- A missing match is inconclusive. Meta may omit replies or author details. Check **View comment** before posting. Use **Recheck Page reply** to update the check. A failed lookup preserves the previous result. Syncing comments keeps dated checks for unchanged saved text. It does not recheck replies automatically.
- **Draft follow-up** opens a blank reply after confirmation if the Page has already answered and there is no linked draft. Review and posting remain manual. No check approves a draft or writes to Facebook.

## ANRVS-014 • Check Page replies and publish one approved reply

Apply on top of ANRVS-013B and restart with START.cmd. Setup adds nullable delivery status and reply ID fields to items. No new packages or background jobs are required. Use the local admin session on 127.0.0.1.

### Read-only checks

1. Open **Social accounts → Comments inbox** and select a post. **Check all Page replies** covers all saved comments for that post, even when filters hide some of them. The Hub requests up to 50 visible replies per comment, in groups of four comments. Stop cancels future groups. A group already running can finish. Refresh for current results. Failed checks retain older timestamps. No match proves nothing about omitted replies.
2. **Read Page replies** appears on matched comments for local admins. It displays text returned with the connected Page ID and an explicit public flag. It hides likely contact information, excludes other authors and does not save reply text from the preview. Select **View comment** to see the original thread.

### Publish only when ready

1. Keep the comment permissions above. For direct replies, use a Page manager with the MODERATE task and add **pages_manage_engagement** to the app and the fresh user token. Check the grants privately in Graph API Explorer, then **Reconnect by Page ID** for the same Page. Do not disconnect. See [Meta's comment publishing requirements](https://developers.facebook.com/docs/graph-api/reference/object/comments/#publishing). App roles and access requirements still apply.
2. Select **Draft reply** on an unanswered comment, choose a station and save. Submit for review. A different reviewer or admin must approve. Open the approved item via **Open reply** or **Replies**. An unlinked draft, a hidden or shortened original, and follow-ups to detected replies are ineligible for direct sending.
3. Open the original on Facebook and check the Page, conversation, sources and approved text. **Reply on Facebook** opens a preview. **Cancel** exits without posting. The checkbox and **Publish public reply** send one real, public text reply. The server uses only stored approved text, verifies the active Page and current original, and rechecks for existing Page replies. A missing author, incomplete list or blocked original can require manual handling. External replies can still race the final check. Coordinate with the team.
4. A Meta reply ID marks the item **Shared**, stores its ID, builds a Facebook link and logs activity. Confirm the reply on Facebook. An explicit rejection leaves the item approved. Fix permissions or other errors and confirm again. There is no automatic retry. For **Unconfirmed**, including a lost response or interrupted server, direct resend is blocked even after restart. Check the original and record the actual reply link if published. If uncertain, wait and verify before any manual action.

Tests use synthetic responses. For a read-only smoke test use the batch check, open a preview and cancel before publishing. Never send a test reply on a public Page.

## ANRVS-014A • Revise an approved Facebook reply

The original writer can select **Reopen for editing** on an approved linked Facebook reply before sending. Confirm to withdraw the approval, then select **Edit**. The same item keeps the original comment, text and history. A fresh approval by a different reviewer or admin is required after submission. A stale open tab cannot send an earlier revision. Confirmed and uncertain sends are locked. Reopening never sends or deletes a Facebook comment.

Hindi and Hinglish requests for train stops can suggest asking for train names or numbers. Check the station and the interpretation of any request for a second line. Use **Use suggested reply** or enter your own text. Existing drafts remain unchanged until you save edits.

## ANRVS-015 • Publish an approved Facebook post

Apply after ANRVS-014A. Stop the local app and restart with `START.cmd` after applying the patch. For a separately configured database run `npm run setup` first. The migration adds two nullable fields and preserves the existing Page connection. No new dependencies are required.

### Preview safely

1. In **Posts**, open an **Approved** Facebook post as a local admin at http://127.0.0.1:3000. Approval still requires a different reviewer or admin. The original writer can **Reopen for editing** before sending and submit the revision for another review.
2. Choose **Preview Facebook post**. Verify the Page name and ID, caption, attached photos in order and any planned time. **Cancel** closes the preview without contacting Facebook. The preview works with an existing verified connection even before granting post access.
3. If the source link needs to appear publicly, include it in the caption before approval. Check the content and images for personal details. The contact filter can miss sensitive data or flag legitimate numbers. Titles, source fields, library filenames, notes and alt text stay local. Supply alt text on Facebook separately if needed.

### Enable publishing only when needed

1. Use a Page manager with the CREATE_CONTENT task. In the app's Pages use case, add **pages_manage_posts**. Generate a fresh temporary user token for the same app and Page with **pages_show_list**, **pages_read_engagement** and **pages_manage_posts**. Keep the existing permissions you use for comments, replies and business access. See Meta's [Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/) and [Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/) references.
2. In **Social accounts**, choose **Reconnect by Page ID** and confirm the same Page. The Hub reads the user permission list at connection time and saves the post and Insights permission results alongside the existing Page connection. **Granted** is a snapshot. Meta still checks the Page and app access when publishing. A missing or unreadable grant leaves direct posts disabled. Keep tokens private.
3. Check Facebook and coordinate with teammates to avoid duplicates. Check the box only when ready. **Publish now on Facebook** sends a real public post immediately, even if the calendar shows a later time. Use the separate schedule button to publish later. Other platform versions remain independent.
4. The server verifies the Page identity, approved revision and ordered attachments. It uploads up to four photos as unpublished files before one feed request. WebP is converted to PNG for delivery. Each resulting file must fit within 10 MB. If a photo fails, no partial feed post is requested. Staged images may remain temporarily with Meta.
5. A successful response marks the post **Shared**, saves the ID and a Facebook link, and records the action in **Activity**. Open the link to verify it. Refresh **Facebook feed** using **Sync now** separately.

### If delivery fails

- A clear rejection keeps approval. Correct the issue, refresh, and confirm again. There is no automatic retry.
- **Unconfirmed** means the Hub cannot establish whether Facebook published the post. Direct resend and reopening stay blocked after restart. Check the Page before taking any action. If published, record its actual public link. If unsure, wait and verify before sharing manually.
- The Hub also blocks direct publication of an identical caption with the same ordered media IDs as another shared or unconfirmed Facebook post in this workspace. It cannot detect every post sent outside the Hub. Tests simulate Facebook and do not publish live content.

## ANRVS-016 • Facebook Analytics

Apply after ANRVS-015. Restart with **START.cmd** to add two optional columns to the existing Page connection. No new dependencies or credentials are required for basic reporting.

1. Sign in as a local admin at http://127.0.0.1:3000. Open **Analytics** below **Social accounts** and choose **Refresh analytics**. The Hub checks the connected Page and reads up to 25 recent published posts. Refreshing does not post, send replies, rotate the feed or change comment threads.
2. Signed-in teammates can view and export the last report. Choose **7 days** or **28 days**, select a station, and rank the posts by a count. **Export CSV** downloads the selected rows in the displayed order with Hindi captions. The file includes Page figures repeated for context on each row. Do not sum Page figures or unique viewer counts. Review the file before sharing.
3. For content views and unique viewers, use a Page manager with the **ANALYZE** task. Add **read_insights** to the Pages use case and generate a fresh user token with **pages_read_engagement**, **pages_show_list**, **read_insights** and the permissions you already use for comments, replies, posts and business access. Check GET `me/permissions` privately. Use **Social accounts → Reconnect by Page ID** for the same Page. Confirm **Insights permission at connection · Granted**, then refresh Analytics. Existing connections show **Not checked** until reconnection. Keep all tokens private.

### Reading the figures

- Followers are a snapshot at refresh. Content views and unique viewers use the latest valid 7-day or 28-day window returned by Meta for each metric. Check the end times on the cards. These figures cover the Page and stay unchanged when filtering stations. See [Meta Insights](https://developers.facebook.com/docs/graph-api/reference/insights/) for availability and reporting periods.
- Post performance includes the selected number of IST calendar days ending on the saved report date. Each bar groups lifetime interactions by the day the posts were published. A 28-day report can miss earlier posts if more than 25 were published. The Hub keeps one report per connection.
- Interactions add known reactions, comments and shares. Zero is a reported value. A dash or empty CSV cell means unavailable. An asterisk marks a partial total. Optional metrics may be missing even when permission is granted.
- The Hub matches a shared Facebook post by its saved ID or exact link. Otherwise a single recognized station in the caption gives an estimate. Posts with conflicting links, multiple stations or no match stay unassigned. Changing the directory or linking a post can change its attribution.
- Analytics stores public post IDs, links, up to 5,000 characters of each caption, counts and timestamps. No photo, individual reaction, comment body or author profile is included. A failed Page verification or core post read preserves the previous report. Disconnect clears the report along with the feed and inbox cache.

## ANRVS-017 • Station and project analytics

Apply after ANRVS-016. This update uses the existing Analytics report, team roles and Page permissions. No schema change or additional packages are needed. Restart the Hub, sign in as a local admin and select **Analytics → Refresh analytics**. An existing report remains readable before refresh.

### Link a post to stations and a railway project

- The Hub looks for a shared Facebook post ID or exact link first. Otherwise it estimates stations from Hindi and English names and common spelling variants. In a chord-line heading, a route with at least two recognized station names separated by dashes takes priority over later mentions. Review estimates before using them in reports.
- In **Top posts**, choose **Edit labels**. Select one or more stations, optionally choose a **Railway project**, and select **Save labels**. Projects come from the latest revisions of Project records in **Stations**. Use a project title suitable for team CSV exports. Status, internal notes and evidence fields stay out of the CSV.
- Manual labels take priority. Save with no stations checked for **Unassigned**. **Reset labels** removes the manual project and stations and restores automatic matching. A removed station key is ignored and marked for review. Edits require a local admin and a current Page revision. They change only the team's report.
- A multi-station post contributes its full counts to each matching station. Summing station rows can double count it. The overall chart, project totals, rankings and CSV count the post once within the selection. Select a project or station to filter the other breakdown. A second click clears that filter.
- The content breakdown groups posts by an estimated topic and ranks them by average known interactions per post. Missing counts suppress that average. Use the sample size to interpret the ranking. Manual project links are separate from estimated topics.

### Coverage and comparisons

- Refresh checks up to four batches of 25 posts. Cursors stay on the server during a refresh. **All loaded** shows the saved posts across publication dates and removes the date comparison. Page cards keep their selected 7-day or 28-day period. The separate Facebook feed and inbox retain their existing limits.
- **Post comparison** compares the lifetime interactions of posts published in adjacent 7-day or 28-day IST windows, applying the same filters to both. Older posts have had longer to accumulate interactions. The difference is hidden if coverage may be incomplete, counts are missing or a window has no matching posts.
- **Follower history** keeps the last available count on each refresh day in IST for up to 90 days, starting with the previous snapshot when available. The selected period shows the change between the first and last observed dates. Missing days are skipped. Refresh on at least two different days to see growth.
- The report, local labels and history stay with the same Page across refreshes and reconnections. **Disconnect** clears them. No automatic sync or Facebook publishing occurs from Analytics.

## Facebook content strategy (ANRVS-018)

Open **Analytics → Content strategy** after the first analytics refresh. The tab uses the whole saved report (up to 100 posts), independently of Performance filters. It needs no extra permissions, database changes or external AI service. Refresh analytics to include new Facebook posts.

- **Seven-day Facebook plan** starts tomorrow in IST. Select a day to preview an editable Hindi question or open the calendar. Existing unshared Facebook posts with a planned date reserve that day. The suggestions rotate stations and topics and skip matching captions in the report and Hub Facebook posts after ignoring links, hashtags, punctuation and case.
- **Station coverage** prioritizes fewer plans in the next seven days, then fewer other open posts, fewer reported posts in the last 28 days and older mentions. A multi-station post counts for each relevant station and once in the topic and timing analysis. Limited report history can understate coverage.
- **Follow-up ideas** link to high-interaction examples. Tanda–Basti and Tanda–Katehari route matches are caption estimates. They leave project labels unchanged. Check sources before making factual claims.
- **Topics and publishing times** compare median lifetime interactions by topic, weekday and six-hour IST window. Only posts at least 24 hours old at refresh with complete reaction, comment and share counts qualify. A group needs at least three qualifying posts for a ranking. Post age and audience differences affect these comparisons. They cannot predict future reach.

Choose **Use as draft** to open the editor, then **Save draft** to keep the post. Use **Plan post** separately to set a date. Suggestions can change as drafts, plans and analytics change. This tab never schedules or publishes automatically.

## Scheduled Facebook publishing (ANRVS-019)

Apply to ANRVS-018 with the Hub stopped. Restart using **START.cmd** to install the new table and start the local worker. Existing plans remain reminders. No additional packages or Facebook permissions are needed beyond direct post publishing.

1. Open an **Approved** Facebook post as a local admin. Confirm the destination Page, approved caption, ordered photos (up to four) and whether the post already exists on Facebook. An ordinary **Plan post** action never schedules delivery.
2. Choose **Schedule Facebook post** for a preview. Set the publish time in IST, at least one minute and at most 90 days ahead. The checkbox and **Confirm schedule** authorize a real public post. Closing the preview without confirming makes no change.
3. Open **Calendar** to see the queue across all stations. Use **Edit schedule** to review and confirm a new time. The old time remains active until the change succeeds. **Cancel schedule** stops a pending send and keeps the reminder. Changing the time updates the calendar, preserving campaign dates and assignment. Cancel first to reopen or manually share the post. A send already in progress may be too late to cancel.
4. Keep the PC awake, online and the launcher running. The browser may close and the admin may sign out. This is a local queue, not a schedule stored at Meta. Running Next.js alone does not run the worker. Restart with START.cmd after downtime. Due jobs are checked about every ten seconds and handled sequentially. A post can start up to five minutes late. Later attempts fail without publishing. Network and upload time can delay delivery.
5. Refresh the workspace for the latest status. **Schedule history** shows the 50 most recently updated outcomes and their scheduled times. **Activity** records scheduling changes. **Published** means Facebook returned a receipt. The item becomes **Shared** with a link. **Failed** requires manual review and a new confirmation. **Unconfirmed** blocks another direct send. Check Facebook before any action and record the public link only if the post is present. **Recorded** means the link was recorded manually.

Schedules are tied to the approved version, caption, Page connection, attachments and scheduling admin. Reconnecting or disconnecting cancels pending schedules. Analytics refresh alone does not cancel them. Duplicate protection checks matching captions and ordered attachments in the Hub. Check the Page separately for posts made elsewhere. A committed guard precedes the public write. The worker never automatically retries an uncertain send.

## Facebook comments across posts (ANRVS-020)

Start from ANRVS-019. Stop the Hub before applying the patch. Restart with **START.cmd** to add the inbox counters. Existing scheduled posts keep their original authorizations and due times. Check **Calendar** before restarting if a test post was scheduled.

1. Open **Social accounts** and sync the Facebook feed if needed. Choose **Comments** in the sidebar or **Comments inbox** above the feed. The inbox uses the current saved feed of up to 25 posts. Analytics can include older posts outside this feed.
2. As a local admin, choose **Latest 5**, **Latest 10** or **All feed posts** and click **Sync comments**. Smaller ranges appear when the feed is larger than the range. Select one post to sync it alone. Other search and filter controls affect the display only. Keep the tab open. **Stop sync** finishes the current post first.
3. Each successful read replaces the saved list for that post with up to 50 recent top-level comments. Failed and skipped posts keep their previous results. Access errors, stale data or repeated failures can stop the batch. Check the result and last sync dates before relying on the counts.
4. Search comments and captions, then filter by post, teammate, station or status. Station labels follow Analytics and refer to the parent post. A multi-station post can match several stations. Each comment appears once. Tone, complaints and spam flags are estimates for human review.
5. A local admin or reviewer can assign a comment to an active team member with write access. Assignment coordinates work and leaves approval and publishing permissions unchanged. **Open thread** lets you check for existing Page replies before drafting. Check the original on Facebook if a reply is uncertain. Syncing and assigning never send a reply.

**New** tracks comments imported after the upgrade. Existing cached comments start as read. The bell and sidebar update on workspace refresh. **Mark all as read** covers the entire loaded inbox, including filtered-out rows, only for the signed-in member. There is no background comment polling. Assignments follow the saved comment while it remains in the feed and thread. Disconnecting clears cached threads. Reimported comments can appear as new.

**Reply rate** counts team replies (confirmed sends or recorded links) and detected Page-only replies once per comment. Unchecked comments can still appear pending. **Median response** uses elapsed time from comment creation to confirmed direct Hub delivery. Recorded links and Page-only matches lack a reliable send time and are excluded. The cards respect search and dropdowns across all statuses. All displayed dates use IST.

## Checking Page replies across posts (ANRVS-021)

Apply after ANRVS-020. Existing Page access, team roles and scheduled jobs are unchanged. No new packages or database migration are needed.

1. Open **Comments** as a local admin. Sync any posts you want to include. The reply check uses saved top-level comments across synced posts. Search, station, teammate and post filters restrict the check. Status buttons, sorting, the display limit and the **Latest 5** sync selector do not restrict it.
2. Start with **Needs check** and review the number on **Check Page replies**. This includes pending comments with no check, incomplete results, legacy negative checks or a negative check at least 24 hours old. **All pending** includes fresh negative checks. **Include Page replies** also rechecks existing Page matches. All three options skip recorded team replies.
3. Keep the tab open. Each batch checks up to four comments on one post, with up to 50 visible replies per comment. **Stop checks** finishes the current batch. Use **Needs check** again for unresolved comments. An access error, a changed snapshot, a rate limit or repeated failures can interrupt the run. Failed or skipped checks retain earlier results. These checks only read Facebook. They never send a reply or mark comments as read.
4. **No reply found** means a complete read in the past 24 hours found no visible match for the connected Page ID. Facebook may still omit replies. **Incomplete** covers unknown authors, additional pages, reaching the 50-reply limit without a match, and older results with unknown coverage. A Page ID match is useful even on a partial list. Check the original before replying. Only the check time, result and coverage are saved for this lookup.
5. **Priority** highlights pending questions and complaints, excluding potential spam and hidden contact details. **Priority first** shows the oldest of those first. **24h+** measures time since the comment was posted. **Repeat text** flags similar wording of at least 12 normalized characters on the same post. It does not identify an author, merge comments or count a reply for another person.

The assistant recognizes more Hindi and Hinglish reports about lifts, coach displays, toilets, lighting and ticket machines. Review the suggested reply and check the facts before submitting a draft for approval.

## Preparing several Facebook replies (ANRVS-022)

Apply after ANRVS-021. No new database schema, dependencies or Facebook permissions are required. Stop the Hub before applying the patch. Existing scheduled jobs remain active when you restart.

1. In **Comments**, a local admin can refresh comments and run **Check Page replies**. Choose **No reply found**. Local admins, reviewers and creators can prepare drafts for comments with a complete negative check less than 24 hours old. A check only covers visible replies. Review the original thread before sending anything.
2. Select individual comments or use **Select next** to add up to 10 in the current filter and sort order. An existing linked reply, a Page match, an incomplete or expired check, hidden or shortened text, an empty comment or suspected spam makes a comment ineligible. Use **Open thread** to handle exceptions. Selections can span filters. The selection bar reports any rows outside the current view.
3. **Preview drafts** shows each original comment, a link to the thread and an editable Hindi suggestion generated locally. Choose a station when there is no single match. Check any assignment, possible repeated wording and source warnings. Each reply can contain up to 1,200 characters. Keep personal contact and booking details out. Removing an entry only excludes it from this preview.
4. Choose **Save drafts** to continue editing later under **Replies**. Alternatively, check each reply and station, then choose **Send for review**. Editing either field resets that entry's check. Each reply gets a separate record in the review queue and must be approved individually by someone else. Saving makes you the writer and leaves any team assignment unchanged.
5. Both options are local. They never publish, schedule or approve replies. The existing admin confirmation and duplicate checks still apply to each public send. Repeated wording is a warning because different people can ask the same question.

The Hub checks the connected Page, saved thread, reply check, assignment version and existing drafts again in one database transaction. If one entry is stale or invalid, the batch is rolled back. Refresh after an interrupted request and check **Replies** before trying again. Unsaved previews are held only in the open editor.

## Own comments and reply context (ANRVS-023)

Apply on top of ANRVS-022. Restart with START.cmd to add the optional profile settings. There is no automatic sync.

1. Open **Comments** and choose **All feed posts → Sync comments**. Older snapshots have no author information until refreshed. The Hub excludes top-level comments whose returned author ID matches the connected Page, including comments written by other admins acting as the Page. Page replies to other people still count as replies.
2. If you also comment as yourself, expand **Own comments** as a local admin. Use **Link my profile** with a temporary user token for your personal Page manager profile from the same app. Never share the token. The Hub verifies access to this Page and stores a keyed comparison value for one profile. It discards the temporary credentials and raw author IDs. This setting does not reconnect the Page or change scheduled posts. **Unlink profile** clears the key. After either change, sync all feed posts again. Disconnect clears both the key and inbox.
3. Names and wording are never used as proof of authorship. If IDs differ or Meta omits them, a comment may still appear. Use **View comment** to check the original, then **Hide as mine** if needed. A local admin can undo a manual hide under **Own comments → Restore comment**. Manual flags stay with the cached comment across syncs until restored, automatically matched or removed from the snapshot. Auto-matched bodies are omitted. Manual hides retain the sanitized cached text for restoration.
4. Hiding applies to the whole team's inbox, post threads, unread badges and response statistics. It does not change Facebook, feed totals, saved drafts or reply history. The Hub excludes hidden targets from new replies, reply checks and direct sends. Existing drafts may still be visible in Replies. Check the original before any manual posting.
5. The reply editor prefers stations named in a comment over a different parent post. Multiple matches need a choice. If no station is recognized, check the post suggestion. Suggestions distinguish support for train service from requests for dates and ask for evidence of past surveys. Existing drafts are not rewritten.

## Hindi reply options (ANRVS-024)

Open a reply in the editor or expand **Hindi reply options** below a station in **Review reply drafts**.

1. Compare **Short**, **Detailed** and **Professional**. **New wording** switches between two local sets. Changing the preview leaves the text and review checkbox alone.
2. Check the station and the original conversation. For a short question like “कब होगा?”, one recognizable subject in the saved Facebook caption can supply context. A subject in the comment takes priority. If the saved post is unavailable, the editor uses the comment alone.
3. **Check station records** lists up to three latest-per-topic Project, RTI reply or Official notice records for the selected station. Check the date and route. A station-only result may be unrelated. The standard styles never insert record fields, source links or comment text. The separate dated option below can cite the document type and date. The Hub does not fetch documents or verify claims.
4. **Use suggested reply** asks before replacing nonempty text. Applying a suggestion in a batch clears only that row's review checkbox. Edit the text and review it before saving. Possible announcements and repeated wording are advisory. History checks compare other Hub replies on the same platform, including drafts. They ignore punctuation, links and hashtags and can miss paraphrases or flag common language.
5. These are fixed Hindi templates. No external AI, new permissions or database migration are required. Nothing is saved, approved or posted by the suggestion buttons. Existing own-comment filters, delivery checks and independent approval still apply.

## Comment author checks (ANRVS-025)

The Comments inbox still hides Page, linked profile and manually hidden comments for the team. **All authors** is the default for the remaining comments. **ID missing** includes older imports without the ID flag. **ID available** only means Facebook supplied an identifier. Neither filter proves who wrote a comment.

1. Use **View comment** to inspect the original on Facebook. For your own comment, local admins can choose **Hide as mine**. Use **Own comments → Restore comment** to undo a manual hide.
2. If you confirm someone else wrote it, select **Checked · not mine**. Choose **Checked by me** to work on those comments. Undo a mark with **Undo author check**. These personal checks can overlap both ID groups and never mark a comment read or answered.
3. Counts in the author buttons follow search, station, teammate and post filters across all statuses. The selected author filter narrows metrics, Page reply checks and eligible drafts. Switching author filters removes selections outside that author group. Sync and Mark all as read keep their original scope. Open thread still shows the full visible thread.

### Saved author checks (ANRVS-026)

Run START.cmd after the upgrade to apply the database update. Temporary marks from 025 cannot be recovered. New checks belong to your Hub account and survive refreshes, restarts, reassignment and a sync of the same unchanged comment. A check or undo makes no request to Facebook. The new table stores local member and Page, post and comment keys, a version, the check state and up to ten dated events. It stores no comment text, author identifiers from Facebook or tokens.

- **Unchecked** includes comments without an active mark. **Recheck author** lists previously checked comments whose text or author ID availability changed on sync. Open the original again before checking. Hidden, shortened and empty messages cannot be checked.
- **My author checks** shows your last ten events for that comment in IST. Undo removes the active mark and leaves the history. A stale mark in a batch preview blocks saving that batch until you refresh.
- Checks and history expire when the comment leaves the cache or becomes an own comment, including a manual hide. Linking or unlinking a personal profile and disconnecting the Page clear the Page's checks. Failed syncs preserve the previous snapshot. Individual approval and publishing rules still apply.

## Evidence and follow-ups (ANRVS-027)

Run the existing database setup once after applying this patch. Previous station revisions keep their notes and references. Their new reminder dates start empty and their document checks start unchecked.

1. Open **Stations → Add record** or **Update**. Choose an optional **Follow-up date (IST)** for an open issue, demand or project. Save to set a team reminder. The original writer, reviewers and admins can update records. Viewers can read the list and history.
2. **Evidence & follow-ups → Browse records** searches the latest revision of each record across stations by title, station name or code, status, source type and reference number. Select a result to jump to its record and **Previous updates**. A reminder appears in **Notifications** from midnight IST on the selected date. **Due now** includes overdue records. **Next 7 days** starts tomorrow. Clear the date, move it, or close the record to stop the current alert. Older dates remain in history. No automatic post, external reminder or Facebook request is made.
3. For an RTI reply or official notice, add the document date and a reference number or public HTTPS link. Read the original before checking the box. The check belongs to that revision and identifies its editor. Each update needs a fresh check. An unchecked or missing document is not evidence of approval. The team can use **Check source** to find missing, unchecked, future-dated or older sources.
4. In an individual or batch reply, expand **Check station records**. For a matching topic the Hub can suggest a Hindi reply citing the type and date of a checked document. At 90 days old or more, or without a current check, it asks for an update instead. This age threshold is an editorial reminder. It does not determine the legal validity of a document. Topic matching is approximate. Check the route and document before accepting a suggestion. A station-only match, a detected conflict or multiple topics will not offer a dated reply.
5. These suggestions never quote the record title, team notes, document number, link, approval status or comment. They use fixed wording and do not interpret the document. Applying one replaces the reply text only after confirmation. A saved draft stays editable and does not automatically update when evidence changes. Recheck the source before independent approval.

## Comment moderation and privacy (ANRVS-028)

Use **Comments → Needs review** to check possible Hindi/Hinglish abuse, suspect links, repeated offers on one post, private or incomplete text and changed comments. These local rules can miss cases and flag ordinary text. Check **View comment** before deciding. Criticism, agreement or similar wording alone does not establish spam or identity.

- At 127.0.0.1 an Admin or Reviewer can **Mark reviewed**, **Ignore** or **Restore**. Creator and Viewer can read the team result. No moderation action contacts Facebook. **Checked by me** stays personal. **Hide as mine** remains separate.
- **Ignored** is a separate filter in both inboxes. Ignored comments stay out of active counts, unread badges, checks and reply creation. A changed or suspicious comment needs a team decision before drafting or sending. Marking reviewed does not unmask private data, approve a reply or relax batch eligibility.
- Ignore keeps saved text and withdraws pending reviews and approvals for unsent replies. Restore requires a new review for withdrawn approvals. A shared link stays recorded. An unconfirmed send stays locked against retries. A previous batch preview may be stale. Refresh the inbox and prepare a fresh selection.
- An edit or a missing comparison after feed rotation sends a moderated comment back for review. A masked or shortened body cannot be reliably compared. The audit table retains Page, post and comment keys, local member, time, reason, action and version, including after disconnection. It contains no visitor identifier, message copy or credentials. Only the latest decision appears on each card.
- Run the updated schema before opening the app. In an existing Windows installation, back up the private data first. Use the setup-only mode for local checks without starting the scheduler. The optional ANRVS_TEST_MODERATION=1 workflow test requires a fresh disposable local PostgreSQL database, an isolated test server, DATABASE_URL, TEST_ADMIN_PASSWORD and HUB_URL. It inserts synthetic comments. Never enable it on an existing workspace.

## Platform image reviews (ANRVS-029)

1. Open a post and choose **Create versions**. Each selected platform has an independent caption, photo order, crop, alt text and usage review. The starting images are those already attached to the source. To replace, add or detach an image, edit the individual draft. Replies remain text-only. Only General and matching station photos can be attached.
2. Choose **Original**, **1:1**, **4:5** or **16:9** and move the position slider. The thumbnail previews the same integer rectangle used on save. These are editing choices. Check the destination before posting. A changed crop creates a separate optimized library image and thumbnail under the same station, with a link to its source. Identical crops of that source can reuse the saved pixels. To undo a saved crop, replace the attachment from the library. An image referenced by a crop or a saved post stays protected.
3. **Usage rights** starts at **Pending** on each new platform. The writer must check permission for that use and any required attribution. Select **Team owned**, **Permission granted** or **Credit required**. Enter any credit exactly as it should appear and include it in this version’s post text. The Hub never appends credit automatically. Missing rights or credit can be saved in Draft but block submission and approval. The Hub records the team’s selection and cannot verify permission itself.
4. Alt text stays with its photo when reordered. Check the description after cropping. The Facebook sender transmits caption and images only. Alt text stays local. Instagram and X sharing is manual, including alt text. No new platform calls or formats are added.
5. The original writer can reopen an approved, unsent and unscheduled version, then edit and submit it for independent review. Only that version loses approval. Scheduled, shared and uncertain deliveries keep their existing safeguards. Installing this update leaves prior approvals intact. Legacy photo links show pending rights until reviewed. For a pending review without rights, request changes so the writer can complete the draft.

The schema upgrade is additive and repeatable. Apply it before opening the new build. Use only disposable databases for integration tests. No new dependencies are required.

## Local restore drill and retention preview (ANRVS-030)

Keep the app on localhost. Hosted readiness is incomplete until the owner verifies a real restore and reviews access, hosting, domain, cost, data location and retention. No schema migration or package installation is needed over a working 029 setup.

### Preview the patch

Check the calendar first. Choose a quiet time with no scheduled work due and close the running app and scheduler with Ctrl+C. Use the same Windows account as before. From the project folder, run `.\START.cmd --preview` and check for the **Local preview** banner. This uses the existing local database. Local edits still save. Preview skips schema setup, does not load the Facebook key or scheduler and blocks Facebook requests and schedule changes on the server. It cannot stop a scheduler running elsewhere. Ordinary `.\START.cmd` starts the scheduler again.

Open **Team → Retention preview** as admin. Enter a hypothetical age in days, then select **Dry run**. The cutoff uses elapsed 24-hour days and displays in IST. The report counts expired sessions and invites by expiry, and old General images by upload time. It excludes station images, crops, crop sources, attachments, schedule images and detected local references. Review free text and external links manually. No deletion or saved policy is part of the report. All items, station history, evidence, schedules and delivery records stay intact. Any purge needs a separate decision. Members, media and workspace lists page through the filtered local snapshot. The server still returns full metadata for search and related records.

### Private offline backup and verification

Use only the trusted, standalone database created by this launcher. Keep the machine offline for the drill. Close the app and all workers first. Store separate private, encrypted copies of the matching `facebook.key` and `connection.txt` from `%LOCALAPPDATA%\ANRVS-Social-Hub`. Neither is included in the database backup. Keep them outside the project and separate from the backup. Never send keys, credentials, backup files, private reports or screenshots of secrets to anyone.

Use a regular Windows account, a private local drive with space for at least two extra copies of pgdata plus working space, and the matching PostgreSQL installation. In PowerShell, run

```powershell
Set-Location 'D:\ANRVS-Social-Hub' -ErrorAction Stop
node .\scripts\local.mjs --stop
if ($LASTEXITCODE -eq 0) { node .\scripts\local.mjs --backup-check }
```

Keep the app and database stopped throughout. Never remove a lock file. The tool rejects running clusters, external tablespaces and links. It creates a restricted folder under `%LOCALAPPDATA%\ANRVS-Social-Hub\backups`. This is a sensitive, unencrypted physical copy of the whole private cluster. Move a verified copy to separately protected encrypted storage for disaster recovery. A backup on the same disk alone cannot cover disk loss.

The check compares file fingerprints and opens two temporary copies in turn in PostgreSQL single-user mode, without a listening server, Hub or scheduler. It compares schema markers, roles, station history, draft, schedule and delivery counts, and checks stored image hashes. The original and backup are never started by this check. Each run writes a local check report with UTC times, elapsed time, result, mismatches and rollback guidance. A failed or missing report means unverified. To repeat on a trusted backup while stopped, run `node .\scripts\local.mjs --verify-backup YOUR_BACKUP_ID` using the exact generated folder name. A repeat compares with the saved manifest, independent of later edits to the live database. The manifest detects accidental changes. Only use your own trusted files.

**Rollback**. A drill removes its temporary copies only. If it fails, leave the original and last verified backup intact. Fix space, access, schema or version issues before retrying. A real recovery requires separate approval. Keep the app and scheduler stopped, preserve the current cluster under a different name and restore into a fresh private location on a compatible system with the same PostgreSQL major version. Validate the copy and matching private credentials offline, reconcile every pending or uncertain delivery and invalidate stale sessions before reopening access. If validation fails, revert to the preserved cluster and its original credentials. Never merge two data directories or automatically replay scheduled posts.

## Instagram media and comments (ANRVS-031)

**Local check.** Use `.\START.cmd --preview` on the working 030 installation. In Social accounts, sign in as admin, choose **Try sample accounts**, select **@rail_demo**, check the account and Page IDs and confirm. Select **Sync media**, then **Import comments** on the first card. Two sample posts and two distinct comments on the selected post should appear. Refresh the comments and verify the count stays at two. Disconnect Instagram and check that Facebook and drafts are unchanged. Try the second account to check separation.

Preview uses synthetic responses and local illustrations. Its Instagram state is private to the current session, held in memory and reset after inactivity, eviction or server restart. No demo records are inserted into PostgreSQL. Preview bypasses live Instagram credentials, schema updates, Facebook calls and the scheduler. Other Hub edits still save. No changes to the database or credentials are needed to try the demo.

**Manual sharing.** Open an approved Instagram version in Social accounts or Posts. Confirm the revision, account, image rights, crop, credit and alt text. Copy the approved caption and download the images. Complete the upload in Instagram and verify the post there before recording its Instagram link in the Hub. If a format is unsupported or the upload is incomplete, stop and check Instagram. This patch has no publish, upload, reply, webhook, scraping or scheduling path for Instagram. The Hub cannot check the completion of a manual upload. The existing review workflow and link recording still apply.

### Optional live reads, disabled by default

Only a local admin can select, sync or disconnect Instagram. An authenticated status request reads the local cache. Provider reads require an explicit action, a separately provisioned server credential and an enabled server. There is no in-browser OAuth flow. The adapter uses the [Instagram API with Facebook Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started/) and [Graph v25.0](https://developers.facebook.com/docs/graph-api/changelog/versions). Confirm the supported version, costs, account eligibility, app settings and grants with the owner before activation. No live access, pricing entitlement or paid requests have been verified.

- A Business or Creator account must be linked to a managed Facebook Page. Use a dedicated Facebook Login for Business app and user credential with pages_show_list, instagram_basic and pages_read_engagement. Optional comment reads also require instagram_manage_comments and use a transient Page credential for the selected Page. Some Business Manager roles require additional permissions. See [media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/) and [comment permissions](https://developers.facebook.com/documentation/instagram-platform/comment-moderation).
- Check [access level and review](https://developers.facebook.com/documentation/instagram-platform/overview). Standard Access is limited to eligible managed accounts and app roles. Serving outside accounts requires Advanced Access and review. Monitor [Meta usage limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/) in the app dashboard. Reads are bounded and have no background retries.
- The optional live store is a separate single-row instagram_connection table created by regular schema setup. On an existing installation the setup-only launcher can apply the additive schema before a separately authorized live session. Never use ordinary START.cmd for this demo because it starts the Facebook scheduler.
- For an approved deployment, provision server-only ANRVS_IG_APP_ID, ANRVS_IG_APP_TOKEN, an independent random 32-byte hex ANRVS_IG_KEY, and ANRVS_IG_USER_TOKEN for selection using a protected secret manager. ANRVS_INSTAGRAM_READS must explicitly equal 1. Keep secrets out of client code, command history, screenshots, proxy logs and Git. Do not reuse Facebook Page credentials. The account is checked again at confirmation. The selected user credential is encrypted with AES-256-GCM and bound to both IDs. Retain the separate key securely outside the database. Remove the bootstrap user token from the runtime after connection. Disconnect clears the Hub cache and saved credential. It does not revoke grants at Meta or erase backups.
- Each live sync validates the app, account, expiry and permissions. Media starts with up to 12 posts. **Load older posts** expands the recent window in steps of 12 up to 48. A sync refreshes the current window. Older posts can drop out as new ones arrive. Only the first four posts can get thumbnails.
- Use **Previous** and **Next** to browse four posts at a time. **Sync comments on this page** checks up to four posts together. Each post retains up to 24 visible top-level comments. A rejected request leaves the prior group intact. A partial result is labelled. Authors are omitted and likely contact details are masked. Treat free text and pictures as private.
- Admins can open **Comments → Combined inbox** to search saved Facebook and Instagram comments. **Facebook tools** preserves the Facebook review workflow and unread count. See [CLOUD.md](CLOUD.md) for hosted Instagram reply drafts and analytics.

## X captions, tracked links and optional reads (ANRVS-032)

**Check locally.** Open `.\START.cmd --preview` using the existing installation. In Social accounts → X (Twitter), try the example and edit it. For example, `टांडा 🚆 https://example.org/test` should show an estimate of 32. **Copy caption** copies the trimmed text. The estimate is advisory, including above 280. Confirm the final limit and count in the actual X composer. The panel is temporary. To keep your own text, choose a station, open it as a new draft, add the title and check the category before saving for review.

**Manual workflow, no API needed.** Open an approved X version under Manual sharing. Check the revision and attachments, copy the approved text and share it manually from the correct account in X. Verify the published post before using Record shared link. The Hub accepts HTTPS X or legacy Twitter post links with a numeric status ID and saves a canonical x.com link without tracking parameters. The link checker compares the numeric ID against local shared items. It never fetches the link, changes a record or verifies the owner. Previously saved links stay unchanged. The last five tracked items are listed and the checker searches all of them.

**Sample account.** In preview as admin, choose Preview sample account, verify @rail_sample, then Confirm sample X → Sync posts. Run the sync twice. The same two sample posts should appear. Disconnect X and verify the Instagram selection, Facebook schedules and drafts are unchanged. No credentials, credits or migration are required for the sample. Sample connections live only in server memory for the current session, with a 30-minute inactivity timeout. The other Hub features, including Save draft and Record shared link, still write to the local workspace.

### Optional live X adapter

Live reads are disabled by default. There is no X publishing, webhook, scraping, automatic retry, token refresh or background polling. Access, account limits and charges on the owner's account remain unverified. Before enabling any paid reads, get owner approval and check the [developer account and app requirements](https://docs.x.com/x-api/getting-started/getting-access), [current pricing and credits](https://docs.x.com/x-api/getting-started/pricing), [rate limits](https://docs.x.com/x-api/fundamentals/rate-limits) and applicable developer agreement and review status. Set a spending limit in the X console. A request cap in the Hub does not cap billing.

- The server accepts a separately provisioned [OAuth 2.0 user grant with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code). There is no interactive OAuth setup in the Hub. Only public accounts and a dedicated read-only grant with exactly tweet.read and users.read are supported. Record the scopes and absolute expiry from the trusted token issuer. The server checks those supplied values and verifies identity and access via X, without independent token introspection. Do not infer posting limits from a profile or subscription badge.
- For separately authorized operation, apply regular schema setup for the x_connection table. Bind only to localhost. Inject ANRVS_X_READS=1, an independent random 32-byte hex ANRVS_X_KEY, ANRVS_X_USER_TOKEN, ANRVS_X_SCOPES (space-separated) and ANRVS_X_EXPIRES_AT (UTC ISO timestamp) from protected server storage. Keep tokens and keys out of the browser, source tree, CLI arguments and logs. Preview ignores live configuration. Ordinary START.cmd also enables the Facebook scheduler. Do not start it for the sample check.
- Each live action needs local admin access and explicit cost confirmation. Preview and confirmation each read [the signed-in profile](https://docs.x.com/x-api/users/get-my-user). The same admin must confirm the same ID and handle within five minutes. The server seals the credential with AES-256-GCM bound to that ID and expiry. Keep the separate encryption key outside backups of the database. Remove the bootstrap credential from the running environment after connection. Disconnect clears only the X cache and stored credential. Revoke external grants separately.
- A sync checks identity again and reads at most two pages of five [recent posts](https://docs.x.com/x-api/users/get-posts) from X API v2. It excludes replies and reposts, filters duplicate IDs, stops repeated cursors and masks likely contact details. Treat free text as sensitive. Only the latest successful snapshot is kept. Failed reads retain the last snapshot. The Hub never sends a caption to X.

## ANRVS-033 · Optional Hindi reply assistance

Open **Replies → New reply** and select the station. Short, Detailed and Professional templates are always available for eligible comments. Normal model access defaults to **Off**. In an existing local installation, run `START.cmd --preview` and try “टांडा से ट्रेन कब चलेगी?” at Tanda. **Preview suggestion** uses local rules and your station records without starting a model, reserving money or running the Facebook scheduler. This preview works before the database upgrade. Local edits can still be saved.

The panel separates the proposed text from its source reference, unanswered question and reason for team review. Only **Use in draft** copies the proposed text. Review it before saving. The helper cannot approve, schedule, publish or change a social account. It is limited to individual replies from signed-in team members with write access.

The app checks the original text locally, including the current saved comment for linked Facebook replies. Use a single clear topic and remove contact details, PNRs, links and embedded instructions. Matching is rule-based. Check spellings, unfamiliar locations and route names manually. A source requires an explicitly named built-in station and a matching latest record with a checked RTI reply or official notice less than 90 days old. Multiple candidate documents or a known route mismatch require manual review. A survey alone cannot establish a train date. The source date describes the document only. A missing source can produce a request for information.

### Optional local model for administrators

Leave these settings unset until the team selects a model and its allowance. The app installs no model and includes no paid provider. If enabling this later, keep both services on loopback. Use a locally installed model supporting [structured outputs](https://docs.ollama.com/capabilities/structured-outputs). Disable cloud access in the **Ollama server** with `OLLAMA_NO_CLOUD=1` and restart that server. Follow the [Ollama FAQ](https://docs.ollama.com/faq). Setting the variable in the Hub alone cannot configure or verify another process.

Use `node scripts/local.mjs --setup-only` to add the aggregate usage table before enabling model requests. This starts the private database and runs setup without the web server or scheduler. Normal `START.cmd` also runs setup and starts the Facebook scheduler. Keep using preview for offline checks. Configure the following in the Hub server environment only, then restart the Hub outside preview for model use.

| Setting | Required value |
| --- | --- |
| `ANRVS_REPLY_PROVIDER` | `ollama` |
| `OLLAMA_NO_CLOUD` | `1` in both processes |
| `ANRVS_REPLY_MODEL` | Installed local model tag |
| `ANRVS_REPLY_REQUEST_PAISE` | Fixed internal allowance reserved per attempt |
| `ANRVS_REPLY_MONTHLY_PAISE` | Team allowance per IST month, at least one attempt |
| `ANRVS_REPLY_MAX_CALLS` | Team request count limit per IST month |

All three limits are positive integers of up to eight digits. Paise are a planning estimate chosen by the team. The Hub makes no payment and cannot measure actual operating costs. An accepted model request reserves its full allowance atomically before inference. Timeouts and invalid responses still count. Only the month, call count and total reserved paise are stored for usage.

**Ask local model** calls the fixed local endpoint at 127.0.0.1 port 11434 once per click. The model selects from predefined codes using a station category, topic, question type, style and evidence category. It receives no raw comment, name, author ID, source text, notes or account credentials. The server validates these choices, builds the Hindi reply from reviewed phrases and rechecks access and evidence before returning it. The limits are 1,200 input characters, 4,800 request bytes to the model, 160 generated tokens, 16 KiB response and 15 seconds. If a check fails or the allowance runs out, use the existing templates and verify the source manually.

## ANRVS-034 · Railway Tracker CSV import

An admin can open **Stations → Import CSV → Try sample**. This built-in example is preview-only. It shows one new row, one duplicate, two conflicting rows and one invalid date. Preview works on an existing ANRVS-030 installation without changing the schema. The Hub never calls the separate Django Tracker, opens a source link or creates social content during import.

Before importing real records, confirm these proposed headings against a sanitized Tracker export. Check the field meanings and station codes. Only upload public data, without names, personal details, private links or tokens.

```csv
external_id,station_code,record_type,title,document_date,source_url,updated_at
R-101,TD,Issue,"Platform lighting, north end",2026-01-10,https://example.org/notice,2026-01-11T10:00:00+05:30
```

- Use a UTF-8 CSV of up to 24 KiB and 100 data rows. Include the seven headings once each, in any order. Quote commas and double embedded quotes. IDs are case-sensitive strings, so keep leading zeros. Use 1–80 letters or digits with optional dots, underscores, colons or hyphens after the first character. The prefix `ANRVS-DEMO-` is reserved for the example.
- Station codes resolve to a permanent station key. Use Issue, Demand or Project and a title up to 140 characters. The document date (YYYY-MM-DD) and public HTTPS source may be blank. The update timestamp requires an ISO date and time with seconds and a time zone. Link checks are syntactic. Verify the publisher and contents separately.
- For real imports, first back up the local installation. With the app closed, run `node scripts/local.mjs --setup-only` once, then `.\START.cmd --preview`. Setup adds import history and a nullable provenance field without launching the scheduler. Once setup has run, explicitly confirmed file imports and rollbacks **do save locally**, even in preview. The sample never saves.
- Choose **Preview CSV**, check the matched station and select rows. **Select new records** skips all conflicts. An unchanged source system and external ID with identical content is a duplicate even if a team member edited the local record. Different rows with one ID in the same file, station or record type changes and stale corrections require reconciliation. A newer correction needs individual review. Check the incoming title against any local edits before accepting it. Confirm **Import selected** to save the batch. Stale previews fail as a unit.
- Issues start as Reported. Demands and projects start as Proposed. An imported URL and date are stored as unchecked Tracker references in the revision details. The CSV supplies no document type. Verify the original before entering it as an RTI reply or official notice in **Update**. Corrections preserve local notes, status, existing document fields and reminders, and clear the source check.
- **Recent import batches** shows the last 50 batches, import times in IST, actor, affected IDs and revisions. **Roll back batch** appends revisions to restore older values or archive new records. It preserves history and does not restore a document check. A later edit to any affected record blocks the entire rollback. Reopening an archived ID needs individual review.

## ANRVS-034A · Station evidence and outcomes

The handover calls for these fields before weekly reporting. The local patch sequence through independent review is 028 `766cfe6`, 029 `23caba0`, 030 `390abb7`, 031 `d254692`, 032 `73ce0fa`, 033 `6ca8147`, 034 `c332deb` and 034A `b1dc0d1`.

- **Preview** — Open **Stations → Add record → Evidence & outcome**. Older databases show the new controls disabled. The existing station records and document checks stay available. After backing up the local installation, use `node scripts/local.mjs --setup-only` and restart with `.\START.cmd --preview`. Setup adds a separate table for each revision's details. No values or independent reviews are assigned to old records. Preview disables the Facebook scheduler and still saves local changes.
- **Record a source** — Choose the claim type separately from the source type. An RTI reply or official notice can have an issuer, a page or section and an exact public excerpt. Exclude personal details. Check the original before marking the document checked. A petition, field report or survey cannot substantiate project sanction. A checked document does not establish that train service started.
- **Request a second review** — Complete the document details and tick the existing check when saving. Open **Browse records → Awaiting review**, choose a record and expand its claim. A Reviewer or Admin who wrote neither the original record nor the current revision can confirm the source after reading it. The server records their identity and review time. A revision or Tracker correction requires a fresh check and independent review. Earlier reviews remain in Previous updates. Source review never approves a social post.
- **Track outcomes** — Assign an issue to an active team member with write access. A resolved issue can link public resolution proof. Leave it empty when proof is unavailable. To document a correction, enter distinct HTTPS links for the original post and the correction. These links and the excerpt stay in the workspace and do not enter reply suggestions or draft text.

## ANRVS-035 · Weekly report

Open **Analytics → Weekly report**. The default is the last complete Monday–Sunday in IST. Pick any day to select its week, from Monday 00:00 up to but excluding the next Monday. The current week ends at report time. **Reset filters** restores the default week, all stations and all projects. This view reads saved data locally. It needs no new database setup, social permissions or scheduler.

- **Coverage** shows the available dates and last sync times. The saved data can include up to 100 analytics posts, 25 feed posts and 50 recent top-level comments per feed post. Missing, failed, partial and older snapshots can leave gaps. A dash means unavailable. A recorded zero stays zero.
- **Public response** ranks topics by available lifetime reactions, comments and shares on Facebook posts published during the selected week. The snapshots do not say when those interactions happened. A post tagged to three stations appears under each and counts once overall. Views and unique viewers stay per post because audiences can overlap.
- **Replies** show the current status of saved comments created that week, including those on older posts. Own and ignored comments are excluded. Pending over 24 hours uses report time. A team reply takes precedence over a Page detection. The median and sample size use only direct Hub sends with a confirmed receipt and valid elapsed time. A manual link or Page detection provides no reliable send time.
- **Railway evidence** uses station history through the reporting day. Open follow-ups due in the selected period may also be overdue. Overdue includes earlier open dates. Railway responses require an explicit claim and independent source review. Checked official updates require a linked shared Hub post with the same station and source as a reviewed record. Corrections require two distinct links. Resolved issues require a proof link. Review and link events use the first recorded date for that evidence, once per record per category in the week. Public engagement cannot establish railway action.
- **Filters and export** use the same selection. Posts use current Analytics labels and comments use Inbox attribution. A project filter selects labelled posts, their comments and the project record itself. No association to other issues is inferred. The UTF-8 CSV includes coverage and selected totals and details. Missing cells stay blank and possible spreadsheet formulas are escaped. Notes, raw post and comment text, source excerpts, links, author IDs and credentials are excluded.

## ANRVS-036 · Comment approvals, preview and report checks

Use `.\START.cmd --preview` on a working 035 installation after closing the regular app and its scheduler. This patch requires no new schema or packages. Preview still saves edits to the local database.

- **Comments** keeps local admin controls for **Hide as mine** and **Restore comment**. Hiding pauses linked unsent replies and withdraws ordinary approvals. A new Page or linked-profile match during sync also pauses the reply. The draft text stays intact. Restoring a manually hidden comment clears its old reply check and requires fresh review before sending. Shared replies stay shared and an uncertain delivery stays blocked. Existing hidden comments are checked again when that post next syncs in regular mode.
- **Local preview** uses cached Facebook data. Live Facebook setup, sync, delivery and scheduling controls stay off. A separate scheduler running elsewhere is unaffected.
- **Analytics → Weekly report** shows a dash and exports blank values if no thread covers the week, including when the 50-comment limit leaves only newer comments. Check coverage warnings before interpreting totals.
- **Team → Retention preview** also checks general image references in station proof and item text using filenames and image IDs. This estimate never deletes files.
- **Offline restore** compares row counts for installed Instagram and X connections, reply assistance usage, Tracker links and batches, and station proof. New backups use a version 2 manifest. Legacy backups verify the original counts and display a notice about the narrower comparison.

## ANRVS-038 Local baseline

This documentation review uses the ANRVS-036 source at `223322d`. ANRVS-037 was an offline restore drill with no code commit. See [BLUEPRINT.md](BLUEPRINT.md) for the original tickets, current features and open work. No application, schema, dependency or setup changes are required for 038.

| Check | Expected behavior on 036 | Where to verify |
| --- | --- | --- |
| Preview | Live Facebook controls are off, the API rejects live actions and this launcher starts no scheduler. Local edits still save. | `scripts/local.mjs`, `app/api/hub/route.ts`, Social accounts and Comments |
| Own comments | Hide as mine removes the comment from the team inbox and pauses its unsent reply. Text survives. Restore leaves an ordinary approval withdrawn. Unconfirmed delivery stays locked. Checked by me is private. | `lib/facebook.ts`, `tests/workflow.test.mjs` |
| Weekly report | A week with no available comment coverage shows a dash and exports blank cells, even when a capped thread contains only newer comments. A measured zero stays zero. | `lib/weekly.ts`, `tests/weekly.test.mjs` |
| Backup | A new manifest has version 2 and compares counts for the installed optional tables. Version 1 has narrower coverage. | `scripts/backup.mjs`, `tests/backup.test.mjs` |

Use disposable data for checks that change records. Regular startup may run previously authorized schedules. Preview does not stop any other running worker.

## ANRVS-039 Today on Overview

Open **Overview → Today**. The date rolls over at midnight in India. The board uses the current workspace plus saved Facebook inbox and analytics snapshots. It does not mark comments as read, sync with a provider, send a reply or schedule a post. Use **Refresh** to reload the workspace. The header reports saved thread coverage. Missing or limited snapshots can exclude work. No schema or dependency changes are required.

1. **Sensitive comments & corrections** shows flagged comments without quoting them. Own, hidden and ignored comments are excluded. Select **Comment** to focus the matching Page, post and comment in the existing inbox. **Use normal order** clears that selection. A linked correction is a record for reference, not an assertion that the correction is still pending.
2. **Follow-ups & railway responses** lists overdue and due-today reminders from open records, oldest due first, plus open railway response claims. Check the source when the review is incomplete. **Record** opens the selected station topic. The latest revision of a topic counts once. A linked correction takes priority and keeps any due and response information in the first list.
3. **Oldest reviews** orders items in review by their saved update time. Paused replies and replies without a visible saved comment are omitted. Open the item to see the usual review options. Existing role and author restrictions apply.
4. **Station question** ranks stations by the fewest shared posts visible in the last 28 IST dates, then by today's plans, open work and last coverage. Saved Facebook posts use publication dates and station labels. Other shared Hub items use their last update as an estimate. A post linked in both places is counted once per station. **Next station** cycles through eligible questions. **Use idea** opens an editable Hindi draft for writers. Viewers can inspect the board without creating a draft.

The question check uses station keys, normalized wording and topic rules. Open posts on the same topic block another suggestion. A match on today or the six preceding IST dates is skipped unless an open station record matching the question title has a newer, independently reviewed document. Surveys, petitions and field reports cannot lift this restriction. Use **View evidence** to inspect the record. Title and topic matching are conservative heuristics. Always check the source and public wording before sharing.

## ANRVS-040 to 042 · Campaigns, review assignments and Hindi templates

Stop the local app and workers. With the owner's approval run `node scripts/local.mjs --stop` and
`node scripts/local.mjs --backup-check`. Only after the offline restore passes, run
`node scripts/local.mjs --setup-only` once, then `START.cmd --preview`. Preview saves local edits.
The previous schema still supports the existing screens. Setup enables the new controls.
Backup comparisons include each installed campaign link table and reply templates.

- Calendar → New or Edit campaign. Select stations and records. A record includes its station.
  Records follow their topic across revisions. A link is not proof of any claim.
  The existing campaign dates, planned posts and calendar assignees remain independent.
- Comments → Campaigns. Admins and reviewers can link or unlink a visible comment locally.
  Only Page, post, comment and campaign IDs are stored in the link. The campaign filter
  applies to the saved inbox. Hidden and ignored comments do not show links.
- Review queue → open an item → Save reviewer. Admins and reviewers can assign a different
  active reviewer or admin from the writer, reassign or clear. My reviews shows your queue.
  Unassigned work follows the original review rules. Assignment ends when review ends.
- Replies → Hindi reply templates. Admins and reviewers maintain templates by topic.
  Writers choose one in a single reply, check it against the original post and confirm
  replacement of existing text. The picker never submits, publishes or fills a batch.

## ANRVS-043 and 045 · Source reviews and media pages

After the usual offline backup check, run local setup once and use preview. Old data
stays unlinked until a team member explicitly identifies a revision.

- Choose **Station record** on a post or reply. Station record drafts and record-based
  reply suggestions carry the topic and revision. Review the public link before saving.
  On older shared items, an admin or reviewer can confirm the historical revision once.
- **Review queue → Source changes** compares shared work with the latest active revision.
  It does not modify publications, cancel schedules or make a new delivery. Check scheduled
  or previously approved work separately. Return outdated pending drafts for revision.
- Review the new document independently in Stations. The team can record no correction or
  prepare a separate post. Its author must review and edit the wording. A second member
  approves as usual. Record the public correction link via **Record shared link** only
  after sharing. The original shows the linked correction and its status.
- The gallery and picker fetch 12 matching images per request. Search covers the whole
  library. The initial workspace retains recent images, saved attachments and any requested
  draft images. Totals and station protection use the complete library. Reports and CSV
  still use all selected data. Items, record history and referenced images are not paged.

## ANRVS-046 local preview on narrow screens

Stop the previous app with Ctrl+C, then run `.\START.cmd --preview`. The idle Next.js
indicator stays hidden in preview so the **Use idea** button remains accessible.
Normal development keeps its default indicator. Local edits still save.

At 393 px width, open Overview and use **Use idea**. Check the Hindi text, then close
the draft without saving. In Media library, a single match shows **1–1 of 1** with
both paging buttons disabled. Under Analytics, export the weekly CSV. A route across
several stations counts once. Pending counts cover saved inbox comments only.

See [the team access plan](BLUEPRINT.md#local-release-and-optional-team-access) for
050–052. The local tests do not enable hosting, live reads or automated delivery.

## Batch 1 · Railway records and Tracker column matching

- **Overview → Railway records** shows due and overdue reminders, the following seven
  IST dates, sources waiting for independent review and records originally imported
  from Tracker. The station filter affects this panel only. Groups can overlap.
  Search an expanded list by station, title or external ID and open the station record.
  Later edits keep the Tracker link. Archived imports are excluded.
- An admin can choose **Import CSV** here or under **Stations**. Download **CSV template**
  for the seven standard headings. **Try sample** shows a read-only example.
- Choose a UTF-8 comma-separated export with one row per record, 5–64 distinct headings,
  at most 100 data rows and 24 KiB. Review the suggested columns. Match a stable
  external ID, station code, record type (Issue, Demand or Project), title and
  time-zone-qualified ISO update time. For each missing document date or source
  URL explicitly select **Leave blank**. This clears that imported value on corrections.
  Use YYYY-MM-DD dates. Keep leading zeros in the original file.
- Extra columns stay in the browser. Remove personal details from mapped fields.
  Preview sends just the canonical seven-column CSV to the existing Hub validator.
  Changing a mapping resets the preview. Search and filter by status before selecting.
  Show all selected rows before confirming. Review changed records individually.
  Recent import batches retain the existing rollback controls.
- This is file-based exchange. There is no live Django connection or automatic posting.
  Confirm the actual Tracker field meanings with an anonymised export before first use.
  Weekly Analytics exports are a different format. No new schema or dependencies.
