"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDateTime } from "@/lib/crm";
import { mapsUrl } from "@/lib/field/utils";
import { OUTLET_TYPES, PROSPECT_STAGES, stageMeta } from "@/lib/prospects";

export type Prospect = {
  id: string;
  name: string;
  outlet_type: string;
  stage: string;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  gps_accuracy_m: number | null;
  contact_person: string | null;
  phone: string | null;
  decision_maker: string | null;
  best_visit_day: string | null;
  competitor: string | null;
  stock_notes: string | null;
  notes: string | null;
  photo_path: string | null;
  photo_url: string | null;
  collected_by_name: string | null;
  collected_at: string;
  duplicate_of: string | null;
  converted_to_type: string | null;
  converted_at: string | null;
  created_at: string;
};

/** Kenyan numbers: 0712 345 678 / +254712345678 -> 254712345678 for wa.me. */
function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("254") && d.length === 12) return d;
  if (d.startsWith("0") && d.length === 10) return "254" + d.slice(1);
  if (d.length === 9) return "254" + d;
  return d.length >= 10 ? d : null;
}

const typeLabel = (v: string) => OUTLET_TYPES.find((t) => t.value === v)?.label ?? v;
const inputCls = "rounded-card border border-cream-deep px-3 py-2 text-sm bg-white";

export default function ProspectsBoard({ prospects }: { prospects: Prospect[] }) {
  const router = useRouter();
  const [stageFilter, setStageFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ id: string; text: string; dup?: boolean } | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of prospects) c[p.stage] = (c[p.stage] ?? 0) + 1;
    return c;
  }, [prospects]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return prospects.filter(
      (p) =>
        (stageFilter === "all" || p.stage === stageFilter) &&
        (typeFilter === "all" || p.outlet_type === typeFilter) &&
        (!needle || [p.name, p.location, p.contact_person, p.phone].some((f) => (f ?? "").toLowerCase().includes(needle)))
    );
  }, [prospects, stageFilter, typeFilter, q]);

  const withGps = prospects.filter((p) => p.latitude != null && p.stage !== "customer").length;

  async function setStage(p: Prospect, stage: string) {
    setBusy(p.id);
    setMsg(null);
    const { error } = await createClient().from("PROSPECTS").update({ stage }).eq("id", p.id);
    setBusy(null);
    if (error) setMsg({ id: p.id, text: error.message });
    else router.refresh();
  }

  async function convert(p: Prospect, force = false) {
    setBusy(p.id);
    setMsg(null);
    const { error } = await createClient().rpc("convert_prospect", { p_id: p.id, p_force: force });
    setBusy(null);
    if (error) {
      const dup = error.message.startsWith("DUPLICATE");
      setMsg({ id: p.id, text: dup ? error.message.replace(/^DUPLICATE:\s*/, "") : error.message, dup });
    } else router.refresh();
  }

  async function remove(p: Prospect) {
    if (!window.confirm(`Delete prospect "${p.name}"? This can't be undone.`)) return;
    setBusy(p.id);
    const { error } = await createClient().from("PROSPECTS").delete().eq("id", p.id);
    setBusy(null);
    if (error) setMsg({ id: p.id, text: error.message });
    else router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {PROSPECT_STAGES.map((s) => (
          <button
            key={s.value}
            onClick={() => setStageFilter(stageFilter === s.value ? "all" : s.value)}
            className={`rounded-card-lg bg-white shadow-soft p-3 text-left border-2 ${stageFilter === s.value ? "border-maroon" : "border-transparent"}`}
          >
            <div className="text-xs text-ink-soft">
              {s.icon} {s.label}
            </div>
            <div className="text-2xl font-semibold text-maroon">{counts[s.value] ?? 0}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <input placeholder="Search name, area, phone…" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputCls} flex-1 min-w-[12rem]`} />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputCls}>
          <option value="all">All types</option>
          {OUTLET_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-ink-soft">
          {shown.length} shown · {withGps} open prospects have GPS
        </span>
      </div>

      {shown.length === 0 && (
        <div className="bg-white rounded-card-lg shadow-soft p-6 text-sm text-ink-soft">
          {prospects.length === 0
            ? "No prospects yet. On the Field Collect app choose New venue → Prospect, stand at the shop, tap Get GPS and save."
            : "Nothing matches these filters."}
        </div>
      )}

      <ul className="space-y-3">
        {shown.map((p) => {
          const meta = stageMeta(p.stage);
          const wa = p.phone ? waNumber(p.phone) : null;
          const converted = p.stage === "customer";
          return (
            <li key={p.id} className="bg-white rounded-card-lg shadow-soft p-4 space-y-2">
              <div className="flex flex-wrap items-start gap-3">
                {p.photo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a href={p.photo_url} target="_blank" rel="noreferrer">
                    <img src={p.photo_url} alt={p.name} className="h-20 w-20 rounded-card object-cover" />
                  </a>
                )}
                <div className="flex-1 min-w-[14rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-ink">{p.name}</h3>
                    <span className="text-xs text-ink-soft">{typeLabel(p.outlet_type)}</span>
                    <span className={`text-xs rounded-full px-2 py-0.5 ${meta.tone}`}>
                      {meta.icon} {meta.label}
                    </span>
                    {p.duplicate_of && <span className="text-xs rounded-full px-2 py-0.5 bg-red/10 text-red-bright">⚠️ Possible duplicate</span>}
                  </div>
                  <p className="text-sm text-ink-soft">
                    {[p.location, p.contact_person, p.phone].filter(Boolean).join(" · ") || "No details"}
                  </p>
                  <p className="text-xs text-ink-soft">
                    Found by {p.collected_by_name ?? "someone"} · {fmtDateTime(p.collected_at)}
                    {p.gps_accuracy_m != null && ` · GPS ±${Math.round(p.gps_accuracy_m)} m`}
                  </p>
                  {(p.competitor || p.decision_maker || p.best_visit_day) && (
                    <p className="text-xs text-ink mt-1">
                      {p.competitor && <span className="mr-3">Stocks: {p.competitor}</span>}
                      {p.decision_maker && <span className="mr-3">Decides: {p.decision_maker}</span>}
                      {p.best_visit_day && <span>Best time: {p.best_visit_day}</span>}
                    </p>
                  )}
                  {(p.stock_notes || p.notes) && <p className="text-xs text-ink mt-1">{[p.stock_notes, p.notes].filter(Boolean).join(" — ")}</p>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm">
                {p.phone && (
                  <a href={`tel:${p.phone}`} className="text-red underline">
                    📞 Call
                  </a>
                )}
                {wa && (
                  <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="text-red underline">
                    🟢 WhatsApp
                  </a>
                )}
                {p.latitude != null && p.longitude != null && (
                  <a href={mapsUrl(p.latitude, p.longitude)} target="_blank" rel="noreferrer" className="text-red underline">
                    📍 Directions
                  </a>
                )}
                <span className="flex-1" />
                {!converted && (
                  <>
                    <select value={p.stage} disabled={busy === p.id} onChange={(e) => setStage(p, e.target.value)} className={inputCls} aria-label="Stage">
                      {PROSPECT_STAGES.filter((s) => s.value !== "customer").map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.icon} {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={busy === p.id}
                      onClick={() => convert(p)}
                      className="bg-maroon hover:bg-red text-cream rounded-card px-3 py-2 text-sm disabled:opacity-60"
                    >
                      ✅ Convert to customer
                    </button>
                  </>
                )}
                {converted && <span className="text-xs text-green-800">Now in {p.converted_to_type === "hotel" ? "Hotels" : "Mama Mbogas"} (Distribution)</span>}
                <button disabled={busy === p.id} onClick={() => remove(p)} className="text-xs text-ink-soft underline">
                  Delete
                </button>
              </div>

              {msg?.id === p.id && (
                <div className="text-sm text-red-bright">
                  {msg.dup ? `⚠️ ${msg.text}.` : msg.text}
                  {msg.dup && (
                    <button onClick={() => convert(p, true)} className="ml-2 underline">
                      Convert anyway
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
