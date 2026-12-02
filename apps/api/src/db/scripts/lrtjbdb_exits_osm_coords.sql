-- Coordinates for the LRT Jabodebek exits seeded by lrtjbdb_exits_operator.sql,
-- taken from OpenStreetMap (c) OpenStreetMap contributors, ODbL. Overpass pull
-- 2026-12-02; node id in each comment. Kept in its own file so the OSM-derived
-- coordinates stay separable from the hand-transcribed signage: undo with
--   UPDATE stationExits SET latitude = NULL, longitude = NULL WHERE stationId LIKE 'LRTJBDB-%' AND source = 'OPERATOR';
-- Only touches OPERATOR rows, so a FIELD survey always wins. Run after the operator seed.
--
-- NOT SET, deliberately:
--   * Split exits, where OSM maps two points for one signed exit: RAS C (C1/C2, ~80 m apart),
--     KUA C (C1/C2, ~50 m), PAN B (B1/B2, ~80 m), CWG A (A1/A2, ~50 m). The pairs are stairs
--     vs lift, or stairs going left vs right; whether one exit gets the midpoint, one of
--     the two points, or the pair splits into two rows is undecided.
--   * Not in OSM: DKA C, KUA B, CKK C·D·E·F (JPO), CIL B (ADHI Tower), CWG F (Halte Cawang).
UPDATE stationExits SET latitude = -6.2049219, longitude = 106.8253696, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-DKA:A' AND source = 'OPERATOR'; -- node 13784553059
UPDATE stationExits SET latitude = -6.2046245, longitude = 106.8250622, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-DKA:B' AND source = 'OPERATOR'; -- node 13784634607
UPDATE stationExits SET latitude = -6.2093471, longitude = 106.830047,  updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-SET:A' AND source = 'OPERATOR'; -- node 11507279415
UPDATE stationExits SET latitude = -6.2088626, longitude = 106.8304093, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-SET:B' AND source = 'OPERATOR'; -- node 11804907916
UPDATE stationExits SET latitude = -6.2097783, longitude = 106.8301178, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-SET:C' AND source = 'OPERATOR'; -- node 11507279424
UPDATE stationExits SET latitude = -6.2213815, longitude = 106.8319569, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-RAS:A' AND source = 'OPERATOR'; -- node 11516232038
UPDATE stationExits SET latitude = -6.2212075, longitude = 106.832371,  updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-RAS:B' AND source = 'OPERATOR'; -- node 11516232036
UPDATE stationExits SET latitude = -6.227883,  longitude = 106.8329589, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-KUA:A' AND source = 'OPERATOR'; -- node 11529377125
UPDATE stationExits SET latitude = -6.2291291, longitude = 106.8334407, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-KUA:D' AND source = 'OPERATOR'; -- node 12031297565
UPDATE stationExits SET latitude = -6.2421775, longitude = 106.838137,  updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-PAN:A' AND source = 'OPERATOR'; -- node 13784406397
UPDATE stationExits SET latitude = -6.2423583, longitude = 106.8388258, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-PAN:C' AND source = 'OPERATOR'; -- node 11882803009
UPDATE stationExits SET latitude = -6.2434578, longitude = 106.8577705, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CKK:A' AND source = 'OPERATOR'; -- node 11365102450
UPDATE stationExits SET latitude = -6.2435034, longitude = 106.8561512, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CKK:B' AND source = 'OPERATOR'; -- node 13784386630
UPDATE stationExits SET latitude = -6.2433846, longitude = 106.8631277, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CIL:A' AND source = 'OPERATOR'; -- node 5639219805
UPDATE stationExits SET latitude = -6.2437301, longitude = 106.8651681, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CIL:C' AND source = 'OPERATOR'; -- node 13779321273
UPDATE stationExits SET latitude = -6.2460213, longitude = 106.8708333, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:B' AND source = 'OPERATOR'; -- node 13778687810
UPDATE stationExits SET latitude = -6.2461039, longitude = 106.8711713, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:C' AND source = 'OPERATOR'; -- node 13778668058
UPDATE stationExits SET latitude = -6.2461859, longitude = 106.8714918, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:D' AND source = 'OPERATOR'; -- node 13778982410
UPDATE stationExits SET latitude = -6.2463553, longitude = 106.8720018, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:E' AND source = 'OPERATOR'; -- node 13778676174
UPDATE stationExits SET latitude = -6.2450715, longitude = 106.8719387, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:G' AND source = 'OPERATOR'; -- node 13778930391
UPDATE stationExits SET latitude = -6.2457144, longitude = 106.8713548, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:H' AND source = 'OPERATOR'; -- node 13778684903
UPDATE stationExits SET latitude = -6.2456969, longitude = 106.8712875, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:J' AND source = 'OPERATOR'; -- node 13778684902
UPDATE stationExits SET latitude = -6.2456043, longitude = 106.8709006, updatedAt = CURRENT_TIMESTAMP WHERE id = 'LRTJBDB-CWG:K' AND source = 'OPERATOR'; -- node 13779063111
