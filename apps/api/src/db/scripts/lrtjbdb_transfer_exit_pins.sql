-- LRT Jabodebek transfer walks pinned to the exit whose board names the other end.
--
-- Same approach as kci_sud_transfer_exit_pins.sql. The evidence is the exit board
-- in lrtjbdb_exits_operator.sql (the exit that lists "KCI Sudirman", "TransJakarta
-- Ciliwung"...), cross-checked against `transfers.notes` where a note exists.
-- Pinned in the leaving direction only; the resolver (utils/transfer-exits.ts)
-- swaps a pinned row for the reverse walk, so TJ -> LRT enters by the same exit.
--
-- Exception: KCI-SUD -> LRTJBDB-DKA is already pinned on its KCI side (exit C).
-- The resolver takes an exact row over the reverse one, so that row also gets
-- toExitId here, or Sudirman -> Dukuh Atas would never name the LRT door.
--
-- Cikoko: both notes say "keluar di pintu C" of the JPO, which the board signs as
-- one exit "C·D·E·F"; pinned to that row.
--
-- Left unpinned on purpose, and correctly so: Setiabudi, Rasuna Said and Kuningan
-- to their TJ haltes. The halte link is an unlettered passage straight ahead off
-- the concourse (at Setiabudi, A goes left, B right, TJ straight through), not one
-- of the signed exits, so there is no exit to pin (owner, 2026-12-02).
--
-- Needs 0017 and lrtjbdb_exits_operator.sql (the exit must exist: foreign key).
-- Idempotent. Apply BEFORE the deploy, then bump API_VERSION.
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
