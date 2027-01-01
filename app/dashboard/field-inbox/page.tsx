import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/requireOwner";
import InboxList, { type InboxEntry } from "./components/InboxList";

export const dynamic = "force-dynamic";

export default async function FieldInboxPage() {
  await requireOwner();
  const supabase = createClient();

  const { data, error } = await supabase
    .from("FIELD_ENTRIES")
    .select("id, entry_type, payload, latitude, longitude, accuracy_m, photo_path, collected_by_name, collected_at, status, review_note, reviewed_at, promoted_to, created_at")
    .order("created_at", { ascending: false })
    .limit(300);

  if (error) {
    const missing = /FIELD_ENTRIES/.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold text-maroon">Field Inbox</h1>
        <div className="bg-white rounded-card-lg shadow-soft p-6 text-sm">
          {missing ? (
            <>
              <p className="font-medium text-ink">Field collection isn&apos;t set up in Supabase yet.</p>
              <p className="text-ink-soft mt-1">
                Open the Supabase SQL editor and run <code>supabase/field_schema.sql</code> once, then reload this page.
              </p>
            </>
          ) : (
            <p className="text-red-bright">Could not load the inbox: {error.message}</p>
          )}
        </div>
      </div>
    );
  }

  const entries = (data ?? []) as Omit<InboxEntry, "photo_url">[];

  // Photos sit in a private bucket; hand the page short-lived links.
  const paths = entries.map((e) => e.photo_path).filter((p): p is string => !!p);
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage.from("field-photos").createSignedUrls(paths, 3600);
    for (const s of signed ?? []) {
      if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
    }
  }

  // Names that already exist, so the inbox can warn about a likely duplicate before you approve.
  const [{ data: hotels }, { data: mamas }] = await Promise.all([
    supabase.from("HOTELS").select("hotel_name"),
    supabase.from("MAMA_MBOGAS").select("shop_name"),
  ]);
  const existingHotels = (hotels ?? []).map((h) => String(h.hotel_name ?? "").trim().toLowerCase());
  const existingShops = (mamas ?? []).map((m) => String(m.shop_name ?? "").trim().toLowerCase());

  const withPhotos: InboxEntry[] = entries.map((e) => ({
    ...e,
    photo_url: e.photo_path ? urlByPath.get(e.photo_path) ?? null : null,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-maroon">Field Inbox</h1>
        <p className="text-ink-soft text-sm">
          What you and your reps collected in the field. New venues wait here for your approval. Visits and sales post
          themselves when the phone syncs.
        </p>
      </div>
      <InboxList entries={withPhotos} existingHotels={existingHotels} existingShops={existingShops} />
    </div>
  );
}
