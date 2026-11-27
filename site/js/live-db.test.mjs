import assert from "node:assert/strict";
import test from "node:test";
import { fromProfile, toProfile, fromWork, toWork } from "./live-db.js";

test("a talent post round-trips onto the live columns", () => {
  const stored = toProfile({
    user_id: "712308a8-f448-467f-8c4a-85c9325caec3",
    display_name: "Ama",
    skill: "Painter",
    country: "Ghana",
    place: "Osu",
    years: 4,
    about: "I paint houses.",
    msg_facebook: "ama.paint",
    msg_instagram: "",
    msg_tiktok: "",
    msg_x: "",
    hidden: false,
    talent_id: "GH-712308A8",
  });
  assert.equal(stored.id, "712308a8-f448-467f-8c4a-85c9325caec3");
  assert.equal(stored.full_name, "Ama");
  assert.equal(stored.town, "Osu");
  assert.equal(stored.country_code, "GH");
  assert.equal(stored.skill, "Painter");
  const back = fromProfile(stored);
  assert.equal(back.display_name, "Ama");
  assert.equal(back.place, "Osu");
  assert.equal(back.about, "I paint houses.");
  assert.equal(back.years, 4);
  assert.equal(back.msg_facebook, "ama.paint");
  assert.equal(back.country, "Ghana");
  assert.equal(back.hidden, false);
});

test("photos use media_url and notes do not", () => {
  const photo = fromWork(toWork({ user_id: "u1", title: "Tap", body: "", photo_url: "data:image/jpeg,abc" }));
  assert.equal(photo.kind, "photo");
  assert.equal(photo.photo_url, "data:image/jpeg,abc");
  const note = fromWork(toWork({ user_id: "u1", title: "Fixed a tap", body: "", photo_url: null }));
  assert.equal(note.kind, "note");
  assert.equal(note.photo_url, "");
});
