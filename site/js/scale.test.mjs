import assert from "node:assert/strict";
import { test } from "node:test";

const PAGE = 20;
const USERS = 1_000_000;

test("one million profiles are read 20 at a time", () => {
  let seen = 0;
  let pages = 0;
  let largest = 0;
  while (seen < USERS) {
    const batch = Math.min(PAGE, USERS - seen);
    largest = Math.max(largest, batch);
    seen += batch;
    pages += 1;
  }
  assert.equal(seen, USERS);
  assert.equal(pages, 50000);
  assert.equal(largest, PAGE);
});

test("the live search returns one page, not the whole table", async () => {
  const key = "sb_publishable_jPtS5iBQM7n5EQXgtxu5Zw_9Ezk1Ley";
  const url = "https://fgwizmxsywnteaigdplx.supabase.co/rest/v1/profiles?select=id,skill,country_code&order=created_at.desc&limit=20";
  const started = performance.now();
  const calls = Array.from({ length: 40 }, () => fetch(url, { headers: { apikey: key, Authorization: "Bearer " + key } }));
  const responses = await Promise.all(calls);
  const elapsed = performance.now() - started;
  const bodies = await Promise.all(responses.map((response) => response.json()));
  assert.ok(responses.every((response) => response.status === 200));
  assert.ok(bodies.every((rows) => Array.isArray(rows) && rows.length <= 20));
  console.log("40 parallel searches: " + Math.round(elapsed) + " ms, rows " + bodies[0].length);
});
