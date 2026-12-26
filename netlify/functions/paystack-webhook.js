// Paystack dashboard -> Settings -> API Keys & Webhooks
// Webhook URL: https://talentfinder2026.netlify.app/.netlify/functions/paystack-webhook

import { createHmac, timingSafeEqual } from "node:crypto";
import { activate, markFailed } from "./lib/activate.js";
import { verifyTransaction } from "./lib/paystack.js";

export async function handler(event) {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Use POST" };
  if (!process.env.PAYSTACK_SECRET_KEY) return { statusCode: 503, body: "Paystack is not configured." };

  const raw = event.isBase64Encoded
    ? Buffer.from(event.body || "", "base64").toString("utf8")
    : event.body || "";

  const expected = createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(raw).digest("hex");
  const sent = event.headers["x-paystack-signature"] || event.headers["X-Paystack-Signature"] || "";
  const a = Buffer.from(expected);
  const b = Buffer.from(String(sent));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { statusCode: 401, body: "Bad signature" };

  const payload = JSON.parse(raw);
  const data = payload.data || {};
  if (payload.event === "charge.success") {
    const checked = await verifyTransaction(data.reference || "");
    if (!checked.ok) {
      return checked.retry
        ? { statusCode: 502, body: "Verify failed" }
        : { statusCode: 200, body: "ignored" };
    }
    const userId = (checked.data.metadata && checked.data.metadata.user_id) || (data.metadata && data.metadata.user_id);
    const channel = (checked.data.metadata && checked.data.metadata.channel) || "card";
    const out = await activate({
      userId,
      reference: checked.data.reference,
      amount: checked.data.amount,
      currency: checked.data.currency,
      channel,
      email: (checked.data.customer && checked.data.customer.email) || (data.customer && data.customer.email) || null,
    });
    if (!out.ok) console.error("Webhook activate failed:", out.error);
    return { statusCode: out.ok ? 200 : 500, body: out.ok ? "ok" : "activate failed" };
  }
  if (payload.event === "charge.failed" && data.reference) {
    await markFailed({
      userId: data.metadata && data.metadata.user_id,
      reference: data.reference,
      amount: data.amount,
      currency: data.currency,
    });
  }
  return { statusCode: 200, body: "ok" };
}
