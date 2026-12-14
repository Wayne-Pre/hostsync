import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { getJson, ApiError } from './client.ts';
import { NAV } from './nav.ts';

/**
 * F-11 / F-12 / F-13 — the persistent app shell.
 *
 * The sidebar is the only navigation: ten destinations, one of which is active.
 * Below the breakpoint it collapses into a focus-trapped drawer, which is why
 * Radix owns the dialog rather than a hand-rolled overlay.
 */

export type { NavItem } from './nav.ts';

/** Screens reachable from the shell that are not one of the ten sidebar items. */
const PAGE_TITLE: Record<string, string> = {
  '/team': 'Team & access',
  '/agency': 'Agency',
};

export interface Identity {
  user: { id: string; email: string; displayName: string | null; isVerified?: boolean; isSuperadmin?: boolean };
  portfolio: {
    id: string;
    name: string;
    currency: string;
    isDemo?: boolean;
    brandLogoUrl?: string | null;
    brandColor?: string | null;
    businessName?: string | null;
  };
  properties: number;
  confirmedStays: number;
  agencyIsAdmin: boolean;
}

export function displayNameOf(identity: Identity): string {
  return identity.user.displayName?.trim() || identity.user.email.split('@')[0] || 'You';
}

async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.location.assign('/login');
}

export function portfolioPill(identity: Identity): string {
  const count = identity.properties;
  return `${identity.portfolio.name.toUpperCase()} · ${count} ${count === 1 ? 'PROPERTY' : 'PROPERTIES'}`;
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="nav" aria-label="Primary">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <a
            key={item.href}
            href={item.href}
            className={`nav-item${active ? ' is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            data-nav={item.label}
            onClick={onNavigate}
          >
            <span className="nav-dot" aria-hidden="true" />
            <span>{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

function IdentityHeader({ identity }: { identity: Identity }) {
  return (
    <div className="identity">
      {identity.portfolio.isDemo ? (
        <span className="pill pill-demo" data-testid="demo-pill">
          Demo workspace
        </span>
      ) : null}
      <span className="pill" data-testid="portfolio-pill">
        {portfolioPill(identity)}
      </span>
      <span className="user-chip" data-testid="user-chip">
        <span className="user-avatar" aria-hidden="true">
          {displayNameOf(identity).slice(0, 1).toUpperCase()}
        </span>
        <span className="user-text">
          <strong data-testid="user-name">{displayNameOf(identity)}</strong>
          <small>Signed in</small>
        </span>
      </span>
      <form method="post" action="/auth/logout" className="logout-form">
        <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
          Sign out
        </button>
      </form>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = window.location.pathname;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [me, agency] = await Promise.all([
          getJson<{ user: Identity['user'] }>('/auth/me'),
          getJson<{ agency: { id: string; name: string } }>('/api/agency').catch((caught) => {
            // 403 is the normal answer for an owner or an agent.
            if (caught instanceof ApiError && caught.status === 403) return null;
            throw caught;
          }),
        ]);

        // An agency admin created at signup has no personal portfolio yet;
        // 409 is expected and must not look like a broken shell.
        let portfolio: {
          portfolio: Identity['portfolio'];
          properties: number;
          confirmedStays: number;
        } | null = null;
        try {
          portfolio = await getJson('/api/portfolio');
        } catch (caught) {
          if (!(caught instanceof ApiError && caught.status === 409)) throw caught;
        }
        if (cancelled) return;
        setIdentity({
          user: me.user,
          portfolio: portfolio?.portfolio ?? {
            id: '',
            name: agency?.agency.name ?? 'Workspace',
            currency: 'KES',
          },
          properties: portfolio?.properties ?? 0,
          confirmedStays: portfolio?.confirmedStays ?? 0,
          agencyIsAdmin: Boolean(agency),
        });
      } catch (caught) {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 401) {
          window.location.assign('/login');
          return;
        }
        setError('Could not read your portfolio.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const brandStyle = identity?.portfolio.brandColor
    ? ({ '--gold': identity.portfolio.brandColor } as CSSProperties)
    : undefined;
  const brandName = identity?.portfolio.businessName || 'HostSync';
  const brandMark = identity?.portfolio.brandLogoUrl || '/assets/logo.jpeg';

  return (
    <div className="shell" style={brandStyle}>
      <aside className="sidebar" data-testid="sidebar">
        <a className="brand" href="/dashboard">
          <img className="brand-mark" src={brandMark} alt="" aria-hidden="true" />
          {brandName}
        </a>
        <NavLinks pathname={pathname} />
        <a
          className={`nav-sub${pathname === '/team' ? ' is-active' : ''}`}
          href="/team"
          data-testid="team-link"
        >
          Team &amp; access
        </a>
        {identity?.agencyIsAdmin ? (
          <a
            className={`nav-sub${pathname === '/agency' ? ' is-active' : ''}`}
            href="/agency"
            data-testid="agency-link"
          >
            Agency
          </a>
        ) : null}
        {identity?.user.isSuperadmin ? (
          <a className="nav-sub nav-sub-owner" href="/admin" data-testid="admin-link">
            System owner
          </a>
        ) : null}
      </aside>

      <div className="main">
        <header className="topbar">
          <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <Dialog.Trigger asChild>
              <button type="button" className="btn btn-icon mobile-only" aria-label="Open navigation">
                <span aria-hidden="true">☰</span>
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="drawer-overlay" />
              <Dialog.Content className="drawer" aria-label="Navigation">
                <Dialog.Title className="drawer-title">
                  HostSync<span className="drawer-dot">.</span>
                </Dialog.Title>
                <Dialog.Description className="drawer-desc">SHORT-STAY OPERATIONS</Dialog.Description>
                <NavLinks pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
                <a
                  className={`nav-sub${pathname === '/team' ? ' is-active' : ''}`}
                  href="/team"
                  onClick={() => setDrawerOpen(false)}
                >
                  Team &amp; access
                </a>
                {identity?.agencyIsAdmin ? (
                  <a
                    className={`nav-sub${pathname === '/agency' ? ' is-active' : ''}`}
                    href="/agency"
                    onClick={() => setDrawerOpen(false)}
                  >
                    Agency
                  </a>
                ) : null}
                {identity ? (
                  <div className="drawer-foot">
                    <span className="drawer-user">
                      {displayNameOf(identity)}
                      <small>Signed in</small>
                    </span>
                    <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
                      Sign out
                    </button>
                  </div>
                ) : null}
                <Dialog.Close asChild>
                  <button type="button" className="btn btn-ghost">
                    Close
                  </button>
                </Dialog.Close>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          <a className="mobile-brand" href="/dashboard" aria-label={`${brandName} home`}>
            {brandName}
            <span className="mobile-brand-caret" aria-hidden="true">⌄</span>
          </a>

          <div className="topbar-title">
            <h1>{PAGE_TITLE[pathname] ?? NAV.find((item) => item.href === pathname)?.label ?? 'Overview'}</h1>
          </div>

          {identity ? <IdentityHeader identity={identity} /> : null}
        </header>

        {error ? (
          <p className="alert" role="alert">
            {error}
          </p>
        ) : null}

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
