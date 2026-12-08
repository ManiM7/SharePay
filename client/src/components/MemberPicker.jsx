// Searchable list of registered users. Clicking a person selects/unselects them.
// Props:
//   users       - people that can be picked
//   selectedIds - array of selected user ids
//   onChange    - called with the new array of selected ids
import { useState } from 'react';
import Avatar from './Avatar.jsx';

export default function MemberPicker({ users, selectedIds, onChange }) {
  const [search, setSearch] = useState('');

  const term = search.trim().toLowerCase();
  const visible = users.filter(
    (u) => u.full_name.toLowerCase().includes(term) || u.username.toLowerCase().includes(term)
  );
  const selectedUsers = users.filter((u) => selectedIds.includes(u.id));

  function toggle(id) {
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
  }

  return (
    <div className="picker">
      {selectedUsers.length > 0 && (
        <div className="chips" aria-label="Selected people">
          {selectedUsers.map((u) => (
            <button type="button" key={u.id} className="chip" onClick={() => toggle(u.id)}>
              {u.full_name}
              <span aria-hidden="true">×</span>
              <span className="sr-only">Remove</span>
            </button>
          ))}
        </div>
      )}

      <input
        type="search"
        className="input"
        placeholder="Search by name or username"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search people"
      />

      <ul className="picker-list">
        {visible.length === 0 && <li className="picker-empty">No one matches “{search}”.</li>}
        {visible.map((u) => {
          const selected = selectedIds.includes(u.id);
          return (
            <li key={u.id}>
              <button
                type="button"
                className={`picker-row${selected ? ' is-selected' : ''}`}
                onClick={() => toggle(u.id)}
                aria-pressed={selected}
              >
                <Avatar name={u.full_name} size={36} />
                <span className="picker-text">
                  <strong>{u.full_name}</strong>
                  <small>@{u.username}</small>
                </span>
                <span className="check" aria-hidden="true">{selected ? '✓' : '+'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
