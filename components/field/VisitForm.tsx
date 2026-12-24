"use client";

import { useState } from "react";
import GpsField from "./GpsField";
import PhotoField from "./PhotoField";
import VenuePicker from "./VenuePicker";
import { queueEntry } from "@/lib/field/queue";
import type { GpsFix } from "@/lib/field/gps";
import type { RefData } from "@/lib/field/types";
import { ACTIVITY_TYPES, type ActivityType } from "@/lib/crm";
import { todayEat } from "@/lib/field/utils";

export default function VisitForm({
  refData,
  collectorName,
  onSaved,
}: {
  refData: RefData | null;
  collectorName: string | null;
  onSaved: (msg: string) => void;
}) {
  const [kind, setKind] = useState<"hotel" | "mama">("hotel");
  const [venueId, setVenueId] = useState("");
  const [activity, setActivity] = useState<ActivityType>("visit");
  const [notes, setNotes] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const venues = (kind === "hotel" ? refData?.hotels : refData?.mamas) ?? [];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const venue = venues.find((v) => v.id === venueId);
    if (!venue) {
      setError("Pick the venue you visited.");
      return;
    }
    if (!notes.trim()) {
      setError("Write a short note about the visit.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await queueEntry({
        entry_type: "visit",
        payload: {
          entity_type: kind,
          entity_id: venue.id,
          entity_label: venue.name,
          activity_type: activity,
          notes: notes.trim(),
          follow_up_date: followUp || null,
          date: todayEat(),
        },
        summary: `${ACTIVITY_TYPES.find((a) => a.value === activity)?.label ?? "Visit"}: ${venue.name}`,
        gps,
        photo,
        collector_name: collectorName,
      });
      setVenueId("");
      setNotes("");
      setFollowUp("");
      setGps(null);
      setPhoto(null);
      onSaved("Visit saved on this phone.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save on this phone.");
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-card border border-cream-deep px-3 py-3 text-base bg-white";

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(["hotel", "mama"] as const).map((k) => (
          <button
            type="button"
            key={k}
            onClick={() => {
              setKind(k);
              setVenueId("");
            }}
            className={`rounded-card px-3 py-3 text-sm font-medium border ${
              kind === k ? "bg-maroon text-cream border-maroon" : "bg-white text-ink border-cream-deep"
            }`}
          >
            {k === "hotel" ? "🏨 Hotel / Restaurant" : "🛒 Mama Mboga / Shop"}
          </button>
        ))}
      </div>
      <VenuePicker venues={venues} value={venueId} onChange={setVenueId} placeholder="Search venue…" />
      <select value={activity} onChange={(e) => setActivity(e.target.value as ActivityType)} className={input}>
        {ACTIVITY_TYPES.map((a) => (
          <option key={a.value} value={a.value}>
            {a.icon} {a.label}
          </option>
        ))}
      </select>
      <textarea
        required
        placeholder="What happened? What did they say or order?"
        rows={3}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        className={input}
      />
      <label className="block text-xs text-ink-soft">
        Follow-up date (optional)
        <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className={`${input} mt-1`} />
      </label>
      <GpsField value={gps} onChange={setGps} />
      <PhotoField value={photo} onChange={setPhoto} />
      {error && <p className="text-red-bright text-sm">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full bg-maroon hover:bg-red text-cream rounded-card px-4 py-3 text-base font-medium disabled:opacity-60"
      >
        {saving ? "Saving…" : "💾 Save visit"}
      </button>
    </form>
  );
}
