import { putEntry, requestPersistentStorage } from "./db";
import type { EntryType, LocalEntry } from "./types";
import type { GpsFix } from "./gps";
import { newId } from "./utils";

/**
 * Saves a new entry on the phone. This is the ONLY thing the Save button
 * needs to succeed — it never touches the network, so it works the same
 * with or without signal.
 */
export async function queueEntry(input: {
  entry_type: EntryType;
  payload: Record<string, unknown>;
  summary: string;
  gps: GpsFix | null;
  photo: Blob | null;
  collector_name: string | null;
}): Promise<LocalEntry> {
  const entry: LocalEntry = {
    id: newId(),
    entry_type: input.entry_type,
    payload: input.payload,
    latitude: input.gps?.latitude ?? null,
    longitude: input.gps?.longitude ?? null,
    accuracy_m: input.gps?.accuracy_m ?? null,
    collected_at: new Date().toISOString(),
    collector_name: input.collector_name,
    photo: input.photo,
    photo_uploaded: false,
    status: "pending",
    note: null,
    attempts: 0,
    synced_at: null,
    summary: input.summary,
  };
  await putEntry(entry);
  // Ask the browser to protect unsynced data from being cleared. Best effort.
  void requestPersistentStorage();
  return entry;
}
