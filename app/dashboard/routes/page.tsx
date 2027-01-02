import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/requireOwner";
import RoutePlanner from "./components/RoutePlanner";
import type { MapPoint } from "../map/components/OutletMap";

export const dynamic = "force-dynamic";

export default async function RoutesPage() {
  await requireOwner();
  const supabase = createClient();

  const [hotels, mamas, prospects] = await Promise.all([
    supabase.from("HOTELS").select("id, hotel_name, location, contact_phone, status, latitude, longitude"),
    supabase.from("MAMA_MBOGAS").select("id, shop_name, location, contact_phone, status, latitude, longitude"),
    supabase.from("PROSPECTS").select("id, name, outlet_type, stage, location, phone, latitude, longitude").neq("stage", "customer"),
  ]);

  const points: MapPoint[] = [];
  const noGps = { customers: 0, prospects: 0 };
  const add = (p: Omit<MapPoint, "lat" | "lng"> & { lat: number | null; lng: number | null }) => {
    if (p.lat == null || p.lng == null) noGps[p.kind === "customer" ? "customers" : "prospects"]++;
    else points.push({ ...p, lat: Number(p.lat), lng: Number(p.lng) });
  };
  for (const h of hotels.data ?? [])
    add({ id: h.id, kind: "customer", group: "hotel", name: h.hotel_name, area: h.location, phone: h.contact_phone, status: h.status, lat: h.latitude, lng: h.longitude });
  for (const m of mamas.data ?? [])
    add({ id: m.id, kind: "customer", group: "shop", name: m.shop_name, area: m.location, phone: m.contact_phone, status: m.status, lat: m.latitude, lng: m.longitude });
  for (const p of prospects.data ?? [])
    add({ id: p.id, kind: "prospect", group: p.outlet_type, name: p.name, area: p.location, phone: p.phone, status: p.stage, lat: p.latitude, lng: p.longitude });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-maroon">Route planner</h1>
        <p className="text-ink-soft text-sm">
          Pick where you are starting and how many stops you can do. It chooses the prospects worth visiting near you and puts them in a short
          order, then opens the whole trip in Google Maps.
        </p>
      </div>
      {prospects.error && (
        <div className="bg-white rounded-card-lg shadow-soft p-4 text-sm text-ink-soft">
          Prospects aren&apos;t set up in Supabase yet. Run <code>supabase/field_schema.sql</code> again to add them.
        </div>
      )}
      <RoutePlanner points={points} noGps={noGps} />
    </div>
  );
}
