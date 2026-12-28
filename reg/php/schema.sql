CREATE TABLE IF NOT EXISTS tvs_board_meetings (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, draft_id TEXT NOT NULL,
  title TEXT NOT NULL, place TEXT NOT NULL, starts INTEGER NOT NULL, created INTEGER NOT NULL,
  community TEXT NOT NULL, cover BLOB, avatar BLOB,
  UNIQUE(owner_id,draft_id)
);
CREATE INDEX IF NOT EXISTS active_meetings ON tvs_board_meetings(starts);
CREATE INDEX IF NOT EXISTS recent_author ON tvs_board_meetings(owner_id,created);
CREATE TABLE IF NOT EXISTS tvs_board_reactions (
  meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id), member_id TEXT NOT NULL,
  PRIMARY KEY(meeting_id,member_id)
);
CREATE TABLE IF NOT EXISTS tvs_board_reports (
  id INTEGER PRIMARY KEY, meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id),
  member_id TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL,
  UNIQUE(meeting_id,member_id)
);
PRAGMA user_version=1;
