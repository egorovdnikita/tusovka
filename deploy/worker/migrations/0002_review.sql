-- Роль назначается оператором вне HTTP API. По умолчанию список пуст.
CREATE TABLE moderators(actor TEXT PRIMARY KEY NOT NULL);
ALTER TABLE reports ADD COLUMN reviewed_by TEXT;
ALTER TABLE reports ADD COLUMN reviewed_at INTEGER;
