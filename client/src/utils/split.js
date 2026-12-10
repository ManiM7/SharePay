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

// The four ways to split an expense. `ready` marks the ones that can be used now.
export const SPLIT_METHODS = [
  { value: 'equal', label: 'Equal', hint: 'Everyone pays the same', ready: true },
  { value: 'manual', label: 'Manual', hint: 'Enter each amount', ready: true },
  { value: 'weighted', label: 'Weighted', hint: 'Shares by weight', ready: false },
  { value: 'percentage', label: 'Percentage', hint: 'Shares by %', ready: false },
];

// Creator first (if selected), the same order the server uses,
// so any leftover paise land on the same person in the preview and in the saved split.
export function creatorFirst(ids, creatorId) {
  return [...ids.filter((id) => id === creatorId), ...ids.filter((id) => id !== creatorId)];
}

// Same rules as calculateShares on the server.
//   values - { [userId]: text } typed per person (manual: amount in ₹)
// Returns { shares: { [userId]: paise } } or { error: 'message' }.
// Manual splits also return `assigned` (paise entered so far), even when there is an error,
// so the form can show how much is left to assign.
export function calculateShares(method, totalPaise, orderedIds, values = {}) {
  const count = orderedIds.length;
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

  return { error: 'This split method is not available yet.' };
}
