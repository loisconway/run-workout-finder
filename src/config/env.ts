/**
 * Typed, validated access to environment configuration. Server-only — never
 * import this into a client component. Values are read once and frozen.
 *
 * Phase 0 keeps validation light: it fills defaults and coerces numbers, and
 * only throws for values that are structurally wrong (not merely absent).
 */

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

function optionalStr(name: string): string | undefined {
  const v = process.env[name];
  return v === undefined || v === "" ? undefined : v;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) {
    throw new Error(`Env ${name} must be an integer, got: ${JSON.stringify(raw)}`);
  }
  return n;
}

export interface AppConfig {
  osm: {
    overpassUrl: string;
    userAgent: string;
    overpassTimeoutMs: number;
    nominatimUrl: string;
  };
  elevation: {
    provider: string;
    url: string;
    dataset: string;
  };
  map: {
    tileProvider: string;
    styleUrl: string | undefined;
    apiKey: string | undefined;
  };
  cache: {
    driver: "memory" | "fs" | "kv";
    ttlSeconds: number;
  };
  routing: {
    provider: string | undefined;
    url: string | undefined;
    apiKey: string | undefined;
  };
  ai: {
    anthropicApiKey: string | undefined;
  };
  database: {
    /** libSQL URL: `file:…` locally, `libsql://…` (e.g. Turso) when hosted. */
    url: string;
    authToken: string | undefined;
  };
  rateLimit: {
    sessionMax: number;
    sessionWindowSeconds: number;
    geocodeMax: number;
    geocodeWindowSeconds: number;
    savedSessionsMax: number;
    savedSessionsWindowSeconds: number;
  };
}

function readConfig(): AppConfig {
  const driver = str("GEO_CACHE_DRIVER", "memory");
  if (driver !== "memory" && driver !== "fs" && driver !== "kv") {
    throw new Error(`GEO_CACHE_DRIVER must be memory|fs|kv, got: ${driver}`);
  }
  return {
    osm: {
      overpassUrl: str("OSM_OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
      userAgent: str(
        "OSM_HTTP_USER_AGENT",
        "run-workout-finder/0.0 (dev; set OSM_HTTP_USER_AGENT)",
      ),
      overpassTimeoutMs: int("OSM_OVERPASS_TIMEOUT_MS", 25_000),
      nominatimUrl: str("OSM_NOMINATIM_URL", "https://nominatim.openstreetmap.org"),
    },
    elevation: {
      provider: str("ELEVATION_PROVIDER", "open-topo-data"),
      url: str("ELEVATION_URL", "https://api.opentopodata.org/v1"),
      dataset: str("ELEVATION_DATASET", "aster30m"),
    },
    map: {
      tileProvider: str("MAP_TILE_PROVIDER", "maptiler"),
      styleUrl: optionalStr("MAP_STYLE_URL"),
      apiKey: optionalStr("MAP_TILE_API_KEY"),
    },
    cache: {
      driver,
      ttlSeconds: int("GEO_CACHE_TTL_SECONDS", 86_400),
    },
    routing: {
      provider: optionalStr("ROUTING_PROVIDER"),
      url: optionalStr("ROUTING_URL"),
      apiKey: optionalStr("ROUTING_API_KEY"),
    },
    ai: {
      anthropicApiKey: optionalStr("ANTHROPIC_API_KEY"),
    },
    database: {
      url: str("DATABASE_URL", "file:.data/run-workout-finder.db"),
      authToken: optionalStr("DATABASE_AUTH_TOKEN"),
    },
    rateLimit: {
      sessionMax: int("RATE_LIMIT_SESSION_MAX", 20),
      sessionWindowSeconds: int("RATE_LIMIT_SESSION_WINDOW_SECONDS", 60),
      geocodeMax: int("RATE_LIMIT_GEOCODE_MAX", 60),
      geocodeWindowSeconds: int("RATE_LIMIT_GEOCODE_WINDOW_SECONDS", 60),
      savedSessionsMax: int("RATE_LIMIT_SAVED_SESSIONS_MAX", 30),
      savedSessionsWindowSeconds: int("RATE_LIMIT_SAVED_SESSIONS_WINDOW_SECONDS", 60),
    },
  };
}

let cached: AppConfig | undefined;

export function getConfig(): AppConfig {
  if (!cached) cached = Object.freeze(readConfig());
  return cached;
}
