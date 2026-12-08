// Temporary page for sections that are built in later phases.
export default function ComingSoon({ title, text }) {
  return (
    <section>
      <h1 className="page-title">{title}</h1>
      <div className="panel empty-state">
        <p>{text}</p>
      </div>
    </section>
  );
}
