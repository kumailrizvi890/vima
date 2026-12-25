import { VimaLogo } from "./logo";
export function LegalPage({ title, updated, sections }) {
  return (
    <main className="legal">
      <header className="legalnav">
        <a className="vlogo" href="/"><VimaLogo /></a>
        <nav>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a className="legalcta" href="/">Open studio</a>
        </nav>
      </header>
      <p className="legaleyebrow">Vima</p>
      <h1>{title}</h1>
      <p className="legaldate">Last updated {updated}</p>
      {sections.map(([heading, body]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          {body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </section>
      ))}
      <footer className="legalfoot">
        <span>© 2026 vima</span>
        <span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></span>
      </footer>
    </main>
  );
}
