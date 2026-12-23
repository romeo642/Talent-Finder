// POST /.netlify/functions/verify-payment
// Headers: Authorization: Bearer <user's Supabase access token>
// Body: { "reference": "..." }

import { activate } from "./lib/activate.js";
import { sendSms } from "./lib/textbee.js";

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function handler(event) {
  if (event.httpMethod !== "POST") return reply(405, { error: "Use POST" });
  if (!process.env.PAYSTACK_SECRET_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return reply(503, { error: "Paystack is not configured on the server yet." });
  }

  const token = (event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let reference;
  try {
    reference = JSON.parse(event.body || "{}").reference;
  } catch {
    return reply(400, { error: "Bad JSON" });
  }
  if (!token || !reference) return reply(400, { error: "Missing token or reference" });

  const userResponse = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!userResponse.ok) return reply(401, { error: "Please sign in again" });
  const user = await userResponse.json();

  const pay = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } }
  );
  const result = await pay.json();
  if (!pay.ok || !result.status || result.data.status !== "success") {
    return reply(402, { error: "Payment not successful", detail: result.message });
  }
  if (result.data.metadata && result.data.metadata.user_id && result.data.metadata.user_id !== user.id) {
    return reply(403, { error: "This payment belongs to another account." });
  }

  const out = await activate({
    userId: user.id,
    reference: result.data.reference,
    amount: result.data.amount,
    currency: result.data.currency,
  });
  if (out.ok && user.phone) {
    await sendSms(
      [user.phone],
      "Talent Finder payment received. Reference " + result.data.reference + ". Paid until " + out.expires_at + ".",
    ).catch(() => {});
  }
  return out.ok ? reply(200, out) : reply(400, out);
}
