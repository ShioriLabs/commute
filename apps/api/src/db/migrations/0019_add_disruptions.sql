-- Migration number: 0019 	 2026-12-27T00:00:00.000Z

-- One row in disruptions is one notice, whoever it came from. Times that get compared are Unix
-- seconds. See docs/disruptions.md.

CREATE TABLE IF NOT EXISTS disruptions (
  id          VARCHAR(48)  PRIMARY KEY NOT NULL UNIQUE,  -- random
  source      VARCHAR(32)  NOT NULL,       -- 'MAINTAINER'; later 'NETWORK' or an automated source's name
  sourceRef   VARCHAR(128) NULL,           -- the source's own ID for the problem, never a person's
  type        VARCHAR(32)  NULL,           -- fixed choice, e.g. 'FLOOD'
  note        VARCHAR(80)  NULL,           -- our own words, only from MAINTAINER
  link        TEXT         NULL,
  publishedAt INTEGER      NULL,           -- NULL = draft, never shown
  confirmedAt INTEGER      NOT NULL,       -- the age riders see counts from here
  expiresAt   INTEGER      NOT NULL,
  endedAt     INTEGER      NULL,
  createdAt   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (source, sourceRef),
  CHECK (type IS NOT NULL OR note IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_disruptions_expiresAt ON disruptions (expiresAt);

CREATE TABLE IF NOT EXISTS disruptionScopes (
  id           INTEGER     PRIMARY KEY,
  disruptionId VARCHAR(48) NOT NULL REFERENCES disruptions(id) ON DELETE CASCADE,
  operator     VARCHAR(8)  NOT NULL,
  lineCode     VARCHAR(8)  NULL,           -- NULL = every line
  stationId    VARCHAR(48) NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  toStationId  VARCHAR(48) NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,

  CHECK (toStationId IS NULL OR (stationId IS NOT NULL AND lineCode IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_disruptionScopes_disruptionId ON disruptionScopes (disruptionId);
