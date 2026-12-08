// Round badge with a person's initials. The colour is picked from the name,
// so the same person always gets the same colour.
const COLORS = ['#0E7A5A', '#E9A321', '#3B5BA9', '#B4483C', '#7A4FA0', '#2F8C9E'];

export function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default function Avatar({ name, size = 40 }) {
  const sum = [...name].reduce((total, ch) => total + ch.charCodeAt(0), 0);
  const color = COLORS[sum % COLORS.length];
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: color, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
