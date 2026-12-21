import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pin the file-tracing root to this project (a stray lockfile in a parent
  // directory otherwise makes Next guess a workspace root and warn).
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
  // The saved-sessions store applies the SQL migrations in drizzle/ at runtime;
  // make sure they ship with the server bundles that open the database.
  outputFileTracingIncludes: {
    "/api/saved-sessions": ["./drizzle/**/*"],
    "/api/saved-sessions/[id]": ["./drizzle/**/*"],
    "/s/[id]": ["./drizzle/**/*"],
  },
};

export default nextConfig;
