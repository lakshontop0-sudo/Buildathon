/**
 * Routes added on top of the original API: profile editing, prescriptions,
 * the audit trail, notifications, data export and the assistant.
 *
 * They follow the same conventions as the rest of the API: bearer auth on every
 * route, the same error envelope, and the same "do not leak other people's
 * records" behaviour (403 for anything outside your access).
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import type { Db } from "../db/port.js";
import type { Actor } from "../types.js";
import type { ReminderService } from "../services/reminders.js";
import type { ReportService } from "../services/reports.js";
import type { StockService } from "../services/stock.js";
import type { Config } from "../config.js";
import { assertPatientAccess } from "../services/access.js";
import { forbidden, notFound, validationError } from "../errors.js";
import { localDateInTz } from "../time.js";
import type { AuditEntry, ExtraStore, Prescription } from "../services/extras.js";
import { allowAssistantCall } from "../services/extras.js";
import {
  answerLocally, answerWithLlm, buildContext, detectLocale, type Locale,
} from "../services/assistant.js";

export interface ExtraDeps {
  db: Db;
  extras: ExtraStore;
  config: Config;
  reminders: ReminderService;
  reports: ReportService;
  stock: StockService;
  actorOf(req: FastifyRequest): Actor;
  authenticate(req: FastifyRequest): Promise<void>;
  now(): Date;
}

const auth = { preHandler: async (req: FastifyRequest, _reply: FastifyReply) => { void _reply; } };

const patientIdQuery = z.object({ patientId: z.string().uuid().optional() });

const prescriptionSchema = z.object({
  patientId: z.string().uuid().optional(),
  medicineId: z.string().uuid().nullable().optional(),
  doctorName: z.string().trim().min(1).max(120).optional(),
  hospital: z.string().trim().max(160).optional(),
  prescriptionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(2000).optional(),
  fileName: z.string().trim().max(200).optional(),
});

const profileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  timezone: z.string().trim().max(64).optional(),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(600),
  locale: z.enum(["en", "hi", "kn"]).optional(),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(1200),
  })).max(8).optional(),
});

function parse<T>(schema: { parse: (v: unknown) => T }, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (err: any) {
    throw validationError("Some fields need attention", (err?.issues ?? []).map((i: any) => ({
      path: i.path.join("."),
      message: i.message,
    })));
  }
}

const validTimeZone = (tz: string): boolean => {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
};

export function registerExtraRoutes(server: FastifyInstance, deps: ExtraDeps): void {
  const { db, extras, config, reminders, reports, stock, actorOf, authenticate } = deps;

  /* --------------------------------------------------------------- profile */
  server.put("/api/auth/me", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const body = parse(profileSchema, req.body ?? {});
    if (body.timezone && !validTimeZone(body.timezone)) {
      throw validationError("Some fields need attention", [{ path: "timezone", message: "Not a valid IANA timezone" }]);
    }
    const patch: Record<string, unknown> = {};
    if (body.fullName !== undefined) patch.fullName = body.fullName;
    if (body.phone !== undefined) patch.phone = body.phone;
    if (body.timezone !== undefined) patch.timezone = body.timezone;
    if (!Object.keys(patch).length) throw validationError("Nothing to update");

    const profile = await db.updateProfile(actor.profile.id, patch as any);
    return { profile };
  });

  /* --------------------------------------------------------- prescriptions */
  server.get("/api/prescriptions", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const q = parse(patientIdQuery, req.query ?? {});
    const patientId = q.patientId ?? actor.profile.id;
    await assertPatientAccess(db, actor, patientId);
    return { prescriptions: await extras.listPrescriptions(patientId) };
  });

  server.post("/api/prescriptions", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const body = parse(prescriptionSchema, req.body ?? {});
    const patientId = body.patientId ?? actor.profile.id;
    await assertPatientAccess(db, actor, patientId);
    if (actor.profile.role === "caregiver" && actor.profile.id !== patientId) {
      throw forbidden("A caregiver can view prescriptions but not add them");
    }
    if (body.medicineId) {
      const med = await db.getMedicine(body.medicineId);
      if (!med || med.patientId !== patientId) throw notFound("Medicine not found");
    }

    const record: Prescription = {
      id: randomUUID(),
      patientId,
      medicineId: body.medicineId ?? null,
      doctorName: body.doctorName ?? null,
      hospital: body.hospital ?? null,
      prescriptionDate: body.prescriptionDate,
      notes: body.notes ?? null,
      fileName: body.fileName ?? null,
      createdBy: actor.profile.id,
      createdAt: new Date().toISOString(),
    };
    return { prescription: await extras.insertPrescription(record) };
  });

  server.delete<{ Params: { id: string } }>("/api/prescriptions/:id", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const ok = await extras.deletePrescription(actor.profile.id, req.params.id);
    if (!ok) throw notFound("Prescription not found");
    return { ok: true };
  });

  /* ----------------------------------------------------------------- audit */
  server.get("/api/audit-logs", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const limit = Math.min(Number((req.query as any)?.limit ?? 100) || 100, 300);
    const entries = await extras.listAudit(actor.profile.id, limit);
    return { entries };
  });

  /* --------------------------------------------------------- notifications */
  server.get("/api/notifications", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const profile = actor.profile;
    const tz = profile.timezone || "UTC";
    const items: {
      id: string; type: string; severity: "info" | "warning" | "danger";
      title: string; body: string; at: string; read: boolean;
    }[] = [];

    if (profile.role !== "caregiver") {
      const [overdue, alerts] = await Promise.all([
        reminders.overdue(actor, profile.id).catch(() => []),
        reports.refillAlerts(actor, profile.id).catch(() => []),
      ]);
      for (const d of overdue) {
        items.push({
          id: `overdue:${d.id}:${d.scheduledFor}`,
          type: "overdue_dose",
          severity: "danger",
          title: `${d.medicineName} is overdue`,
          body: `Scheduled for ${new Date(d.scheduledFor).toISOString()} — still unconfirmed.`,
          at: d.scheduledFor,
          read: false,
        });
      }
      for (const a of alerts) {
        items.push({
          id: `stock:${a.medicineId}`,
          type: "low_stock",
          severity: "warning",
          title: `${a.name} is running low`,
          body: `${a.remaining} ${a.unit} left${a.daysRemaining != null ? ` — about ${a.daysRemaining} days` : ""}.`,
          at: new Date().toISOString(),
          read: false,
        });
      }
      const upcoming = await reminders.upcoming(actor, profile.id, 240).catch(() => []);
      for (const d of upcoming.slice(0, 3)) {
        items.push({
          id: `upcoming:${d.id}:${d.scheduledFor}`,
          type: "upcoming_dose",
          severity: "info",
          title: `${d.medicineName} due at ${new Date(d.scheduledFor).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz })}`,
          body: d.slotLabel ? `${d.slotLabel} dose` : "Next dose",
          at: d.scheduledFor,
          read: false,
        });
      }
    }

    const readIds = new Set(await extras.getReadIds(profile.id));
    const withRead = items.map((i) => ({ ...i, read: readIds.has(i.id) }));
    withRead.sort((a, b) => (a.at < b.at ? 1 : -1));

    return {
      notifications: withRead,
      unread: withRead.filter((i) => !i.read).length,
      today: localDateInTz(deps.now(), tz),
    };
  });

  server.post("/api/notifications/read", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const body = parse(z.object({ ids: z.array(z.string().max(200)).max(100) }), req.body ?? {});
    await extras.markRead(actor.profile.id, body.ids);
    return { ok: true, marked: body.ids.length };
  });

  /* ---------------------------------------------------------------- export */
  server.get("/api/export", { preHandler: authenticate }, async (req, reply) => {
    const actor = actorOf(req);
    const id = actor.profile.id;
    const [medicines, doses, health, prescriptions, audit] = await Promise.all([
      db.listMedicines(id, { includeInactive: true }).catch(() => []),
      db.listDoses({ patientId: id, limit: 1000, currentOnly: false }).catch(() => []),
      db.listHealthRecords({ patientId: id, limit: 1000 }).catch(() => []),
      extras.listPrescriptions(id).catch(() => []),
      extras.listAudit(id, 500).catch(() => []),
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      format: "medtrack-export-v1",
      profile: actor.profile,
      medicines,
      doses,
      healthRecords: health,
      prescriptions,
      audit: audit.map(({ metadata, ...rest }: AuditEntry) => ({ ...rest, metadata })),
    };
    reply.header("Content-Disposition", `attachment; filename="medtrack-${id}-${payload.exportedAt.slice(0, 10)}.json"`);
    reply.header("Content-Type", "application/json");
    return payload;
  });

  /* ------------------------------------------------------------- assistant */
  server.post("/api/assistant/chat", { preHandler: authenticate }, async (req) => {
    const actor = actorOf(req);
    const body = parse(chatSchema, req.body ?? {});
    if (!allowAssistantCall(actor.profile.id)) {
      throw forbidden("Too many messages — give me a minute.");
    }

    const locale: Locale = body.locale ?? detectLocale(body.message, "en");
    const ctx = await buildContext(actor.profile, locale, {
      db, reminders, reports, stock,
    });

    let replyText: string | null = null;
    let source: "llm" | "local" = "local";

    if (config.assistantApiKey) {
      replyText = await answerWithLlm(body.message, ctx, {
        provider: config.assistantProvider,
        apiKey: config.assistantApiKey,
        model: config.assistantModel,
        baseUrl: config.assistantBaseUrl ?? undefined,
      }, body.history ?? []);
      if (replyText) source = "llm";
    }

    const local = answerLocally(body.message, ctx);
    return {
      reply: replyText ?? local.reply,
      locale,
      intent: local.intent,
      suggestions: local.suggestions,
      source: replyText ? source : "local",
      context: {
        today: ctx.totals,
        adherence: ctx.adherence,
        nextDose: ctx.nextDose,
      },
    };
  });
}
