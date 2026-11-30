import { useCallback, useEffect, useState } from 'react';
import { getJson, sendJson } from './client.ts';
import { useToast } from './toast.tsx';

/**
 * F-73 portfolio details · F-74 review automation · F-75 channel states
 */

interface Settings {
  name: string;
  currency: string;
  timezone: string;
  defaultManagementFeeBps: number;
  businessName: string | null;
  businessPhone: string | null;
  brandLogoUrl: string | null;
  brandColor: string | null;
}

interface ChannelState {
  channel: string;
  label: string;
  connected: boolean;
  businessNumber: string | null;
}

interface ReviewSettings {
  autoRequest: boolean;
  daysAfterCheckout: number;
}

const CHANNEL_HINT: Record<string, string> = {
  airbnb: 'Add a calendar link with source Airbnb in Properties → Calendar link.',
  booking_com: 'Add a calendar link with source Booking.com in Properties → Calendar link.',
  vrbo: 'Add a calendar link with source Vrbo in Properties → Calendar link.',
  direct: 'Log a manual stay in Bookings.',
  whatsapp: 'Set a business number here — this turns on by itself.',
};

export function SettingsScreen() {
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [channels, setChannels] = useState<ChannelState[]>([]);
  const [reviews, setReviews] = useState<ReviewSettings | null>(null);
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const [error, setError] = useState<string | null>(null);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    try {
      const [portfolio, channelList, reviewSettings, factor] = await Promise.all([
        getJson<{ settings: Settings }>('/api/portfolio/settings'),
        getJson<{ channels: ChannelState[] }>('/api/channels'),
        getJson<{ settings: ReviewSettings }>('/api/reviews'),
        getJson<{ enabled: boolean }>('/auth/2fa/status'),
      ]);
      setSettings(portfolio.settings);
      setDraft(portfolio.settings);
      setChannels(channelList.channels);
      setReviews(reviewSettings.settings);
      setTwoFactorEnabled(factor.enabled);
      setError(null);
    } catch {
      setError('Could not load the settings.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function savePortfolio() {
    try {
      const result = await sendJson<{ settings: Settings }>('PATCH', '/api/portfolio/settings', {
        name: draft.name,
        currency: draft.currency,
        timezone: draft.timezone,
        managementFeePercent:
          draft.defaultManagementFeeBps === undefined
            ? undefined
            : draft.defaultManagementFeeBps / 100,
        businessName: draft.businessName ?? null,
        businessPhone: draft.businessPhone ?? null,
        brandLogoUrl: draft.brandLogoUrl ?? null,
        brandColor: draft.brandColor ?? null,
      });
      setSettings(result.settings);
      setDraft(result.settings);
      toast('Portfolio updated');
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not save the portfolio', 'error');
    }
  }

  async function startTwoFactor() {
    try {
      const result = await sendJson<{ secret: string; uri: string }>('POST', '/auth/2fa/setup');
      setTwoFactorSetup(result);
      setTwoFactorCode('');
      setRecoveryCodes(null);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not start 2FA setup', 'error');
    }
  }

  async function finishTwoFactor() {
    try {
      const result = await sendJson<{ codes: string[] }>('POST', '/auth/2fa/enable', {
        code: twoFactorCode,
      });
      setRecoveryCodes(result.codes);
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      setTwoFactorEnabled(true);
      toast('Two-factor authentication is on');
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'That code did not work', 'error');
    }
  }

  async function stopTwoFactor() {
    try {
      await sendJson('POST', '/auth/2fa/disable', { code: twoFactorCode });
      setTwoFactorEnabled(false);
      setTwoFactorCode('');
      setRecoveryCodes(null);
      toast('Two-factor authentication is off');
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'That code did not work', 'error');
    }
  }

  async function setBusinessNumber(channel: ChannelState, value: string) {
    try {
      await sendJson('POST', `/api/channels/${channel.channel}`, {
        connected: Boolean(value.trim()),
        businessNumber: value,
      });
      toast(value.trim() ? `${channel.label} connected` : `${channel.label} disconnected`);
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not save that number', 'error');
    }
  }

  async function saveReviews(autoRequest: boolean, daysAfterCheckout: number) {
    try {
      await sendJson('PUT', '/api/reviews/settings', { autoRequest, daysAfterCheckout });
      toast('Review automation updated');
      await load();
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not save the review settings', 'error');
    }
  }

  if (error) {
    return (
      <p className="alert" role="alert">
        {error}
      </p>
    );
  }
  if (!settings || !reviews) return <p className="loading">Loading the settings…</p>;

  return (
    <div className="stack">
      <section className="panel" aria-labelledby="portfolio-title">
        <header className="panel-head">
          <h2 id="portfolio-title">Portfolio</h2>
          <p>The workspace every property and statement belongs to.</p>
        </header>
        <div className="settings-form">
          <div className="field">
            <label htmlFor="portfolio-name">Name</label>
            <input
              id="portfolio-name"
              value={draft.name ?? ''}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-currency">Currency</label>
            <input
              id="portfolio-currency"
              maxLength={3}
              value={draft.currency ?? ''}
              onChange={(event) => setDraft({ ...draft, currency: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-timezone">Timezone</label>
            <input
              id="portfolio-timezone"
              value={draft.timezone ?? ''}
              onChange={(event) => setDraft({ ...draft, timezone: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-fee">Management fee (%)</label>
            <input
              id="portfolio-fee"
              inputMode="decimal"
              value={String((draft.defaultManagementFeeBps ?? 0) / 100)}
              onChange={(event) =>
                setDraft({ ...draft, defaultManagementFeeBps: Number(event.target.value) * 100 })
              }
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-business-name">Business name</label>
            <input
              id="portfolio-business-name"
              value={draft.businessName ?? ''}
              onChange={(event) => setDraft({ ...draft, businessName: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-business-phone">Business phone</label>
            <input
              id="portfolio-business-phone"
              value={draft.businessPhone ?? ''}
              onChange={(event) => setDraft({ ...draft, businessPhone: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="portfolio-brand-name">Brand name in the sidebar</label>
            <input
              id="portfolio-brand-name"
              data-testid="brand-name"
              placeholder="HostSync"
              value={draft.businessName ?? ''}
              onChange={(event) => setDraft({ ...draft, businessName: event.target.value })}
            />
            <p className="field-hint">Leave empty to keep the HostSync mark.</p>
          </div>
          <div className="field">
            <label htmlFor="portfolio-brand-logo">Brand logo URL</label>
            <input
              id="portfolio-brand-logo"
              data-testid="brand-logo"
              type="url"
              placeholder="https://example.com/logo.png"
              value={draft.brandLogoUrl ?? ''}
              onChange={(event) => setDraft({ ...draft, brandLogoUrl: event.target.value })}
            />
            <p className="field-hint">An https image URL; nothing is uploaded to our database.</p>
          </div>
          <div className="field">
            <label htmlFor="portfolio-brand-color">Accent colour</label>
            <input
              id="portfolio-brand-color"
              data-testid="brand-color"
              placeholder="#ab7d44"
              value={draft.brandColor ?? ''}
              onChange={(event) => setDraft({ ...draft, brandColor: event.target.value })}
            />
            <p className="field-hint">Six-digit hex, e.g. #ab7d44.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={savePortfolio}>
            Save portfolio
          </button>
        </div>
      </section>

      <section className="panel" aria-labelledby="automation-title">
        <header className="panel-head">
          <h2 id="automation-title">Review automation</h2>
          <p>Ask every guest for a review, and how long after checkout.</p>
        </header>
        <div className="settings-row">
          <label className="switch">
            <input
              type="checkbox"
              checked={reviews.autoRequest}
              onChange={(event) => void saveReviews(event.target.checked, reviews.daysAfterCheckout)}
            />
            <span>
              Auto-request {reviews.daysAfterCheckout}d after checkout
            </span>
          </label>
          <label className="field-inline">
            Days after checkout
            <input
              type="number"
              min={0}
              max={30}
              defaultValue={reviews.daysAfterCheckout}
              onBlur={(event) => void saveReviews(reviews.autoRequest, Number(event.target.value))}
            />
          </label>
        </div>
      </section>

      <section className="panel" aria-labelledby="channels-title">
        <header className="panel-head">
          <h2 id="channels-title">Channels</h2>
          <p>
            Read-only indicators. They switch on by themselves once real setup exists — ticking a
            box cannot connect a channel.
          </p>
        </header>
        <ul className="request-list channel-list" data-testid="channel-list">
          {channels.map((channel) => (
            <li key={channel.channel} data-channel={channel.channel} data-connected={channel.connected}>
              <span className="channel-name">
                {channel.label}
                {channel.channel === 'whatsapp' ? (
                  <input
                    className="inline-input"
                    aria-label={`${channel.label} business number`}
                    placeholder="Business number"
                    defaultValue={channel.businessNumber ?? ''}
                    onBlur={(event) => void setBusinessNumber(channel, event.target.value)}
                  />
                ) : null}
                <small className="channel-hint">
                  {channel.connected ? 'Detected from your setup.' : CHANNEL_HINT[channel.channel]}
                </small>
              </span>
              <span className={`channel-badge${channel.connected ? ' is-connected' : ''}`}>
                {channel.connected ? 'Connected' : 'Not connected'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="two-factor-title">
        <header className="panel-head">
          <h2 id="two-factor-title">Two-factor authentication</h2>
          <p>
            {twoFactorEnabled
              ? 'On. You will need your authenticator app or a recovery code at sign-in.'
              : 'Off. Office accounts can require a second factor; field-worker logins stay simple.'}
          </p>
        </header>
        <div className="settings-row">
          {twoFactorSetup ? (
            <div className="field">
              <strong>1. Add this secret to your authenticator app</strong>
              <code data-testid="two-factor-secret">{twoFactorSetup.secret}</code>
              <small>{twoFactorSetup.uri}</small>
              <label htmlFor="two-factor-code">2. Enter the 6-digit code it shows</label>
              <input
                id="two-factor-code"
                data-testid="two-factor-code"
                inputMode="numeric"
                value={twoFactorCode}
                onChange={(event) => setTwoFactorCode(event.target.value)}
              />
              <button type="button" className="btn btn-primary" data-testid="enable-two-factor" onClick={() => void finishTwoFactor()}>
                Turn on 2FA
              </button>
            </div>
          ) : recoveryCodes ? (
            <div className="field">
              <strong>Save these recovery codes now</strong>
              <p className="muted">Each works once. They are not shown again.</p>
              <div className="creds" data-testid="recovery-codes">
                {recoveryCodes.map((code) => (
                  <code key={code}>{code}</code>
                ))}
              </div>
              <button type="button" className="btn" onClick={() => setRecoveryCodes(null)}>
                Done
              </button>
            </div>
          ) : twoFactorEnabled ? (
            <div className="field">
              <label htmlFor="two-factor-disable-code">Authenticator code to turn it off</label>
              <input
                id="two-factor-disable-code"
                inputMode="numeric"
                value={twoFactorCode}
                onChange={(event) => setTwoFactorCode(event.target.value)}
              />
              <button type="button" className="btn" data-testid="disable-two-factor" onClick={() => void stopTwoFactor()}>
                Turn off 2FA
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary" data-testid="setup-two-factor" onClick={() => void startTwoFactor()}>
              Set up 2FA
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
