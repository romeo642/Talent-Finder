import assert from "node:assert/strict";
import test from "node:test";
import { handler } from "../services-status.js";

test("service status names the five connections and hides secrets", async () => {
  const out = await handler();
  const body = JSON.parse(out.body);
  assert.equal(out.statusCode, 200);
  for (const name of ["supabase", "paystack", "cloudConsole", "github", "textbee"]) {
    assert.equal(typeof body[name], "boolean");
  }
  assert.equal(JSON.stringify(body).includes("sk_"), false);
  assert.equal(JSON.stringify(body).includes("BEGIN"), false);
});
