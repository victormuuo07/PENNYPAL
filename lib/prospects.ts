/** Shared by the phone form (lib/field) and the owner's Prospects page. */
export type ProspectStage = "new" | "contacted" | "interested" | "sampled" | "not_interested" | "customer";

export const PROSPECT_STAGES: { value: ProspectStage; label: string; icon: string; tone: string }[] = [
  { value: "new", label: "New", icon: "🆕", tone: "bg-cream-deep text-ink" },
  { value: "contacted", label: "Contacted", icon: "📞", tone: "bg-blue-100 text-blue-800" },
  { value: "interested", label: "Interested", icon: "⭐", tone: "bg-gold/30 text-maroon" },
  { value: "sampled", label: "Sampled", icon: "🧂", tone: "bg-orange-100 text-orange-800" },
  { value: "not_interested", label: "Not interested", icon: "🚫", tone: "bg-gray-200 text-gray-700" },
  { value: "customer", label: "Customer", icon: "✅", tone: "bg-green-100 text-green-800" },
];

// Stages a rep can pick in the field (customer is set by converting).
export const FIELD_STAGES = PROSPECT_STAGES.filter((s) => s.value !== "customer");

export const OUTLET_TYPES: { value: string; label: string }[] = [
  { value: "hotel", label: "Hotel" },
  { value: "restaurant", label: "Restaurant" },
  { value: "mama_mboga", label: "Mama Mboga" },
  { value: "shop", label: "Shop / Kiosk" },
  { value: "other", label: "Other" },
];

export const stageMeta = (s: string) => PROSPECT_STAGES.find((x) => x.value === s) ?? PROSPECT_STAGES[0];
