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

const MAX_WEIGHT = 1000;

// Splits a total (in paise) in proportion to whole-number units (weights or percentages
// in hundredths). Each person first gets the rounded-down part; the paise left over go
// one each to the people with the largest remainders (ties: earlier in the list, i.e. the
// creator first). Same input always gives the same result, and the shares add up exactly.
// Example: 200000 paise with units [200, 100, 100, 100] -> [80000, 40000, 40000, 40000]
function splitByUnits(totalPaise, units) {
  const unitTotal = units.reduce((sum, u) => sum + u, 0);
  const shares = units.map((u) => Math.floor((totalPaise * u) / unitTotal));
  const remainders = units.map((u, i) => ({ i, rest: (totalPaise * u) % unitTotal }));
  let left = totalPaise - shares.reduce((sum, p) => sum + p, 0);
  remainders.sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0; k++, left--) shares[remainders[k].i] += 1;
  return shares;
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
//   values      - { [userId]: text } entered per person
//                 (manual: amount in ₹, weighted: weight, percentage: % of the total)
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

  if (method === 'weighted') {
    if (!values || typeof values !== 'object') return { error: 'Enter a weight for each person.' };
    const units = [];
    for (const id of orderedIds) {
      if (String(values[id] ?? '').trim() === '') return { error: 'Enter a weight for each person.' };
      const hundredths = toPaise(values[id]); // same format as money: up to 2 decimals
      if (hundredths === null) return { error: 'Enter each weight as a number with up to 2 decimals, e.g. 1, 2 or 1.5.' };
      if (hundredths <= 0) return { error: 'Each weight must be more than 0. Untick anyone who pays nothing.' };
      if (hundredths > MAX_WEIGHT * 100) return { error: `A weight can be at most ${MAX_WEIGHT}.` };
      units.push(hundredths);
    }
    const shares = splitByUnits(totalPaise, units);
    if (shares.some((p) => p <= 0)) {
      return { error: 'The amount is too small for these weights: someone would pay ₹0.' };
    }
    return { shares, splitValues: units.map((u) => u / 100) };
  }

  if (method === 'percentage') {
    if (!values || typeof values !== 'object') return { error: 'Enter a percentage for each person.' };
    const units = [];
    for (const id of orderedIds) {
      if (String(values[id] ?? '').trim() === '') return { error: 'Enter a percentage for each person.' };
      const hundredths = toPaise(values[id]); // 33.33% -> 3333
      if (hundredths === null) return { error: 'Enter each percentage as a number with up to 2 decimals, e.g. 40 or 33.33.' };
      if (hundredths <= 0) return { error: 'Each percentage must be more than 0. Untick anyone who pays nothing.' };
      if (hundredths > 10000) return { error: 'A percentage can be at most 100.' };
      units.push(hundredths);
    }
    const totalUnits = units.reduce((sum, u) => sum + u, 0);
    if (totalUnits !== 10000) {
      const totalText = (totalUnits / 100).toFixed(2).replace(/\.00$/, '');
      return {
        error: totalUnits < 10000
          ? `The percentages add up to ${totalText}%. They must add up to exactly 100%.`
          : `The percentages add up to ${totalText}%, which is more than 100%.`,
      };
    }
    const shares = splitByUnits(totalPaise, units);
    if (shares.some((p) => p <= 0)) {
      return { error: 'The amount is too small for these percentages: someone would pay ₹0.' };
    }
    return { shares, splitValues: units.map((u) => u / 100) };
  }

  return { error: 'This split method is not available yet.' };
}

module.exports = { SPLIT_METHODS, toPaise, paiseToRupees, splitEqually, splitByUnits, calculateShares };
