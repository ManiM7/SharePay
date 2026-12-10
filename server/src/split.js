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

// Rupees text for messages: 150000 paise -> "₹1,500", 33333 -> "₹333.33"
function formatPaise(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100).toLocaleString('en-IN');
  const rest = abs % 100;
  return `${sign}₹${rupees}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
}

// Works out every person's share for the chosen split method.
//   method      - one of SPLIT_METHODS
//   totalPaise  - the expense total in paise
//   orderedIds  - user ids in the split, creator first
//   values      - { [userId]: text } entered per person (manual: amount in ₹)
// Returns { shares: [paise, ...], splitValues: [number|null, ...] } in the order of
// orderedIds, or { error: 'message' }.
function calculateShares(method, totalPaise, orderedIds, values) {
  const count = orderedIds.length;

  if (method === 'equal') {
    if (totalPaise < count) return { error: 'Amount is too small to split between these people.' };
    return { shares: splitEqually(totalPaise, count), splitValues: orderedIds.map(() => null) };
  }

  if (method === 'manual') {
    if (!values || typeof values !== 'object') return { error: 'Enter an amount for each person.' };
    const shares = [];
    for (const id of orderedIds) {
      if (String(values[id] ?? '').trim() === '') return { error: 'Enter an amount for each person.' };
      const paise = toPaise(values[id]);
      if (paise === null) return { error: 'Enter each amount as a number with up to 2 decimals, e.g. 800 or 800.50.' };
      if (paise <= 0) return { error: 'Each person must pay more than ₹0. Untick anyone who pays nothing.' };
      shares.push(paise);
    }
    const assigned = shares.reduce((sum, p) => sum + p, 0);
    if (assigned !== totalPaise) {
      const diff = totalPaise - assigned;
      return {
        error: diff > 0
          ? `The amounts add up to ${formatPaise(assigned)}. ${formatPaise(diff)} is still left to assign.`
          : `The amounts add up to ${formatPaise(assigned)}, which is ${formatPaise(-diff)} more than the total.`,
      };
    }
    return { shares, splitValues: orderedIds.map(() => null) };
  }

  return { error: 'This split method is not available yet.' };
}

module.exports = { SPLIT_METHODS, toPaise, paiseToRupees, splitEqually, calculateShares };
