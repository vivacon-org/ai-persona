-- Migration number: 0034 	 2026-12-25T00:00:00.000Z
-- Labels a post is published with. The AI label is on for every post, also those already scheduled: networks stop
-- recommending realistic AI pictures that do not carry it.
ALTER TABLE studio_publications ADD COLUMN ai_label INTEGER NOT NULL DEFAULT 1;
ALTER TABLE studio_publications ADD COLUMN paid_partnership INTEGER NOT NULL DEFAULT 0;
-- The offer a post promotes (offers.id). An offer that is deleted later leaves its id here, which is then ignored.
ALTER TABLE studio_publications ADD COLUMN offer_id TEXT;

-- What a persona earns with: affiliate links, sponsors and own products. Hand-made, capped on write (OFFER_LIMITS).
CREATE TABLE offers (
  persona_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  details TEXT NOT NULL,
  code TEXT NOT NULL,
  shown INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (persona_id, id)
);

-- The public page with the offers, for the link in a profile. One per persona. The handle is its address.
CREATE TABLE link_pages (
  persona_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  title TEXT NOT NULL,
  bio TEXT NOT NULL,
  published INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX link_pages_handle ON link_pages(handle);

-- Views and clicks per day, no visitor data. offer_id '' counts views of the page itself.
CREATE TABLE offer_stats (
  persona_id TEXT NOT NULL,
  day TEXT NOT NULL,
  offer_id TEXT NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (persona_id, day, offer_id)
);

-- What an offer paid in a month, typed in by the user. In hundredths of the currency. One row per month and currency.
CREATE TABLE offer_earnings (
  persona_id TEXT NOT NULL,
  offer_id TEXT NOT NULL,
  month TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (persona_id, offer_id, month, currency)
);
