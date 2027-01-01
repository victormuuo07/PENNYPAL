"use client";

import { useState } from "react";
import { getPosition, type GpsFix } from "@/lib/field/gps";
import { mapsUrl } from "@/lib/field/utils";

export default function GpsField({
  value,
  onChange,
  required = false,
}: {
  value: GpsFix | null;
  onChange: (v: GpsFix | null) => void;
  required?: boolean;
}) {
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
    <div className="rounded-card border border-cream-deep p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium text-ink">
          📍 Location {required && !value && <span className="text-red-bright">*</span>}
        </div>
        <button
          type="button"
          onClick={capture}
          disabled={busy}
          className="bg-maroon hover:bg-red text-cream rounded-card px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          {busy ? "Getting GPS…" : value ? "Retake" : "Capture GPS"}
        </button>
      </div>
      {value ? (
        <div className="text-xs text-ink-soft space-y-1">
          <div>
            {value.latitude}, {value.longitude} <span className="text-ink-soft">(±{value.accuracy_m} m)</span>
          </div>
          {value.accuracy_m > 50 && (
            <div className="text-orange-700">Weak fix. Step outside or near a window and tap Retake for a better one.</div>
          )}
          <div className="flex gap-3">
            <a href={mapsUrl(value.latitude, value.longitude)} target="_blank" rel="noreferrer" className="text-red underline">
              Open in Maps
            </a>
            <button type="button" onClick={() => onChange(null)} className="text-ink-soft underline">
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="text-xs text-ink-soft">Works with no signal. Stand at the entrance for the best accuracy.</div>
      )}
      {error && <div className="text-xs text-red-bright">{error}</div>}
    </div>
  );
}
