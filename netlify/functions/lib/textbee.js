// TextBee sends SMS from the owner's Android phone.
// The API key stays in TEXTBEE_API_KEY. The browser never sees it.

export async function sendSms(recipients, message) {
  const key = process.env.TEXTBEE_API_KEY;
  if (!key) return { ok: false, error: "TextBee is not configured." };
  const numbers = (recipients || []).map((item) => String(item).trim()).filter((item) => /^\+[1-9]\d{7,14}$/.test(item));
  if (!numbers.length || !message) return { ok: false, error: "A phone number in international form is required." };
  const response = await fetch("https://api.textbee.dev/api/v1/gateway/send-sms", {
    method: "POST",
    headers: { "x-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ recipients: numbers, message: String(message).slice(0, 320) }),
  });
  if (!response.ok) return { ok: false, error: "TextBee did not accept the message." };
  return { ok: true };
}
