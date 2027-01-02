"use client";

import { useState } from "react";
import GpsField from "./GpsField";
import PhotoField from "./PhotoField";
import { queueEntry } from "@/lib/field/queue";
import type { GpsFix } from "@/lib/field/gps";
import type { VenueType } from "@/lib/field/types";
import { todayEat } from "@/lib/field/utils";
import { FIELD_STAGES, type ProspectStage } from "@/lib/prospects";

const VENUE_TYPES: { value: VenueType; label: string }[] = [
  { value: "hotel", label: "Hotel" },
  { value: "restaurant", label: "Restaurant" },
  { value: "mama_mboga", label: "Mama Mboga" },
  { value: "shop", label: "Shop / Kiosk" },
  { value: "other", label: "Other" },
];

const EMPTY = {
  relationship: "prospect" as "prospect" | "customer",
  venue_type: "shop" as VenueType,
  name: "",
  location: "",
  contact_person: "",
  phone: "",
  stock_notes: "",
  notes: "",
  // prospects only
  stage: "new" as ProspectStage,
  competitor: "",
  decision_maker: "",
  best_visit_day: "",
};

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
      const isProspect = form.relationship === "prospect";
      await queueEntry({
        entry_type: "venue",
        payload: { ...form, name: form.name.trim(), date: todayEat() },
        summary: `${isProspect ? "Prospect" : "New customer"} ${typeLabel.toLowerCase()}: ${form.name.trim()}`,
        gps,
        photo,
        collector_name: collectorName,
      });
      // Keep the type and stage as they were: a run of similar shops is the normal case.
      setForm({ ...EMPTY, relationship: form.relationship, venue_type: form.venue_type });
      setGps(null);
      setPhoto(null);
      onSaved(isProspect ? "Prospect saved on this phone." : "Venue saved on this phone.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save on this phone.");
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-card border border-cream-deep px-3 py-3 text-base bg-white";

  const isProspect = form.relationship === "prospect";

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Relationship">
        {(
          [
            ["prospect", "🎯 Prospect", "Doesn't stock SpiseUp yet"],
            ["customer", "✅ Existing customer", "Already stocks us"],
          ] as const
        ).map(([v, label, sub]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={form.relationship === v}
            onClick={() => update("relationship", v)}
            className={`rounded-card border px-3 py-2 text-left ${
              form.relationship === v ? "border-maroon bg-maroon text-cream" : "border-cream-deep bg-white text-ink"
            }`}
          >
            <span className="block text-sm font-medium">{label}</span>
            <span className="block text-xs opacity-80">{sub}</span>
          </button>
        ))}
      </div>
      <select value={form.venue_type} onChange={(e) => update("venue_type", e.target.value as VenueType)} className={input}>
        {VENUE_TYPES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <input required placeholder={isProspect ? "Shop / hotel name *" : "Venue name *"} value={form.name} onChange={(e) => update("name", e.target.value)} className={input} />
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
      {isProspect && (
        <div className="space-y-3 rounded-card border border-cream-deep bg-cream/40 p-3">
          <label className="block text-xs text-ink-soft">
            How did the conversation go?
            <select value={form.stage} onChange={(e) => update("stage", e.target.value as ProspectStage)} className={`${input} mt-1`}>
              {FIELD_STAGES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.icon} {s.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input placeholder="What they stock now (brand)" value={form.competitor} onChange={(e) => update("competitor", e.target.value)} className={input} />
            <input placeholder="Who decides / orders" value={form.decision_maker} onChange={(e) => update("decision_maker", e.target.value)} className={input} />
          </div>
          <input placeholder="Best day / time to visit" value={form.best_visit_day} onChange={(e) => update("best_visit_day", e.target.value)} className={input} />
        </div>
      )}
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
        {saving ? "Saving…" : isProspect ? "💾 Save prospect" : "💾 Save venue"}
      </button>
    </form>
  );
}
