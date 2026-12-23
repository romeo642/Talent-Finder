/** Maps the page's fields onto the live Supabase columns. Do not rename those columns. */

export function countryCode(name) {
  if (name === "Zambia" || name === "ZM") return "ZM";
  if (name === "Nigeria" || name === "NG") return "NG";
  if (name === "Ghana" || name === "GH") return "GH";
  return "";
}

export function countryName(code) {
  if (code === "ZM") return "Zambia";
  if (code === "NG") return "Nigeria";
  return "Ghana";
}

function marker(row) {
  const years = Number(row.years) || 0;
  const hidden = row.hidden ? "1" : "0";
  return "<!--tf years=" + years
    + " fb=" + (row.msg_facebook || "")
    + " ig=" + (row.msg_instagram || "")
    + " tt=" + (row.msg_tiktok || "")
    + " x=" + (row.msg_x || "")
    + " hidden=" + hidden + "-->";
}

export function toProfile(row) {
  return {
    id: row.user_id,
    full_name: row.display_name,
    skill: row.skill,
    town: row.place,
    description: String(row.about || "").trim() + "\n" + marker(row),
    country_code: countryCode(row.country) || "GH",
    talent_id: row.talent_id,
    role: "talent",
    updated_at: new Date().toISOString(),
  };
}

export function fromProfile(row) {
  if (!row) return null;
  const description = String(row.description || "");
  const found = description.match(/<!--tf years=(\d+) fb=(\S*) ig=(\S*) tt=(\S*) x=(\S*) hidden=([01])-->/);
  return {
    user_id: row.id,
    display_name: row.full_name || "",
    skill: row.skill || "",
    country: countryName(row.country_code),
    place: row.town || "",
    years: found ? Number(found[1]) : 0,
    about: description.replace(/\n?<!--tf[\s\S]*?-->/g, "").trim(),
    photo_url: "",
    msg_facebook: found ? found[2] : "",
    msg_instagram: found ? found[3] : "",
    msg_tiktok: found ? found[4] : "",
    msg_x: found ? found[5] : "",
    hidden: Boolean(found && found[6] === "1"),
    talent_id: row.talent_id || "",
    role: row.role || "talent",
    created_at: row.created_at,
  };
}

export function toWork(row) {
  return {
    owner_id: row.user_id,
    title: row.title || "Photo of my own work",
    description: row.body || "",
    media_url: row.photo_url || null,
  };
}

export function fromWork(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.owner_id,
    kind: row.media_url ? "photo" : "note",
    title: row.title || "",
    body: row.description || "",
    photo_url: row.media_url || "",
  };
}
