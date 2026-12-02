-- Station exits, the transfers pinned to them, and their walking notes. Idempotent.
-- Run station_exits_osm_seed.sql FIRST (2a pins point at its MRT exits). Apply to
-- remote before the deploy, then bump API_VERSION.
--
-- Pins go on the leaving row only: utils/transfer-exits.ts swaps them for the
-- reverse walk. An exact row beats the reverse, so a row already pinned on one
-- side needs both doors set.

-- == 1. EXITS ==

-- 1a. KRL Sudirman (FIELD)
-- "BRT ..." and "LRTJBDB ..." on the board are written as "TransJakarta ..." and
-- "LRT Jabodebek ...", at the owner's call.
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-SUD:A', 'KCI-SUD', 'A', NULL, -6.202417, 106.823028, '[{"text":"JXB buy local!"},{"text":"Skate Park Dukuh Atas"},{"text":"Jl. Jenderal Sudirman"},{"text":"Jl. Galunggung"},{"text":"TransJakarta Dukuh Atas","kind":"BUS","stationId":"TJ-H00047P"},{"text":"TransJakarta Galunggung","kind":"BUS","stationId":"TJ-H00283P"},{"text":"Wisma Indocement"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-SUD:B', 'KCI-SUD', 'B', NULL, -6.202261, 106.823185, '[{"text":"Jl. Kendal"},{"text":"Jl. Blora"},{"text":"Taman K"},{"text":"MRT Dukuh Atas BNI","kind":"RAIL","stationId":"MRTJ-DKA"},{"text":"KCI Sudirman Baru/BNI City","kind":"RAIL","stationId":"KCI-SUDB"},{"text":"Transport Hub Dukuh Atas","kind":"BUS","stationId":"TJ-B07663P"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-SUD:C', 'KCI-SUD', 'C', NULL, -6.202643, 106.824782, '[{"text":"JPM Dukuh Atas"},{"text":"LRT Jabodebek Dukuh Atas Bank Syariah Indonesia","kind":"RAIL","stationId":"LRTJBDB-DKA"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;

-- 1b. KRL Kranji and Cakung (FIELD)
-- A1/A2 (Cakung B1/B2) are two staircases to one side, signed as one exit; the
-- point is their midpoint.
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-KRI:A', 'KCI-KRI', 'A', NULL, -6.224589, 106.979715, '[{"text":"Jl. Jenderal Sudirman - Pantura"},{"text":"Naga Swalayan Kranji"},{"text":"Pasar Kranji Lama (Pertokoan)"},{"text":"Jl. Pemuda Kranji"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-KRI:B', 'KCI-KRI', 'B', NULL, -6.224289, 106.97987, '[{"text":"Jl. Melati Raya"},{"text":"Jl. Kalibaru Timur"},{"text":"SMA Patriot Bekasi"},{"text":"SMK Patriot Bekasi 2"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-CUK:A', 'KCI-CUK', 'A', NULL, -6.219309, 106.952304, '[{"text":"Jl. I Gusti Ngurah Rai"},{"text":"Jl. Malaka Baru"},{"text":"Pasar Bintara"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('KCI-CUK:B', 'KCI-CUK', 'B', NULL, -6.218912, 106.952348, '[{"text":"Jl. Raya St. Cakung"},{"text":"Masjid Jami Nurul Ihsan"},{"text":"SMPN 172 Jakarta"},{"text":"Terminal Pulogebang"}]', 'FIELD', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude, signs = excluded.signs, source = 'FIELD', updatedAt = CURRENT_TIMESTAMP;

-- 1c. LRT Jabodebek, Dukuh Atas..Cawang (OPERATOR: boards read off the operator's
-- virtual tour). No coordinates: see lrtjbdb_exits_osm_coords.sql. Cikoko's JPO is
-- signed as one exit "C·D·E·F". Split TJ haltes link to the side the transfer uses.
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-DKA:A', 'LRTJBDB-DKA', 'A', NULL, NULL, NULL, '[{"text":"Jl. Setia Budi Tengah"},{"text":"Jl. Jenderal Sudirman"},{"text":"TransJakarta Dukuh Atas","kind":"BUS","stationId":"TJ-H00047P"},{"text":"TransJakarta Galunggung","kind":"BUS","stationId":"TJ-H00283P"},{"text":"Skate Park Dukuh Atas"},{"text":"Wisma Indocement"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-DKA:B', 'LRTJBDB-DKA', 'B', 'JPM Dukuh Atas', NULL, NULL, '[{"text":"JPM Dukuh Atas"},{"text":"Jl. Galunggung"},{"text":"KCI Sudirman","kind":"RAIL","stationId":"KCI-SUD"},{"text":"MRT Dukuh Atas BNI (via KCI Sudirman)","kind":"RAIL","stationId":"MRTJ-DKA"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-DKA:C', 'LRTJBDB-DKA', 'C', NULL, NULL, NULL, '[{"text":"Jl. Setia Budi Tengah"},{"text":"Four Seasons Residences"},{"text":"The St. Regis Jakarta"},{"text":"Rajawali Place"},{"text":"Plaza bpjamsostek"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-SET:A', 'LRTJBDB-SET', 'A', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Setia Budi Utara Raya"},{"text":"Jl. Setia Budi Selatan"},{"text":"KPP Pratama Jakarta Setiabudi Satu"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-SET:B', 'LRTJBDB-SET', 'B', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Kuningan Persada"},{"text":"Gedung KPK"},{"text":"Menara Imperium"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-SET:C', 'LRTJBDB-SET', 'C', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Gedung Ibnu Sutowo Dirjen Minyak dan Gas Bumi Kementerian ESDM"},{"text":"Kedutaan Besar Arab Saudi"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-RAS:A', 'LRTJBDB-RAS', 'A', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Pedurenan Mesjid Raya"},{"text":"Jl. Denpasar"},{"text":"Kemenham - Kemenimipas"},{"text":"Kedutaan Besar Rusia"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-RAS:B', 'LRTJBDB-RAS', 'B', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Epicentrum Utama Raya"},{"text":"Plaza Festival"},{"text":"GOR Soemantri Brodjonegoro"},{"text":"Rumah Sakit MMC"},{"text":"Gran Rubina Business Park"},{"text":"Perpustakaan Jakarta Nyi Ageng Serang"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-RAS:C', 'LRTJBDB-RAS', 'C', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Kemenham - Kemenimipas"},{"text":"Kedutaan Besar Malaysia"},{"text":"Kuningan City"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-KUA:A', 'LRTJBDB-KUA', 'A', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Prof. Dr. Satrio"},{"text":"Jl. Denpasar Raya"},{"text":"XLSmart Tower"},{"text":"Cyber 2 Tower"},{"text":"Kementerian Kesehatan"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-KUA:B', 'LRTJBDB-KUA', 'B', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Yayasan RPI"},{"text":"Jl. Casablanca"},{"text":"Menara Mega Syariah"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-KUA:C', 'LRTJBDB-KUA', 'C', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Kementerian Kesehatan"},{"text":"Mega Kuningan"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-KUA:D', 'LRTJBDB-KUA', 'D', NULL, NULL, NULL, '[{"text":"Jl. H.R. Rasuna Said"},{"text":"Jl. Patra Kuningan"},{"text":"Jl. Taman Patra Kuningan"},{"text":"Agro Plaza"},{"text":"Kedutaan Besar Aljazair"},{"text":"Gedung Granadi"},{"text":"Kedutaan Besar Inggris"},{"text":"Kedutaan Besar Australia"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-PAN:A', 'LRTJBDB-PAN', 'A', NULL, NULL, NULL, '[{"text":"Jl. Gatot Subroto (Sisi Selatan)"},{"text":"Jl. Pancoran Barat XI"},{"text":"SMESCO"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-PAN:B', 'LRTJBDB-PAN', 'B', NULL, NULL, NULL, '[{"text":"Jl. Gatot Subroto"},{"text":"Jl. Pancoran Barat XI"},{"text":"Jl. Kapten Tendean"},{"text":"SMESCO"},{"text":"Menara BRILiaN"},{"text":"TransJakarta Pancoran","kind":"BUS","stationId":"TJ-H00198S"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-PAN:C', 'LRTJBDB-PAN', 'C', NULL, NULL, NULL, '[{"text":"Jl. Gatot Subroto (Sisi Selatan)"},{"text":"Jl. K.H. Guru Amin"},{"text":"Wisma Aldiron"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CKK:A', 'LRTJBDB-CKK', 'A', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono (Sisi Selatan)"},{"text":"Jl. Cikoko Timur Raya"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CKK:B', 'LRTJBDB-CKK', 'B', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono (Sisi Selatan)"},{"text":"Jl. Cikoko Barat 6"},{"text":"Korlantas Polri"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CKK:C·D·E·F', 'LRTJBDB-CKK', 'C·D·E·F', 'JPO Integrasi Cawang-Cikoko', NULL, NULL, '[{"text":"Jl. M.T. Haryono (Sisi Utara)"},{"text":"Jl. Tebet Timur Dalam XI"},{"text":"TransJakarta Cikoko","kind":"BUS","stationId":"TJ-H00064S"},{"text":"KCI Cawang","kind":"RAIL","stationId":"KCI-CW"},{"text":"Tebet Eco Park"},{"text":"LRT City Tebet"},{"text":"Rumah Sakit Eka Hospital MT Haryono"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CIL:A', 'LRTJBDB-CIL', 'A', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"Jl. Inspeksi Ciliwung"},{"text":"Jl. Berlian"},{"text":"TransJakarta Ciliwung","kind":"BUS","stationId":"TJ-H00062S"},{"text":"Wisma Indomobil"},{"text":"ADHI Tower"},{"text":"Waskita Rajawali Tower"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CIL:B', 'LRTJBDB-CIL', 'B', 'ADHI Tower', NULL, NULL, '[{"text":"Jl. M.T. Haryono (Sisi Selatan)"},{"text":"ADHI Tower"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CIL:C', 'LRTJBDB-CIL', 'C', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono (Sisi Selatan)"},{"text":"Jl. Dewi Sartika"},{"text":"Gedung Nindya"},{"text":"Kanwil Kemenkumham Jakarta"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:A', 'LRTJBDB-CWG', 'A', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"Jl. Dewi Sartika"},{"text":"Jl. Otto Iskandar Dinata"},{"text":"RSPON Prof. Dr. dr. Mahar Mardjono (Gedung Baru)"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:B', 'LRTJBDB-CWG', 'B', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"RSPON Prof. Dr. dr. Mahar Mardjono (Gedung Lama & IGD)"},{"text":"BNN"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:C', 'LRTJBDB-CWG', 'C', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"BNN"},{"text":"RSPON Prof. Dr. dr. Mahar Mardjono (Gedung Lama & IGD)"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:D', 'LRTJBDB-CWG', 'D', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"BNN"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:E', 'LRTJBDB-CWG', 'E', NULL, NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"Jl. Mayjen Sutoyo"},{"text":"Jl. D.I. Panjaitan"},{"text":"Universitas Kristen Indonesia"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:F', 'LRTJBDB-CWG', 'F', 'Halte Cawang', NULL, NULL, '[{"text":"TransJakarta Cawang","kind":"BUS","stationId":"TJ-H00276P"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:G', 'LRTJBDB-CWG', 'G', 'JPO Cawang Baru', NULL, NULL, '[{"text":"Jl. Cawang Baru Tengah"},{"text":"Jl. Biru Laut X"},{"text":"Jl. Madrasah XI"},{"text":"Parkiran BNN"},{"text":"Harper MT Haryono"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:H', 'LRTJBDB-CWG', 'H', 'Transit Plaza', NULL, NULL, '[{"text":"Jl. M.T. Haryono"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:J', 'LRTJBDB-CWG', 'J', 'Transit Plaza', NULL, NULL, '[{"text":"Jl. M.T. Haryono"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';
INSERT INTO stationExits (id, stationId, ref, name, latitude, longitude, signs, source, createdAt, updatedAt) VALUES ('LRTJBDB-CWG:K', 'LRTJBDB-CWG', 'K', 'Transit Plaza', NULL, NULL, '[{"text":"Jl. M.T. Haryono"},{"text":"Jl. Cawang"},{"text":"Jl. Otto Iskandar Dinata"}]', 'OPERATOR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET name = excluded.name, signs = excluded.signs, source = 'OPERATOR', updatedAt = CURRENT_TIMESTAMP WHERE stationExits.source <> 'FIELD';

-- == 2. TRANSFER EXIT PINS ==

-- 2a. MRT Jakarta, from the doors named in `transfers.notes`
UPDATE transfers SET fromExitId = 'MRTJ-DKA:D', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-MRTJ-DKA-KCI-SUD' AND fromStationId = 'MRTJ-DKA';
UPDATE transfers SET fromExitId = 'MRTJ-DKA:D', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-MRTJ-DKA-KCI-SUDB' AND fromStationId = 'MRTJ-DKA';
UPDATE transfers SET fromExitId = 'MRTJ-BLM:E', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-MRTJ-BLM-XTJ1' AND fromStationId = 'MRTJ-BLM';

-- Rows from measured_transfers_2026_10_13.sql; absent from older local DBs.
UPDATE transfers SET fromExitId = 'MRTJ-LBB:D', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'MRTJ-LBB->TJ-H00122P' AND fromStationId = 'MRTJ-LBB';
UPDATE transfers SET fromExitId = 'MRTJ-IST:D', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'MRTJ-IST->TJ-H00176P' AND fromStationId = 'MRTJ-IST';
UPDATE transfers SET fromExitId = 'MRTJ-SNY:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'MRTJ-SNY->TJ-H00023P' AND fromStationId = 'MRTJ-SNY';

-- Bundaran HI: exit A while C is closed for the concourse works; re-pin if it reopens.
-- ASEAN: exit A, though B is nearer in a straight line; the walk follows the street.
UPDATE transfers SET fromExitId = 'MRTJ-BHI:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'MRTJ-BHI->TJ-H00022P' AND fromStationId = 'MRTJ-BHI';
UPDATE transfers SET fromExitId = 'MRTJ-SSM:A', notes = 'Jalan menuju Pumpunan Moda CSW via Pintu A', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('MRTJ-SSM->TJ-H00041P', 'MRTJ-SSM->TJ-H00265P', 'MRTJ-SSM->TJ-H00266P') AND fromStationId = 'MRTJ-SSM';

-- Reverse walk: note only, the door comes from the swapped forward pin.
UPDATE transfers SET notes = 'Masuk lewat pintu A via Pumpunan Moda CSW', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('TJ-H00041P->MRTJ-SSM', 'TJ-H00265P->MRTJ-SSM', 'TJ-H00266P->MRTJ-SSM') AND toStationId = 'MRTJ-SSM';

-- 2b. KRL Sudirman. XTJ3 and ->TJ-H00118P are exit B on the owner's word, not a note.
UPDATE transfers SET fromExitId = 'KCI-SUD:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-KCI-SUDB' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-MRTJ-DKA' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:C', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-LRTJBDB-DKA' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-XTJ1' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-XTJ2' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-XTJ3' AND fromStationId = 'KCI-SUD';
UPDATE transfers SET fromExitId = 'KCI-SUD:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'KCI-SUD->TJ-H00118P' AND fromStationId = 'KCI-SUD';

-- 2c. LRT Jabodebek, from the exit whose board names the other end.
-- Setiabudi, Rasuna Said and Kuningan to TJ stay unpinned: the halte is reached by
-- an unlettered passage off the concourse, not a signed exit. See 3b.
UPDATE transfers SET fromExitId = 'LRTJBDB-DKA:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRTJBDB-DKA-KCI-SUD' AND fromStationId = 'LRTJBDB-DKA';
UPDATE transfers SET toExitId = 'LRTJBDB-DKA:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-LRTJBDB-DKA' AND toStationId = 'LRTJBDB-DKA';
UPDATE transfers SET fromExitId = 'LRTJBDB-DKA:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'LRTJBDB-DKA->TJ-H00047P' AND fromStationId = 'LRTJBDB-DKA';
UPDATE transfers SET fromExitId = 'LRTJBDB-DKA:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'LRTJBDB-DKA->TJ-H00283P' AND fromStationId = 'LRTJBDB-DKA';
UPDATE transfers SET fromExitId = 'LRTJBDB-PAN:B', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRTJBDB-PAN-XTJ1' AND fromStationId = 'LRTJBDB-PAN';
UPDATE transfers SET fromExitId = 'LRTJBDB-CKK:C·D·E·F', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRTJBDB-CKK-KCI-CW' AND fromStationId = 'LRTJBDB-CKK';
UPDATE transfers SET fromExitId = 'LRTJBDB-CKK:C·D·E·F', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRJTBDB-CKK-XTJ1' AND fromStationId = 'LRTJBDB-CKK';
UPDATE transfers SET fromExitId = 'LRTJBDB-CIL:A', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRTJBDB-CIL-XTJ1' AND fromStationId = 'LRTJBDB-CIL';
UPDATE transfers SET fromExitId = 'LRTJBDB-CWG:F', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-LRTJBDB-CWG-XTJ1' AND fromStationId = 'LRTJBDB-CWG';

-- == 3. TRANSFER NOTES ==

-- 3a. KRL Sudirman. "pintu bawah" is not a signed exit, so only that phrase changes.
UPDATE transfers SET notes = REPLACE(notes, 'pintu bawah', 'pintu B'), updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'T-KCI-SUD-XTJ3' AND notes LIKE '%pintu bawah%';
UPDATE transfers SET notes = 'Keluar lewat pintu B, lalu jalan sekitar 560 m ke halte Flyover Kuningan', updatedAt = CURRENT_TIMESTAMP
  WHERE id = 'KCI-SUD->TJ-H00118P' AND notes IS NULL;

-- 3b. LRT Jabodebek to TJ: the unlettered passages from 2c. Only fills empty notes.
UPDATE transfers SET notes = 'Dari gate arah pintu A·B, jalan lurus dan ikuti papan halte TransJakarta', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('T-LRTJBDB-SET-XTJ1', 'T-LRTJBDB-RAS-XTJ1', 'T-LRTJBDB-KUA-XTJ1') AND notes IS NULL;
UPDATE transfers SET notes = 'Dari halte, ikuti jalan keluar ke arah stasiun LRT', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('TJ-H00215P->LRTJBDB-SET', 'TJ-H00069P->LRTJBDB-RAS', 'TJ-H00043P->LRTJBDB-KUA') AND notes IS NULL;
