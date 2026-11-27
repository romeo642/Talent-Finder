/** One Supabase client. A second connect replaces it so listeners do not pile up. */

import { STORAGE, SUPABASE_KEY, SUPABASE_URL } from "./config.js";

let client = null;
let unsubscribe = null;

export function getClient() {
  return client;
}

export function readKeys() {
  const built = window.TF_SUPABASE || {};
  return {
    url: built.url || SUPABASE_URL || localStorage.getItem(STORAGE.url) || "",
    key: built.key || SUPABASE_KEY || localStorage.getItem(STORAGE.key) || "",
  };
}

export function hasBuiltInKeys() {
  return Boolean(readKeys().url && readKeys().key);
}

export function connectClient(onUser) {
  const saved = readKeys();
  const createClient = window.supabase && window.supabase.createClient;
  if (!saved.url || !saved.key || !createClient) {
    client = null;
    return false;
  }
  if (unsubscribe) unsubscribe();
  client = createClient(saved.url, saved.key);
  client.auth.getSession().then(({ data }) => onUser(data.session?.user || null)).catch(() => onUser(null));
  const { data } = client.auth.onAuthStateChange((_event, session) => onUser(session?.user || null));
  unsubscribe = () => data.subscription.unsubscribe();
  return true;
}