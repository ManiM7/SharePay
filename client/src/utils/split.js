// Same split rules the server uses (server/src/split.js), so the amounts shown match what gets saved.
// The server always does the final calculation; this is only for showing a preview.

// "2500.5" -> 250050 paise, or null when the text is not a valid amount.
export function toPaise(text) {
  const value = String(text ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const [rupees, decimals = ''] = value.split('.');
  return Number(rupees) * 100 + Number(decimals.padEnd(2, '0'));
}

// Splits paise equally; leftover paise go one each to the first people.
export function splitEqually(totalPaise, count) {
  if (!totalPaise || count <= 0) return [];
  const base = Math.floor(totalPaise / count);
  const remainder = totalPaise - base * count;
  return Array.from({ length: count }, (_, i) => (i < remainder ? base + 1 : base));
}

const MAX_WEIGHT = 1000;

// Splits paise in proportion to whole-number units (weights or percentages in hundredths).
// Leftover paise go to the largest remainders, ties to the earlier person (creator first).
function splitByUnits(totalPaise, units) {
  const unitTotal = units.reduce((sum, u) => sum + u, 0);
  const shares = units.map((u) => Math.floor((totalPaise * u) / unitTotal));
  const remainders = units.map((u, i) => ({ i, rest: (totalPaise * u) % unitTotal }));
  let left = totalPaise - shares.reduce((sum, p) => sum + p, 0);
  remainders.sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0; k++, left--) shares[remainders[k].i] += 1;
  return shares;
}

// The four ways to split an expense.
export const SPLIT_METHODS = [
  { value: 'equal', label: 'Equal', hint: 'Everyone pays the same' },
  { value: 'manual', label: 'Manual', hint: 'Enter each amount' },
  { value: 'weighted', label: 'Weighted', hint: 'Shares by weight' },
  { value: 'percentage', label: 'Percentage', hint: 'Shares by %' },
];

// Creator first (if selected), the same order the server uses,
// so any leftover paise land on the same person in the preview and in the saved split.
export function creatorFirst(ids, creatorId) {
  return [...ids.filter((id) => id === creatorId), ...ids.filter((id) => id !== creatorId)];
}

// Same rules as calculateShares on the server.
//   values - { [userId]: text } typed per person
//            (manual: amount in ₹, weighted: weight, percentage: % of the total)
// Returns { shares: { [userId]: paise } } or { error: 'message' }.
// Manual splits also return `assigned` (paise entered so far), even when there is an error,
// so the form can show how much is left to assign.
export function calculateShares(method, totalPaise, orderedIds, values = {}) {
  const count = orderedIds.length;

  // Only one person in the split: they pay the whole amount, whatever the method.
  if (count === 1 && SPLIT_METHODS.some((m) => m.value === method)) {
    return { shares: { [orderedIds[0]]: totalPaise }, single: true, assigned: totalPaise, percentUnits: 10000 };
  }
  if (method === 'equal') {
    if (totalPaise < count) return { error: 'Amount is too small to split between these people.' };
    const list = splitEqually(totalPaise, count);
    return { shares: Object.fromEntries(orderedIds.map((id, i) => [id, list[i]])) };
  }

  if (method === 'manual') {
    let assigned = 0;
    let problem = '';
    const shares = {};
    for (const id of orderedIds) {
      const text = String(values[id] ?? '').trim();
      const paise = toPaise(text);
      if (paise !== null) assigned += paise;
      shares[id] = paise;
      if (!problem && !text) problem = 'Enter an amount for each selected person.';
      else if (!problem && paise === null) problem = 'Use numbers only, with up to 2 decimals (e.g. 800.50).';
      else if (!problem && paise === 0) problem = 'Each person must pay more than ₹0. Untick anyone who pays nothing.';
    }
    if (problem) return { error: problem, assigned };
    if (assigned !== totalPaise) return { error: 'The amounts must add up to the total.', assigned, sumOff: true };
    return { shares, assigned };
  }

  if (method === 'weighted') {
    const units = [];
    for (const id of orderedIds) {
      const text = String(values[id] ?? '').trim();
      const hundredths = toPaise(text); // same format as money: up to 2 decimals
      if (!text) return { error: 'Enter a weight for each selected person.' };
      if (hundredths === null) return { error: 'Weights must be numbers with up to 2 decimals (e.g. 1, 2 or 1.5).' };
      if (hundredths <= 0) return { error: 'Each weight must be more than 0. Untick anyone who pays nothing.' };
      if (hundredths > MAX_WEIGHT * 100) return { error: `A weight can be at most ${MAX_WEIGHT}.` };
      units.push(hundredths);
    }
    const list = splitByUnits(totalPaise, units);
    if (list.some((p) => p <= 0)) return { error: 'The amount is too small for these weights: someone would pay ₹0.' };
    const totalUnits = units.reduce((sum, u) => sum + u, 0); // total weight in hundredths
    return {
      shares: Object.fromEntries(orderedIds.map((id, i) => [id, list[i]])),
      totalWeight: totalUnits / 100,
      // value of one weight in paise, and whether it is exact (no rounding needed)
      perWeight: Math.round((totalPaise * 100) / totalUnits),
      perWeightExact: (totalPaise * 100) % totalUnits === 0,
    };
  }

  if (method === 'percentage') {
    // Percentages are counted in hundredths (33.33% -> 3333) so 100% is exactly 10000.
    let percentUnits = 0;
    let problem = '';
    const units = [];
    for (const id of orderedIds) {
      const text = String(values[id] ?? '').trim();
      const hundredths = toPaise(text);
      if (hundredths !== null) percentUnits += hundredths;
      units.push(hundredths);
      if (!problem && !text) problem = 'Enter a percentage for each selected person.';
      else if (!problem && hundredths === null) problem = 'Percentages must be numbers with up to 2 decimals (e.g. 40 or 33.33).';
      else if (!problem && hundredths === 0) problem = 'Each percentage must be more than 0. Untick anyone who pays nothing.';
      else if (!problem && hundredths > 10000) problem = 'A percentage can be at most 100.';
    }
    if (problem) return { error: problem, percentUnits };
    if (percentUnits !== 10000) return { error: 'The percentages must add up to 100%.', percentUnits, sumOff: true };
    const list = splitByUnits(totalPaise, units);
    if (list.some((p) => p <= 0)) {
      return { error: 'The amount is too small for these percentages: someone would pay ₹0.', percentUnits };
    }
    return { shares: Object.fromEntries(orderedIds.map((id, i) => [id, list[i]])), percentUnits };
  }

  return { error: 'This split method is not available yet.' };
}

// 9550 hundredths -> "95.5"
export function formatPercent(units) {
  return String(Number((units / 100).toFixed(2)));
}
