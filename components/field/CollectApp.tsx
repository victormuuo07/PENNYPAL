"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import VenueForm from "./VenueForm";
import VisitForm from "./VisitForm";
import SaleForm from "./SaleForm";
import QueueList from "./QueueList";
import { deleteEntry, getAllEntries, getRef, putEntry, requestPersistentStorage } from "@/lib/field/db";
import { refreshReference, syncNow } from "@/lib/field/sync";
import { warmOfflineCache, type OfflineStatus } from "@/lib/field/offline";
import type { LocalEntry, RefData, SyncResult } from "@/lib/field/types";

type Tab = "venue" | "visit" | "sale" | "queue";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "venue", label: "New venue", icon: "📍" },
  { id: "visit", label: "Visit", icon: "🚶" },
  { id: "sale", label: "Sale", icon: "💰" },
  { id: "queue", label: "Saved", icon: "🗂️" },
];

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export default function CollectApp() {
  const [tab, setTab] = useState<Tab>("venue");
  const [entries, setEntries] = useState<LocalEntry[]>([]);
  const [refData, setRefData] = useState<RefData | null>(null);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [syncInfo, setSyncInfo] = useState<SyncResult | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [offlineStatus, setOfflineStatus] = useState<OfflineStatus>("preparing");
  const syncingRef = useRef(false);

  const pending = entries.filter((e) => e.status === "pending").length;
  const failed = entries.filter((e) => e.status === "failed").length;
  const collectorName = refData?.user?.name ?? null;

  const reload = useCallback(async () => {
    try {
      setEntries(await getAllEntries());
      setStorageError(null);
    } catch (e) {
      setStorageError(e instanceof Error ? e.message : "Local storage is unavailable.");
    }
  }, []);

  const runSync = useCallback(
    async (opts?: { quiet?: boolean }) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      try {
        const result = await syncNow();
        setSyncInfo(result);
        if (result.state === "ok" && !opts?.quiet) setToast(`Synced ${result.sent} ${result.sent === 1 ? "entry" : "entries"} ✓`);
        // Refresh the cached venue list after a sync — new venues may have been approved.
        if (result.state !== "offline") setRefData((await refreshReference()) ?? (await getRef()));
      } catch (e) {
        setSyncInfo({ state: "error", sent: 0, failed: 0, remaining: 0, message: e instanceof Error ? e.message : "Sync failed." });
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        await reload();
      }
    },
    [reload]
  );

  // Startup: load what's on the phone, register the offline shell, then sync.
  useEffect(() => {
    setOnline(navigator.onLine);
    void reload();
    void getRef().then(setRefData);
    void requestPersistentStorage();

    // Store the app on the phone, then double-check every file is really there.
    // Without this, a phone that opens the app once and then loses signal can
    // get an unstyled page with dead buttons.
    const prepareOffline = async () => {
      if (process.env.NODE_ENV !== "production") {
        setOfflineStatus("unsupported");
        return;
      }
      if (!("serviceWorker" in navigator)) {
        setOfflineStatus("unsupported");
        return;
      }
      try {
        await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
        setOfflineStatus(await warmOfflineCache());
      } catch {
        setOfflineStatus("failed");
      }
    };
    void prepareOffline();

    if (navigator.onLine) {
      void refreshReference().then((r) => r && setRefData(r));
      void runSync({ quiet: true });
    }

    const onOnline = () => {
      setOnline(true);
      void runSync();
      void prepareOffline();
    };
    const onOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void runSync({ quiet: true });
    };
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeinstallprompt", onInstall);
    // iPhones have no background sync, so while the page is open we also retry on a timer.
    const timer = window.setInterval(() => {
      if (navigator.onLine) void runSync({ quiet: true });
    }, 45000);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.clearInterval(timer);
    };
  }, [reload, runSync]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  async function handleSaved(msg: string) {
    await reload();
    setToast(navigator.onLine ? `${msg} Sending…` : `${msg} It will send when you're back online.`);
    if (navigator.onLine) void runSync({ quiet: true });
  }

  async function handleRetry(id: string) {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    await putEntry({ ...e, status: "pending", note: null });
    await reload();
    void runSync();
  }

  async function handleDelete(id: string) {
    await deleteEntry(id);
    await reload();
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  }

  return (
    <div className="min-h-screen bg-cream">
      <header className="sticky top-0 z-20 bg-maroon text-cream shadow-soft">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold">🌶️ PennyPal Field</div>
            <div className="text-xs text-cream-deep truncate">{collectorName ?? "Signed in"}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[11px] px-2 py-1 rounded-full ${online ? "bg-green-500/20 text-green-100" : "bg-gold/30 text-gold"}`}
            >
              {online ? "● Online" : "● Offline"}
            </span>
            <a href="/dashboard" className="text-xs underline text-cream-deep">
              Dashboard
            </a>
          </div>
        </div>
        <nav className="max-w-xl mx-auto grid grid-cols-4 px-2 pb-2 gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-card px-1 py-2 text-xs font-medium ${tab === t.id ? "bg-white/20" : "hover:bg-white/10"}`}
            >
              <div className="text-base leading-none">{t.icon}</div>
              {t.label}
              {t.id === "queue" && entries.filter((e) => e.status !== "synced").length > 0 && (
                <span className="ml-1 inline-block min-w-[1.1rem] rounded-full bg-gold text-maroon px-1 text-[10px]">
                  {entries.filter((e) => e.status !== "synced").length}
                </span>
              )}
            </button>
          ))}
        </nav>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {storageError && (
          <div className="rounded-card bg-red-50 border border-red-bright/30 text-red-bright text-sm p-3">
            {storageError} Entries can&apos;t be saved on this phone. Try a different browser, and avoid private/incognito mode.
          </div>
        )}

        {offlineStatus === "ready" && (
          <p className="text-xs text-green-700 text-center">✓ Ready for offline use. You can lose signal and keep collecting.</p>
        )}
        {offlineStatus === "preparing" && (
          <p className="text-xs text-ink-soft text-center">⏳ Preparing offline mode… keep this page open until you see “Ready for offline use”.</p>
        )}
        {offlineStatus === "failed" && (
          <p className="text-xs text-red-bright text-center">
            ⚠️ Offline mode isn&apos;t ready yet. Stay connected and reload this page once, and wait for “Ready for offline use” before going out.
          </p>
        )}

        {(pending > 0 || failed > 0 || syncInfo?.state === "auth") && (
          <div className="rounded-card bg-white shadow-soft p-3 text-sm space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                {pending > 0 && (
                  <span className="font-medium text-ink">
                    {pending} {pending === 1 ? "entry" : "entries"} waiting to sync
                  </span>
                )}
                {pending === 0 && failed > 0 && <span className="font-medium text-red-bright">{failed} need attention (see Saved)</span>}
              </div>
              {pending > 0 && (
                <button
                  type="button"
                  onClick={() => runSync()}
                  disabled={syncing || !online}
                  className="bg-maroon hover:bg-red text-cream rounded-card px-3 py-2 text-sm font-medium disabled:opacity-60 shrink-0"
                >
                  {syncing ? "Syncing…" : "Sync now"}
                </button>
              )}
            </div>
            {!online && pending > 0 && <div className="text-xs text-ink-soft">No internet. These are saved safely on this phone and will send on their own when you reconnect.</div>}
            {syncInfo?.state === "auth" && (
              <div className="text-xs text-red-bright">
                {syncInfo.message}{" "}
                <a href="/login" className="underline">
                  Sign in
                </a>
              </div>
            )}
            {syncInfo?.state === "error" && syncInfo.message && <div className="text-xs text-red-bright">{syncInfo.message}</div>}
          </div>
        )}

        {installEvent && (
          <button type="button" onClick={install} className="w-full rounded-card border border-maroon text-maroon px-3 py-2 text-sm font-medium bg-white">
            📲 Install PennyPal Field on this phone
          </button>
        )}

        <section className="bg-white rounded-card-lg shadow-soft p-4">
          {tab === "venue" && <VenueForm collectorName={collectorName} onSaved={handleSaved} />}
          {tab === "visit" && <VisitForm refData={refData} collectorName={collectorName} onSaved={handleSaved} />}
          {tab === "sale" && <SaleForm refData={refData} collectorName={collectorName} onSaved={handleSaved} />}
          {tab === "queue" && <QueueList entries={entries} onDelete={handleDelete} onRetry={handleRetry} />}
        </section>

        {refData && (
          <p className="text-[11px] text-ink-soft text-center">
            Venue list updated {new Date(refData.refreshed_at).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} ·{" "}
            {refData.hotels.length} hotels · {refData.mamas.length} shops
          </p>
        )}
        {!refData && (
          <p className="text-[11px] text-ink-soft text-center">
            Open this page once with internet so the venue list is saved on your phone for offline Visit and Sale entries.
          </p>
        )}
      </main>

      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 bg-ink text-cream text-sm rounded-card px-4 py-2 shadow-soft max-w-[90vw]">
          {toast}
        </div>
      )}
    </div>
  );
}
