"use client";

import dynamic from "next/dynamic";
import type { MapPoint } from "./OutletMap";

// Leaflet touches `window`, so it must only load in the browser.
const OutletMap = dynamic(() => import("./OutletMap"), {
  ssr: false,
  loading: () => <div className="h-[60vh] rounded-card-lg bg-cream-deep animate-pulse" />,
});

export default function MapLoader({ points }: { points: MapPoint[] }) {
  return <OutletMap points={points} />;
}
