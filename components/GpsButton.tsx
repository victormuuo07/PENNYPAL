"use client";

import { useState } from "react";
import { getPosition, type GpsFix } from "@/lib/field/gps";
import { mapsUrl } from "@/lib/field/utils";

/** "Capture my location" for the normal (online) venue forms. */
export default function GpsButton({ value, onChange }: { value: GpsFix | null; onChange: (v: GpsFix | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function capture() {
    setBusy(true);
    setError(null);
    try {
      onChange(await getPosition());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't get the location.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-sm space-y-1">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={capture}
          disabled={busy}
          className="border border-maroon text-maroon rounded-card px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          {busy ? "Getting GPS…" : value ? "📍 Retake location" : "📍 Capture my location here"}
        </button>
        {value && (
          <>
            <a href={mapsUrl(value.latitude, value.longitude)} target="_blank" rel="noreferrer" className="text-xs text-red underline">
              {value.latitude}, {value.longitude} (±{value.accuracy_m} m)
            </a>
            <button type="button" onClick={() => onChange(null)} className="text-xs text-ink-soft underline">
              Clear
            </button>
          </>
        )}
      </div>
      {error && <div className="text-xs text-red-bright">{error}</div>}
    </div>
  );
}
