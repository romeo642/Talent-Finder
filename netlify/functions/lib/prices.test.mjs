import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { addMonths, PLANS, priceOk } from "./prices.js";
import { activate } from "./activate.js";
import { handler as startPayment } from "../start-payment.js";
import { handler as webhook } from "../paystack-webhook.js";

test("plans are GH₵10, GH₵20 and GH₵30", () => {
  assert.equal(PLANS.three_months.amount, 1000);
  assert.equal(PLANS.three_months.months, 3);
  assert.equal(PLANS.six_months.amount, 2000);
  assert.equal(PLANS.six_months.months, 6);
  assert.equal(PLANS.year.amount, 3000);
  assert.equal(PLANS.year.months, 12);
  assert.equal(priceOk("GHS", 1000), true);
  assert.equal(priceOk("GHS", 2000), true);
  assert.equal(priceOk("GHS", 3000), true);
  assert.equal(priceOk("GHS", 10), false);
  assert.equal(priceOk("GHS", 5000), false);
  assert.equal(priceOk("USD", 3000), false);
});

test("a payment extends by the plan length", () => {
  const year = addMonths("2030-01-01T00:00:00.000Z", 12, new Date("2026-01-01T00:00:00.000Z"));
  assert.equal(year, "2031-01-01T00:00:00.000Z");
  const six = addMonths(null, 6, new Date("2026-06-01T00:00:00.000Z"));
  assert.equal(six, "2026-12-01T00:00:00.000Z");
  const three = addMonths(null, 3, new Date("2026-06-01T00:00:00.000Z"));
  assert.equal(three, "2026-09-01T00:00:00.000Z");
});

test("the page, the database script, and the payment functions agree", () => {
  const html = readFileSync(new URL("../../../site/index.html", import.meta.url), "utf8");
  const schema = readFileSync(new URL("../../../site/schema.sql", import.meta.url), "utf8");
  for (const id of ["pay-card", "pay-now", "pay-currency", "pay-note", "search-form", "profile-form", "sign-out"]) {
    assert.match(html, new RegExp("id=\"" + id + "\""));
  }
  assert.match(schema, /create table if not exists public\.payments/);
  assert.match(schema, /create table if not exists public\.subscriptions/);
  assert.match(schema, /grant_role/);
  assert.match(readFileSync(new URL("./activate.js", import.meta.url), "utf8"), /priceOk/);
  assert.match(readFileSync(new URL("../start-payment.js", import.meta.url), "utf8"), /transaction\/initialize/);
});

test("a payment is refused when the secret keys are missing", async () => {
  const saved = process.env.PAYSTACK_SECRET_KEY;
  delete process.env.PAYSTACK_SECRET_KEY;
  const out = await startPayment({ httpMethod: "POST", headers: {}, body: "{}" });
  if (saved) process.env.PAYSTACK_SECRET_KEY = saved;
  assert.equal(out.statusCode, 503);
});

test("a wrong amount is not recorded", async () => {
  const out = await activate({
    userId: "00000000-0000-4000-8000-000000000001",
    reference: "tf_test",
    amount: 1,
    currency: "GHS",
  });
  assert.equal(out.ok, false);
});

test("a webhook with a bad signature is rejected", async () => {
  process.env.PAYSTACK_SECRET_KEY = "test-only-not-a-real-key";
  const out = await webhook({
    httpMethod: "POST",
    headers: { "x-paystack-signature": "nope" },
    body: "{}",
  });
  delete process.env.PAYSTACK_SECRET_KEY;
  assert.equal(out.statusCode, 401);
});

test("a webhook with the right signature is accepted", async () => {
  const secret = "test-only-not-a-real-key";
  process.env.PAYSTACK_SECRET_KEY = secret;
  const body = JSON.stringify({ event: "charge.failed", data: {} });
  const signature = createHmac("sha512", secret).update(body).digest("hex");
  const out = await webhook({
    httpMethod: "POST",
    headers: { "x-paystack-signature": signature },
    body,
  });
  delete process.env.PAYSTACK_SECRET_KEY;
  assert.equal(out.statusCode, 200);
});
