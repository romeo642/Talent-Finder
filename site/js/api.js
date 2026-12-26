/** Every database and auth call. Screens import these functions and never the client. */

import { LIMITS } from "./config.js";
import { getClient } from "./client.js";
import { countryCode, fromProfile, fromWork, toProfile, toWork } from "./live-db.js";
import { talentId } from "./util.js";

function missing() {
  return { data: null, error: { message: "Connect Supabase first." } };
}

function db() {
  const client = getClient();
  if (!client) return null;
  return client;
}

export async function signUp(email, password, dob) {
  const client = db();
  if (!client) return missing();
  const data = dob ? { birth_year: dob.getFullYear(), birth_month: dob.getMonth() + 1, birth_day: dob.getDate() } : {};
  return client.auth.signUp({ email, password, options: { data } });
}

export async function signIn(email, password, remember = true) {
  const client = db();
  if (!client) return missing();
  const result = await client.auth.signInWithPassword({ email, password });
  if (!result.error && !remember) sessionStorage.setItem("tf_forget", "1");
  else sessionStorage.removeItem("tf_forget");
  return result;
}

export async function resetPassword(email) {
  const client = db();
  if (!client) return missing();
  return client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/" });
}

export async function signOut() {
  const client = db();
  if (!client) return missing();
  return client.auth.signOut();
}

const PROFILE_COLUMNS = "id,full_name,skill,town,description,country_code,talent_id,created_at";

export async function searchProfiles(skill, country, offset = 0) {
  const client = db();
  if (!client) return missing();
  const from = Math.max(0, offset);
  let query = client.from("profiles").select(PROFILE_COLUMNS).order("created_at", { ascending: false }).range(from, from + LIMITS.searchPage - 1);
  if (skill) query = query.ilike("skill", skill.replace(/[%_]/g, "") + "%");
  const code = countryCode(country);
  if (code) query = query.eq("country_code", code);
  const result = await query;
  if (result.error) return result;
  const data = (result.data || []).map(fromProfile).filter((person) => person.skill && person.display_name && !person.hidden);
  return { data, error: null };
}

export async function saveAcknowledgement(userId) {
  const client = db();
  if (!client) return missing();
  return client.from("hirer_acknowledgements").upsert({ user_id: userId }, { onConflict: "user_id" });
}

export async function hasAcknowledgement(userId) {
  const client = db();
  if (!client) return false;
  const result = await client.from("hirer_acknowledgements").select("user_id").eq("user_id", userId).maybeSingle();
  return !result.error && !!result.data;
}

export async function activeSubscriptionIds(userIds) {
  const client = db();
  if (!client || !userIds.length) return new Set();
  const result = await client.from("subscriptions").select("user_id,expires_at").in("user_id", userIds);
  if (result.error) return new Set();
  const now = Date.now();
  return new Set((result.data || []).filter((row) => new Date(row.expires_at).getTime() > now).map((row) => row.user_id));
}

export async function workForPeople(userIds) {
  const client = db();
  if (!client) return missing();
  if (!userIds.length) return { data: [], error: null };
  const result = await client.from("work_items").select("id,owner_id,title,description,media_url").in("owner_id", userIds).order("created_at", { ascending: false }).limit(userIds.length * LIMITS.sharePhotos);
  if (result.error) return result;
  return { data: (result.data || []).map(fromWork), error: null };
}

export async function loadWork(userId) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("work_items").select("id,owner_id,title,description,media_url").eq("owner_id", userId).order("created_at", { ascending: false }).limit(LIMITS.maxPhotos + LIMITS.maxNotes);
  if (result.error) return result;
  return { data: (result.data || []).map(fromWork), error: null };
}

export async function loadOwnProfile(userId) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("profiles").select(PROFILE_COLUMNS).eq("id", userId).maybeSingle();
  if (result.error || !result.data) return result;
  return { data: fromProfile(result.data), error: null };
}

function plainError(error) {
  const message = error && error.message ? error.message : "";
  if (/schema cache|does not exist|PGRST205/i.test(message)) {
    return { data: null, error: { message: "That part is not turned on in the database yet. Run the setup SQL once." } };
  }
  return { data: null, error };
}

export async function loadInbox(userId) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("messages").select("id,body,created_at").eq("talent_user_id", userId).order("created_at", { ascending: false }).limit(LIMITS.inbox);
  if (result.error) {
    const plain = plainError(result.error);
    if (plain.error && /not turned on/.test(plain.error.message)) {
      return { data: [], error: null };
    }
    return plain;
  }
  return result;
}

export async function addWorkItem(row) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("work_items").insert(toWork(row)).select("id,owner_id,title,description,media_url").single();
  if (result.error) return result;
  return { data: fromWork(result.data), error: null };
}

export async function removeWorkItem(id, userId) {
  const client = db();
  if (!client) return missing();
  return client.from("work_items").delete().eq("id", id).eq("owner_id", userId);
}

export async function saveProfile(row) {
  const client = db();
  if (!client) return missing();
  const packed = toProfile({ ...row, talent_id: talentId(row.country, row.user_id) });
  return client.from("profiles").upsert(packed, { onConflict: "id" });
}

export async function sendMessage(row) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("messages").insert(row).select("id").single();
  if (result.error) {
    const plain = plainError(result.error);
    if (plain.error && /not turned on/.test(plain.error.message)) {
      return { data: null, error: { message: "The message was not saved. The messages table still has to be created in Supabase." } };
    }
    return plain;
  }
  return result;
}

export async function sendReport(row) {
  const client = db();
  if (!client) return missing();
  return client.from("reports").insert({
    reporter_id: row.reporter_id,
    reported_profile_id: row.profile_user_id,
    reason: row.reason,
    status: "open",
    details: row.reason,
  });
}

export async function setProfileHidden(userId, hidden) {
  const client = db();
  if (!client) return missing();
  const current = await loadOwnProfile(userId);
  if (current.error || !current.data) return current.error ? current : { data: null, error: { message: "That profile was not found." } };
  return saveProfile({ ...current.data, user_id: userId, hidden });
}

export async function listFactors() {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.listFactors();
}

export async function unenrollFactor(factorId) {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.unenroll({ factorId });
}

export async function enrollAdminCode() {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.enroll({ factorType: "totp", friendlyName: "Talent Finder admin" });
}

export async function challengeFactor(factorId) {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.challenge({ factorId });
}

export async function verifyFactor(factorId, challengeId, code) {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.verify({ factorId, challengeId, code });
}

export async function assuranceLevel() {
  const client = db();
  if (!client) return missing();
  return client.auth.mfa.getAuthenticatorAssuranceLevel();
}

export async function ownAdminRow(userId) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("admins").select("role").eq("user_id", userId).maybeSingle();
  if (result.error) return plainError(result.error);
  return result;
}

export async function recentReports() {
  const client = db();
  if (!client) return missing();
  const result = await client.from("reports").select("id,reported_profile_id,reason").order("created_at", { ascending: false }).limit(LIMITS.adminList);
  if (result.error) return result;
  return {
    data: (result.data || []).map((row) => ({ id: row.id, reason: row.reason, profile_user_id: row.reported_profile_id })),
    error: null,
  };
}

export async function recentMessages() {
  const client = db();
  if (!client) return missing();
  return client.from("messages").select("id,talent_user_id,body").order("created_at", { ascending: false }).limit(LIMITS.adminList);
}

export async function removeMessage(id) {
  const client = db();
  if (!client) return missing();
  return client.from("messages").delete().eq("id", id);
}

export async function grantRole(targetEmail, nextRole) {
  const client = db();
  if (!client) return missing();
  return client.rpc("grant_role", { target_email: targetEmail, next_role: nextRole });
}

export async function revokeRole(targetEmail) {
  const client = db();
  if (!client) return missing();
  return client.rpc("revoke_role", { target_email: targetEmail });
}

export async function deleteOwnProfile(userId) {
  const client = db();
  if (!client) return missing();
  await client.from("work_items").delete().eq("owner_id", userId);
  return client.from("profiles").delete().eq("id", userId);
}

export async function deleteAccount() {
  const client = db();
  if (!client) return missing();
  return client.rpc("delete_my_account");
}

async function sessionToken() {
  const client = db();
  if (!client) return "";
  const { data } = await client.auth.getSession();
  return data.session?.access_token || "";
}

export async function loadSubscription(userId) {
  const client = db();
  if (!client) return missing();
  const result = await client.from("subscriptions").select("status,plan,expires_at,trial_ends_at,channel,cancelled_at").eq("user_id", userId).maybeSingle();
  if (result.error) return plainError(result.error);
  return result;
}

export async function startTrial() {
  const client = db();
  if (!client) return missing();
  return client.rpc("start_my_trial");
}

export async function cancelPlan() {
  const client = db();
  if (!client) return missing();
  return client.rpc("cancel_my_subscription");
}

export async function startPayment(plan, channel) {
  const token = await sessionToken();
  if (!token) return missing();
  const response = await fetch("/.netlify/functions/start-payment", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ plan, channel, currency: "GHS" }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { data: null, error: { message: body.error || "Payment could not start." } };
  return { data: body, error: null };
}

export async function confirmPayment(reference) {
  const token = await sessionToken();
  if (!token) return missing();
  const response = await fetch("/.netlify/functions/verify-payment", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ reference }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) return { data: null, error: { message: body.error || "Payment was not confirmed." } };
  return { data: body, error: null };
}
