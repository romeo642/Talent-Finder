/** Wires the existing buttons to the data layer. The markup and checks stay the same. */

import * as api from "./api.js";
import { BLOCKED_SKILL, COUNTRIES, LIMITS, MESSAGES, STORAGE } from "./config.js";
import { connectClient, getClient, hasBuiltInKeys, readKeys } from "./client.js";
import { state } from "./state.js";
import { $, ageOf, cleanHandle, compress, esc, moderateText, pad, pageLink, readDob, talentId, validHandle } from "./util.js";
import { renderAdminMessages, renderApplications, renderInbox, renderJobs, renderResults, renderShortlist, renderWork, reportCards, say, showTalentId, writeTalentSchema } from "./ui.js";

function setMode(next) {
  if (next === "up" && localStorage.getItem(STORAGE.ineligible) === "1") next = "in";
  state.mode = next;
  $("tab-in").className = next === "in" ? "" : "secondary";
  $("tab-up").className = next === "up" ? "" : "secondary";
  $("auth-submit").textContent = next === "in" ? "Sign in" : "Create account";
  $("password").autocomplete = next === "in" ? "current-password" : "new-password";
  $("dob-fields").hidden = next !== "up";
}

function lockSignup() {
  localStorage.setItem(STORAGE.ineligible, "1");
  $("tab-up").disabled = true;
  $("ineligible").hidden = false;
  $("dob-day").value = "";
  $("dob-month").value = "";
  $("dob-year").value = "";
  $("dob-cal").value = "";
  setMode("in");
}

let listed = [];
let listToken = 0;
const photoCache = {};

async function search(reset = true) {
  const box = $("results");
  if (!getClient()) {
    box.innerHTML = "<p class='muted'>" + MESSAGES.connectToSearch + "</p>";
    return;
  }
  if (!$("diligence").checked) {
    box.innerHTML = "<p class='muted'>" + MESSAGES.diligenceResults + "</p>";
    return;
  }
  if (reset) {
    listed = [];
    listToken += 1;
  }
  const token = listToken;
  const skill = $("q").value.trim();
  const country = $("country-filter").value;
  const offset = listed.length;
  if (reset) box.innerHTML = "<p class='muted'>" + esc(MESSAGES.searching) + "</p>";
  const { data, error } = await api.searchProfiles(skill, country, offset);
  if (token !== listToken) return;
  if (error) {
    box.innerHTML = "<p class='note'>" + esc(error.message) + MESSAGES.tableHint + "</p>";
    return;
  }
  if (!data || !data.length) {
    if (!listed.length) box.innerHTML = "<p class='muted'>" + MESSAGES.noneListed + "</p>";
    return;
  }
  listed = listed.concat(data);
  const ids = data.map((person) => person.user_id);
  const extra = await api.workForPeople(ids);
  if (token !== listToken) return;
  (extra.data || []).forEach((item) => {
    if (item.photo_url && item.photo_url.length > 120000) item.photo_url = "";
    if (!photoCache[item.user_id]) photoCache[item.user_id] = [];
    photoCache[item.user_id].push(item);
  });
  const acknowledged = state.user ? await api.hasAcknowledgement(state.user.id) : false;
  const openIds = acknowledged ? await api.activeSubscriptionIds(listed.map((person) => person.user_id)) : new Set();
  if (token !== listToken) return;
  renderResults(listed, photoCache, openIds);
  writeTalentSchema(listed.slice(0, LIMITS.searchPage));
  if (data.length === LIMITS.searchPage) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "secondary";
    more.textContent = MESSAGES.showMore;
    more.style.marginTop = "12px";
    more.onclick = () => search(false);
    box.appendChild(more);
  }
}

async function loadInbox() {
  const { data, error } = await api.loadInbox(state.user.id);
  renderInbox(data, error && error.message);
}

async function loadWork() {
  const { data, error } = await api.loadWork(state.user.id);
  if (error) {
    state.workItems = [];
    renderWork(state.workItems);
    say(error.message + MESSAGES.sqlHint);
    return;
  }
  state.workItems = data || [];
  const first = state.workItems.find((item) => item.photo_url);
  state.photoData = first ? first.photo_url : "";
  renderWork(state.workItems);
}

async function loadMine() {
  const { data } = await api.loadOwnProfile(state.user.id);
  await loadWork();
  const country = (data && data.country) || $("country").value || COUNTRIES[0];
  showTalentId(country, state.user.id);
  loadInbox();
  if (!data) return;
  $("display-name").value = data.display_name || "";
  $("skill").value = data.skill || "";
  $("country").value = data.country || COUNTRIES[0];
  $("place").value = data.place || "";
  $("years").value = data.years || 1;
  $("about").value = data.about || "";
  $("msg-facebook").value = data.msg_facebook || "";
  $("msg-instagram").value = data.msg_instagram || "";
  $("msg-tiktok").value = data.msg_tiktok || "";
  $("msg-x").value = data.msg_x || "";
  if (!state.photoData && data.photo_url) state.photoData = data.photo_url;
}

async function loadAdmin() {
  $("admin-box").hidden = true;
  $("admin-tools").hidden = true;
  $("review-box").hidden = true;
  const gate = await api.ownAdminRow(state.user.id);
  if (!gate.data) return;
  const role = gate.data.role || "reviewer";
  if (role === "reviewer") {
    $("review-box").hidden = false;
    const reports = await api.recentReports();
    $("review-list").innerHTML = reportCards(reports.data || []);
    return;
  }
  $("admin-box").hidden = false;
  const assurance = await api.assuranceLevel();
  if (!(assurance.data && assurance.data.currentLevel === "aal2")) {
    $("admin-2fa").hidden = false;
    const listed = await api.listFactors();
    const verifiedFactor = ((listed.data && listed.data.totp) || []).find((factor) => factor.status === "verified");
    if (verifiedFactor) {
      state.adminFactorId = verifiedFactor.id;
      $("admin-enroll").hidden = true;
      $("admin-secret").textContent = MESSAGES.enterCode;
    } else {
      $("admin-enroll").hidden = false;
      $("admin-secret").textContent = MESSAGES.setupOnce;
    }
    return;
  }
  $("admin-2fa").hidden = true;
  $("admin-tools").hidden = false;
  $("admin-role-note").textContent = role === "owner" ? MESSAGES.ownerNote : MESSAGES.adminNote;
  const choices = role === "owner" ? ["reviewer", "admin", "owner"] : ["reviewer"];
  $("grant-role").innerHTML = choices.map((item) => "<option value='" + item + "'>" + item.charAt(0).toUpperCase() + item.slice(1) + "</option>").join("");
  const reports = await api.recentReports();
  $("report-list").innerHTML = reportCards(reports.data || []);
  const messages = await api.recentMessages();
  renderAdminMessages(messages.data || []);
}

function isAppleUser(user) {
  if (!user) return false;
  const identities = user.identities || [];
  if (identities.some((item) => item.provider === "apple")) return true;
  return Boolean(user.app_metadata && user.app_metadata.provider === "apple");
}

function appleNeedsAge(user) {
  return isAppleUser(user) && !(user.user_metadata && user.user_metadata.age_ok === true);
}

function appleName(user) {
  const meta = (user && user.user_metadata) || {};
  return meta.full_name || meta.name || [meta.given_name, meta.family_name].filter(Boolean).join(" ").trim();
}

function setUser(next) {
  state.user = next;
  const locked = appleNeedsAge(next);
  $("sign-out").hidden = !next;
  $("auth-card").hidden = Boolean(next);
  $("apple-age").hidden = !locked;
  $("profile-form").hidden = !next || locked;
  $("pay-card").hidden = !next || locked;
  $("job-form").hidden = !next || locked;
  $("shortlist").hidden = !next || locked;
  const link = $("apple-link");
  if (link) link.hidden = !next || isAppleUser(next);
  $("admin-box").hidden = true;
  $("review-box").hidden = true;
  $("report-box").hidden = true;
  $("message-box").hidden = true;
  if (next && locked) {
    if (location.hash !== "#account") location.hash = "account";
    const relay = next.email && next.email.indexOf("privaterelay.appleid.com") !== -1;
    say(relay ? MESSAGES.appleAgeNeed + " Apple hid the email, and this app can still use that private address." : MESSAGES.appleAgeNeed);
    return;
  }
  if (next) {
    loadMine();
    loadAdmin();
    loadPay();
    loadMarket();
  }
  loadJobs();
}

async function loadPay() {
  const note = $("pay-note");
  const preview = $("trial-preview");
  const end = new Date();
  end.setMonth(end.getMonth() + 3);
  const endLabel = end.toLocaleDateString("en-GH", { timeZone: "Africa/Accra", day: "numeric", month: "long", year: "numeric" });
  const email = state.user && state.user.email ? state.user.email : "your sign-in email";
  if (preview) preview.textContent = "The free trial is for " + email + " and would end on " + endLabel + ". After that, GH₵10 for 3 months, GH₵20 for 6 months, or GH₵30 for 1 year.";
  const sub = await api.loadSubscription(state.user.id);
  if (sub.error) {
    note.textContent = "The plan table is not ready yet. Run the SQL block once, then refresh.";
    return;
  }
  const expiry = sub.data && sub.data.expires_at;
  const status = sub.data && sub.data.status;
  if (expiry && new Date(expiry) > new Date()) {
    note.textContent = (status === "trial" ? "Free trial until " : status === "cancelled" ? "Cancelled. Access until " : "Paid until ")
      + new Date(expiry).toLocaleDateString("en-GH", { timeZone: "Africa/Accra", day: "numeric", month: "long", year: "numeric" })
      + ". A new payment adds 3 months, 6 months, or 1 year.";
  }
  const reference = new URLSearchParams(location.search).get("reference");
  if (!reference || state.payChecked) return;
  state.payChecked = true;
  const confirmed = await api.confirmPayment(reference);
  if (confirmed.error) {
    say(confirmed.error.message);
    return;
  }
  history.replaceState(null, "", location.pathname + "#account");
  say("Payment confirmed for " + (confirmed.data.email || state.user.email || "your email") + ". Access runs until " + new Date(confirmed.data.expires_at).toLocaleDateString("en-GH", { timeZone: "Africa/Accra" }) + ".");
  loadPay();
}

async function pay(plan, button) {
  if (!getClient() || !state.user) return say(MESSAGES.connectFirst);
  button.disabled = true;
  say(MESSAGES.openingPay);
  const started = await api.startPayment(plan, $("pay-channel").value);
  button.disabled = false;
  if (started.error) return say(started.error.message);
  location.href = started.data.authorization_url;
}

function loadJobs() {
  if (!getClient()) return;
  api.listJobs().then((result) => renderJobs(result.data, result.error && result.error.message));
}

async function loadMarket() {
  if (!state.user) return;
  const saved = await api.listShortlist(state.user.id);
  renderShortlist(saved.data || []);
  const apps = await api.listMyApplications(state.user.id);
  renderApplications(apps.data, apps.error && apps.error.message);
}

function connect() {
  const saved = readKeys();
  $("sb-url").value = saved.url;
  $("sb-key").value = saved.key;
  $("connect").hidden = hasBuiltInKeys();
  if (!saved.url || !saved.key) {
    say(MESSAGES.addKeys);
    return;
  }
  const ok = connectClient(setUser);
  if (!ok) {
    say(MESSAGES.addKeys);
    return;
  }
  say(MESSAGES.connected);
  pingServices();
  search();
  loadJobs();
}

async function pingServices() {
  try {
    const response = await fetch("/.netlify/functions/services-status");
    if (!response.ok) return;
    state.services = await response.json();
  } catch (ignore) {
    state.services = null;
  }
}

function syncFromParts() {
  const dob = readDob();
  $("dob-cal").value = dob ? dob.getFullYear() + "-" + pad(dob.getMonth() + 1) + "-" + pad(dob.getDate()) : "";
}

function syncFromCal() {
  const value = $("dob-cal").value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const [year, month, day] = value.split("-");
  $("dob-year").value = String(Number(year));
  $("dob-month").value = String(Number(month));
  $("dob-day").value = String(Number(day));
}

async function hideOrShow(event) {
  const hide = event.target.closest("button.hide-profile");
  const show = event.target.closest("button.show-profile");
  const button = hide || show;
  if (!button || !getClient()) return;
  const { error } = await api.setProfileHidden(button.getAttribute("data-id"), Boolean(hide));
  if (error) return say(error.message);
  say(hide ? MESSAGES.hidden : MESSAGES.restored);
  search();
  loadAdmin();
}

export function bind() {
  $("save-keys").onclick = () => {
    const url = $("sb-url").value.trim().replace(/\/$/, "");
    const key = $("sb-key").value.trim();
    if (!/^https:\/\/.+\.supabase\.co$/i.test(url)) return say(MESSAGES.badUrl);
    if (key.length < LIMITS.minKeyLength) return say(MESSAGES.badKey);
    localStorage.setItem(STORAGE.url, url);
    localStorage.setItem(STORAGE.key, key);
    connect();
  };
  $("tab-in").onclick = () => setMode("in");
  $("tab-up").onclick = () => setMode("up");
  $("apple-sign-in").onclick = async () => {
    if (!getClient()) return say(MESSAGES.connectFirst);
    if (state.mode === "up" && localStorage.getItem(STORAGE.ineligible) === "1") {
      lockSignup();
      return say(MESSAGES.under18Closed);
    }
    say(MESSAGES.appleOpened);
    const result = await api.signInWithApple();
    if (result.error) {
      const text = result.error.message || "";
      return say(/not enabled|unsupported provider/i.test(text) ? MESSAGES.appleNotEnabled : text || MESSAGES.appleFailed);
    }
  };
  $("apple-link").onclick = async () => {
    if (!getClient() || !state.user) return say(MESSAGES.signInFirst);
    if (isAppleUser(state.user)) return;
    say(MESSAGES.appleOpened);
    const result = await api.linkApple();
    if (result.error) return say(result.error.message || MESSAGES.appleFailed);
  };
  $("apple-cal").addEventListener("change", () => {
    const value = $("apple-cal").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    const [year, month, day] = value.split("-");
    $("apple-year").value = String(Number(year));
    $("apple-month").value = String(Number(month));
    $("apple-day").value = String(Number(day));
  });
  $("apple-age-go").onclick = async () => {
    if (!state.user || !appleNeedsAge(state.user)) return;
    if (!$("apple-privacy").checked) return say(MESSAGES.privacyBox);
    const dob = readDob("apple");
    if (!dob) return say(MESSAGES.badDob);
    if (ageOf(dob) < LIMITS.minAge) {
      lockSignup();
      await api.deleteAccount();
      try { await api.signOut(); } catch (ignore) { /* already closed */ }
      $("apple-day").value = "";
      $("apple-month").value = "";
      $("apple-year").value = "";
      $("apple-cal").value = "";
      return say(MESSAGES.under18);
    }
    $("apple-day").value = "";
    $("apple-month").value = "";
    $("apple-year").value = "";
    $("apple-cal").value = "";
    const saved = await api.saveAppleProfile(appleName(state.user));
    if (saved.error) return say(saved.error.message);
    say(MESSAGES.signedIn);
  };
  $("dob-day").addEventListener("input", syncFromParts);
  $("dob-month").addEventListener("input", syncFromParts);
  $("dob-year").addEventListener("input", syncFromParts);
  $("dob-cal").addEventListener("change", syncFromCal);
  if (localStorage.getItem(STORAGE.ineligible) === "1") lockSignup();
  $("auth-form").onsubmit = async (event) => {
    event.preventDefault();
    if (!getClient()) return say(MESSAGES.connectFirst);
    const email = $("email").value.trim();
    const password = $("password").value;
    if (state.mode === "up") {
      if (localStorage.getItem(STORAGE.ineligible) === "1") {
        lockSignup();
        return say(MESSAGES.under18Closed);
      }
      if (!$("privacy-ok").checked) return say(MESSAGES.privacyBox);
      const dob = readDob();
      if (!dob) return say(MESSAGES.badDob);
      if (ageOf(dob) < LIMITS.minAge) {
        lockSignup();
        return say(MESSAGES.under18);
      }
      $("dob-day").value = "";
      $("dob-month").value = "";
      $("dob-year").value = "";
      $("dob-cal").value = "";
      say(MESSAGES.signingUp);
      const result = await api.signUp(email, password, dob);
      if (result.error) {
        const detail = /already/i.test(result.error.message || "") ? " This email already has an account. Sign in instead." : "";
        return say(MESSAGES.signUpFailed + detail);
      }
      say(result.data && result.data.session ? MESSAGES.accountCreatedLive : MESSAGES.accountCreated);
      return;
    }
    const result = await api.signIn(email, password, $("remember").checked);
    if (result.error) return say(result.error.message);
    say(MESSAGES.signedIn);
  };
  $("show-password").onchange = () => {
    $("password").type = $("show-password").checked ? "text" : "password";
  };
  $("forgot").onclick = async () => {
    const email = $("email").value.trim();
    if (!email) return say(MESSAGES.resetNeedEmail);
    const result = await api.resetPassword(email);
    if (result.error) return say(result.error.message);
    say(MESSAGES.resetSent);
  };
  window.addEventListener("pagehide", () => {
    if (sessionStorage.getItem("tf_forget") !== "1") return;
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith("sb-")) localStorage.removeItem(key);
    });
  });
  $("sign-out").onclick = async () => {
    if (getClient()) await api.signOut();
    say(MESSAGES.signedOut);
  };
  $("pay-now").onclick = () => pay("year", $("pay-now"));
  $("pay-four").onclick = () => pay("six_months", $("pay-four"));
  $("pay-two").onclick = () => pay("three_months", $("pay-two"));
  $("start-trial").onclick = async () => {
    if (!getClient() || !state.user) return say(MESSAGES.connectFirst);
    const result = await api.startTrial();
    if (result.error) return say(result.error.message);
    say("Free trial started for " + (state.user.email || "your email") + ". It ends on " + new Date(result.data).toLocaleDateString("en-GH", { timeZone: "Africa/Accra" }) + ".");
    loadPay();
  };
  $("cancel-plan").onclick = async () => {
    if (!getClient() || !state.user) return say(MESSAGES.connectFirst);
    if (!window.confirm("Cancel this plan? You keep access until the end date, and you will not be charged again from this app.")) return;
    const result = await api.cancelPlan();
    if (result.error) return say(result.error.message);
    say("Cancelled. You keep access until the end date.");
    loadPay();
  };
  $("search-form").onsubmit = (event) => {
    event.preventDefault();
    if (!$("diligence").checked) return say(MESSAGES.diligenceSearch);
    search();
  };
  $("diligence").onchange = async () => {
    sessionStorage.setItem(STORAGE.diligence, $("diligence").checked ? "1" : "");
    if ($("diligence").checked) {
      if (state.user) await api.saveAcknowledgement(state.user.id);
      search();
    }
  };
  if (sessionStorage.getItem(STORAGE.diligence) === "1") $("diligence").checked = true;
  $("photo").onchange = async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (!getClient() || !state.user) return say(MESSAGES.signInPhoto);
    if (state.workItems.filter((item) => item.kind === "photo").length >= LIMITS.maxPhotos) return say(MESSAGES.photoCap);
    try {
      say(MESSAGES.savingPhoto);
      const photo = await compress(file);
      const { data, error } = await api.addWorkItem({
        user_id: state.user.id,
        kind: "photo",
        title: "Photo of my own work",
        body: "",
        photo_url: photo,
      });
      if (error) return say(MESSAGES.photoFailed);
      state.workItems.push(data);
      state.photoData = photo;
      renderWork(state.workItems);
      say(MESSAGES.photoAdded);
    } catch (error) {
      say(error.message);
    }
  };
  $("add-record").onclick = async () => {
    if (!getClient() || !state.user) return say(MESSAGES.signInFirst);
    const title = $("work-title").value.trim();
    if (title.length < LIMITS.minNote) return say(MESSAGES.noteShort);
    if (state.workItems.filter((item) => item.kind === "note").length >= LIMITS.maxNotes) return say(MESSAGES.noteCap);
    const blocked = moderateText([title]);
    if (blocked) return say(blocked);
    const { data, error } = await api.addWorkItem({
      user_id: state.user.id,
      kind: "note",
      title,
      body: "",
      photo_url: null,
    });
    if (error) return say(error.message);
    state.workItems.push(data);
    $("work-title").value = "";
    renderWork(state.workItems);
    say(MESSAGES.noteAdded);
  };
  $("work-list").addEventListener("click", async (event) => {
    const button = event.target.closest("button.remove-work");
    if (!button || !getClient() || !state.user) return;
    const id = button.getAttribute("data-id");
    const { error } = await api.removeWorkItem(id, state.user.id);
    if (error) return say(error.message);
    state.workItems = state.workItems.filter((item) => item.id !== id);
    const first = state.workItems.find((item) => item.photo_url);
    state.photoData = first ? first.photo_url : "";
    renderWork(state.workItems);
    say(MESSAGES.removed);
  });
  $("profile-form").onsubmit = async (event) => {
    event.preventDefault();
    if (!getClient() || !state.user) return say(MESSAGES.signInFirst);
    if (!state.photoData) return say(MESSAGES.needPhoto);
    if (!$("photo-ok").checked) return say(MESSAGES.photoConfirm);
    const row = {
      user_id: state.user.id,
      display_name: $("display-name").value.trim(),
      skill: $("skill").value.trim(),
      country: $("country").value,
      place: $("place").value.trim(),
      years: Number($("years").value) || 0,
      about: $("about").value.trim(),
      photo_url: state.photoData,
      social: "",
      msg_facebook: cleanHandle($("msg-facebook").value),
      msg_instagram: cleanHandle($("msg-instagram").value),
      msg_tiktok: cleanHandle($("msg-tiktok").value),
      msg_x: cleanHandle($("msg-x").value),
    };
    if (BLOCKED_SKILL.test(row.skill)) return say(MESSAGES.blockedSkill);
    const handles = [row.msg_facebook, row.msg_instagram, row.msg_tiktok, row.msg_x];
    if (handles.some((handle) => !validHandle(handle))) return say(MESSAGES.badHandle);
    const blocked = moderateText([row.display_name, row.skill, row.place, row.about, handles.join(" ")]);
    if (blocked) return say(blocked);
    if (!COUNTRIES.includes(row.country)) return say(MESSAGES.badCountry);
    const { error } = await api.saveProfile(row);
    if (error) return say(error.message);
    say("Talent post saved. Your Talent ID is " + talentId(row.country, state.user.id) + ".");
    showTalentId(row.country, state.user.id);
    search();
  };
  $("results").addEventListener("click", (event) => {
    const copyTalent = event.target.closest("button.copy-talent");
    if (copyTalent) {
      const text = copyTalent.getAttribute("data-text") || pageLink();
      navigator.clipboard.writeText(text).then(() => say(MESSAGES.cardCopied)).catch(() => say(text));
      return;
    }
    const report = event.target.closest("button.report");
    const message = event.target.closest("button.message");
    const shortlist = event.target.closest("button.shortlist");
    if (shortlist) {
      if (!state.user) return say(MESSAGES.connectFirst);
      const talentUserId = shortlist.getAttribute("data-id") || "";
      if (talentUserId === state.user.id) return say("You cannot shortlist your own Talent ID.");
      api.saveTalent(state.user.id, talentUserId).then((result) => {
        if (result.error) return say(result.error.message);
        say("Saved to your shortlist. Contact stays hidden until they accept a request.");
        loadMarket();
      });
      return;
    }
    if (report) {
      if (!state.user) return say(MESSAGES.signInReport);
      state.reportUserId = report.getAttribute("data-id") || "";
      $("report-who").textContent = report.getAttribute("data-name") || "";
      $("report-box").hidden = false;
      return;
    }
    if (!message) return;
    if (!state.user) return say(MESSAGES.signInMessage);
    if (!$("diligence").checked) return say(MESSAGES.diligenceMessage);
    state.messageTalentId = message.getAttribute("data-id") || "";
    if (state.messageTalentId === state.user.id) return say(MESSAGES.noSelfMessage);
    $("message-who").textContent = message.getAttribute("data-name") || "";
    $("message-box").hidden = false;
  });
  $("job-form").onsubmit = async (event) => {
    event.preventDefault();
    if (!state.user) return say(MESSAGES.connectFirst);
    const row = {
      employer_id: state.user.id,
      title: $("job-title").value.trim(),
      skill: $("job-skill").value.trim(),
      town: $("job-town").value.trim(),
      country: $("job-country").value,
      details: $("job-details").value.trim(),
    };
    if (BLOCKED_SKILL.test(row.skill)) return say(MESSAGES.blockedSkill);
    const blocked = moderateText([row.title, row.skill, row.town, row.details]);
    if (blocked) return say(blocked);
    const { error } = await api.postJob(row);
    if (error) return say(error.message);
    $("job-form").reset();
    say("Job posted. It shows the skill and the town, not your email.");
    loadJobs();
  };
  $("job-list").addEventListener("click", (event) => {
    const apply = event.target.closest("button.apply");
    if (!apply) return;
    if (!state.user) return say(MESSAGES.connectFirst);
    state.jobId = apply.getAttribute("data-id") || "";
    $("apply-who").textContent = apply.getAttribute("data-title") || "";
    $("apply-box").hidden = false;
  });
  $("send-apply").onclick = async () => {
    if (!state.user || !state.jobId) return say(MESSAGES.connectFirst);
    const note = $("apply-note").value.trim();
    const blocked = moderateText([note]);
    if (blocked) return say(blocked);
    if (note.length < 8) return say("Write at least 8 characters.");
    const { error } = await api.applyToJob(state.jobId, state.user.id, note);
    if (error) return say(error.message);
    $("apply-note").value = "";
    $("apply-box").hidden = true;
    say("Application sent. Your email stays private.");
    loadMarket();
  };
  $("send-message").onclick = async () => {
    if (!getClient() || !state.user || !state.messageTalentId) return say(MESSAGES.signInMessage);
    const body = $("message-body").value.trim();
    if (body.length < 2) return say(MESSAGES.shortNote);
    const blocked = moderateText([body]);
    if (blocked) return say(blocked);
    const { data, error } = await api.sendMessage({
      talent_user_id: state.messageTalentId,
      sender_id: state.user.id,
      body,
    });
    if (error) return say(error.message);
    $("message-body").value = "";
    $("message-box").hidden = true;
    say("Message sent. Message ID " + String(data.id).slice(0, 8) + ".");
  };
  $("send-report").onclick = async () => {
    if (!getClient() || !state.user || !state.reportUserId) return say(MESSAGES.signInReport);
    if (state.reportUserId === state.user.id) return say(MESSAGES.noSelfReport);
    const { error } = await api.sendReport({
      profile_user_id: state.reportUserId,
      reporter_id: state.user.id,
      reason: $("report-reason").value,
    });
    if (error) return say(error.message);
    $("report-box").hidden = true;
    say(MESSAGES.reportSent);
  };
  $("report-list").addEventListener("click", hideOrShow);
  $("review-list").addEventListener("click", hideOrShow);
  $("admin-messages").addEventListener("click", async (event) => {
    const button = event.target.closest("button.remove-message");
    if (!button || !getClient()) return;
    const { error } = await api.removeMessage(button.getAttribute("data-id"));
    if (error) return say(error.message);
    say(MESSAGES.messageRemoved);
    loadAdmin();
  });
  $("admin-enroll").onclick = async () => {
    if (!getClient()) return;
    const listed = await api.listFactors();
    for (const factor of (listed.data && listed.data.totp) || []) {
      if (factor.status !== "verified") await api.unenrollFactor(factor.id);
    }
    const { data, error } = await api.enrollAdminCode();
    if (error) return say(error.message + MESSAGES.mfaOff);
    state.adminFactorId = data.id;
    $("admin-qr").hidden = false;
    $("admin-qr").src = data.totp.qr_code;
    $("admin-secret").textContent = MESSAGES.secretPrefix + data.totp.secret;
  };
  $("admin-verify").onclick = async () => {
    if (!getClient() || !state.adminFactorId) return say(MESSAGES.setupCodeFirst);
    const code = $("admin-code").value.trim();
    if (!/^\d{6}$/.test(code)) return say(MESSAGES.sixDigits);
    const challenge = await api.challengeFactor(state.adminFactorId);
    if (challenge.error) return say(challenge.error.message);
    const verified = await api.verifyFactor(state.adminFactorId, challenge.data.id, code);
    if (verified.error) return say(verified.error.message);
    $("admin-code").value = "";
    say(MESSAGES.codeConfirmed);
    loadAdmin();
  };
  $("admin-grant").onclick = async () => {
    if (!getClient()) return;
    const email = $("admin-email").value.trim();
    const nextRole = $("grant-role").value;
    if (!email) return say(MESSAGES.needEmail);
    const { error } = await api.grantRole(email, nextRole);
    if (error) return say(error.message);
    $("admin-email").value = "";
    say(nextRole === "reviewer" ? MESSAGES.reviewerGranted : MESSAGES.roleGranted);
  };
  $("admin-revoke").onclick = async () => {
    if (!getClient()) return;
    const email = $("revoke-email").value.trim();
    if (!email) return say(MESSAGES.needRevokeEmail);
    const { error } = await api.revokeRole(email);
    if (error) return say(error.message);
    $("revoke-email").value = "";
    say(MESSAGES.roleRemoved);
  };
  $("delete-profile").onclick = async () => {
    if (!getClient() || !state.user) return say(MESSAGES.signInFirst);
    if (!window.confirm(MESSAGES.deleteConfirm)) return;
    const session = await api.currentSession();
    const refresh = session && session.provider_refresh_token;
    const revoked = await api.revokeApple(refresh);
    await api.deleteOwnProfile(state.user.id);
    const { error } = await api.deleteAccount();
    state.photoData = "";
    try { await api.signOut(); } catch (ignore) { /* the login may already be gone */ }
    say(error ? MESSAGES.deletedPartial : revoked.error && revoked.error.message === "not-configured" ? MESSAGES.appleRevokeLater : MESSAGES.deleted);
  };
  $("share-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(pageLink());
      say(MESSAGES.linkCopied);
    } catch (ignore) {
      say(pageLink());
    }
  };
  $("share-id").onclick = async () => {
    if (!state.user) return say(MESSAGES.signInShare);
    const id = talentId($("country").value, state.user.id);
    const name = $("display-name").value.trim() || "A skilled hand";
    const skill = $("skill").value.trim() || "skilled work";
    const place = $("place").value.trim();
    const url = location.origin + location.pathname + "?skill=" + encodeURIComponent(skill);
    const text = name + " does " + skill + (place ? " in " + place : "") + ". Talent ID " + id + ". Check the work yourself. " + url;
    try {
      await navigator.clipboard.writeText(text);
      say(MESSAGES.idCopied);
    } catch (ignore) {
      say(text);
    }
  };
  const presetSkill = new URLSearchParams(location.search).get("skill");
  if (presetSkill) $("q").value = presetSkill;
  connect();
}
