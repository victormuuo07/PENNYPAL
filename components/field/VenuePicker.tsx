"use client";

import { useMemo, useState } from "react";
import type { RefVenue } from "@/lib/field/types";

/** Searchable list of venues cached on the phone — works with no signal. */
export default function VenuePicker({
  venues,
  value,
  onChange,
  placeholder,
}: {
  venues: RefVenue[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
}) {
  const [q, setQ] = useState("");
  const selected = venues.find((v) => v.id === value);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? venues.filter((v) => `${v.name} ${v.location ?? ""}`.toLowerCase().includes(s)) : venues;
    return list.slice(0, 40);
  }, [q, venues]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-card border border-cream-deep bg-white px-3 py-3">
        <div className="min-w-0">
          <div className="font-medium truncate">{selected.name}</div>
          {selected.location && <div className="text-xs text-ink-soft truncate">{selected.location}</div>}
        </div>
        <button type="button" onClick={() => onChange("")} className="text-sm text-red underline shrink-0">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-card border border-cream-deep px-3 py-3 text-base bg-white"
      />
      {venues.length === 0 ? (
        <p className="text-xs text-ink-soft">
          No venues are saved on this phone yet. Open this page once with internet to download the list.
        </p>
      ) : (
        <div className="max-h-56 overflow-y-auto rounded-card border border-cream-deep bg-white divide-y divide-cream-deep">
          {matches.length === 0 && <div className="px-3 py-3 text-sm text-ink-soft">No match. Add it as a new venue first.</div>}
          {matches.map((v) => (
            <button
              type="button"
              key={v.id}
              onClick={() => onChange(v.id)}
              className="block w-full text-left px-3 py-3 hover:bg-cream"
            >
              <div className="text-sm font-medium">{v.name}</div>
              {v.location && <div className="text-xs text-ink-soft">{v.location}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
