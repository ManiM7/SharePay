// Small, dependency-free chart pieces used on the dashboard.
// Paid is green and pending is amber everywhere, the same as the Paid / Pending tags.
// Every bar has its numbers in visible text next to it, so colour is never the only clue,
// and hovering or focusing (keyboard) a bar shows the details in a tooltip.
import { formatRupees } from '../utils/format.js';

// One whole split into paid + pending. `size` is 'thin' (8px) or 'thick' (14px).
export function PaidPendingBar({ paid, pending, size = 'thin', label, children }) {
  const paidValue = Number(paid);
  const pendingValue = Number(pending);
  const total = paidValue + pendingValue;
  const paidPct = total > 0 ? (paidValue / total) * 100 : 0;
  const summary = `${label}: ${formatRupees(paidValue)} paid, ${formatRupees(pendingValue)} pending`;

  return (
    <div className={`chart-hover pp-bar pp-${size}`} tabIndex={0} role="img" aria-label={summary}>
      <div className="pp-track">
        {paidValue > 0 && <span className="pp-seg pp-paid" style={{ flexGrow: paidPct }} />}
        {pendingValue > 0 && <span className="pp-seg pp-pending" style={{ flexGrow: 100 - paidPct }} />}
      </div>
      {children && <div className="chart-tip" role="presentation">{children}</div>}
    </div>
  );
}

// Legend for paid / pending: a swatch beside each name, values in normal text colour.
export function PaidPendingLegend({ paid, pending }) {
  return (
    <ul className="chart-legend">
      <li><span className="swatch swatch-paid" aria-hidden="true" />Paid <strong>{formatRupees(paid)}</strong></li>
      <li><span className="swatch swatch-pending" aria-hidden="true" />Pending <strong>{formatRupees(pending)}</strong></li>
    </ul>
  );
}

// Ranked horizontal bars in one colour, largest first, value at the end of each row.
// rows: [{ key, label, value, tip }]
export function RankedBars({ rows, label }) {
  const max = Math.max(...rows.map((r) => Number(r.value)), 0);
  return (
    <ul className="ranked-bars" aria-label={label}>
      {rows.map((r) => {
        const pct = max > 0 ? (Number(r.value) / max) * 100 : 0;
        return (
          <li key={r.key}>
            <div className="ranked-head">
              <span className="ranked-label">{r.label}</span>
              <strong className="ranked-value">{formatRupees(r.value)}</strong>
            </div>
            <div className="chart-hover ranked-track" tabIndex={0} role="img"
              aria-label={`${r.label}: ${formatRupees(r.value)}`}>
              <span className="ranked-fill" style={{ width: `${Math.max(pct, 2)}%` }} />
              {r.tip && <div className="chart-tip" role="presentation">{r.tip}</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
