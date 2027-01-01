// Single source of truth for the sales catalogue, shared by the Sales form
// and the offline field app so a field sale uses exactly the same prices.

export const PRODUCTS: Record<string, { price: number; unit: string }> = {
  "Sachet (dozen pack) - 40 KES": { price: 40, unit: "sachet" },
  "Sachet - 5 KES": { price: 5, unit: "sachet" },
  "Sachet - 20 KES": { price: 20, unit: "sachet" },
  "Sachet - 40 KES": { price: 40, unit: "sachet" },
  "Bottle (100g New)": { price: 150, unit: "bottle" },
  "Bottle (100g Refill)": { price: 120, unit: "bottle" },
  "Bottle (60g Refill)": { price: 80, unit: "bottle" },
  "Bottle (30g Refill)": { price: 50, unit: "bottle" },
};

export const CUSTOMER_TYPES = ["Consumer (B2C)", "Shop/Mama Mboga (B2B)", "Hotel/Restaurant"];

// Kenya standard VAT — matches the INVOICES.vat field.
export const VAT_RATE = 0.16;
