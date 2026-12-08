// Small formatting helpers shared by many pages.

export function formatDate(value) {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
