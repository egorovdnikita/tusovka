CREATE TABLE IF NOT EXISTS tvs_email_users (
  email_hash TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, name TEXT NOT NULL, emoji TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tvs_email_sessions (
  digest TEXT PRIMARY KEY, email_hash TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS expire_sessions ON tvs_email_sessions(expires);
CREATE TABLE IF NOT EXISTS tvs_email_challenges (
  id TEXT PRIMARY KEY, email_hash TEXT UNIQUE NOT NULL, proof TEXT NOT NULL,
  expires INTEGER NOT NULL, tries INTEGER NOT NULL, ready INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS expire_challenges ON tvs_email_challenges(expires);
CREATE TABLE IF NOT EXISTS tvs_email_sends (
  email_hash TEXT NOT NULL, source TEXT NOT NULL, sent INTEGER NOT NULL, purpose TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS expire_sends ON tvs_email_sends(sent);
