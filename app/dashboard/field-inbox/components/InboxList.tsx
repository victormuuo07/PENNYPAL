"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDateTime } from "@/lib/crm";
import { mapsUrl } from "@/lib/field/utils";

export type InboxEntry = {
  id: string;
  entry_type: "venue" | "visit" | "sale";
  payload: Record<string, any>;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  photo_path: string | null;
  photo_url: string | null;
  collected_by_name: string | null;
  collected_at: string;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  reviewed_at: string | null;
  promoted_to: string | null;
  created_at: string;
};

const VENUE_LABEL: Record<string, string> = {
  hotel: "Hotel",
  restaurant: "Restaurant",
  mama_mboga: "Mama Mboga",
  shop: "Shop / Kiosk",
  other: "Other",
};
const TYPE_ICON = { venue: "📍", visit: "🚶", sale: "💰" } as const;
const FILTERS = ["pending", "approved", "rejected", "all"] as const;
type Filter = (typeof FILTERS)[number];

export default function InboxList({
  entries,
  existingHotels,
  existingShops,
}: {
  entries: InboxEntry[];
  existingHotels: string[];
  existingShops: string[];
}) {
  const router = useRouter();
  const supabase = createClient();
  const [filter, setFilter] = useState<Filter>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: "", venue_type: "hotel", location: "", contact_person: "", phone: "" });

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, all: entries.length };
    for (const e of entries) c[e.status]++;
    return c;
  }, [entries]);

  const shown = filter === "all" ? entries : entries.filter((e) => e.status === filter);

  function isLikelyDuplicate(e: InboxEntry): boolean {
    if (e.entry_type !== "venue") return false;
    const n = String(e.payload.name ?? "").trim().toLowerCase();
    if (!n) return false;
    return (["hotel", "restaurant"].includes(e.payload.venue_type) ? existingHotels : existingShops).includes(n);
  }

  async function approve(e: InboxEntry, force = false) {
    setBusyId(e.id);
    setErrors((x) => ({ ...x, [e.id]: "" }));
    const { error } = await supabase.rpc("promote_field_entry", { p_id: e.id, p_force: force });
    setBusyId(null);
    if (error) {
      if (/DUPLICATE/.test(error.message)) setDuplicate((d) => ({ ...d, [e.id]: true }));
      setErrors((x) => ({ ...x, [e.id]: error.message.replace(/^.*DUPLICATE: /, "Possible duplicate: ") }));
      return;
    }
    router.refresh();
  }

  async function reject(e: InboxEntry) {
    const note = prompt("Why are you rejecting this? (optional — only you see this)") ?? null;
    if (note === null) return;
    setBusyId(e.id);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("FIELD_ENTRIES")
      .update({ status: "rejected", review_note: note || null, reviewed_by: user?.id ?? null, reviewed_at: new Date().toISOString() })
      .eq("id", e.id);
    setBusyId(null);
    if (error) setErrors((x) => ({ ...x, [e.id]: error.message }));
    else router.refresh();
  }

  function startEdit(e: InboxEntry) {
    setEditingId(e.id);
    setEditForm({
      name: e.payload.name ?? "",
      venue_type: e.payload.venue_type ?? "hotel",
      location: e.payload.location ?? "",
      contact_person: e.payload.contact_person ?? "",
      phone: e.payload.phone ?? "",
    });
  }

  async function saveEdit(e: InboxEntry) {
    setBusyId(e.id);
    const { error } = await supabase
      .from("FIELD_ENTRIES")
      .update({ payload: { ...e.payload, ...editForm } })
      .eq("id", e.id);
    setBusyId(null);
    if (error) setErrors((x) => ({ ...x, [e.id]: error.message }));
    else {
      setEditingId(null);
      setDuplicate((d) => ({ ...d, [e.id]: false }));
      router.refresh();
    }
  }

  const inputCls = "w-full rounded-card border border-cream-deep px-3 py-2 text-sm";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-card px-3 py-2 text-sm font-medium border ${
              filter === f ? "bg-maroon text-cream border-maroon" : "bg-white text-ink border-cream-deep"
            }`}
          >
            {f[0].toUpperCase() + f.slice(1)} ({counts[f]})
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <div className="bg-white rounded-card-lg shadow-soft p-6 text-sm text-ink-soft">
          {filter === "pending" ? "Nothing waiting for review. 🎉" : "Nothing here."}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {shown.map((e) => {
          const p = e.payload;
          const dup = isLikelyDuplicate(e);
          const title =
            e.entry_type === "venue"
              ? `${VENUE_LABEL[p.venue_type] ?? "Venue"}: ${p.name ?? "(no name)"}`
              : e.entry_type === "visit"
              ? `${p.activity_type ?? "visit"}: ${p.entity_label ?? ""}`
              : `Sale: ${p.quantity} × ${p.product} — ${p.customer_name ?? ""}`;
          return (
            <div key={e.id} className="bg-white rounded-card-lg shadow-soft p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium text-ink">
                  <span className="mr-1">{TYPE_ICON[e.entry_type]}</span>
                  {title}
                </div>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap ${
                    e.status === "pending"
                      ? "bg-gold/20 text-gold-dark"
                      : e.status === "approved"
                      ? "bg-green-50 text-green-700"
                      : "bg-red-50 text-red-bright"
                  }`}
                >
                  {e.status}
                </span>
              </div>

              <div className="text-xs text-ink-soft">
                By {e.collected_by_name ?? "unknown"} · collected {fmtDateTime(e.collected_at)}
              </div>

              {editingId === e.id ? (
                <div className="space-y-2">
                  <select value={editForm.venue_type} onChange={(ev) => setEditForm((f) => ({ ...f, venue_type: ev.target.value }))} className={inputCls}>
                    {Object.entries(VENUE_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <input value={editForm.name} onChange={(ev) => setEditForm((f) => ({ ...f, name: ev.target.value }))} className={inputCls} placeholder="Name" />
                  <input value={editForm.location} onChange={(ev) => setEditForm((f) => ({ ...f, location: ev.target.value }))} className={inputCls} placeholder="Location" />
                  <div className="grid grid-cols-2 gap-2">
                    <input value={editForm.contact_person} onChange={(ev) => setEditForm((f) => ({ ...f, contact_person: ev.target.value }))} className={inputCls} placeholder="Contact person" />
                    <input value={editForm.phone} onChange={(ev) => setEditForm((f) => ({ ...f, phone: ev.target.value }))} className={inputCls} placeholder="Phone" />
                  </div>
                  <div className="flex gap-3 text-sm">
                    <button disabled={busyId === e.id} onClick={() => saveEdit(e)} className="bg-maroon text-cream rounded-card px-3 py-1.5 disabled:opacity-60">
                      Save changes
                    </button>
                    <button onClick={() => setEditingId(null)} className="text-ink-soft">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  {e.entry_type === "venue" && (
                    <>
                      {p.location && (<><dt className="text-ink-soft">Area</dt><dd>{p.location}</dd></>)}
                      {p.contact_person && (<><dt className="text-ink-soft">Contact</dt><dd>{p.contact_person}</dd></>)}
                      {p.phone && (<><dt className="text-ink-soft">Phone</dt><dd>{p.phone}</dd></>)}
                      {p.stock_notes && (<><dt className="text-ink-soft">Stock</dt><dd>{p.stock_notes}</dd></>)}
                      {p.notes && (<><dt className="text-ink-soft">Notes</dt><dd>{p.notes}</dd></>)}
                    </>
                  )}
                  {e.entry_type === "visit" && (
                    <>
                      <dt className="text-ink-soft">Notes</dt>
                      <dd>{p.notes}</dd>
                      {p.follow_up_date && (<><dt className="text-ink-soft">Follow up</dt><dd>{p.follow_up_date}</dd></>)}
                    </>
                  )}
                  {e.entry_type === "sale" && (
                    <>
                      <dt className="text-ink-soft">Customer</dt>
                      <dd>
                        {p.customer_name} ({p.customer_type})
                      </dd>
                      <dt className="text-ink-soft">Date</dt>
                      <dd>{p.date}</dd>
                      <dt className="text-ink-soft">Payment</dt>
                      <dd>
                        {p.payment_status}
                        {p.payment_status === "Credit" && ` — paid ${p.amount_paid ?? 0}, due ${p.due_date ?? "?"}`}
                      </dd>
                    </>
                  )}
                </dl>
              )}

              {e.latitude != null && e.longitude != null && (
                <a href={mapsUrl(e.latitude, e.longitude)} target="_blank" rel="noreferrer" className="inline-block text-sm text-red underline">
                  📍 {e.latitude.toFixed(5)}, {e.longitude.toFixed(5)} {e.accuracy_m != null && `(±${Math.round(e.accuracy_m)} m)`} — open in Maps
                </a>
              )}

              {e.photo_url && (
                <a href={e.photo_url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={e.photo_url} alt="Field photo" className="h-32 w-full object-cover rounded-card border border-cream-deep" />
                </a>
              )}
              {e.photo_path && !e.photo_url && <div className="text-xs text-ink-soft">📷 Photo attached (link unavailable)</div>}

              {e.status === "pending" && dup && !duplicate[e.id] && (
                <div className="text-xs text-orange-700 bg-orange-50 rounded-card px-3 py-2">
                  ⚠️ A venue with this name already exists. Check Distribution before approving.
                </div>
              )}
              {errors[e.id] && <div className="text-xs text-red-bright bg-red-50 rounded-card px-3 py-2">{errors[e.id]}</div>}
              {e.review_note && <div className="text-xs text-ink-soft">Review note: {e.review_note}</div>}

              {e.status === "pending" && editingId !== e.id && (
                <div className="flex flex-wrap gap-2 pt-1 border-t border-cream-deep">
                  <button
                    disabled={busyId === e.id}
                    onClick={() => approve(e)}
                    className="bg-maroon hover:bg-red text-cream rounded-card px-3 py-2 text-sm font-medium disabled:opacity-60"
                  >
                    {busyId === e.id ? "Working…" : "✅ Approve"}
                  </button>
                  {duplicate[e.id] && (
                    <button disabled={busyId === e.id} onClick={() => approve(e, true)} className="border border-maroon text-maroon rounded-card px-3 py-2 text-sm disabled:opacity-60">
                      Approve anyway
                    </button>
                  )}
                  {e.entry_type === "venue" && (
                    <button onClick={() => startEdit(e)} className="border border-cream-deep rounded-card px-3 py-2 text-sm">
                      ✏️ Edit
                    </button>
                  )}
                  <button disabled={busyId === e.id} onClick={() => reject(e)} className="text-ink-soft px-3 py-2 text-sm underline">
                    Reject
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
