"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { mapsUrl } from "@/lib/field/utils";
import { PROSPECT_STAGES, stageMeta } from "@/lib/prospects";
import {
  areaKey,
  coverage,
  googleRouteUrl,
  orderStops,
  pickStops,
  roadKm,
  routeKm,
  tripMinutes,
  type LatLng,
} from "@/lib/routing";
import type { MapPoint } from "../../map/components/OutletMap";
import RouteMapLoader from "./RouteMapLoader";

const KITENGELA: LatLng = { lat: -1.4731, lng: 36.9637 };
const PRIORITY: Record<string, number> = { interested: 4, sampled: 3.5, contacted: 2, new: 1.5 };
const CUSTOMER_PRIORITY = 1;

function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("254") && d.length === 12) return d;
  if (d.startsWith("0") && d.length === 10) return "254" + d.slice(1);
  if (d.length === 9) return "254" + d;
  return d.length >= 10 ? d : null;
}

const inputCls = "rounded-card border border-cream-deep px-3 py-2 text-sm bg-white";
const fmtDuration = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`);

export default function RoutePlanner({ points, noGps }: { points: MapPoint[]; noGps: { customers: number; prospects: number } }) {
  const router = useRouter();

  // Start options: Kitengela, your phone's GPS, or the middle of any area that has pins.
  const areas = useMemo(() => {
    const by = new Map<string, MapPoint[]>();
    for (const p of points) {
      const k = areaKey(p.area);
      by.set(k, [...(by.get(k) ?? []), p]);
    }
    return [...by.entries()]
      .filter(([k]) => k !== "(no area)")
      .map(([k, ps]) => ({ key: k, center: { lat: ps.reduce((a, p) => a + p.lat, 0) / ps.length, lng: ps.reduce((a, p) => a + p.lng, 0) / ps.length } }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [points]);

  const [startKey, setStartKey] = useState("kitengela-default");
  const [gps, setGps] = useState<LatLng | null>(null);
  const [gpsMsg, setGpsMsg] = useState<string | null>(null);
  const [stages, setStages] = useState<Record<string, boolean>>({ new: true, contacted: true, interested: true, sampled: true });
  const [withCustomers, setWithCustomers] = useState(false);
  const [max, setMax] = useState(8);
  const [radius, setRadius] = useState(15);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const start: LatLng = startKey === "gps" && gps ? gps : areas.find((a) => a.key === startKey)?.center ?? KITENGELA;

  function useMyLocation() {
    if (!navigator.geolocation) return setGpsMsg("This browser can't give a location.");
    setGpsMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStartKey("gps");
        setGpsMsg(null);
      },
      () => setGpsMsg("Couldn't get your location. Allow location access for this site."),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const candidates = useMemo(
    () =>
      points
        .filter((p) => (p.kind === "prospect" ? !!stages[p.status ?? "new"] : withCustomers))
        .map((p) => ({ ...p, priority: p.kind === "prospect" ? PRIORITY[p.status ?? "new"] ?? 1 : CUSTOMER_PRIORITY })),
    [points, stages, withCustomers]
  );

  const plan = useMemo(() => {
    const chosen = pickStops(start, candidates, max, radius);
    const ordered = orderStops(start, chosen);
    const km = routeKm(start, ordered);
    return { ordered, km, minutes: tripMinutes(km, ordered.length), url: googleRouteUrl(start, ordered) };
  }, [start, candidates, max, radius]);

  const cov = useMemo(() => coverage(points), [points]);

  async function markContacted(p: MapPoint) {
    setBusy(p.id);
    setErr(null);
    const { error } = await createClient().from("PROSPECTS").update({ stage: "contacted" }).eq("id", p.id);
    setBusy(null);
    if (error) setErr(error.message);
    else {
      setDone((d) => ({ ...d, [p.id]: true }));
      router.refresh();
    }
  }

  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs ${on ? "border-maroon bg-maroon text-cream" : "border-cream-deep bg-white text-ink-soft"}`;
  let prev: LatLng = start;

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-card-lg shadow-soft p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-sm text-ink-soft">Start from</label>
          <select value={startKey} onChange={(e) => setStartKey(e.target.value)} className={inputCls} aria-label="Start from">
            <option value="kitengela-default">Kitengela centre</option>
            {gps && <option value="gps">My location</option>}
            {areas.map((a) => (
              <option key={a.key} value={a.key}>
                Middle of {a.key}
              </option>
            ))}
          </select>
          <button onClick={useMyLocation} className="rounded-card border border-cream-deep bg-white px-3 py-2 text-sm">
            📍 Use my location
          </button>
          {gpsMsg && <span className="text-xs text-red-bright">{gpsMsg}</span>}
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-sm text-ink-soft">Visit</span>
          {PROSPECT_STAGES.filter((s) => s.value !== "customer" && s.value !== "not_interested").map((s) => (
            <button key={s.value} className={chip(!!stages[s.value])} onClick={() => setStages((x) => ({ ...x, [s.value]: !x[s.value] }))}>
              {s.icon} {s.label}
            </button>
          ))}
          <button className={chip(withCustomers)} onClick={() => setWithCustomers((v) => !v)}>
            ✅ Also check on customers
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-sm text-ink-soft">
            Stops: <strong className="text-ink">{max}</strong>
            <input type="range" min={3} max={10} value={max} onChange={(e) => setMax(Number(e.target.value))} className="block w-full" aria-label="Number of stops" />
          </label>
          <label className="text-sm text-ink-soft">
            Stay within: <strong className="text-ink">{radius} km</strong> of the start
            <input type="range" min={3} max={50} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="block w-full" aria-label="Radius in kilometres" />
          </label>
        </div>
        <p className="text-xs text-ink-soft">
          Interested and Sampled prospects come first, then Contacted, then New. Closer ones win ties.
          {noGps.prospects + noGps.customers > 0 && ` ${noGps.prospects} prospect(s) and ${noGps.customers} customer(s) have no GPS yet, so they can't be planned.`}
        </p>
      </div>

      {plan.ordered.length === 0 ? (
        <div className="bg-white rounded-card-lg shadow-soft p-6 text-sm text-ink-soft" data-testid="no-stops">
          No stops match. Try a larger distance, more stages, or collect some prospects with GPS from the Field Collect app.
        </div>
      ) : (
        <>
          <div className="bg-white rounded-card-lg shadow-soft p-4 flex flex-wrap items-center gap-4">
            <div>
              <div className="text-2xl font-semibold text-maroon" data-testid="summary">
                {plan.ordered.length} stops · about {plan.km.toFixed(1)} km
              </div>
              <div className="text-xs text-ink-soft">About {fmtDuration(plan.minutes)} with 10 minutes at each stop. Estimates from straight-line distance; Google Maps gives the real drive.</div>
            </div>
            <span className="flex-1" />
            {plan.url && (
              <a href={plan.url} target="_blank" rel="noreferrer" className="bg-maroon hover:bg-red text-cream rounded-card px-4 py-3 text-sm font-medium">
                🧭 Open route in Google Maps
              </a>
            )}
          </div>

          <RouteMapLoader start={start} stops={plan.ordered.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng }))} />

          {err && <p className="text-sm text-red-bright">{err}</p>}
          <ol className="space-y-3">
            {plan.ordered.map((p, i) => {
              const leg = roadKm(prev, p);
              prev = p;
              const wa = p.phone ? waNumber(p.phone) : null;
              const meta = p.kind === "prospect" ? stageMeta(p.status ?? "new") : null;
              return (
                <li key={p.id} className="bg-white rounded-card-lg shadow-soft p-4 flex gap-3">
                  <div className="h-8 w-8 shrink-0 rounded-full bg-maroon text-cream flex items-center justify-center text-sm font-semibold">{i + 1}</div>
                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-ink">{p.name}</h3>
                      {meta ? (
                        <span className={`text-xs rounded-full px-2 py-0.5 ${meta.tone}`}>
                          {meta.icon} {meta.label}
                        </span>
                      ) : (
                        <span className="text-xs rounded-full px-2 py-0.5 bg-green-100 text-green-800">✅ Customer</span>
                      )}
                      <span className="text-xs text-ink-soft">{leg.toFixed(1)} km from {i === 0 ? "start" : "previous stop"}</span>
                    </div>
                    <p className="text-sm text-ink-soft">{[p.area, p.phone].filter(Boolean).join(" · ")}</p>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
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
                      <a href={mapsUrl(p.lat, p.lng)} target="_blank" rel="noreferrer" className="text-red underline">
                        📍 Directions
                      </a>
                      <span className="flex-1" />
                      {p.kind === "prospect" && p.status === "new" && !done[p.id] && (
                        <button disabled={busy === p.id} onClick={() => markContacted(p)} className="rounded-card border border-cream-deep px-3 py-1 text-xs disabled:opacity-60">
                          ✓ Visited — mark Contacted
                        </button>
                      )}
                      {done[p.id] && <span className="text-xs text-green-800">Marked Contacted</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <div className="bg-white rounded-card-lg shadow-soft p-4 space-y-2">
        <h2 className="font-semibold text-maroon">Coverage by area</h2>
        <p className="text-xs text-ink-soft">Areas with the most prospects and the fewest customers are your biggest untapped pockets. Areas come from the location text you typed, so keep spellings consistent.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-soft">
                <th className="py-1 pr-4">Area</th>
                <th className="py-1 pr-4">Customers</th>
                <th className="py-1 pr-4">Open prospects</th>
                <th className="py-1 pr-4">Warm (interested / sampled)</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {cov.map((r) => (
                <tr key={r.area} className="border-t border-cream-deep">
                  <td className="py-1 pr-4 capitalize">{r.area}</td>
                  <td className="py-1 pr-4">{r.customers}</td>
                  <td className="py-1 pr-4">{r.prospects}</td>
                  <td className="py-1 pr-4">{r.interested}</td>
                  <td className="py-1">
                    {r.prospects > 0 && r.customers === 0 && <span className="text-xs rounded-full px-2 py-0.5 bg-gold/30 text-maroon">No customers yet</span>}
                    {areas.some((a) => a.key === r.area) && (
                      <button onClick={() => setStartKey(r.area)} className="ml-2 text-xs text-red underline">
                        Plan from here
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {cov.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 text-ink-soft">
                    Nothing to show yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
