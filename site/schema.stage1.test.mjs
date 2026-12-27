import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

test("stage 1 tables exist and have row level security", () => {
  for (const table of ["account_roles", "phone_verifications", "contact_requests", "saved_talents", "notifications"]) {
    assert.match(sql, new RegExp("create table if not exists public\\." + table));
    assert.match(sql, new RegExp("alter table public\\." + table + " enable row level security"));
  }
});

test("private rows stay with the owner and admins still need the authenticator", () => {
  assert.match(sql, /read own phone/);
  assert.match(sql, /read own saved talents/);
  assert.match(sql, /read own notifications/);
  assert.match(sql, /coalesce\(auth\.jwt\(\) ->> 'aal', ''\) <> 'aal2'/);
  assert.match(sql, /revoke insert, update, delete on public\.subscriptions from authenticated, anon/);
  assert.match(sql, /revoke insert, delete on public\.notifications from authenticated, anon/);
});

test("a trial is three months and one email cannot start it twice", () => {
  assert.match(sql, /now\(\) \+ interval '3 months'/);
  assert.match(sql, /This email already used its free trial/);
  assert.match(sql, /status in \('trial', 'active', 'payment_failed', 'cancelled', 'expired'\)/);
});
