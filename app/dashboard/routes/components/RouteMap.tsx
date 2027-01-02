"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type RouteMapProps = {
  start: { lat: number; lng: number };
  stops: { id: string; name: string; lat: number; lng: number }[];
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default function RouteMap({ start, stops }: RouteMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current).setView([start.lat, start.lng], 12);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const path: [number, number][] = [[start.lat, start.lng], ...stops.map((s) => [s.lat, s.lng] as [number, number])];
    if (stops.length > 0) L.polyline(path, { color: "#7a1f1f", weight: 3, opacity: 0.7, dashArray: "6 6" }).addTo(g);
    L.circleMarker([start.lat, start.lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).bindTooltip("Start").addTo(g);
    stops.forEach((s, i) => {
      L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: "",
          html: `<div style="background:#7a1f1f;color:#fff;border:2px solid #fff;border-radius:50%;width:26px;height:26px;display:flex;align-items:center;justify-content:center;font:600 13px system-ui;box-shadow:0 1px 4px rgba(0,0,0,.4)">${i + 1}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      })
        .bindTooltip(`${i + 1}. ${esc(s.name)}`)
        .addTo(g);
    });
    const all = L.latLngBounds(path);
    m.fitBounds(all.pad(0.2), { maxZoom: 15 });
  }, [start, stops]);

  return <div ref={el} className="h-[45vh] min-h-[280px] w-full rounded-card-lg overflow-hidden shadow-soft z-0" data-testid="route-map" />;
}
