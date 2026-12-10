// Money and splitting helpers used by the expense routes.
// Everything works in paise (whole numbers), never in rupees with decimals,
// so there are no floating point mistakes like 0.1 + 0.2 = 0.30000000000000004.

const SPLIT_METHODS = ['equal', 'manual', 'weighted', 'percentage'];

// "2500", "2500.5", 2500.75 -> amount in paise (whole number), or null if invalid.
function toPaise(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [rupees, decimals = ''] = text.split('.');
  return Number(rupees) * 100 + Number(decimals.padEnd(2, '0'));
}

// Paise -> "1234.56" string for a NUMERIC(10,2) column
function paiseToRupees(paise) {
  return (paise / 100).toFixed(2);
}

// Splits a total (in paise) equally between `count` people.
// Any leftover paise are given one each to the first people in the list,
// so the shares always add up exactly to the total.
// Example: 100000 paise (₹1000) / 3 -> [33334, 33333, 33333]
function splitEqually(totalPaise, count) {
  const base = Math.floor(totalPaise / count);
  const remainder = totalPaise - base * count;
  return Array.from({ length: count }, (_, i) => (i < remainder ? base + 1 : base));
}

// Works out every person's share for the chosen split method.
//   method        - one of SPLIT_METHODS
//   totalPaise    - the expense total in paise
//   count         - number of people in the split (already in creator-first order)
// Returns { shares: [paise, ...] } or { error: 'message' }.
function calculateShares(method, totalPaise, count) {
  if (method === 'equal') {
    if (totalPaise < count) return { error: 'Amount is too small to split between these people.' };
    return { shares: splitEqually(totalPaise, count) };
  }
  return { error: 'This split method is not available yet.' };
}

module.exports = { SPLIT_METHODS, toPaise, paiseToRupees, splitEqually, calculateShares };
