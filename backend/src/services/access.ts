import { forbidden, notFound } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Actor, Medicine } from "../types.js";

/**
 * One place for every access decision, so no route can forget one.
 * A patient may act on their own data; a caregiver only on patients with an
 * ACTIVE assignment (and only where `canConfirm` allows writes).
 */
export async function assertPatientAccess(
  db: Db,
  actor: Actor,
  patientId: string,
): Promise<void> {
  if (actor.profile.id === patientId) return;
  const assignment = await db.getAssignment(patientId, actor.profile.id);
  if (!assignment || assignment.status !== "active") {
    // Same message for "not found" and "not yours" — don't leak patient existence.
    throw forbidden("You do not have access to this patient's records");
  }
}

export async function assertCanConfirm(db: Db, actor: Actor, patientId: string): Promise<void> {
  if (actor.profile.id === patientId) return;
  const assignment = await db.getAssignment(patientId, actor.profile.id);
  if (!assignment || assignment.status !== "active" || !assignment.canConfirm) {
    throw forbidden("You are not allowed to confirm doses for this patient");
  }
}

/** Loads a medicine and checks the caller may see it. */
export async function loadMedicineForActor(
  db: Db,
  actor: Actor,
  medicineId: string,
): Promise<Medicine> {
  const medicine = await db.getMedicine(medicineId);
  if (!medicine) throw notFound("Medicine not found");
  await assertPatientAccess(db, actor, medicine.patientId);
  return medicine;
}

/** Loads a medicine and checks the caller owns it (caregivers are read-only for medicines). */
export async function loadOwnMedicine(
  db: Db,
  actor: Actor,
  medicineId: string,
): Promise<Medicine> {
  const medicine = await db.getMedicine(medicineId);
  if (!medicine) throw notFound("Medicine not found");
  if (medicine.patientId !== actor.profile.id) {
    throw forbidden("Only the patient can change this medicine");
  }
  return medicine;
}
