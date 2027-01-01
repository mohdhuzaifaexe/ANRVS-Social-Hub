# ANRVS Social Hub • Product and engineering plan

**Decision** — One full-stack Next.js application for the Samiti. Keep the dashboard in English. Offer Hindi and Hinglish content, with English variants on request. Start each morning by deciding which railway issue deserves a follow-up, which comment needs an answer and what evidence the team can share.

## Local release and optional team access

The local release includes campaign links, reviewer assignments, reusable Hindi replies,
source revision reviews, correction drafts and server-side media pages. Railway Tracker
column matching is available in Batch 1. Verification against a real export (044)
still needs an anonymised sample.

### 050 / Hosted rehearsal configuration

Keep the Windows instance on loopback. Before provisioning, record the owner, number
of members, monthly spending cap, permitted data location, retention period, acceptable
downtime and maximum data loss. Assign a backup custodian and test a separate restore
with the matching keys stored separately. Plan HTTPS, private PostgreSQL, authenticated
media access and server-only secrets. Keep local setup, recovery files and backup
commands off the web interface. The [hosted rehearsal](HOSTING.md) targets a Vercel-provided domain and a fresh Neon workspace. Gemini suggestions require a separate opt-in. Opt-in content transfer and separate read-only social access are documented in [CLOUD.md](CLOUD.md).

### 051 / Rehearsal on an isolated copy

Use an empty disposable database, synthetic accounts and media, a separate port and
a production build. Disable real platform access and workers. Run the integration
suite with the test credentials from this copy only. Verify all four roles, expiry,
invite revocation, recovery, throttling, approval history and denied media downloads
after suspension. Check that reactivation requires a fresh login. Verify an offline
restore before considering a pilot. Repeat these checks in any future hosted environment.

### 052 / Pilot and rollback plan, pending approval

Keep Windows as the only live writer. Start a pilot only after separate approval, with
sample data and access limited to reading and review. Keep publishing disabled. Record
who may switch the writer, who owns the scheduler and which instance is active.
Pause all workers before switching. Reconcile scheduled and Unconfirmed deliveries
against receipts manually. Never replay a pending job automatically during recovery.

If access checks fail or data diverges, stop writes and workers, retain private logs,
and compare the last verified build with its matching backup on a separate copy.
Account for newer edits before restoring anything. Verify roles, media, counts and
delivery state, then resume one writer only. Publishing needs a separate decision.

## Historical baseline through ANRVS-039

The original pilot supported manual sharing. The local application at `223322d` also supports Facebook Page reads, approved replies and posts, and explicitly confirmed schedules. A calendar plan alone cannot publish. Regular startup can run the scheduler for previously confirmed posts. Use `.\START.cmd --preview` for local review. It keeps Facebook requests and the local scheduler off, but database edits still persist and other workers are unaffected.

The Next.js App Router serves the dashboard. The Node.js handler at `app/api/hub/route.ts` checks access and validates input with Zod. PostgreSQL stores the shared workspace, media, station history and delivery records. Review changes use revision checks. Admin, Reviewer, Creator and Viewer share one organization. Authors cannot approve their own work. The separate Railway Tracker exchanges data by CSV.

### Original tickets compared with the current implementation

| Ticket | Available locally | Remaining work or limit |
| --- | --- | --- |
| HUB-01 | The station directory uses stable keys. Calendar plans can reference a campaign and an assignee through `post_plans`. Overview has four [Today queues](README.md#anrvs-039-today-on-overview). | Link campaigns to multiple stations, station topics and comments (040). A plan assignee is separate from a designated reviewer (041). |
| HUB-02 | Station revisions can record an issuer, page, excerpt, claim type and independent review. | A checked document only supports its specific claim. Review older answers when new evidence arrives (043). |
| HUB-03 | Issues support an owner, dated reminders, status history, correction links and resolution proof. | A closed issue without a proof link is excluded from the weekly count of resolutions with proof. |
| HUB-04 | Comments support assignment, private author checks, team moderation, contact masking, repeat warnings and Hindi suggestions. | Escalation and reusable team templates remain separate work (042). A missing author ID leaves identity unknown. |
| HUB-05 | Calendar plans, platform drafts, image crops, usage checks and approval history are available. | Instagram and X have optional read-only connections. Sharing on these platforms is manual. Demo results do not establish live access. |
| HUB-06 | Local session controls, offline restore checks, retention estimates and client-side paging exist. | Server-side paging (045), release checks (046) and any decision about hosted access are separate. A retention preview never deletes data. |

The four checks for the 036 baseline are in [README](README.md#anrvs-038-local-baseline). The 037 restore drill did not change application code.

## Today queues and proposed campaign links

**Today** uses four queues in priority order. Named reviewer assignment and cross-record campaign links remain planned.

1. Potential corrections and sensitive comments for a person to handle.
2. Dated railway responses and overdue follow-ups requiring a source check.
3. Drafts waiting for review, oldest first.
4. A rotating public question for a station without recent coverage. Avoid repeats of the same topic for seven days unless there is new evidence. Show why a topic was chosen.

Initial topic list for editorial planning only

| Station | Campaign or question | Useful evidence to request |
| --- | --- | --- |
| Tanda | Passenger services to Akbarpur | Dated railway response and passenger time preferences |
| Akbarpur Junction | Seating, shelters and coach information | Platform number, time and a recent photo |
| Malipur | Drinking water and ticket access | An observation date and location |
| Surapur | Access to passenger services | Travel distance and public feedback |
| Katehari | Connectivity and project questions | Survey record or official reply |
| Jafarganj | Passenger amenities | Specific improvement requests |

Keep Tanda–Basti and Tanda–Akbarpur–Katehari as separate campaigns. Allow a campaign to cover multiple stations. Keep the service restoration demand separate from freight infrastructure work. These examples make no claim about the current status of a project.

**Planned workflow** — Someone asks when trains will start at Tanda. Link the comment to the passenger service campaign. Present the latest reviewed document with its date. If it discusses only a survey, propose a reply explaining what a survey means and leave the service date unspecified. Assign a follow-up to a named member. When a new notice arrives, flag the old reply for review.

**Evidence model** — Store claim type separately from verification status. A petition, field report, survey, sanctioned project, tender, work order and operating notice answer different questions. Show document date and verification date separately. A human should review conflicts, missing dates and obsolete sources. Keep corrections linked to the original posts.

## Platform controls and future options

Facebook works with one authorized Page. Instagram and X reads are optional and disabled by default. Live account verification requires a separate decision for each platform. The following table describes editorial goals, including safeguards to evaluate before enabling more automation.

| Task | Default behavior | Control |
| --- | --- | --- |
| Comment intake | Deduplicate by provider, account and external ID, then classify | Flag sensitive data and harassment for a moderator |
| Public questions | Suggest a short Hindi reply with evidence or a request for clarification | Human review before sending |
| Scheduled posts | Only send an approved revision on a channel explicitly enabled by admin | Recheck approval and permissions when due, support pause and cancel |
| Railway announcements | Require a dated source, reviewer and exact confirmed claim | No automatic answers on new train dates, approvals, accusations or emergencies |
| AI reply bots | Disabled | Check each platform policy and obtain required approvals before considering activation |
| Analytics | Import available per-platform metrics and show last sync | Missing metrics remain unknown. Never add overlapping audiences as unique people |

**Delivery today** — The local Facebook worker in `scripts/scheduler.mjs` uses stored approvals and delivery state. Unconfirmed sends require reconciliation. Webhooks, hosted job handlers and private object storage are future options, outside this local baseline.

**Hindi replies** — Templates work without a model. Optional local model assistance has usage limits and requires separate configuration and evaluation. Suggested text goes into a draft for human review. The assistant cannot publish.

**Railway Tracker** — Stations supports CSV preview, duplicate and conflict checks, selected imports, revision history and eligible batch rollback. Compare the accepted columns with a sanitized real export before relying on the format (044). Imported references start unchecked.

## Weekly reporting in Analytics

Choose a week, station and project. The default is the last complete Monday to Sunday in IST. Post counts are lifetime metrics for posts published in that week. Reply status reflects the current saved inbox for comments received in the week. Only confirmed direct Hub sends contribute to the reply-time median. Coverage warnings explain gaps. A multi-station post counts once overall.

The evidence section separates reminders, checked official updates, corrections, railway responses and resolved issues with proof. Public engagement cannot establish railway action.

## Policy references for implementation

- [X automation rules](https://help.x.com/en/rules-and-policies/x-automation) require prior explicit written approval for AI-powered automated reply bots. The X editor prepares text for manual sharing.
- [Instagram comment management](https://developers.facebook.com/docs/business-sdk/common-scenarios/instagram-management) and [webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram) describe integration options. Verify the selected login flow and permissions during implementation.
