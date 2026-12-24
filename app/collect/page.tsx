import CollectApp from "@/components/field/CollectApp";

// Nothing user-specific is rendered on the server — the app reads everything
// it needs from the phone (IndexedDB) — so the cached copy of this page
// works for any signed-in user, online or offline.
export const dynamic = "force-dynamic";

export default function CollectPage() {
  return <CollectApp />;
}
