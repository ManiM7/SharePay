// Left panel of the login and signup pages: an example bill that explains the app.
import Avatar from './Avatar.jsx';

const EXAMPLE_SPLIT = ['Mani', 'Hari', 'Ashwin', 'Vijay', 'Ammar'];

export default function AuthStory() {
  return (
    <aside className="login-story" aria-hidden="true">
      <div className="brand brand-light">
        <span className="brand-mark">₹</span>SharePay
      </div>

      <div className="slip">
        <p className="slip-total">₹2,500</p>
        <p className="slip-math">split between 5 friends</p>
        <ul className="slip-rows">
          {EXAMPLE_SPLIT.map((name, i) => (
            <li key={name}>
              <Avatar name={name} size={28} />
              <span>{name}</span>
              <span className={i < 3 ? 'tag tag-paid' : 'tag tag-pending'}>
                {i < 3 ? 'Paid' : 'Pending'}
              </span>
              <strong>₹500</strong>
            </li>
          ))}
        </ul>
      </div>

      <p className="login-story-text">
        One bill, everyone's fair share, and a clear list of who has paid.
      </p>
    </aside>
  );
}
