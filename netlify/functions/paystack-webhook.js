// Paystack dashboard -> Settings -> API Keys & Webhooks
// Webhook URL: https://talentfinder2026.netlify.app/.netlify/functions/paystack-webhook

import { createHmac, timingSafeEqual } from "node:crypto";
import { activate } from "./lib/activate.js";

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
  if (payload.event === "charge.success") {
    const data = payload.data || {};
    const out = await activate({
      userId: data.metadata && data.metadata.user_id,
      reference: data.reference,
      amount: data.amount,
      currency: data.currency,
    });
    if (!out.ok) console.error("Webhook activate failed:", out.error);
  }

  return { statusCode: 200, body: "ok" };
}
