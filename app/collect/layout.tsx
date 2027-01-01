import type { Metadata, Viewport } from "next";

// The offline field app lives outside /dashboard on purpose: its own light
// shell (no sidebar, no server-side data fetching in the layout) so the page
// can be cached by the service worker and opened with no signal.
export const metadata: Metadata = {
  title: "PennyPal Field",
  description: "Collect venues, visits and sales offline — syncs to PennyPal when you're back online.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PP Field", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#5c0f10",
  width: "device-width",
  initialScale: 1,
};

export default function CollectLayout({ children }: { children: React.ReactNode }) {
  return children;
}
