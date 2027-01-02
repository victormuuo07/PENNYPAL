"use client";

import dynamic from "next/dynamic";
import type { RouteMapProps } from "./RouteMap";

const RouteMap = dynamic(() => import("./RouteMap"), {
  ssr: false,
  loading: () => <div className="h-[45vh] rounded-card-lg bg-cream-deep animate-pulse" />,
});

export default function RouteMapLoader(props: RouteMapProps) {
  return <RouteMap {...props} />;
}
