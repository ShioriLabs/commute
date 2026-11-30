-- GAPEKA 2026 (effective 2026-12-01): Bogor and Depok Baru join KCI line A.
--
-- kci_gapeka_timetable.sql writes their KA Bandara departures, but station
-- boards only show lines listed in stationLines (timetableQuery in
-- repositories/stations.ts), so without these rows the Bogor and Depok Baru
-- pages hide every line A train. The router reads schedules directly and is
-- unaffected.
--
-- A0X / A0Y are PLACEHOLDER numbers (topology.ts uses the same): KCI has not
-- published numbers for the new stops, so MRI A01 .. BST A06 stay as they are.
--
-- Apply together with kci_gapeka_timetable.sql, then bump API_VERSION:
--   wrangler d1 execute commute --local  --file=src/db/scripts/kci_gapeka_line_a_stationlines.sql
--   wrangler d1 execute commute --remote --file=src/db/scripts/kci_gapeka_line_a_stationlines.sql
--
-- Rollback:
--   DELETE FROM stationLines WHERE id IN ('KCI-BOO-A', 'KCI-DPB-A');

INSERT OR IGNORE INTO stationLines (id, stationId, lineCode, stationNumber)
VALUES
  ('KCI-BOO-A', 'KCI-BOO', 'A', 'A0X'),
  ('KCI-DPB-A', 'KCI-DPB', 'A', 'A0Y');
