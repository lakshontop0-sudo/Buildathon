/**
 * Runtime configuration.
 *
 * Secrets are read from the server environment only — they are never bundled
 * into frontend code. The anon key is safe for the frontend to hold (RLS
 * enforces access); the service-role key must stay server-side.
 */

export interface Config {
  port: number;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supabaseServiceRoleKey: string | null;
  /** "memory" runs the API against an in-memory store — dev and tests only. */
  dataMode: "supabase" | "memory";
  defaultTimezone: string;
  /** Shared secret for the reminder sweep endpoint called by a cron/Edge Function. */
  reminderSweepToken: string | null;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const supabaseUrl = env.SUPABASE_URL?.trim() || null;
  const supabaseAnonKey = env.SUPABASE_ANON_KEY?.trim() || null;
  const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;

  const requested = (env.DATA_MODE ?? "").trim().toLowerCase();
  const dataMode: Config["dataMode"] =
    requested === "memory" ? "memory" : requested === "supabase" ? "supabase" : supabaseUrl ? "supabase" : "memory";

  if (dataMode === "supabase" && (!supabaseUrl || !supabaseAnonKey)) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_ANON_KEY are required when DATA_MODE=supabase",
    );
  }

  return {
    port: Number(env.PORT ?? 4000),
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    dataMode,
    defaultTimezone: env.DEFAULT_TIMEZONE?.trim() || "UTC",
    reminderSweepToken: env.REMINDER_SWEEP_TOKEN?.trim() || null,
    logLevel: env.LOG_LEVEL?.trim() || "info",
  };
}
