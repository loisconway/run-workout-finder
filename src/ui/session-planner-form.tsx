"use client";

import { useCallback, useRef, useState } from "react";
import type { GeocodeResult, LatLng } from "@/core";
import type { MapProviderConfig } from "@/map/map-provider";
import { PickLocationMap } from "./pick-location-map";
import {
  DEFAULT_FORM_VALUES,
  type WorkoutFormValues,
  type SessionProfile,
} from "./build-workout";

interface StartLocation {
  label: string;
  at: LatLng;
}

export function SessionPlannerForm({
  mapConfig,
  onSubmit,
  loading,
}: {
  mapConfig: MapProviderConfig;
  onSubmit: (start: LatLng, values: WorkoutFormValues) => void;
  loading: boolean;
}) {
  const [values, setValues] = useState<WorkoutFormValues>(DEFAULT_FORM_VALUES);
  const [start, setStart] = useState<StartLocation | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const set = <K extends keyof WorkoutFormValues>(key: K, value: WorkoutFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const num = (raw: string) => {
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  // Controlled number inputs that store `0` show empty instead of "0" — a
  // literal "0" in the DOM can't be backspaced away (Number("") is 0, so the
  // very next render would just pin it right back to "0").
  const display = (n: number) => (n === 0 ? "" : n);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!start) {
      setFormError("Choose a start location first.");
      return;
    }
    if (values.repDistanceMeters <= 0 || values.repCount <= 0) {
      setFormError("Rep distance and count must be greater than 0.");
      return;
    }
    setFormError(null);
    onSubmit(start.at, values);
  }

  return (
    <form className="form" onSubmit={submit}>
      <StartLocationField value={start} onChange={setStart} mapConfig={mapConfig} />

      <fieldset className="form-grid">
        <legend>Workout</legend>

        <label>
          Profile
          <select
            value={values.profile}
            onChange={(e) => set("profile", e.target.value as SessionProfile)}
          >
            <option value="intervals">Intervals</option>
            <option value="tempo">Tempo</option>
          </select>
        </label>

        <label>
          Rep distance (m)
          <input
            type="number"
            min={100}
            step={50}
            placeholder="800"
            value={display(values.repDistanceMeters)}
            onChange={(e) => set("repDistanceMeters", num(e.target.value))}
          />
        </label>

        <label>
          Reps
          <input
            type="number"
            min={1}
            max={40}
            placeholder="5"
            value={display(values.repCount)}
            onChange={(e) => set("repCount", num(e.target.value))}
          />
        </label>

        <label className="form-span2">
          Recovery
          <div className="form-inline">
            <input
              type="number"
              min={0}
              placeholder="60"
              value={display(values.recoveryValue)}
              onChange={(e) => set("recoveryValue", num(e.target.value))}
            />
            <select
              value={values.recoveryMode}
              onChange={(e) =>
                set("recoveryMode", e.target.value === "time" ? "time" : "distance")
              }
            >
              <option value="time">seconds</option>
              <option value="distance">metres</option>
            </select>
          </div>
        </label>

        <label>
          Warm-up (m)
          <input
            type="number"
            min={0}
            step={100}
            placeholder="0"
            value={display(values.warmupMeters)}
            onChange={(e) => set("warmupMeters", num(e.target.value))}
          />
        </label>

        <label>
          Cool-down (m)
          <input
            type="number"
            min={0}
            step={100}
            placeholder="0"
            value={display(values.cooldownMeters)}
            onChange={(e) => set("cooldownMeters", num(e.target.value))}
          />
        </label>
      </fieldset>

      {formError && <p className="form-error">{formError}</p>}

      <button type="submit" className="form-submit" disabled={loading}>
        {loading ? "Finding routes…" : "Find 3 options"}
      </button>
    </form>
  );
}

// --- start location -------------------------------------------------

function StartLocationField({
  value,
  onChange,
  mapConfig,
}: {
  value: StartLocation | null;
  onChange: (loc: StartLocation | null) => void;
  mapConfig: MapProviderConfig;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [status, setStatus] = useState<"idle" | "searching" | "locating" | "error">("idle");
  const [picking, setPicking] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const search = useCallback((q: string) => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setStatus("searching");
    fetch(`/api/geocode?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((data: { results?: GeocodeResult[] }) => {
        setResults(data.results ?? []);
        setStatus("idle");
      })
      .catch(() => setStatus("error"));
  }, []);

  function onQueryChange(q: string) {
    setQuery(q);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => search(q), 400);
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setStatus("error");
      return;
    }
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({
          label: "My location",
          at: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        });
        setResults([]);
        setQuery("");
        setStatus("idle");
      },
      () => setStatus("error"),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <fieldset className="form-start">
      <legend>Start</legend>

      {value ? (
        <div className="form-start-chosen">
          <span>{value.label}</span>
          <button type="button" onClick={() => onChange(null)}>
            change
          </button>
        </div>
      ) : picking ? (
        <PickLocationMap
          mapConfig={mapConfig}
          onCancel={() => setPicking(false)}
          onConfirm={(loc) => {
            onChange(loc);
            setPicking(false);
          }}
        />
      ) : (
        <>
          <div className="form-inline">
            <input
              type="text"
              placeholder="Search a place…"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
            />
            <button type="button" onClick={useMyLocation}>
              Use my location
            </button>
            <button type="button" onClick={() => setPicking(true)}>
              Pick on map
            </button>
          </div>

          {status === "locating" && <p className="form-hint">Locating…</p>}
          {status === "searching" && <p className="form-hint">Searching…</p>}
          {status === "error" && <p className="form-error">Couldn’t get that location.</p>}

          {results.length > 0 && (
            <ul className="form-results">
              {results.map((r, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({ label: r.label, at: r.at });
                      setResults([]);
                      setQuery("");
                    }}
                  >
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </fieldset>
  );
}
