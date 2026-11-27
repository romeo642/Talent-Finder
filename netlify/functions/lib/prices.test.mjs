import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { priceOk, nextExpiry, PRICES } = createRequire(import.meta.url)("./prices.js");

test("yearly prices stay GHC 20 and ZMW 35", () => {
  assert.equal(PRICES.GHS, 2000);
  assert.equal(PRICES.ZMW, 3500);
  assert.equal(priceOk("GHS", 2000), true);
  assert.equal(priceOk("ZMW", "3500"), true);
  assert.equal(priceOk("GHS", 1000), false);
  assert.equal(priceOk("USD", 2000), false);
});

test("a live subscription extends from its current expiry", () => {
  const later = nextExpiry("2030-01-01T00:00:00.000Z", new Date("2026-01-01T00:00:00.000Z"));
  assert.equal(later, "2031-01-01T00:00:00.000Z");
  const fresh = nextExpiry(null, new Date("2026-06-01T00:00:00.000Z"));
  assert.equal(fresh, "2027-06-01T00:00:00.000Z");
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
