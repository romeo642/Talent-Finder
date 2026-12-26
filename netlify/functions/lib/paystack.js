// Server-side Paystack checks. The secret never leaves this file's environment.

import { priceOk } from "./prices.js";

export async function verifyTransaction(reference) {
  const response = await fetch(
    "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference),
    { headers: { Authorization: "Bearer " + process.env.PAYSTACK_SECRET_KEY } },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.status || !body.data) {
    return { ok: false, retry: response.status >= 500 || response.status === 429, error: "Paystack could not be checked." };
  }
  const data = body.data;
  if (data.status !== "success") return { ok: false, retry: false, error: "Payment not successful" };
  if (data.reference !== reference || !priceOk(data.currency, data.amount)) {
    return { ok: false, retry: false, error: "Amount, currency, or reference does not match." };
  }
  return { ok: true, data };
}
