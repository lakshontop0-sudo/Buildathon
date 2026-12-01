import { randomUUID } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { AppError, conflict, unauthenticated, validationError } from "../errors.js";
import type { Profile, UserRole } from "../types.js";
import type { Db } from "../db/port.js";

export interface AuthSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  profile: Profile;
}

export interface AuthResult {
  session: AuthSession | null;
  user: { id: string; email: string };
  profile: Profile;
  /** True when the project requires email confirmation before sign-in works. */
  emailConfirmationRequired: boolean;
}

export interface AuthService {
  signUp(input: {
    email: string;
    password: string;
    fullName: string;
    role: "patient" | "caregiver";
    timezone?: string;
  }): Promise<AuthResult>;
  signIn(input: { email: string; password: string }): Promise<AuthResult>;
  refresh(refreshToken: string): Promise<AuthSession>;
  signOut(accessToken: string): Promise<void>;
  /** Verifies the bearer token and returns the caller's profile. */
  authenticate(accessToken: string): Promise<AuthenticatedUser>;
}

/* ------------------------------------------------------------------------- */
/* Supabase Auth                                                             */
/* ------------------------------------------------------------------------- */

export class SupabaseAuth implements AuthService {
  /** Anonymous client for auth calls; per-user clients for profile reads. */
  constructor(
    private readonly url: string,
    private readonly anonKey: string,
    private readonly dbForToken: (token: string) => Db,
    private readonly profiles: Db,
  ) {}

  private anonClient(): SupabaseClient {
    return createClient(this.url, this.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async signUp(input: {
    email: string;
    password: string;
    fullName: string;
    role: "patient" | "caregiver";
    timezone?: string;
  }): Promise<AuthResult> {
    const client = this.anonClient();
    const { data, error } = await client.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { full_name: input.fullName, role: input.role } },
    });
    if (error) {
      if (/already registered/i.test(error.message)) {
        throw conflict("An account with this email already exists");
      }
      throw validationError(error.message);
    }
    if (!data.user) throw new AppError("INTERNAL", "Registration failed");

    const profile = await this.ensureProfile(data.user.id, data.user.email ?? input.email, {
      fullName: input.fullName,
      role: input.role,
      timezone: input.timezone,
    });

    const session: AuthSession | null = data.session
      ? {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token ?? null,
          expiresAt: data.session.expires_at ?? null,
        }
      : null;

    return {
      session,
      user: { id: data.user.id, email: data.user.email ?? input.email },
      profile,
      emailConfirmationRequired: !data.session,
    };
  }

  /** Creates the profile row if the trigger hasn't (idempotent). */
  async ensureProfile(
    id: string,
    email: string,
    seed: { fullName: string; role: UserRole; timezone?: string },
  ): Promise<Profile> {
    const existing = await this.profiles.getProfile(id);
    if (existing) return existing;
    const now = new Date().toISOString();
    try {
      return await this.profiles.insertProfile({
        id,
        fullName: seed.fullName || email,
        role: seed.role,
        phone: null,
        timezone: seed.timezone ?? "UTC",
        createdAt: now,
        updatedAt: now,
      });
    } catch {
      const again = await this.profiles.getProfile(id);
      if (again) return again;
      throw new AppError("INTERNAL", "Could not create the user profile");
    }
  }

  async signIn(input: { email: string; password: string }): Promise<AuthResult> {
    const client = this.anonClient();
    const { data, error } = await client.auth.signInWithPassword(input);
    if (error || !data.session) {
      throw unauthenticated("Invalid email or password");
    }
    const profile = await this.ensureProfile(data.user.id, data.user.email ?? input.email, {
      fullName: (data.user.user_metadata?.full_name as string | undefined) ?? "",
      role: ((data.user.user_metadata?.role as UserRole | undefined) ?? "patient"),
    });
    return {
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token ?? null,
        expiresAt: data.session.expires_at ?? null,
      },
      user: { id: data.user.id, email: data.user.email ?? input.email },
      profile,
      emailConfirmationRequired: false,
    };
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const client = this.anonClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session) throw unauthenticated("Session expired, please sign in again");
    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token ?? null,
      expiresAt: data.session.expires_at ?? null,
    };
  }

  async signOut(accessToken: string): Promise<void> {
    const client = createClient(this.url, this.anonKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await client.auth.signOut();
  }

  async authenticate(accessToken: string): Promise<AuthenticatedUser> {
    const client = createClient(this.url, this.anonKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) throw unauthenticated("Your session is not valid, please sign in again");

    const db = this.dbForToken(accessToken);
    const profile =
      (await db.getProfile(data.user.id)) ??
      (await this.ensureProfile(data.user.id, data.user.email ?? "", {
        fullName: (data.user.user_metadata?.full_name as string | undefined) ?? "",
        role: ((data.user.user_metadata?.role as UserRole | undefined) ?? "patient"),
      }));

    return { id: data.user.id, email: data.user.email ?? "", profile };
  }
}

/* ------------------------------------------------------------------------- */
/* In-memory auth (local development and tests only)                         */
/* ------------------------------------------------------------------------- */

export class MemoryAuth implements AuthService {
  private users = new Map<string, { id: string; email: string; password: string; profile: Profile }>();
  private tokens = new Map<string, string>(); // token -> userId

  constructor(private readonly db: Db) {}

  async signUp(input: {
    email: string;
    password: string;
    fullName: string;
    role: "patient" | "caregiver";
    timezone?: string;
  }): Promise<AuthResult> {
    const email = input.email.toLowerCase();
    if ([...this.users.values()].some((u) => u.email === email)) {
      throw conflict("An account with this email already exists");
    }
    const now = new Date().toISOString();
    const profile: Profile = {
      id: randomUUID(),
      fullName: input.fullName,
      role: input.role,
      phone: null,
      timezone: input.timezone ?? "UTC",
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insertProfile(profile);
    this.users.set(profile.id, { id: profile.id, email, password: input.password, profile });
    return {
      session: this.issue(profile.id),
      user: { id: profile.id, email },
      profile,
      emailConfirmationRequired: false,
    };
  }

  async signIn(input: { email: string; password: string }): Promise<AuthResult> {
    const email = input.email.toLowerCase();
    const user = [...this.users.values()].find((u) => u.email === email);
    if (!user || user.password !== input.password) {
      throw unauthenticated("Invalid email or password");
    }
    return {
      session: this.issue(user.id),
      user: { id: user.id, email },
      profile: user.profile,
      emailConfirmationRequired: false,
    };
  }

  async refresh(refreshToken: string): Promise<AuthSession> {
    const userId = this.tokens.get(refreshToken);
    if (!userId) throw unauthenticated("Session expired, please sign in again");
    return this.issue(userId);
  }

  async signOut(accessToken: string): Promise<void> {
    this.tokens.delete(accessToken);
  }

  async authenticate(accessToken: string): Promise<AuthenticatedUser> {
    const userId = this.tokens.get(accessToken);
    if (!userId) throw unauthenticated("Your session is not valid, please sign in again");
    const user = this.users.get(userId);
    if (!user) throw unauthenticated("Your session is not valid, please sign in again");
    return { id: user.id, email: user.email, profile: user.profile };
  }

  private issue(userId: string): AuthSession {
    const accessToken = randomUUID();
    const refreshToken = randomUUID();
    this.tokens.set(accessToken, userId);
    this.tokens.set(refreshToken, userId);
    return { accessToken, refreshToken, expiresAt: null };
  }
}
