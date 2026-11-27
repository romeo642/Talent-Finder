// Yearly price in the smallest currency unit. Ghana: GHC 20. Zambia: ZMW 35.
const PRICES = { GHS: 2000, ZMW: 3500 };

function priceOk(currency, amount) {
  return PRICES[currency] === Number(amount);
}

function nextExpiry(currentIso, now = new Date()) {
  const start = new Date(now);
  if (currentIso && new Date(currentIso) > start) {
    start.setTime(new Date(currentIso).getTime());
  }
  const out = new Date(start);
  out.setUTCDate(out.getUTCDate() + 365);
  return out.toISOString();
}

module.exports = { PRICES, priceOk, nextExpiry };
