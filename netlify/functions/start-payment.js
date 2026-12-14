// POST /.netlify/functions/start-payment
// Headers: Authorization: Bearer <user's Supabase access token>
// Body: { "currency": "GHS" | "ZMW" | "NGN" }
// The Paystack secret stays on the server. The browser only receives a checkout URL.

import { PRICES } from "./lib/prices.js";

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function originOf(event) {
  const proto = event.headers["x-forwarded-proto"] || "https";
  const host = event.headers["x-forwarded-host"] || event.headers.host;
  if (!host || host.includes("localhost")) return "https://talentfinder2026.netlify.app";
  return proto + "://" + host;
}

export async function handler(event) {
  if (event.httpMethod !== "POST") return reply(405, { error: "Use POST" });
  if (!process.env.PAYSTACK_SECRET_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return reply(503, { error: "Paystack is not configured on the server yet." });
  }

  const token = (event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let currency = "GHS";
  try {
    currency = JSON.parse(event.body || "{}").currency || "GHS";
  } catch {
    return reply(400, { error: "Bad JSON" });
  }
  if (!token) return reply(400, { error: "Sign in again before paying." });
  if (!PRICES[currency]) return reply(400, { error: "That currency is not sold here." });

  const userResponse = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!userResponse.ok) return reply(401, { error: "Please sign in again" });
  const user = await userResponse.json();
  if (!user.email || !user.id) return reply(401, { error: "Please sign in again" });

  const reference = "tf_" + String(user.id).replace(/-/g, "").slice(0, 12) + "_" + Date.now();
  const init = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: PRICES[currency],
      currency,
      reference,
      callback_url: originOf(event) + "/?paid=1",
      metadata: { user_id: user.id },
    }),
  });
  const result = await init.json().catch(() => ({}));
  if (!init.ok || !result.status || !result.data || !result.data.authorization_url) {
    return reply(502, { error: result.message || "Paystack did not start the payment." });
  }
  return reply(200, { authorization_url: result.data.authorization_url, reference });
}
