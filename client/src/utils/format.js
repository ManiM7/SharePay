// Small formatting helpers shared by many pages.

// Accepts a full timestamp or a plain 'YYYY-MM-DD' date.
export function formatDate(value) {
  if (!value) return '';
  // A plain date is read as local midnight, so it never shifts to the previous day.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// 2500 -> "₹2,500"   333.33 -> "₹333.33"   (Indian digit grouping)
export function formatRupees(value) {
  const amount = Number(value) || 0;
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return '₹' + amount.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

// Today's date as 'YYYY-MM-DD' (local time) for date inputs.
export function todayString() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// "8 Dec 2026, 2:15 pm"
export function formatDateTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
