// Yearly price in the smallest currency unit.
// Ghana GHC 20. Zambia ZMW 35. Nigeria NGN 587, equal to GHC 5 at 117.41 on 30 Nov 2026.
export const PRICES = { GHS: 2000, ZMW: 3500, NGN: 58700 };

export function priceOk(currency, amount) {
  return PRICES[currency] === Number(amount);
}

export function nextExpiry(currentIso, now = new Date()) {
  const start = new Date(now);
  if (currentIso && new Date(currentIso) > start) {
    start.setTime(new Date(currentIso).getTime());
  }
  const out = new Date(start);
  out.setUTCDate(out.getUTCDate() + 365);
  return out.toISOString();
}
