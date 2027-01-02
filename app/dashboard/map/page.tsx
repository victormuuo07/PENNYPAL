import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/requireOwner";
import MapLoader from "./components/MapLoader";
import type { MapPoint } from "./components/OutletMap";

export const dynamic = "force-dynamic";

export default async function MapPage() {
  await requireOwner();
  const supabase = createClient();

  const [hotels, mamas, prospects] = await Promise.all([
    supabase.from("HOTELS").select("id, hotel_name, location, contact_phone, status, latitude, longitude"),
    supabase.from("MAMA_MBOGAS").select("id, shop_name, location, contact_phone, status, latitude, longitude"),
    supabase.from("PROSPECTS").select("id, name, outlet_type, stage, location, phone, latitude, longitude").neq("stage", "customer"),
  ]);

  const points: MapPoint[] = [];
  let withoutGps = 0;
  const add = (p: Omit<MapPoint, "lat" | "lng"> & { lat: number | null; lng: number | null }) => {
    if (p.lat == null || p.lng == null) withoutGps++;
    else points.push({ ...p, lat: Number(p.lat), lng: Number(p.lng) });
  };
  for (const h of hotels.data ?? [])
    add({ id: h.id, kind: "customer", group: "hotel", name: h.hotel_name, area: h.location, phone: h.contact_phone, status: h.status, lat: h.latitude, lng: h.longitude });
  for (const m of mamas.data ?? [])
    add({ id: m.id, kind: "customer", group: "shop", name: m.shop_name, area: m.location, phone: m.contact_phone, status: m.status, lat: m.latitude, lng: m.longitude });
  for (const p of prospects.data ?? [])
    add({ id: p.id, kind: "prospect", group: p.outlet_type, name: p.name, area: p.location, phone: p.phone, status: p.stage, lat: p.latitude, lng: p.longitude });

  const missingTable = prospects.error && /PROSPECTS/.test(prospects.error.message) && /does not exist|schema cache/i.test(prospects.error.message);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-maroon">Map</h1>
        <p className="text-ink-soft text-sm">
          Your customers and the prospects you have found, on one map. Tap a pin for the phone number and directions.
          {withoutGps > 0 && ` ${withoutGps} outlet${withoutGps === 1 ? " has" : "s have"} no GPS saved yet, so ${withoutGps === 1 ? "it isn't" : "they aren't"} shown.`}
        </p>
      </div>
      {missingTable && (
        <div className="bg-white rounded-card-lg shadow-soft p-4 text-sm text-ink-soft">
          Prospects aren&apos;t set up in Supabase yet, so only customers are shown. Run <code>supabase/field_schema.sql</code> again to add them.
        </div>
      )}
      <MapLoader points={points} />
    </div>
  );
}
