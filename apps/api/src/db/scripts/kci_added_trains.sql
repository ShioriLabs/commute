-- SUPERSEDED by kci_timetable.sql from the 28 Dec 2026 dump, which has KCI's own times for these. Don't re-apply.
--
-- KRL trains KCI added after GAPEKA 2026, weekdays only (dayMask 4). Source: @commuterline and
-- @keretaapikita, 5-7 Dec 2026. Only the first and last times are published, plus Manggarai for the
-- Cikarang pair; the rest come from neighbouring trains.
-- 6058A and 5200A replace feeders 5758 and 5760 on weekdays; those keep running at weekends (assumed).
-- Apply after kci_gapeka_timetable.sql. Before re-applying that one, set 5758 and 5760 back to dayMask 7,
-- or their ids collide.

DELETE FROM schedules WHERE stationId LIKE 'KCI-%' AND tripNumber IN ('1047A', '1461A', '1462A', '1046A', '6058A', '5200A');
UPDATE schedules SET dayMask = 3, updatedAt = CURRENT_TIMESTAMP WHERE stationId LIKE 'KCI-%' AND lineCode = 'C' AND tripNumber IN ('5758', '5760');

-- 1047A: Depok 13:23 -> Manggarai 13:59, stops fitted from 1283
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-DP-1047A', 'KCI-DP', '1047A', '13:23:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-DPB-1047A', 'KCI-DPB', '1047A', '13:27:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-POC-1047A', 'KCI-POC', '1047A', '13:30:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-UI-1047A', 'KCI-UI', '1047A', '13:33:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-UP-1047A', 'KCI-UP', '1047A', '13:36:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-LNA-1047A', 'KCI-LNA', '1047A', '13:39:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-TNT-1047A', 'KCI-TNT', '1047A', '13:41:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-PSM-1047A', 'KCI-PSM', '1047A', '13:45:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-PSMB-1047A', 'KCI-PSMB', '1047A', '13:48:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-DRN-1047A', 'KCI-DRN', '1047A', '13:50:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-CW-1047A', 'KCI-CW', '1047A', '13:53:00', '13:59:00', 'Manggarai', 'B', 4),
  ('KCI-TEB-1047A', 'KCI-TEB', '1047A', '13:55:00', '13:59:00', 'Manggarai', 'B', 4);

-- 1461A: Bogor 15:46 -> Jakarta Kota 17:09, stops fitted from 1325
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-BOO-1461A', 'KCI-BOO', '1461A', '15:46:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-CLT-1461A', 'KCI-CLT', '1461A', '15:55:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-BJD-1461A', 'KCI-BJD', '1461A', '16:00:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-CTA-1461A', 'KCI-CTA', '1461A', '16:06:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-DP-1461A', 'KCI-DP', '1461A', '16:12:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-DPB-1461A', 'KCI-DPB', '1461A', '16:16:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-POC-1461A', 'KCI-POC', '1461A', '16:18:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-UI-1461A', 'KCI-UI', '1461A', '16:21:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-UP-1461A', 'KCI-UP', '1461A', '16:24:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-LNA-1461A', 'KCI-LNA', '1461A', '16:27:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-TNT-1461A', 'KCI-TNT', '1461A', '16:30:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-PSM-1461A', 'KCI-PSM', '1461A', '16:34:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-PSMB-1461A', 'KCI-PSMB', '1461A', '16:37:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-DRN-1461A', 'KCI-DRN', '1461A', '16:38:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-CW-1461A', 'KCI-CW', '1461A', '16:41:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-TEB-1461A', 'KCI-TEB', '1461A', '16:43:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-MRI-1461A', 'KCI-MRI', '1461A', '16:48:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-CKI-1461A', 'KCI-CKI', '1461A', '16:51:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-GDD-1461A', 'KCI-GDD', '1461A', '16:54:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-JUA-1461A', 'KCI-JUA', '1461A', '16:59:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-SW-1461A', 'KCI-SW', '1461A', '17:01:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-MGB-1461A', 'KCI-MGB', '1461A', '17:03:00', '17:09:00', 'Jakarta Kota', 'B', 4),
  ('KCI-JAY-1461A', 'KCI-JAY', '1461A', '17:06:00', '17:09:00', 'Jakarta Kota', 'B', 4);

-- 1462A: Jakarta Kota 17:28 -> Bogor 18:53, 1328 less 4 min
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-JAKK-1462A', 'KCI-JAKK', '1462A', '17:28:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-JAY-1462A', 'KCI-JAY', '1462A', '17:32:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-MGB-1462A', 'KCI-MGB', '1462A', '17:34:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-SW-1462A', 'KCI-SW', '1462A', '17:36:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-JUA-1462A', 'KCI-JUA', '1462A', '17:38:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-GDD-1462A', 'KCI-GDD', '1462A', '17:43:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-CKI-1462A', 'KCI-CKI', '1462A', '17:46:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-MRI-1462A', 'KCI-MRI', '1462A', '17:50:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-TEB-1462A', 'KCI-TEB', '1462A', '17:53:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-CW-1462A', 'KCI-CW', '1462A', '17:55:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-DRN-1462A', 'KCI-DRN', '1462A', '17:58:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-PSMB-1462A', 'KCI-PSMB', '1462A', '18:00:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-PSM-1462A', 'KCI-PSM', '1462A', '18:04:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-TNT-1462A', 'KCI-TNT', '1462A', '18:07:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-LNA-1462A', 'KCI-LNA', '1462A', '18:10:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-UP-1462A', 'KCI-UP', '1462A', '18:13:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-UI-1462A', 'KCI-UI', '1462A', '18:17:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-POC-1462A', 'KCI-POC', '1462A', '18:20:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-DPB-1462A', 'KCI-DPB', '1462A', '18:23:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-DP-1462A', 'KCI-DP', '1462A', '18:27:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-CTA-1462A', 'KCI-CTA', '1462A', '18:33:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-BJD-1462A', 'KCI-BJD', '1462A', '18:39:00', '18:53:00', 'Bogor', 'B', 4),
  ('KCI-CLT-1462A', 'KCI-CLT', '1462A', '18:45:00', '18:53:00', 'Bogor', 'B', 4);

-- 1046A: Manggarai 19:10 -> Bogor 20:13, 1346 plus 4 min
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-MRI-1046A', 'KCI-MRI', '1046A', '19:10:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-TEB-1046A', 'KCI-TEB', '1046A', '19:13:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-CW-1046A', 'KCI-CW', '1046A', '19:15:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-DRN-1046A', 'KCI-DRN', '1046A', '19:18:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-PSMB-1046A', 'KCI-PSMB', '1046A', '19:20:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-PSM-1046A', 'KCI-PSM', '1046A', '19:24:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-TNT-1046A', 'KCI-TNT', '1046A', '19:27:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-LNA-1046A', 'KCI-LNA', '1046A', '19:30:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-UP-1046A', 'KCI-UP', '1046A', '19:33:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-UI-1046A', 'KCI-UI', '1046A', '19:37:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-POC-1046A', 'KCI-POC', '1046A', '19:40:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-DPB-1046A', 'KCI-DPB', '1046A', '19:43:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-DP-1046A', 'KCI-DP', '1046A', '19:47:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-CTA-1046A', 'KCI-CTA', '1046A', '19:53:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-BJD-1046A', 'KCI-BJD', '1046A', '19:59:00', '20:13:00', 'Bogor', 'B', 4),
  ('KCI-CLT-1046A', 'KCI-CLT', '1046A', '20:05:00', '20:13:00', 'Bogor', 'B', 4);

-- 6058A: 5758 extended to Cikarang, stops past Manggarai fitted from 5128
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-KPB-6058A', 'KCI-KPB', '6058A', '17:35:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-AK-6058A', 'KCI-AK', '6058A', '17:43:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-DU-6058A', 'KCI-DU', '6058A', '17:47:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-THB-6058A', 'KCI-THB', '6058A', '17:54:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-SUDB-6058A', 'KCI-SUDB', '6058A', '17:59:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-SUD-6058A', 'KCI-SUD', '6058A', '18:02:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-MRI-6058A', 'KCI-MRI', '6058A', '18:05:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-MTR-6058A', 'KCI-MTR', '6058A', '18:08:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-JNG-6058A', 'KCI-JNG', '6058A', '18:12:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-KLD-6058A', 'KCI-KLD', '6058A', '18:15:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-BUA-6058A', 'KCI-BUA', '6058A', '18:18:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-KLDB-6058A', 'KCI-KLDB', '6058A', '18:21:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-CUK-6058A', 'KCI-CUK', '6058A', '18:25:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-KRI-6058A', 'KCI-KRI', '6058A', '18:29:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-BKS-6058A', 'KCI-BKS', '6058A', '18:34:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-BKST-6058A', 'KCI-BKST', '6058A', '18:38:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-TB-6058A', 'KCI-TB', '6058A', '18:43:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-CIT-6058A', 'KCI-CIT', '6058A', '18:47:00', '18:55:00', 'Cikarang', 'C', 4),
  ('KCI-TLM-6058A', 'KCI-TLM', '6058A', '18:51:00', '18:55:00', 'Cikarang', 'C', 4);

-- 5200A: 5760 extended to Cikarang, stops past Manggarai fitted from 5128
INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask) VALUES
  ('KCI-AK-5200A', 'KCI-AK', '5200A', '18:02:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-DU-5200A', 'KCI-DU', '5200A', '18:06:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-THB-5200A', 'KCI-THB', '5200A', '18:12:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-SUDB-5200A', 'KCI-SUDB', '5200A', '18:18:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-SUD-5200A', 'KCI-SUD', '5200A', '18:20:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-MRI-5200A', 'KCI-MRI', '5200A', '18:23:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-MTR-5200A', 'KCI-MTR', '5200A', '18:26:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-JNG-5200A', 'KCI-JNG', '5200A', '18:30:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-KLD-5200A', 'KCI-KLD', '5200A', '18:33:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-BUA-5200A', 'KCI-BUA', '5200A', '18:36:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-KLDB-5200A', 'KCI-KLDB', '5200A', '18:39:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-CUK-5200A', 'KCI-CUK', '5200A', '18:43:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-KRI-5200A', 'KCI-KRI', '5200A', '18:47:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-BKS-5200A', 'KCI-BKS', '5200A', '18:52:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-BKST-5200A', 'KCI-BKST', '5200A', '18:56:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-TB-5200A', 'KCI-TB', '5200A', '19:01:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-CIT-5200A', 'KCI-CIT', '5200A', '19:05:00', '19:13:00', 'Cikarang', 'C', 4),
  ('KCI-TLM-5200A', 'KCI-TLM', '5200A', '19:09:00', '19:13:00', 'Cikarang', 'C', 4);
