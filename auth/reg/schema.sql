-- Устанавливается один раз в отдельную пустую базу MySQL 8 / MariaDB.
CREATE TABLE tv_users (
  phone BINARY(64) PRIMARY KEY, id BINARY(64) UNIQUE NOT NULL,
  name VARCHAR(40) NOT NULL, emoji VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE tv_sessions (
  digest BINARY(64) PRIMARY KEY, phone BINARY(64) NOT NULL, expires BIGINT NOT NULL, INDEX(expires)
) ENGINE=InnoDB;
CREATE TABLE tv_challenges (
  id BINARY(64) PRIMARY KEY, phone BINARY(64) UNIQUE NOT NULL, proof BINARY(64) NOT NULL,
  expires BIGINT NOT NULL, tries TINYINT NOT NULL, ready TINYINT NOT NULL, INDEX(expires)
) ENGINE=InnoDB;
CREATE TABLE tv_permits (
  ticket BINARY(64) PRIMARY KEY, digest BINARY(64) NOT NULL, draft BINARY(36) NOT NULL,
  expires BIGINT NOT NULL, UNIQUE(digest,draft), INDEX(expires)
) ENGINE=InnoDB;
CREATE TABLE tv_sends (
  phone BINARY(64) NOT NULL, source BINARY(64) NOT NULL, sent BIGINT NOT NULL,
  consent_version VARCHAR(32) NOT NULL, INDEX(sent), INDEX(phone,sent), INDEX(source,sent)
) ENGINE=InnoDB;
CREATE TABLE tv_guard (id TINYINT PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO tv_guard VALUES (1);
