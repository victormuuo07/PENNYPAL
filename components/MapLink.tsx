import { mapsUrl } from "@/lib/field/utils";

/** Small "📍 Map" link for any venue that has saved GPS coordinates. */
export default function MapLink({ latitude, longitude }: { latitude?: number | null; longitude?: number | null }) {
  if (latitude == null || longitude == null) return null;
  return (
    <a
      href={mapsUrl(latitude, longitude)}
      target="_blank"
      rel="noreferrer"
      title={`${latitude}, ${longitude}`}
      className="ml-2 text-xs text-red underline whitespace-nowrap"
    >
      📍 Map
    </a>
  );
}
