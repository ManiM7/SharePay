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
    return { shares: { [orderedIds[0]]: totalPaise }, single: true };
  }
  if (method === 'equal') {
    if (totalPaise < count) return { error: 'Amount is too small to split between these people.' };
    const list = splitEqually(totalPaise, count);
    return { shares: Object.fromEntries(orderedIds.map((id, i) => [id, list[i]])) };
  }

  if (method === 'manual') {
    const fill = fillManualShares(totalPaise, orderedIds, values);
    return fill.error ? fill : { ...fill, shares: fill.amounts };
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
    return fillPercentShares(totalPaise, orderedIds, values);
  }

  return { error: 'This split method is not available yet.' };
}

// Shared by the manual (paise) and percentage (hundredths of a %) splits.
//   total - what has to be shared out (paise, or 10000 for 100%)
//   typed - { [userId]: text } values the creator typed. An empty box means "not assigned".
// People with a typed value keep it exactly. Whatever is left of the total is shared equally
// (whole units, leftover units one each to the first of them, creator first) by everyone
// without a typed value, so everything always adds up to the total. Before anything is typed,
// everyone shows 0.
function fillRemaining(total, orderedIds, typed = {}) {
  const values = {};
  const isAuto = {};
  const autoIds = [];
  let typedTotal = 0;
  let invalid = false;
  let zero = false;
  let biggest = 0;
  for (const id of orderedIds) {
    const text = String(typed[id] ?? '').trim();
    if (!text) {
      autoIds.push(id);
      isAuto[id] = true;
      continue;
    }
    const units = toPaise(text); // up to 2 decimals -> whole hundredths
    values[id] = units;
    if (units === null) invalid = true;
    else {
      typedTotal += units;
      if (units === 0) zero = true;
      biggest = Math.max(biggest, units);
    }
  }
  const anyTyped = autoIds.length < orderedIds.length;
  const left = total - typedTotal;
  const autoShares = anyTyped && left > 0 ? splitEqually(left, autoIds.length) : [];
  autoIds.forEach((id, i) => { values[id] = autoShares[i] ?? 0; });
  return {
    values, isAuto, typedTotal, left, autoCount: autoIds.length, anyTyped, invalid, zero, biggest,
    // less than one unit each is left for the people without a typed value
    tooLittle: anyTyped && left >= 0 && autoIds.length > 0 && left < autoIds.length,
  };
}

// Manual split: typed ₹ amounts are kept, the rest of the total is shared equally.
// Returns {
//   amounts:   { [userId]: paise } every selected person's amount (typed or automatic)
//   isAuto:    { [userId]: true } people whose amount was worked out automatically
//   typedPaise: sum of the typed amounts, leftPaise: total - typedPaise, autoCount, anyTyped
//   error, sumOff (the error is about the total, shown by the tally line) }
export function fillManualShares(totalPaise, orderedIds, typed = {}) {
  const f = fillRemaining(totalPaise, orderedIds, typed);
  const result = {
    amounts: f.values, isAuto: f.isAuto, typedPaise: f.typedTotal, leftPaise: f.left,
    autoCount: f.autoCount, anyTyped: f.anyTyped,
  };
  if (f.invalid) return { ...result, error: 'Use numbers only, with up to 2 decimals (e.g. 800.50).' };
  if (f.zero) return { ...result, error: 'Each person must pay more than ₹0. Untick anyone who pays nothing.' };
  if (!f.anyTyped) {
    return { ...result, error: 'Enter an amount for at least one person. The rest is shared equally.', sumOff: true };
  }
  if (f.left < 0) {
    return { ...result, error: 'The amounts entered are more than the total. Lower an amount.', sumOff: true };
  }
  if (f.autoCount === 0 && f.left > 0) {
    return { ...result, error: 'The amounts must add up to the total.', sumOff: true };
  }
  if (f.tooLittle) {
    return {
      ...result,
      error: 'Nothing is left for the people without an amount, so they would pay ₹0. Lower an amount or untick them.',
    };
  }
  return result;
}

// Percentage split: typed percentages are kept, the rest of 100% is shared equally.
// Everything is in hundredths of a percent (14% -> 1400, 100% -> 10000), so there are no
// floating point mistakes. Example: 14% typed for A, the other 86% shared by 3 people
// -> 2867, 2867, 2866 (28.67%, 28.67%, 28.66%).
// Returns {
//   percents:  { [userId]: hundredths } every selected person's % (typed or automatic)
//   isAuto, typedUnits, leftUnits (10000 - typedUnits), autoCount, anyTyped,
//   shares: { [userId]: paise } when there is no error, error, sumOff }
export function fillPercentShares(totalPaise, orderedIds, typed = {}) {
  const f = fillRemaining(10000, orderedIds, typed);
  const result = {
    percents: f.values, isAuto: f.isAuto, typedUnits: f.typedTotal, leftUnits: f.left,
    autoCount: f.autoCount, anyTyped: f.anyTyped,
  };
  if (f.invalid) return { ...result, error: 'Percentages must be numbers with up to 2 decimals (e.g. 40 or 33.33).' };
  if (f.zero) return { ...result, error: 'Each percentage must be more than 0. Untick anyone who pays nothing.' };
  if (f.biggest > 10000) return { ...result, error: 'A percentage can be at most 100.' };
  if (!f.anyTyped) {
    return { ...result, error: 'Enter a percentage for at least one person. The rest is shared equally.', sumOff: true };
  }
  if (f.left < 0) {
    return { ...result, error: 'The percentages entered add up to more than 100%. Lower one.', sumOff: true };
  }
  if (f.autoCount === 0 && f.left > 0) {
    return { ...result, error: 'The percentages must add up to exactly 100%.', sumOff: true };
  }
  if (f.tooLittle) {
    return {
      ...result,
      error: 'Nothing is left of 100% for the people without a percentage. Lower one or untick them.',
    };
  }
  const list = splitByUnits(totalPaise, orderedIds.map((id) => f.values[id]));
  if (list.some((p) => p <= 0)) {
    return { ...result, error: 'The amount is too small for these percentages: someone would pay ₹0.' };
  }
  return { ...result, shares: Object.fromEntries(orderedIds.map((id, i) => [id, list[i]])) };
}

// 9550 hundredths -> "95.5"
export function formatPercent(units) {
  return String(Number((units / 100).toFixed(2)));
}
