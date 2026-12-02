-- Walking notes for LRT Jabodebek Setiabudi, Rasuna Said and Kuningan to and from
-- their TJ haltes. All three link to the halte by an unlettered passage straight
-- ahead off the concourse (built to replace the original TJ JPOs that the LRT
-- severed), not by a signed exit, so the rows carry no exit pin; the note is
-- what tells the rider. See lrtjbdb_transfer_exit_pins.sql.
--
-- Only fills empty notes, so a hand-written note is never overwritten. Idempotent.
-- Apply BEFORE the deploy, then bump API_VERSION.
UPDATE transfers SET notes = 'Dari gate arah pintu A·B, jalan lurus dan ikuti papan halte TransJakarta', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('T-LRTJBDB-SET-XTJ1', 'T-LRTJBDB-RAS-XTJ1', 'T-LRTJBDB-KUA-XTJ1') AND notes IS NULL;
UPDATE transfers SET notes = 'Dari halte, ikuti jalan keluar ke arah stasiun LRT', updatedAt = CURRENT_TIMESTAMP
  WHERE id IN ('TJ-H00215P->LRTJBDB-SET', 'TJ-H00069P->LRTJBDB-RAS', 'TJ-H00043P->LRTJBDB-KUA') AND notes IS NULL;
