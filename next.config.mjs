import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pin the file-tracing root to this project (a stray lockfile in a parent
  // directory otherwise makes Next guess a workspace root and warn).
  outputFileTracingRoot: dirname(fileURLToPath(import.meta.url)),
  // Phase 0/1: no image domains, rewrites, or custom webpack config yet.
};

export default nextConfig;
