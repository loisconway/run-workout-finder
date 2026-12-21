import type { AppErrorKind } from "@/core";

/** Map a domain `AppError.kind` to an HTTP status for route handlers. */
export function httpStatusForError(kind: AppErrorKind): number {
  switch (kind) {
    case "invalid_input":
      return 400;
    case "not_found":
      return 404;
    case "not_implemented":
      return 501;
    case "timeout":
      return 504;
    case "upstream_rate_limited":
    case "rate_limited":
      return 429;
    case "storage_unavailable":
      return 503;
    case "upstream_unavailable":
    case "upstream_malformed":
      return 502;
    default:
      return 500;
  }
}
