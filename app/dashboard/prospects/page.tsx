import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/requireOwner";
import ProspectsBoard, { type Prospect } from "./components/ProspectsBoard";

export const dynamic = "force-dynamic";

export default async function ProspectsPage() {
  await requireOwner();
  const supabase = createClient();

  const { data, error } = await supabase.from("PROSPECTS").select("*").order("created_at", { ascending: false }).limit(1000);

  if (error) {
    const missing = /PROSPECTS/.test(error.message) && /does not exist|schema cache/i.test(error.message);
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold text-maroon">Prospects</h1>
        <div className="bg-white rounded-card-lg shadow-soft p-6 text-sm">
          {missing ? (
            <>
              <p className="font-medium text-ink">Prospects aren&apos;t set up in Supabase yet.</p>
              <p className="text-ink-soft mt-1">
                Open the Supabase SQL editor and run <code>supabase/field_schema.sql</code> again (it is safe to re-run), then reload this page.
              </p>
            </>
          ) : (
            <p className="text-red-bright">Could not load prospects: {error.message}</p>
          )}
        </div>
      </div>
    );
  }

  const prospects = (data ?? []) as Omit<Prospect, "photo_url">[];

  const paths = prospects.map((p) => p.photo_path).filter((p): p is string => !!p);
  const urlByPath = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage.from("field-photos").createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urlByPath.set(s.path, s.signedUrl);
  }

  const withPhotos: Prospect[] = prospects.map((p) => ({ ...p, photo_url: p.photo_path ? urlByPath.get(p.photo_path) ?? null : null }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-maroon">Prospects</h1>
        <p className="text-ink-soft text-sm">
          Shops, hotels and Mama Mbogas that don&apos;t stock SpiseUp yet, captured from the field. Move them along as you talk to them, and
          convert them to customers when they order. They are kept apart from your customers, so your sales and hotel numbers are unaffected.
        </p>
      </div>
      <ProspectsBoard prospects={withPhotos} />
    </div>
  );
}
