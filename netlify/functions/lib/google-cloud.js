// Google Cloud Console. The service account stays on the server.
// Set GOOGLE_CLOUD_PROJECT, GOOGLE_CLIENT_EMAIL and GOOGLE_PRIVATE_KEY.

import { createSign } from "node:crypto";

export function cloudConfigured() {
  return Boolean(process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
}

export async function cloudAccessToken() {
  if (!cloudConfigured()) return null;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(JSON.stringify({
    iss: process.env.GOOGLE_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/cloud-platform.read-only",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })).toString("base64url");
  const key = process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n");
  const signature = createSign("RSA-SHA256").update(header + "." + claim).sign(key).toString("base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: header + "." + claim + "." + signature,
    }),
  });
  if (!response.ok) return null;
  const json = await response.json().catch(() => ({}));
  return json.access_token || null;
}
