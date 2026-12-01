import type { FastifyInstance, InjectOptions } from "fastify";

import { buildServer } from "../src/api/server.js";
import type { Config } from "../src/config.js";
import { MemoryDb } from "../src/db/memoryDb.js";
import { MemoryAuth } from "../src/services/auth.js";
import { addDays, localDateInTz } from "../src/time.js";

export interface TestApp {
  db: MemoryDb;
  server: FastifyInstance;
  config: Config;
  close: () => Promise<void>;
}

export function makeApp(): TestApp {
  const db = new MemoryDb();
  const auth = new MemoryAuth(db);
  const config: Config = {
    port: 0,
    supabaseUrl: null,
    supabaseAnonKey: null,
    supabaseServiceRoleKey: null,
    dataMode: "memory",
    defaultTimezone: "UTC",
    reminderSweepToken: "test-sweep-token",
    logLevel: "silent",
  };
  const server = buildServer({ db, auth, config });
  return { db, server, config, close: () => server.close() };
}

export interface ApiResponse<T = any> {
  status: number;
  body: T;
}

export async function api<T = any>(
  server: FastifyInstance,
  token: string | null,
  method: InjectOptions["method"],
  url: string,
  payload?: unknown,
): Promise<ApiResponse<T>> {
  const res = await server.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload !== undefined ? { payload: payload as InjectOptions["payload"] } : {}),
  });
  return { status: res.statusCode, body: res.json() as T };
}

export interface RegisteredUser {
  token: string;
  id: string;
  email: string;
}

export async function registerUser(
  server: FastifyInstance,
  opts: {
    email: string;
    password?: string;
    fullName?: string;
    role?: "patient" | "caregiver";
    timezone?: string;
  },
): Promise<RegisteredUser> {
  const res = await api(server, null, "POST", "/api/auth/register", {
    email: opts.email,
    password: opts.password ?? "secret12345",
    fullName: opts.fullName ?? "Test User",
    role: opts.role ?? "patient",
    timezone: opts.timezone ?? "UTC",
  });
  if (res.status !== 200) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { token: res.body.session.accessToken, id: res.body.user.id, email: opts.email };
}

export function todayUtc(): string {
  return localDateInTz(new Date(), "UTC");
}

export function yesterdayUtc(): string {
  return addDays(todayUtc(), -1);
}

export const dailyTimings = (times: string[], quantity = 1) =>
  times.map((timeOfDay) => ({
    timeOfDay,
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    quantity,
  }));
