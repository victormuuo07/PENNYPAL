"use client";

import { useMemo, useState } from "react";
import GpsField from "./GpsField";
import VenuePicker from "./VenuePicker";
import { queueEntry } from "@/lib/field/queue";
import type { GpsFix } from "@/lib/field/gps";
import type { RefData } from "@/lib/field/types";
import { CUSTOMER_TYPES, PRODUCTS, VAT_RATE } from "@/lib/products";
import { todayEat } from "@/lib/field/utils";

export default function SaleForm({
  refData,
  collectorName,
  onSaved,
}: {
  refData: RefData | null;
  collectorName: string | null;
  onSaved: (msg: string) => void;
}) {
  const [form, setForm] = useState({
    customer_name: "",
    phone: "",
    location: "",
    customer_type: CUSTOMER_TYPES[0],
    product: Object.keys(PRODUCTS)[0],
    quantity: 1,
    payment_status: "Paid",
    amount_paid: 0,
    due_date: "",
    date: todayEat(),
  });
  const [hotelId, setHotelId] = useState("");
  const [mamaId, setMamaId] = useState("");
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  const isHotel = form.customer_type === "Hotel/Restaurant";
  const isMama = form.customer_type === "Shop/Mama Mboga (B2B)";
  const unitPrice = PRODUCTS[form.product].price;
  const subtotal = unitPrice * form.quantity;
  const vat = useMemo(() => Math.round(subtotal * VAT_RATE), [subtotal]);
  const total = subtotal + vat;
  const isCredit = form.payment_status === "Credit";

  function pickVenue(kind: "hotel" | "mama", id: string) {
    if (kind === "hotel") setHotelId(id);
    else setMamaId(id);
    const v = (kind === "hotel" ? refData?.hotels : refData?.mamas)?.find((x) => x.id === id);
    if (v) {
      setForm((f) => ({ ...f, customer_name: f.customer_name || v.name, location: f.location || v.location || "" }));
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.customer_name.trim()) {
      setError("Enter the customer name.");
      return;
    }
    if (form.quantity < 1) {
      setError("Quantity must be at least 1.");
      return;
    }
    if (isCredit && !form.due_date) {
      setError("Pick the date the customer will pay by.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await queueEntry({
        entry_type: "sale",
        payload: {
          customer_name: form.customer_name.trim(),
          phone: form.phone,
          location: form.location,
          customer_type: form.customer_type,
          product: form.product,
          quantity: form.quantity,
          unit_price: unitPrice,
          payment_status: form.payment_status,
          amount_paid: isCredit ? form.amount_paid : total,
          due_date: isCredit ? form.due_date : null,
          hotel_id: isHotel && hotelId ? hotelId : null,
          mama_id: isMama && mamaId ? mamaId : null,
          date: form.date,
          total_estimate: total,
        },
        summary: `Sale: ${form.quantity} × ${form.product} to ${form.customer_name.trim()} (KES ${total.toLocaleString()})`,
        gps,
        photo: null,
        collector_name: collectorName,
      });
      setForm((f) => ({ ...f, customer_name: "", phone: "", location: "", quantity: 1, amount_paid: 0, due_date: "", date: todayEat() }));
      setHotelId("");
      setMamaId("");
      setGps(null);
      onSaved("Sale saved on this phone.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save on this phone.");
    } finally {
      setSaving(false);
    }
  }

  const input = "w-full rounded-card border border-cream-deep px-3 py-3 text-base bg-white";

  return (
    <form onSubmit={save} className="space-y-3">
      <select value={form.customer_type} onChange={(e) => update("customer_type", e.target.value)} className={input}>
        {CUSTOMER_TYPES.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>

      {isHotel && (
        <div>
          <div className="text-xs text-ink-soft mb-1">Tracked hotel (optional — also logs a refill in Distribution)</div>
          <VenuePicker venues={refData?.hotels ?? []} value={hotelId} onChange={(id) => pickVenue("hotel", id)} placeholder="Search hotel…" />
        </div>
      )}
      {isMama && (
        <div>
          <div className="text-xs text-ink-soft mb-1">Tracked shop (optional — also logs a purchase in Distribution)</div>
          <VenuePicker venues={refData?.mamas ?? []} value={mamaId} onChange={(id) => pickVenue("mama", id)} placeholder="Search shop…" />
        </div>
      )}

      <input required placeholder="Customer name *" value={form.customer_name} onChange={(e) => update("customer_name", e.target.value)} className={input} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input type="tel" inputMode="tel" placeholder="Phone" value={form.phone} onChange={(e) => update("phone", e.target.value)} className={input} />
        <input placeholder="Location" value={form.location} onChange={(e) => update("location", e.target.value)} className={input} />
      </div>

      <select value={form.product} onChange={(e) => update("product", e.target.value)} className={input}>
        {Object.entries(PRODUCTS).map(([name, p]) => (
          <option key={name} value={name}>
            {name} — KES {p.price}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-ink-soft">
          Quantity
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={form.quantity}
            onChange={(e) => update("quantity", Number(e.target.value))}
            className={`${input} mt-1`}
          />
        </label>
        <label className="text-xs text-ink-soft">
          Sale date
          <input type="date" max={todayEat()} value={form.date} onChange={(e) => update("date", e.target.value)} className={`${input} mt-1`} />
        </label>
      </div>

      <div className="rounded-card bg-cream-deep/60 px-3 py-2 text-sm space-y-1">
        <div className="flex justify-between text-ink-soft">
          <span>Subtotal</span>
          <span>KES {subtotal.toLocaleString()}</span>
        </div>
        <div className="flex justify-between text-ink-soft">
          <span>VAT (16%)</span>
          <span>KES {vat.toLocaleString()}</span>
        </div>
        <div className="flex justify-between font-semibold text-maroon border-t border-cream-deep pt-1">
          <span>Total</span>
          <span>KES {total.toLocaleString()}</span>
        </div>
      </div>

      <select value={form.payment_status} onChange={(e) => update("payment_status", e.target.value)} className={input}>
        <option>Paid</option>
        <option>Credit</option>
      </select>
      {isCredit && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-ink-soft">
            Paid now (KES)
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={form.amount_paid}
              onChange={(e) => update("amount_paid", Number(e.target.value))}
              className={`${input} mt-1`}
            />
          </label>
          <label className="text-xs text-ink-soft">
            Pays the balance by
            <input type="date" value={form.due_date} onChange={(e) => update("due_date", e.target.value)} className={`${input} mt-1`} />
          </label>
        </div>
      )}

      <GpsField value={gps} onChange={setGps} />
      {error && <p className="text-red-bright text-sm">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full bg-maroon hover:bg-red text-cream rounded-card px-4 py-3 text-base font-medium disabled:opacity-60"
      >
        {saving ? "Saving…" : "💾 Save sale"}
      </button>
      <p className="text-xs text-ink-soft">The invoice number is issued by the server when this syncs.</p>
    </form>
  );
}
