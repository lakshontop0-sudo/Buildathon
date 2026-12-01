import { z } from "zod";

/* ------------------------------------------------------------------------- */
/* Primitives                                                                */
/* ------------------------------------------------------------------------- */

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Not a real calendar date");

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");

const isoDateTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), {
  message: "Use an ISO-8601 date-time",
});

const uuid = z.string().uuid();

export const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);

/* ------------------------------------------------------------------------- */
/* Auth                                                                      */
/* ------------------------------------------------------------------------- */

export const signUpSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(72),
  fullName: z.string().trim().min(1).max(120),
  role: z.enum(["patient", "caregiver"]).default("patient"),
  timezone: z.string().min(1).max(64).optional(),
});

export const signInSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(72),
});

/* ------------------------------------------------------------------------- */
/* Medicines                                                                 */
/* ------------------------------------------------------------------------- */

export const timingInputSchema = z.object({
  slotLabel: z.string().trim().max(40).optional(),
  timeOfDay,
  daysOfWeek: weekdays.default([0, 1, 2, 3, 4, 5, 6]),
  quantity: z.number().positive().max(1000).default(1),
});

export const medicineCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    form: z
      .enum(["tablet", "capsule", "liquid", "injection", "inhaler", "topical", "other"])
      .default("tablet"),
    strength: z.string().trim().max(40).optional(),
    instructions: z.string().trim().max(1000).optional(),
    startDate: dateOnly,
    endDate: dateOnly.optional(),
    stockInitial: z.number().min(0).max(1_000_000).default(0),
    stockUnit: z.string().trim().min(1).max(20).default("tablet"),
    lowStockThreshold: z.number().min(0).max(100_000).default(5),
    refillLeadDays: z.number().int().min(0).max(90).default(3),
    timings: z.array(timingInputSchema).min(1).max(12),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: "endDate cannot be before startDate",
    path: ["endDate"],
  });

export const medicineUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    form: z
      .enum(["tablet", "capsule", "liquid", "injection", "inhaler", "topical", "other"])
      .optional(),
    strength: z.string().trim().max(40).nullable().optional(),
    instructions: z.string().trim().max(1000).nullable().optional(),
    startDate: dateOnly.optional(),
    endDate: dateOnly.nullable().optional(),
    stockUnit: z.string().trim().min(1).max(20).optional(),
    lowStockThreshold: z.number().min(0).max(100_000).optional(),
    refillLeadDays: z.number().int().min(0).max(90).optional(),
    timings: z.array(timingInputSchema).min(1).max(12).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const medicineListQuerySchema = z.object({
  includeInactive: z.coerce.boolean().default(false),
});

/* ------------------------------------------------------------------------- */
/* Doses                                                                     */
/* ------------------------------------------------------------------------- */

export const doseConfirmSchema = z.object({
  status: z.enum(["taken", "skipped"]),
  note: z.string().trim().max(500).optional(),
  quantity: z.number().positive().max(1000).optional(),
  /** Client-supplied idempotency key, echoed back in the response. */
  idempotencyKey: z.string().max(80).optional(),
});

export const doseCorrectSchema = z.object({
  status: z.enum(["taken", "skipped"]),
  reason: z.string().trim().min(3).max(300),
  quantity: z.number().positive().max(1000).optional(),
});

export const doseListQuerySchema = z.object({
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  status: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? (v.split(",").map((s) => s.trim()).filter(Boolean) as string[])
        : undefined,
    ),
  medicineId: uuid.optional(),
});

/* ------------------------------------------------------------------------- */
/* Schedules                                                                 */
/* ------------------------------------------------------------------------- */

export const scheduleQuerySchema = z.object({
  /** Local calendar date in the patient's timezone. Defaults to today. */
  date: dateOnly.optional(),
  days: z.coerce.number().int().min(1).max(31).default(1),
});

/* ------------------------------------------------------------------------- */
/* Stock                                                                     */
/* ------------------------------------------------------------------------- */

export const stockAdjustSchema = z.object({
  delta: z
    .number()
    .refine((v) => v !== 0, "delta cannot be 0")
    .refine((v) => Math.abs(v) <= 100_000, "delta is too large"),
  note: z.string().trim().min(3).max(300),
});

export const refillSchema = z.object({
  quantity: z.number().positive().max(100_000),
  note: z.string().trim().max(300).optional(),
});

/* ------------------------------------------------------------------------- */
/* Reminders                                                                 */
/* ------------------------------------------------------------------------- */

export const upcomingQuerySchema = z.object({
  withinMinutes: z.coerce.number().int().min(1).max(24 * 60).default(60),
});

export const escalationRuleSchema = z.object({
  overdueAfterMinutes: z.number().int().min(5).max(24 * 60).default(60),
  escalateAfterMinutes: z.number().int().min(5).max(48 * 60).default(120),
  enabled: z.boolean().default(true),
});

/* ------------------------------------------------------------------------- */
/* Caregivers                                                                */
/* ------------------------------------------------------------------------- */

export const caregiverInviteSchema = z.object({
  caregiverEmail: z.string().email().max(254),
  relationship: z.string().trim().max(60).optional(),
  canConfirm: z.boolean().default(true),
});

/* ------------------------------------------------------------------------- */
/* Health records                                                            */
/* ------------------------------------------------------------------------- */

const baseHealth = {
  measuredAt: isoDateTime.optional(),
  note: z.string().trim().max(500).optional(),
};

export const healthRecordSchema = z.discriminatedUnion("recordType", [
  z.object({
    recordType: z.literal("blood_pressure"),
    systolic: z.number().min(50).max(300),
    diastolic: z.number().min(30).max(200),
    ...baseHealth,
  }),
  z.object({
    recordType: z.literal("blood_glucose"),
    value: z.number().min(20).max(800),
    unit: z.enum(["mg/dL", "mmol/L"]).default("mg/dL"),
    ...baseHealth,
  }),
  z.object({
    recordType: z.literal("heart_rate"),
    value: z.number().min(20).max(300),
    unit: z.literal("bpm").default("bpm"),
    ...baseHealth,
  }),
  z.object({
    recordType: z.literal("body_temperature"),
    value: z.number().min(30).max(45),
    unit: z.enum(["C", "F"]).default("C"),
    ...baseHealth,
  }),
  z.object({
    recordType: z.literal("weight"),
    value: z.number().min(1).max(500),
    unit: z.enum(["kg", "lb"]).default("kg"),
    ...baseHealth,
  }),
  z.object({
    recordType: z.literal("symptom"),
    ...baseHealth,
    severity: z.number().int().min(1).max(5),
    note: z.string().trim().min(1).max(500),
  }),
  z.object({
    recordType: z.literal("observation"),
    ...baseHealth,
    note: z.string().trim().min(1).max(500),
  }),
]);

export const healthListQuerySchema = z.object({
  type: z
    .enum([
      "blood_pressure",
      "blood_glucose",
      "heart_rate",
      "body_temperature",
      "weight",
      "symptom",
      "observation",
    ])
    .optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/* ------------------------------------------------------------------------- */
/* Reports                                                                   */
/* ------------------------------------------------------------------------- */

export const reportQuerySchema = z.object({
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  patientId: uuid.optional(),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type MedicineCreateInput = z.infer<typeof medicineCreateSchema>;
export type MedicineUpdateInput = z.infer<typeof medicineUpdateSchema>;
export type TimingInput = z.infer<typeof timingInputSchema>;
export type DoseConfirmInput = z.infer<typeof doseConfirmSchema>;
export type DoseCorrectInput = z.infer<typeof doseCorrectSchema>;
export type HealthRecordInput = z.infer<typeof healthRecordSchema>;
