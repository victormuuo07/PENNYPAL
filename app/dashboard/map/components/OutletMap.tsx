"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { PROSPECT_STAGES, OUTLET_TYPES, stageMeta } from "@/lib/prospects";
import { mapsUrl } from "@/lib/field/utils";

export type MapPoint = {
  id: string;
  kind: "customer" | "prospect";
  group: string; // hotel | shop | restaurant | mama_mboga | other ...
  name: string;
  area: string | null;
  phone: string | null;
  status: string | null; // customer status, or prospect stage
  lat: number;
  lng: number;
};

// Customers are maroon; prospects take their stage colour.
const STAGE_COLOR: Record<string, string> = {
  new: "#6b7280",
  contacted: "#2563eb",
  interested: "#d99a00",
  sampled: "#ea580c",
  not_interested: "#b4b4b4",
};
const CUSTOMER_COLOR = "#7a1f1f";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
function waNumber(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("254") && d.length === 12) return d;
  if (d.startsWith("0") && d.length === 10) return "254" + d.slice(1);
  if (d.length === 9) return "254" + d;
  return d.length >= 10 ? d : null;
}
const typeLabel = (v: string) => (OUTLET_TYPES.find((t) => t.value === v)?.label ?? v);

function popupHtml(p: MapPoint): string {
  const wa = p.phone ? waNumber(p.phone) : null;
  const tag =
    p.kind === "customer"
      ? `<span style="color:${CUSTOMER_COLOR}">✅ Customer${p.status ? ` · ${esc(p.status)}` : ""}</span>`
      : `<span>${stageMeta(p.status ?? "new").icon} ${esc(stageMeta(p.status ?? "new").label)}</span>`;
  const links = [
    p.phone ? `<a href="tel:${esc(p.phone)}">📞 Call</a>` : "",
    wa ? `<a href="https://wa.me/${wa}" target="_blank" rel="noreferrer">🟢 WhatsApp</a>` : "",
    `<a href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noreferrer">📍 Directions</a>`,
  ].filter(Boolean);
  return `<div style="font-size:13px;line-height:1.4"><strong>${esc(p.name)}</strong><br>${esc(typeLabel(p.group))}${p.area ? ` · ${esc(p.area)}` : ""}<br>${tag}${p.phone ? `<br>${esc(p.phone)}` : ""}<div style="margin-top:6px;display:flex;gap:10px;flex-wrap:wrap">${links.join("")}</div></div>`;
}

export default function OutletMap({ points }: { points: MapPoint[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const didFit = useRef(false);
  const meLayer = useRef<L.CircleMarker | null>(null);

  const [showCustomers, setShowCustomers] = useState(true);
  const [stages, setStages] = useState<Record<string, boolean>>({ new: true, contacted: true, interested: true, sampled: true, not_interested: false });
  const [type, setType] = useState("all");
  const [locating, setLocating] = useState<string | null>(null);

  const visible = useMemo(
    () =>
      points.filter((p) => {
        if (type !== "all") {
          const g = p.group === "restaurant" ? "hotel" : p.group === "mama_mboga" ? "shop" : p.group;
          const t = type === "restaurant" ? "hotel" : type === "mama_mboga" ? "shop" : type;
          if (g !== t) return false;
        }
        return p.kind === "customer" ? showCustomers : !!stages[p.status ?? "new"];
      }),
    [points, type, showCustomers, stages]
  );

  // create the map once
  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView([-1.4731, 36.9637], 11); // Kitengela
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // redraw pins when filters change
  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    for (const p of visible) {
      const color = p.kind === "customer" ? CUSTOMER_COLOR : STAGE_COLOR[p.status ?? "new"] ?? "#6b7280";
      L.circleMarker([p.lat, p.lng], {
        radius: p.kind === "customer" ? 9 : 8,
        color: "#fff",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      })
        .bindPopup(popupHtml(p))
        .bindTooltip(p.name)
        .addTo(g);
    }
    if (!didFit.current && visible.length > 0) {
      m.fitBounds(L.latLngBounds(visible.map((p) => [p.lat, p.lng] as [number, number])).pad(0.15), { maxZoom: 15 });
      didFit.current = true;
    }
  }, [visible]);

  function fitAll() {
    if (map.current && visible.length > 0)
      map.current.fitBounds(L.latLngBounds(visible.map((p) => [p.lat, p.lng] as [number, number])).pad(0.15), { maxZoom: 15 });
  }

  function locateMe() {
    if (!navigator.geolocation) return setLocating("This browser can't give a location.");
    setLocating("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        meLayer.current?.remove();
        meLayer.current = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).addTo(map.current!).bindTooltip("You are here");
        map.current!.setView(ll, 14);
        setLocating(null);
      },
      () => setLocating("Couldn't get your location. Allow location access for this site."),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const n = (pred: (p: MapPoint) => boolean) => points.filter(pred).length;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs ${on ? "border-maroon bg-maroon text-cream" : "border-cream-deep bg-white text-ink-soft"}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <button className={chip(showCustomers)} onClick={() => setShowCustomers((v) => !v)}>
          <span style={{ color: showCustomers ? "#fff" : CUSTOMER_COLOR }}>●</span> Customers ({n((p) => p.kind === "customer")})
        </button>
        {PROSPECT_STAGES.filter((s) => s.value !== "customer").map((s) => (
          <button key={s.value} className={chip(!!stages[s.value])} onClick={() => setStages((x) => ({ ...x, [s.value]: !x[s.value] }))}>
            <span style={{ color: STAGE_COLOR[s.value] }}>●</span> {s.label} ({n((p) => p.kind === "prospect" && p.status === s.value)})
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 items-center text-sm">
        <select value={type} onChange={(e) => setType(e.target.value)} className="rounded-card border border-cream-deep px-3 py-2 text-sm bg-white" aria-label="Outlet type">
          <option value="all">All types</option>
          <option value="hotel">Hotels &amp; restaurants</option>
          <option value="shop">Shops &amp; Mama Mbogas</option>
          <option value="other">Other</option>
        </select>
        <button onClick={fitAll} className="rounded-card border border-cream-deep bg-white px-3 py-2 text-sm">
          Show all pins
        </button>
        <button onClick={locateMe} className="rounded-card border border-cream-deep bg-white px-3 py-2 text-sm">
          📍 Where am I
        </button>
        <span className="text-xs text-ink-soft">{visible.length} on the map</span>
        {locating && <span className="text-xs text-red-bright">{locating}</span>}
      </div>
      <div ref={el} className="h-[65vh] min-h-[320px] w-full rounded-card-lg overflow-hidden shadow-soft z-0" data-testid="map" />
      {points.length === 0 && (
        <p className="text-sm text-ink-soft">
          Nothing to show yet. Pins appear once a customer or prospect has GPS saved, for example from the Field Collect app.
        </p>
      )}
    </div>
  );
}
