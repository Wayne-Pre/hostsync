import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { ApiError, getJson, sendJson } from './client.ts';
import { useToast } from './toast.tsx';

/**
 * The cleaner's guided flow. Every step is its own page so a phone gets a
 * short, obvious action instead of a long list where a tap looks ignored.
 */

interface Check {
  position: number;
  label: string;
  done: boolean;
}

interface PhotoSlot {
  category: string;
  done: boolean;
}

interface Job {
  id: string;
  kind: string;
  title: string;
  status: string;
  propertyName: string;
  propertyAddress: string | null;
  workspaceName: string;
  windowStart: string;
  windowEnd: string;
  tight: boolean;
  assignee: string;
  notes: string | null;
  checklist: Check[];
  checklistDone: number;
  checklistTotal: number;
  requiredPhotos: PhotoSlot[];
  photoDone: number;
  photoTotal: number;
  startedAt: string | null;
  completedAt: string | null;
}

interface Proof {
  photos: Array<{ id: string; dataUrl: string; category: string | null; caption: string | null; createdAt: string; by: string | null }>;
  events: Array<{ id: string; action: string; createdAt: string; by: string | null }>;
  issues: Array<{ id: string; body: string; createdAt: string; by: string | null }>;
}

interface Detail {
  job: Job;
  proof: Proof;
  dispatcherPhone: string | null;
}

interface Invite {
  id: string;
  workspace: string;
  agency: string | null;
  invitedBy: string | null;
}

interface SummaryJob {
  id: string;
  title: string;
  status: string;
  propertyName: string;
  workspaceName?: string;
  windowStart: string;
  windowEnd: string;
  checklistTotal: number;
  checklistDone: number;
}

function time(value: string): string {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** A turnover window under 4.5 hours is flagged tight. */
function isTight(start: string, end: string): boolean {
  return Date.parse(end) - Date.parse(start) < 270 * 60_000;
}

function shortTime(value: string): string {
  return new Date(value).toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function statusLabel(status: string): string {
  if (status === 'done') return 'COMPLETED';
  if (status === 'in_progress') return 'IN PROGRESS';
  return 'SCHEDULED';
}

function directions(address: string | null): string | null {
  return address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;
}

function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('Use a JPG, PNG or WebP photo'));
      return;
    }
    if (file.size > 8_000_000) {
      reject(new Error('That photo is too large — choose one under 8 MB'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that photo'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('That file is not an image'));
      image.onload = () => {
        const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Could not prepare that photo'));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.location.assign('/login');
}

function message(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) return caught.message;
  return caught instanceof Error ? caught.message : fallback;
}

function Frame({ children, name, back }: { children: ReactNode; name: string; back?: string }) {
  return (
    <div className="worker-screen">
      <header className="worker-topbar">
        <a className="worker-brand" href="/my-jobs">HostSync<span>.</span></a>
        <span className="worker-who">
          <strong>{name}</strong>
          <small>Field work</small>
        </span>
        <button type="button" className="btn btn-ghost" onClick={() => void logout()}>
          Sign out
        </button>
      </header>
      <main className="worker-content">
        {back ? (
          <a className="worker-back" href={back}>← Back to my jobs</a>
        ) : null}
        {children}
      </main>
    </div>
  );
}

function ErrorScreen({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="worker-screen">
      <main className="worker-content">
        <p className="alert" role="alert">{error}</p>
        <button type="button" className="btn btn-primary" onClick={retry}>Try again</button>
        <a className="link-quiet" href="/login">Sign in again</a>
      </main>
    </div>
  );
}

function useDetail(taskId: string) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDetail(await getJson<Detail>(`/api/my-jobs/${taskId}`));
      setError(null);
    } catch (caught) {
      setError(message(caught, 'Could not load that job'));
    }
  }, [taskId]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  return { detail, error, pending, setPending, refresh, setDetail };
}

function useWorkerName() {
  const [name, setName] = useState('Field worker');
  useEffect(() => {
    getJson<{ worker: string }>('/api/my-jobs')
      .then((data) => setName(data.worker))
      .catch(() => undefined);
  }, []);
  return name;
}

/** Today's screen: the next job is the hero, everything else is a short list. */
export function WorkerToday() {
  const toast = useToast();
  const name = useWorkerName();
  const [data, setData] = useState<{ jobs: { columns: Array<{ tasks: SummaryJob[] }> } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nextDetail, setNextDetail] = useState<{ propertyAddress: string | null; dispatcherPhone: string | null } | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [workspaces, setWorkspaces] = useState<Array<{ name: string; workspace: string }>>([]);

  const load = useCallback(async () => {
    try {
      const [jobs, pending, roster] = await Promise.all([
        getJson<{ jobs: { columns: Array<{ tasks: SummaryJob[] }> }; workspaces: Array<{ name: string; workspace: string }> }>('/api/my-jobs'),
        getJson<{ invites: Invite[] }>('/api/my-invites'),
        getJson<{ workspaces: Array<{ name: string; workspace: string }> }>('/api/my-jobs'),
      ]);
      setData(jobs);
      setWorkspaces(roster.workspaces);
      setInvites(pending.invites);
      setError(null);
    } catch (caught) {
      setError(message(caught, 'Could not load your jobs'));
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const nextId = data
    ? [...data.jobs.columns.flatMap((column) => column.tasks)]
        .filter((job) => job.status !== 'done')
        .sort((a, b) => a.windowStart.localeCompare(b.windowStart))[0]?.id
    : undefined;

  useEffect(() => {
    if (!nextId) {
      setNextDetail(null);
      return;
    }
    getJson<{ job: { propertyAddress: string | null }; dispatcherPhone: string | null }>(
      `/api/my-jobs/${nextId}`
    ).then((detail) => setNextDetail({
      propertyAddress: detail.job.propertyAddress,
      dispatcherPhone: detail.dispatcherPhone,
    })).catch(() => setNextDetail(null));
  }, [nextId]);

  if (error) return <ErrorScreen error={error} retry={() => void load()} />;
  if (!data) {
    return <Frame name={name}><p className="loading">Loading today&apos;s work…</p></Frame>;
  }

  const jobs = data.jobs.columns.flatMap((column) => column.tasks);
  const active = jobs.filter((job) => job.status !== 'done');
  const done = jobs.filter((job) => job.status === 'done');
  const next = [...active].sort((a, b) => a.windowStart.localeCompare(b.windowStart))[0];
  const later = next ? active.filter((job) => job.id !== next.id) : active;

  async function respond(invite: Invite, accept: boolean) {
    try {
      await sendJson('POST', `/api/my-invites/${invite.id}/${accept ? 'accept' : 'decline'}`);
      toast(accept ? `You joined ${invite.workspace}` : 'Invitation declined');
      await load();
    } catch (caught) {
      toast(message(caught, 'Could not update that invitation'), 'error');
    }
  }

  async function start(job: SummaryJob) {
    setBusy(true);
    try {
      await sendJson('POST', `/api/tasks/${job.id}/start`);
      toast('Job started — now on site');
      await load();
      window.location.assign(`/my-jobs/${job.id}`);
    } catch (caught) {
      toast(message(caught, 'Could not start that job'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame name={name}>
      <p className="eyebrow">My jobs</p>
      <h1 className="worker-heading">Today&apos;s work, in your hands.</h1>
      <p className="muted">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Nairobi' })} · {active.length} job{active.length === 1 ? '' : 's'} to do</p>

      {next ? (
        <section className="worker-next" data-testid="worker-next">
          <div className="worker-next-top">
            <span className="kind kind-turnover">NEXT JOB</span>
            {next.status === 'in_progress' ? <span className="worker-status">IN PROGRESS</span> : null}
            <span className="worker-window">{time(next.windowStart)} – {time(next.windowEnd)}</span>
            {isTight(next.windowStart, next.windowEnd) ? <span className="badge-tight">TIGHT TURNOVER</span> : null}
          </div>
          <h2>{next.propertyName}</h2>
          <p className="muted">{next.workspaceName ?? 'Your workspace'}</p>
          <a className="worker-job-link" href={`/my-jobs/${next.id}`}>Open job details →</a>
          <div className="worker-next-actions">
            {next.status === 'scheduled' ? (
              <button
                type="button"
                className="btn btn-primary"
                data-testid="worker-start"
                disabled={busy}
                onClick={() => void start(next)}
              >
                {busy ? 'Starting…' : 'Start job'}
              </button>
            ) : (
              <a className="btn btn-primary" href={`/my-jobs/${next.id}/checklist`}>Continue checklist</a>
            )}
            {directions(nextDetail?.propertyAddress ?? null) ? (
              <a className="btn" href={directions(nextDetail!.propertyAddress)!} target="_blank" rel="noreferrer">Directions</a>
            ) : null}
            {nextDetail?.dispatcherPhone ? (
              <a className="btn btn-ghost" href={`tel:${nextDetail.dispatcherPhone}`}>Call dispatcher</a>
            ) : null}
          </div>
        </section>
      ) : (
        <p className="worker-empty">Nothing assigned to you right now.</p>
      )}

      {later.length ? (
        <section className="worker-section">
          <h2>Later today &amp; upcoming ({later.length})</h2>
          <ul className="worker-list">
            {later.map((job) => (
              <li key={job.id}>
                <a href={`/my-jobs/${job.id}`}>
                  <strong>{job.propertyName}</strong>
                  <span>{job.workspaceName ?? 'Your workspace'}</span>
                  <small>{time(job.windowStart)} – {time(job.windowEnd)}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {done.length ? (
        <section className="worker-section">
          <h2>Done ({done.length})</h2>
          <ul className="worker-list">
            {done.map((job) => (
              <li key={job.id}>
                <a href={`/my-jobs/${job.id}`}>
                  <strong>{job.propertyName}</strong>
                  <span>{job.workspaceName ?? 'Your workspace'}</span>
                  <small>{time(job.windowStart)}</small>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {invites.length ? (
        <section className="worker-card" data-testid="worker-invites">
          <h2>Work invitations</h2>
          <p className="muted">An agent wants you on their team. You decide.</p>
          {invites.map((invite) => (
            <div className="worker-invite" key={invite.id} data-invite={invite.id}>
              <strong>{invite.workspace}</strong>
              <small>{invite.agency ?? 'Independent agent'} · from {invite.invitedBy ?? 'an agent'}</small>
              <div className="worker-next-actions">
                <button type="button" className="btn btn-primary" data-testid="invite-accept" onClick={() => void respond(invite, true)}>Accept</button>
                <button type="button" className="btn btn-ghost" onClick={() => void respond(invite, false)}>Decline</button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <section className="worker-card" data-testid="worker-workspaces">
        <h2>My workspaces</h2>
        {workspaces.length ? (
          <ul className="worker-events">
            {workspaces.map((entry, index) => (
              <li key={index}><strong>{entry.workspace}</strong> · as {entry.name}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No workspaces yet.</p>
        )}
      </section>
    </Frame>
  );
}

/** Job detail: what the cleaner needs at the door before starting work. */
export function WorkerJob({ taskId }: { taskId: string }) {
  const toast = useToast();
  const name = useWorkerName();
  const { detail, error, pending, setPending, refresh } = useDetail(taskId);

  if (error) return <ErrorScreen error={error} retry={() => void refresh()} />;
  if (!detail) return <Frame name={name}><p className="loading">Loading the job…</p></Frame>;

  const { job, proof, dispatcherPhone } = detail;

  async function begin() {
    setPending('start');
    try {
      if (job.status === 'scheduled') {
        await sendJson('POST', `/api/tasks/${job.id}/start`);
        toast('Job started');
      }
      window.location.assign(`/my-jobs/${job.id}/checklist`);
    } catch (caught) {
      toast(message(caught, 'Could not start that job'), 'error');
      await refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <Frame name={name} back="/my-jobs">
      <p className="eyebrow">{job.workspaceName}</p>
      <h1 className="worker-heading">{job.propertyName}</h1>
      <p className="worker-window">{time(job.windowStart)} – {time(job.windowEnd)} {job.tight ? <span className="badge-tight">TIGHT TURNOVER</span> : null}</p>
      <p className="muted">{statusLabel(job.status)} · assigned to {job.assignee}</p>

      <section className="worker-card" aria-labelledby="access-title">
        <h2 id="access-title">Access &amp; notes</h2>
        <p className="muted">{job.propertyAddress ?? 'No address recorded for this property.'}</p>
        {job.notes ? (
          <ul className="worker-notes">{job.notes.split('\n').filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}</ul>
        ) : (
          <p className="muted">No special instructions for this job.</p>
        )}
      </section>

      <section className="worker-card" aria-labelledby="progress-title">
        <h2 id="progress-title">Before you finish</h2>
        <div className="worker-two-col">
          <div>
            <strong>{job.checklistDone} of {job.checklistTotal} checks</strong>
            <p className="muted">Room-by-room cleaning checklist</p>
          </div>
          <div>
            <strong data-testid="job-photo-progress">{job.photoDone} of {job.photoTotal} proof photos</strong>
            <p className="muted">Kitchen, bathroom, bedroom, living room, entrance and final view</p>
          </div>
        </div>
      </section>

      <div className="worker-next-actions">
        <button type="button" className="btn btn-primary" data-testid="worker-open-checklist" disabled={!!pending} onClick={() => void begin()}>
          {job.status === 'scheduled' ? 'Start job & open checklist' : 'Continue checklist'}
        </button>
        {dispatcherPhone ? <a className="btn" href={`tel:${dispatcherPhone}`}>Call dispatcher</a> : null}
      </div>

      <section className="worker-card" aria-labelledby="history-title">
        <h2 id="history-title">History</h2>
        <ol className="worker-events">
          {proof.events.map((event) => (
            <li key={event.id}><strong>{event.by ?? 'System'}</strong> · {event.action.replace(/_/g, ' ')} <small>{time(event.createdAt)}</small></li>
          ))}
        </ol>
        {proof.issues.map((issue) => <p className="worker-issue" key={issue.id}>Reported: {issue.body}</p>)}
      </section>
    </Frame>
  );
}

const ROOMS = ['Kitchen', 'Bathroom', 'Bedroom', 'Living Room', 'Final Check', 'Other'];

function roomFor(label: string): string {
  const text = label.toLowerCase();
  if (/kitchen|dish|counter/.test(text)) return 'Kitchen';
  if (/bath|toilet|shower|sink/.test(text)) return 'Bathroom';
  if (/bed|linen|laundry/.test(text)) return 'Bedroom';
  if (/living|lounge|sofa|appliance/.test(text)) return 'Living Room';
  if (/final|lock|ready|inventory/.test(text)) return 'Final Check';
  return 'Other';
}

/** A short, room-grouped checklist with honest progress. */
export function WorkerChecklist({ taskId }: { taskId: string }) {
  const toast = useToast();
  const name = useWorkerName();
  const { detail, error, pending, setPending, refresh, setDetail } = useDetail(taskId);

  if (error) return <ErrorScreen error={error} retry={() => void refresh()} />;
  if (!detail) return <Frame name={name}><p className="loading">Loading the checklist…</p></Frame>;
  const { job } = detail;
  const percent = job.checklistTotal ? Math.round((job.checklistDone / job.checklistTotal) * 100) : 100;

  async function tick(check: Check) {
    setPending(`check-${check.position}`);
    setDetail((current) => current ? {
      ...current,
      job: {
        ...current.job,
        checklistDone: current.job.checklistDone + (check.done ? -1 : 1),
        checklist: current.job.checklist.map((item) =>
          item.position === check.position ? { ...item, done: !item.done } : item
        ),
      },
    } : current);
    try {
      await sendJson('POST', `/api/tasks/${job.id}/checklist`, { position: check.position, done: !check.done });
      await refresh();
    } catch (caught) {
      toast(message(caught, 'Could not tick that item'), 'error');
      await refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <Frame name={name} back={`/my-jobs/${job.id}`}>
      <p className="eyebrow">{job.propertyName}</p>
      <h1 className="worker-heading">Cleaning checklist</h1>
      <div className="worker-progress-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${percent}%` }} />
      </div>
      <p className="muted" data-testid="checklist-progress">{job.checklistDone} of {job.checklistTotal} tasks complete · {percent}%</p>

      {ROOMS.map((room) => {
        const items = job.checklist.filter((item) => roomFor(item.label) === room);
        if (!items.length) return null;
        return (
          <section className="worker-room" key={room}>
            <h2>{room}</h2>
            <ul className="worker-checklist">
              {items.map((item) => (
                <li key={item.position} className={item.done ? 'is-done' : undefined}>
                  <label>
                    <input
                      type="checkbox"
                      data-testid={`check-${item.position}`}
                      checked={item.done}
                      disabled={!!pending}
                      onChange={() => void tick(item)}
                    />
                    <span>{item.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <div className="worker-next-actions">
        <a className="btn" href={`/my-jobs/${job.id}`}>Save progress</a>
        <a className="btn btn-primary" data-testid="worker-to-photos" href={`/my-jobs/${job.id}/photos`}>Continue to photos</a>
      </div>
    </Frame>
  );
}

/** Six named proof slots plus an incident report, both attributed to the worker. */
export function WorkerPhotos({ taskId }: { taskId: string }) {
  const toast = useToast();
  const name = useWorkerName();
  const { detail, error, pending, setPending, refresh } = useDetail(taskId);
  const [issue, setIssue] = useState('');

  if (error) return <ErrorScreen error={error} retry={() => void refresh()} />;
  if (!detail) return <Frame name={name}><p className="loading">Loading proof slots…</p></Frame>;
  const { job, proof } = detail;

  async function upload(category: string, file: File | undefined) {
    if (!file) return;
    setPending(`photo-${category}`);
    try {
      const dataUrl = await readPhoto(file);
      await sendJson('POST', `/api/tasks/${job.id}/photos`, { dataUrl, category, caption: category });
      toast(`${category} photo saved`);
      await refresh();
    } catch (caught) {
      toast(message(caught, 'Could not save that photo'), 'error');
    } finally {
      setPending(null);
    }
  }

  async function report() {
    if (!issue.trim()) return;
    setPending('issue');
    try {
      await sendJson('POST', `/api/tasks/${job.id}/issues`, { body: issue.trim() });
      setIssue('');
      toast('Issue reported to dispatch');
      await refresh();
    } catch (caught) {
      toast(message(caught, 'Could not report that issue'), 'error');
    } finally {
      setPending(null);
    }
  }

  return (
    <Frame name={name} back={`/my-jobs/${job.id}/checklist`}>
      <p className="eyebrow">{job.propertyName}</p>
      <h1 className="worker-heading">Photo proof</h1>
      <p className="muted" data-testid="photo-progress">{job.photoDone} of {job.photoTotal} required photos added</p>

      {job.requiredPhotos.length === 0 ? (
        <p className="worker-empty">This job has no required proof slots. You can continue to review.</p>
      ) : (
        <ul className="worker-slots" data-testid="photo-slots">
          {job.requiredPhotos.map((slot) => {
            const photo = [...proof.photos].reverse().find((entry) => entry.category === slot.category);
            return (
              <li key={slot.category} className={slot.done ? 'is-filled' : undefined} data-slot={slot.category}>
                <div>
                  <strong>{slot.category}</strong>
                  <small>{slot.done ? 'Added' : 'Required'}</small>
                </div>
                {photo ? <img src={photo.dataUrl} alt={`${slot.category} proof`} /> : null}
                <label className={`btn ${slot.done ? '' : 'btn-primary'}`}>
                  {pending === `photo-${slot.category}` ? 'Saving…' : slot.done ? 'Retake' : 'Add photo'}
                  <input
                    type="file"
                    accept="image/*"
                    aria-label={`Add ${slot.category} photo`}
                    data-testid={`photo-input-${slot.category.replace(/\s/g, '-')}`}
                    disabled={!!pending}
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      void upload(slot.category, event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <section className="worker-card">
        <h2>Report an issue</h2>
        <p className="muted">Something broken, missing or unsafe? Dispatch sees it with your name.</p>
        <textarea
          data-testid="issue-text"
          value={issue}
          maxLength={2000}
          placeholder="e.g. the kitchen tap is leaking"
          onChange={(event) => setIssue(event.target.value)}
        />
        <button type="button" className="btn" data-testid="report-issue" disabled={!!pending || !issue.trim()} onClick={() => void report()}>
          {pending === 'issue' ? 'Reporting…' : 'Report an issue'}
        </button>
        {proof.issues.map((entry) => <p className="worker-issue" key={entry.id}>Reported: {entry.body}</p>)}
      </section>

      <div className="worker-next-actions">
        <a className="btn btn-primary" data-testid="worker-to-review" href={`/my-jobs/${job.id}/review`}>Continue to review</a>
      </div>
    </Frame>
  );
}

/** The last guard before completion, with a real success state. */
export function WorkerReview({ taskId }: { taskId: string }) {
  const toast = useToast();
  const name = useWorkerName();
  const { detail, error, pending, setPending, refresh } = useDetail(taskId);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);

  if (error) return <ErrorScreen error={error} retry={() => void refresh()} />;
  if (!detail) return <Frame name={name}><p className="loading">Loading the review…</p></Frame>;
  const { job, proof } = detail;

  const checksReady = job.checklistTotal === 0 || job.checklistDone === job.checklistTotal;
  const photosReady = job.photoDone === job.photoTotal;
  const remainingMs = Date.parse(job.windowEnd) - Date.now();
  const countdown = remainingMs > 0
    ? `${Math.floor(remainingMs / 3_600_000)}h ${Math.floor((remainingMs % 3_600_000) / 60_000)}m`
    : 'the check-in window has passed';

  async function complete() {
    setPending('complete');
    try {
      await sendJson('POST', `/api/tasks/${job.id}/complete`);
      setDone(true);
      toast('Job completed — dispatch has been updated');
      await refresh();
    } catch (caught) {
      toast(message(caught, 'Could not complete that job'), 'error');
      await refresh();
    } finally {
      setPending(null);
    }
  }

  if (done || job.status === 'done') {
    return (
      <Frame name={name} back="/my-jobs">
        <section className="worker-success" data-testid="worker-success">
          <h1>Job complete.</h1>
          <p>Dispatch has been updated with your checklist, proof and timing.</p>
          <a className="btn btn-primary" href="/my-jobs">Back to my jobs</a>
        </section>
      </Frame>
    );
  }

  return (
    <Frame name={name} back={`/my-jobs/${job.id}/photos`}>
      <p className="eyebrow">{job.propertyName}</p>
      <h1 className="worker-heading">Review before you finish</h1>
      <ul className="worker-review-list">
        <li data-testid="review-checks">Checklist: {job.checklistDone}/{job.checklistTotal} {checksReady ? '✓' : '— still open'}</li>
        <li data-testid="review-photos">Proof photos: {job.photoDone}/{job.photoTotal} {photosReady ? '✓' : '— still required'}</li>
        <li>Access checked: {job.notes ? 'property notes supplied' : 'no special notes'}</li>
        <li>Issues reported: {proof.issues.length}</li>
        <li>Started: {job.startedAt ? time(job.startedAt) : 'not recorded'}</li>
        <li>Next check-in: {time(job.windowEnd)} · {countdown} left</li>
      </ul>
      <label className="worker-confirm">
        <input type="checkbox" data-testid="review-confirm" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        <span>I confirm all work is finished and the photos show the finished space.</span>
      </label>
      <div className="worker-next-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-testid="worker-complete"
          disabled={!confirmed || !checksReady || !photosReady || !!pending}
          onClick={() => void complete()}
        >
          {pending ? 'Completing…' : 'Complete job'}
        </button>
      </div>
    </Frame>
  );
}
