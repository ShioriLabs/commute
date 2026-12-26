-- Migration number: 0019 	 2026-12-27T00:00:00.000Z

-- A POI is a named place that can be a trip's end, linked to stations by walks.
-- It is never a stop. See docs/points-of-interest.md.

CREATE TABLE IF NOT EXISTS pois (
  id        VARCHAR(48)  PRIMARY KEY NOT NULL UNIQUE,  -- stable, e.g. 'POI-GBK'
  name      VARCHAR(128) NOT NULL,
  keywords  TEXT         NULL,                         -- JSON array of nicknames, lowercase
  category  VARCHAR(32)  NULL,
  note      TEXT         NULL,                         -- one line shown with the trip
  latitude  REAL         NULL,                         -- for maps, never for distances
  longitude REAL         NULL,
  score     INTEGER      NOT NULL DEFAULT 0,
  createdAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS poiStations (
  id        VARCHAR(96)  PRIMARY KEY NOT NULL UNIQUE,  -- `${poiId}:${stationId}`
  poiId     VARCHAR(48)  NOT NULL REFERENCES pois(id) ON DELETE CASCADE ON UPDATE CASCADE,
  stationId VARCHAR(48)  NOT NULL REFERENCES stations(id) ON DELETE CASCADE ON UPDATE CASCADE,
  exitId    VARCHAR(64)  NULL REFERENCES stationExits(id) ON DELETE SET NULL ON UPDATE CASCADE,
  entrance  VARCHAR(128) NULL,                         -- where the walk meets the place
  distance  INTEGER      NULL CHECK (distance > 0),    -- walking metres; NULL = too far to walk
  source    VARCHAR(16)  NULL,                         -- 'FIELD' | 'OSM', where distance came from
  createdAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (poiId, stationId),
  CHECK ((distance IS NULL) = (source IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_poiStations_stationId ON poiStations (stationId);
