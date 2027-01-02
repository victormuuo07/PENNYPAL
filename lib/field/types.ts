export type EntryType = "venue" | "visit" | "sale";
export type VenueType = "hotel" | "restaurant" | "mama_mboga" | "shop" | "other";

/**
 * Local lifecycle of an entry on the phone:
 *   pending -> waiting to be uploaded
 *   synced  -> the server has it (it may still be awaiting owner review)
 *   failed  -> the server refused it; needs a look (see `note`)
 */
export type LocalStatus = "pending" | "synced" | "failed";

export type LocalEntry = {
  /** Generated on the phone. The same id is the primary key on the server,
   *  which is what makes a retried upload harmless. */
  id: string;
  entry_type: EntryType;
  payload: Record<string, unknown>;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  /** When it happened in the field (device clock), ISO string. */
  collected_at: string;
  collector_name: string | null;
  photo: Blob | null;
  photo_uploaded: boolean;
  status: LocalStatus;
  note: string | null;
  attempts: number;
  synced_at: string | null;
  /** One-line description shown in the queue. */
  summary: string;
};

export type RefVenue = {
  id: string;
  name: string;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type RefUser = {
  id: string;
  name: string | null;
  role: string | null;
  sales_person_id: string | null;
};

/** Snapshot of server data cached on the phone for use offline. */
export type RefData = {
  hotels: RefVenue[];
  mamas: RefVenue[];
  user: RefUser | null;
  refreshed_at: string;
};

export type SyncState = "ok" | "offline" | "auth" | "busy" | "error" | "nothing";

export type SyncResult = {
  state: SyncState;
  sent: number;
  failed: number;
  remaining: number;
  message?: string;
};
