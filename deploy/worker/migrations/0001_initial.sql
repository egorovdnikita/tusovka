-- Первая миграция только для новой базы изолированного пилота.
-- Нет пользователей, токенов, демонстрационных встреч и реальных данных.
CREATE TABLE access_grants (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash)=64),
  actor TEXT NOT NULL CHECK(length(actor) BETWEEN 1 AND 128),
  issued_at INTEGER NOT NULL CHECK(typeof(issued_at)='integer' AND issued_at>=0),
  expires INTEGER NOT NULL CHECK(typeof(expires)='integer' AND expires-issued_at BETWEEN 1 AND
    CASE WHEN actor GLOB 'visitor:*' THEN 1209600000 ELSE 900000 END),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
);
CREATE INDEX grant_actor ON access_grants(actor,revoked);
CREATE INDEX grant_expiry ON access_grants(expires);
CREATE TABLE meetings (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  info TEXT NOT NULL CHECK(json_valid(info)),
  photo BLOB CHECK(photo IS NULL OR (typeof(photo)='blob' AND length(photo) BETWEEN 32 AND 262144)),
  listed INTEGER NOT NULL CHECK(listed IN (0,1)),
  ends INTEGER NOT NULL,
  created INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  blocked INTEGER NOT NULL DEFAULT 0,
  duplicate TEXT NOT NULL,
  UNIQUE(owner,duplicate)
);
CREATE INDEX feed ON meetings(created DESC,id DESC) WHERE blocked=0;
CREATE INDEX public_upcoming ON meetings(blocked,listed,ends);
CREATE INDEX owned_upcoming ON meetings(owner,ends);
-- Только посетителю и только по его собственным встречам. Окончание + 14 суток.
-- Для очистки сессий использовать срок из этого представления.
CREATE VIEW session_grants AS
  SELECT token_hash,actor,issued_at,revoked,
    CASE WHEN actor GLOB 'visitor:*' THEN
      max(expires,coalesce((SELECT max(ends) FROM meetings WHERE owner=g.actor AND blocked=0),0)+1209600000)
    ELSE expires END AS expires
  FROM access_grants g;
CREATE TABLE likes (
  meeting TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  sid TEXT NOT NULL,
  PRIMARY KEY(meeting,sid)
);
-- Удаление публикации не должно стирать поступившую жалобу.
-- Не сохраняем здесь копии текста, фото и ссылок.
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting TEXT NOT NULL,
  sid TEXT NOT NULL,
  reason TEXT NOT NULL,
  version INTEGER NOT NULL,
  created INTEGER NOT NULL,
  decision TEXT CHECK(decision IN ('hide','keep','removed','superseded')),
  UNIQUE(meeting,sid,version)
);
CREATE INDEX pending_reports ON reports(decision,created);
CREATE VIEW review_queue AS
  SELECT r.id,r.meeting,r.reason,r.version,r.created,m.version AS current_version,
         m.id IS NULL AS removed,m.blocked
  FROM reports r LEFT JOIN meetings m ON m.id=r.meeting
  WHERE r.decision IS NULL;
CREATE TABLE budgets (
  bucket TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  used INTEGER NOT NULL
);
-- Одна перезаписываемая строка на тип лимита и участника.

-- Метка всего слоя, включая дальние страницы. Приватные изменения её не затрагивают.
CREATE TABLE map_state (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
INSERT INTO map_state VALUES(1,0);
CREATE INDEX map_expiry ON meetings(ends)
  WHERE blocked=0 AND listed=1 AND json_type(info,'$.point')='array';
CREATE INDEX map_order ON meetings(created DESC,id DESC,ends)
  WHERE blocked=0 AND listed=1 AND json_type(info,'$.point')='array';
CREATE TRIGGER map_insert AFTER INSERT ON meetings
WHEN NEW.blocked=0 AND NEW.listed=1 AND json_type(NEW.info,'$.point')='array'
BEGIN UPDATE map_state SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER map_delete AFTER DELETE ON meetings
WHEN OLD.blocked=0 AND OLD.listed=1 AND json_type(OLD.info,'$.point')='array'
BEGIN UPDATE map_state SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER map_update AFTER UPDATE ON meetings
WHEN (OLD.blocked=0 AND OLD.listed=1 AND json_type(OLD.info,'$.point')='array')
  OR (NEW.blocked=0 AND NEW.listed=1 AND json_type(NEW.info,'$.point')='array')
BEGIN UPDATE map_state SET revision=revision+1 WHERE id=1; END;
