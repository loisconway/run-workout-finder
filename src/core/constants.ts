export const APP_NAME = "Run Workout Finder";

/** Attribution string required whenever OpenStreetMap-derived data is shown. */
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

/** Mean Earth radius (metres), WGS84 authalic sphere. Good enough for local running distances. */
export const EARTH_RADIUS_M = 6_371_008.8;

/**
 * Assumed paces for turning a *time* into an approximate distance. These are
 * deliberate, documented, app-wide assumptions — NOT per-runner values. They
 * exist only so a time-based recovery ("1 min easy") or a time-based interval
 * ("1 min hard") can be given a rough spatial size. Anything derived from them
 * is flagged as an estimate. Refine once the app knows the runner.
 */
export const ASSUMED_JOG_PACE_SEC_PER_KM = 420; // ~7:00 / km — easy recovery jog
export const ASSUMED_WALK_PACE_SEC_PER_KM = 840; // ~14:00 / km — recovery walk
export const ASSUMED_INTERVAL_PACE_SEC_PER_KM = 255; // ~4:15 / km — hard rep

/**
 * Extra margin added around the venue-search radius when deciding how large a
 * geographic area to *fetch* for session planning. It bounds candidate
 * discovery (and the warm-up / cool-down routing that follows) — it is NOT the
 * routed warm-up distance, which is measured on the actual route.
 */
export const SESSION_SEARCH_ENVELOPE_MARGIN_M = 600;
