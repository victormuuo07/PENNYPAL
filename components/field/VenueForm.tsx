"use client";

import { useState } from "react";
import GpsField from "./GpsField";
import PhotoField from "./PhotoField";
import { queueEntry } from "@/lib/field/queue";
import type { GpsFix } from "@/lib/field/gps";
import type { VenueType } from "@/lib/field/types";
import { todayEat } from "@/lib/field/utils";

const VENUE_TYPES: { value: VenueType; label: string }[] = [
  { value: "hotel", label: "Hotel" },
  { value: "restaurant", label: "Restaurant" },
  { value: "mama_mboga", label: "Mama Mboga" },
  { value: "shop", label: "Shop / Kiosk" },
];

const EMPTY = { venue_type: "hotel" as VenueType, name: "", location: "", contact_person: "", phone: "", stock_notes: "", notes: "" };

export default function VenueForm({ collectorName, onSaved }: { collectorName: string | null; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError("Enter the venue name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const typeLabel = VENUE_TYPES.find((t) => t.value === form.venue_type)?.label ?? form.venue_type;
      await queueEntry({
        entry_type: "venue",
        payload: { ...form, name: form.name.trim(), date: todayEat() },
        summary: `New ${typeLabel.toLowerCase()}: ${form.name.trim()}`,
        gps,
        photo,
        collector_name: collectorName,
      });
      setForm(EMPTY);
      setGps(null);
      setPhoto(null);
      onSaved("Venue saved on this phone.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save on this phone.");
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-card border border-cream-deep px-3 py-3 text-base bg-white";

  return (
    <form onSubmit={save} className="space-y-3">
      <select value={form.venue_type} onChange={(e) => update("venue_type", e.target.value as VenueType)} className={input}>
        {VENUE_TYPES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <input required placeholder="Venue name *" value={form.name} onChange={(e) => update("name", e.target.value)} className={input} />
      <input placeholder="Area / street / landmark" value={form.location} onChange={(e) => update("location", e.target.value)} className={input} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input placeholder="Owner / contact person" value={form.contact_person} onChange={(e) => update("contact_person", e.target.value)} className={input} />
        <input
          type="tel"
          inputMode="tel"
          placeholder="Phone"
          value={form.phone}
          onChange={(e) => update("phone", e.target.value)}
          className={input}
        />
      </div>
      <textarea
        placeholder="Stock they hold now (e.g. 3 bottles of a competitor, none of ours)"
        rows={2}
        value={form.stock_notes}
        onChange={(e) => update("stock_notes", e.target.value)}
        className={input}
      />
      <textarea placeholder="Other notes" rows={2} value={form.notes} onChange={(e) => update("notes", e.target.value)} className={input} />
      <GpsField value={gps} onChange={setGps} required />
      <PhotoField label="Photo of the venue or shelf" value={photo} onChange={setPhoto} />
      {error && <p className="text-red-bright text-sm">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full bg-maroon hover:bg-red text-cream rounded-card px-4 py-3 text-base font-medium disabled:opacity-60"
      >
        {saving ? "Saving…" : "💾 Save venue"}
      </button>
    </form>
  );
}
