-- Только тестовые платежи. Сохраняем историю при удалении встречи.
CREATE TABLE promotion_orders (
  id TEXT PRIMARY KEY NOT NULL,
  shop TEXT NOT NULL,
  meeting TEXT NOT NULL,
  owner TEXT NOT NULL,
  version INTEGER NOT NULL,
  design TEXT NOT NULL,
  hours INTEGER NOT NULL CHECK(hours IN (0,6,24)),
  kopecks INTEGER NOT NULL CHECK(kopecks>0),
  created INTEGER NOT NULL,
  return_url TEXT NOT NULL,
  payment TEXT UNIQUE,
  state TEXT NOT NULL CHECK(state IN ('creating','pending','applied','canceled','review','refunded')),
  applied INTEGER,
  until_ms INTEGER,
  checked INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX promotion_slot ON promotion_orders(shop,meeting,version) WHERE state NOT IN ('canceled','refunded');
CREATE INDEX promotion_queue ON promotion_orders(shop,state,checked);
