import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { createClient, type Client } from "@libsql/client";
import { and, desc, eq } from "drizzle-orm";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
  type NewSavedSession,
  type Result,
  type SavedSession,
  type SavedSessionSummary,
  type SessionPlan,
  type SessionStore,
  appError,
  describeSessionPlan,
  err,
  ok,
} from "@/core";
import { savedSessions, type SavedSessionRow } from "./schema";

/** Where `drizzle-kit generate` writes migrations (see drizzle.config.ts). */
export const MIGRATIONS_FOLDER = join(process.cwd(), "drizzle");

export interface LibsqlConfig {
  /** `file:path.db`, `:memory:`, or a remote `libsql://…` (e.g. Turso) URL. */
  url: string;
  authToken?: string;
}

/**
 * `SessionStore` backed by libSQL: a local SQLite file in development, a
 * hosted libSQL database (Turso) in deployment — same code, different URL.
 *
 * Pending migrations are applied once, lazily, on first use. Storage failures
 * come back as `storage_unavailable` rather than throwing.
 */
export class LibsqlSessionStore implements SessionStore {
  private readonly client: Client;
  private readonly db: LibSQLDatabase;
  private ready: Promise<void> | undefined;

  constructor(cfg: LibsqlConfig) {
    ensureLocalDir(cfg.url);
    this.client = createClient({
      url: cfg.url,
      ...(cfg.authToken ? { authToken: cfg.authToken } : {}),
    });
    this.db = drizzle(this.client);
  }

  /** Apply pending migrations (memoised; retried after a failure). */
  init(): Promise<void> {
    if (!this.ready) {
      this.ready = migrate(this.db, { migrationsFolder: MIGRATIONS_FOLDER }).catch((e) => {
        this.ready = undefined;
        throw e;
      });
    }
    return this.ready;
  }

  close(): void {
    this.client.close();
  }

  async save(input: NewSavedSession): Promise<Result<SavedSession>> {
    return this.run("save session", async () => {
      const row: SavedSessionRow = {
        id: input.id,
        ownerKeyHash: input.ownerKeyHash,
        name: input.name,
        createdAt: input.createdAt,
        distanceMeters: Math.round(input.plan.totals.distanceMeters),
        estimatedDurationSeconds: Math.round(input.plan.totals.estimatedDurationSeconds),
        description: describeSessionPlan(input.plan),
        planJson: JSON.stringify(input.plan),
      };
      await this.db.insert(savedSessions).values(row);
      return { ...toSummary(row), plan: input.plan };
    });
  }

  async get(id: string): Promise<Result<SavedSession | null>> {
    return this.run("load session", async () => {
      const rows = await this.db
        .select()
        .from(savedSessions)
        .where(eq(savedSessions.id, id))
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      return { ...toSummary(row), plan: JSON.parse(row.planJson) as SessionPlan };
    });
  }

  async listByOwner(ownerKeyHash: string, limit: number): Promise<Result<SavedSessionSummary[]>> {
    return this.run("list sessions", async () => {
      const rows = await this.db
        .select({
          id: savedSessions.id,
          name: savedSessions.name,
          createdAt: savedSessions.createdAt,
          distanceMeters: savedSessions.distanceMeters,
          estimatedDurationSeconds: savedSessions.estimatedDurationSeconds,
          description: savedSessions.description,
        })
        .from(savedSessions)
        .where(eq(savedSessions.ownerKeyHash, ownerKeyHash))
        .orderBy(desc(savedSessions.createdAt))
        .limit(limit);
      return rows;
    });
  }

  async delete(id: string, ownerKeyHash: string): Promise<Result<boolean>> {
    return this.run("delete session", async () => {
      const deleted = await this.db
        .delete(savedSessions)
        .where(and(eq(savedSessions.id, id), eq(savedSessions.ownerKeyHash, ownerKeyHash)))
        .returning({ id: savedSessions.id });
      return deleted.length > 0;
    });
  }

  private async run<T>(what: string, fn: () => Promise<T>): Promise<Result<T>> {
    try {
      await this.init();
      return ok(await fn());
    } catch (e) {
      return err(appError("storage_unavailable", `Could not ${what}.`, e));
    }
  }
}

function toSummary(row: SavedSessionRow): SavedSessionSummary {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    distanceMeters: row.distanceMeters,
    estimatedDurationSeconds: row.estimatedDurationSeconds,
    description: row.description,
  };
}

/** libSQL won't create the parent directory of a local `file:` database. */
function ensureLocalDir(url: string): void {
  if (!url.startsWith("file:")) return;
  const path = url.slice("file:".length);
  if (!path) return;
  const abs = isAbsolute(path) ? path : resolve(process.cwd(), path);
  mkdirSync(dirname(abs), { recursive: true });
}
