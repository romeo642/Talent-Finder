// Shared by verify-payment.js and paystack-webhook.js.
// Records a payment once, then extends the user's subscription by 365 days.

import { addMonths, planByAmount, priceOk, PLANS } from "./prices.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sbHeaders(extra = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export async function activate({ userId, reference, amount, currency, channel, email }) {
  const url = process.env.SUPABASE_URL;

  if (!UUID.test(userId || "")) return { ok: false, error: "Bad user id" };
  if (!reference) return { ok: false, error: "Missing payment reference" };
  if (!priceOk(currency, amount)) {
    return { ok: false, error: "Amount or currency does not match the price" };
  }

  const ins = await fetch(`${url}/rest/v1/payments`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "return=minimal" }),
    body: JSON.stringify({
      user_id: userId,
      reference,
      amount,
      currency,
      status: "paid",
      paid_at: new Date().toISOString(),
    }),
  });
  if (ins.status === 409) return { ok: true, already: true };
  if (!ins.ok) return { ok: false, error: await ins.text() };

  const cur = await fetch(
    `${url}/rest/v1/subscriptions?user_id=eq.${userId}&select=expires_at`,
    { headers: sbHeaders() }
  );
  const rows = cur.ok ? await cur.json() : [];
  const planId = planByAmount(amount);
  if (!planId) return { ok: false, error: "Amount or currency does not match a plan" };
  const expiresAt = addMonths(rows[0] && rows[0].expires_at, PLANS[planId].months);
  const paidChannel = channel === "mobile_money" ? "mobile_money" : "card";

  const up = await fetch(`${url}/rest/v1/subscriptions`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify({
      user_id: userId,
      status: "active",
      plan: planId,
      expires_at: expiresAt,
      channel: paidChannel,
      email: email || null,
      cancelled_at: null,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!up.ok) return { ok: false, error: await up.text() };

  return { ok: true, expires_at: expiresAt };
}

export async function markFailed({ userId, reference, amount, currency }) {
  const url = process.env.SUPABASE_URL;
  if (!UUID.test(userId || "") || !reference || !url) return { ok: false };
  await fetch(`${url}/rest/v1/payments`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "return=minimal" }),
    body: JSON.stringify({
      user_id: userId,
      reference,
      amount: Number(amount) || 0,
      currency: currency || "GHS",
      status: "failed",
      paid_at: null,
    }),
  });
  const cur = await fetch(
    `${url}/rest/v1/subscriptions?user_id=eq.${userId}&select=expires_at,status`,
    { headers: sbHeaders() }
  );
  const row = cur.ok ? (await cur.json())[0] : null;
  if (row && row.expires_at && new Date(row.expires_at) > new Date() && row.status !== "expired") {
    return { ok: true, kept: true };
  }
  await fetch(`${url}/rest/v1/subscriptions`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify({
      user_id: userId,
      status: "payment_failed",
      expires_at: (row && row.expires_at) || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  return { ok: true };
}
