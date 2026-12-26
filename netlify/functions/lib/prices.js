// Ghana plans, in pesewas. A free trial is 3 days and is not a charge.
// 2 months GH₵10, 4 months GH₵20, 1 year GH₵50.
export const PLANS = {
  two_months: { amount: 1000, months: 2, label: "GH₵10 for 2 months" },
  four_months: { amount: 2000, months: 4, label: "GH₵20 for 4 months" },
  year: { amount: 5000, months: 12, label: "GH₵50 for 1 year" },
};

export function planById(id) {
  return PLANS[id] || null;
}

export function planByAmount(amount) {
  return Object.keys(PLANS).find((id) => PLANS[id].amount === Number(amount)) || null;
}

export function priceOk(currency, amount) {
  return currency === "GHS" && Boolean(planByAmount(amount));
}

export function addMonths(currentIso, months, now = new Date()) {
  const start = new Date(now);
  if (currentIso && new Date(currentIso) > start) start.setTime(new Date(currentIso).getTime());
  const out = new Date(start);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out.toISOString();
}
