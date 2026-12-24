"use client";

import { useEffect, useRef, useState } from "react";
import { compressImage } from "@/lib/field/image";

export default function PhotoField({
  label = "Photo",
  value,
  onChange,
}: {
  label?: string;
  value: Blob | null;
  onChange: (b: Blob | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!value) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await compressImage(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not use that photo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="rounded-card border border-cream-deep p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium text-ink">📷 {label}</div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="bg-maroon hover:bg-red text-cream rounded-card px-3 py-2 text-sm font-medium disabled:opacity-60"
        >
          {busy ? "Processing…" : value ? "Retake" : "Take photo"}
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {preview && (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Preview" className="h-20 w-20 object-cover rounded-card border border-cream-deep" />
          <div className="text-xs text-ink-soft">
            {value ? `${Math.round(value.size / 1024)} KB` : ""}
            <button type="button" onClick={() => onChange(null)} className="block text-ink-soft underline mt-1">
              Remove
            </button>
          </div>
        </div>
      )}
      {error && <div className="text-xs text-red-bright">{error}</div>}
    </div>
  );
}
