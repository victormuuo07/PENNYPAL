"use client";

import { useState } from "react";
import type { LocalEntry } from "@/lib/field/types";
import { fmtWhen, mapsUrl } from "@/lib/field/utils";

const ICONS: Record<string, string> = { venue: "📍", visit: "🚶", sale: "💰" };

const CHIP: Record<LocalEntry["status"], { label: string; cls: string }> = {
  pending: { label: "Waiting to sync", cls: "bg-gold/20 text-gold-dark" },
  synced: { label: "Sent ✓", cls: "bg-green-50 text-green-700" },
  failed: { label: "Needs attention", cls: "bg-red-50 text-red-bright" },
};

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

export default function QueueList({
  entries,
  onDelete,
  onRetry,
}: {
  entries: LocalEntry[];
  onDelete: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const sorted = [...entries].sort((a, b) => b.collected_at.localeCompare(a.collected_at));
  const unsent = entries.filter((e) => e.status !== "synced");

  /** Safety net: everything not yet sent, as a file you can keep or send me. */
  async function downloadBackup() {
    setBusy(true);
    try {
      const out = [];
      for (const e of unsent) {
        out.push({
          id: e.id,
          type: e.entry_type,
          collected_at: e.collected_at,
          collector: e.collector_name,
          latitude: e.latitude,
          longitude: e.longitude,
          accuracy_m: e.accuracy_m,
          payload: e.payload,
          photo_data_url: e.photo ? await blobToDataUrl(e.photo) : null,
        });
      }
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pennypal-field-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setBusy(false);
    }
  }

  if (sorted.length === 0) {
    return <p className="text-sm text-ink-soft py-6 text-center">Nothing saved on this phone yet.</p>;
  }

  return (
    <div className="space-y-3">
      {unsent.length > 0 && (
        <button
          type="button"
          onClick={downloadBackup}
          disabled={busy}
          className="w-full rounded-card border border-cream-deep bg-white px-3 py-2 text-sm text-ink disabled:opacity-60"
        >
          {busy ? "Preparing…" : `⬇️ Download backup of ${unsent.length} unsent ${unsent.length === 1 ? "entry" : "entries"}`}
        </button>
      )}
      {sorted.map((e) => {
        const chip = CHIP[e.status];
        return (
          <div key={e.id} className="bg-white rounded-card shadow-soft p-3 space-y-1">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-medium text-ink min-w-0">
                <span className="mr-1">{ICONS[e.entry_type]}</span>
                {e.summary}
              </div>
              <span className={`text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap ${chip.cls}`}>{chip.label}</span>
            </div>
            <div className="text-xs text-ink-soft flex flex-wrap gap-x-3">
              <span>{fmtWhen(e.collected_at)}</span>
              {e.latitude != null && e.longitude != null && (
                <a href={mapsUrl(e.latitude, e.longitude)} target="_blank" rel="noreferrer" className="text-red underline">
                  📍 {e.latitude.toFixed(4)}, {e.longitude.toFixed(4)}
                </a>
              )}
              {e.photo && <span>📷 photo{e.photo_uploaded ? " sent" : ""}</span>}
            </div>
            {e.note && <div className={`text-xs ${e.status === "failed" ? "text-red-bright" : "text-ink-soft"}`}>{e.note}</div>}
            {e.status !== "synced" && (
              <div className="flex gap-3 pt-1 text-xs">
                {e.status === "failed" && (
                  <button type="button" onClick={() => onRetry(e.id)} className="text-red underline">
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("Delete this entry from the phone? It has not been sent yet.")) onDelete(e.id);
                  }}
                  className="text-ink-soft underline"
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
