import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit config — used only to generate migrations (`npm run db:generate`)
 * and for `npm run db:studio`. The app applies migrations itself on first use.
 */
export default defineConfig({
  dialect: "turso",
  schema: "./src/services/storage/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env["DATABASE_URL"] || "file:.data/run-workout-finder.db",
    ...(process.env["DATABASE_AUTH_TOKEN"]
      ? { authToken: process.env["DATABASE_AUTH_TOKEN"] }
      : {}),
  },
});
