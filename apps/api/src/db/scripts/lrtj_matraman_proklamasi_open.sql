-- LRT Jakarta Matraman (LRTJ-KYM, S09) and Proklamasi (LRTJ-MAT, S10) opened
-- 2026-12-28: trains call at every station.
--
-- Apply AFTER edges.sql, which adds Pramuka <-> Matraman <-> Proklamasi <->
-- Manggarai. It cannot remove the Pramuka <-> Manggarai bridge it replaces
-- (INSERT OR REPLACE only), hence the DELETE: left in, the router would skip both.
-- Then lrtj_S_timetable.sql, then deploy with an API_VERSION bump.
UPDATE stations SET searchable = 1 WHERE id IN ('LRTJ-KYM', 'LRTJ-MAT');
DELETE FROM edges WHERE lineCode = 'S' AND ((fromStationId = 'LRTJ-PKA' AND toStationId = 'LRTJ-MGI') OR (fromStationId = 'LRTJ-MGI' AND toStationId = 'LRTJ-PKA'));
