import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Database schema (SQLite / libSQL). Change it here, then run
 * `npm run db:generate` to write a migration into `drizzle/`. Migrations are
 * applied automatically on first use (see `libsql-session-store.ts`).
 */
export const savedSessions = sqliteTable(
  "saved_sessions",
  {
    /** Unguessable random id (the share-link capability). */
    id: text("id").primaryKey(),
    /** SHA-256 of the browser's anonymous owner key — never the key itself. */
    ownerKeyHash: text("owner_key_hash").notNull(),
    name: text("name").notNull(),
    /** Epoch ms. */
    createdAt: integer("created_at").notNull(),
    // Denormalised from the plan so listing never parses plan JSON.
    distanceMeters: integer("distance_meters").notNull(),
    estimatedDurationSeconds: integer("estimated_duration_seconds").notNull(),
    description: text("description").notNull(),
    /** The full `SessionPlan`, JSON-encoded. */
    planJson: text("plan_json").notNull(),
  },
  (t) => [index("saved_sessions_owner_created_idx").on(t.ownerKeyHash, t.createdAt)],
);

export type SavedSessionRow = typeof savedSessions.$inferSelect;
