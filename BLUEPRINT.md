# ANRVS Social Hub • Product and engineering plan

**Decision** — One full-stack Next.js application for the Samiti. Keep the dashboard in English. Offer Hindi and Hinglish content, with English variants on request. Start each morning by deciding which railway issue deserves a follow-up, which comment needs an answer and what evidence the team can share.

## What the pilot does today

The overview suggests a station with no posts first, then the station with the oldest last post edit. Replies do not affect this rotation. Members can pick a different station, draft a post for one channel, paste a comment for a Hindi template, review content with another person and record a manually shared link. Counts reflect stored work. All four roles share one organization.

The Next.js App Router serves the interface and a Node.js Route Handler at /api/hub. GET reads the workspace. POST handles login, join, logout, invite, create, edit, submit, return, approve and shared. Zod validates inputs. PostgreSQL via pg stores members, sessions, invites, items and events. Review actions lock the row and check its revision inside a transaction. Activity is saved with the change. There is no Django process or social API access in this pilot.

## Next release • Station and campaign management

Add a **Today** view with four queues, ordered by urgency.

1. Potential corrections and sensitive comments for a person to handle.
2. Dated railway responses and overdue follow-ups requiring a source check.
3. Drafts waiting on an assigned reviewer, oldest first.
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

**Example** — Someone asks when trains will start at Tanda. Link the comment to the passenger service campaign. Present the latest reviewed document with its date. If it discusses only a survey, propose a reply explaining what a survey means and leave the service date unspecified. Assign a follow-up to a named member. When a new notice arrives, flag the old reply for review.

### Implementation tickets in order

| Ticket | Work | Acceptance check |
| --- | --- | --- |
| HUB-01 | Add versioned migrations, stations, campaigns, campaign_stations and a nullable campaign ID on items | Backfill six station names with no lost drafts. Confirm one multi-station issue appears once in Today |
| HUB-02 | Add evidence records with issuer, URL, document date, page, exact excerpt, reviewer and checked date | A media story or field observation cannot count as an official order. A survey cannot imply sanction, construction or service launch |
| HUB-03 | Add issue owner, due date, status history, reminder and resolution evidence | Overdue follow-ups appear first in IST. A resolution retains the complaint and supporting record |
| HUB-04 | Add comment assignments, privacy masking, duplicate detection, escalation and saved reply templates | Two members cannot claim the same unassigned comment simultaneously. Hide phone numbers and PNRs before storage or AI use |
| HUB-05 | Add a calendar, channel variants, media permissions, preview and edit history | One brief yields three independently approved variants. Changes invalidate the affected approval. A calendar entry alone sends nothing |
| HUB-06 | Prepare hosted team access | Validate sign-in throttling, access removal, password recovery, invite revocation, cookie settings, backup restoration, data retention and pagination before remote use |

**Evidence model** — Store claim type separately from verification status. A petition, field report, survey, sanctioned project, tender, work order and operating notice answer different questions. Show document date and verification date separately. A human should review conflicts, missing dates and obsolete sources. Keep corrections linked to the original posts.

## Platform integration and selective automation

Begin with one authorized Facebook Page. Add Instagram and X independently. Use an account capability table to enable only granted actions by account. Start by importing permitted comments in a test environment. Add publishing after the team verifies the account identity, scopes, revocation and error handling. Keep the existing manual workflow if access is unavailable.

| Task | Default behavior | Control |
| --- | --- | --- |
| Comment intake | Deduplicate by provider, account and external ID, then classify | Flag sensitive data and harassment for a moderator |
| Public questions | Suggest a short Hindi reply with evidence or a request for clarification | Human review before sending |
| Scheduled posts | Only send an approved revision on a channel explicitly enabled by admin | Recheck approval and permissions when due, support pause and cancel |
| Railway announcements | Require a dated source, reviewer and exact confirmed claim | No automatic answers on new train dates, approvals, accusations or emergencies |
| AI reply bots | Disabled | Check each platform policy and obtain required approvals before considering activation |
| Analytics | Import available per-platform metrics and show last sync | Missing metrics remain unknown. Never add overlapping audiences as unique people |

**Technical choices** — Keep server logic in Next.js route handlers and TypeScript modules. Use signed webhook verification and a unique event ID before processing. Encrypt social tokens separately from ordinary database access. Use private S3-compatible storage and short-lived links for documents and media. Use a scheduled authenticated call to a bounded Next.js job handler backed by a PostgreSQL jobs table. Claim jobs atomically, use a per-account revision key, record platform receipts and reconcile uncertain sends before retrying.

**AI plan** — Begin with a server-side provider adapter and a strict monthly cost limit. Send only redacted text and reviewer-approved evidence. Treat public comments as untrusted text. Return a suggested reply, references, unanswered questions and escalation reason. The model cannot call publishing tools. Compare the suggestions against the existing templates using a small reviewed set of Hindi and Hinglish questions before launch.

**Railway tracker** — Later add a read-only CSV or API import from the ANRVS tracker. Match station, external issue ID, date and source URL. Preview possible duplicates and corrections, require confirmation, and retain provenance. Keep operational credentials separate.

## Measures of success

Track unanswered comments over 24 hours, median time to first reviewed reply, follow-ups overdue, official updates with evidence, corrections and issues resolved with proof. Show a weekly report per station. Keep social reach separate from outcomes such as a railway response or a verified improvement.

## Policy references for implementation

- [X automation rules](https://help.x.com/en/rules-and-policies/x-automation) require prior explicit written approval for AI-powered automated reply bots. The pilot only prepares text for a human.
- [Instagram comment management](https://developers.facebook.com/docs/business-sdk/common-scenarios/instagram-management) and [webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram) describe integration options. Verify the selected login flow and permissions during implementation.
