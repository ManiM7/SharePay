// Helper for creating in-app notifications.
//
// Always pass the same database client that the surrounding transaction uses,
// so the notification is saved (or rolled back) together with the action itself.
//
// Example:
//   await notify(client, [
//     { user_id: 5, type: 'group_added', message: 'Arjun added you to Goa Trip', group_id: 1, actor_id: 1 },
//   ]);

async function notify(db, notifications) {
  for (const n of notifications) {
    await db.query(
      `INSERT INTO notifications (user_id, type, message, group_id, expense_id, payment_id, actor_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        n.user_id,
        n.type,
        n.message.slice(0, 255), // column limit
        n.group_id || null,
        n.expense_id || null,
        n.payment_id || null,
        n.actor_id || null,
      ]
    );
  }
}

// "1800.00" -> "₹1,800"   "333.33" -> "₹333.33"  (Indian digit grouping)
function rupees(value) {
  const amount = Number(value);
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return '₹' + amount.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

module.exports = { notify, rupees };
