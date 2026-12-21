/**
 * A tiny Result type. Layers return `Result` instead of throwing across
 * boundaries, so orchestration code can handle failures explicitly. Throwing is
 * still fine for genuine programmer errors (invariant violations).
 */
export type Result<T, E = AppError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function isOk<T, E>(r: Result<T, E>): r is { ok: true; value: T } {
  return r.ok;
}

export type AppErrorKind =
  | "invalid_input"
  | "not_found"
  | "upstream_unavailable"
  | "upstream_rate_limited"
  | "upstream_malformed"
  | "timeout"
  | "not_implemented"
  | "rate_limited"
  | "storage_unavailable";

export interface AppError {
  kind: AppErrorKind;
  message: string;
  /** Optional machine-readable detail for logging / UI. */
  cause?: unknown;
}

export function appError(
  kind: AppErrorKind,
  message: string,
  cause?: unknown,
): AppError {
  return { kind, message, cause };
}
