import { createClient } from "@supabase/supabase-js";

import { buildServer } from "./api/server.js";
import { loadConfig } from "./config.js";
import { MemoryDb } from "./db/memoryDb.js";
import type { Db } from "./db/port.js";
import { SupabaseDb } from "./db/supabaseDb.js";
import { MemoryAuth, SupabaseAuth, type AuthService } from "./services/auth.js";
import { MemoryExtras, SupabaseExtras, type ExtraStore } from "./services/extras.js";

async function main(): Promise<void> {
  const config = loadConfig();

  let db: Db;
  let auth: AuthService;
  let extras: ExtraStore;

  if (config.dataMode === "supabase") {
    const key = config.supabaseServiceRoleKey ?? config.supabaseAnonKey!;
    if (!config.supabaseServiceRoleKey) {
      console.warn(
        "[medtrack] SUPABASE_SERVICE_ROLE_KEY is not set — the server will run under the anon key and Row Level Security. Set it for scheduled jobs.",
      );
    }
    const client = createClient(config.supabaseUrl!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const supabaseDb = new SupabaseDb(client);
    db = supabaseDb;
    // Auth verification uses the anon key + the caller's token; data access goes
    // through the server-side client above (authorisation is enforced in services
    // and, additionally, by RLS for any direct client access).
    auth = new SupabaseAuth(config.supabaseUrl!, config.supabaseAnonKey!, () => supabaseDb, supabaseDb);
    extras = new SupabaseExtras(client);
  } else {
    const memory = new MemoryDb();
    db = memory;
    auth = new MemoryAuth(memory);
    extras = new MemoryExtras();
    console.warn("[medtrack] DATA_MODE=memory — data is not persisted. For local development only.");
  }

  const server = buildServer({ db, auth, config, extras });
  await server.listen({ port: config.port, host: "0.0.0.0" });
  server.log.info(`MEDTRACK backend listening on :${config.port} (${config.dataMode})`);
}

main().catch((err) => {
  console.error("[medtrack] failed to start:", err);
  process.exit(1);
});
