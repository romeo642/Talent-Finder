// POST /.netlify/functions/start-payment
// Body: { "plan": "three_months" | "six_months" | "year", "channel": "card" | "mobile_money" }
// GH₵10 for 3 months, GH₵20 for 6 months, GH₵30 for 1 year. The secret stays on the server.

import { planById } from "./lib/prices.js";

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
  let channel = "card";
  let plan = null;
  let planId = "";
  try {
    const body = JSON.parse(event.body || "{}");
    if (body.currency && body.currency !== "GHS") {
      return reply(400, { error: "Plans are charged in Ghana cedis only." });
    }
    planId = body.plan || "";
    plan = planById(planId);
    channel = body.channel === "mobile_money" ? "mobile_money" : "card";
  } catch {
    return reply(400, { error: "Bad JSON" });
  }
  if (!plan) return reply(400, { error: "Choose 3 months, 6 months, or 1 year." });
  if (!token) return reply(400, { error: "Sign in again before paying." });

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
  const payload = {
    email: user.email,
    amount: plan.amount,
    currency: "GHS",
    reference,
    channels: channel === "card" ? ["card"] : ["mobile_money"],
    callback_url: originOf(event) + "/?paid=1",
    metadata: { user_id: user.id, channel, plan: planId },
  };
  if (planId === "year" && channel === "card" && process.env.PAYSTACK_PLAN_CODE) {
    payload.plan = process.env.PAYSTACK_PLAN_CODE;
  }

  const init = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const result = await init.json().catch(() => ({}));
  if (!init.ok || !result.status || !result.data || !result.data.authorization_url) {
    return reply(502, { error: result.message || "Paystack did not start the payment." });
  }
  return reply(200, { authorization_url: result.data.authorization_url, reference });
}
