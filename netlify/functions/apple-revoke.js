// Revokes an Apple refresh token. The private key stays in the environment.
// APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_SERVICE_ID, APPLE_PRIVATE_KEY

import { createSign } from "node:crypto";

function clientSecret() {
  const key = process.env.APPLE_PRIVATE_KEY;
  const team = process.env.APPLE_TEAM_ID;
  const kid = process.env.APPLE_KEY_ID;
  const sub = process.env.APPLE_SERVICE_ID;
  if (!key || !team || !kid || !sub) return "";
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    iss: team,
    iat: now,
    exp: now + 60 * 60 * 24 * 150,
    aud: "https://appleid.apple.com",
    sub,
  })).toString("base64url");
  const data = header + "." + payload;
  const signer = createSign("SHA256");
  signer.update(data);
  signer.end();
  const signature = signer.sign({ key: key.replace(/\\n/g, "\n"), dsaEncoding: "ieee-p1363" }).toString("base64url");
  return data + "." + signature;
}

export async function handler(event) {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Use POST" };
  const secret = clientSecret();
  const service = process.env.APPLE_SERVICE_ID;
  if (!secret || !service) {
    return { statusCode: 503, body: JSON.stringify({ error: "Apple revoke is not configured." }) };
  }
  let token = "";
  try {
    token = JSON.parse(event.body || "{}").token || "";
  } catch (ignore) {
    token = "";
  }
  if (!token) return { statusCode: 400, body: JSON.stringify({ error: "Missing token" }) };
  const body = new URLSearchParams({
    token,
    token_type_hint: "refresh_token",
    client_id: service,
    client_secret: secret,
  });
  const response = await fetch("https://appleid.apple.com/auth/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return { statusCode: 502, body: JSON.stringify({ error: "Apple refused the revoke." }) };
  return { statusCode: 200, body: JSON.stringify({ ok: true }) };
}
