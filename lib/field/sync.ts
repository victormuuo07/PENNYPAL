import { createClient } from "@/lib/supabase/client";
import { getAllEntries, getRef, putEntry, deleteEntry, setRef } from "./db";
import type { LocalEntry, RefData, RefVenue, SyncResult } from "./types";

const KEEP_SYNCED_DAYS = 14;

type SbError = { message?: string; code?: string; status?: number; statusCode?: string | number } | null;

function isNetworkError(err: SbError | unknown): boolean {
  const e = err as SbError;
  const msg = String(e?.message ?? err ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|aborted/i.test(msg) || e?.status === 0;
}

function isAuthError(err: SbError): boolean {
  if (!err) return false;
  const msg = String(err.message ?? "");
  const status = Number(err.status ?? err.statusCode ?? 0);
  return status === 401 || /jwt|not authenticated|invalid token|refresh token/i.test(msg) || err.code === "PGRST301" || err.code === "PGRST303";
}

/** Runs `fn` only if no other tab/run is syncing right now. */
async function exclusive<T>(fn: () => Promise<T>, busy: T): Promise<T> {
  const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  if (locks?.request) {
    return locks.request("pennypal-field-sync", { ifAvailable: true }, async (lock) => (lock ? fn() : busy)) as Promise<T>;
  }
  return fn();
}

/**
 * Uploads everything pending, oldest first. Safe to call as often as you like:
 *  - every entry has a phone-generated id, so re-sending can't duplicate it;
 *  - a network drop mid-way just leaves the rest pending for next time;
 *  - the photo is uploaded BEFORE the row is inserted, so a row never points
 *    at a photo that isn't there.
 */
export async function syncNow(): Promise<SyncResult> {
  const idle: SyncResult = { state: "busy", sent: 0, failed: 0, remaining: 0, message: "Already syncing…" };
  return exclusive(run, idle);
}

async function run(): Promise<SyncResult> {
  const all = await getAllEntries();
  const pendingAtStart = all.filter((e) => e.status === "pending");
  if (pendingAtStart.length === 0) {
    await purgeOld(all);
    return { state: "nothing", sent: 0, failed: 0, remaining: 0 };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { state: "offline", sent: 0, failed: 0, remaining: pendingAtStart.length, message: "No internet right now." };
  }

  const supabase = createClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;
  if (!user) {
    return {
      state: "auth",
      sent: 0,
      failed: 0,
      remaining: pendingAtStart.length,
      message: "Your login expired. Sign in again — your saved entries are safe on this phone.",
    };
  }

  const ref = await getRef();
  let sent = 0;
  let failed = 0;

  for (const entry of pendingAtStart) {
    const outcome = await sendOne(entry, user.id, ref?.user?.name ?? null);
    if (outcome === "stop-network") {
      const remaining = (await getAllEntries()).filter((e) => e.status === "pending").length;
      return { state: "offline", sent, failed, remaining, message: "Lost the connection — will retry automatically." };
    }
    if (outcome === "stop-auth") {
      const remaining = (await getAllEntries()).filter((e) => e.status === "pending").length;
      return {
        state: "auth",
        sent,
        failed,
        remaining,
        message: "Your login expired. Sign in again — your saved entries are safe on this phone.",
      };
    }
    if (outcome === "sent") sent++;
    else failed++;
  }

  await purgeOld(await getAllEntries());
  const remaining = (await getAllEntries()).filter((e) => e.status === "pending").length;
  return { state: failed > 0 ? "error" : "ok", sent, failed, remaining };
}

type Outcome = "sent" | "failed" | "stop-network" | "stop-auth";

async function sendOne(entry: LocalEntry, userId: string, fallbackName: string | null): Promise<Outcome> {
  const supabase = createClient();
  const attempts = entry.attempts + 1;

  async function fail(note: string): Promise<Outcome> {
    await putEntry({ ...entry, attempts, status: "failed", note });
    return "failed";
  }

  // 1. Photo first.
  let photoPath: string | null = entry.photo_uploaded ? `${userId}/${entry.id}.jpg` : null;
  if (entry.photo && !entry.photo_uploaded) {
    const path = `${userId}/${entry.id}.jpg`;
    const { error } = await supabase.storage.from("field-photos").upload(path, entry.photo, {
      contentType: "image/jpeg",
      upsert: false,
    });
    const alreadyThere = !!error && (String((error as SbError)?.statusCode) === "409" || /already exists|duplicate/i.test(error.message ?? ""));
    if (error && !alreadyThere) {
      if (isNetworkError(error)) return "stop-network";
      if (isAuthError(error as SbError)) return "stop-auth";
      return fail(`Photo upload failed: ${error.message}`);
    }
    photoPath = path;
    entry = { ...entry, photo_uploaded: true };
    await putEntry(entry);
  }

  // 2. The staged row. Same id again (retry) => unique violation => already saved.
  const { error: insErr } = await supabase.from("FIELD_ENTRIES").insert({
    id: entry.id,
    entry_type: entry.entry_type,
    payload: entry.payload,
    latitude: entry.latitude,
    longitude: entry.longitude,
    accuracy_m: entry.accuracy_m,
    photo_path: photoPath,
    collected_by_name: entry.collector_name ?? fallbackName,
    collected_at: entry.collected_at,
  });
  if (insErr && insErr.code !== "23505") {
    if (isNetworkError(insErr)) return "stop-network";
    if (isAuthError(insErr as SbError)) return "stop-auth";
    if (/FIELD_ENTRIES/.test(insErr.message ?? "") && /does not exist|schema cache/i.test(insErr.message ?? "")) {
      return fail("The server isn't set up for field collection yet (run supabase/field_schema.sql).");
    }
    return fail(insErr.message);
  }

  // 3. Visits, sales and prospects post themselves; new CUSTOMER venues wait for an owner.
  const autoPost = entry.entry_type !== "venue" || entry.payload.relationship === "prospect";
  let note: string | null = autoPost ? null : "Sent — waiting for owner approval.";
  if (autoPost) {
    const { error: rpcErr } = await supabase.rpc("promote_field_entry", { p_id: entry.id });
    if (rpcErr) {
      if (isNetworkError(rpcErr)) return "stop-network";
      if (isAuthError(rpcErr as SbError)) return "stop-auth";
      // The data is safely on the server; an owner can finish it from the Field Inbox.
      note = `Sent, but couldn't be posted automatically (${rpcErr.message}). An owner can finish it in Field Inbox.`;
    }
  }

  await putEntry({ ...entry, attempts, status: "synced", note, synced_at: new Date().toISOString() });
  return "sent";
}

async function purgeOld(all: LocalEntry[]) {
  const cutoff = Date.now() - KEEP_SYNCED_DAYS * 86400000;
  for (const e of all) {
    if (e.status === "synced" && e.synced_at && new Date(e.synced_at).getTime() < cutoff) {
      await deleteEntry(e.id);
    }
  }
}

/**
 * Caches the venue list, and who the user is, on the phone so the Visit and
 * Sale forms can pick existing venues with no signal. Best effort: if it
 * fails (offline, not signed in) the previous snapshot stays.
 */
export async function refreshReference(): Promise<RefData | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return getRef();
  const supabase = createClient();
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) return getRef();

    async function venues(table: "HOTELS" | "MAMA_MBOGAS", nameCol: string): Promise<RefVenue[] | null> {
      // GPS columns only exist after supabase/field_schema.sql has been run, so fall back without them.
      let res = await supabase.from(table).select(`id, ${nameCol}, location, latitude, longitude`).order(nameCol);
      if (res.error && /latitude|longitude/i.test(res.error.message)) {
        res = (await supabase.from(table).select(`id, ${nameCol}, location`).order(nameCol)) as typeof res;
      }
      if (res.error || !res.data) return null;
      return (res.data as unknown as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        name: String(r[nameCol] ?? ""),
        location: (r.location as string | null) ?? null,
        latitude: (r.latitude as number | null) ?? null,
        longitude: (r.longitude as number | null) ?? null,
      }));
    }

    const [hotels, mamas, profileRes] = await Promise.all([
      venues("HOTELS", "hotel_name"),
      venues("MAMA_MBOGAS", "shop_name"),
      supabase.from("profiles").select("full_name, role, sales_person_id").eq("id", user.id).single(),
    ]);
    const prev = await getRef();
    const next: RefData = {
      hotels: hotels ?? prev?.hotels ?? [],
      mamas: mamas ?? prev?.mamas ?? [],
      user: {
        id: user.id,
        name: profileRes.data?.full_name ?? prev?.user?.name ?? user.email ?? null,
        role: profileRes.data?.role ?? prev?.user?.role ?? null,
        sales_person_id: profileRes.data?.sales_person_id ?? prev?.user?.sales_person_id ?? null,
      },
      refreshed_at: new Date().toISOString(),
    };
    await setRef(next);
    return next;
  } catch {
    return getRef();
  }
}
