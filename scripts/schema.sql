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
