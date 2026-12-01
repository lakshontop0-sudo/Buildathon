import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { ZodError } from "zod";

import { AppError, unauthenticated, validationError } from "../errors.js";
import type { Db } from "../db/port.js";
import type { Config } from "../config.js";
import type { Actor } from "../types.js";
import type { AuthService, AuthenticatedUser } from "../services/auth.js";
import { MedicineService } from "../services/medicines.js";
import { DoseService } from "../services/doses.js";
import { StockService } from "../services/stock.js";
import { ReminderService } from "../services/reminders.js";
import { CaregiverService } from "../services/caregivers.js";
import { HealthService } from "../services/health.js";
import { ReportService } from "../services/reports.js";
import { localDateInTz } from "../time.js";
import {
  caregiverInviteSchema,
  doseConfirmSchema,
  doseCorrectSchema,
  doseListQuerySchema,
  escalationRuleSchema,
  healthListQuerySchema,
  healthRecordSchema,
  medicineCreateSchema,
  medicineListQuerySchema,
  medicineUpdateSchema,
  refillSchema,
  reportQuerySchema,
  scheduleQuerySchema,
  signInSchema,
  signUpSchema,
  stockAdjustSchema,
  upcomingQuerySchema,
} from "../validation.js";

declare module "fastify" {
  interface FastifyRequest {
    actor?: AuthenticatedUser;
  }
}

export interface ServerDeps {
  db: Db;
  auth: AuthService;
  config: Config;
  now?: () => Date;
}

function parse<T>(schema: { parse: (v: unknown) => T }, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (err) {
    if (err instanceof ZodError) {
      throw validationError("Some fields need attention", err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })));
    }
    throw err;
  }
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const { db, auth, config } = deps;
  const now = deps.now ?? (() => new Date());

  const server = Fastify({
    logger: { level: config.logLevel },
    bodyLimit: 1_048_576,
  });

  const medicines = new MedicineService(db);
  const doses = new DoseService(db);
  const stock = new StockService(db);
  const reminders = new ReminderService(db);
  const caregivers = new CaregiverService(db);
  const health = new HealthService(db);
  const reports = new ReportService(db);

  const actorOf = (req: FastifyRequest): Actor => {
    if (!req.actor) throw unauthenticated();
    return { profile: req.actor.profile };
  };

  async function authenticate(req: FastifyRequest): Promise<void> {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthenticated();
    const token = header.slice("Bearer ".length).trim();
    req.actor = await auth.authenticate(token);
  }

  server.setErrorHandler((err, _req, reply: FastifyReply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({
        error: { code: err.code, message: err.message, details: err.details ?? null },
      });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) server.log.error({ err }, "unhandled error");
    return reply.status(status).send({
      error: {
        code: status >= 500 ? "INTERNAL" : "VALIDATION_ERROR",
        message: status >= 500 ? "Something went wrong on our side" : err.message,
        details: null,
      },
    });
  });

  /* --------------------------------------------------------------------- */
  /* Health check                                                          */
  /* --------------------------------------------------------------------- */
  server.get("/health", async () => ({
    status: "ok",
    dataMode: config.dataMode,
    time: now().toISOString(),
  }));

  /* --------------------------------------------------------------------- */
  /* Auth                                                                  */
  /* --------------------------------------------------------------------- */
  server.post("/api/auth/register", async (req) => {
    const input = parse(signUpSchema, req.body);
    return auth.signUp(input);
  });

  server.post("/api/auth/login", async (req) => {
    const input = parse(signInSchema, req.body);
    return auth.signIn(input);
  });

  server.post("/api/auth/refresh", async (req) => {
    const body = parse(
      { parse: (v: unknown) => v as { refreshToken?: string } },
      req.body ?? {},
    );
    if (!body.refreshToken) throw validationError("refreshToken is required");
    return { session: await auth.refresh(body.refreshToken) };
  });

  server.post("/api/auth/logout", { preHandler: authenticate }, async (req) => {
    const token = (req.headers.authorization ?? "").slice("Bearer ".length).trim();
    await auth.signOut(token);
    return { ok: true };
  });

  server.get("/api/auth/me", { preHandler: authenticate }, async (req) => {
    const user = req.actor!;
    return { id: user.id, email: user.email, profile: user.profile };
  });

  /* --------------------------------------------------------------------- */
  /* Medicines                                                             */
  /* --------------------------------------------------------------------- */
  server.get("/api/medicines", { preHandler: authenticate }, async (req) => {
    const q = parse(medicineListQuerySchema, req.query);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { medicines: await medicines.list(actorOf(req), patientId, q) };
  });

  server.get<{ Params: { id: string } }>("/api/medicines/:id", { preHandler: authenticate }, async (req) =>
    medicines.detail(actorOf(req), req.params.id),
  );

  server.post("/api/medicines", { preHandler: authenticate }, async (req) => {
    const input = parse(medicineCreateSchema, req.body);
    const patientId = String((req.body as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return medicines.create(actorOf(req), patientId, input);
  });

  server.put<{ Params: { id: string } }>("/api/medicines/:id", { preHandler: authenticate }, async (req) => {
    const input = parse(medicineUpdateSchema, req.body);
    return medicines.update(actorOf(req), req.params.id, input);
  });

  server.delete<{ Params: { id: string } }>("/api/medicines/:id", { preHandler: authenticate }, async (req) => {
    const result = await medicines.remove(actorOf(req), req.params.id);
    return { ok: true, ...result };
  });

  /* stock ---------------------------------------------------------------- */
  server.get<{ Params: { id: string } }>("/api/medicines/:id/stock", { preHandler: authenticate }, async (req) =>
    stock.summary(actorOf(req), req.params.id),
  );

  server.get<{ Params: { id: string } }>("/api/medicines/:id/ledger", { preHandler: authenticate }, async (req) => ({
    entries: await stock.ledger(actorOf(req), req.params.id),
  }));

  server.post<{ Params: { id: string } }>("/api/medicines/:id/refill", { preHandler: authenticate }, async (req) => {
    const input = parse(refillSchema, req.body);
    return stock.refill(actorOf(req), req.params.id, input.quantity, input.note);
  });

  server.post<{ Params: { id: string } }>(
    "/api/medicines/:id/stock-adjust",
    { preHandler: authenticate },
    async (req) => {
      const input = parse(stockAdjustSchema, req.body);
      return stock.adjust(actorOf(req), req.params.id, input.delta, input.note);
    },
  );

  /* --------------------------------------------------------------------- */
  /* Schedule                                                              */
  /* --------------------------------------------------------------------- */
  server.get("/api/schedules", { preHandler: authenticate }, async (req) => {
    const q = parse(scheduleQuerySchema, req.query);
    const actor = actorOf(req);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actor.profile.id);
    const tz = actor.profile.timezone;
    const date = q.date ?? localDateInTz(now(), tz);
    return {
      patientId,
      date,
      days: q.days,
      doses: await doses.dayView(actor, patientId, date, q.days),
    };
  });

  /* GET /api/schedules/published — upcoming published schedules per medicine */
  server.get("/api/schedules/published", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actor.profile.id);
    const list = await medicines.list(actor, patientId);
    const out = [];
    for (const medicine of list) {
      const detail = await medicines.detail(actor, medicine.id);
      out.push({ medicine: detail.medicine, timings: detail.timings, schedule: detail.schedule });
    }
    return { schedules: out };
  });

  /* --------------------------------------------------------------------- */
  /* Dose logs                                                             */
  /* --------------------------------------------------------------------- */
  server.get("/api/dose-logs", { preHandler: authenticate }, async (req) => {
    const q = parse(doseListQuerySchema, req.query);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { doses: await doses.list(actorOf(req), patientId, q) };
  });

  /** POST /api/dose-logs { doseId, status, note } — the spec's single record call. */
  server.post("/api/dose-logs", { preHandler: authenticate }, async (req) => {
    const body = parse(
      { parse: (v: unknown) => v as Record<string, unknown> },
      req.body ?? {},
    );
    const doseId = body.doseId;
    if (typeof doseId !== "string") throw validationError("doseId is required");
    const input = parse(doseConfirmSchema, body);
    return doses.confirm(actorOf(req), doseId, input);
  });

  server.post<{ Params: { id: string } }>("/api/dose-logs/:id/confirm", { preHandler: authenticate }, async (req) => {
    const input = parse(doseConfirmSchema, req.body);
    return doses.confirm(actorOf(req), req.params.id, input);
  });

  server.post<{ Params: { id: string } }>("/api/dose-logs/:id/correct", { preHandler: authenticate }, async (req) => {
    const input = parse(doseCorrectSchema, req.body);
    return doses.correct(actorOf(req), req.params.id, input);
  });

  server.get<{ Params: { id: string } }>("/api/dose-logs/:id/history", { preHandler: authenticate }, async (req) => ({
    history: await doses.history(actorOf(req), req.params.id),
  }));

  /* --------------------------------------------------------------------- */
  /* Reminders                                                             */
  /* --------------------------------------------------------------------- */
  server.get("/api/reminders/upcoming", { preHandler: authenticate }, async (req) => {
    const q = parse(upcomingQuerySchema, req.query);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { doses: await reminders.upcoming(actorOf(req), patientId, q.withinMinutes) };
  });

  server.get("/api/reminders/overdue", { preHandler: authenticate }, async (req) => {
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { doses: await reminders.overdue(actorOf(req), patientId) };
  });

  server.get("/api/reminders/rules", { preHandler: authenticate }, async (req) => {
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return reminders.getRule(patientId);
  });

  server.put("/api/reminders/rules", { preHandler: authenticate }, async (req) => {
    const input = parse(escalationRuleSchema, req.body);
    const actor = actorOf(req);
    const patientId = String((req.body as Record<string, unknown>).patientId ?? actor.profile.id);
    return reminders.setRule(actor, patientId, input);
  });

  /** Called by a cron job / Supabase Edge Function — not by the browser. */
  server.post("/internal/reminders/sweep", async (req, reply) => {
    if (!config.reminderSweepToken) {
      return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Not enabled" } });
    }
    const token = req.headers["x-sweep-token"];
    if (token !== config.reminderSweepToken) {
      return reply.status(401).send({ error: { code: "UNAUTHENTICATED", message: "Invalid token" } });
    }
    return reminders.sweep(now());
  });

  /* --------------------------------------------------------------------- */
  /* Caregivers                                                            */
  /* --------------------------------------------------------------------- */
  server.get("/api/caregiver/patients", { preHandler: authenticate }, async (req) => ({
    patients: await caregivers.patients(actorOf(req)),
  }));

  server.get<{ Params: { id: string } }>(
    "/api/caregiver/patients/:id/schedule",
    { preHandler: authenticate },
    async (req) => {
      const q = parse(scheduleQuerySchema, req.query);
      const actor = actorOf(req);
      const patient = await db.getProfile(req.params.id);
      const tz = patient?.timezone ?? actor.profile.timezone;
      const date = q.date ?? localDateInTz(now(), tz);
      return { date, days: q.days, doses: await caregivers.patientSchedule(actor, req.params.id, date, q.days) };
    },
  );

  server.get<{ Params: { id: string } }>(
    "/api/caregiver/patients/:id/doses",
    { preHandler: authenticate },
    async (req) => {
      const q = parse(doseListQuerySchema, req.query);
      return { doses: await caregivers.patientDoses(actorOf(req), req.params.id, q) };
    },
  );

  server.post<{ Params: { id: string } }>(
    "/api/caregiver/doses/:id/confirm",
    { preHandler: authenticate },
    async (req) => {
      const input = parse(doseConfirmSchema, req.body);
      return caregivers.confirm(actorOf(req), req.params.id, input);
    },
  );

  server.get("/api/caregiver/activity", { preHandler: authenticate }, async (req) => {
    const raw = req.query as Record<string, unknown>;
    return {
      activity: await caregivers.activity(actorOf(req), {
        patientId: typeof raw.patientId === "string" ? raw.patientId : undefined,
        from: typeof raw.from === "string" ? raw.from : undefined,
        to: typeof raw.to === "string" ? raw.to : undefined,
        limit: raw.limit ? Number(raw.limit) : 200,
      }),
    };
  });

  server.post("/api/caregiver/assignments", { preHandler: authenticate }, async (req) => {
    const input = parse(caregiverInviteSchema, req.body);
    const raw = req.body as Record<string, unknown>;
    const patientId = String(raw.patientId ?? actorOf(req).profile.id);
    const caregiverId = String(raw.caregiverId ?? "");
    if (!caregiverId) throw validationError("caregiverId is required");
    void input.caregiverEmail;
    return caregivers.assign(actorOf(req), patientId, caregiverId, {
      relationship: input.relationship,
      canConfirm: input.canConfirm,
    });
  });

  server.delete<{ Params: { id: string } }>(
    "/api/caregiver/assignments/:id",
    { preHandler: authenticate },
    async (req) => caregivers.revoke(actorOf(req), req.params.id),
  );

  /* --------------------------------------------------------------------- */
  /* Health records                                                        */
  /* --------------------------------------------------------------------- */
  server.get("/api/health-records", { preHandler: authenticate }, async (req) => {
    const q = parse(healthListQuerySchema, req.query);
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { records: await health.list(actorOf(req), patientId, q) };
  });

  server.get("/api/health-records/latest", { preHandler: authenticate }, async (req) => {
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { latest: await health.latest(actorOf(req), patientId) };
  });

  server.post("/api/health-records", { preHandler: authenticate }, async (req) => {
    const input = parse(healthRecordSchema, req.body);
    const patientId = String((req.body as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return health.create(actorOf(req), patientId, input);
  });

  /* --------------------------------------------------------------------- */
  /* Reports                                                               */
  /* --------------------------------------------------------------------- */
  server.get("/api/reports", { preHandler: authenticate }, async (req) => {
    const q = parse(reportQuerySchema, req.query);
    const actor = actorOf(req);
    const patientId = q.patientId ?? actor.profile.id;
    const tz = actor.profile.timezone;
    const today = localDateInTz(now(), tz);
    const from = q.from ?? localDateInTz(new Date(now().getTime() - 27 * 86_400_000), tz);
    const to = q.to ?? today;
    return reports.adherence(actor, patientId, from, to);
  });

  server.get("/api/reports/stock", { preHandler: authenticate }, async (req) => {
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { stock: await reports.stockReport(actorOf(req), patientId) };
  });

  server.get("/api/reports/refill-alerts", { preHandler: authenticate }, async (req) => {
    const patientId = String((req.query as Record<string, unknown>).patientId ?? actorOf(req).profile.id);
    return { alerts: await reports.refillAlerts(actorOf(req), patientId) };
  });

  return server;
}
