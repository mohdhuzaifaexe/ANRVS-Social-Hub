CREATE TABLE IF NOT EXISTS members (
 id serial PRIMARY KEY, name text UNIQUE NOT NULL,
 role text NOT NULL CHECK (role IN ('Admin','Reviewer','Creator','Viewer')),
 secret text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 token text PRIMARY KEY, member int NOT NULL REFERENCES members ON DELETE CASCADE,
 expires timestamptz NOT NULL DEFAULT now() + interval '12 hours'
);
CREATE TABLE IF NOT EXISTS invites (
 token text PRIMARY KEY, role text NOT NULL CHECK (role IN ('Reviewer','Creator','Viewer')),
 issuer int REFERENCES members, expires timestamptz NOT NULL DEFAULT now()+interval '24 hours'
);
CREATE TABLE IF NOT EXISTS items (
 id serial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('Post','Reply')),
 station text NOT NULL, platform text NOT NULL, title text NOT NULL,
 incoming text NOT NULL DEFAULT '', body text NOT NULL, category text NOT NULL,
 source text NOT NULL DEFAULT '', author int NOT NULL REFERENCES members,
 state text NOT NULL DEFAULT 'Draft' CHECK(state IN ('Draft','In review','Changes','Approved','Shared')),
 note text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 1,
 permalink text NOT NULL DEFAULT '', updated timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS events (
 id serial PRIMARY KEY, actor int NOT NULL REFERENCES members,
 item int REFERENCES items, action text NOT NULL, happened timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_updated ON items(updated DESC);

-- ANRVS-004A. Safe to run again on existing and new installations.
ALTER TABLE members ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE members ADD COLUMN IF NOT EXISTS access_version integer NOT NULL DEFAULT 1;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_login timestamptz;
CREATE INDEX IF NOT EXISTS sessions_by_member ON sessions(member, expires);

-- ANRVS-004B. Keep the issued invite tokens private, even from the admin list.
ALTER TABLE invites ADD COLUMN IF NOT EXISTS invite_id integer GENERATED ALWAYS AS IDENTITY;
CREATE UNIQUE INDEX IF NOT EXISTS invites_by_id ON invites(invite_id);
ALTER TABLE members ADD COLUMN IF NOT EXISTS recovery_hash text;
CREATE TABLE IF NOT EXISTS auth_limits (
 bucket text PRIMARY KEY,
 failures integer NOT NULL DEFAULT 0,
 until_time timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_limits_expiry ON auth_limits(until_time);

-- ANRVS-006. Preserve the original items.station values as permanent keys.
CREATE TABLE IF NOT EXISTS stations (
 station text PRIMARY KEY, position integer GENERATED ALWAYS AS IDENTITY,
 name text NOT NULL, hindi text NOT NULL, code text NOT NULL UNIQUE,
 revision integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS station_name_unique ON stations(lower(name));
INSERT INTO stations(station, name, hindi, code)
SELECT seed.station, seed.name, seed.hindi, seed.code FROM (VALUES
 (1,'Tanda','Tanda','टांडा','TD'),
 (2,'Akbarpur Junction','Akbarpur Junction','अकबरपुर जंक्शन','ABP'),
 (3,'Malipur','Malipur','मालीपुर','MLPR'),
 (4,'Surapur','Surapur','सूरापुर','SU'),
 (5,'Katehari','Katehari','कटेहरी','KTHE'),
 (6,'Jafarganj','Jafarganj','जाफरगंज','JFG')
) AS seed(ordinal, station, name, hindi, code)
WHERE NOT EXISTS (SELECT 1 FROM stations s WHERE s.station=seed.station)
ORDER BY seed.ordinal
ON CONFLICT (station) DO NOTHING;

DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='items'::regclass AND conname='items_station_fk') THEN
   ALTER TABLE items ADD CONSTRAINT items_station_fk FOREIGN KEY(station) REFERENCES stations(station);
 END IF;
END $$;

-- Each saved update keeps its own source and actor. The unique key prevents
-- competing edits from both succeeding at the same revision.
CREATE TABLE IF NOT EXISTS station_log (
 topic text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 station text NOT NULL REFERENCES stations, author integer NOT NULL REFERENCES members,
 actor integer NOT NULL REFERENCES members, updated timestamptz NOT NULL DEFAULT now(),
 kind text NOT NULL CHECK(kind IN ('Issue','Demand','Project')),
 title text NOT NULL, status text NOT NULL, notes text NOT NULL,
 evidence text NOT NULL CHECK(evidence IN ('None','RTI reply','Official notice')),
 reference text NOT NULL, source text NOT NULL, document_date date,
 PRIMARY KEY(topic, revision)
);
CREATE INDEX IF NOT EXISTS station_log_by_station ON station_log(station, updated DESC);

-- ANRVS-007. Planning never changes the post's approval state.
CREATE TABLE IF NOT EXISTS campaigns (
 id serial PRIMARY KEY, name text NOT NULL, goal text NOT NULL DEFAULT '',
 starts date NOT NULL, ends date NOT NULL CHECK(ends >= starts),
 revision integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_name_unique ON campaigns(lower(name));
CREATE TABLE IF NOT EXISTS post_plans (
 item integer PRIMARY KEY REFERENCES items,
 campaign integer REFERENCES campaigns,
 assignee integer NOT NULL REFERENCES members,
 due timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS post_plans_campaign ON post_plans(campaign, due);

-- ANRVS-008. Image data stays in the private project DB. No public uploads folder.
CREATE TABLE IF NOT EXISTS media (
 id serial PRIMARY KEY,
 station text REFERENCES stations(station),
 uploader integer NOT NULL REFERENCES members,
 filename text NOT NULL, caption text NOT NULL, alt text NOT NULL,
 format text NOT NULL CHECK(format IN ('jpeg','png','webp')),
 width integer NOT NULL, height integer NOT NULL, bytes integer NOT NULL,
 uploaded timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1,
 original_hash text NOT NULL UNIQUE, image_hash text NOT NULL UNIQUE,
 image bytea NOT NULL, thumbnail bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS item_media (
 item integer NOT NULL REFERENCES items,
 media_id integer NOT NULL REFERENCES media,
 position smallint NOT NULL CHECK(position BETWEEN 1 AND 4),
 PRIMARY KEY(item,position), UNIQUE(item,media_id)
);
CREATE INDEX IF NOT EXISTS item_media_by_image ON item_media(media_id);

-- ANRVS-009. The first post in a set points to itself. Standalone posts stay independent.
ALTER TABLE items ADD COLUMN IF NOT EXISTS version_group integer REFERENCES items(id);
CREATE UNIQUE INDEX IF NOT EXISTS items_group_platform ON items(version_group,platform)
 WHERE version_group IS NOT NULL;

-- ANRVS-011. Single Page pilot. Keep a revision even after disconnect.
CREATE TABLE IF NOT EXISTS facebook_connection (
 slot integer PRIMARY KEY CHECK (slot=1),
 page_id text, name text, secret bytea,
 status text NOT NULL DEFAULT 'Disconnected'
   CHECK (status IN ('Disconnected','Verified','Reconnect','Check failed')),
 verified timestamptz, checked timestamptz,
 revision integer NOT NULL DEFAULT 1,
 CHECK ((status='Disconnected' AND page_id IS NULL AND secret IS NULL AND name IS NULL)
   OR (status<>'Disconnected' AND page_id IS NOT NULL AND secret IS NOT NULL AND name IS NOT NULL))
);
INSERT INTO facebook_connection(slot) VALUES(1) ON CONFLICT DO NOTHING;

-- ANRVS-012. A bounded snapshot belongs to the single connected Page.
ALTER TABLE facebook_connection
 ADD COLUMN IF NOT EXISTS feed jsonb NOT NULL DEFAULT '[]'::jsonb,
 ADD COLUMN IF NOT EXISTS synced timestamptz,
 ADD COLUMN IF NOT EXISTS sync_notice text;

-- ANRVS-013. Replace a post's comment snapshot on demand. Replies outlive the cache.
ALTER TABLE facebook_connection
 ADD COLUMN IF NOT EXISTS comment_threads jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE items ADD COLUMN IF NOT EXISTS facebook_comment text;
CREATE UNIQUE INDEX IF NOT EXISTS items_facebook_comment ON items(facebook_comment)
 WHERE facebook_comment IS NOT NULL;

-- ANRVS-014. A durable send attempt survives a crash or connection reset.
ALTER TABLE items
 ADD COLUMN IF NOT EXISTS facebook_delivery text
   CHECK (facebook_delivery IN ('Unconfirmed','Rejected','Sent')),
 ADD COLUMN IF NOT EXISTS facebook_reply_id text;

-- ANRVS-015. Existing connections retain read and reply access.
ALTER TABLE facebook_connection ADD COLUMN IF NOT EXISTS post_grant boolean;
ALTER TABLE items ADD COLUMN IF NOT EXISTS facebook_post_id text;

-- ANRVS-016. Local analytics are independent of the feed and inbox.
ALTER TABLE facebook_connection
 ADD COLUMN IF NOT EXISTS insights_grant boolean,
 ADD COLUMN IF NOT EXISTS analytics jsonb;

-- ANRVS-019. Calendar reminders alone never authorize a public write.
CREATE TABLE IF NOT EXISTS facebook_schedules (
 id serial PRIMARY KEY, item int NOT NULL REFERENCES items,
 actor int NOT NULL REFERENCES members, page_id text NOT NULL,
 revision int NOT NULL, due timestamptz NOT NULL,
 signature text NOT NULL, images integer[] NOT NULL,
 status text NOT NULL CHECK(status IN ('Scheduled','Cancelled','Failed','Unconfirmed','Published','Recorded')),
 note text NOT NULL DEFAULT '', updated timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_facebook_schedule ON facebook_schedules(item) WHERE status='Scheduled';
CREATE INDEX IF NOT EXISTS facebook_due ON facebook_schedules(due,id) WHERE status='Scheduled';
CREATE INDEX IF NOT EXISTS facebook_schedule_history ON facebook_schedules(item,id DESC);

-- ANRVS-020. Monotone import batches and a private read position per teammate.
-- No additional copy of Facebook messages or authors is retained.
ALTER TABLE facebook_connection ADD COLUMN IF NOT EXISTS inbox_seq integer NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN IF NOT EXISTS facebook_seen integer NOT NULL DEFAULT 0;

-- Optional local comparison key for one verified Page manager. No user token.
ALTER TABLE facebook_connection
 ADD COLUMN IF NOT EXISTS profile_match text,
 ADD COLUMN IF NOT EXISTS profile_version integer NOT NULL DEFAULT 0;

-- ANRVS-026. Personal checks follow the lifetime of the cached Facebook comments.
-- No Facebook author identifiers, names, tokens or copies of comment text.
CREATE TABLE IF NOT EXISTS facebook_author_reviews (
  page_id text NOT NULL,
  post_id text NOT NULL,
  comment_id text NOT NULL,
  member int NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  checked boolean NOT NULL,
  history jsonb NOT NULL CHECK (jsonb_typeof(history)='array' AND jsonb_array_length(history) BETWEEN 1 AND 10),
  PRIMARY KEY (page_id,post_id,comment_id,member)
);
CREATE INDEX IF NOT EXISTS facebook_author_reviews_member ON facebook_author_reviews(member,page_id);

-- ANRVS-027. Both fields belong to a revision. Old records remain unchecked.
ALTER TABLE station_log
  ADD COLUMN IF NOT EXISTS follow_up date,
  ADD COLUMN IF NOT EXISTS source_checked boolean NOT NULL DEFAULT false;

-- ANRVS-028. Team decisions survive feed rotation. No message or visitor data.
CREATE TABLE IF NOT EXISTS facebook_moderation (
  page_id text NOT NULL, post_id text NOT NULL, comment_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  actor integer NOT NULL REFERENCES members(id),
  action text NOT NULL CHECK (action IN ('Ignore','Restore','Allow','Changed')),
  reason text NOT NULL,
  happened timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(page_id,post_id,comment_id,version)
);
ALTER TABLE items ADD COLUMN IF NOT EXISTS comment_blocked boolean NOT NULL DEFAULT false;

-- ANRVS-029. An attachment belongs to one version. Library pixels never change.
ALTER TABLE media
  ADD COLUMN IF NOT EXISTS crop_of integer REFERENCES media(id),
  ADD COLUMN IF NOT EXISTS crop_rect jsonb;
CREATE INDEX IF NOT EXISTS media_crop_parent ON media(crop_of) WHERE crop_of IS NOT NULL;
ALTER TABLE item_media
  ADD COLUMN IF NOT EXISTS version_alt text,
  ADD COLUMN IF NOT EXISTS rights text NOT NULL DEFAULT 'Pending'
    CHECK (rights IN ('Pending','Team owned','Permission granted','Credit required')),
  ADD COLUMN IF NOT EXISTS credit text NOT NULL DEFAULT '';

-- ANRVS-031. Separate, optional, read-only Instagram integration.
CREATE TABLE IF NOT EXISTS instagram_connection (
  slot integer PRIMARY KEY CHECK(slot=1),
  revision integer NOT NULL DEFAULT 1,
  snapshot jsonb,
  secret bytea,
  CHECK ((snapshot IS NULL) = (secret IS NULL))
);
INSERT INTO instagram_connection(slot) VALUES (1) ON CONFLICT DO NOTHING;

-- ANRVS-032. X never shares credentials, snapshots or delivery jobs with other platforms.
CREATE TABLE IF NOT EXISTS x_connection (
  slot integer PRIMARY KEY CHECK(slot=1),
  revision integer NOT NULL DEFAULT 1,
  pending jsonb, snapshot jsonb, secret bytea,
  CHECK ((snapshot IS NULL) = (secret IS NULL)),
  CHECK (pending IS NULL OR snapshot IS NULL)
);
INSERT INTO x_connection(slot) VALUES (1) ON CONFLICT DO NOTHING;

-- ANRVS-033. One aggregate per IST month. No prompts, actors or model responses.
CREATE TABLE IF NOT EXISTS reply_assist_usage (
  month text PRIMARY KEY CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  calls integer NOT NULL CHECK (calls > 0),
  reserved_paise integer NOT NULL CHECK (reserved_paise > 0)
);

-- ANRVS-034. Imported references never establish a document type or approval.
ALTER TABLE station_log ADD COLUMN IF NOT EXISTS tracker jsonb;
CREATE TABLE IF NOT EXISTS tracker_links (
  source_system text NOT NULL, external_id text NOT NULL,
  topic text NOT NULL UNIQUE, payload jsonb NOT NULL, active boolean NOT NULL,
  PRIMARY KEY (source_system, external_id)
);
CREATE TABLE IF NOT EXISTS tracker_batches (
  id uuid PRIMARY KEY, actor integer NOT NULL REFERENCES members,
  created_at timestamptz NOT NULL DEFAULT now(), entries jsonb NOT NULL,
  rolled_back_at timestamptz, rolled_back_by integer REFERENCES members
);

-- ANRVS-034A. Existing revisions have no inferred owner, proof or review.
CREATE TABLE IF NOT EXISTS station_proof (
  topic text NOT NULL, revision integer NOT NULL,
  issuer text NOT NULL, page_ref text NOT NULL, excerpt text NOT NULL, claim_type text NOT NULL,
  issue_owner integer REFERENCES members, original_post text NOT NULL, correction_url text NOT NULL,
  resolution_proof text NOT NULL, reviewer integer REFERENCES members, reviewed_at timestamptz,
  PRIMARY KEY (topic,revision),
  FOREIGN KEY (topic,revision) REFERENCES station_log(topic,revision),
  CHECK ((reviewer IS NULL) = (reviewed_at IS NULL)),
  CHECK ((original_post = '') = (correction_url = ''))
);

-- ANRVS-040 to 042. Campaign membership is independent of the calendar.
CREATE TABLE IF NOT EXISTS campaign_stations (
 campaign integer REFERENCES campaigns, station text REFERENCES stations,
 PRIMARY KEY(campaign,station)
);
CREATE TABLE IF NOT EXISTS campaign_topics (
 campaign integer REFERENCES campaigns, topic text, linked_revision integer NOT NULL,
 PRIMARY KEY(campaign,topic),
 FOREIGN KEY(topic,linked_revision) REFERENCES station_log(topic,revision)
);
CREATE TABLE IF NOT EXISTS campaign_comments (
 campaign integer REFERENCES campaigns, page_id text, post_id text, comment_id text,
 PRIMARY KEY(campaign,page_id,post_id,comment_id)
);
CREATE INDEX IF NOT EXISTS campaign_comments_by_page ON campaign_comments(page_id,post_id);

ALTER TABLE items ADD COLUMN IF NOT EXISTS reviewer_id integer REFERENCES members
 CHECK (reviewer_id IS NULL OR (reviewer_id <> author AND state='In review'));
-- Includes state transitions made by moderation and comment resync.
CREATE OR REPLACE FUNCTION clear_item_reviewer() RETURNS trigger AS $$
BEGIN
 IF NEW.state <> 'In review' THEN NEW.reviewer_id := NULL; END IF;
 RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS clear_reviewer ON items;
CREATE TRIGGER clear_reviewer BEFORE UPDATE OF state ON items
 FOR EACH ROW EXECUTE FUNCTION clear_item_reviewer();

CREATE TABLE IF NOT EXISTS reply_templates (
 id serial PRIMARY KEY, topic text NOT NULL CHECK(length(topic) BETWEEN 1 AND 80),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 1500),
 revision integer NOT NULL DEFAULT 1, updated_by integer NOT NULL REFERENCES members
);

-- 043. Links never rewrite an existing publication or its original permalink.
CREATE TABLE IF NOT EXISTS item_sources (
 item int PRIMARY KEY REFERENCES items, topic text NOT NULL, revision int NOT NULL,
 FOREIGN KEY(topic,revision) REFERENCES station_log(topic,revision)
);
CREATE TABLE IF NOT EXISTS source_decisions (
 item int REFERENCES items, topic text, revision int,
 actor int NOT NULL REFERENCES members, checked_at timestamptz NOT NULL DEFAULT now(),
 correction int UNIQUE REFERENCES items CHECK (correction <> item),
 PRIMARY KEY(item,topic,revision),
 FOREIGN KEY(topic,revision) REFERENCES station_log(topic,revision)
);
-- 045. Break upload ties consistently, including restored libraries.
CREATE INDEX IF NOT EXISTS media_by_uploaded_id ON media(uploaded DESC,id DESC);
CREATE INDEX IF NOT EXISTS media_by_parent ON media(crop_of) WHERE crop_of IS NOT NULL;
