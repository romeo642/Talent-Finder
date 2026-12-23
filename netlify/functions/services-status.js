// GET /.netlify/functions/services-status
// Reports which services are connected. It never returns a key or a token.

import { cloudAccessToken, cloudConfigured } from "./lib/google-cloud.js";

const REPO = process.env.GITHUB_REPO || "romeo642/Talent-Finder";

async function githubReachable() {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "talent-finder" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  const response = await fetch("https://api.github.com/repos/" + REPO, { headers });
  return response.ok;
}

export async function handler() {
  let github = false;
  let cloudConsole = false;
  try {
    github = await githubReachable();
  } catch (ignore) {
    github = false;
  }
  if (cloudConfigured()) {
    try {
      cloudConsole = Boolean(await cloudAccessToken());
    } catch (ignore) {
      cloudConsole = false;
    }
  }
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify({
      supabase: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
      paystack: Boolean(process.env.PAYSTACK_SECRET_KEY),
      cloudConsole,
      github,
      textbee: Boolean(process.env.TEXTBEE_API_KEY),
    }),
  };
}
