import { FEATURES, PILLARS, PROOF, SIGNALS, STATS, STEPS } from './content.ts';

/**
 * F-01 landing page · F-02 explainer cards · F-03 the absent badge.
 *
 * F-03 has no component on purpose: the "Edit with" overlay was a Base44
 * artifact, so the rebuilt bundle must contain nothing that could render it.
 * T-03 asserts its absence in the shipped assets.
 *
 * The page sells verifiable facts, not adjectives: append-only money, database
 * overlap constraints, 404 isolation and a named audit trail. Motion is
 * decorative only and is disabled under prefers-reduced-motion.
 */
export function Landing() {
  return (
    <div className="landing">
      <div className="hero-block">
        <div className="hero-inner">
          <header className="landing-nav">
            <a className="brand" href="/">
              <img className="brand-mark" src="/assets/logo.jpeg" alt="" aria-hidden="true" />
              HostSync
            </a>
            <nav className="landing-nav-actions" aria-label="Account">
              <a className="btn btn-ghost" href="/login">
                Sign in
              </a>
              <a className="btn btn-primary" href="/register">
                Create account
              </a>
            </nav>
          </header>

          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow">Property operations for short lets</p>
              <h1>Add your property. <em>We hold every night.</em></h1>
              <p className="hero-sub">
                One calendar that cannot double-book. One ledger that cannot be quietly edited.
                One place where the stay, the clean and the owner statement agree — built for
                operators who have outgrown spreadsheets.
              </p>
              <div className="hero-cta">
                <a className="btn btn-primary btn-lg" href="/register">
                  Create account
                </a>
                <a className="btn btn-lg" href="/login">
                  Sign in
                </a>
              </div>
              <p className="hero-note">No card, no trial timer. Your data stays yours.</p>
            </div>

            <aside className="hero-console" aria-label="What the system guarantees">
              <div className="console-head">
                <span className="console-live" />
                <span>HOSTSYNC / OPERATIONS</span>
                <span className="console-stamp">VERIFIED</span>
              </div>
              <ul className="console-lines">
                <li>
                  <span>CALENDAR</span>
                  <strong>Overlap excluded in Postgres</strong>
                </li>
                <li>
                  <span>LEDGER</span>
                  <strong>Append-only · reversal entries</strong>
                </li>
                <li>
                  <span>STATEMENTS</span>
                  <strong>Frozen on approval</strong>
                </li>
                <li>
                  <span>ACCESS</span>
                  <strong>Foreign id → 404</strong>
                </li>
                <li>
                  <span>FIELD WORK</span>
                  <strong>Named, timestamped steps</strong>
                </li>
              </ul>
              <div className="console-foot">
                <span>ARGON2ID</span>
                <span>TOTP OPTIONAL</span>
                <span>NIGHTLY SQL DUMP</span>
              </div>
            </aside>
          </section>

          <ul className="stats" aria-label="What the grid guarantees">
            {STATS.map((stat) => (
              <li key={stat.value}>
                <strong>{stat.value}</strong>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <main className="landing-body">
        <section className="trust-rail reveal" aria-label="Verifiable guarantees" style={{ animationDelay: '60ms' }}>
          {SIGNALS.map((signal) => (
            <span key={signal}>{signal}</span>
          ))}
        </section>

        <section className="proof-band reveal" aria-labelledby="proof-title" style={{ animationDelay: '120ms' }}>
          <div className="proof-intro">
            <p className="eyebrow">Measured, not promised</p>
            <h2 id="proof-title">Built to be checked.</h2>
            <p className="section-sub">
              Numbers from a 200-property load check and the deployment you can open right now.
            </p>
          </div>
          <div className="proof-grid">
            {PROOF.map((fact) => (
              <div className="proof-cell" key={fact.value}>
                <strong>{fact.value}</strong>
                <span>{fact.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="steps reveal" aria-labelledby="steps-title" style={{ animationDelay: '160ms' }}>
          <div className="section-heading">
            <p className="eyebrow">The first week</p>
            <h2 id="steps-title">Three steps to a week that holds</h2>
          </div>
          <ol>
            {STEPS.map((step, index) => (
              <li key={step.title} data-step={index + 1}>
                <span className="step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="features reveal" id="features" aria-labelledby="features-title" style={{ animationDelay: '200ms' }}>
          <div className="section-heading">
            <p className="eyebrow">The whole operation</p>
            <h2 id="features-title">Everything a stay touches</h2>
            <p className="section-sub">
              Eight parts of the job that are usually spread across a spreadsheet, a phone and three
              channel dashboards.
            </p>
          </div>
          <div className="feature-grid">
            {FEATURES.map((feature, index) => (
              <article
                className="feature-card"
                key={feature.id}
                data-feature={feature.id}
                style={{ animationDelay: `${260 + index * 45}ms` }}
              >
                <span className="feature-index" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="assurance reveal" aria-labelledby="assurance-title" style={{ animationDelay: '240ms' }}>
          <div className="section-heading">
            <p className="eyebrow">For careful operators</p>
            <h2 id="assurance-title">Trust is a property of the system.</h2>
            <p className="section-sub">
              We would rather show you the rules than ask you to take our word for it.
            </p>
          </div>
          <div className="pillar-grid">
            {PILLARS.map((pillar) => (
              <article className="pillar" key={pillar.id} data-pillar={pillar.id}>
                <span className="pillar-label">{pillar.label}</span>
                <h3>{pillar.title}</h3>
                <p>{pillar.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="closing reveal" style={{ animationDelay: '280ms' }}>
          <p className="eyebrow">One property is enough to start</p>
          <h2>Start with one property</h2>
          <p>Add a rate, a cleaning fee and an owner. The rest fills in as stays arrive.</p>
          <div className="hero-cta">
            <a className="btn btn-primary btn-lg" href="/register">
              Create account
            </a>
            <a className="btn btn-lg" href="/login">
              Sign in
            </a>
          </div>
          <p className="hero-note">No card, no trial timer. Your data stays yours.</p>
        </section>
      </main>

      <footer className="landing-foot">
        <span>HostSync — one calendar that holds.</span>
        <span>Built with our own auth, database and money rules.</span>
      </footer>
    </div>
  );
}
